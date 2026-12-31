// Pure stat calculations. Every stat returns the events behind it, so the page can always show the clips.
const POINTS = { try: 5, conversion: 2, 'penalty-goal': 3, 'drop-goal': 3, 'penalty-try': 7 };
export const points = e => (e.outcome === 'missed' ? 0 : POINTS[e.type] || 0);
export const score = (events, team) => events.reduce((n, e) => n + (e.team === team ? points(e) : 0), 0);
export const pick = (events, type, f = {}) => events.filter(e => e.type === type && Object.keys(f).every(k => e[k] === f[k]));
export const pct = (a, b) => (b ? Math.round(100 * a / b) : null);

/** "Impeded" (slowed the carrier but didn't complete) is the club's call: countImpeded decides. */
export function tackles(events, countImpeded = false) {
  const all = pick(events, 'tackle');
  const completed = all.filter(e => ['made', 'dominant', 'turnover'].includes(e.outcome));
  const impeded = all.filter(e => e.outcome === 'impeded'), missed = all.filter(e => e.outcome === 'missed');
  const made = countImpeded ? all.filter(e => e.outcome !== 'missed') : completed;
  return { all, completed, impeded, missed, made, pct: pct(made.length, all.length) };
}
export function lineouts(events, team) {
  const all = pick(events, 'lineout', { team }), won = all.filter(e => e.outcome === 'won');
  return { all, won };
}
export function scrums(events, team) {
  const all = pick(events, 'scrum', { team }).filter(e => e.outcome !== 'reset');
  return { all, won: all.filter(e => e.outcome === 'good') };
}
export function groupCount(events, key) {
  const m = new Map();
  for (const e of events) { const k = e[key] || 'Not specified'; m.has(k) ? m.get(k).push(e) : m.set(k, [e]); }
  return [...m].map(([label, events]) => ({ label, events })).sort((a, b) => b.events.length - a.events.length);
}
/** Video time to elapsed minutes in each half. This is running time, not the referee's clock. */
export function clock(t, halves) {
  const h = halves[1] && t >= halves[1].start - 30 ? 1 : 0;
  return { half: h + 1, minute: Math.max(0, Math.floor((t - halves[h].start) / 60)) + 1 };
}
export function progression(events, team) {
  let total = 0;
  return events.filter(e => e.team === team && points(e)).map(e => ({ e, total: (total += points(e)) }));
}
