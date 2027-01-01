import * as S from './stats.js';
import { createScorer } from './scorer.js';
import { createPages, showDate, place } from './pages.js';
import { makeDemo } from './demo.js';
import * as K from './club.js';
import { toReport } from './scoring.js';
import * as store from './store.js';
import * as cloud from './cloud.js';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const LABEL = { tackle:'Tackle', assist:'Tackle assist', carry:'Carry into contact', 'carry-note':'Carry', pass:'Pass', feed:'Feed', kick:'Kick', won:'Possession won',
  lost:'Possession lost', error:'Handling error', penalty:'Penalty conceded', card:'Card', 'drop-goal':'Drop goal', 'penalty-try':'Penalty try', try:'Try', conversion:'Conversion', 'penalty-goal':'Penalty goal',
  lineout:'Lineout', scrum:'Scrum', sub:'Substitution', ruck:'Ruck', jackal:'Ruck contest', maul:'Maul', catch:'Catch' };
const state = { depth:3, impeded:false, type:'', who:'', shown:60, clips:null, title:'', season:undefined, rate:false, draft:null };
let D, route = { page:'matches' }, byId = new Map(), sets = [], stopAt = null, opener = null;

const player = no => D.players.find(p => p.no === no) || { no, name:`Player ${no}` };
const secondHalf = () => (D.match.halves[1]?.start ?? Infinity) - 30;
const events = () => D.match.analyst ? D.events.filter(e => e.level <= state.depth) : D.events;
const deep = () => D.match.analyst && state.depth === 3;
const teamName = t => t === 'us' ? D.match.us : t === 'them' ? D.match.them : 'Team not recorded';
const when = e => { const c = S.clock(e.t, D.match.halves); return `H${c.half} ${c.minute}′`; };
const who = e => (e.player ? `${e.player} ${player(e.player).name}` : teamName(e.team)) + (e.on ? `, replaced by ${e.on} ${player(e.on).name}` : '');
// The analyst's file counts possession; volunteer scoring counts turnovers.
const term = s => D?.match.analyst ? s : s.replace('Possession', 'Turnovers');
const what = e => e.type === 'card' ? `${e.detail || 'Yellow'} card` : term(LABEL[e.type]) + (e.outcome ? `, ${e.type === 'scrum' ? { good:'won', poor:'lost' }[e.outcome] || e.outcome : e.outcome}` : '');
const extra = e => [e.type !== 'card' && e.detail, e.contact && `${e.contact} contact`].filter(Boolean).join(', ');
// Registers a list of events and returns the attributes that make an element open them as clips.
const link = (title, list) => { sets.push({ title, ids:list.map(e => e.id) }); return `data-set="${sets.length - 1}"${list.length ? '' : ' disabled'}`; };
const num = (title, list, text = list.length) => list.length ? `<button type="button" class="num" ${link(title, list)}>${text}</button>` : '0';
const fact = (big, small, title, list) => `<button type="button" class="fact" ${link(title, list)}><span class="big">${big}</span><small>${small}</small></button>`;
const bars = (rows, title) => { const max = Math.max(...rows.map(r => r.events.length), 1);
  return rows.map(r => `<button type="button" class="row" ${link(`${title}: ${r.label}`, r.events)}><span>${esc(r.label)}</span><span class="bar"><i class="c-us" style="width:${100 * r.events.length / max}%"></i></span><b>${r.events.length}</b></button>`).join(''); };

