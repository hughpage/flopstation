import data from './data/teams.json';
import { INTENTS, GUESSES, LENGTHS, LINES, VARIATIONS } from './engine/ball.js';
import { PRESETS, ZONES, buildField, fieldProblem } from './engine/field.js';
import { aiBowler, aiField, aiPlan, aiRun, aiShot } from './engine/ai.js';
import { availableBowlers, battingOrder, bowlBall, createMatch, current, energy, finishBall, maxDeep, maxOversEach, needsBowler, overText, phase, pickXI, powerplayBalls, setBowler, startChase, xiProblem } from './engine/match.js';
import { average, economyRate, matchupKey, strikeRate } from './engine/ratings.js';
import { pack, record, unpack } from './engine/save.js';
import { createGround } from './ui/ground.js';
import { commentary, esc, howOut } from './ui/text.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'cricket-captain:match';
// [shirt, trim, text on shirt]
const KIT = { IND: ['#1d63c4', '#ff8a1f', '#fff'], AUS: ['#f5c518', '#0d5c3b', '#221416'], ENG: ['#152a63', '#e23b4a', '#fff'], SA: ['#0c6b47', '#ffc72c', '#fff'], NZ: ['#17191c', '#cfd4d8', '#fff'], PAK: ['#0b4f30', '#a7e06b', '#fff'], WI: ['#6f1432', '#f5b82e', '#fff'], SL: ['#1b3f94', '#f7c325', '#fff'], BAN: ['#04684a', '#ef3340', '#fff'] };
const teamOf = (code) => data.teams.find((t) => t.code === code);
const f1 = (v) => (v == null ? '–' : v.toFixed(1));
const f0 = (v) => (v == null ? '–' : v.toFixed(0));
const stockPlan = () => ({ length: 'good', line: 'off', variation: 'stock' });

const S = {
  you: 'IND', opp: 'AUS', overs: 5, xi: null, toss: null,
  m: null, preset: 'standard', field: null, plans: Array.from({ length: 6 }, stockPlan), slot: 0,
  shot: { intent: 'rotate', zone: 'merit', guess: 'none' }, theirs: null, last: null, busy: false,
};
S.xi = pickXI(teamOf(S.you).squad);

const ground = createGround($('ground'), {
  onMove(f) { S.field = f; S.preset = null; save(); render(); },
  onZone(z) { if (!S.busy) { S.shot.zone = S.shot.zone === z ? 'merit' : z; render(); } },
});

const inn = () => current(S.m);
const youBat = () => inn().battingTeam.code === S.you;
const ballInOver = () => inn().balls % 6;

function save() {
  try {
    if (!S.m || S.m.result) localStorage.removeItem(SAVE);
    else localStorage.setItem(SAVE, JSON.stringify(pack(S.m, { you: S.you, opp: S.opp, plans: S.plans, field: S.field, preset: S.preset, bowler: inn().bowler?.id ?? null })));
  } catch { /* storage may be unavailable; the game still works */ }
}
function restore() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE));
    const m = s && unpack(s, data);
    if (!m) return;
    Object.assign(S, { m, you: s.extra.you, opp: s.extra.opp, overs: m.overs, plans: s.extra.plans, field: s.extra.field, preset: s.extra.preset });
    if (needsBowler(inn()) && s.extra.bowler) setBowler(m, inn().bowlingTeam.xi.find((p) => p.id === s.extra.bowler));
    S.xi = [m.first, m.second].find((t) => t.code === S.you).xi;
    S.slot = ballInOver();
  } catch { S.m = null; }
}

/** Gets everything the computer decides before you choose. */
function prepare() {
  const m = S.m, i = inn();
  if (i.done) return;
  if (youBat()) {
    if (needsBowler(i)) setBowler(m, aiBowler(m));
    const plan = aiPlan(m);
    S.theirs = { plan, field: aiField(m, plan) };
  } else {
    if (S.preset) S.field = buildField(S.preset, maxDeep(m));
    S.slot = ballInOver();
  }
}

function startMatch(youBatFirst) {
  const you = { ...teamOf(S.you), xi: battingOrder(S.xi) }, opp = { ...teamOf(S.opp), xi: pickXI(teamOf(S.opp).squad) };
  S.m = createMatch({ first: youBatFirst ? you : opp, second: youBatFirst ? opp : you, overs: S.overs, league: data.league });
  Object.assign(S, { preset: 'standard', last: null, toss: null, plans: Array.from({ length: 6 }, stockPlan) });
  prepare(); save(); render();
  scrollTo(0, 0);
}

