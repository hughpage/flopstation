// Sign-in and shared storage. Changes are kept in this browser first and sent when there's a connection, so scoring
// never waits for the network. Each match carries a version: if two people change one, both versions are kept.
import { CLOUD } from './config.js';
import { cleanMatch } from './scoring.js';
import { emptyClub, uid, isPlaceholder, COLOURS, POSITIONS } from './club.js';

export const enabled = () => !!(CLOUD.url && CLOUD.key);
let sb = null, user = null, clubs = [], cur = null, busy = null, timer = 0, state = 'saved', hooks = {};
const KEY = () => `club-match-stats.cloud.${user.id}`;
export const me = () => user && { id:user.id, email:user.email };
export const myClubs = () => clubs;
export const current = () => cur;
export const syncState = () => state;

/* ---------- what gets sent ---------- */
const FIELDS = ['us', 'them', 'date', 'side', 'ground', 'competition', 'final', 'events', 'marks', 'position', 'activeMs', 'pause', 'copy', 'guessedDate'];
/** Names of squad players aren't stored in matches, so renaming or erasing someone happens in one place. */
export function packMatch(m) { const o = {}; for (const k of FIELDS) if (m[k] !== undefined) o[k] = m[k]; o.players = m.players.map(p => ({ no:p.no, pid:p.pid || null, ...(!p.pid && { name:isPlaceholder(p.name) ? '' : p.name }) })); return o; }
export function unpackMatch(id, data, players) {
  const m = cleanMatch({ ...data, id }); m.id = id; if (data.pause === false) m.pause = false; if (data.copy) m.copy = true; if (data.guessedDate) m.guessedDate = true;
  for (const p of m.players) { const known = p.pid && players.find(x => x.id === p.pid); if (known) p.name = known.name; else p.pid = null; }
  return m;
}
const packPlayer = p => ({ id:p.id, name:p.name, position:p.position || '', number:p.number ?? null, archived:!!p.archived });
const packClub = c => ({ name:c.name, ground:c.ground || '', colour:c.colour, split:!!c.split, impeded:!!c.impeded });
const cleanPlayer = r => ({ id:String(r.id), name:String(r.name), position:POSITIONS.includes(r.position) ? r.position : '', number:Number.isInteger(r.number) ? r.number : null, archived:!!r.archived });
const cleanClub = r => ({ name:String(r.name), ground:String(r.ground || ''), colour:COLOURS[r.colour] ? r.colour : 'Claret', split:!!r.split, impeded:!!r.impeded });
// Key order differs between a saved and a fetched copy, so sort keys before fingerprinting.
const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;
export function print(v) { const s = JSON.stringify(sorted(v)); let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return `${s.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`; }

const freshBase = () => ({ club:null, players:{}, matches:{} });
function waiting(c = cur) {
  if (!c) return { club:false, players:[], matches:[], gone:0, count:0 };
  const staff = c.role !== 'player', w = { club:c.role === 'admin' && print(packClub(c.ws.club)) !== c.base.club, players:staff ? c.ws.players.filter(p => print(packPlayer(p)) !== c.base.players[p.id]) : [], matches:staff ? Object.values(c.ws.matches).filter(m => print(packMatch(m)) !== c.base.matches[m.id]?.h) : [], gone:c.gone.matches.length + c.gone.players.length };
  w.count = w.club + w.players.length + w.matches.length + w.gone; return w;
}
export const unsent = () => waiting().count;

/* ---------- kept in this browser ---------- */
function keep() {
  if (!user) return true; try { const all = JSON.parse(localStorage.getItem(KEY())) || { data:{} }; all.clubs = clubs; all.open = cur?.id || null; if (cur) all.data[cur.id] = { ws:cur.ws, base:cur.base, gone:cur.gone }; for (const id in all.data) if (!clubs.some(c => c.id === id)) delete all.data[id]; localStorage.setItem(KEY(), JSON.stringify(all)); return true; } catch { return false; }
}
const kept = () => { try { return JSON.parse(localStorage.getItem(KEY())) || { data:{} }; } catch { return { data:{} }; } };

