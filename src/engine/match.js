// Match state and the laws the game needs. Everything here is plain data plus functions on it.
import { makeRng } from './rng.js';
import { makeRatings } from './ratings.js';
import { buildField, fieldProblem } from './field.js';
import { simulateBall } from './ball.js';

/** Best XI: strongest recent selection with a keeper and enough bowling, in batting order. */
export function pickXI(squad) {
  const byWeight = [...squad].sort((a, b) => b.weight - a.weight);
  const xi = byWeight.slice(0, 11);
  const bench = byWeight.slice(11);
  const swapIn = (test, spare) => {
    const add = bench.find(test);
    const out = [...xi].reverse().find(spare);
    if (!add || !out) return false;
    xi.splice(xi.indexOf(out), 1, add);
    bench.splice(bench.indexOf(add), 1);
    return true;
  };
  if (!xi.some((p) => p.keeper)) swapIn((p) => p.keeper, (p) => !isBowler(p));
  while (xi.filter(isBowler).length < 5 && swapIn(isBowler, (p) => !isBowler(p) && (!p.keeper || xi.filter((q) => q.keeper).length > 1)));
  while (xi.filter((p) => p.pos < 7.5).length < 6 && xi.filter(isBowler).length > 5 &&
    swapIn((p) => p.pos < 7.5, (p) => isBowler(p) && p.pos >= 7.5));
  return battingOrder(xi);
}
export const isBowler = (p) => !!p.bowl_type && (p.bowl.all?.[1] ?? 0) >= 60;
export const battingOrder = (xi) => [...xi].sort((a, b) => a.pos - b.pos);
export function xiProblem(xi) {
  if (xi.length !== 11) return `Pick 11 players (${xi.length} chosen).`;
  if (!xi.some((p) => p.keeper)) return 'Pick a wicketkeeper.';
  if (xi.filter((p) => p.bowl_type).length < 5) return 'Pick at least 5 players who bowl.';
  return null;
}
export const pickKeeper = (xi) =>
  xi.filter((p) => p.keeper).sort((a, b) => b.stumpings - a.stumpings)[0];

function newInnings(battingTeam, bowlingTeam, target) {
  return {
    battingTeam, bowlingTeam, target,
    runs: 0, wickets: 0, balls: 0, extras: 0,
    bat: battingTeam.xi.map((p) => ({ p, runs: 0, balls: 0, fours: 0, sixes: 0, out: null, in: false })),
    bowl: new Map(), // player id -> figures
    striker: 0, nonStriker: 1, next: 2,
    bowler: null, lastBowler: null,
    log: [], fow: [], shots: [], plans: [],
    done: false,
  };
}

export function createMatch({ first, second, overs = 5, league, seed }) {
  const m = {
    overs, rng: makeRng(seed), ratings: makeRatings(league),
    innings: [newInnings(first, second, null)], result: null, second, first,
  };
  start(m.innings[0]);
  return m;
}
function start(inn) { inn.bat[0].in = inn.bat[1].in = true; }

export const current = (m) => m.innings[m.innings.length - 1];
export const overText = (balls) => `${Math.floor(balls / 6)}.${balls % 6}`;
export const maxOversEach = (m) => Math.ceil(m.overs / 5);
export const powerplayBalls = (m) => Math.round(m.overs * 0.3) * 6;
export function phase(m, inn = current(m)) {
  if (inn.balls < powerplayBalls(m)) return 'pp';
  return inn.balls >= m.overs * 6 * 0.75 ? 'death' : 'mid';
}
export const maxDeep = (m) => (phase(m) === 'pp' ? 2 : 5);
export const needsBowler = (inn) => !inn.done && inn.bowler === null;

export function figures(inn, p) {
  if (!inn.bowl.has(p.id)) inn.bowl.set(p.id, { p, balls: 0, runs: 0, wickets: 0, dots: 0 });
  return inn.bowl.get(p.id);
}
export function availableBowlers(m) {
  const inn = current(m);
  return inn.bowlingTeam.xi.filter((p) => p.bowl_type && p.id !== inn.lastBowler &&
    (inn.bowl.get(p.id)?.balls ?? 0) < maxOversEach(m) * 6);
}
export function setBowler(m, p) {
  const inn = current(m);
  if (!availableBowlers(m).includes(p)) throw new Error(`${p.name} cannot bowl this over`);
  inn.bowler = p;
  figures(inn, p);
}
/** 1 = fresh. Quicks tire faster than spinners. */
export function energy(inn, p) {
  const balls = inn.bowl.get(p.id)?.balls ?? 0;
  return Math.max(0.5, 1 - balls * (p.bowl_type?.kind === 'pace' ? 0.014 : 0.007));
}
/** The nine outfielders by position in the field, so catches go to a named player. */
export function fielderAt(inn, i) {
  const keeper = pickKeeper(inn.bowlingTeam.xi);
  if (i === 9) return keeper;
  if (i === 10) return inn.bowler;
  return inn.bowlingTeam.xi.filter((p) => p !== keeper && p !== inn.bowler)[i];
}