function decide() {
  const m = S.m;
  if (youBat()) return { ...S.theirs, shot: { ...S.shot } };
  return { plan: { ...S.plans[ballInOver()] }, field: S.field, shot: aiShot(m, S.field) };
}
function afterBall(entry, field) {
  if (entry.endOver || inn().done) ground.clear();
  S.last = { entry, field };
  S.shot.guess = 'none'; // a premeditation is for one ball only
  prepare(); save();
}

async function playBall() {
  const m = S.m;
  if (S.busy || inn().done || needsBowler(inn())) return;
  const batting = youBat(), { plan, shot, field } = decide();
  if (fieldProblem(field, maxDeep(m))) return;
  S.busy = true;
  render();
  const bowlerId = inn().bowler.id, state = m.rng.state;
  const res = bowlBall(m, plan, shot, field);
  const risk = !!res.risky && !batting && aiRun(m, res.risky);
  await ground.play(res, res.wicket ? 0 : risk ? res.risky.runs : res.safe);
  const go = res.risky && batting && res.risky.risk > 0.01 ? await askRun(res) : risk;
  // The state is kept from before the ball so that a saved match replays identically.
  const entry = replaySafe(m, () => finishBall(m, res, go), state, { bowlerId, plan, shot, field, go });
  S.busy = false;
  afterBall(entry, field);
  render();
}
function replaySafe(m, finish, state, d) {
  record(m, d.bowlerId, d.plan, d.shot, d.field, state, d.go);
  return finish();
}

function askRun(res) {
  const { runs, risk } = res.risky, box = $('ask');
  const pct = Math.max(1, Math.round(risk * 100));
  box.innerHTML = `<h2>${['', 'Take the single?', 'Come back for two?', 'Push for three?'][runs]}</h2>
    <p>About ${pct}% chance of a run out.${runs > 1 ? ` You have ${runs - 1} safely.` : ''}</p>
    <div><button class="go" id="run-yes">Run</button><button class="ghost" id="run-no">Stay</button></div>`;
  box.hidden = false;
  $('run-no').focus({ preventScroll: true });
  return new Promise((done) => {
    const end = (v) => { box.hidden = true; done(v); };
    $('run-yes').onclick = () => end(true);
    $('run-no').onclick = () => end(false);
  });
}

/** Plays without animation: your plans and field still apply when you are bowling. */
function fast(untilInningsEnds) {
  ground.clear();
  const m = S.m, i = inn();
  if (S.busy) return;
  let entry, field;
  do {
    if (needsBowler(i)) setBowler(m, aiBowler(m));
    if (youBat()) { prepare(); S.theirs.shot = aiShot(m, S.theirs.field); }
    else prepare();
    const d = youBat() ? S.theirs : { plan: { ...S.plans[ballInOver()] }, field: S.field, shot: aiShot(m, S.field) };
    if (fieldProblem(d.field, maxDeep(m))) { S.preset = 'standard'; d.field = S.field = buildField('standard', maxDeep(m)); }
    const bowlerId = i.bowler.id, state = m.rng.state, res = bowlBall(m, d.plan, d.shot, d.field);
    const go = !!res.risky && aiRun(m, res.risky);
    record(m, bowlerId, d.plan, d.shot, d.field, state, go);
    entry = finishBall(m, res, go);
    field = d.field;
  } while (!i.done && (untilInningsEnds || i.balls % 6 || entry.wide));
  afterBall(entry, field);
  render();
}

// ---------- drawing ----------
const opts = (name, map, on, min) =>
  `<div class="opts" style="--min:${min ?? 84}px">${Object.entries(map).map(([k, v]) => `<button data-set="${name}" data-v="${k}" aria-pressed="${k === on}">${esc(v.name ?? v)}</button>`).join('')}</div>`;

