// One delivery: execution -> batter's read -> contact -> ball path -> fielding.
import { clamp } from './rng.js';
import { ZONES, along, angleGap, angleOf, dist, keeperSpot, ropeDistance, nameSpot } from './field.js';

export const LENGTHS = { yorker: 'Yorker', full: 'Full', good: 'Good length', short: 'Short' };
export const LINES = { wide: 'Wide of off', off: 'Off stump', stumps: 'At the stumps', leg: 'At the body' };
export const VARIATIONS = {
  pace: { stock: 'Stock ball', change: 'Slower ball', move: 'Swing and seam' },
  spin: { stock: 'Stock ball', change: 'The other one', move: 'Flight and rip' },
};
export const INTENTS = {
  defend: { name: 'Defend', miss: 0.04, edge: 0.014, mishit: 0.01, aerial: 0, power: 7, carry: 0 },
  rotate: { name: 'Rotate', miss: 0.035, edge: 0.016, mishit: 0.018, aerial: 0.015, power: 16, carry: 34 },
  attack: { name: 'Attack', miss: 0.066, edge: 0.031, mishit: 0.068, aerial: 0.33, power: 29, carry: 64 },
  slog: { name: 'Slog', miss: 0.135, edge: 0.05, mishit: 0.14, aerial: 0.76, power: 33, carry: 74 },
};
export const GUESSES = { none: 'React', full: 'Full', good: 'Good length', short: 'Short' };
export const lengthGroup = (l) => (l === 'yorker' || l === 'toss' ? 'full' : l);

// How natural each scoring area is for each length: 1 = plays itself, 0.3 = forcing it.
const FIT = {
  yorker: { straight: 0.5, covers: 0.35, point: 0.4, third: 0.5, fine: 0.5, square: 0.4, midwicket: 0.42 },
  full: { straight: 1, covers: 0.95, point: 0.6, third: 0.4, fine: 0.5, square: 0.65, midwicket: 0.9 },
  good: { straight: 0.68, covers: 0.68, point: 0.65, third: 0.68, fine: 0.55, square: 0.6, midwicket: 0.68 },
  short: { straight: 0.25, covers: 0.4, point: 0.9, third: 0.85, fine: 0.75, square: 1, midwicket: 0.85 },
  toss: { straight: 1, covers: 1, point: 0.9, third: 0.6, fine: 0.85, square: 1, midwicket: 1 },
};
const LINE_FIT = {
  wide: { straight: -0.05, covers: 0.1, point: 0.15, third: 0.1, fine: -0.5, square: -0.35, midwicket: -0.3 },
  off: { straight: 0.05, covers: 0.1, point: 0.05, third: 0.05, fine: -0.25, square: -0.15, midwicket: -0.05 },
  stumps: { straight: 0.15, covers: -0.05, point: -0.2, third: -0.2, fine: 0.05, square: 0.1, midwicket: 0.18 },
  leg: { straight: -0.05, covers: -0.25, point: -0.4, third: -0.4, fine: 0.15, square: 0.15, midwicket: 0.1 },
};
export const shotFit = (length, line, zone) => clamp(FIT[length][zone] + LINE_FIT[line][zone], 0.1, 1.1);

const MISS = { yorker: 1.6, full: 0.95, good: 1.2, short: 1, toss: 0.4 };
const EDGE = { yorker: 0.5, full: 1, good: 1.4, short: 1, toss: 0.3 };
const HIT_STUMPS = { stumps: 0.42, off: 0.13, leg: 0.15, wide: 0 };

/** What actually comes out of the hand. */
function execute(plan, acc, kind, rng) {
  let { length, line } = plan;
  const variation = plan.variation;
  if (variation !== 'stock') acc -= 0.08;
  if (!rng.chance(acc * (length === 'yorker' ? 0.78 : 1))) {
    length = {
      yorker: () => rng.weighted({ full: 0.6, toss: 0.4 }),
      full: () => rng.weighted({ good: 0.5, yorker: 0.2, toss: 0.3 }),
      good: () => rng.weighted({ full: 0.5, short: 0.5 }),
      short: () => 'good',
    }[length]();
  }
  let wide = false;
  if (!rng.chance(acc + 0.08)) {
    const order = ['wide', 'off', 'stumps', 'leg'];
    const i = order.indexOf(line) + (rng.chance(0.5) ? 1 : -1);
    if (i < 0 || i > 3) wide = rng.chance(0.6);
    else line = order[i];
  }
  if (!wide) wide = rng.chance(0.03);
  return { length, line, variation, wide, asPlanned: length === plan.length && line === plan.line };
}

const FRICTION = 0.34;
const SPEED = 5.6;
const travelled = (v0, t) => (v0 / FRICTION) * (1 - Math.exp(-FRICTION * t));

