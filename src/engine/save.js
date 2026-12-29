// A match is saved as its setup plus every decision, and restored by replaying them.
import { bowlBall, createMatch, current, finishBall, needsBowler, setBowler, startChase } from './match.js';

const VERSION = 1;
export function record(m, bowlerId, plan, shot, field, rngState, risk) {
  (m.history ??= []).push([bowlerId, plan, shot, field.map((p) => [p.x, p.y]), rngState, risk ? 1 : 0]);
}
export function pack(m, extra) {
  const team = (t) => ({ code: t.code, xi: t.xi.map((p) => p.id) });
  return { v: VERSION, first: team(m.first), second: team(m.second), overs: m.overs, chasing: m.innings.length > 1, history: m.history ?? [], rng: m.rng.state, extra };
}
/** Returns the match, or null when the save no longer fits the data. */
export function unpack(save, data) {
  try {
    if (save?.v !== VERSION) return null;
    const team = ({ code, xi }) => {
      const t = data.teams.find((x) => x.code === code);
      const players = xi.map((id) => t.squad.find((p) => p.id === id));
      if (players.some((p) => !p)) throw new Error('squad changed');
      return { ...t, xi: players };
    };
    const m = createMatch({ first: team(save.first), second: team(save.second), overs: save.overs, league: data.league, seed: 1 });
    for (const [bowler, plan, shot, field, state, risk] of save.history) {
      if (current(m).done) startChase(m);
      if (needsBowler(current(m))) setBowler(m, current(m).bowlingTeam.xi.find((p) => p.id === bowler));
      m.rng.state = state;
      finishBall(m, bowlBall(m, plan, shot, field.map(([x, y]) => ({ x, y }))), !!risk);
    }
    if (save.chasing && m.innings.length === 1) startChase(m);
    m.history = save.history;
    m.rng.state = save.rng;
    return m;
  } catch {
    return null;
  }
}
