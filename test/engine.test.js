import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeRng } from '../src/engine/rng.js';
import { makeRatings, matchupKey } from '../src/engine/ratings.js';
import { PRESETS, buildField, fieldProblem } from '../src/engine/field.js';
import { availableBowlers, bowlBall, createMatch, current, finishBall, maxDeep, maxOversEach, needsBowler, pickKeeper, pickXI, setBowler, startChase, xiProblem } from '../src/engine/match.js';
import { aiBowler, aiField, aiPlan, aiRun, aiShot } from '../src/engine/ai.js';
import { playInnings } from '../src/engine/auto.js';
import { pack, record, unpack } from '../src/engine/save.js';

const data = JSON.parse(fs.readFileSync(new URL('../src/data/teams.json', import.meta.url)));
const teams = data.teams.map((t) => ({ ...t, xi: pickXI(t.squad) }));
const match = (seed, overs = 20, a = 0, b = 1) => createMatch({ first: teams[a], second: teams[b], overs, league: data.league, seed });
const find = (n) => teams.flatMap((t) => t.squad).find((p) => p.name === n);

test('every team has a legal XI', () => {
  for (const t of teams) assert.equal(xiProblem(t.xi), null, t.name);
});
test('every preset is legal in and out of the powerplay', () => {
  for (const k in PRESETS) for (const max of [2, 5]) {
    assert.equal(buildField(k, max).length, 9);
    assert.equal(fieldProblem(buildField(k, max), max), null, `${k} with ${max} out`);
  }
});
test('matchups know which way the ball turns', () => {
  const off = { kind: 'spin', arm: 'R', wrist: false }, leg = { kind: 'spin', arm: 'R', wrist: true }, slowLeft = { kind: 'spin', arm: 'L', wrist: false };
  assert.deepEqual([off, leg, slowLeft].map((b) => matchupKey(b, 'R')), ['spinIn', 'spinAway', 'spinAway']);
  assert.deepEqual([off, leg, slowLeft].map((b) => matchupKey(b, 'L')), ['spinAway', 'spinIn', 'spinIn']);
});
test('ratings reflect real strengths', () => {
  const r = makeRatings(data.league), bumrah = r.bowler(find('JJ Bumrah'));
  assert.ok(bumrah.economy < 0.9);
  assert.ok(r.batter(find('Abhishek Sharma')).score > 1.1);
  assert.ok(r.batter(find('Mustafizur Rahman')).out > 1.3);
});
test('the books balance and the laws hold in every innings', () => {
  for (let seed = 1; seed <= 72; seed++) {
    const m = match(seed, [5, 10, 20][seed % 3], seed % 9, (seed + 1 + (seed % 8)) % 9 === seed % 9 ? (seed + 1) % 9 : (seed + 1 + (seed % 8)) % 9);
    playInnings(m); playInnings(m);
    assert.ok(m.result);
    for (const i of m.innings) {
      const sum = (l, f) => l.reduce((s, x) => s + f(x), 0), figs = [...i.bowl.values()];
      assert.equal(sum(i.bat, (b) => b.runs) + i.extras, i.runs);
      assert.equal(sum(figs, (f) => f.runs), i.runs);
      assert.equal(sum(figs, (f) => f.balls), i.balls);
      assert.equal(sum(i.bat, (b) => b.balls), i.balls);
      assert.equal(i.bat.filter((b) => b.out).length, i.wickets);
      assert.equal(sum(figs, (f) => f.wickets), i.bat.filter((b) => b.out && b.out.how !== 'run out').length);
      assert.ok(figs.every((f) => f.balls <= maxOversEach(m) * 6));
      assert.ok(i.wickets === 10 || i.balls === m.overs * 6 || i.runs >= i.target);
      const overs = i.log.filter((e) => e.endOver).map((e) => e.bowler.id);
      overs.forEach((b, k) => k && assert.notEqual(b, overs[k - 1], 'no back-to-back overs'));
      for (const b of i.bat) if (b.out?.how === 'stumped') assert.equal(b.out.by, pickKeeper(i.bowlingTeam.xi));
    }
  }
});
test('illegal fields and tired-out bowlers are refused', () => {
  const m = match(3, 5);
  assert.throws(() => bowlBall(m, {}, {}, []), /Choose a bowler/);
  setBowler(m, aiBowler(m));
  assert.throws(() => bowlBall(m, aiPlan(m), {}, buildField('death', 5)), /only 2 allowed/);
  while (!needsBowler(current(m))) {
    const p = aiPlan(m), f = aiField(m, p);
    finishBall(m, bowlBall(m, p, { intent: 'defend', zone: 'merit', guess: 'none' }, f));
  }
  assert.ok(!availableBowlers(m).some((p) => p.id === current(m).lastBowler));
});
test('a saved match replays to the same state', () => {
  const m = match(11, 5);
  for (let n = 0; n < 45; n++) {
    if (current(m).done) { if (m.innings.length > 1) break; startChase(m); }
    if (needsBowler(current(m))) setBowler(m, aiBowler(m));
    const plan = aiPlan(m), field = aiField(m, plan), shot = aiShot(m, field), state = m.rng.state, id = current(m).bowler.id;
    const res = bowlBall(m, plan, shot, field), go = !!res.risky && aiRun(m, res.risky);
    record(m, id, plan, shot, field, state, go);
    finishBall(m, res, go);
  }
  const back = unpack(JSON.parse(JSON.stringify(pack(m, {}))), data);
  assert.ok(back);
  const view = (x) => x.innings.map((i) => [i.runs, i.wickets, i.balls, i.striker, i.bat.map((b) => [b.runs, b.balls, b.out?.how])]);
  assert.deepEqual(view(back), view(m));
  assert.equal(back.rng.state, m.rng.state);
});
test('scoring stays realistic and tactics matter', () => {
  let runs = 0, balls = 0, wickets = 0, n = 0;
  for (let seed = 1; seed <= 90; seed++) {
    const m = match(seed * 31, 20, seed % 9, (seed + 4) % 9);
    playInnings(m); playInnings(m);
    for (const i of m.innings) { runs += i.runs; balls += i.balls; wickets += i.wickets; n++; }
  }
  const rate = (6 * runs) / balls;
  assert.ok(rate > 7.8 && rate < 9.4, `run rate ${rate}`);
  assert.ok(wickets / n > 5.8 && wickets / n < 8.4, `wickets ${wickets / n}`);
});
test('the seeded generator is repeatable', () => {
  const a = makeRng(9), b = makeRng(9);
  assert.deepEqual([a.next(), a.normal()], [b.next(), b.normal()]);
});
