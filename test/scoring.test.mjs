import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/scoring.js';
import * as S from '../src/stats.js';
const act = id => C.ACTIONS.find(a => a.id === id), opt = (id, label) => act(id).options.find(o => o[0] === label)[1];
const squad = C.parseSquad(Array.from({ length:23 }, (_, i) => i + 1).join('\n')).players;
const match = () => C.newMatch('A', 'B', squad, 'x');
const add = (m, id, answers, t) => m.events.push(C.buildEvent(act(id), answers, t, m.events.length + 1));

test('each button and shortcut is unique', () => { assert.equal(C.ACTIONS.length, 12); assert.equal(new Set(C.ACTIONS.map(a => a.key)).size, 12); });
test('opposition events never ask for a player', () => {
  assert.equal(C.nextStep(act('penalty'), { team:'them' }), 'option'); assert.equal(C.nextStep(act('penalty'), { team:'us' }), 'player');
  assert.equal(C.nextStep(act('score'), { team:'us', option:opt('score', 'Penalty try') }), null);
});
test('"not sure" still completes the event for our team', () => {
  assert.equal(C.nextStep(act('won'), { player:null }), null);
  const e = C.buildEvent(act('won'), { player:null }, 5, 1); assert.equal(e.team, 'us'); assert.ok(!('player' in e));
});
test('points add up', () => {
  const m = match(); for (const l of ['Try', 'Conversion', 'Missed conversion', 'Penalty goal', 'Missed penalty', 'Drop goal']) add(m, 'score', { team:'us', option:opt('score', l), player:10 }, 10);
  add(m, 'score', { team:'them', option:opt('score', 'Penalty try') }, 20);
  assert.equal(S.score(m.events, 'us'), 13); assert.equal(S.score(m.events, 'them'), 7);
});
test('squad lines are parsed, and bad lines reported', () => {
  const r = C.parseSquad('7 Sam Smith\n10. Jo\n7 Twice\nNo number\n3');
  assert.deepEqual(r.players.map(p => [p.no, p.name]), [[3, 'Player 3'], [7, 'Sam Smith'], [10, 'Jo']]); assert.deepEqual(r.bad, ['7 Twice', 'No number']);
});
test('minutes follow substitutions and skip half-time', () => {
  const m = match(); assert.equal(C.minutesPlayed(m), null);
  m.marks = [0, 2400, 3000, 5400]; add(m, 'sub', { off:9, on:21 }, 4200);
  const x = C.minutesPlayed(m); assert.equal(x[1], 80); assert.equal(x[9], 60); assert.equal(x[21], 20); assert.equal(x[22], 0);
  add(m, 'sub', { off:21, on:9 }, 4800); assert.equal(C.minutesPlayed(m)[9], 70);
  assert.ok(C.onField(m).has(9)); assert.ok(C.onField(m, 4500).has(21));
});
test('a report works before half-time and is in time order', () => {
  const m = match(); add(m, 'tackle', { player:7, option:opt('tackle', 'Made') }, 90); add(m, 'tackle', { player:7, option:opt('tackle', 'Missed') }, 30); m.marks = [10];
  const r = C.toReport(m); assert.equal(r.match.halves.length, 1); assert.deepEqual(r.events.map(e => e.t), [30, 90]); assert.equal(S.tackles(r.events).pct, 50); assert.equal(S.clock(95, r.match.halves).minute, 2);
});
test('match files round-trip, and bad files are refused', () => {
  const m = match(); add(m, 'card', { team:'us', player:4, option:opt('card', 'Yellow') }, 60); m.marks = [5];
  const back = C.readMatchFile(C.writeMatchFile(m)); assert.deepEqual(back.events, m.events); assert.deepEqual(back.players, m.players.map(p => ({ ...p, pid:null })));
  for (const bad of ['{}', 'nope', C.writeMatchFile({ ...m, events:[{ id:1, t:'<b>', type:'card', team:'us' }] }), C.writeMatchFile({ ...m, events:[{ id:1, t:1, type:'nonsense', team:'us' }] })]) assert.throws(() => C.readMatchFile(bad));
});