/* ---------- signing in ---------- */
function library() { return window.supabase ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/supabase.js'; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('offline')); }; document.head.append(s); }); }
async function client() { if (!sb) { await library(); sb = window.supabase.createClient(CLOUD.url, CLOUD.key, { auth:{ persistSession:true, autoRefreshToken:true, detectSessionInUrl:false } });
  sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT' && user) { user = null; clubs = []; cur = null; hooks.signedOut?.(); } }); } return sb; }
/** Starts from what this browser already has, then refreshes. Returns the club to open, if any. */
export async function start(h) {
  hooks = h; if (!enabled()) return null;
  try { await client(); const { data } = await sb.auth.getSession(); user = data.session?.user || null; } catch { return null; }
  addEventListener('online', () => sync()); document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); }); setInterval(() => { if (!document.hidden) sync(); }, 45000);
  if (!user) return null; const k = kept(); clubs = k.clubs || []; return clubs.find(c => c.id === k.open)?.id || clubs[0]?.id || null;
}
export async function sendCode(email) { await client(); const { error } = await sb.auth.signInWithOtp({ email }); if (error) throw error; }
export async function useCode(email, token) { await client(); const { data, error } = await sb.auth.verifyOtp({ email, token, type:'email' }); if (error) throw error; user = data.user; clubs = kept().clubs || []; await refreshClubs(); }
export async function signOut() { const k = user && KEY(), sent = !!cur && !waiting().count; await sb.auth.signOut({ scope:'local' }).catch(() => {}); user = null; clubs = []; cur = null; clearTimeout(timer); try { if (k) localStorage.removeItem(k); if (sent) localStorage.removeItem('club-match-stats.club.v2.moved'); } catch {} }

const must = ({ data, error }) => { if (error) throw error; return data; };
export async function refreshClubs() {
  must(await sb.rpc('claim_invites')); const rows = must(await sb.from('members').select('club_id, role, player_id, clubs(name)').eq('user_id', user.id));
  clubs = rows.map(r => ({ id:r.club_id, name:String(r.clubs.name), role:r.role, playerId:r.player_id })).sort((a, b) => a.name.localeCompare(b.name));
  if (cur) { const c = clubs.find(x => x.id === cur.id); if (c) Object.assign(cur, { role:c.role, playerId:c.playerId }); } keep(); return clubs;
}
/** Opens a club from this browser's copy, or by fetching it the first time. */
export async function open(id) {
  const c = clubs.find(x => x.id === id); if (!c) throw new Error('no club'); clearTimeout(timer); while (busy) await busy; const k = kept().data[id];
  cur = { ...c, ws:k?.ws || emptyClub(), base:k?.base || freshBase(), gone:k?.gone || { matches:[], players:[] } };
  if (!cur.ws.club) { cur.ws.club = cleanClub({ name:c.name }); cur.base.club = print(packClub(cur.ws.club)); await sync(true); } else { keep(); sync(); }
  return cur;
}
/** Puts a club that lives in this browser online, with everything in it. */
export async function publish(ws) {
  const c = packClub(ws.club), id = must(await sb.rpc('create_club', { p_name:c.name, p_ground:c.ground, p_colour:c.colour, p_split:c.split, p_impeded:c.impeded })); await refreshClubs();
  while (busy) await busy; cur = { ...clubs.find(x => x.id === id), ws:structuredClone(ws), base:{ ...freshBase(), club:print(c) }, gone:{ matches:[], players:[] } }; keep(); hooks.opened?.(); await sync(); return id;
}

