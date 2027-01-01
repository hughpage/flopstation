// Runs the real login service and database API locally for the checks, with throwaway data and a fake mailbox.
// Needs Postgres 16, plus AUTH_BIN (github.com/supabase/auth), AUTH_MIGRATIONS and REST_BIN (github.com/PostgREST/postgrest).
import { spawn, execFileSync } from 'node:child_process';
import { createServer, request } from 'node:http';
import { createServer as tcp } from 'node:net';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync, chownSync } from 'node:fs';
import { tmpdir } from 'node:os';
const { AUTH_BIN, AUTH_MIGRATIONS, REST_BIN, PG_BIN = '/usr/lib/postgresql/16/bin' } = process.env, PORT = +process.env.PORT || 54321;
const dir = mkdtempSync(`${tmpdir()}/clubdb-`), secret = randomBytes(32).toString('hex'), root = process.getuid() === 0;
const as = root ? { uid:+execFileSync('id', ['-u', 'postgres']), gid:+execFileSync('id', ['-g', 'postgres']) } : {}; if (root) chownSync(dir, as.uid, as.gid);
const kids = [], run = (bin, args, env, extra = {}) => { const p = spawn(bin, args, { env:{ ...env }, stdio:['ignore', 'ignore', process.env.VERBOSE ? 'inherit' : 'ignore'], ...extra }); kids.push(p); return p; };
const sleep = ms => new Promise(r => setTimeout(r, ms)), DB = `127.0.0.1:${PORT + 1}/postgres`;
const sql = (text, user = 'postgres') => execFileSync(`${PG_BIN}/psql`, ['-v', 'ON_ERROR_STOP=1', '-qAt', `postgres://${user}@${DB}`], { input:text, encoding:'utf8' });
const b64 = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const sign = claims => { const h = `${b64({ alg:'HS256', typ:'JWT' })}.${b64(claims)}`; return `${h}.${createHmac('sha256', secret).update(h).digest('base64url')}`; };
const anon = sign({ role:'anon', iss:'supabase', exp:4102444800 }), mail = {};
const stop = () => { for (const k of kids.reverse()) k.kill(k === kids.at(-1) ? 'SIGINT' : 'SIGTERM'); process.exit(process.exitCode); };
process.on('uncaughtException', e => { console.error(e); process.exitCode = 1; stop(); }); process.on('SIGTERM', stop); process.on('SIGINT', stop);

execFileSync(`${PG_BIN}/initdb`, ['-D', `${dir}/db`, '-U', 'postgres', '-A', 'trust'], { ...as, stdio:'ignore', cwd:dir });
run(`${PG_BIN}/postgres`, ['-D', `${dir}/db`, '-p', String(PORT + 1), '-k', dir, '-c', 'fsync=off'], process.env, { ...as, cwd:dir });
for (let i = 0; ; i++) { try { sql('select 1'); break; } catch (e) { if (i > 50) throw e; await sleep(200); } }
sql(`create role anon nologin; create role authenticated nologin; create role authenticator login noinherit; grant anon, authenticated to authenticator;
  create role supabase_auth_admin login createrole superuser; create schema auth authorization supabase_auth_admin; alter role supabase_auth_admin set search_path = auth; grant usage on schema public, auth to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated; alter default privileges in schema public grant execute on functions to anon, authenticated;`);

// A mailbox that keeps the last message per address.
tcp(s => { let data = null, to = ''; s.write('220 test\r\n'); let buf = ''; s.on('error', () => {}); s.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\r\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 2);
  if (data !== null) { if (l === '.') { mail[to] = data; data = null; s.write('250 ok\r\n'); } else data += l + '\n'; continue; }
  if (/^RCPT TO/i.test(l)) to = l.match(/<(.*?)>/)[1].toLowerCase(); if (/^DATA/i.test(l)) { data = ''; s.write('354 go\r\n'); } else if (/^QUIT/i.test(l)) { s.end('221 bye\r\n'); } else s.write('250 ok\r\n'); } }); }).listen(PORT + 4, '127.0.0.1');
