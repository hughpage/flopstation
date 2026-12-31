// Copies the static site and match data to dist/, which Azure Static Web Apps serves.
import { cpSync, rmSync } from 'node:fs';
const at = p => new URL(`../${p}`, import.meta.url);
rmSync(at('dist'), { recursive: true, force: true });
cpSync(at('src'), at('dist'), { recursive: true });
cpSync(at('data/match.json'), at('dist/match.json'));
console.log('Built dist/');
