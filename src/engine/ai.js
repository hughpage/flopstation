// The computer captain and the computer batter. Neither sees the other side's choice:
// they only use what a real opponent could see (the field, and what has happened so far).
import { clamp } from './rng.js';
import { ZONES, along, angleGap, angleOf, buildField, fieldProblem, outsideCircle, ropeDistance } from './field.js';
import { lengthGroup } from './ball.js';
import { availableBowlers, current, energy, maxDeep, maxOversEach, phase } from './match.js';

const tally = (list) => list.reduce((c, k) => ((c[k] = (c[k] ?? 0) + 1), c), {});

// ---- bowling side ----
export function aiBowler(m) {
  const inn = current(m), ph = phase(m), options = availableBowlers(m);
  const oversLeft = m.overs - inn.balls / 6;
  const score = (p) => {
    let wicket = 0, runs = 0;
    for (const i of [inn.striker, inn.nonStriker]) {
      const mu = m.ratings.matchup(inn.bat[i].p, p, ph);
      wicket += mu.out / 2; runs += mu.score / 2;
    }
    let s = 1.2 * (1 - runs) + 0.45 * wicket + 0.3 * energy(inn, p);
    if ((p.bowl.all?.[1] ?? 0) < 60) s -= 0.5;
    // Keep one good over from the best bowlers for the end.
    const left = maxOversEach(m) - (inn.bowl.get(p.id)?.balls ?? 0) / 6;
    if (ph !== 'death' && oversLeft > 5 && left === 1 && p.bowl_type.kind === 'pace') s -= 0.25;
    return s + m.rng.normal(0, 0.06);
  };
  // Never strand the innings: the remaining overs must be bowlable without back-to-back overs.
  const feasible = options.filter((p) => canFinish(m, p, oversLeft));
  return (feasible.length ? feasible : options).map((p) => [score(p), p]).sort((a, b) => b[0] - a[0])[0][1];
}
function canFinish(m, p, oversLeft) {
  const inn = current(m), after = Math.round(oversLeft) - 1;
  let supply = 0;
  for (const q of inn.bowlingTeam.xi) {
    if (!q.bowl_type) continue;
    const left = maxOversEach(m) - (inn.bowl.get(q.id)?.balls ?? 0) / 6 - (q === p ? 1 : 0);
    supply += Math.min(left, q === p ? Math.floor(after / 2) : Math.ceil(after / 2));
  }
  return supply >= after;
}

const LENGTH_MIX = {
  pace: { pp: { yorker: 8, full: 22, good: 50, short: 20 }, mid: { yorker: 10, full: 15, good: 48, short: 27 }, death: { yorker: 42, full: 13, good: 20, short: 25 } },
  spin: { pp: { yorker: 6, full: 22, good: 64, short: 8 }, mid: { yorker: 5, full: 25, good: 64, short: 6 }, death: { yorker: 20, full: 22, good: 50, short: 8 } },
};
export function aiPlan(m) {
  const inn = current(m), ph = phase(m), { kind } = inn.bowler.bowl_type;
  const w = { ...LENGTH_MIX[kind][ph] };
  if (kind === 'pace') w.short *= m.ratings.shortBallRisk(inn.bat[inn.striker].p) ** 2;
  // Avoid the length the batter keeps guessing.
  const guesses = tally(inn.shots.slice(-8).map((s) => s.guess));
  for (const l in w) w[l] /= 1 + 0.25 * (guesses[lengthGroup(l)] ?? 0);
  return {
    length: m.rng.weighted(w),
    line: m.rng.weighted(ph === 'death' ? { wide: 38, off: 22, stumps: 30, leg: 10 } : { wide: 14, off: 48, stumps: 28, leg: 10 }),
    variation: m.rng.weighted({ stock: 60, change: ph === 'pp' ? 12 : 25, move: ph === 'pp' || kind === 'spin' ? 30 : 5 }),
  };
}