const template = readFileSync(new URL('../email-code.html', import.meta.url));
createServer((q, r) => r.end(template)).listen(PORT + 5, '127.0.0.1');
const authEnv = { GOTRUE_DB_DRIVER:'postgres', DATABASE_URL:`postgres://supabase_auth_admin@${DB}?sslmode=disable`, GOTRUE_DB_MIGRATIONS_PATH:AUTH_MIGRATIONS, GOTRUE_API_HOST:'127.0.0.1', PORT:String(PORT + 2), API_EXTERNAL_URL:`http://127.0.0.1:${PORT}/auth/v1`,
  GOTRUE_SITE_URL:'http://127.0.0.1:8099', GOTRUE_JWT_SECRET:secret, GOTRUE_JWT_EXP:'3600', GOTRUE_JWT_AUD:'authenticated', GOTRUE_JWT_DEFAULT_GROUP_NAME:'authenticated', GOTRUE_EXTERNAL_EMAIL_ENABLED:'true', GOTRUE_MAILER_AUTOCONFIRM:'false', GOTRUE_SMTP_HOST:'127.0.0.1', GOTRUE_SMTP_PORT:String(PORT + 4), GOTRUE_SMTP_ADMIN_EMAIL:'club@example.com', GOTRUE_SMTP_MAX_FREQUENCY:'1ms',
  GOTRUE_RATE_LIMIT_EMAIL_SENT:'1000', GOTRUE_MAILER_OTP_LENGTH:'6', GOTRUE_MAILER_TEMPLATES_MAGIC_LINK:`http://127.0.0.1:${PORT + 5}/`, GOTRUE_MAILER_TEMPLATES_CONFIRMATION:`http://127.0.0.1:${PORT + 5}/`, GOTRUE_LOG_LEVEL:'warn' };
execFileSync(AUTH_BIN, ['migrate'], { env:authEnv, stdio:['ignore', 'ignore', process.env.VERBOSE ? 'inherit' : 'ignore'] }); run(AUTH_BIN, ['serve'], authEnv);
const up = async url => { for (let i = 0; i < 100; i++) { try { if ((await fetch(url)).status < 500) return; } catch {} await sleep(200); } throw new Error(`${url} did not start`); };
await up(`http://127.0.0.1:${PORT + 2}/health`);
sql(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
writeFileSync(`${dir}/rest.conf`, `db-uri = "postgres://authenticator@${DB}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${secret}"\nserver-host = "127.0.0.1"\nserver-port = ${PORT + 3}\n`);
run(REST_BIN, [`${dir}/rest.conf`], process.env); await up(`http://127.0.0.1:${PORT + 3}/`);

// One address for everything, as a hosted project has. /test/* exists only here.
let down = false;
createServer((q, r) => {
  const cors = { 'access-control-allow-origin':'*', 'access-control-allow-headers':'*, authorization', 'access-control-allow-methods':'*' };
  if (q.url.startsWith('/test/')) { const u = new URL(q.url, 'http://x'); if (u.pathname === '/test/code') { const m = mail[u.searchParams.get('email')]; r.writeHead(200, cors); return r.end(m?.match(/\b\d{6}\b(?!;)/)?.[0] || ''); } if (u.pathname === '/test/mail') return r.end(mail[u.searchParams.get('email')] || ''); if (u.pathname === '/test/down') { down = u.searchParams.get('on') === '1'; return r.end('ok'); } if (u.pathname === '/test/stop') { r.end('ok'); return stop(); } }
  if (q.method === 'OPTIONS') { r.writeHead(204, cors); return r.end(); } if (down) return q.socket.destroy();
  const a = q.url.startsWith('/auth/v1'), port = a ? PORT + 2 : PORT + 3, headers = { ...q.headers, host:`127.0.0.1:${port}` }; if (!a && !headers.authorization) headers.authorization = `Bearer ${anon}`;
  const p = request({ host:'127.0.0.1', port, method:q.method, path:q.url.replace(/^\/(auth|rest)\/v1/, '') || '/', headers }, x => { const h = { ...x.headers }; for (const k in h) if (k.startsWith('access-control')) delete h[k]; r.writeHead(x.statusCode, { ...h, ...cors }); x.pipe(r); });
  p.on('error', () => { r.writeHead(502, cors); r.end(); }); q.pipe(p);
}).listen(PORT, '127.0.0.1', () => console.log(JSON.stringify({ url:`http://127.0.0.1:${PORT}`, key:anon })));