/* ---------- syncing ---------- */
const set = s => { if (state !== s) { state = s; hooks.status?.(); } };
export function changed() { const ok = keep(); set(waiting().count ? 'waiting' : 'saved'); clearTimeout(timer); timer = setTimeout(() => sync(), 1200); return ok; }
export const forget = (kind, id) => { if (!cur) return; if (cur.base[kind][id]) cur.gone[kind].push(id); delete cur.base[kind][id]; };
export function sync(first) { if (!cur || !user) return Promise.resolve(); if (busy) { clearTimeout(timer); timer = setTimeout(() => sync(), 800); return busy; } return busy = run(first).finally(() => { busy = null; }); }
async function run(first) {
  const c = cur; clearTimeout(timer);
  try {
    if (waiting(c).count) set('saving'); await push(c); const news = await pull(c); if (c !== cur) return; keep(); const left = waiting(c).count; set(left ? 'waiting' : 'saved'); if (left) timer = setTimeout(() => sync(), 1200); if (news) hooks.news?.();
  } catch (e) {
    if (c !== cur) return; keep(); const refused = ['42501', 'PGRST301', 'PGRST302', 'PGRST303'].includes(e?.code) || e?.status === 401;
    if (refused || e?.message === 'no club') { set('refused'); try { await refreshClubs(); if (!clubs.some(x => x.id === c.id)) hooks.lost?.(); else hooks.news?.(); } catch {} } else set(e?.code ? 'problem' : 'offline');
    timer = setTimeout(() => sync(), 15000); if (first) throw e;
  }
}
async function push(c) {
  for (const id of [...c.gone.matches]) { must(await sb.rpc('delete_match', { p_club:c.id, p_id:id })); c.gone.matches = c.gone.matches.filter(x => x !== id); }
  for (const id of [...c.gone.players]) { must(await sb.rpc('erase_player', { p_club:c.id, p_id:id })); c.gone.players = c.gone.players.filter(x => x !== id); }
  const w = waiting(c);
  if (w.club) { const p = packClub(c.ws.club), h = print(p); if (!must(await sb.from('clubs').update(p).eq('id', c.id).select('id')).length) throw Object.assign(new Error(), { code:'42501' }); c.base.club = h; }
  if (w.players.length) { const rows = w.players.map(packPlayer); must(await sb.from('players').upsert(rows.map(r => ({ ...r, club_id:c.id })))); for (const r of rows) c.base.players[r.id] = print(r); }
  for (const m of w.matches) { const id = m.id, data = packMatch(m), h = print(data); if (c.ws.matches[id] !== m) continue;
    const v = must(await sb.rpc('save_match', { p_club:c.id, p_id:id, p_version:c.base.matches[id]?.v || 0, p_data:data }));
    if (v !== null) { if (c.ws.matches[id]) c.base.matches[id] = { v, h }; else if (!c.gone.matches.includes(id)) c.gone.matches.push(id); } else await keepBoth(c, m, id); }
}
/** Someone else changed or deleted this match first. Theirs keeps its place; this one becomes a separate copy. */
async function keepBoth(c, m, id) {
  const [theirs] = must(await sb.rpc('get_matches', { p_club:c.id, p_ids:[id] })); if (c.ws.matches[id] !== m) return;
  if (!theirs) { delete c.base.matches[id]; return; }
  const t = unpackMatch(id, theirs.data, c.ws.players); m.id = uid(); m.copy = true; c.ws.matches[m.id] = m; c.ws.matches[id] = t; c.base.matches[id] = { v:theirs.version, h:print(packMatch(t)) }; hooks.conflict?.(id, m);
}
async function pull(c) {
  const [club, players, list] = await Promise.all([sb.from('clubs').select('name, ground, colour, split, impeded').eq('id', c.id), sb.from('players').select('id, name, position, number, archived').eq('club_id', c.id).limit(1000), sb.rpc('list_matches', { p_club:c.id })]).then(r => r.map(must));
  if (!club[0]) throw new Error('no club'); let news = false; const ws = c.ws, clean = (now, was) => now === was;
  const nc = cleanClub(club[0]), ch = print(packClub(nc)); if (ch !== c.base.club && clean(print(packClub(ws.club)), c.base.club)) { ws.club = nc; c.base.club = ch; news = true; }
  const seen = new Set();
  for (const r of players.map(cleanPlayer)) { seen.add(r.id); if (c.gone.players.includes(r.id)) continue; const h = print(packPlayer(r)), i = ws.players.findIndex(p => p.id === r.id); if (h === c.base.players[r.id]) continue;
    if (i < 0) ws.players.push(r); else if (clean(print(packPlayer(ws.players[i])), c.base.players[r.id])) ws.players[i] = r; else continue;
    c.base.players[r.id] = h; news = true; for (const m of Object.values(ws.matches)) for (const p of m.players) if (p.pid === r.id) p.name = r.name; }
  for (const id of Object.keys(c.base.players)) if (!seen.has(id)) { ws.players = ws.players.filter(p => p.id !== id); delete c.base.players[id]; news = true; for (const m of Object.values(ws.matches)) for (const p of m.players) if (p.pid === id) Object.assign(p, { pid:null, name:`Player ${p.no}` }); }
  const scoring = hooks.scoring?.(), idle = id => id !== scoring && (!ws.matches[id] || clean(print(packMatch(ws.matches[id])), c.base.matches[id]?.h)), want = list.filter(r => r.version !== c.base.matches[r.id]?.v && !c.gone.matches.includes(r.id) && idle(r.id)).map(r => r.id);
  for (let i = 0; i < want.length; i += 20) for (const r of must(await sb.rpc('get_matches', { p_club:c.id, p_ids:want.slice(i, i + 20) }))) { if (!idle(r.id) || c.gone.matches.includes(r.id)) continue; let m; try { m = unpackMatch(r.id, r.data, ws.players); } catch { continue; } ws.matches[r.id] = m; c.base.matches[r.id] = { v:r.version, h:print(packMatch(m)) }; news = true; }
  const there = new Set(list.map(r => r.id)); for (const id of Object.keys(c.base.matches)) if (!there.has(id) && idle(id)) { delete ws.matches[id]; delete c.base.matches[id]; news = true; }
  return news;
}

/* ---------- people ---------- */
export async function people() { const [members, invites] = await Promise.all([sb.from('members').select('user_id, role, player_id, email').eq('club_id', cur.id).order('email'), sb.from('invites').select('id, email, role, player_id, expires_at').eq('club_id', cur.id).order('email')]); return { members:must(members), invites:must(invites) }; }
export async function invite(email, role, playerId) { await sync(); must(await sb.from('invites').insert({ club_id:cur.id, email:email.trim().toLowerCase(), role, player_id:playerId || null })); }
export const cancelInvite = async id => must(await sb.from('invites').delete().eq('id', id));
export const setMember = async (id, role, playerId) => { must(await sb.rpc('set_member', { p_club:cur.id, p_user:id, p_role:role, p_player:playerId || null })); await refreshClubs(); };
