// Lets the computer play both sides: used for "play out the over", tests and calibration.
import { aiBowler, aiField, aiPlan, aiRun, aiShot } from './ai.js';
import { bowlBall, current, finishBall, needsBowler, setBowler, startChase } from './match.js';

export function autoBall(m) {
  if (needsBowler(current(m))) setBowler(m, aiBowler(m));
  const plan = aiPlan(m), field = aiField(m, plan), res = bowlBall(m, plan, aiShot(m, field), field);
  return finishBall(m, res, !!res.risky && aiRun(m, res.risky));
}
export function playInnings(m) {
  if (current(m).done && !m.result) startChase(m);
  const inn = current(m);
  while (!inn.done) autoBall(m);
}
