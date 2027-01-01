// Scoring rules with no page code: which buttons exist, what each one asks next, and how a
// scored match becomes the same report format the stats pages read.
export const ACTIONS = [
  { id:'tackle', key:'T', label:'Tackle', order:['player','option'], help:'First tackler only. Made: carrier brought down or held. Impeded: slowed down, but the carrier got through or offloaded. Missed: no real effect.',
    options:[['Made',{outcome:'made'}],['Impeded',{outcome:'impeded'}],['Missed',{outcome:'missed'}]] },
  { id:'carry', key:'C', label:'Carry', order:['player','option'], help:'Ball taken into contact. Won: got past the point of contact. Lost: stopped or driven back.',
    options:[['Won contact',{outcome:'won'}],['Lost contact',{outcome:'lost'}]] },
  { id:'kick', key:'K', label:'Kick', order:['player','option'], help:'Kicks from hand in open play. Good: found space, touch or a chaser.',
    options:[['Good',{outcome:'good'}],['Poor',{outcome:'poor'}]] },
  { id:'error', key:'E', label:'Handling error', order:['team','player'], help:'Knock-on, forward pass or dropped ball.' },
  { id:'won', key:'W', label:'Turnover won', order:['player'], help:'We took the ball from them in open play or at a ruck.' },
  { id:'lost', key:'L', label:'Turnover lost', order:['player'], help:'They took the ball from us in open play or at a ruck.' },
  { id:'penalty', key:'P', label:'Penalty', order:['team','player','option'], help:'Choose the team that gave the penalty away.',
    options:[['Not rolling away',{detail:'Not rolling away'}],['Other ruck offence',{detail:'Other ruck offence'}],['Offside',{detail:'Offside'}],['High or dangerous',{detail:'High or dangerous tackle'}],
      ['Scrum',{detail:'Scrum',area:'Scrum'}],['Lineout or maul',{detail:'Lineout or maul'}],['Other',{detail:'Other'}]] },
  { id:'lineout', key:'O', label:'Lineout', order:['team','option'], help:'Choose the team throwing in, then whether that team won it.',
    options:[['Won',{outcome:'won'}],['Lost',{outcome:'lost'}]] },
  { id:'scrum', key:'S', label:'Scrum', order:['team','option'], help:'Choose the team putting in, then whether that team won it.',
    options:[['Won',{outcome:'good'}],['Lost',{outcome:'poor'}],['Reset',{outcome:'reset'}]] },
  { id:'score', key:'G', label:'Points', order:['team','option','player'], help:'Conversions and kicks at goal are recorded separately from tries.',
    options:[['Try',{type:'try'}],['Conversion',{type:'conversion',outcome:'good'}],['Missed conversion',{type:'conversion',outcome:'missed'}],['Penalty goal',{type:'penalty-goal',outcome:'good'}],
      ['Missed penalty',{type:'penalty-goal',outcome:'missed'}],['Drop goal',{type:'drop-goal'}],['Penalty try',{type:'penalty-try'}]] },
  { id:'card', key:'Y', label:'Card', order:['team','player','option'], help:'Choose the team that was carded.', options:[['Yellow',{detail:'Yellow'}],['Red',{detail:'Red'}]] },
  { id:'sub', key:'U', label:'Substitution', order:['off','on'], help:'Choose who goes off, then who comes on.' },
];
export const actionFor = e => ACTIONS.find(a => a.id === e.type) || ACTIONS.find(a => a.id === 'score' && a.options.some(o => o[1].type === e.type));
export const MARKS = ['Start first half', 'End first half', 'Start second half', 'End match'];

