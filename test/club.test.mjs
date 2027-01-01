import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as K from '../src/club.js';
import { newMatch, minutesPlayed, onField } from '../src/scoring.js';
import { makeDemo } from '../src/demo.js';
const analyst = JSON.parse(readFileSync(new URL('../data/match.json', import.meta.url)));
const demo = () => makeDemo(analyst);
const ws2 = () => { const w = K.emptyClub(); w.club = { name:'A' }; const sam = K.addPlayer(w, 'Sam', { number:7 }), jo = K.addPlayer(w, 'Jo', { number:20 }); return { w, sam, jo }; };
const played = (id, date, sheet, events) => ({ ...newMatch('A', 'B', sheet, id), date, final:null, marks:[0, 2400, 3000, 5400], events:events.map((e, i) => ({ id:i + 1, t:10 + i, team:'us', ...e })) });

test('a player keeps one history when their number changes', () => {
  const { w, sam, jo } = ws2(), S = (no, p) => ({ no, pid:p.id, name:p.name });
  w.matches.a = played('a', '2026-03-01', [S(7, sam), S(20, jo)], [{ type:'tackle', outcome:'made', player:7 }]);
  w.matches.b = played('b', '2026-03-08', [S(7, jo), S(20, sam)], [{ type:'tackle', outcome:'missed', player:20 }, { type:'tackle', outcome:'made', player:7 }, { type:'sub', player:7, on:20 }]);
  const x = K.playerLines(K.listMatches(w)).get(sam.id);
  assert.equal(x.attempts, 2); assert.equal(x.tackles, 1); assert.equal(x.apps, 2); assert.equal(x.starts, 1); assert.deepEqual(x.games.map(g => g.no), [7, 20]);
});
test('only complete, hand-scored matches count towards the season', () => {
  const { w } = ws2(), m = played('a', '2026-03-01', [], [{ type:'penalty' }]);
  assert.ok(K.counts(m)); assert.ok(!K.counts({ ...m, marks:[0, 1] })); assert.ok(!K.counts({ ...m, analyst:true })); assert.ok(!K.counts({ ...m, marks:[], events:[], final:{ us:1, them:0 } }));
});
test('match states and results', () => {
  const m = { ...newMatch('A', 'B', [], 'x'), date:'2026-05-01' };
  assert.equal(K.status(m, '2026-04-01'), 'fixture'); assert.equal(K.status(m, '2026-06-01'), 'todo'); assert.equal(K.result(m), null);
  m.final = { us:10, them:5 }; assert.equal(K.status(m), 'result'); assert.deepEqual(K.record([m]), { won:1, drawn:0, lost:0, for:10, against:5, played:1 });
  m.marks = [0, 1, 2, 3]; assert.ok(K.mismatch(m));
});
test('seasons follow the calendar year or run from August', () => {
  assert.equal(K.seasonOf('2026-09-05', false), '2026'); assert.equal(K.seasonOf('2026-09-05', true), '2026/27'); assert.equal(K.seasonOf('2027-02-01', true), '2026/27'); assert.equal(K.seasonOf('1999-10-01', true), '1999/00');
});
test('a new team sheet copies the previous match, without archived players', () => {
  const { w, sam, jo } = ws2(); w.matches.a = played('a', '2026-03-01', [{ no:9, pid:sam.id, name:'Sam' }, { no:10, pid:jo.id, name:'Jo' }], []);
  jo.archived = true; const { sheet, from } = K.startSheet(w, '2026-03-08');
  assert.equal(from.id, 'a'); assert.equal(sheet.find(s => s.no === 9).pid, sam.id); assert.equal(sheet.find(s => s.no === 10).pid, null); assert.equal(sheet.length, 15);
  assert.equal(K.startSheet(w, '2026-02-01').from, null); assert.equal(K.startSheet(w, '2026-02-01').sheet.find(s => s.no === 7).pid, sam.id);
});
test('picking someone already in another shirt swaps the two', () => {
  const { sam, jo } = ws2(), sheet = [{ no:7, pid:sam.id, name:'Sam' }, { no:20, pid:jo.id, name:'Jo' }];
  assert.equal(K.setShirt(sheet, 7, jo), 20); assert.deepEqual(sheet.map(s => s.name), ['Jo', 'Sam']);
  K.setShirt(sheet, 7, null); assert.equal(sheet[0].pid, null);
});
test('erasing a player removes their name but not team totals', () => {
  const { w, sam } = ws2(); w.matches.a = played('a', '2026-03-01', [{ no:7, pid:sam.id, name:'Sam' }], [{ type:'tackle', outcome:'made', player:7 }]);
  K.renamePlayer(w, sam.id, 'Samuel'); assert.equal(w.matches.a.players[0].name, 'Samuel');
  K.erasePlayer(w, sam.id); assert.doesNotMatch(JSON.stringify(w), /Sam/); assert.equal(K.line(w.matches.a.events).tackles, 1);
});
test('matches from the first version carry over, sharing players by name', () => {
  const v1 = n => ({ ...newMatch('Oak', 'Elm', [{ no:n, name:'Sam Smith' }, { no:2, name:'Player 2' }], `1234-${n}`), updated:1.7e12 + n });
  const w = K.fromV1({ a:v1(7), b:v1(20) });
  assert.equal(Object.keys(w.matches).length, 2); assert.equal(w.players.length, 1); assert.equal(w.club.name, 'Oak'); assert.ok(Object.values(w.matches).every(m => /^\d{4}-\d\d-\d\d$/.test(m.date) && m.players[0].pid === w.players[0].id));
  assert.equal(K.fromV1(null).club, null);
});
test('numbers and names are separate, and mistakes are explained', () => {
  const { w } = ws2(), bad = r => K.checkRows(w, r).error;
  const { rows } = K.checkRows(w, [{ no:'9', name:'Ann Lee' }, { no:'', name:'Bob Ray' }, { no:'12', name:' ' }]); K.addRows(w, rows); assert.deepEqual(w.players.slice(2).map(p => [p.name, p.number]), [['Ann Lee', 9], ['Bob Ray', null]]);
  assert.match(bad([{ no:'', name:'17. John' }]), /own box/); assert.match(bad([{ no:'4', name:'X' }, { no:'4', name:'Y' }]), /Two players/); assert.match(bad([{ no:'7', name:'Z' }]), /Sam already/); assert.match(bad([{ no:'', name:'sam' }]), /twice/); assert.match(bad([{ no:'x', name:'Z' }]), /1 to 99/);
  assert.deepEqual(K.splitPaste('9\tAnn Lee\n17. Bob\r\n\nCat Dee'), [{ no:'9', name:'Ann Lee' }, { no:'17', name:'Bob' }, { no:null, name:'Cat Dee' }]);
});
test('matches sent online leave out squad names and come back the same', async () => {
  const { packMatch, unpackMatch, print } = await import('../src/cloud.js'), { w, sam } = ws2(), m = { ...played('a', '2026-03-01', [{ no:7, pid:sam.id, name:'Sam' }, { no:8, pid:null, name:'Guest' }, { no:9, pid:null, name:'Player 9' }], [{ type:'tackle', level:2, outcome:'made', player:7 }]), side:'home', ground:'', competition:'' };
  const sent = packMatch(m); assert.doesNotMatch(JSON.stringify(sent), /Sam/); const back = unpackMatch('a', JSON.parse(JSON.stringify(sent)), w.players); assert.deepEqual(back.players.map(p => p.name), ['Sam', 'Guest', 'Player 9']); assert.equal(print(packMatch(back)), print(sent));
  assert.equal(print({ a:1, b:[{ c:1, d:2 }] }), print({ b:[{ d:2, c:1 }], a:1 })); assert.ok(!K.counts({ ...m, copy:true }));
});
test('backups round-trip, and damaged ones are refused', () => {
  const { w, sam } = ws2(); w.matches.a = { ...played('a', '2026-03-01', [{ no:7, pid:sam.id, name:'Sam' }], [{ type:'tackle', level:2, outcome:'made', player:7 }]), side:'home', ground:'', competition:'' };
  const b = K.readBackup(K.writeBackup(w)); assert.equal(K.playerLines(K.listMatches(b)).get(sam.id).tackles, 1); assert.equal(b.players.length, 2);
  for (const bad of ['{}', 'x', K.writeBackup({ ...w, players:[{ id:'<b>', name:'x' }] }), K.writeBackup({ ...w, matches:{ a:{ us:1 } } })]) assert.throws(() => K.readBackup(bad));
});
test('demo season is repeatable, adds up, and never puts an absent player in the action', () => {
  const a = demo(), b = demo(); assert.equal(JSON.stringify(a), JSON.stringify(b));
  const full = K.listMatches(a).filter(K.counts); assert.equal(full.length, 11);
  for (const m of full) { assert.equal(m.players.length, 23); assert.equal(new Set(m.players.map(p => p.pid)).size, 23); const mins = minutesPlayed(m); assert.ok(Object.values(mins).every(x => x >= 0 && x < 100));
    for (const e of m.events) { assert.ok(e.t >= m.marks[0] && e.t <= m.marks[3] + 80); if (e.player && e.type !== 'sub') assert.ok(onField(m, e.t).has(e.player), `${m.id} ${e.type} ${e.player} at ${e.t}`); } }
  const numbers = new Set(full.flatMap(m => m.players.filter(p => p.pid === 'demo3').map(p => p.no))); assert.ok(numbers.size > 1, 'numbers change week to week');
  const t = K.teamLines(full); console.log(t.map(x => `${x.m.them} ${K.result(x.m).us}-${K.result(x.m).them} tk${x.line.tacklePct} pen${x.line.penalties} lo${x.line.lineoutPct} sc${x.line.scrumsWon}/${x.line.scrums} err${x.line.errors} n${x.m.events.length}`).join('\n'));
});
