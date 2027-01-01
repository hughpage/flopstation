// Club records and season sums, with no page code. A player has one permanent id; the shirt number belongs to the match.
import * as S from './stats.js';
import { minutesPlayed, cleanMatch } from './scoring.js';

export const POSITIONS = ['Prop', 'Hooker', 'Lock', 'Back row', 'Scrum-half', 'Fly-half', 'Centre', 'Wing or full-back'];
export const COLOURS = { Claret:'#7d0d36', Navy:'#14284f', Green:'#0f4a33', Royal:'#1d3f9e', Black:'#242424', Red:'#9c1420', Purple:'#4b1f6f' };
export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), b => (b % 36).toString(36)).join('');
export const emptyClub = () => ({ v:2, club:null, players:[], matches:{} });
export const isPlaceholder = name => !name || /^Player \d+$/.test(name);
const byDate = (a, b) => (a.date || '').localeCompare(b.date || '') || a.updated - b.updated;
export const listMatches = ws => Object.values(ws.matches).sort(byDate);

/** Seasons are a calendar year, or run across two years from August. */
export function seasonOf(date, split) {
  if (!date) return 'No date'; const y = +date.slice(0, 4), m = +date.slice(5, 7);
  return !split ? String(y) : m >= 8 ? `${y}/${String(y + 1).slice(2)}` : `${y - 1}/${String(y).slice(2)}`;
}
export const seasons = ws => [...new Set(listMatches(ws).map(m => seasonOf(m.date, ws.club?.split)))].sort().reverse();
export const inSeason = (ws, season) => listMatches(ws).filter(m => !season || seasonOf(m.date, ws.club?.split) === season);

/** complete: all four half markers set. Only complete matches count towards season figures. */
export function status(m, today = '') {
  if (m.events.length || m.marks.length) return m.marks.length === 4 ? 'complete' : 'progress';
  return m.final ? 'result' : m.date > today ? 'fixture' : 'todo';
}
export const tagged = m => ({ us:S.score(m.events, 'us'), them:S.score(m.events, 'them') });
export const result = m => m.final || (status(m) === 'complete' ? tagged(m) : null);
export const mismatch = m => { const t = tagged(m); return !!m.final && status(m) === 'complete' && (t.us !== m.final.us || t.them !== m.final.them); };
export const counts = m => status(m) === 'complete' && !m.analyst && !m.copy;
export function record(matches) {
  const r = { won:0, drawn:0, lost:0, for:0, against:0, played:0 };
  for (const m of matches) { const x = result(m); if (!x || m.copy) continue; r.played++; r.for += x.us; r.against += x.them; r[x.us > x.them ? 'won' : x.us < x.them ? 'lost' : 'drawn']++; }
  return r;
}

export function line(events, countImpeded) {
  const T = S.tackles(events, countImpeded), n = (t, f) => S.pick(events, t, f).length, own = events.filter(e => e.team === 'us');
  return { tackles:T.made.length, attempts:T.all.length, missed:T.missed.length, carries:n('carry'), kicks:n('kick'), won:n('won'), lost:n('lost'), errors:n('error', { team:'us' }),
    penalties:n('penalty', { team:'us' }), cards:n('card', { team:'us' }), tries:n('try', { team:'us' }), points:S.score(own, 'us') };
}
export function teamLines(matches, countImpeded) {
  return matches.map(m => { if (!counts(m)) return { m, line:null };
    const l = line(m.events, countImpeded), lo = S.lineouts(m.events, 'us'), sc = S.scrums(m.events, 'us');
    return { m, line:{ ...l, tacklePct:S.pct(l.tackles, l.attempts), lineoutPct:S.pct(lo.won.length, lo.all.length), lineouts:lo.all.length, lineoutsWon:lo.won.length, scrums:sc.all.length, scrumsWon:sc.won.length } }; });
}
/** Season totals per player, following the person rather than the shirt. */
export function playerLines(matches, countImpeded) {
  const out = new Map();
  for (const m of matches.filter(counts)) { const mins = minutesPlayed(m);
    for (const p of m.players) { if (!p.pid) continue;
      const l = line(m.events.filter(e => e.player === p.no), countImpeded), min = mins[p.no]; if (!min && !Object.values(l).some(Boolean)) continue;
      const t = out.get(p.pid) || { pid:p.pid, apps:0, starts:0, minutes:0, games:[] };
      t.apps++; t.starts += p.no <= 15; t.minutes += min; t.games.push({ m, no:p.no, minutes:min, line:l });
      for (const k in l) t[k] = (t[k] || 0) + l[k];
      out.set(p.pid, t); } }
  return out;
}
/** Null under 80 minutes: a few minutes on the field gives a misleading rate. */
export const per80 = (n, minutes) => minutes >= 80 ? Math.round(n * 800 / minutes) / 10 : null;

/* ---------- team sheets ---------- */
const blank = no => ({ no, pid:null, name:`Player ${no}` });
export function startSheet(ws, date, skip) {
  const live = id => ws.players.find(p => p.id === id && !p.archived);
  const last = listMatches(ws).filter(m => m.id !== skip && m.players.some(p => p.pid) && (!date || !m.date || m.date < date)).at(-1);
  const sheet = last ? last.players.map(p => live(p.pid) ? { no:p.no, pid:p.pid, name:live(p.pid).name } : blank(p.no)) : [];
  if (!last) for (const p of ws.players) if (!p.archived && p.number && !sheet.some(s => s.no === p.number)) sheet.push({ no:p.number, pid:p.id, name:p.name });
  for (let no = 1; no <= 15; no++) if (!sheet.some(s => s.no === no)) sheet.push(blank(no));
  return { sheet:sheet.sort((a, b) => a.no - b.no), from:last || null };
}
/** Puts a player in a shirt. If they were already in another, the two players swap. Returns the other shirt, or null. */
export function setShirt(sheet, no, player) {
  const here = sheet.find(s => s.no === no), other = player && sheet.find(s => s.pid === player.id && s.no !== no);
  if (other) Object.assign(other, here?.pid ? { pid:here.pid, name:here.name } : blank(other.no));
  const next = player ? { no, pid:player.id, name:player.name } : blank(no);
  if (here) Object.assign(here, next); else sheet.push(next);
  sheet.sort((a, b) => a.no - b.no); return other ? other.no : null;
}