/** What to ask next, or null when the event is complete. Opposition players are never asked for. */
export function nextStep(action, answers) {
  for (const step of action.order) {
    if (step in answers) continue;
    if (step === 'player' && (answers.team === 'them' || answers.option?.type === 'penalty-try')) continue;
    return step;
  }
  return null;
}
export function buildEvent(action, answers, t, id) {
  const e = { id, t:Math.round(t * 10) / 10, type:action.id, level:2, team:answers.team || 'us', ...answers.option };
  const p = action.id === 'sub' ? answers.off : answers.player;
  if (p && e.team === 'us') e.player = p;
  if (action.id === 'sub' && answers.on) e.on = answers.on;
  return e;
}
export function newMatch(us, them, players, id) {
  return { id, us, them, players, events:[], marks:[], position:0, activeMs:0, updated:Date.now() };
}
/** One player per line: "7 Sam Smith". Lines without a number, or repeating one, are reported back. */
export function parseSquad(text) {
  const players = [], bad = [];
  for (const line of text.split('\n').map(l => l.trim()).filter(Boolean)) {
    const m = line.match(/^(\d{1,2})(?:[\s.,:)-]+(.*))?$/), no = m && +m[1];
    if (!no || players.some(p => p.no === no)) { bad.push(line); continue; }
    players.push({ no, name:(m[2] || '').trim() || `Player ${no}` });
  }
  return { players:players.sort((a, b) => a.no - b.no), bad };
}
/** Shirts 1 to 15 start; substitutions up to time t change who is on. */
export function onField(match, t = Infinity) {
  const on = new Set(match.players.filter(p => p.no <= 15).map(p => p.no));
  for (const e of [...match.events].sort((a, b) => a.t - b.t || a.id - b.id)) if (e.type === 'sub' && e.t <= t) { on.delete(e.player); if (e.on) on.add(e.on); }
  return on;
}
export function halvesOf(m) {
  const last = Math.max(m.position || 0, ...m.events.map(e => e.t), ...m.marks, 60), [a = 0, b, c, d] = m.marks;
  const halves = [{ start:a, end:Math.max(a + 60, b ?? last) }];
  if (c !== undefined) halves.push({ start:c, end:Math.max(c + 60, d ?? last) });
  return halves;
}
/** Running minutes each player was on, including stoppages. Null until kick-off is marked. */
export function minutesPlayed(m) {
  if (!m.marks.length) return null;
  const out = {}, halves = halvesOf(m), subs = m.events.filter(e => e.type === 'sub').sort((a, b) => a.t - b.t || a.id - b.id);
  for (const { no } of m.players) {
    let on = no <= 15 ? -Infinity : null, secs = 0;
    const add = (from, to) => { for (const h of halves) secs += Math.max(0, Math.min(to, h.end) - Math.max(from, h.start)); };
    for (const s of subs) { if (s.player === no && on !== null) { add(on, s.t); on = null; } if (s.on === no && on === null) on = s.t; }
    if (on !== null) add(on, Infinity);
    out[no] = Math.round(secs / 60);
  }
  return out;
}
export function toReport(m) {
  const POSITIONS = ['Loosehead prop','Hooker','Tighthead prop','Lock','Lock','Blindside flanker','Openside flanker','Number eight','Scrum-half','Fly-half','Left wing','Inside centre','Outside centre','Right wing','Full-back'];
  const mins = m.analyst ? null : minutesPlayed(m);
  return { match:{ id:m.id, us:m.us, them:m.them, analyst:!!m.analyst, halves:halvesOf(m), marked:m.marks.length === 4 },
    players:m.players.map(p => ({ ...p, position:POSITIONS[p.no - 1] || 'Replacement', ...(mins && { minutes:mins[p.no] }) })),
    // The button is pressed after the moment, so clips start before it.
    events:[...m.events].sort((a, b) => a.t - b.t || a.id - b.id).map(e => m.analyst ? e : ({ ...e, clipFrom:Math.max(0, e.t - 7), end:e.t + 5 })) };
}
const text = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
/** Checks match data from a file before any of it is trusted. Returns a clean match or throws. */
export function cleanMatch(m) {
  const num = v => typeof v === 'number' && Number.isFinite(v) && v >= 0, fail = () => { throw new Error('Not a match file'); };
  if (!m || typeof m.us !== 'string' || typeof m.them !== 'string' || ![m.players, m.events, m.marks].every(Array.isArray)) fail();
  const shirts = new Set();
  const players = m.players.map(p => { if (!Number.isInteger(p?.no) || p.no < 1 || p.no > 99 || shirts.has(p.no)) fail(); shirts.add(p.no);
    return { no:p.no, pid:typeof p.pid === 'string' && /^[a-z0-9]{1,40}$/.test(p.pid) ? p.pid : null, name:text(String(p.name ?? ''), 60) || `Player ${p.no}` }; });
  const ids = new Set();
  const events = m.events.map(e => {
    if (!e || !num(e.t) || !Number.isInteger(e.id) || ids.has(e.id) || !actionFor(e) || !['us', 'them'].includes(e.team)) fail();
    ids.add(e.id);
    const out = { id:e.id, t:e.t, type:e.type, level:2, team:e.team };
    for (const k of ['outcome', 'detail', 'area']) if (typeof e[k] === 'string') out[k] = e[k].slice(0, 60);
    for (const k of ['player', 'on']) if (shirts.has(e[k])) out[k] = e[k];
    return out;
  });
  if (m.marks.length > 4 || !m.marks.every(num)) fail();
  const f = m.final, out = { ...newMatch(text(m.us, 40), text(m.them, 40), players, String(m.id).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40) || 'match'), events, marks:m.marks,
    position:num(m.position) ? m.position : 0, activeMs:num(m.activeMs) ? m.activeMs : 0, updated:num(m.updated) ? m.updated : Date.now() };
  return { ...out, date:/^\d{4}-\d\d-\d\d$/.test(m.date) ? m.date : '', side:['home', 'away', 'neutral'].includes(m.side) ? m.side : 'home', ground:text(m.ground, 60), competition:text(m.competition, 60),
    final:f && Number.isInteger(f.us) && Number.isInteger(f.them) && f.us >= 0 && f.them >= 0 && f.us < 1000 && f.them < 1000 ? { us:f.us, them:f.them } : null };
}
export function readMatchFile(json) { const m = JSON.parse(json); if (m?.format !== 'club-match-stats') throw new Error('Not a match file'); return cleanMatch(m); }
export const writeMatchFile = m => JSON.stringify({ format:'club-match-stats', ...m }, null, 1);