/** First fielder to a ball rolling from `from` along `angle`, with `delay` s already gone. */
function chase(fielders, from, angle, v0, delay) {
  const rope = ropeDistance(angle);
  const start = Math.hypot(from.x, from.y);
  for (let t = 0; t < 14; t += 0.05) {
    const d = start + travelled(v0, t);
    if (d >= rope) return { four: true, t: delay + t, at: along(angle, rope) };
    const p = along(angle, d);
    for (let i = 0; i < fielders.length; i++) {
      const run = SPEED * Math.max(0, delay + t - 0.5) + 0.7;
      if (dist(fielders[i], p) <= run) return { i, t: delay + t, at: p };
    }
  }
  return { i: 0, t: 14, at: along(angle, start + travelled(v0, 14)) };
}

const RUN_TIMES = [0, 2.85, 6.15, 9.8]; // seconds to complete n runs
/** Chance of a run out when attempting to complete `n` runs with `time` seconds available. */
function runOutRisk(time, n) {
  return 0.8 / (1 + Math.exp((time - RUN_TIMES[n]) / 0.2));
}

/**
 * ctx: { plan, shot: {intent, zone|'merit', guess}, field, match: {score,out}, accuracy,
 *        kind, faced, recentChanges, shortRisk, newBall }
 * Result: delivery details, `path` for drawing, and either `wicket`, or `safe` runs with an
 * optional `risky` {runs, risk} that the batting side must accept or turn down.
 */
