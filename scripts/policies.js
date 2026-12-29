// Checks that no single repeated choice beats playing the situation.
import fs from 'node:fs';
import { bowlBall, createMatch, current, finishBall, needsBowler, pickXI, setBowler, phase, maxDeep } from '../src/engine/match.js';
import { aiBowler, aiField, aiPlan, aiRun, aiShot } from '../src/engine/ai.js';
import { buildField } from '../src/engine/field.js';
const data = JSON.parse(fs.readFileSync(new URL('../src/data/teams.json', import.meta.url)));
const T = data.teams.map((t) => ({ ...t, xi: pickXI(t.squad) }));
export function policyTest(over, { bat, bowl }, n = 5) {
  let r = 0, w = 0, k = 0;
  for (const a of T) for (const b of T) if (a !== b) for (let i = 0; i < n; i++) {
    const m = createMatch({ first: a, second: b, overs: over, league: data.league, seed: ++k * 7919 });
    const inn = current(m);
    while (!inn.done) {
      if (needsBowler(inn)) setBowler(m, aiBowler(m));
      let plan = aiPlan(m), field = aiField(m, plan);
      if (bowl) ({ plan = plan, field = field } = bowl(m, plan, field));
      const res = bowlBall(m, plan, bat?.(m, field) ?? aiShot(m, field), field);
      finishBall(m, res, !!res.risky && aiRun(m, res.risky));
    }
    r += inn.runs; w += inn.wickets;
  }
  return `${(r / k).toFixed(0)} for ${(w / k).toFixed(1)}`;
}
const s = (intent, zone = 'merit', guess = 'none') => () => ({ intent, zone, guess });
const settled = (m) => { const i = current(m), b = i.bat[i.striker].balls, f = i.balls / (m.overs * 6); return { intent: f > 0.75 ? (i.wickets < 8 ? 'slog' : 'attack') : b < 8 ? 'rotate' : 'attack', zone: 'merit', guess: 'none' }; };
const out = [];
for (const o of process.argv.slice(2).map(Number).filter(Boolean).concat(process.argv[2] ? [] : [20, 5])) {
  out.push(['--', `${o} overs`], ['computer', policyTest(o, {})]);
  for (const i of ['defend', 'rotate', 'attack', 'slog']) out.push(['always ' + i, policyTest(o, { bat: s(i) })]);
  out.push(['get in, then attack', policyTest(o, { bat: settled })]);
  out.push(['slog straight', policyTest(o, { bat: s('slog', 'straight') })], ['attack, guess good', policyTest(o, { bat: s('attack', 'merit', 'good') })], ['attack, guess full', policyTest(o, { bat: s('attack', 'merit', 'full') })]);
  for (const length of ['yorker', 'full', 'good', 'short']) out.push(['bowl only ' + length, policyTest(o, { bowl: () => ({ plan: { length, line: 'off', variation: 'stock' } }) })]);
  for (const line of ['wide', 'stumps', 'leg']) out.push(['bowl only good, ' + line, policyTest(o, { bowl: () => ({ plan: { length: 'good', line, variation: 'stock' } }) })]);
  for (const v of ['change', 'move']) out.push(['bowl only ' + v, policyTest(o, { bowl: (m, p) => ({ plan: { ...p, variation: v } }) })]);
  for (const f of ['standard', 'attack', 'death', 'ring']) out.push(['field always ' + f, policyTest(o, { bowl: (m) => ({ field: buildField(f, maxDeep(m)) }) })]);
}
console.log(out.map(([a, b]) => a.padEnd(26) + b).join('\n'));
