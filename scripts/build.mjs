// Copies the static site, match data and the sign-in library to dist/, which Azure Static Web Apps serves.
import { cpSync, rmSync, mkdirSync, writeFileSync, copyFileSync, readFileSync } from 'node:fs';
const at = p => new URL(`../${p}`, import.meta.url);
rmSync(at('dist'), { recursive: true, force: true });
cpSync(at('src'), at('dist'), { recursive: true });
copyFileSync(at('data/match.json'), at('dist/match.json'));
copyFileSync(at('staticwebapp.config.json'), at('dist/staticwebapp.config.json'));
mkdirSync(at('dist/vendor'));
copyFileSync(at('node_modules/@supabase/supabase-js/dist/umd/supabase.js'), at('dist/vendor/supabase.js'));
// For testing against another project without editing src/config.js.
const { SUPABASE_URL: url, SUPABASE_KEY: key } = process.env;
if (url && key) writeFileSync(at('dist/config.js'), `export const CLOUD = ${JSON.stringify({ url, key })};\n`);
// A secret key in the page would let anyone past every access rule.
const config = readFileSync(at('dist/config.js'), 'utf8'), jwt = config.match(/ey[\w-]+\.(ey[\w-]+)\./);
if (/sb_secret_/.test(config) || (jwt && JSON.parse(Buffer.from(jwt[1], 'base64url')).role !== 'anon')) { rmSync(at('dist'), { recursive: true, force: true }); throw new Error('src/config.js holds a secret key. Use the publishable (anon) key, and replace the secret one in Supabase.'); }
console.log('Built dist/');