function matchView() {
  const E = events(), us = S.score(E, 'us'), them = S.score(E, 'them'), T = S.tackles(E, state.impeded);
  const P = t => S.pick(E, 'penalty', { team:t }), half1 = secondHalf(), early = P('us').filter(e => e.t < half1);
  const LO = t => S.lineouts(E, t), SC = S.scrums(E, 'us'), ht = E.filter(e => e.t < half1);
  const cmp = (label, a, b, at, bt) => `<tr><th scope="row">${label}</th><td>${num(`${D.match.us}: ${label.toLowerCase()}`, a, at)}</td><td>${b ? num(`${D.match.them}: ${label.toLowerCase()}`, b, bt) : '<span class="off">Not recorded</span>'}</td></tr>`;
  const oursLo = LO('us'), theirsLo = LO('them'), of = l => `${l.won.length} of ${l.all.length}`;
  const TR = D.players.map(p => ({ p, t:S.tackles(E.filter(e => e.player === p.no), state.impeded) })).filter(r => r.t.all.length);
  const max = Math.max(...TR.map(r => r.t.all.length));
  const seg = (n, c) => n ? `<i class="${c}" style="width:${100 * n / max}%"></i>` : '';
  const contacts = E.filter(e => e.type === 'tackle');
  const rucks = S.pick(E, 'ruck'), jack = S.pick(E, 'jackal');
  const h1 = D.match.analyst ? `${D.match.us} won by ${us - them} despite conceding ${P('us').length} penalties` : us === them ? `${D.match.us} and ${D.match.them} drew ${us}–${them}` : `${D.match.us} ${us > them ? 'won' : 'lost'} ${us}–${them}`;
  const lead = D.match.analyst ? `${early.length} of those penalties came in the first half, but ${D.match.us} still led ${S.score(ht, 'us')}–${S.score(ht, 'them')} at the break.`
    : [!D.match.marked && 'Scoring isn’t finished, so these figures may change.', D.match.halves[1] && `It was ${S.score(ht, 'us')}–${S.score(ht, 'them')} at half-time.`, `${D.match.us} gave away ${P('us').length} penalties to ${D.match.them}’s ${P('them').length}.`].filter(Boolean).join(' ');
  return `<h1>${esc(!D.match.analyst && !D.match.marked ? `${D.match.us} ${us}–${them} ${D.match.them} so far` : h1)}</h1>${K.mismatch(store.getMatch(route.id)) ? `<p class="warn">The scored events add up to ${us}–${them}, but the final score was entered as ${store.getMatch(route.id).final.us}–${store.getMatch(route.id).final.them}. Something was missed or tagged twice.</p>` : ''}
  <p class="lead">${esc(lead)}</p>
  <svg id="worm" role="img" aria-label="Score through the match, with penalties conceded and yellow cards for each team below"></svg>
  <p class="note">Select any number, bar or mark to see the moments behind it.</p>
  <div class="facts">
    ${fact(T.pct === null ? '–' : T.pct + '%', `Tackle success, ${T.made.length} of ${T.all.length}`, 'All tackles', T.all)}
    ${fact(T.missed.length, 'Missed tackles', 'Missed tackles', T.missed)}
    ${fact(`${oursLo.won.length}/${oursLo.all.length}`, 'Own lineouts won', 'Own lineouts', oursLo.all)}
    ${fact(`${SC.won.length}/${SC.all.length}`, 'Own scrums won', 'Own scrums', SC.all)}
    ${fact(S.pick(E, 'lost').length, term('Possession lost'), term('Possession lost'), S.pick(E, 'lost'))}
  </div>
  <div class="two"><section><h2>Team comparison</h2><div class="cmp"><table><thead><tr><th></th><th>${esc(D.match.us)}</th><th>${esc(D.match.them)}</th></tr></thead><tbody>
    ${cmp('Tries', S.pick(E, 'try', { team:'us' }), S.pick(E, 'try', { team:'them' }))}
    ${cmp('Penalties conceded', P('us'), P('them'))}
    ${cmp('Scrum penalties conceded', P('us').filter(e => e.area === 'Scrum'), P('them').filter(e => e.area === 'Scrum'))}
    ${cmp('Cards', S.pick(E, 'card', { team:'us' }), S.pick(E, 'card', { team:'them' }))}
    ${cmp('Handling errors', S.pick(E, 'error', { team:'us' }), S.pick(E, 'error', { team:'them' }))}
    ${cmp('Lineouts won on own throw', oursLo.all, theirsLo.all, of(oursLo), of(theirsLo))}
    ${cmp('Tackles', T.all, null)}${cmp('Carries into contact', S.pick(E, 'carry'), null)}${cmp('Kicks from hand', S.pick(E, 'kick'), null)}
  </tbody></table></div></section>
  <section><h2>Why penalties were given away</h2><div style="margin-top:14px">${P('us').length ? bars(S.groupCount(P('us'), 'detail'), 'Penalties') : '<p class="note">No penalties recorded.</p>'}</div></section></div>
  ${TR.length ? `<section><h2>Tackles by player</h2><p class="key"><span><i class="c-us"></i>Made</span><span><i class="c-mid"></i>Impeded</span><span><i class="c-none"></i>Missed</span></p>
    <p class="note">First tackler${D.match.analyst ? ' and try-saving tackles' : ' only'}, in shirt order. The figure is attempts.</p>
    <div class="cols">${TR.map(({ p, t }) => `<button type="button" class="row" ${link(`${p.name}: tackles`, t.all)} data-tip="${t.completed.length} made, ${t.impeded.length} impeded, ${t.missed.length} missed"><span>${p.no} ${esc(p.name)}</span><span class="bar">${seg(t.completed.length, 'c-us')}${seg(t.impeded.length, 'c-mid')}${seg(t.missed.length, 'c-none')}</span><b>${t.all.length}</b></button>`).join('')}</div></section>` : ''}
  ${deep() ? `<div class="two"><section><h2>Ruck roles</h2><div style="margin-top:14px">${bars(S.groupCount(rucks, 'detail'), 'Rucks')}</div></section>
  <section><h2>Contact detail</h2><div class="facts">${fact(S.pick(E, 'assist').length, 'Tackle assists', 'Tackle assists', S.pick(E, 'assist'))}${fact(jack.length, 'Rucks contested', 'Rucks contested', jack)}${fact(S.pick(E, 'maul').length, 'Maul involvements', 'Maul involvements', S.pick(E, 'maul'))}</div>
  <h3 style="margin-top:28px">Where tackles hit</h3><div style="margin-top:8px">${bars(S.groupCount(contacts, 'contact'), 'Tackle contact')}</div></section></div>` : ''}
  <section><h2>What this match can’t tell you</h2><ul class="gaps">
    ${D.match.analyst ? '<li><b>Minutes played</b>Substitutions were tagged without saying who came on or off, so there are no per-80 figures.</li>' : ''}
    <li><b>Opposition players</b>Only ${esc(D.match.us)} players are recorded. ${esc(D.match.them)} have team totals where they were tagged.</li>
    <li><b>Field position</b>${D.match.analyst ? 'Zones were tagged, but not which end each team was attacking.' : 'Volunteer scoring doesn’t record where on the field things happened.'}</li>
    <li><b>Referee’s clock</b>Times are running video minutes in each half, including stoppages.</li></ul></section>`;
}