/* ---------- squad ---------- */
export function addPlayer(ws, name, extra = {}) { const p = { id:uid(), name:name.trim().slice(0, 60), position:'', number:null, archived:false, ...extra }; ws.players.push(p); return p; }
export const findByName = (ws, name) => ws.players.find(p => p.name.toLowerCase() === name.trim().toLowerCase());
/** Checks rows of separate number and name fields. Rows without a name are ignored. */
export function checkRows(ws, rows) {
  const out = [], nos = new Set(), names = new Set();
  for (const r of rows) { const name = String(r.name || '').trim(), raw = String(r.no ?? '').trim(), no = raw ? +raw : null; if (!name) continue;
    if (/^\d/.test(name) || isPlaceholder(name)) return { error:`“${name}” isn’t a name. Put the number in its own box.` };
    if (raw && !(Number.isInteger(no) && no >= 1 && no <= 99)) return { error:`Use a number from 1 to 99 for ${name}, or leave it empty.` };
    if (no && nos.has(no)) return { error:`Two players have ${no}.` }; const taken = no && ws.players.find(p => p.number === no && !p.archived); if (taken) return { error:`${taken.name} already has ${no} as their usual number.` };
    if (names.has(name.toLowerCase()) || findByName(ws, name)) return { error:`${name} is there twice. Add an initial to tell them apart.` };
    nos.add(no); names.add(name.toLowerCase()); out.push({ name, number:no, position:POSITIONS.includes(r.position) ? r.position : '' }); }
  return { rows:out };
}
export const addRows = (ws, rows) => rows.map(({ name, ...r }) => addPlayer(ws, name, r));
/** Spreadsheet cells or a pasted list, as separate numbers and names. */
export const splitPaste = text => text.split(/\r?\n/).filter(l => l.trim()).map(l => { const m = l.trim().match(/^(\d{1,2})[\s,.;:)-]+(.+)$/); return m ? { no:m[1], name:m[2].trim() } : { no:null, name:l.trim() }; });
export function renamePlayer(ws, id, name) {
  ws.players.find(p => p.id === id).name = name;
  for (const m of Object.values(ws.matches)) for (const p of m.players) if (p.pid === id) p.name = name;
}
/** Removes the person's details everywhere. Team totals stay right because the events keep their shirt number. */
export function erasePlayer(ws, id) {
  ws.players = ws.players.filter(p => p.id !== id);
  for (const m of Object.values(ws.matches)) for (const p of m.players) if (p.pid === id) Object.assign(p, blank(p.no));
}

/* ---------- bringing data in ---------- */
/** Adds a match from a file or an older version, linking names to the squad and adding any that are new. */
export function adoptMatch(ws, m) {
  for (const p of m.players) { if (ws.players.some(x => x.id === p.pid)) continue;
    p.pid = null; if (isPlaceholder(p.name)) continue;
    const known = findByName(ws, p.name) || addPlayer(ws, p.name, { number:ws.players.some(x => x.number === p.no) ? null : p.no });
    if (!m.players.some(x => x.pid === known.id)) { p.pid = known.id; p.name = known.name; } }
  if (ws.matches[m.id]) m.id = uid();
  ws.matches[m.id] = m; return m;
}
export function fromV1(all) {
  const ws = emptyClub(), local = t => { const d = new Date(t), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  for (const old of Object.values(all || {}).sort((a, b) => a.updated - b.updated)) {
    let m; try { m = cleanMatch(old); } catch { continue; }
    m.date ||= local(m.updated); m.guessedDate = true; if (old.pause === false) m.pause = false; adoptMatch(ws, m); ws.club = { name:m.us, ground:'', colour:'Claret', split:false, impeded:false };
  }
  return ws;
}
export function readBackup(json) {
  const d = JSON.parse(json), fail = () => { throw new Error('Not a backup'); }, str = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
  if (d?.format !== 'club-match-stats-backup' || !str(d.club?.name, 40) || !Array.isArray(d.players) || typeof d.matches !== 'object' || !d.matches) fail();
  const ws = emptyClub(), c = d.club; ws.club = { name:str(c.name, 40), ground:str(c.ground, 60), colour:COLOURS[c.colour] ? c.colour : 'Claret', split:!!c.split, impeded:!!c.impeded };
  for (const p of d.players) { if (typeof p?.id !== 'string' || !/^[a-z0-9]{1,40}$/.test(p.id) || !str(p.name, 60) || ws.players.some(x => x.id === p.id)) fail();
    ws.players.push({ id:p.id, name:str(p.name, 60), position:POSITIONS.includes(p.position) ? p.position : '', number:Number.isInteger(p.number) && p.number > 0 && p.number < 100 ? p.number : null, archived:!!p.archived }); }
  for (const x of Object.values(d.matches)) { const m = cleanMatch(x); for (const p of m.players) if (p.pid && !ws.players.some(y => y.id === p.pid)) p.pid = null; if (ws.matches[m.id]) fail(); ws.matches[m.id] = m; }
  return ws;
}
export const writeBackup = ws => JSON.stringify({ format:'club-match-stats-backup', ...ws });
