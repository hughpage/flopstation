// Plays computer-v-computer matches and compares them with the real numbers.
//   npm run calibrate -- [matches per pairing]
import fs from 'node:fs';
import { createMatch, pickXI } from '../src/engine/match.js';
import { playInnings } from '../src/engine/auto.js';
const data = JSON.parse(fs.readFileSync(new URL('../src/data/teams.json', import.meta.url)));
const n = Number(process.argv[2] ?? 6), teams = data.teams.map((t) => ({ ...t, xi: pickXI(t.squad) }));
const T = { inn: 0, runs: 0, wk: 0, balls: 0, extras: 0 }, how = {}, dist = {}, bat = {}, win = {}, bowl = {};
let seed = 1, chase = 0, games = 0;
for (const a of teams) for (const b of teams) if (a !== b) for (let i = 0; i < n; i++) {
  const m = createMatch({ first: a, second: b, overs: 20, league: data.league, seed: seed++ });
  playInnings(m); playInnings(m); games++;
  if (m.result.winner) { win[m.result.winner.name] = (win[m.result.winner.name] ?? 0) + 1; chase += m.result.winner === b; }
  for (const inn of m.innings) {
    T.inn++; T.runs += inn.runs; T.wk += inn.wickets; T.balls += inn.balls; T.extras += inn.extras;
    for (const e of inn.log) if (!e.wide) { dist[e.runs] = (dist[e.runs] ?? 0) + 1; if (e.wicket) how[e.wicket.how] = (how[e.wicket.how] ?? 0) + 1; }
    for (const x of inn.bat) { const s = (bat[x.p.id] ??= { p: x.p, r: 0, b: 0, o: 0 }); s.r += x.runs; s.b += x.balls; s.o += !!x.out; }
    for (const f of inn.bowl.values()) { const s = (bowl[f.p.id] ??= { p: f.p, r: 0, b: 0, w: 0 }); s.r += f.runs; s.b += f.balls; s.w += f.wickets; }
  }
}
const L = data.league.all;
console.log('innings', (T.runs / T.inn).toFixed(1), 'for', (T.wk / T.inn).toFixed(1), '| rate', (6 * T.runs / T.balls).toFixed(2), '| extras', (T.extras / T.inn).toFixed(1), '| chasing won', (100 * chase / games).toFixed(0) + '%');
const pct = (o, t) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +(100 * v / t).toFixed(1)]));
console.log('per ball %', pct(dist, T.balls), ' real: dot', (100 * L[5] / L[1]).toFixed(1), 'four', (100 * L[3] / L[1]).toFixed(1), 'six', (100 * L[4] / L[1]).toFixed(1));
console.log('wickets %', pct(how, T.wk), '| balls per bowler wicket real', (L[1] / L[2]).toFixed(1), 'sim', (T.balls / (T.wk - (how['run out'] ?? 0))).toFixed(1));
const corr = (xy) => { const k = xy.length, mx = xy.reduce((s, p) => s + p[0], 0) / k, my = xy.reduce((s, p) => s + p[1], 0) / k; let a = 0, b = 0, c = 0; for (const [x, y] of xy) { a += (x - mx) * (y - my); b += (x - mx) ** 2; c += (y - my) ** 2; } return (a / Math.sqrt(b * c)).toFixed(2); };
const B = Object.values(bat).filter((s) => s.p.bat.all?.[1] > 250 && s.b > 150), W = Object.values(bowl).filter((s) => s.p.bowl.all?.[1] > 250 && s.b > 150);
console.log('correlation with real: strike rate', corr(B.map((s) => [100 * s.r / s.b, 100 * s.p.bat.all[0] / s.p.bat.all[1]])), 'average', corr(B.map((s) => [s.r / s.o, s.p.bat.all[0] / s.p.bat.all[2]])), 'economy', corr(W.map((s) => [s.r / s.b, s.p.bowl.all[0] / s.p.bowl.all[1]])), 'wicket rate', corr(W.map((s) => [s.w / s.b, s.p.bowl.all[2] / s.p.bowl.all[1]])));
const mean = (f, l) => (l.reduce((s, x) => s + f(x), 0) / l.length).toFixed(1);
console.log('mean SR sim/real', mean((s) => 100 * s.r / s.b, B), mean((s) => 100 * s.p.bat.all[0] / s.p.bat.all[1], B));
console.log('win %', Object.fromEntries(teams.map((t) => [t.code, `${(100 * (win[t.name] ?? 0) / (2 * n * 8)).toFixed(0)} (real ${(100 * t.won / t.played).toFixed(0)})`])));