const COLS = [['Tackles made', e => S.tackles(e, state.impeded).made], ['Tackles missed', e => S.tackles(e).missed], ['Carries', e => S.pick(e, 'carry')], ['Kicks', e => S.pick(e, 'kick')],
  ['Possession won', e => S.pick(e, 'won')], ['Possession lost', e => S.pick(e, 'lost')], ['Handling errors', e => S.pick(e, 'error')], ['Penalties', e => S.pick(e, 'penalty')]];
const DEEP = [['Tackle assists', e => S.pick(e, 'assist')], ['Passes', e => S.pick(e, 'pass')], ['Ruck roles', e => S.pick(e, 'ruck')], ['Rucks contested', e => S.pick(e, 'jackal')], ['Catches', e => S.pick(e, 'catch')]];
const cols = () => deep() ? [...COLS, ...DEEP] : COLS;
const mins = () => D.players[0]?.minutes !== undefined;
function playersView() {
  const E = events();
  return `<h1>Players</h1><p class="lead">Listed by shirt number, not ranked: a high count often reflects position and time on the field. Select a name for that player’s page.</p>
  <div class="scroll" tabindex="0" role="region" aria-label="Player stats"><table class="players"><thead><tr><th class="name">Player</th>${mins() ? '<th scope="col">Minutes on field</th>' : ''}${cols().map(c => `<th scope="col">${term(c[0])}</th>`).join('')}</tr></thead><tbody>
  ${D.players.map(p => { const mine = E.filter(e => e.player === p.no);
    return `<tr><th scope="row" class="name"><a href="#match-${route.id}-p${p.no}">${p.no} ${esc(p.name)}</a><small>${esc(p.position)}</small></th>${mins() ? `<td>${p.minutes}</td>` : ''}${cols().map(c => `<td>${num(`${p.name}: ${term(c[0]).toLowerCase()}`, c[1](mine))}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>`;
}
function playerView(no) {
  const p = D.players.find(x => x.no === no); if (!p) return playersView();
  const mine = events().filter(e => e.player === no || e.on === no), T = S.tackles(mine, state.impeded), i = D.players.indexOf(p), near = [D.players[i - 1], D.players[i + 1]];
  return `<a class="back" href="#match-${route.id}-players">All players in this match</a><h1>${p.no} ${esc(p.name)}</h1><p class="lead">${esc(p.position)}, ${esc(D.match.us)}. ${mine.length} recorded moments${T.all.length ? `, with ${T.made.length} of ${T.all.length} tackles made` : ''}.${mins() ? ` On the field for ${p.minutes} minutes, including stoppages.` : ''}${p.pid ? ` <a href="#person-${p.pid}">Season history</a>` : ''}</p>
  <div class="facts">${cols().map(c => { const l = c[1](mine); return fact(l.length, term(c[0]), `${p.name}: ${term(c[0]).toLowerCase()}`, l); }).join('')}</div>
  <section><h2>When they were involved</h2><svg class="strip" id="strip" role="img" aria-label="Moments through the match"></svg></section>
  <section><h2>Every moment</h2>${eventList(mine)}</section>
  <p>${near.filter(Boolean).map(n => `<a class="back" style="margin-right:24px" href="#match-${route.id}-p${n.no}">${n.no} ${esc(n.name)}</a>`).join('')}</p>`;
}
const eventList = l => `<ol class="ev">${l.slice(0, state.shown).map(e => `<li><button type="button" data-event="${e.id}"><time>${when(e)}</time><span>${esc(what(e))}<small>${esc([who(e), extra(e)].filter(Boolean).join(' · '))}</small></span></button></li>`).join('')}</ol>${l.length > state.shown ? `<button type="button" class="act" id="more">Show ${Math.min(60, l.length - state.shown)} more of ${l.length - state.shown}</button>` : ''}`;
function timelineView() {
  const E = events(), types = [...new Set(E.map(e => e.type))].sort((a, b) => LABEL[a].localeCompare(LABEL[b]));
  const list = E.filter(e => (!state.type || e.type === state.type) && (!state.who || (/^\d/.test(state.who) ? e.player === +state.who : e.team === state.who)));
  const opt = (v, t, cur) => `<option value="${v}"${String(cur) === String(v) ? ' selected' : ''}>${esc(t)}</option>`;
  return `<h1>Timeline</h1><div class="filters"><label>Event<select id="f-type">${opt('', 'All events', state.type)}${types.map(t => opt(t, term(LABEL[t]), state.type)).join('')}</select></label>
  <label>Team or player<select id="f-who">${opt('', 'Everyone', state.who)}${opt('us', D.match.us, state.who)}${opt('them', D.match.them, state.who)}${D.players.map(p => opt(p.no, `${p.no} ${p.name}`, state.who)).join('')}</select></label></div>
  <p class="note" role="status">${list.length} moments</p>${eventList(list)}`;
}

/* Charts share one x scale: both halves by running time, with the half-time break squeezed out. */
function scale(w, l, r) {
  const [a, b = { start:Infinity, end:Infinity }] = D.match.halves, one = b.start === Infinity, gap = one ? 0 : 26, A = a.end - a.start, B = one ? 0 : b.end - b.start, k = (w - l - r - gap) / (A + B);
  const x = t => t < b.start - 30 ? l + Math.min(A, Math.max(0, t - a.start)) * k : l + A * k + gap + Math.min(B, Math.max(0, t - b.start)) * k;
  return { x, mid:one ? null : l + A * k + gap / 2, l, end:w - r };
}
function drawWorm() {
  const el = $('worm'); if (!el) return;
  const w = el.clientWidth, H = 370, X = scale(w, 34, 78), top = 14, base = 235, E = events(), step = Math.max(S.score(E, 'us'), S.score(E, 'them')) > 40 ? 20 : 10, max = Math.max(step * 2, Math.ceil((Math.max(S.score(E, 'us'), S.score(E, 'them')) + 1) / step) * step), y = v => base - v / max * (base - top);
  let s = Array.from({ length:max / step + 1 }, (_, i) => i * step).map(v => `<line x1="34" x2="${X.end}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="26" y="${y(v) + 5}" text-anchor="end">${v}</text>`).join('');
  if (X.mid) s += `<line x1="${X.mid}" x2="${X.mid}" y1="${top}" y2="336" stroke="var(--soft)" stroke-dasharray="3 4"/><text x="${X.mid}" y="360" text-anchor="middle">Half-time</text>`;
  s += `<text x="34" y="360">Kick-off</text><text x="${X.end}" y="360" text-anchor="end">${D.match.analyst || D.match.marked ? 'Full-time' : 'So far'}</text>`;
  let hits = '', ends = ['them', 'us'].map(t => y(S.score(E, t)) + 5);
  if (Math.abs(ends[0] - ends[1]) < 17) { const c = (ends[0] + ends[1]) / 2, up = ends[1] <= ends[0] ? 1 : 0; ends[up] = c - 9; ends[1 - up] = c + 9; }
  const short = t => { const n = teamName(t); return n.length > 10 ? n.slice(0, 9) + '…' : n; };
  for (const t of ['them', 'us']) {
    const P = S.progression(E, t), col = `var(--${t})`; let d = `M34 ${y(0)}`;
    for (const { e, total } of P) d += `H${X.x(e.t)}V${y(total)}`;
    s += `<path d="${d}H${X.end}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round"/>`;
    for (const { e, total } of P) { s += `<circle cx="${X.x(e.t)}" cy="${y(total)}" r="4.5" fill="${col}" stroke="var(--bg)" stroke-width="2"/>`; hits += `<circle class="hit" cx="${X.x(e.t)}" cy="${y(total)}" r="13" data-event="${e.id}" data-tip="${esc(`${when(e)} ${what(e)}, ${who(e)}. ${teamName(t)} ${total}`)}"/>`; }
    s += `<text class="strong" x="${X.end + 7}" y="${ends[t === 'us' ? 1 : 0]}">${esc(short(t))}</text>`;
  }
  s += `<text class="strong" x="34" y="268">Penalties conceded and cards</text>`;
  ['us', 'them'].forEach((t, i) => { const yy = 280 + i * 30;
    s += `<text x="${X.end + 7}" y="${yy + 16}">${esc(short(t))}</text>`;
    for (const e of E.filter(e => e.team === t && ['penalty', 'card'].includes(e.type))) { const x = X.x(e.t);
      s += e.type === 'penalty' ? `<rect x="${x - 1.5}" y="${yy + 2}" width="3" height="18" rx="1" fill="var(--${t})"/>` : `<rect x="${x - 5}" y="${yy + 4}" width="10" height="14" rx="1.5" fill="${e.detail === 'Red' ? '#dc3c3d' : '#fbb315'}" stroke="#24121a"/>`;
      hits += `<rect class="hit" x="${x - 6}" y="${yy - 2}" width="12" height="27" data-event="${e.id}" data-tip="${esc(`${when(e)} ${what(e)}, ${who(e)}${e.detail ? `. ${e.detail}` : ''}`)}"/>`; } });
  el.innerHTML = s + hits;
}
function drawStrip() {
  const el = $('strip'); if (!el) return;
  const X = scale(el.clientWidth, 2, 2), no = route.no;
  el.innerHTML = `<rect x="0" y="4" width="100%" height="40" rx="4" fill="var(--field)"/>${X.mid ? `<line x1="${X.mid}" x2="${X.mid}" y1="0" y2="48" stroke="var(--soft)" stroke-dasharray="3 4"/><text x="${X.mid}" y="67" text-anchor="middle">Half-time</text>` : ''}` +
    events().filter(e => e.player === no || e.on === no).map(e => `<rect x="${X.x(e.t) - 1}" y="9" width="2" height="30" fill="var(--us)"/><rect class="hit" x="${X.x(e.t) - 5}" y="4" width="10" height="40" data-event="${e.id}" data-tip="${esc(`${when(e)} ${what(e)}`)}"/>`).join('');
}

const scorer = createScorer({ esc, openReport:id => { location.hash = `#match-${id}`; },
  describe:(e, m) => { const p = no => `${no} ${m.players.find(x => x.no === no)?.name || ''}`.trim();
    return e.type === 'sub' ? `Substitution: ${e.player ? p(e.player) : 'not sure who'} off, ${e.on ? p(e.on) : 'not sure who'} on`
      : [what(e).replace('Possession', 'Turnover'), e.type !== 'card' && e.detail, e.player ? p(e.player) : m[e.team]].filter(Boolean).join(', '); },
  onChange:() => header() });
let notice = '';
const pages = createPages({ esc, state, render:() => render() });
/* Loads a match into the report pages, with its video if it was opened while scoring. */
function load(m) {
  D = toReport(m); if (!store.canEdit()) D.players = D.players.filter(p => p.pid); byId = new Map(D.events.map(e => [e.id, e]));
  if (state.loaded === m.id) return;
  state.loaded = m.id; state.type = state.who = ''; const v = $('video'), src = scorer.videoFor(m.id); v.pause(); if (src) v.src = src; else v.removeAttribute('src'); v.hidden = $('offset-wrap').hidden = !src; $('offset').value = 0;
  $('file-label').firstChild.data = src ? 'Change video' : 'Load match video'; $('video-hint').textContent = src ? 'Choose a moment below to play it.' : 'Choose the recording on this device to play these moments. It stays on this device.';
}
const status = () => { $('sync').textContent = store.isCloud() ? store.saveNote() : ''; $('sync').className = cloud.syncState(); scorer.note(); };
const editing = () => ['score', 'details', 'new'].includes(route.page) || state.edit || state.clubDraft || state.add || state.inv?.email || state.member;
const reset = () => { Object.assign(state, { season:undefined, draft:null, edit:null, loaded:null, clubDraft:null, add:null, addNote:'', people:null, member:null, inv:null, peopleNote:'' }); closeClips(); };
const goTo = h => { if (location.hash === h) render(); else location.hash = h; };
function header() {
  const c = store.ws().club, m = ['match', 'score', 'details'].includes(route.page) ? store.getMatch(route.id) : null, demo = store.isDemo();
  document.documentElement.style.setProperty('--club', K.COLOURS[c.colour] || K.COLOURS.Claret);
  $('brand').textContent = c.name; $('demo-bar').hidden = !demo; $('demo-go').textContent = store.hasClub() || cloud.myClubs().length ? 'Back to my club' : 'Set up my club'; status();
  const spaces = [...cloud.myClubs().map(x => [x.id, x.name]), ...(store.hasClub() ? [['mine', `${store.local().club.name}, this browser only`]] : []), ['demo', 'Demo season']]; $('space').innerHTML = spaces.map(x => `<option value="${esc(x[0])}">${esc(x[1])}</option>`).join(''); $('space').value = store.spaceKey(); $('space').hidden = spaces.length < 2;
  const acc = $('account-link'); acc.hidden = !cloud.enabled(); acc.textContent = cloud.me() ? 'Account' : 'Sign in'; $('nav-squad').hidden = $('nav-club').hidden = !store.canEdit(); $('nav-people').hidden = !(store.isCloud() && store.role() === 'admin');
  const own = !store.canEdit() && cloud.current()?.playerId; $('nav-me').hidden = !own; if (own) $('nav-me').href = `#person-${own}`; $('notice').hidden = !notice; $('notice-text').textContent = notice;
  $('score').hidden = $('about').hidden = !m; if (!m) return; const r = K.result(m) || (m.events.length ? K.tagged(m) : null);
  $('score').innerHTML = `<span>${esc(m.us)}</span><b>${r ? `${r.us}–${r.them}` : 'v'}</b><span>${esc(m.them)}</span>`;
  $('about').textContent = [showDate(m.date, true), m.ground || place(m), m.competition, m.analyst && 'real match data, made-up names'].filter(Boolean).join(', ');
}
function parse() {
  const h = location.hash.slice(1); let m;
  if ((m = h.match(/^match-([a-z0-9]+)(?:-(players|timeline|p(\d+)))?$/))) return { page:'match', id:m[1], tab:m[3] ? 'player' : m[2] || 'report', no:+m[3] || 0 };
  if ((m = h.match(/^(score|details|person)-([a-z0-9]+)$/))) return { page:m[1], id:m[2] };
  return { page:['new', 'season', 'squad', 'club', 'account', 'people'].includes(h) ? h : 'matches' };
}
function render() {
  route = parse(); sets = []; const view = $('view'), { page, id, tab } = route, m = ['match', 'score', 'details'].includes(page) ? store.getMatch(id) : null, lost = ['match', 'score', 'details'].includes(page) && !m;
  if (page !== 'score' || scorer.current() !== id) scorer.unmount(); const barred = !store.canEdit() && ['new', 'score', 'details', 'squad'].includes(page) || page === 'people' && !(store.isCloud() && store.role() === 'admin');
  if (state.draft && !(page === 'new' && state.draft.key === 'new') && state.draft.key !== (page === 'details' ? id : '')) state.draft = null;
  const report = page === 'match' && m && m.events.length > 0; $('tools').hidden = !report; $('sub').hidden = !m || page === 'new';
  const on = (a, yes) => yes ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  document.querySelectorAll('#main-nav a').forEach(a => on(a, a.hash === '#' + ({ person:store.canEdit() ? 'squad' : `person-${id}`, season:'season', squad:'squad', club:'club', people:'people', account:'account' }[page] || 'matches')));
  if (m) { const tabs = [...(m.events.length || m.final ? [['report', `match-${id}`, 'Report']] : []), ...(m.events.length ? [['player', `match-${id}-players`, 'Players'], ['timeline', `match-${id}-timeline`, 'Timeline']] : []), ...(m.analyst || !store.canEdit() ? [] : [['score', `score-${id}`, 'Scoring']]), ...(store.canEdit() ? [['details', `details-${id}`, 'Details']] : [])], cur = page === 'match' ? (tab === 'players' ? 'player' : tab) : page;
    $('sub').innerHTML = `<div class="in scroll">${tabs.map(t => `<a href="#${t[1]}"${t[0] === cur ? ' aria-current="page"' : ''}>${t[2]}</a>`).join('')}</div>`; }
  header();
  if (barred) view.innerHTML = pages.missing('Your role in this club doesn’t include that page.');
  else if (lost) view.innerHTML = pages.missing(store.isDemo() ? 'That match isn’t in the demo season.' : 'That match isn’t in this browser. It may have been deleted, or scored on another computer.');
  else if (page === 'score') { if (m.analyst) { location.replace(`#match-${id}`); return; } if (!scorer.mounted()) scorer.mount(view, id); }
  else if (page === 'match') {
    if (!m.events.length) view.innerHTML = `<h1>${esc(m.us)} ${m.final ? `${m.final.us}–${m.final.them}` : 'v'} ${esc(m.them)}</h1><p class="lead">${m.final ? 'Only the result is recorded for this match.' : 'Nothing is recorded for this match yet.'} ${store.canEdit() ? `If you have the video, you can score it to add team and player stats.</p><p><a class="act" href="#score-${id}">Score from video</a>` : ''}</p>`;
    else { load(m); $('depth').hidden = !m.analyst; $('depth-' + state.depth).checked = true; state.impeded = !!store.ws().club.impeded; $('impeded').checked = state.impeded; $('impeded').disabled = store.role() !== 'admin';
      view.innerHTML = tab === 'player' ? playerView(route.no) : tab === 'players' ? playersView() : tab === 'timeline' ? timelineView() : matchView();
      $('depth-note').textContent = !m.analyst ? '' : state.depth === 2 ? `Only what one volunteer could record from video: ${events().length} moments.` : `Everything imported from the analyst’s file: ${events().length} moments.`;
      drawWorm(); drawStrip(); } }
  else view.innerHTML = page === 'new' ? pages.details() : page === 'details' ? pages.details(id) : page === 'person' ? pages.person(id) : pages[page]();
}
function openClips(title, ids, play) {
  state.title = title; state.clips = ids; $('clips-title').textContent = title;
  $('clips-list').innerHTML = ids.map(id => byId.get(id)).map(e => `<li><button type="button" data-clip="${e.id}"><time>${when(e)}</time><span>${esc(what(e))}<small>${esc([who(e), extra(e)].filter(Boolean).join(' · '))}</small></span></button></li>`).join('');
  $('clips').hidden = false; $('clips').scrollTop = 0; if (play) playClip(ids[0]);
}
function closeClips() { $('clips').hidden = true; state.clips = null; $('video').pause(); opener?.isConnected && opener.focus?.(); }
function playClip(id) {
  document.querySelectorAll('[data-clip]').forEach(b => +b.dataset.clip === id ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
  const v = $('video'), e = byId.get(id), clip = e.clipFrom ?? e.t, shift = +$('offset').value || 0;
  if (!v.src) return;
  const from = Math.max(0, clip + shift);
  if (v.duration && from >= v.duration) { $('video-hint').textContent = 'That moment is past the end of this video. Check that it’s the right recording, or shift the clips.'; return; }
  $('video-hint').textContent = 'If clips start early or late, shift them all here.';
  v.currentTime = from; stopAt = from + Math.max(8, e.end - clip); v.play().catch(() => {});
}

async function switchTo(to) {
  if (to === 'mine' && !store.hasClub()) { const c = cloud.current()?.id || cloud.myClubs()[0]?.id; if (!c) { location.hash = '#club'; return; } to = c; }
  scorer.unmount();
  if (to === 'mine' || to === 'demo') store.use(to);
  else if (cloud.current()?.id === to) store.use('cloud');
  else { $('sync').textContent = 'Opening…'; try { await cloud.open(to); store.use('cloud'); } catch { notice = 'That club didn’t open. Check your connection and try again.'; return header(); } }
  reset(); goTo(store.isCloud() && !store.canEdit() && cloud.current().playerId ? `#person-${cloud.current().playerId}` : '#matches');
}
// After signing in, out, or losing access: open whatever this person can still see.
state.reopen = () => { const c = cloud.myClubs()[0]; if (c) return switchTo(c.id); store.use(store.hasClub() ? 'mine' : 'demo'); reset(); goTo('#matches'); };
state.signedIn = () => { if (cloud.myClubs().length && !store.hasClub()) return state.reopen(); reset(); goTo('#account'); };
$('space').addEventListener('change', ev => { ev.stopPropagation(); switchTo(ev.target.value); });
$('view').addEventListener('paste', ev => { if (route.page === 'club') pages.paste(ev); });
$('view').addEventListener('input', ev => { if (route.page !== 'score') pages.input(ev); });
$('view').addEventListener('submit', ev => { if (route.page !== 'score') pages.submit(ev); });
document.addEventListener('click', ev => {
  const sp = ev.target.closest('[data-space]');
  if (sp) return void switchTo(sp.dataset.space);
  if (ev.target.id === 'notice-close') { notice = ''; return header(); }
  if (route.page !== 'score' && route.page !== 'match' && pages.click(ev)) return;
  const t = ev.target.closest('[data-set],[data-event],[data-clip],#more'); if (!t) return;
  if (t.dataset.clip) return playClip(+t.dataset.clip);
  if (t.id === 'more') { state.shown += 60; return render(); }
  opener = t; $('tip').hidden = true;
  if (t.dataset.set) { const s = sets[+t.dataset.set]; openClips(s.title, s.ids); $('clips-close').focus(); }
  else { const e = byId.get(+t.dataset.event); openClips(term(LABEL[e.type]), [e.id], true); $('clips-close').focus(); }
});
document.addEventListener('pointermove', ev => {
  const t = ev.target.closest?.('[data-tip]'), tip = $('tip'); tip.hidden = !t; if (!t) return;
  tip.textContent = t.dataset.tip; tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, ev.clientX + 12)) + 'px'; tip.style.top = Math.max(8, ev.clientY - tip.offsetHeight - 12) + 'px';
});
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !$('clips').hidden) closeClips(); });
document.addEventListener('change', async ev => {
  if (route.page !== 'score' && route.page !== 'match') return void await pages.change(ev);
  const { id, value, checked } = ev.target;
  if (id === 'depth-2' || id === 'depth-3') { state.depth = +value; if (state.type && !events().some(e => e.type === state.type)) state.type = ''; }
  else if (id === 'impeded') { store.ws().club.impeded = checked; store.commit(); }
  else if (id === 'f-type') state.type = value; else if (id === 'f-who') state.who = value;
  else if (id === 'file') { const f = ev.target.files[0]; if (!f) return; const v = $('video'); if (v.src) URL.revokeObjectURL(v.src); v.src = URL.createObjectURL(f); v.hidden = false; $('offset-wrap').hidden = false; $('file-label').firstChild.data = 'Change video';
    $('video-hint').textContent = 'Choose a moment below to play it.'; return; }
  else return;
  state.shown = 60; render(); if (id) $(id)?.focus();
});
$('clips-close').onclick = closeClips;
$('video').ontimeupdate = () => { if (stopAt && $('video').currentTime >= stopAt) { stopAt = null; $('video').pause(); } };
$('video').onerror = () => { if ($('video').src) $('video-hint').textContent = 'This browser can’t play that video. Try an MP4 file.'; };
addEventListener('storage', ev => { if (store.syncFrom(ev, scorer.current()) && !store.isDemo() && !store.isCloud() && !editing()) render(); });
addEventListener('hashchange', () => { state.shown = 60; state.edit = null; state.addNote = state.clubNote = ''; closeClips(); render(); scrollTo(0, 0); $('view').focus({ preventScroll:true }); });
let lastW = 0; const ro = new ResizeObserver(() => { if (innerWidth !== lastW) { lastW = innerWidth; drawWorm(); drawStrip(); } });