/** Bowl one ball. If the result has `risky`, pass the caller's decision to `finishBall`. */
export function bowlBall(m, plan, shot, field) {
  const inn = current(m);
  if (m.result || inn.done) throw new Error('The innings is over');
  if (!inn.bowler) throw new Error('Choose a bowler first');
  const problem = fieldProblem(field, maxDeep(m));
  if (problem) throw new Error(problem);
  const s = inn.bat[inn.striker], b = inn.bowler, ph = phase(m);
  const recent = inn.plans.slice(-6);
  const res = simulateBall({
    plan, shot, field,
    match: m.ratings.matchup(s.p, b, ph),
    accuracy: m.ratings.bowler(b).accuracy * (0.8 + 0.2 * energy(inn, b)),
    kind: b.bowl_type.kind, faced: s.balls,
    recentChanges: recent.filter((p) => p.variation === 'change').length,
    shortRisk: m.ratings.shortBallRisk(s.p),
    newBall: inn.balls < m.overs * 6 * 0.3,
  }, m.rng);
  inn.plans.push(plan);
  if (!res.ball.wide) inn.shots.push({ ...shot, zone: res.zone, called: shot.zone });
  return res;
}

export function finishBall(m, res, takeRisk = false) {
  const inn = current(m);
  const si = inn.striker, s = inn.bat[si], fig = figures(inn, inn.bowler);
  const entry = { over: overText(inn.balls), batter: s.p, bowler: inn.bowler, res, runs: 0, wicket: null, wide: res.ball.wide };

  if (res.ball.wide) {
    inn.runs++; inn.extras++; fig.runs++;
    entry.runs = 1;
  } else {
    let runs = res.safe, runOut = false;
    if (!res.wicket && takeRisk && res.risky) {
      if (m.rng.chance(res.risky.risk)) runOut = true;
      else runs = res.risky.runs;
    }
    if (res.wicket) runs = 0;
    s.balls++; inn.balls++; fig.balls++;
    s.runs += runs; inn.runs += runs; fig.runs += runs;
    if (res.boundary) runs === 4 ? s.fours++ : s.sixes++;
    if (!runs) fig.dots++;
    entry.runs = runs;
    if (runs % 2) swapEnds(inn);
    if (res.wicket || runOut) {
      const wicket = res.wicket ?? { how: 'run out', fielder: res.chaser };
      if (!runOut) fig.wickets++;
      // The batter running the extra run is the one nearest the danger: call it the striker.
      const outIdx = si;
      const bt = inn.bat[outIdx];
      bt.out = { ...wicket, bowler: inn.bowler, by: wicket.fielder != null ? fielderAt(inn, wicket.fielder) : null };
      entry.wicket = bt.out;
      inn.wickets++;
      inn.fow.push({ runs: inn.runs, wicket: inn.wickets, over: overText(inn.balls), p: bt.p });
      if (inn.wickets < 10) {
        const slot = inn.striker === outIdx ? 'striker' : 'nonStriker';
        inn[slot] = inn.next;
        inn.bat[inn.next++].in = true;
      }
    }
  }
  inn.log.push(entry);

  const chased = inn.target !== null && inn.runs >= inn.target;
  if (inn.wickets === 10 || inn.balls === m.overs * 6 || chased) endInnings(m);
  else if (!entry.wide && inn.balls % 6 === 0) {
    swapEnds(inn);
    inn.lastBowler = inn.bowler.id;
    inn.bowler = null;
    entry.endOver = true;
  }
  return entry;
}
function swapEnds(inn) { [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker]; }

function endInnings(m) {
  const inn = current(m);
  inn.done = true;
  if (m.innings.length === 1) return; // call startChase when ready
  const [a, b] = m.innings;
  if (b.runs >= b.target) m.result = { winner: b.battingTeam, text: `${b.battingTeam.name} won by ${plural(10 - b.wickets, 'wicket')}` };
  else if (b.runs === a.runs) m.result = { winner: null, text: 'Match tied' };
  else m.result = { winner: a.battingTeam, text: `${a.battingTeam.name} won by ${plural(a.runs - b.runs, 'run')}` };
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export function startChase(m) {
  const a = m.innings[0];
  if (!a.done || m.innings.length > 1) throw new Error('The first innings is not over');
  m.innings.push(newInnings(a.bowlingTeam, a.battingTeam, a.runs + 1));
  start(current(m));
}
export const defaultField = (m) => buildField('standard', maxDeep(m));