/** Usually sets a field that suits the plan, but sometimes bluffs. */
export function aiField(m, plan) {
  const inn = current(m), ph = phase(m), s = inn.bat[inn.striker], { kind } = inn.bowler.bowl_type;
  let key = ph === 'death' ? 'death' : kind === 'spin' ? 'spin' : ph === 'pp' && s.balls < 8 ? 'attack' : 'standard';
  if (m.rng.chance(0.55)) {
    if (plan.length === 'short' && kind === 'pace') key = 'short';
    else if (plan.line === 'wide') key = 'wide';
  } else if (m.rng.chance(0.15)) key = m.rng.pick(['short', 'wide', 'ring', 'death']);
  const field = buildField(key, maxDeep(m));
  // Plug the area the batter keeps calling.
  const called = tally(inn.shots.slice(-8).map((x) => x.called).filter((z) => z !== 'merit'));
  const [zone, n] = Object.entries(called).sort((a, b) => b[1] - a[1])[0] ?? [];
  if (n >= 3) {
    const a = ZONES[zone].angle;
    const deep = field.map((p, i) => [angleGap(angleOf(p), a), i]).filter(([, i]) => outsideCircle(field[i]));
    if (deep.length && !deep.some(([gap]) => gap < 14)) {
      const moved = [...field];
      moved[deep.sort((x, y) => y[0] - x[0])[0][1]] = along(a, ropeDistance(a) - 4);
      if (!fieldProblem(moved, maxDeep(m))) return moved;
    }
  }
  return field;
}

// ---- batting side ----
export function aiShot(m, field) {
  const inn = current(m), ph = phase(m), s = inn.bat[inn.striker], { rng } = m;
  const total = m.overs * 6, left = total - inn.balls;
  let g = { pp: 0.52, mid: 0.42, death: 0.8 }[ph] + 0.1 * Math.min(1, s.balls / 15) - 0.05;
  g += (20 / m.overs - 1) * 0.06;                                   // shorter games, more risk
  g -= 0.055 * (inn.wickets - (inn.balls / total) * 6);             // wickets in hand
  if (inn.target !== null) {
    const need = ((inn.target - inn.runs) / left) * 6;
    g += clamp((need - 8.4) * 0.07, -0.3, 0.6);
  }
  const danger = m.ratings.matchup(s.p, inn.bowler, ph).out;
  g -= clamp((danger - 1) * 0.08, -0.06, 0.12);
  g = clamp(g, 0.05, 1.3);
  const intent = rng.weighted({
    defend: Math.max(0.02, 0.22 - 0.25 * g), rotate: Math.max(0.05, 0.62 - 0.5 * g),
    attack: 0.14 + 0.65 * g, slog: Math.max(0, 0.7 * (g - 0.45)),
  });

  // Look for the gap: deep riders matter when hitting hard, the ring when working singles.
  const hard = intent === 'attack' || intent === 'slog';
  const w = { merit: 1.4 };
  for (const z in ZONES) {
    const cover = field.reduce((c, p) => c + (outsideCircle(p) === hard ? Math.max(0, 1 - angleGap(angleOf(p), ZONES[z].angle) / 32) : 0), 0);
    w[z] = Math.exp(-1.1 * cover) * (hard && (z === 'third' || z === 'fine') ? 0.35 : 1);
  }
  const zone = rng.weighted(w);

  // Premeditate when the bowler has become predictable.
  let guess = 'none';
  const seen = inn.log.slice(-8).filter((e) => !e.wide).map((e) => lengthGroup(e.res.ball.length));
  const [top, n] = Object.entries(tally(seen)).sort((a, b) => b[1] - a[1])[0] ?? [];
  if (n >= 4) { if (rng.chance(0.15 + 0.11 * (n - 3))) guess = top; }
  else if (rng.chance(ph === 'death' ? 0.15 : 0.05)) guess = ph === 'death' ? 'full' : 'good';
  return { intent, zone, guess };
}

export function aiRun(m, risky) {
  const inn = current(m), left = m.overs * 6 - inn.balls;
  let limit = 0.07;
  if (inn.target !== null) {
    const need = inn.target - inn.runs;
    if (left <= 1) limit = need > risky.runs - 1 ? 0.55 : limit;
    else if (need / left > 1.8) limit = 0.15;
  } else if (left <= 1) limit = 0.45;
  return risky.risk < limit;
}