async function start(saved = {}) {
  { const { reopen, signedIn } = state; Object.assign(state, saved.state, { loaded:null, reopen, signedIn }); }
  let analyst; try { const r = await fetch('match.json'); if (!r.ok) throw 0; analyst = await r.json(); }
  catch { $('view').textContent = 'The app didn’t load fully. Refresh the page to try again.'; return; }
  store.load(() => makeDemo(analyst));
  const club = await cloud.start({ scoring:() => scorer.current(), status, opened:() => {}, news:() => { if (!store.isCloud()) return; if (editing()) header(); else { const y = scrollY; render(); scrollTo(0, y); } }, signedOut:() => { notice = 'You’ve been signed out.'; state.reopen(); }, lost:() => { notice = 'You no longer have access to that club.'; state.reopen(); },
    conflict:(id, m) => { scorer.renamed(id, m.id); notice = `Someone else changed ${m.us} v ${m.them} while you were working. Both versions are kept: yours is marked “Second copy” in the match list.`; if (route.id === id && route.page === 'score') { route.id = m.id; history.replaceState(null, '', `#score-${m.id}`); render(); } else header(); } });
  if (club) { try { await cloud.open(club); store.use('cloud'); } catch { notice = 'Your online club didn’t load. Check your connection.'; } } if (saved.demo) store.use('demo');
  render(); ro.observe($('view')); if (state.clips && route.page === 'match') openClips(state.title, state.clips.filter(id => byId.has(id)));
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ state:{ ...state, reopen:undefined, signedIn:undefined, auth:null }, demo:store.isDemo() }));
hot?.ready ? hot.ready(start) : start(hot?.data ?? {});
