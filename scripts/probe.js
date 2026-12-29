// What each intent is worth against an average bowler and the standard field.
import { simulateBall, INTENTS } from '../src/engine/ball.js';
import { buildField } from '../src/engine/field.js';
import { makeRng } from '../src/engine/rng.js';
const rng = makeRng(5);
export function run(over, shot, n = 12000) {
  let r = 0, w = 0, d = 0, f = 0, s = 0, one = 0;
  for (let i = 0; i < n; i++) {
    const x = simulateBall({ plan: { length: 'good', line: 'off', variation: 'stock' }, field: buildField('standard', 5), match: { score: 1, out: 1 }, accuracy: 0.72, kind: 'pace', faced: 10, ...over, shot: { intent: 'rotate', zone: 'merit', guess: 'none', ...shot } }, rng);
    if (x.wicket) w++; else { r += x.safe; d += !x.safe; f += x.safe === 4; s += x.safe === 6; one += x.safe === 1; }
  }
  return `SR ${(100 * r / n).toFixed(0).padStart(4)}  out every ${(n / w).toFixed(0).padStart(4)}  dot ${(100 * d / n).toFixed(0)}%  1s ${(100 * one / n).toFixed(0)}%  4s ${(100 * f / n).toFixed(1)}%  6s ${(100 * s / n).toFixed(1)}%`;
}
console.log('\nintent');
for (const intent in INTENTS) console.log(intent.padEnd(8), run({}, { intent }));
console.log('\nattack against each length: react / guessed right / guessed wrong');
for (const length of ['yorker', 'full', 'good', 'short']) {
  const g = length === 'yorker' ? 'full' : length, plan = { length, line: 'off', variation: 'stock' };
  console.log(length.padEnd(8), run({ plan }, { intent: 'attack' }), '\n   right', run({ plan }, { intent: 'attack', guess: g }), '\n   wrong', run({ plan }, { intent: 'attack', guess: g === 'short' ? 'full' : 'short' }));
}
console.log('\nattack through covers by field');
for (const k of ['standard', 'attack', 'ring', 'death', 'short', 'wide', 'spin']) console.log(k.padEnd(8), run({ field: buildField(k, 5) }, { intent: 'attack', zone: 'covers' }));
