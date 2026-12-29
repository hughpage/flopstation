import { LENGTHS, LINES, VARIATIONS, lengthGroup } from '../engine/ball.js';
import { ZONES, nameSpot } from '../engine/field.js';

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const surname = (p) => p?.name.replace(/^([A-Z]+) /, '') ?? '';

export function howOut(out) {
  if (!out) return 'not out';
  const b = surname(out.bowler), f = surname(out.by);
  return { bowled: `b ${b}`, lbw: `lbw b ${b}`, caught: `c ${f} b ${b}`, 'caught and bowled': `c & b ${b}`, stumped: `st ${f} b ${b}`, 'run out': `run out (${f})` }[out.how];
}

export function describeBall(ball, kind) {
  const length = ball.length === 'toss' ? 'Full toss' : LENGTHS[ball.length];
  const line = { wide: 'wide of off', off: 'on off stump', stumps: 'at the stumps', leg: 'at the body' }[ball.line];
  const v = ball.variation === 'stock' ? '' : `, ${VARIATIONS[kind][ball.variation].toLowerCase()}`;
  return `${length} ${line}${v}`;
}

export function commentary(entry, field) {
  const { res, runs, wicket, bowler } = entry;
  const kind = bowler.bowl_type.kind;
  if (entry.wide) return { head: 'Wide', body: `${surname(bowler)} loses the line.` };
  const zone = ZONES[res.zone]?.name.toLowerCase();
  const verb = { defend: 'defends', rotate: 'works it', attack: 'drives hard', slog: 'swings big' }[res.shot.intent];
  const batter = surname(entry.batter);
  const ball = describeBall(res.ball, kind);
  let head, body;
  if (wicket) {
    head = { bowled: 'Bowled!', lbw: 'Leg before!', caught: 'Caught!', 'caught and bowled': 'Caught and bowled!', stumped: 'Stumped!', 'run out': 'Run out!' }[wicket.how];
    body = wicket.how === 'caught'
      ? `${batter} is taken ${wicket.spot === 'behind' ? 'behind' : `at ${wicket.spot.toLowerCase()}`} by ${surname(wicket.by)}.`
      : `${batter} ${howOut(wicket).replace(/^b /, 'is bowled by ')}.`.replace('lbw b', 'is lbw to').replace('c & b', 'chips it back to').replace(/st (.*) b .*\./, 'is stumped by $1.').replace(/run out \((.*)\)/, 'is run out by $1');
  } else {
    head = runs === 6 ? 'Six!' : runs === 4 ? 'Four!' : runs === 0 ? 'No run' : runs === 1 ? 'One run' : `${runs} runs`;
    const to = res.chaser != null && res.chaser < 9 ? ` ${nameSpot(field[res.chaser]).toLowerCase()} fields.` : '';
    body = {
      miss: `${batter} is beaten.`, edge: `${batter} gets an edge.${to}`,
      mishit: `${batter} mistimes it towards ${zone}.${to}`,
      hit: res.shot.intent === 'defend' ? `${batter} defends.` : `${batter} ${verb} towards ${zone}.${to}`,
      middled: res.shot.intent === 'defend' ? `${batter} defends well.` : `${batter} middles it towards ${zone}.${to}`,
    }[res.contact].replace(/\. ([a-z])/, (_, c) => `. ${c.toUpperCase()}`);
    if (res.dropped != null) body += ' Dropped!';
    if (res.misfield) body += ' A misfield.';
  }
  const notes = [];
  if (res.shot.guess !== 'none') notes.push(res.read ? `Expected ${lengthGroup(res.shot.guess)} and got it.` : `Expected ${res.shot.guess}: wrong.`);
  if (!res.ball.asPlanned) notes.push('The bowler missed the plan.');
  if (res.picked) notes.push('The variation was picked.');
  return { head, body, ball, notes: notes.join(' ') };
}
export { surname };