function board() {
  if (!S.m) { $('board').innerHTML = '<h1>Cricket captain</h1>'; return; }
  const m = S.m, i = inn(), a = i.bat[i.striker], b = i.bat[i.nonStriker];
  const line = (x, on) => (x && !x.out ? `<span>${on ? `<b>${esc(x.p.name)}</b>, on strike` : esc(x.p.name)} ${x.runs} (${x.balls})</span>` : '');
  const left = m.overs * 6 - i.balls;
  const right = m.result ? esc(m.result.text) : i.target
    ? `Need ${i.target - i.runs} from ${left} ball${left === 1 ? '' : 's'}`
    : i.balls ? `Run rate ${((6 * i.runs) / i.balls).toFixed(1)}` : `${m.overs}-over match`;
  const ph = i.done ? '' : { pp: `Powerplay to over ${powerplayBalls(m) / 6}: 2 out`, mid: '5 allowed out', death: 'Final overs' }[phase(m)];
  $('board').innerHTML = `<div class="score" aria-live="polite">${i.battingTeam.code} ${i.runs}/${i.wickets}<small>${overText(i.balls)} ov</small></div>
    <div class="who">${line(a, true)}${line(b)}</div><div class="chase">${right}${ph && !m.result ? `<br>${ph}` : ''}</div>`;
}

