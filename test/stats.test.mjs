import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../src/stats.js';
import { convert } from '../scripts/convert.mjs';
const D = JSON.parse(readFileSync(new URL('../data/match.json', import.meta.url)));

test('score rebuilt from events is 37-27', () => {
  assert.equal(S.score(D.events, 'us'), 37); assert.equal(S.score(D.events, 'them'), 27);
});
test('missed kicks score nothing', () => assert.equal(S.points({ type:'conversion', outcome:'missed' }), 0));
test('the impeded rule changes tackle success, not attempts', () => {
  const a = S.tackles(D.events), b = S.tackles(D.events, true);
  assert.equal(a.all.length, b.all.length);
  assert.equal(a.completed.length + a.impeded.length + a.missed.length, a.all.length);
  assert.equal(a.pct, 58); assert.equal(b.pct, 82);
});
test('player tackles add up to the team total', () => {
  const sum = D.players.reduce((n, p) => n + S.tackles(D.events.filter(e => e.player === p.no)).all.length, 0);
  assert.equal(sum, S.tackles(D.events).all.length);
});
test('set pieces go to the team with the ball; resets are not counted', () => {
  assert.equal(S.lineouts(D.events, 'us').all.length, 9); assert.equal(S.lineouts(D.events, 'us').won.length, 7);
  assert.equal(S.scrums(D.events, 'us').all.length, 7);
});
test('clock restarts in the second half', () => {
  const h = [{ start:300, end:3500 }, { start:4000, end:7000 }];
  assert.deepEqual(S.clock(300, h), { half:1, minute:1 }); assert.deepEqual(S.clock(4065, h), { half:2, minute:2 });
});
test('importing never keeps the real names', () => {
  const xml = `<file><instance><start>5</start><end>9</end><code>TACKLE</code><label><text>MADE</text><group>1ST ACTIVE</group></label><label><text>7-Real\nPerson</text><group>Real Club</group></label></instance></file>`;
  const m = convert(xml, { squadGroup:'Real Club', us:'A', them:'B', kickOffs:[0, 50], halfEnds:[40, 90] });
  assert.equal(m.events[0].player, 7); assert.equal(m.events[0].outcome, 'made');
  assert.doesNotMatch(JSON.stringify(m), /Real/);
});