export function simulateBall(ctx, rng) {
  const { shot, field, kind } = ctx;
  const ball = execute(ctx.plan, ctx.accuracy, kind, rng);
  const intent = INTENTS[shot.intent];
  const res = { ball, shot, safe: 0, risky: null, wicket: null, boundary: false, path: [], contact: 'none' };
  if (ball.wide) return { ...res, contact: 'wide' };

  // The batter's read of the ball.
  let hazard = ctx.match.out * (1.55 - 0.7 * Math.min(1, ctx.faced / 18));
  let timing = 0.95 + 0.11 * Math.min(1, ctx.faced / 18);
  const group = lengthGroup(ball.length);
  if (shot.guess !== 'none') {
    res.read = shot.guess === group;
    const common = group === 'good' ? 0.75 : 1; // the obvious guess earns less
    if (res.read) { hazard *= 1 - 0.38 * common; timing += 0.16 * common; }
    else { hazard *= 1.5; timing -= 0.14; }
  }
  if (ball.length === 'short') {
    if (kind === 'spin') { hazard *= 0.7; timing += 0.12; } // a drag-down
    else { hazard *= 1.25 * (ctx.shortRisk ?? 1); timing -= 0.04; }
  }
  if (ball.variation === 'change') {
    if (rng.chance(0.25 + 0.17 * (ctx.recentChanges ?? 0))) { res.picked = true; timing += 0.08; }
    else { hazard *= 1.25; timing -= shot.intent === 'attack' || shot.intent === 'slog' ? 0.13 : 0.03; }
  } else if (ball.variation === 'move') {
    if (kind === 'spin' || ctx.newBall) hazard *= ball.length === 'short' ? 1 : 1.28;
    if (ball.length === 'full') timing += 0.07;
  }

  // Where the ball is meant to go.
  let zone = shot.zone;
  if (zone === 'merit') {
    const w = {};
    for (const z in ZONES) w[z] = shotFit(ball.length, ball.line, z) ** 5;
    zone = rng.weighted(w);
    timing -= 0.04;
  }
  res.zone = zone;
  const fit = shotFit(ball.length, ball.line, zone);
  if (shot.intent !== 'defend') { hazard *= 1.75 - 0.9 * fit; timing += (fit - 0.75) * 0.3; }
  timing = clamp(rng.normal(timing, 0.12), 0.45, 1.35);

  const kp = keeperSpot(kind);
  const all = [...field, kp, { x: 1, y: 15 }]; // nine, keeper (9), bowler (10)
  const miss = Math.min(0.5, intent.miss * MISS[ball.length] * hazard ** 0.9);
  const edge = Math.min(0.2, intent.edge * EDGE[ball.length] * hazard);
  const mishit = Math.min(0.45, intent.mishit * hazard * (ball.length === 'toss' ? 0.5 : 1));
  const roll = rng.next();

  if (roll < miss) {
    res.contact = 'miss';
    res.path = [{ x: kp.x, y: kp.y, t: 0.5 }];
    const low = ball.length === 'short' ? 0.08 : 1;
    if (rng.chance(HIT_STUMPS[ball.line] * low)) {
      res.wicket = { how: rng.chance(ball.line === 'leg' ? 0.8 : 0.32) ? 'lbw' : 'bowled' };
      res.path = [{ x: 0, y: -0.5, t: 0.05 }];
    } else if (kind === 'spin' && intent.power > 20 && rng.chance(0.1)) res.wicket = { how: 'stumped', fielder: 9 };
    return res;
  }

  let angle, v0, carry = 0, hang = 0;
  const strength = ctx.match.score ** 0.9;
  if (roll < miss + edge) {
    res.contact = 'edge';
    if ((ball.line === 'stumps' || ball.line === 'off') && rng.chance(0.14)) {
      res.wicket = { how: 'bowled' };
      res.path = [{ x: 0, y: -0.5, t: 0.05 }];
      return res;
    }
    angle = rng.chance(0.75) ? rng.normal(164, 13) : -rng.normal(150, 18);
    v0 = kind === 'pace' ? rng.normal(24, 4) : rng.normal(13, 3);
    if (rng.chance(0.62)) {
      let near = null;
      for (const [i, f] of all.entries()) {
        const d = Math.hypot(f.x, f.y), gap = angleGap(angleOf(f), angle);
        const reach = i === 9 ? 9 : 7;
        if (i !== 10 && d < 22 && gap < reach && (!near || gap < near.gap)) near = { i, gap, f };
      }
      if (near && rng.chance(kind === 'pace' ? 0.8 : 0.6)) {
        res.wicket = { how: 'caught', fielder: near.i, spot: near.i === 9 ? 'behind' : nameSpot(near.f) };
        res.path = [{ ...near.f, t: 0.6, air: true }];
        return res;
      }
    }
  } else {
    const bad = roll < miss + edge + mishit;
    res.contact = bad ? 'mishit' : timing > 1.08 ? 'middled' : 'hit';
    angle = ZONES[zone].angle + rng.normal(0, bad ? 27 : 13 + (1 - Math.min(1, timing)) * 25);
    if (shot.intent === 'rotate' && !bad) {
      // Working the ball around: the batter steers it away from fielders.
      const gap = (a) => Math.min(...all.map((f) => angleGap(angleOf(f), a)));
      for (let i = 0; i < 2; i++) {
        const other = ZONES[zone].angle + rng.normal(0, 16);
        if (gap(other) > gap(angle)) angle = other;
      }
    }
    if (shot.intent === 'defend') angle = rng.normal(0, 45);
    v0 = Math.max(3, rng.normal(intent.power, intent.power * 0.2) * strength * timing * (bad ? 0.5 : 1));
    if (rng.chance(bad ? (intent.carry ? 0.72 : 0.3) : intent.aerial)) {
      carry = Math.max(6, bad
        ? rng.normal(0.52, 0.17) * Math.max(24, intent.carry)
        : rng.normal(intent.carry, 13) * strength * timing);
      const loft = bad ? 52 : shot.intent === 'slog' ? 38 : 24;
      hang = 1.1 * Math.sqrt((2 * carry * Math.tan((loft * Math.PI) / 180)) / 9.8);
    }
  }
  angle = ((angle + 540) % 360) - 180;

  let from = { x: 0, y: 0 }, delay = 0;
  if (carry) {
    const rope = ropeDistance(angle);
    if (carry >= rope) {
      return { ...res, safe: 6, boundary: true, path: [{ ...along(angle, rope + 6), t: hang, air: true }] };
    }
    from = along(angle, carry);
    let best = null;
    for (const [i, f] of all.entries()) {
      const reach = 1 + 5.4 * Math.max(0, hang - 0.45);
      const need = dist(f, from);
      if (need <= reach && (!best || need / reach < best.k)) best = { i, k: need / reach, f };
    }
    res.path.push({ ...from, t: hang, air: true });
    if (best) {
      if (rng.chance(0.97 - 0.62 * best.k ** 3)) {
        const how = best.i === 10 ? 'caught and bowled' : 'caught';
        res.wicket = { how, fielder: best.i, spot: best.i === 9 ? 'behind' : nameSpot(best.f) };
        res.chaser = best.i;
        return res;
      }
      res.dropped = best.i;
      delay = 0.9;
    }
    delay += hang;
    v0 = best ? 3 : (carry / hang) * 0.55;
  }

  const c = chase(all, from, angle, v0, delay);
  res.path.push({ ...c.at, t: c.t - (carry ? hang : 0), roll: true });
  if (c.four) return { ...res, safe: 4, boundary: true };
  res.chaser = c.i;
  const throwDist = Math.min(dist(c.at, { x: 0, y: 0 }), dist(c.at, { x: 0, y: 20 }));
  let time = c.t + 0.95 + throwDist / 27;
  if (rng.chance(0.03)) { time += 1.4; res.misfield = true; }
  while (res.safe < 3 && runOutRisk(time, res.safe + 1) < 0.025) res.safe++;
  if (res.safe < 3) {
    const risk = runOutRisk(time, res.safe + 1);
    if (risk < 0.55) res.risky = { runs: res.safe + 1, risk };
  }
  return res;
}