function setup() {
  const card = (key, code, label) => {
    const t = teamOf(code), other = key === 'you' ? S.opp : S.you;
    return `<div class="side" style="--c:${KIT[code][0]};--fg:${KIT[code][2]}"><label for="team-${key}">${label}</label>
      <select id="team-${key}">${data.teams.map((x) => `<option value="${x.code}" ${x.code === code ? 'selected' : ''} ${x.code === other ? 'disabled' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <dl><div><dt>Won</dt><dd>${Math.round((100 * t.won) / t.played)}%</dd></div><div><dt>Run rate</dt><dd>${f1(t.runRate)}</dd></div><div><dt>Economy</dt><dd>${f1(t.economy)}</dd></div></dl></div>`;
  };
  const problem = xiProblem(S.xi), open = $('squad')?.open;
  const toss = S.toss === 'won' ? `<div><h2>You won the toss</h2><div class="opts" style="margin-top:10px"><button data-act="bat">Bat first</button><button data-act="bowl">Bowl first</button></div></div>`
    : S.toss ? `<div><h2>${esc(teamOf(S.opp).name)} won the toss</h2><p>They chose to ${S.toss}.</p><button class="go" data-act="${S.toss === 'bat' ? 'bowl' : 'bat'}" style="margin-top:10px">Start the match</button></div>`
      : `<button class="go" data-act="toss" ${problem ? 'disabled' : ''}>Toss the coin</button>`;
  $('setup').innerHTML = `<div class="versus">${card('you', S.you, 'Your team')}${card('opp', S.opp, 'Opponent')}</div>
    <div class="setrow"><fieldset><legend>Match length</legend>${opts('overs', { 5: '5 overs', 10: '10 overs', 20: '20 overs' }, String(S.overs))}</fieldset>${toss}</div>
    <details id="squad" ${open ? 'open' : ''}><summary>Choose your XI (${S.xi.length} of 11)</summary>${problem ? `<p class="warn">${problem}</p>` : ''}
      <div class="squad">${[...teamOf(S.you).squad].sort((a, b) => a.pos - b.pos).map((p) => `<label><input type="checkbox" id="p-${p.id}" data-p="${p.id}" ${S.xi.includes(p) ? 'checked' : ''}><span>${esc(p.name)}${p.keeper ? ' (keeper)' : ''}<small>Bat ${f1(average(p.bat.all))} at ${f0(strikeRate(p.bat.all))}${p.bowl.all?.[1] >= 60 ? `. ${esc(p.style)}, economy ${f1(economyRate(p.bowl.all))}` : ''}</small></span></label>`).join('')}</div></details>
    <div class="how"><div><h2>In the field</h2><ul><li>Pick a bowler each over, then plan all six balls or change your mind before any of them.</li><li>Drag fielders where you want them, or start from a preset.</li><li>Bowlers don't always hit the plan. Accuracy comes from their real record and drops as they tire.</li><li>Become predictable and the batter will start guessing right.</li></ul></div>
    <div><h2>With the bat</h2><ul><li>Choose how hard to go and where to aim. Tap an area of the ground to target it.</li><li>You see the field but not the plan. The field is a clue, and sometimes a bluff.</li><li>Expect a length if you think you know what's coming. Right pays off well; wrong is how wickets fall.</li><li>New batters are vulnerable. Get in, then attack.</li></ul></div></div>`;
}

const SPLITS = { paceR: 'Right-arm pace', paceL: 'Left-arm pace', spinAway: 'Spin turning away', spinIn: 'Spin turning in' };
function batterCard(p, bowler) {
  const mk = bowler && matchupKey(bowler.bowl_type, p.hand), risk = S.m.ratings.shortBallRisk(p);
  const rows = Object.entries(SPLITS).map(([k, label]) => {
    const s = p.bat[k], enough = s?.[1] >= 20, sr = enough ? strikeRate(s) : null;
    return `<div class="${k === mk ? 'hi' : ''}"><span>${label}</span><u style="--w:${sr ? Math.min(100, sr / 2.2) : 0}%"></u><em>${sr ? f0(sr) : 'too few'}</em></div>`;
  }).join('');
  const short = risk > 1.08 ? 'Estimate: uneasy against the short ball.' : risk < 0.92 ? 'Estimate: strong against the short ball.' : '';
  return `<div><b>${esc(p.name)}</b><p>${p.hand === 'L' ? 'Left' : 'Right'}-hander, averages ${f1(average(p.bat.all))}</p><div class="split" aria-label="Strike rate by bowling type">${rows}</div>${short ? `<p class="hint">${short}</p>` : ''}</div>`;
}
function verdict(p) {
  const i = inn(), mu = S.m.ratings.matchup(i.bat[i.striker].p, p, phase(S.m)), v = mu.score ** 1.6 / mu.out;
  return v < 0.95 ? ['good', 'Bowler'] : v > 1.5 ? ['bad', 'Batter'] : ['', 'Even'];
}
function bowlerCard(p) {
  const i = inn(), fig = i.bowl.get(p.id), e = Math.round(energy(i, p) * 100);
  return `<div><b>${esc(p.name)}</b><p>${esc(p.style)}</p><p>${overText(fig?.balls ?? 0)} overs, ${fig?.wickets ?? 0} for ${fig?.runs ?? 0}</p>
    <div class="split"><div><span>Energy</span><u style="--w:${e}%"></u><em>${e}%</em></div></div>
    <p class="hint">Economy ${f1(economyRate(p.bowl.all))}${p.bowl.death?.[1] >= 30 ? `, ${f1(economyRate(p.bowl.death))} at the death` : ''}. ${{ Bowler: 'Matchup favours the bowler.', Batter: 'Matchup favours the batter.', Even: 'An even matchup.' }[verdict(p)[1]]}</p></div>`;
}

function lastBall() {
  const i = inn(), over = [];
  for (let k = i.log.length - 1; k >= 0; k--) {
    if (k < i.log.length - 1 && i.log[k].endOver) break;
    over.unshift(i.log[k]);
  }
  const dots = over.map((e) => `<i class="${e.wicket ? 'w' : e.runs >= 4 ? 'b' : ''}">${e.wicket ? 'W' : e.wide ? 'wd' : e.runs || '•'}</i>`).join('');
  if (!S.last) return `<div class="last"><h2>${youBat() ? 'You’re batting' : 'You’re in the field'}</h2><p>${youBat() ? 'Read the field, then choose your shot.' : 'Pick a bowler and set your field.'}</p></div>`;
  const c = commentary(S.last.entry, S.last.field);
  return `<div class="last" aria-live="polite"><h2>${c.head}</h2><p>${esc(c.body)}</p>${c.ball ? `<p class="ball-desc">${esc(c.ball)}. ${esc(c.notes)}</p>` : ''}<div class="over" aria-label="This over" style="margin-top:8px">${dots}</div></div>`;
}

function panel() {
  const m = S.m, i = inn(), off = S.busy ? 'disabled' : '';
  if (m.result) return `${lastBall()}<div><h2>${esc(m.result.text)}</h2><p>${m.result.winner ? (m.result.winner.code === S.you ? 'Well captained.' : 'One to put right next time.') : 'Nothing between the sides.'}</p></div><button class="go" data-act="new">New match</button>`;
  if (i.done) return `${lastBall()}<div><h2>${esc(i.battingTeam.name)} finish on ${i.runs}/${i.wickets}</h2><p>${esc(i.bowlingTeam.name)} need ${i.runs + 1} to win from ${m.overs} overs.</p></div><button class="go" data-act="chase">${youBat() ? 'Defend it' : 'Start the chase'}</button>`;
  const s = i.bat[i.striker].p;
  if (needsBowler(i)) {
    return `${lastBall()}<div><h2 style="margin-bottom:4px">Who bowls over ${i.balls / 6 + 1}?</h2><p class="hint" style="margin:0 0 10px">To ${esc(s.name)}, ${s.hand === 'L' ? 'left' : 'right'}-hander. Maximum ${maxOversEach(m)} over${maxOversEach(m) > 1 ? 's' : ''} each.</p><div class="bowlers">${availableBowlers(m)
      .sort((a, b) => ((b.bowl.all?.[1] ?? 0) >= 60) - ((a.bowl.all?.[1] ?? 0) >= 60) || (economyRate(a.bowl.all) ?? 99) - (economyRate(b.bowl.all) ?? 99))
      .map((p) => { const [cls, v] = verdict(p), f = i.bowl.get(p.id); return `<button data-bowler="${p.id}"><b>${esc(p.name)}</b><small>${esc(p.style)}${f ? `. ${overText(f.balls)} ov, ${f.wickets}/${f.runs}` : ''}</small><span>Economy<b>${p.bowl.all?.[1] >= 60 ? f1(economyRate(p.bowl.all)) : 'part-time'}</b></span><span class="${cls}">Favours<b>${v}</b></span></button>`; }).join('')}</div></div>`;
  }
  const people = `<div class="players">${youBat() ? bowlerCard(i.bowler) + batterCard(s, i.bowler) : batterCard(s, i.bowler) + bowlerCard(i.bowler)}</div>`;
  const skip = `<button class="ghost" data-act="over" ${off}>Play out the over</button>`;
  const end = `<p class="hint"><button class="ghost" data-act="innings" ${off}>Skip to the end of the innings</button></p>`;
  if (youBat()) {
    return `${lastBall()}
      <fieldset><legend>How hard?</legend>${opts('intent', INTENTS, S.shot.intent, 70)}</fieldset>
      <fieldset><legend>Where to?</legend>${opts('zone', { merit: 'On merit', ...ZONES }, S.shot.zone, 92)}<p class="hint">Tap the ground to aim. On merit plays whatever suits the ball.</p></fieldset>
      <fieldset><legend>Expecting?</legend>${opts('guess', GUESSES, S.shot.guess, 80)}</fieldset>
      <div class="actions"><button class="go" data-act="ball" ${off}>Face the ball</button>${skip}</div>${people}${end}`;
  }
  const problem = fieldProblem(S.field, maxDeep(m)), kind = i.bowler.bowl_type.kind, plan = S.plans[S.slot], now = ballInOver();
  const short = { yorker: 'Yorker', full: 'Full', good: 'Good', short: 'Short' }, sl = { wide: 'Wide', off: 'Off', stumps: 'Stumps', leg: 'Body' };
  return `${lastBall()}
    <fieldset><legend>Over plan</legend><div class="opts slots" style="--min:52px">${S.plans.map((p, k) => `<button data-slot="${k}" class="${k === now ? 'now' : ''}" aria-pressed="${k === S.slot}" ${k < now ? 'disabled' : ''} aria-label="Ball ${k + 1}: ${LENGTHS[p.length]}, ${LINES[p.line]}, ${VARIATIONS[kind][p.variation]}"><b>${k + 1}${p.variation === 'stock' ? '' : '*'}</b>${short[p.length]}<br>${sl[p.line]}</button>`).join('')}</div></fieldset>
    <fieldset><legend>Ball ${S.slot + 1}: length</legend>${opts('length', LENGTHS, plan.length)}</fieldset>
    <fieldset><legend>Line</legend>${opts('line', LINES, plan.line)}</fieldset>
    <fieldset><legend>Variation</legend>${opts('variation', VARIATIONS[kind], plan.variation)}<p class="hint"><button class="ghost" data-act="copy" ${off}>Use this for the rest of the over</button></p></fieldset>
    <fieldset><legend>Field</legend>${opts('preset', PRESETS, S.preset, 104)}<p class="hint">Drag any fielder to adjust. The field flips for left-handers.</p></fieldset>
    <div class="actions">${problem ? `<p class="warn">${problem}</p>` : ''}<button class="go" data-act="ball" ${problem ? 'disabled' : off}>Bowl</button><button class="ghost" data-act="over" ${problem ? 'disabled' : off}>Play out the over</button></div>${people}${end}`;
}

function cards() {
  $('cards').innerHTML = S.m.innings.map((i, n) => {
    const open = $(`card-${n}`)?.open || (!!S.m.result && !S.busy);
    return `<details id="card-${n}" ${open ? 'open' : ''}><summary>${esc(i.battingTeam.name)} scorecard, ${i.runs}/${i.wickets}</summary><div class="card">
      <table><thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th></tr></thead><tbody>${i.bat.map((b) => `<tr><td>${esc(b.p.name)}<small>${b.in ? esc(howOut(b.out)) : 'yet to bat'}</small></td>${b.in ? `<td>${b.runs}</td><td>${b.balls}</td><td>${b.fours}</td><td>${b.sixes}</td>` : '<td></td><td></td><td></td><td></td>'}</tr>`).join('')}<tr><td>Extras</td><td>${i.extras}</td><td></td><td></td><td></td></tr></tbody></table>
      <table><thead><tr><th>Bowler</th><th>O</th><th>R</th><th>W</th><th>Econ</th></tr></thead><tbody>${[...i.bowl.values()].map((f) => `<tr><td>${esc(f.p.name)}</td><td>${overText(f.balls)}</td><td>${f.runs}</td><td>${f.wickets}</td><td>${f.balls ? ((6 * f.runs) / f.balls).toFixed(1) : '–'}</td></tr>`).join('')}</tbody></table></div></details>`;
  }).join('');
}

function render() {
  const playing = !!S.m;
  $('setup').hidden = playing; $('play').hidden = $('cards').hidden = !playing;
  board();
  if (!playing) return setup();
  const i = inn(), bat = youBat(), kitF = KIT[i.bowlingTeam.code], kitB = KIT[i.battingTeam.code];
  if (!S.busy) {
    ground.draw({
      field: (bat ? S.theirs?.field : S.field) ?? buildField('standard', 5), hand: i.bat[i.striker].p.hand,
      kind: i.bowler?.bowl_type.kind, editable: !bat && !i.done, aiming: bat && !i.done, zone: bat ? S.shot.zone : null,
      shirt: kitF[0], trim: kitF[1], batShirt: kitB[0], batTrim: kitB[1],
    });
  }
  // Redrawing replaces the buttons, so put keyboard focus back where it was.
  const f = document.activeElement?.closest?.('#panel') && { ...document.activeElement.dataset };
  $('panel').innerHTML = panel();
  if (f) [...$('panel').querySelectorAll('button')].find((b) => Object.keys(f).length && Object.entries(f).every(([k, v]) => b.dataset[k] === v))?.focus({ preventScroll: true });
  cards();
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const { set, v, act, slot, bowler } = b.dataset;
  if (S.busy) return;
  if (set) {
    if (set === 'overs') S.overs = Number(v);
    else if (set in S.shot) S.shot[set] = v;
    else if (set === 'preset') { S.preset = v; S.field = buildField(v, maxDeep(S.m)); }
    else S.plans = S.plans.with(S.slot, { ...S.plans[S.slot], [set]: v });
  } else if (slot) S.slot = Number(slot);
  else if (bowler) { setBowler(S.m, inn().bowlingTeam.xi.find((p) => p.id === bowler)); prepare(); }
  else if (act === 'ball') return void playBall();
  else if (act === 'over') return fast(false);
  else if (act === 'innings') return fast(true);
  else if (act === 'copy') S.plans = S.plans.map((p, k) => (k > S.slot ? { ...S.plans[S.slot] } : p));
  else if (act === 'toss') S.toss = Math.random() < 0.5 ? 'won' : Math.random() < 0.4 ? 'bat' : 'bowl';
  else if (act === 'bat' || act === 'bowl') return startMatch(act === 'bat');
  else if (act === 'chase') { startChase(S.m); S.last = null; S.preset = 'standard'; ground.clear(); prepare(); }
  else if (act === 'new') { S.m = null; }
  else return;
  save(); render();
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'team-you') { S.you = t.value; S.xi = pickXI(teamOf(S.you).squad); S.toss = null; }
  else if (t.id === 'team-opp') { S.opp = t.value; S.toss = null; }
  else if (t.dataset.p) {
    const p = teamOf(S.you).squad.find((x) => x.id === t.dataset.p);
    S.xi = t.checked ? [...S.xi, p] : S.xi.filter((x) => x !== p);
    S.toss = null;
  } else return;
  render();
  $(t.id)?.focus();
});

const day = (iso) => new Date(`${iso}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
$('source').innerHTML = `Player and team numbers are calculated from men’s T20 internationals, ${day(data.meta.since)} to ${day(data.meta.through)}. Match data from <a href="https://cricsheet.org/">Cricsheet</a>, under the <a href="https://opendatacommons.org/licenses/by/1-0/">Open Data Commons Attribution License</a>; batting hand and bowling type from <a href="https://github.com/robjhyndman/cricketdata">cricketdata</a>. Afghanistan’s matches are withheld by Cricsheet, so they are not included. Unofficial, and not connected to any team or board.`;
restore();
if (S.m) prepare();
render();
