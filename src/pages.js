// The club pages: match list, match details and team sheet, season, one player's history, squad, and club setup.
import * as K from './club.js';
import * as S from './stats.js';
import * as store from './store.js';
import * as cloud from './cloud.js';
import { readMatchFile } from './scoring.js';
import { canSave, saveFile, whenReady } from './files.js';

const SPOT = { 1:'Prop', 2:'Hooker', 3:'Prop', 4:'Lock', 5:'Lock', 6:'Back row', 7:'Back row', 8:'Back row', 9:'Scrum-half', 10:'Fly-half', 11:'Wing or full-back', 12:'Centre', 13:'Centre', 14:'Wing or full-back', 15:'Wing or full-back' };
const STATUS = { complete:'Full stats', progress:'Part scored', result:'Result only', fixture:'Upcoming', todo:'Not scored' };
export const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
export const showDate = (s, year) => s ? new Date(s + 'T12:00').toLocaleDateString('en-GB', { day:'numeric', month:'short', ...(year && { year:'numeric' }) }) : 'No date';
export const place = m => ({ home:'Home', away:'Away', neutral:'Neutral ground' })[m.side];

export function createPages({ esc, state, render, root }) {
  const $ = id => document.getElementById(id), ws = () => store.ws(), go = h => { if (location.hash === h) render(); else location.hash = h; };
  const opt = (v, t, cur) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(t)}</option>`;
  const say = (id, text) => { const el = $(id); if (el) el.textContent = text; };
  const season = () => { const all = K.seasons(ws()); if (state.season !== '' && !all.includes(state.season)) state.season = all[0] ?? ''; return state.season; };
  const picker = allowAll => `<label class="pick">Season<select id="season">${allowAll ? opt('', 'All seasons', season()) : ''}${K.seasons(ws()).map(s => opt(s, s, season())).join('')}</select></label>`;
  const word = r => r.us > r.them ? 'Won' : r.us < r.them ? 'Lost' : 'Drew';
  const plural = (n, s, many = s + 's') => `${n} ${n === 1 ? s : many}`;
  const summary = r => [`Won ${r.won}`, r.drawn && `drew ${r.drawn}`, `lost ${r.lost}`].filter(Boolean).join(', ');
  whenReady(() => document.querySelectorAll('[data-needs-save]').forEach(b => { b.hidden = false; }));

  const rowsFor = (rows, from) => rows.map((x, i) => `<div class="prow"><input id="pr-no-${i}" data-row="${i}" data-col="no" inputmode="numeric" maxlength="2" aria-label="Number, row ${i + 1}" value="${esc(x.no)}"><input id="pr-name-${i}" data-row="${i}" data-col="name" maxlength="60" autocomplete="off" aria-label="Name, row ${i + 1}" value="${esc(x.name)}"></div>`).join('');
  const blankRows = () => Array.from({ length:23 }, (_, i) => ({ no:String(i + 1), name:'' }));
  /* ---------- matches ---------- */
  function matches() {
    const all = K.inSeason(ws(), season()), r = K.record(all), max = Math.max(10, ...all.map(m => { const x = K.result(m); return x ? Math.abs(x.us - x.them) : 0; }));
    const row = m => { const x = K.result(m), st = K.status(m, today()), part = st === 'progress' && !x ? K.tagged(m) : null, d = x ? x.us - x.them : 0, w = 50 * Math.abs(d) / max;
      const href = ['todo', 'fixture'].includes(st) && store.canEdit() ? `#details-${m.id}` : `#match-${m.id}`;
      return `<li><a class="match" href="${href}"><time datetime="${m.date}">${showDate(m.date)}</time><span class="opp"><b>${esc(m.them)}</b><small>${[place(m), m.competition].filter(Boolean).map(esc).join(', ')}</small></span>
        <span class="res">${x ? `<b>${x.us}–${x.them}</b><small>${word(x)}</small>` : part ? `<b>${part.us}–${part.them}</b><small>So far</small>` : ''}</span>
        <span class="margin" aria-hidden="true">${x ? `<i class="${d >= 0 ? 'c-us' : 'c-them'}" style="width:${w}%;${d >= 0 ? 'left:50%' : `right:50%`}"></i>` : ''}</span><span class="st st-${st}">${m.copy ? 'Second copy' : STATUS[st]}</span></a></li>`; };
    return `<div class="title"><div><h1>${all.length ? summary(r) : 'No matches yet'}</h1><p class="lead">${all.length ? `${plural(r.played, 'match', 'matches')} with a result, scoring ${r.for} points and conceding ${r.against}.` : store.canEdit() ? 'Add a match to start your record. You can score it from video, or just enter the result.' : 'Matches appear here once your club adds them.'}</p></div>
      <div class="line">${store.canEdit() ? '<a class="act" href="#new">Add a match</a>' : ''}${K.seasons(ws()).length ? picker(true) : ''}</div></div>
      ${all.length ? `<div class="legend-row"><span>Winning margin</span></div><ol class="matches">${[...all].reverse().map(row).join('')}</ol>` : ''}`;
  }

  /* ---------- match details and team sheet ---------- */
  function detailDraft(id) {
    const key = id || 'new'; if (state.draft?.key === key) return state.draft;
    const m = id && store.getMatch(id), c = ws().club;
    const base = m ? { them:m.them, date:m.date, side:m.side || 'home', ground:m.ground || '', competition:m.competition || '', fus:m.final?.us ?? '', fthem:m.final?.them ?? '', sheet:m.players.map(p => ({ ...p })), from:null }
      : { them:'', date:today(), side:'home', ground:c.ground, competition:'', fus:'', fthem:'', sheet:null, from:null };
    if (!base.sheet?.length) { const s = K.startSheet(ws(), base.date, id); base.sheet = s.sheet; base.from = s.from?.id || null; }
    return state.draft = { key, asking:false, touched:false, ...base };
  }
  function details(id) {
    const m = id && store.getMatch(id), d = detailDraft(id), squad = ws().players, from = d.from && store.getMatch(d.from), uses = k => [...new Set(Object.values(ws().matches).map(x => x[k]).filter(Boolean))].sort();
    const used = new Set(m ? m.events.flatMap(e => [e.player, e.on]).filter(Boolean) : []);
    const row = no => { const s = d.sheet.find(x => x.no === no), ok = p => !p.archived || p.id === s?.pid, spot = SPOT[no], fit = squad.filter(p => ok(p) && p.position === spot), rest = squad.filter(p => ok(p) && (!spot || p.position !== spot));
      const o = l => [...l].sort((a, b) => a.name.localeCompare(b.name)).map(p => opt(p.id, p.name, s?.pid)).join('');
      return `<label class="shirt-row"><b>${no}</b><select id="sh-${no}" data-shirt="${no}" aria-label="Shirt ${no}">${no > 15 ? opt('-', 'Not used', s ? '' : '-') : ''}<option value=""${s && !s.pid ? ' selected' : ''}>Number only</option>${spot && fit.length ? `<optgroup label="${spot}">${o(fit)}</optgroup><optgroup label="Others">${o(rest)}</optgroup>` : o(rest)}</select></label>`; };
    const top = Math.max(23, ...d.sheet.map(s => s.no)), nos = (a, b) => Array.from({ length:b - a + 1 }, (_, i) => a + i), st = m ? K.status(m, today()) : 'todo';
    return `<h1>${m ? 'Match details' : 'Add a match'}</h1>${m?.copy ? `<p class="warn">Two people changed this match at the same time, so both versions were kept. This copy isn’t counted in season figures. Delete it if you don’t need it, or delete the other one and then use this. <button type="button" class="plain" data-do="use-copy">Use this copy</button></p>` : ''}${m ? '' : '<p class="lead">For an old match without video, fill in the final score and save. That adds it to your history as a result only.</p>'}
      <form id="match-form" class="form"><div class="grid3"><label>Opposition<input id="mf-them" data-f="them" required maxlength="40" list="opps" autocomplete="off" value="${esc(d.them)}"></label><label>Date<input id="mf-date" data-f="date" type="date" required value="${esc(d.date)}"></label>
      <label>Venue<select id="mf-side" data-f="side">${opt('home', 'Home', d.side)}${opt('away', 'Away', d.side)}${opt('neutral', 'Neutral', d.side)}</select></label><label>Ground<input id="mf-ground" data-f="ground" maxlength="60" autocomplete="off" value="${esc(d.ground)}"></label>
      <label>Competition<input id="mf-comp" data-f="competition" maxlength="60" list="comps" autocomplete="off" value="${esc(d.competition)}"></label>
      <fieldset class="final"><legend>Final score, if known</legend><input id="mf-fus" data-f="fus" inputmode="numeric" maxlength="3" aria-label="${esc(ws().club.name)} final score" value="${esc(d.fus)}"><span>–</span><input id="mf-fthem" data-f="fthem" inputmode="numeric" maxlength="3" aria-label="Opposition final score" value="${esc(d.fthem)}"></fieldset></div>
      <datalist id="opps">${uses('them').map(x => `<option value="${esc(x)}">`).join('')}</datalist><datalist id="comps">${uses('competition').map(x => `<option value="${esc(x)}">`).join('')}</datalist>
      <h2>Team sheet</h2><p class="note">${from ? `Copied from ${esc(from.them)}, ${showDate(from.date, true)}. Change only what’s different.` : m ? 'Changing who wore a shirt moves that shirt’s events to the new player.' : squad.length ? 'Filled in from your squad’s usual numbers.' : 'Your squad is empty, so shirts are numbers only. You can add names below or later.'} Choosing someone who already has a shirt swaps the two.</p>
      <p class="note strong" id="sheet-note" role="status">${esc(d.note || '')}</p>
      <div class="sheet"><div><h3>Starting</h3><div class="shirt-cols">${nos(1, 15).map(row).join('')}</div></div><div><h3>Bench</h3><div class="shirt-cols one">${nos(16, top).map(row).join('')}</div>${top < 30 ? '<button type="button" class="plain" data-do="more-shirts">Add a shirt</button>' : ''}</div></div>
      <div class="inline"><label>Number<input id="np-no" inputmode="numeric" maxlength="2" value="${esc(d.npNo || '')}"></label><label>New player’s name<input id="np-name" maxlength="60" autocomplete="off" value="${esc(d.npName || '')}"></label><button type="button" class="plain" data-do="new-player">Add to squad and team sheet</button></div>
      <p class="err" id="mf-err" role="alert"></p>
      <div class="line"><button class="act" value="score">${m && m.events.length ? 'Save and keep scoring' : 'Save and score from video'}</button><button class="plain" value="save">Save</button>${m ? (d.asking ? `<span>Delete this match and its ${plural(m.events.length, 'event')}?</span><button type="button" class="plain danger" data-do="delete-match">Delete</button><button type="button" class="plain" data-do="keep-match">Keep</button>` : '<button type="button" class="plain danger" data-do="ask-delete">Delete match</button>') : ''}</div></form>`;
  }
  function saveDetails(id, then) {
    const d = state.draft, whole = v => /^\d{1,3}$/.test(String(v).trim()), a = String(d.fus).trim(), b = String(d.fthem).trim();
    const err = !d.them.trim() ? 'Enter the opposition.' : !d.date ? 'Enter the date.' : (a || b) && !(whole(a) && whole(b)) ? 'Enter both final scores as whole numbers, or leave both empty.' : '';
    if (err) return say('mf-err', err);
    const m = id ? store.getMatch(id) : { id:K.uid(), us:ws().club.name, events:[], marks:[], position:0, activeMs:0 };
    Object.assign(m, { them:d.them.trim(), date:d.date, side:d.side, ground:d.ground.trim(), competition:d.competition.trim(), final:a ? { us:+a, them:+b } : null, players:d.sheet.map(s => ({ ...s })) }); delete m.guessedDate;
    store.putMatch(m); state.draft = null; state.season = K.seasonOf(m.date, ws().club.split); go(then === 'score' ? `#score-${m.id}` : m.final || m.events.length ? `#match-${m.id}` : '#matches');
  }

  /* ---------- season ---------- */
  function trend(rows, title, get, { unit = '', tip, max } = {}) {
    const pts = rows.map(r => ({ r, v:get(r) })).filter(p => p.v !== null && p.v !== undefined); if (!pts.length) return '';
    const top = max || Math.max(...pts.map(p => p.v), 1) * 1.1, avg = pts.reduce((n, p) => n + p.v, 0) / pts.length, h = v => 100 * v / top;
    return `<figure class="trend"><h3>${title}</h3><p class="note">Average ${unit ? Math.round(avg) : Math.round(avg * 10) / 10}${unit}</p><div class="plot"><i class="avg" style="bottom:${h(avg)}%"></i>${pts.map((p, i) => { const t = `${p.r.m.them}, ${showDate(p.r.m.date)}: ${p.v}${unit}${tip ? ` (${tip(p.r)})` : ''}`; return `<a href="${p.r.href || `#match-${p.r.m.id}`}" aria-label="${esc(t)}" data-tip="${esc(t)}"><i class="c-us" style="height:${h(p.v)}%">${i === 0 || i === pts.length - 1 ? `<b>${p.v}${unit}</b>` : ''}</i></a>`; }).join('')}</div>
      <div class="axis"><span>${showDate(pts[0].r.m.date)}</span>${pts.length > 1 ? `<span>${showDate(pts.at(-1).r.m.date)}</span>` : ''}</div></figure>`;
  }
  function headline(rows) {
    const n = rows.length, name = ws().club.name; if (n < 4) { const r = K.record(K.inSeason(ws(), season())); return [`${name}: ${summary(r).toLowerCase()}`, n ? 'Trends become useful after about four fully scored matches.' : '']; }
    const k = Math.floor(n / 2), avg = (l, f) => l.reduce((s, r) => s + f(r.line), 0) / l.length, a = rows.slice(0, k), b = rows.slice(-k), pen = [avg(a, l => l.penalties), avg(b, l => l.penalties)], rate = l => S.pct(l.reduce((s, r) => s + r.line.tackles, 0), l.reduce((s, r) => s + r.line.attempts, 0)), tk = [rate(a), rate(b)], f = x => Math.round(x * 10) / 10;
    const h = Math.abs(pen[0] - pen[1]) >= 1 ? `Penalties are ${pen[1] < pen[0] ? 'down' : 'up'} from ${f(pen[0])} to ${f(pen[1])} a match` : `Penalties are steady at about ${f((pen[0] + pen[1]) / 2)} a match`;
    return [h, `Tackle success ${tk[0] === tk[1] ? `stayed at ${tk[0]}%` : `went from ${tk[0]}% to ${tk[1]}%`}. Both compare the first ${k} fully scored matches with the last ${k}.`];
  }
  const COLS = [['Tackles made', 'tackles'], ['Tackles missed', 'missed'], ['Carries', 'carries'], ['Turnovers won', 'won'], ['Turnovers lost', 'lost'], ['Handling errors', 'errors'], ['Penalties', 'penalties'], ['Tries', 'tries'], ['Points', 'points']];
  function seasonView() {
    const all = K.inSeason(ws(), season()), rows = K.teamLines(all, ws().club.impeded).filter(r => r.line), P = K.playerLines(all, ws().club.impeded), [h, lead] = headline(rows), rate = state.rate;
    const people = ws().players.filter(p => P.has(p.id)).sort((a, b) => (a.number || 99) - (b.number || 99) || a.name.localeCompare(b.name)), cell = (t, k) => rate ? K.per80(t[k], t.minutes)?.toFixed(1) ?? '–' : t[k], pc = v => v === null ? '–' : v + '%';
    return `<div class="title"><div><h1>${esc(h)}</h1><p class="lead">${esc(lead)}</p></div>${picker(true)}</div>
      <p class="note">${rows.length} of ${plural(all.length, 'match', 'matches')} ${rows.length === 1 ? 'counts' : 'count'} here. Part-scored matches, results without stats${all.some(m => m.analyst) ? ', and the analyst’s match, which uses different definitions,' : ''} are left out so averages are fair.</p>
      ${rows.length ? `<div class="trends">${trend(rows, 'Penalties conceded', r => r.line.penalties)}${trend(rows, 'Tackle success', r => r.line.tacklePct, { unit:'%', max:100, tip:r => `${r.line.tackles} of ${r.line.attempts}` })}${trend(rows, 'Own lineouts won', r => r.line.lineoutPct, { unit:'%', max:100, tip:r => `${r.line.lineoutsWon} of ${r.line.lineouts}` })}${trend(rows, 'Handling errors', r => r.line.errors)}</div>
      <section><div class="title"><h2>Players</h2><fieldset class="seg"><legend>Show</legend><label><input type="radio" name="rate" id="rate-0" value="0"${rate ? '' : ' checked'}>Totals</label><label><input type="radio" name="rate" id="rate-1" value="1"${rate ? ' checked' : ''}>Per 80 minutes</label></fieldset></div>
      <p class="note">In usual shirt order, not ranked. Minutes include stoppages.${rate ? ' Players with under 80 minutes show a dash, because a short spell gives a misleading rate.' : ''}</p>
      <div class="scroll" tabindex="0" role="region" aria-label="Player season stats"><table class="players"><thead><tr><th class="name">Player</th><th>Matches</th><th>Starts</th><th>Minutes</th><th>Tackle success</th>${COLS.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${people.map(p => { const t = P.get(p.id); return `<tr><th scope="row" class="name"><a href="#person-${p.id}">${esc(p.name)}</a><small>${esc(p.position)}</small></th><td>${t.apps}</td><td>${t.starts}</td><td>${t.minutes}</td><td>${pc(S.pct(t.tackles, t.attempts))}</td>${COLS.map(c => `<td>${cell(t, c[1])}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div></section>
      <section><h2>Match by match</h2><div class="scroll" tabindex="0" role="region" aria-label="Team stats by match"><table class="players"><thead><tr><th class="name">Match</th><th>Result</th><th>Tackle success</th><th>Tackles missed</th><th>Penalties</th><th>Cards</th><th>Lineouts won</th><th>Scrums won</th><th>Turnovers won</th><th>Turnovers lost</th><th>Handling errors</th></tr></thead><tbody>${rows.map(({ m, line:l }) => `<tr><th scope="row" class="name"><a href="#match-${m.id}">${esc(m.them)}</a><small>${showDate(m.date)}</small></th><td>${K.result(m).us}–${K.result(m).them}</td><td>${pc(l.tacklePct)}</td><td>${l.missed}</td><td>${l.penalties}</td><td>${l.cards}</td><td>${l.lineoutsWon} of ${l.lineouts}</td><td>${l.scrumsWon} of ${l.scrums}</td><td>${l.won}</td><td>${l.lost}</td><td>${l.errors}</td></tr>`).join('')}</tbody></table></div></section>` : '<p class="lead">Season figures appear once you’ve scored a full match, with the start and end of both halves marked.</p>'}`;
  }

  /* ---------- one player ---------- */
  function person(id) {
    const p = ws().players.find(x => x.id === id); if (!p) return missing('That player isn’t in your squad.');
    const all = K.inSeason(ws(), season()), t = K.playerLines(all, ws().club.impeded).get(id), worn = t && [...new Set(t.games.map(g => g.no))].sort((a, b) => a - b), big = (v, l) => `<div class="fact"><span class="big">${v}</span><small>${l}</small></div>`;
    const rows = t?.games.map(g => ({ m:g.m, line:g.line, href:`#match-${g.m.id}-p${g.no}` }));
    return `${store.canEdit() ? '<a class="back" href="#squad">Squad</a>' : ''}<div class="title"><div><h1>${esc(p.name)}</h1><p class="lead">${[p.position, t && `${plural(t.apps, 'match', 'matches')}, ${t.starts} as a starter, wearing ${worn.length > 1 ? `${worn.slice(0, -1).join(', ')} and ${worn.at(-1)}` : worn[0]}`].filter(Boolean).map(esc).join('. ')}.</p></div>${picker(true)}</div>
      ${t ? `<div class="facts">${big(t.minutes, 'Minutes, including stoppages')}${big(t.attempts ? S.pct(t.tackles, t.attempts) + '%' : '–', `Tackle success, ${t.tackles} of ${t.attempts}`)}${big(t.carries, 'Carries')}${big(t.won, 'Turnovers won')}${big(t.penalties, 'Penalties')}${big(t.tries, 'Tries')}</div>
      <div class="trends">${trend(rows, 'Tackles made', r => r.line.tackles)}${trend(rows, 'Carries', r => r.line.carries)}</div>
      <section><h2>Match by match</h2><div class="scroll" tabindex="0" role="region" aria-label="Match history"><table class="players"><thead><tr><th class="name">Match</th><th>Shirt</th><th>Minutes</th>${COLS.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${t.games.map(g => `<tr><th scope="row" class="name"><a href="#match-${g.m.id}-p${g.no}">${esc(g.m.them)}</a><small>${showDate(g.m.date, !season())}</small></th><td>${g.no}</td><td>${g.minutes}</td>${COLS.map(c => `<td>${g.line[c[1]]}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>` : '<p class="lead">No fully scored matches for this player in this season.</p>'}`;
  }

  /* ---------- squad ---------- */
  function squad() {
    const list = [...ws().players].sort((a, b) => a.archived - b.archived || (a.number || 99) - (b.number || 99) || a.name.localeCompare(b.name)), e = state.edit;
    const row = p => e?.id === p.id ? `<li><form class="inline" id="player-form"><label>Number<input id="pf-no" inputmode="numeric" maxlength="2" value="${p.number ?? ''}"></label><label>Name<input id="pf-name" required maxlength="60" value="${esc(p.name)}" autocomplete="off"></label><label>Position<select id="pf-pos">${opt('', 'Not set', p.position)}${K.POSITIONS.map(x => opt(x, x, p.position)).join('')}</select></label>
        <div class="line"><button class="act">Save</button><button type="button" class="plain" data-do="cancel-edit">Cancel</button><button type="button" class="plain" data-archive="${p.id}">${p.archived ? 'Bring back' : 'Archive'}</button>${e.asking ? `<span>Remove this name from every match? Team totals stay. This can’t be undone.</span><button type="button" class="plain danger" data-erase="${p.id}">Remove</button>` : `<button type="button" class="plain danger" data-do="ask-erase">Remove personal data</button>`}</div><p class="err" id="pf-err" role="alert"></p></form></li>`
      : `<li class="${p.archived ? 'gone' : ''}"><b class="no">${p.number ?? ''}</b><span><a href="#person-${p.id}">${esc(p.name)}</a><small>${p.archived ? 'Archived' : esc(p.position || 'No position set')}</small></span><button type="button" class="plain" data-editp="${p.id}">Edit</button></li>`;
    return `<h1>Squad</h1><p class="lead">${list.length ? `${plural(list.filter(p => !p.archived).length, 'player')}. Usual numbers only fill in the first team sheet. What someone wears can change every match.` : 'Add your players once, then pick them for each match.'}</p>
      <form id="add-form" class="inline add"><label>Number<input id="ap-no" data-a="no" inputmode="numeric" maxlength="2" value="${esc(state.add?.no)}"></label><label>Name<input id="ap-name" data-a="name" maxlength="60" autocomplete="off" value="${esc(state.add?.name)}"></label><label>Position<select id="ap-pos" data-a="position">${opt('', 'Not set', state.add?.position ?? '')}${K.POSITIONS.map(x => opt(x, x, state.add?.position)).join('')}</select></label><button class="act">Add player</button></form><p class="err" id="ap-err" role="alert"></p><p class="note strong" role="status">${esc(state.addNote || '')}</p>
      <ul class="squad">${list.map(row).join('')}</ul>`;
  }

  /* ---------- club ---------- */
  function club() {
    if (store.isCloud() && store.role() !== 'admin') return `<h1>${esc(ws().club.name)}</h1><p class="lead">${ws().club.ground ? `Home ground: ${esc(ws().club.ground)}. ` : ''}Only a club admin can change these details.</p>`;
    if (store.isDemo() && store.hasClub()) return `<h1>You’re viewing the demo</h1><p class="lead">Go back to your own club to change its details.</p><p><button type="button" class="act" data-space="mine">Back to my club</button></p>`;
    const online = store.isCloud(), setup = !online && !store.hasClub(), c = setup ? { name:'', ground:'', colour:'Claret', split:false } : ws().club, d = state.clubDraft || c, n = setup ? 0 : Object.keys(ws().matches).length, r = state.restore;
    return `<h1>${setup ? 'Set up your club' : 'Club details'}</h1>${setup ? '<p class="lead">You only do this once. Everything here can be changed later.</p>' : ''}
      <form id="club-form" class="form"><div class="grid3"><label>Team name<input id="cf-name" data-c="name" required maxlength="40" value="${esc(d.name)}" autocomplete="off"></label><label>Home ground<input id="cf-ground" data-c="ground" maxlength="60" value="${esc(d.ground)}" autocomplete="off"></label>
      <label>Colour<select id="cf-colour" data-c="colour">${Object.keys(K.COLOURS).map(x => opt(x, x, d.colour)).join('')}</select></label><label>Season runs<select id="cf-split" data-c="split">${opt('', 'Within one year', d.split ? '1' : '')}${opt('1', 'August to July', d.split ? '1' : '')}</select></label></div>
      ${setup ? `<h2>Players</h2><p class="note">Number is what they usually wear, and can change for each match. Leave names empty if you’d rather add players later. You can also paste a list of names from a spreadsheet into any name box.</p><div class="prow head" aria-hidden="true"><span>Number</span><span>Name</span></div><div class="prows">${rowsFor(d.rows || blankRows())}</div><button type="button" class="plain" data-do="more-rows">Add a row</button>` : ''}
      <p class="err" id="cf-err" role="alert"></p><div class="line"><button class="act">${setup ? 'Create club' : 'Save'}</button><span class="note strong" role="status">${esc(state.clubNote || '')}</span></div></form>
      ${cloud.enabled() && !online && !setup ? `<section><h2>Share with your club</h2><p class="lead">Put this club online so coaches and players can sign in and see it on their own devices.</p><p><a class="act" href="#account">Put this club online</a></p></section>` : ''}${setup && cloud.enabled() ? '<p class="note">Already invited to a club? <a href="#account">Sign in</a> instead.</p>' : ''}
      <section><h2>Backup and files</h2><p class="note">${online ? 'Your records are stored online. A backup is a copy you keep yourself.' : 'Your records are kept in this browser only. Clearing its data deletes them, so save a backup after each match.'}</p>
      <div class="line">${setup ? '' : `<button type="button" class="act" data-do="backup" data-needs-save${canSave() ? '' : ' hidden'}>Save a backup</button>`}${online ? '' : '<label class="file second">Restore a backup<input type="file" id="restore-file" accept=".json,application/json"></label>'}${setup ? '' : '<label class="file second">Open a match file<input type="file" id="match-file" accept=".json,application/json"></label>'}</div>
      ${r ? `<div class="line"><span>Replace ${esc(ws().club.name)}’s ${plural(n, 'match', 'matches')} with ${esc(r.club.name)}’s ${plural(Object.keys(r.matches).length, 'match', 'matches')} from the backup?</span><button type="button" class="plain danger" data-do="restore">Replace</button><button type="button" class="plain" data-do="keep-mine">Keep mine</button></div>` : ''}<p class="err" id="restore-err" role="alert"></p></section>`;
  }
  /* ---------- signing in, and who is in the club ---------- */
  const ROLE = { admin:'Admin', coach:'Coach or scorer', player:'Player' }, fault = e => !e?.code && !e?.status ? 'No connection. Check your internet and try again.' : e.status === 429 ? 'Too many tries. Wait a minute, then try again.' : null;
  function account() {
    const u = cloud.me(), a = state.auth ||= { email:'', sent:false };
    if (!cloud.enabled()) return `<h1>Sign-in isn’t set up yet</h1><p class="lead">This copy of the app keeps everything in the browser.</p>`;
    if (!u) return `<h1>Sign in</h1><p class="lead">${a.sent ? `We’ve sent a sign-in code to ${esc(a.email)}. It can take a minute, and may be in your spam folder.` : 'Enter your email and we’ll send you a code. There’s no password to remember.'}</p>
      <form id="${a.sent ? 'code-form' : 'email-form'}" class="form narrow">${a.sent ? '<label>Code<input id="ac-code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required></label>' : `<label>Email<input id="ac-email" type="email" autocomplete="email" required maxlength="254" value="${esc(a.email)}"></label>`}<p class="err" id="ac-err" role="alert"></p><div class="line"><button class="act">${a.sent ? 'Sign in' : 'Send me a code'}</button>${a.sent ? '<button type="button" class="plain" data-do="other-email">Use another email or send again</button>' : ''}</div></form>`;
    const mine = store.local(), list = cloud.myClubs(), n = Object.keys(mine.matches).length, left = cloud.unsent();
    return `<h1>Your account</h1><p class="lead">Signed in as ${esc(u.email)}.</p>${list.length ? `<section><h2>Your clubs</h2><ul class="people">${list.map(c => `<li><span><b>${esc(c.name)}</b><small>${ROLE[c.role]}</small></span><button type="button" class="plain" data-space="${c.id}">Open</button></li>`).join('')}</ul></section>` : `<p class="lead">You’re not in an online club yet. If someone invited you, check they used this email address, then <button type="button" class="linkish" data-do="recheck">check again</button>.</p>`}
      ${mine.club ? `<section><h2>Put ${esc(mine.club.name)} online</h2><p class="lead">This sends its ${plural(mine.players.length, 'player')} and ${plural(n, 'match', 'matches')} to shared storage. You become its admin and choose who else can see it. Videos stay on your device.</p><p><button type="button" class="act" data-do="publish"${state.working ? ' disabled' : ''}>${state.working ? 'Putting it online…' : `Put ${esc(mine.club.name)} online`}</button></p></section>` : list.length ? '' : '<p>Or <a href="#club">set up a new club</a> in this browser, then put it online.</p>'}
      <p class="err" id="ac-err" role="alert">${esc(a.error || '')}</p><section>${state.leaving ? `<div class="line"><span>${plural(left, 'change')} ${left === 1 ? 'hasn’t' : 'haven’t'} been sent yet and will be lost. Sign out anyway?</span><button type="button" class="plain danger" data-do="sign-out-now">Sign out</button><button type="button" class="plain" data-do="stay">Stay signed in</button></div>` : '<button type="button" class="plain" data-do="sign-out">Sign out</button> <span class="note">This also removes your online clubs from this browser.</span>'}</section>`;
  }
  async function loadPeople() { try { state.people = { club:cloud.current().id, ...await cloud.people() }; } catch (e) { state.people = { club:cloud.current()?.id, error:fault(e) || 'The list didn’t load. Try again.' }; } if (location.hash === '#people') render(); }
  function people() {
    const P = state.people?.club === cloud.current().id ? state.people : null; if (!P) { loadPeople(); return '<h1>People</h1><p class="lead">Loading…</p>'; } if (P.error) return `<h1>People</h1><p class="lead">${esc(P.error)}</p><button type="button" class="act" data-do="reload-people">Try again</button>`;
    const d = state.inv ||= { email:'', role:'coach', player:'' }, squad = [...ws().players].filter(p => !p.archived).sort((a, b) => a.name.localeCompare(b.name)), nm = id => ws().players.find(p => p.id === id)?.name, roles = cur => Object.keys(ROLE).map(x => opt(x, ROLE[x], cur)).join(''), pick = cur => opt('', 'Choose player', cur || '') + squad.map(p => opt(p.id, p.name, cur)).join('');
    const E = state.member, me = cloud.me().id;
    return `<h1>People</h1><p class="lead">Admins manage the club and its people. Coaches and scorers see and edit every match. Players see team stats and their own figures, but never another player’s.</p>
      <form id="invite-form" class="inline"><label>Email<input id="in-email" data-i="email" type="email" required maxlength="254" autocomplete="off" value="${esc(d.email)}"></label><label>Role<select id="in-role" data-i="role">${roles(d.role)}</select></label>${d.role === 'player' ? `<label>Who they are<select id="in-player" data-i="player">${pick(d.player)}</select></label>` : ''}<button class="act">Invite</button></form>
      <p class="err" id="in-err" role="alert"></p><p class="note strong" role="status">${esc(state.peopleNote || '')}</p>
      <section><h2>In the club</h2><ul class="people">${P.members.map(x => E?.id === x.user_id ? `<li class="wide"><form class="inline" id="member-form"><b>${esc(x.email)}</b><label>Role<select id="me-role" data-m="role">${roles(E.role)}</select></label>${E.role === 'player' ? `<label>Who they are<select id="me-player" data-m="player">${pick(E.player)}</select></label>` : ''}<div class="line"><button class="act">Save</button><button type="button" class="plain" data-do="cancel-member">Cancel</button><button type="button" class="plain danger" data-do="remove-member">${E.id === me ? 'Leave club' : 'Remove from club'}</button></div></form></li>` : `<li><span><b>${esc(x.email)}</b><small>${ROLE[x.role]}${nm(x.player_id) ? `, ${esc(nm(x.player_id))}` : ''}${x.user_id === me ? ', you' : ''}</small></span><button type="button" class="plain" data-member="${x.user_id}">Change</button></li>`).join('')}</ul></section>
      ${P.invites.length ? `<section><h2>Invited, not signed in yet</h2><ul class="people">${P.invites.map(x => `<li><span><b>${esc(x.email)}</b><small>${ROLE[x.role]}${nm(x.player_id) ? `, ${esc(nm(x.player_id))}` : ''}. ${new Date(x.expires_at) < new Date() ? 'Expired' : `Expires ${new Date(x.expires_at).toLocaleDateString('en-GB', { day:'numeric', month:'short' })}`}</small></span><button type="button" class="plain" data-uninvite="${x.id}">Cancel</button></li>`).join('')}</ul></section>` : ''}`;
  }
  const act = async (f, where, text) => { try { await f(); } catch (e) { const t = fault(e) || text(e); if ($(where)) say(where, t); else if (where === 'in-err') { state.peopleNote = t; render(); } return false; } return true; };
  const peopleFault = e => e.code === '23505' ? 'That person already has an invitation.' : e.message?.includes('last admin') ? 'A club needs at least one admin. Make someone else an admin first.' : 'That didn’t work. Check the details and try again.';

  const missing = text => `<h1>Not found</h1><p class="lead">${esc(text)}</p><p><a class="act" href="#matches">See matches</a></p>`;

  /* ---------- input ---------- */
  const at = (re) => location.hash.match(re)?.[1];
  function click(ev) {
    const b = ev.target.closest('button'); if (!b) return false; const d = b.dataset, id = at(/^#details-([a-z0-9]+)$/);
    if (d.editp) { state.edit = { id:d.editp }; render(); $('pf-name')?.focus(); return true; }
    if (d.archive) { const p = ws().players.find(x => x.id === d.archive); p.archived = !p.archived; state.edit = null; store.commit(); render(); return true; }
    if (d.erase) { state.edit = null; store.erasePlayer(d.erase); render(); return true; }
    if (d.member) { const x = state.people.members.find(y => y.user_id === d.member); state.member = { id:x.user_id, role:x.role, player:x.player_id || '' }; state.peopleNote = ''; render(); return true; }
    if (d.uninvite) { act(() => cloud.cancelInvite(d.uninvite), 'in-err', peopleFault).then(ok => ok && loadPeople()); return true; }
    switch (d.do) {
      case 'more-rows': { const c = state.clubDraft ||= { name:'', ground:'', colour:'Claret', split:false }; c.rows ||= blankRows(); c.rows.push({ no:'', name:'' }); render(); $(`pr-no-${c.rows.length - 1}`)?.focus(); return true; }
      case 'use-copy': delete store.getMatch(id).copy; store.commit(); break;
      case 'other-email': state.auth.sent = false; break; case 'stay': state.leaving = false; break; case 'reload-people': state.people = null; break; case 'cancel-member': state.member = null; break;
      case 'recheck': act(() => cloud.refreshClubs(), 'ac-err', () => 'That didn’t work. Try again.').then(ok => ok && render()); return true;
      case 'sign-out': if (cloud.unsent()) { state.leaving = true; break; } cloud.signOut().then(signedOut); return true; case 'sign-out-now': cloud.signOut().then(signedOut); return true;
      case 'publish': state.working = true; state.auth.error = ''; render(); cloud.publish(store.local()).then(() => { store.setAside(); store.use('cloud'); state.working = false; state.season = undefined; go('#people'); }).catch(e => { state.working = false; state.auth.error = fault(e) || (e.code === '54000' ? 'You’ve reached the limit of five clubs.' : 'That didn’t work. Your club is still safe in this browser.'); render(); }); return true;
      case 'remove-member': { const mine = state.member.id === cloud.me().id; act(() => cloud.setMember(state.member.id, null), 'in-err', peopleFault).then(ok => { if (!ok) return; state.member = null; if (mine) state.reopen(); else loadPeople(); }); return true; }
      case 'cancel-edit': state.edit = null; break; case 'ask-erase': state.edit.asking = true; break;
      case 'ask-delete': state.draft.asking = true; break; case 'keep-match': state.draft.asking = false; break;
      case 'delete-match': store.removeMatch(id); state.draft = null; go('#matches'); return true;
      case 'more-shirts': { const s = state.draft.sheet, no = Math.max(23, ...s.map(x => x.no)) + 1; K.setShirt(s, no, null); break; }
      case 'new-player': { const f = state.draft, name = (f.npName || '').trim(), no = +f.npNo; if (!name || K.isPlaceholder(name)) { say('mf-err', 'Enter the new player’s name.'); return true; } if (!(no >= 1 && no <= 99)) { say('mf-err', 'Enter the shirt they’re wearing, from 1 to 99.'); return true; } if (K.findByName(ws(), name)) { say('mf-err', `${name} is already in your squad. Pick them from the list.`); return true; }
        const p = K.addPlayer(ws(), name, { number:ws().players.some(x => x.number === no && !x.archived) ? null : no, position:SPOT[no] || '' }); store.commit(); K.setShirt(f.sheet, no, p); f.note = `${p.name} added to your squad and given ${no}.`; f.npName = f.npNo = ''; break; }
      case 'backup': saveFile(`${ws().club.name}-backup-${today()}.json`, K.writeBackup(ws())).then(ok => { if (!ok) say('restore-err', 'The backup wasn’t saved.'); }); return true;
      case 'restore': store.replaceMine(state.restore); state.restore = null; state.season = undefined; go('#matches'); return true; case 'keep-mine': state.restore = null; break;
      default: return false;
    }
    render(); return true;
  }
  const signedOut = () => { Object.assign(state, { auth:null, people:null, member:null, leaving:false }); state.reopen(); };
  async function change(ev) {
    const el = ev.target, { id, value, files } = el;
    if (id === 'in-role' || id === 'me-role') { (id === 'in-role' ? state.inv : state.member).role = value; render(); $(id)?.focus(); return true; }
    if (id === 'season') { state.season = value; render(); $('season')?.focus(); return true; }
    if (el.name === 'rate') { state.rate = value === '1'; render(); $(id)?.focus(); return true; }
    if (el.dataset.shirt) { const d = state.draft, no = +el.dataset.shirt, m = d.key !== 'new' && store.getMatch(d.key); d.note = '';
      if (value === '-') { if (m?.events.some(e => e.player === no || e.on === no)) d.note = `${no} has events in this match, so the shirt has to stay. You can leave it as a number only.`; else d.sheet = d.sheet.filter(s => s.no !== no); }
      else { const p = ws().players.find(x => x.id === value) || null, other = K.setShirt(d.sheet, no, p); if (other) { const o = d.sheet.find(s => s.no === other); d.note = `${p.name} moved from ${other} to ${no}. ${o.pid ? `${o.name} now has ${other}.` : `${other} has no name.`}`; } }
      render(); $(id)?.focus(); return true; }
    if (id === 'mf-side') { const d = state.draft, home = ws().club.ground; d.side = value; if (value === 'home' && !d.ground) d.ground = home; else if (value !== 'home' && d.ground === home) d.ground = ''; render(); $(id).focus(); return true; }
    if (id === 'restore-file' && files[0]) { try { const w = K.readBackup(await files[0].text()); if (store.hasClub()) { state.restore = w; render(); } else { store.replaceMine(w); state.season = undefined; go('#matches'); } } catch { say('restore-err', 'That isn’t a backup from this app, or it’s damaged. Nothing was changed.'); } return true; }
    if (id === 'match-file' && files[0]) { try { const m = K.adoptMatch(ws(), readMatchFile(await files[0].text())); m.date ||= today(); state.season = K.seasonOf(m.date, ws().club.split); store.putMatch(m); go(`#details-${m.id}`); } catch { say('restore-err', 'That isn’t a match file from this app, or it’s damaged. Nothing was changed.'); } return true; }
    return false;
  }
  function input(ev) {
    const { id, value, dataset:d } = ev.target;
    if (d.f && state.draft) state.draft[d.f] = value; else if (id === 'np-name') state.draft.npName = value; else if (id === 'np-no') state.draft.npNo = value; else if (d.a) (state.add ||= { no:'', name:'', position:'' })[d.a] = value; else if (d.i) state.inv[d.i] = value; else if (d.m) state.member[d.m] = value; else if (id === 'ac-email') state.auth.email = value;
    else if (d.row) { const c = state.clubDraft ||= { name:'', ground:'', colour:'Claret', split:false }; c.rows ||= blankRows(); c.rows[+d.row][d.col] = value; }
    else if (d.c) { state.clubDraft ||= store.isCloud() || store.hasClub() ? { ...ws().club } : { name:'', ground:'', colour:'Claret', split:false }; state.clubDraft[d.c] = d.c === 'split' ? !!value : value; state.clubNote = ''; }
  }
  function submit(ev) {
    ev.preventDefault(); const id = ev.target.id;
    if (id === 'match-form') return saveDetails(at(/^#details-([a-z0-9]+)$/), ev.submitter?.value);
    if (id === 'add-form') { const r = K.checkRows(ws(), [state.add || {}]); if (r.error || !r.rows.length) return say('ap-err', r.error || 'Enter a name.'); const [p] = K.addRows(ws(), r.rows); store.commit(); state.add = null; state.addNote = `${p.name} added.`; render(); return $('ap-no')?.focus(); }
    if (id === 'email-form') { const a = state.auth; a.email = $('ac-email').value.trim(); ev.submitter.disabled = true; return act(() => cloud.sendCode(a.email), 'ac-err', () => 'The code wasn’t sent. Check the address and try again.').then(ok => { ev.submitter.disabled = false; if (ok) { a.sent = true; render(); $('ac-code')?.focus(); } }); }
    if (id === 'code-form') { const a = state.auth; ev.submitter.disabled = true; return act(() => cloud.useCode(a.email, $('ac-code').value.trim()), 'ac-err', () => 'That code isn’t right, or it has expired.').then(ok => { ev.submitter && (ev.submitter.disabled = false); if (ok) { state.auth = null; state.signedIn(); } }); }
    if (id === 'invite-form') { const d = state.inv, email = d.email.trim(); if (d.role === 'player' && !d.player) return say('in-err', 'Choose which player they are.'); return act(() => cloud.invite(email, d.role, d.role === 'player' ? d.player : null), 'in-err', peopleFault).then(ok => { if (!ok) return; state.inv = null; state.peopleNote = `${email} is invited. Ask them to open ${location.origin} and sign in with that address. The app doesn’t email them for you.`; loadPeople(); }); }
    if (id === 'member-form') { const d = state.member; if (d.role === 'player' && !d.player) return say('in-err', 'Choose which player they are.'); return act(() => cloud.setMember(d.id, d.role, d.role === 'player' ? d.player : null), 'in-err', peopleFault).then(ok => { if (ok) { state.member = null; loadPeople(); } }); }
    if (id === 'player-form') { const p = ws().players.find(x => x.id === state.edit.id), name = $('pf-name').value.trim(), raw = $('pf-no').value.trim(), same = K.findByName(ws(), name);
      if (!name || K.isPlaceholder(name)) return say('pf-err', 'Enter a name.'); if (same && same !== p) return say('pf-err', 'Another player already has that name. Add an initial to tell them apart.'); if (raw && !(+raw >= 1 && +raw <= 99)) return say('pf-err', 'Use a number from 1 to 99, or leave it empty.');
      p.position = $('pf-pos').value; p.number = raw ? +raw : null; K.renamePlayer(ws(), p.id, name); state.edit = null; store.commit(); return render(); }
    if (id === 'club-form') { const has = store.isCloud() || store.hasClub(), d = state.clubDraft || (has ? ws().club : {}), name = (d.name || '').trim(); if (!name) return say('cf-err', 'Enter your team name.');
      const club = { name, ground:(d.ground || '').trim(), colour:d.colour || 'Claret', split:!!d.split, impeded:has ? !!ws().club.impeded : false };
      if (!has) { const w = K.emptyClub(), r = K.checkRows(w, d.rows || []); if (r.error) return say('cf-err', r.error); w.club = club; K.addRows(w, r.rows); store.replaceMine(w); state.clubDraft = null; state.season = undefined; return go('#matches'); }
      const old = ws().club.name; for (const m of Object.values(ws().matches)) if (m.us === old) m.us = name; ws().club = club; store.commit(); state.clubDraft = null; state.season = undefined; state.clubNote = 'Saved'; return render(); }
  }
  function paste(ev) {
    const d = ev.target.dataset; if (d.row === undefined) return; const text = ev.clipboardData.getData('text'); if (!/[\n\t]/.test(text.trim())) return; ev.preventDefault();
    const c = state.clubDraft ||= { name:'', ground:'', colour:'Claret', split:false }; c.rows ||= blankRows();
    K.splitPaste(text).forEach((x, i) => { const at = +d.row + i, r = c.rows[at] ||= { no:'', name:'' }; if (x.no) r.no = x.no; r.name = x.name; }); render(); $(ev.target.id)?.focus();
  }
  return { paste, account, people, matches, details, season:seasonView, person, squad, club, missing, click, change, input, submit };
}
