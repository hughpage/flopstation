// Usage: npm run import -- <export.xml> <squad label group> <kickoff1,kickoff2> <halfEnd1,halfEnd2>
import { readFileSync, writeFileSync } from 'node:fs';
import { convert } from './convert.mjs';
const [file, squadGroup, starts, ends] = process.argv.slice(2);
if (!ends) { console.error('Usage: npm run import -- <export.xml> <squad label group> <kickoff1,kickoff2> <halfEnd1,halfEnd2>'); process.exit(1); }
const nums = s => s.split(',').map(Number);
const { skipped, ...m } = convert(readFileSync(file, 'utf8'), { squadGroup, us:'Kestrels', them:'Harbour', kickOffs:nums(starts), halfEnds:nums(ends) });
const rows = a => '[\n' + a.map(x => JSON.stringify(x)).join(',\n') + '\n]';
writeFileSync(new URL('../data/match.json', import.meta.url), `{"match":${JSON.stringify(m.match)},\n"players":${rows(m.players)},\n"events":${rows(m.events)}}\n`);
console.log(`Imported ${m.events.length} of ${m.match.rawEvents} events. Not imported:`, skipped);
