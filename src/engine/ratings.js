// Turns raw ball-by-ball counts into ratings relative to the league average (1 = average).
// Small samples are pulled towards a prior, so 10 good balls don't make a superstar.
import { clamp } from './rng.js';

const RUNS = 0, BALLS = 1, OUTS = 2;
const shrink = (n, balls, prior, k) => (n + prior * k) / (balls + k);

// What to assume about a batter with little data, from where they usually bat.
const TAIL = { 7: [0.95, 1.2], 8: [0.88, 1.5], 9: [0.78, 1.9], 10: [0.68, 2.4], 11: [0.58, 3] };
const batPrior = (pos) => TAIL[Math.round(pos)] ?? [0.97, 1.05];

/** Which matchup bucket a bowler falls in for a batter of this hand. Mirrors build_data.py. */
export function matchupKey(bt, hand) {
  if (!bt || bt.kind === 'pace') return bt?.arm === 'L' ? 'paceL' : 'paceR';
  const awayFromRight = (bt.arm === 'R') === bt.wrist;
  return awayFromRight === (hand === 'R') ? 'spinAway' : 'spinIn';
}

/** How a player's rate in one split differs from their own overall rate, league-adjusted. */
function deviation(player, league, prefix, split, idx, k) {
  const all = player.all, s = player[split];
  if (!all || !s || !all[BALLS]) return 1;
  const la = league[prefix + 'all'], ls = league[prefix + split];
  const leagueShift = ls[idx] / ls[BALLS] / (la[idx] / la[BALLS]);
  const own = shrink(all[idx], all[BALLS], la[idx] / la[BALLS], 100);
  const expected = own * leagueShift;
  return shrink(s[idx], s[BALLS], expected, k) / expected;
}

export function makeRatings(league) {
  const L = (key, i) => league[key][i] / league[key][BALLS];

  function batter(p) {
    const [r0, o0] = batPrior(p.pos);
    const all = p.bat.all ?? [0, 0, 0];
    return {
      score: shrink(all[RUNS], all[BALLS], r0 * L('all', RUNS), 90) / L('all', RUNS),
      out: shrink(all[OUTS], all[BALLS], o0 * L('all', OUTS), 180) / L('all', OUTS),
    };
  }

  function bowler(p) {
    const all = p.bowl.all ?? [0, 0, 0];
    const front = all[BALLS] >= 60;
    const economy = shrink(all[RUNS], all[BALLS], (front ? 1.02 : 1.14) * L('bowl_all', RUNS), 120) / L('bowl_all', RUNS);
    const wicket = shrink(all[OUTS], all[BALLS], (front ? 0.97 : 0.75) * L('bowl_all', OUTS), 200) / L('bowl_all', OUTS);
    return { economy, wicket, accuracy: clamp(0.72 + (1 - economy) * 0.6, 0.5, 0.88) };
  }

  /** Expected scoring and dismissal multipliers for one batter against one bowler. */
  function matchup(bat, bowl, phase) {
    const b = batter(bat), w = bowler(bowl);
    const mk = matchupKey(bowl.bowl_type, bat.hand);
    const kind = bowl.bowl_type?.kind ?? 'pace';
    const both = (idx, k) =>
      deviation(bat.bat, league, '', kind, idx, k) *
      Math.sqrt(clamp(deviation(bat.bat, league, '', mk, idx, k) / deviation(bat.bat, league, '', kind, idx, k), 0.7, 1.4)) *
      Math.sqrt(deviation(bat.bat, league, '', phase, idx, k)) *
      Math.sqrt(deviation(bowl.bowl, league, 'bowl_', phase, idx, k) * deviation(bowl.bowl, league, 'bowl_', 'vs' + bat.hand, idx, k));
    return {
      score: clamp(b.score * w.economy * both(RUNS, 120), 0.45, 1.7),
      out: clamp(b.out * w.wicket ** 1.3 * both(OUTS, 220), 0.35, 3.5),
    };
  }

  /**
   * ESTIMATE. There is no open line-and-length data, so trouble with the short ball is
   * inferred from how much worse a batter does against genuinely quick bowling.
   */
  function shortBallRisk(p) {
    const q = p.bat.quick, all = p.bat.all;
    if (!q || !all) return 1;
    const out = deviation(p.bat, league, '', 'quick', OUTS, 150);
    const runs = deviation(p.bat, league, '', 'quick', RUNS, 100);
    return clamp((out / runs) ** 1.3, 0.75, 1.4);
  }

  return { batter, bowler, matchup, shortBallRisk };
}

/** Plain numbers for the interface. */
export const strikeRate = (s) => (s?.[BALLS] ? (100 * s[RUNS]) / s[BALLS] : null);
export const average = (s) => (s?.[OUTS] ? s[RUNS] / s[OUTS] : null);
export const economyRate = (s) => (s?.[BALLS] ? (6 * s[RUNS]) / s[BALLS] : null);
