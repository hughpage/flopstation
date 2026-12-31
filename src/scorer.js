// The scoring screen: set up a match, then tag events against a video or a running clock.
import { ACTIONS, MARKS, actionFor, nextStep, buildEvent, newMatch, parseSquad, onField, readMatchFile, writeMatchFile } from './scoring.js';
import { score } from './stats.js';
import * as store from './store.js';

const time = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), p = n => String(n).padStart(2, '0'); return `${h ? h + ':' : ''}${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`; };
const SAMPLE_SQUAD = Array.from({ length:23 }, (_, i) => i + 1).join('\n');

export function createScorer({ esc, describe, onChange, openReport }) {
  let root = null, m = null, flow = null, digits = '', digitTimer, editing = null, resume = false, message = '', setup = { us:'', them:'', squad:SAMPLE_SQUAD }, confirming = null, last = 0, showAll = false;
  let download = null; const q = s => root?.querySelector(s);
  const inFrame = window.self !== window.top;
  window.claude?.use?.('downloads').then(d => { download = d; if (d && root) q('#save-file')?.removeAttribute('hidden'); }).catch(() => {});

  /* One clock for both cases: a loaded video, or a timer for footage playing elsewhere. */
  const video = document.createElement('video'); video.playsInline = true; video.controls = true; video.id = 'score-video';
  const videos = {}; let pos = 0, started = null, rate = 1;
  const usingVideo = () => m && videos[m.id] && !video.error;
  const now = () => usingVideo() ? video.currentTime : pos + (started === null ? 0 : (performance.now() - started) / 1000 * rate);
  const paused = () => usingVideo() ? video.paused : started === null;
  const play = () => { if (usingVideo()) video.play().catch(() => {}); else if (started === null) started = performance.now(); tick(); };
  const pause = () => { if (usingVideo()) video.pause(); else { pos = now(); started = null; } tick(); };
  const seek = t => { t = Math.max(0, t); if (usingVideo()) video.currentTime = Math.min(t, video.duration || t); else { pos = t; if (started !== null) started = performance.now(); } tick(); };
  const setRate = r => { const t = now(); rate = r; if (usingVideo()) video.playbackRate = r; else { pos = t; if (started !== null) started = performance.now(); } };

  const save = () => { m.position = now(); const ok = store.putMatch(m); const s = q('#saved'); if (s) s.textContent = ok ? 'Saved in this browser' : 'Not saving: this browser blocks storage. Save a file before you close.'; onChange(m); };
  const active = () => { const t = Date.now(); if (m && last && t - last < 60000) m.activeMs += t - last; last = t; };
  const name = no => m.players.find(p => p.no === no)?.name || '';
  const newId = () => m.events.reduce((n, e) => Math.max(n, e.id), 0) + 1;

  function begin(id, preset) {
    active(); const action = ACTIONS.find(a => a.id === id);
    if (!flow) { resume = !paused(); if (resume && m.pause !== false) pause(); }
    flow = { action, answers:preset ? { team:preset } : {}, t:flow ? flow.t : now(), history:[] }; editing = null; digits = ''; message = ''; advance();
  }
  function answer(step, value) { active(); clearTimeout(digitTimer); digits = ''; flow.answers[step] = value; flow.history.push(step); advance(); }
  function advance() {
    if (nextStep(flow.action, flow.answers)) return pad(true);
    const e = buildEvent(flow.action, flow.answers, flow.t, newId()); m.events.push(e); message = `Saved: ${describe(e, m)}`; finish(); save(); list(); head();
  }
  function finish() { flow = null; digits = ''; clearTimeout(digitTimer); if (resume && m.pause !== false) play(); resume = false; pad(true); }
  function back() { if (!flow) return; digits = ''; const s = flow.history.pop(); if (s) { delete flow.answers[s]; pad(true); } else finish(); }
  function undo() { if (!m.events.length) return; const e = m.events.reduce((a, b) => a.id > b.id ? a : b); m.events = m.events.filter(x => x !== e); message = `Removed: ${describe(e, m)}`; editing = null; save(); list(); head(); pad(); }

  /* ---------- drawing ---------- */
  const teamBtns = () => ['us', 'them'].map((t, i) => `<button type="button" class="opt ${t}" data-answer="team" data-value="${t}"><kbd>${i + 1}</kbd>${esc(m[t])}</button>`).join('');
  function playerBtns(step) {
    const on = onField(m, flow.t), first = m.players.filter(p => step === 'on' ? !on.has(p.no) : on.has(p.no)), rest = step === 'player' ? m.players.filter(p => !on.has(p.no)) : [];
    const btn = p => `<button type="button" class="shirt" data-answer="${step}" data-value="${p.no}"><b>${p.no}</b><span>${esc(p.name.startsWith('Player ') ? '' : p.name.split(' ').slice(-1)[0])}</span></button>`;
    return `<div class="shirts">${first.map(btn).join('')}</div>${rest.length ? `<p class="note">Not on the field</p><div class="shirts dim">${rest.map(btn).join('')}</div>` : ''}
      <button type="button" class="opt" data-answer="${step}" data-value="0"><kbd>0</kbd>Not sure who</button>`;
  }
  function pad(refocus) {
    const el = q('#pad'); if (!el) return; const hadFocus = refocus && el.contains(document.activeElement);
    if (!flow) el.innerHTML = `<p class="status" role="status">${esc(message || (m.marks.length ? 'Pick what happened.' : 'Mark the start of the first half at kick-off, then pick what happened.'))}</p>
      <div class="acts">${ACTIONS.map(a => `<button type="button" class="act-btn" data-action="${a.id}"><kbd>${a.key}</kbd>${a.label}</button>`).join('')}</div>`;
    else {
      const step = nextStep(flow.action, flow.answers), a = flow.answers;
      const ask = { team:{ lineout:'Whose throw?', scrum:'Whose put-in?', penalty:'Who gave it away?' }[flow.action.id] || 'Which team?', player:'Which player?', option:'What was the result?', off:'Who goes off?', on:'Who comes on?' }[step];
      const so = [a.team && esc(m[a.team]), a.option && esc(flow.action.options.find(o => o[1] === a.option)[0]), a.player && `${a.player} ${esc(name(a.player))}`, a.off && `${a.off} off`].filter(Boolean).join(', ');
      el.innerHTML = `<p class="status"><b>${flow.action.label}</b> at ${time(flow.t)}${so ? ` · ${so}` : ''}</p><h2>${ask}<span id="typed"></span></h2>
        <div class="${step === 'team' || step === 'option' ? 'opts' : ''}">${step === 'team' ? teamBtns() : step === 'option' ? flow.action.options.map((o, i) => `<button type="button" class="opt" data-answer="option" data-value="${i}"><kbd>${i + 1}</kbd>${esc(o[0])}</button>`).join('') : playerBtns(step)}</div>
        <p class="note">${esc(flow.action.help)}</p><div class="line"><button type="button" class="plain" data-do="back">Back</button><button type="button" class="plain" data-do="cancel">Cancel</button></div>`;
    }
    if (hadFocus) el.querySelector('button')?.focus();
  }
  function head() {
    const el = q('#marks'); if (!el) return; const next = MARKS[m.marks.length];
    el.innerHTML = `${next ? `<button type="button" class="act" data-do="mark">${next}</button>` : '<span class="note">Both halves marked</span>'}${m.marks.length ? `<button type="button" class="plain" data-do="unmark">Clear “${MARKS[m.marks.length - 1].toLowerCase()}”, ${time(m.marks.at(-1))}</button>` : ''}`;
    q('#tally').textContent = `${m.us} ${score(m.events, 'us')}–${score(m.events, 'them')} ${m.them} · ${m.events.length} event${m.events.length === 1 ? '' : 's'} in ${Math.round(m.activeMs / 60000)} min of scoring`;
  }
  function list() {
    const el = q('#log'); if (!el) return; const evs = [...m.events].sort((a, b) => b.t - a.t || b.id - a.id), shown = showAll ? evs : evs.slice(0, 40);
    el.innerHTML = evs.length ? shown.map(e => `<li><button type="button" data-edit="${e.id}" aria-expanded="${editing === e.id}"><time>${time(e.t)}</time><span>${esc(describe(e, m))}</span></button>${editing === e.id ? editor(e) : ''}</li>`).join('') + (shown.length < evs.length ? `<li><button type="button" class="plain" data-do="all">Show all ${evs.length}</button></li>` : '') : '<li class="note">Events appear here as you score. Select one to fix it.</li>';
  }
  function editor(e) {
    const a = actionFor(e), sel = (id, label, opts) => `<label>${label}<select id="${id}">${opts}</select></label>`;
    const pl = cur => `<option value="0">Not sure</option>` + m.players.map(p => `<option value="${p.no}"${p.no === cur ? ' selected' : ''}>${p.no} ${esc(p.name)}</option>`).join('');
    const match = o => Object.entries(o[1]).every(([k, v]) => e[k] === v);
    return `<div class="edit">${a.order.includes('team') ? sel('ed-team', 'Team', ['us', 'them'].map(t => `<option value="${t}"${e.team === t ? ' selected' : ''}>${esc(m[t])}</option>`).join('')) : ''}
      ${a.id === 'sub' ? sel('ed-player', 'Off', pl(e.player)) + sel('ed-on', 'On', pl(e.on)) : a.order.includes('player') && e.team === 'us' && e.type !== 'penalty-try' ? sel('ed-player', 'Player', pl(e.player)) : ''}
      ${a.options ? sel('ed-option', 'Result', a.options.map((o, i) => `<option value="${i}"${match(o) ? ' selected' : ''}>${esc(o[0])}</option>`).join('')) : ''}
      <div class="line"><button type="button" class="plain" data-do="watch">Watch</button><button type="button" class="plain" data-do="earlier">1 second earlier</button><button type="button" class="plain" data-do="later">1 second later</button><button type="button" class="plain danger" data-do="delete">Delete</button></div></div>`;
  }
  let raf; function tick() { const c = q('#clock'); if (!c) return; c.textContent = time(now()); q('#play').textContent = paused() ? 'Play' : 'Pause'; clearTimeout(raf); if (!paused()) raf = setTimeout(tick, 250); }

  function drawSetup() {
    const saved = store.matches();
    root.innerHTML = `<h1>Score a match</h1><p class="lead">Watch the recording and tag what happens. You record your own players by number and the opposition as a team.</p>
      ${saved.length ? `<section><h2>Your matches</h2><ul class="saved">${saved.map(x => `<li><div><b>${esc(x.us)} ${score(x.events, 'us')}–${score(x.events, 'them')} ${esc(x.them)}</b><small>${x.events.length} events, last changed ${new Date(x.updated).toLocaleDateString()}</small></div>
        <div class="line">${confirming === x.id ? `<span>Delete this match?</span><button type="button" class="plain danger" data-remove="${esc(x.id)}">Delete</button><button type="button" class="plain" data-do="keep">Keep</button>` : `<button type="button" class="act" data-open="${esc(x.id)}">Keep scoring</button><button type="button" class="plain" data-report="${esc(x.id)}">Report</button><button type="button" class="plain danger" data-ask="${esc(x.id)}">Delete</button>`}</div></li>`).join('')}</ul></section>` : ''}
      <section><h2>New match</h2><form id="setup"><div class="pair"><label>Your team<input id="su-us" required maxlength="40" value="${esc(setup.us)}" autocomplete="off"></label><label>Opposition<input id="su-them" required maxlength="40" value="${esc(setup.them)}" autocomplete="off"></label></div>
      <label>Your squad<textarea id="su-squad" rows="8" spellcheck="false" aria-describedby="squad-help">${esc(setup.squad)}</textarea></label><p class="note" id="squad-help">One player per line, such as “7 Sam Smith”. Shirts 1 to 15 start. Names are optional and stay in this browser.</p>
      <p class="err" id="su-err" role="alert"></p><button class="act">Start scoring</button></form></section>
      <section><h2>Open a match file</h2><p class="note">Continue a match that was saved as a file on another computer.</p><p class="line"><label class="file">Choose file<input type="file" id="open-file" accept=".json,application/json"></label></p><p class="err" id="file-err" role="alert"></p></section>`;
  }
  function drawScorer() {
    root.innerHTML = `<div class="scorer"><div class="watch"><div id="screen"></div>
      <div class="line ctl"><button type="button" class="act" id="play" data-do="play">Play</button><b class="big" id="clock">00:00</b><button type="button" class="plain" data-jump="-5">Back 5s</button><button type="button" class="plain" data-jump="5">Forward 5s</button>
      <label>Speed<select id="rate">${[.5, 1, 1.5, 2].map(r => `<option value="${r}"${r === rate ? ' selected' : ''}>${r}×</option>`).join('')}</select></label></div>
      <div class="line" id="marks"></div><label class="check"><input type="checkbox" id="auto-pause"${m.pause !== false ? ' checked' : ''}>Pause while I tag</label></div>
      <div id="pad" class="pad"></div></div>
      <div class="line foot"><button type="button" class="plain" data-do="undo">Undo last</button><button type="button" class="act" data-report="${esc(m.id)}">See match report</button><button type="button" class="plain" id="save-file" data-do="file"${download || !inFrame ? '' : ' hidden'}>Save as file</button><button type="button" class="plain" data-do="leave">All matches</button><span class="note" id="saved" role="status"></span></div>
      <p class="note" id="tally"></p>
      <section><h2>Events</h2><ol class="ev log" id="log"></ol></section>
      <details><summary>Keyboard shortcuts</summary><p>Press an event’s letter, type the shirt number, then the number beside the result. For example, <kbd>T</kbd> <kbd>7</kbd> <kbd>1</kbd> records a tackle made by 7. Hold <kbd>Shift</kbd> with the letter to choose ${esc(m.them)} straight away.</p>
      <p><kbd>Space</kbd> plays or pauses. <kbd>←</kbd> and <kbd>→</kbd> move 5 seconds. <kbd>Backspace</kbd> goes back a step, or undoes the last event. <kbd>Esc</kbd> cancels.</p></details>`;
    screen(); head(); pad(); list(); tick(); q('#saved').textContent = store.saves() ? 'Saved in this browser' : 'Not saving: this browser blocks storage. Save a file before you close.';
  }
  function screen() {
    const s = q('#screen'); if (!s) return;
    if (videos[m.id]) { s.replaceChildren(video); return; }
    s.innerHTML = `<div class="empty"><label class="file">Load match video<input type="file" id="score-file" accept="video/*"></label><p>The video stays on this device. If it’s playing somewhere else, such as YouTube or a TV, use the clock below and press Play as it starts.</p></div>`;
  }
  function open(id) { m = store.getMatch(id); if (!m) return; flow = editing = null; message = ''; showAll = false; last = 0; pos = m.position || 0; started = null; if (videos[id]) { video.src = videos[id]; video.addEventListener('loadedmetadata', () => seek(pos), { once:true }); } drawScorer(); onChange(m); scrollTo(0, 0); }
  function leave() { if (!m) return; pause(); if (flow) { flow = null; } save(); m = null; confirming = null; }
  const edited = () => { save(); list(); head(); };

  /* ---------- input ---------- */
  async function click(ev) {
    const b = ev.target.closest('button'); if (!b || !root) return; const d = b.dataset; if (ev.detail) b.blur();
    if (d.action) return begin(d.action);
    if (d.answer) { const a = d.answer, v = d.value; return answer(a, a === 'team' ? v : a === 'option' ? flow.action.options[+v][1] : +v || null); }
    if (d.open) return open(d.open);
    if (d.report) { if (m) save(); return openReport(d.report); }
    if (d.ask) { confirming = d.ask; return drawSetup(); }
    if (d.remove) { store.removeMatch(d.remove); if (videos[d.remove]) { URL.revokeObjectURL(videos[d.remove]); delete videos[d.remove]; } confirming = null; onChange(null); return drawSetup(); }
    if (d.jump) { active(); return seek(now() + +d.jump); }
    if (d.edit) { editing = editing === +d.edit ? null : +d.edit; list(); return ev.detail ? null : q(`[data-edit="${d.edit}"]`)?.focus(); }
    const e = m?.events.find(x => x.id === editing);
    switch (d.do) {
      case 'play': active(); return paused() ? play() : pause();
      case 'back': return back(); case 'cancel': return finish(); case 'undo': return undo();
      case 'mark': if (m.marks.length && now() <= m.marks.at(-1)) { message = `That is before “${MARKS[m.marks.length - 1].toLowerCase()}”. Move the video on, then try again.`; return pad(); } m.marks.push(Math.round(now() * 10) / 10); message = ''; save(); head(); return pad();
      case 'unmark': m.marks.pop(); save(); return head();
      case 'leave': leave(); onChange(null); return drawSetup();
      case 'keep': confirming = null; return drawSetup();
      case 'all': showAll = true; return list();
      case 'watch': seek(e.t - 7); return play();
      case 'earlier': e.t = Math.max(0, e.t - 1); return edited(); case 'later': e.t += 1; return edited();
      case 'delete': m.events = m.events.filter(x => x !== e); editing = null; return edited();
      case 'file': { save(); const filename = `${m.us}-v-${m.them}.json`.replace(/[^\w.-]+/g, '-'), data = writeMatchFile(m);
        if (download) { try { await download.save({ filename, data }); } catch { q('#saved').textContent = 'The file wasn’t saved.'; } return; }
        const a = Object.assign(document.createElement('a'), { href:URL.createObjectURL(new Blob([data], { type:'application/json' })), download:filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    }
  }
  async function change(ev) {
    const { id, value, checked, files } = ev.target;
    if (id === 'score-file' && files[0]) { const at = now(); pause(); videos[m.id] = URL.createObjectURL(files[0]); video.src = videos[m.id]; video.playbackRate = rate; screen(); video.addEventListener('loadedmetadata', () => { seek(at); video.playbackRate = rate; }, { once:true }); return; }
    if (id === 'open-file' && files[0]) { try { const x = readMatchFile(await files[0].text()); if (store.getMatch(x.id)) x.id = crypto.randomUUID(); store.putMatch(x); open(x.id); } catch { q('#file-err').textContent = 'That isn’t a match file from this app, or it’s damaged. Nothing was changed.'; } return; }
    if (id === 'rate') return setRate(+value);
    if (id === 'auto-pause') { m.pause = checked; return save(); }
    const e = m?.events.find(x => x.id === editing); if (!e || !id.startsWith('ed-')) return;
    if (id === 'ed-team') { e.team = value; if (value === 'them') delete e.player; }
    else if (id === 'ed-player' || id === 'ed-on') { const k = id === 'ed-on' ? 'on' : 'player'; +value ? e[k] = +value : delete e[k]; }
    else { const o = actionFor(e).options[+value][1]; for (const k of ['outcome', 'detail', 'area']) delete e[k]; Object.assign(e, o); if (e.type === 'penalty-try') delete e.player; }
    edited(); q('#' + id)?.focus();
  }
  function submit(ev) {
    ev.preventDefault(); const { players, bad } = parseSquad(setup.squad), us = setup.us.trim(), them = setup.them.trim();
    const err = !us || !them ? 'Enter both team names.' : bad.length ? `Each line needs its own shirt number. Check: ${bad.slice(0, 3).join('; ')}` : !players.length ? 'Add at least one player.' : '';
    if (err) { q('#su-err').textContent = err; return; }
    const x = newMatch(us, them, players, crypto.randomUUID()); store.putMatch(x); setup = { us, them:'', squad:setup.squad }; open(x.id);
  }
  function key(ev) {
    if (!root || !m || ev.ctrlKey || ev.metaKey || ev.altKey || ev.target.closest?.('input:not([type=checkbox]),select,textarea')) return;
    const k = ev.key, btn = ev.target.closest?.('button,summary,a'); const hit = fn => { ev.preventDefault(); fn(); };
    if (k === ' ' && !btn) return hit(() => { active(); paused() ? play() : pause(); });
    if (k === 'ArrowLeft' || k === 'ArrowRight') return hit(() => { active(); seek(now() + (k === 'ArrowLeft' ? -5 : 5)); });
    if (k === 'Escape' && flow) return hit(finish);
    if (k === 'Backspace') return hit(() => digits ? (digits = '', clearTimeout(digitTimer), typed()) : flow ? back() : undo());
    if (flow && /^\d$/.test(k)) return hit(() => digit(k));
    if (flow && k === 'Enter' && digits) return hit(commit);
    const a = !ev.repeat && ACTIONS.find(a => a.key.toLowerCase() === k.toLowerCase()); if (a && !flow) hit(() => begin(a.id, ev.shiftKey && a.order[0] === 'team' ? 'them' : undefined));
  }
  const typed = t => { const s = q('#typed'); if (s) s.textContent = t ?? (digits ? ` ${digits}` : ''); };
  function digit(k) {
    const step = nextStep(flow.action, flow.answers);
    if (step === 'team') return k === '1' ? answer('team', 'us') : k === '2' ? answer('team', 'them') : null;
    if (step === 'option') { const o = flow.action.options[+k - 1]; return o && answer('option', o[1]); }
    if (!digits && k === '0') return answer(step, null);
    digits += k; clearTimeout(digitTimer); typed();
    const longer = digits.length < 2 && m.players.some(p => p.no > 9 && String(p.no).startsWith(digits));
    longer ? digitTimer = setTimeout(commit, 700) : commit();
  }
  function commit() { clearTimeout(digitTimer); if (!flow) return; const n = +digits, step = nextStep(flow.action, flow.answers), on = onField(m, flow.t); digits = '';
    if (!m.players.some(p => p.no === n)) return typed(` No number ${n} in your squad`);
    if (step === 'off' && !on.has(n)) return typed(` ${n} isn’t on the field`); if (step === 'on' && on.has(n)) return typed(` ${n} is already on`);
    answer(step, n); }

  document.addEventListener('keydown', key);
  for (const x of ['play', 'pause', 'seeked']) video.addEventListener(x, () => tick());
  video.addEventListener('error', () => { if (!m || !videos[m.id]) return; URL.revokeObjectURL(videos[m.id]); delete videos[m.id]; screen(); q('.empty p').textContent = 'This browser can’t play that video. Try an MP4 file.'; });
  addEventListener('pagehide', () => { if (m) save(); });
  return {
    mount(el, id) { root = el; el.onclick = click; el.onchange = change; el.onsubmit = submit; el.oninput = ev => { const k = { 'su-us':'us', 'su-them':'them', 'su-squad':'squad' }[ev.target.id]; if (k) setup[k] = ev.target.value; }; id && store.getMatch(id) ? open(id) : (m = null, drawSetup()); },
    unmount() { if (!root) return; leave(); root.onclick = root.onchange = root.onsubmit = root.oninput = null; root = null; },
    videoFor:id => videos[id], current:() => m?.id, mounted:() => !!root,
    state:() => ({ setup }), restore(s) { if (s?.setup) setup = s.setup; },
  };
}
