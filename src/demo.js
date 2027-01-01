// A made-up season for showing the app to clubs. The same seed always gives the same season, so every stat adds up
// from events exactly as a real match would. One match is real analyst data with made-up names.
import { emptyClub } from './club.js';
const EXTRA = ['Nic Ferreira', 'Cameron Steyn', 'Ollie Naidoo', 'Isaac Tshabalala', 'Ross Daniels', 'Jaden Peters', 'Luke Mabena'];
const GROUPS = { Prop:[0, 2, 16, 17, 27], Hooker:[1, 15], Lock:[3, 4, 18, 24], 'Back row':[5, 6, 7, 19, 26], 'Scrum-half':[8, 20], 'Fly-half':[9, 21], Centre:[11, 12, 23, 29], 'Wing or full-back':[10, 13, 14, 22, 25, 28] };
const SHIRTS = { Prop:[1, 3, 17, 18], Hooker:[2, 16], Lock:[4, 5, 19], 'Back row':[6, 7, 8, 20], 'Scrum-half':[9, 21], 'Fly-half':[10, 22], Centre:[12, 13], 'Wing or full-back':[11, 14, 15, 23] };
const COVER = { 16:[2], 17:[1], 18:[3], 19:[4, 5], 20:[6, 7, 8], 21:[9], 22:[10], 23:[11, 14, 15] };
const TACKLE = [0, 7, 7, 8, 9, 9, 13, 15, 11, 6, 8, 3, 9, 9, 3, 2], CARRY = [0, 5, 4, 4, 6, 6, 8, 7, 11, 2, 3, 5, 9, 7, 5, 5], TURN = [0, 2, 5, 2, 2, 2, 6, 10, 6, 1, 1, 1, 2, 3, 1, 1];
const FAULT = [0, 4, 3, 4, 4, 3, 4, 5, 4, 2, 2, 1, 2, 2, 1, 1], HANDS = [0, 1, 2, 1, 2, 2, 2, 2, 3, 2, 3, 3, 3, 3, 3, 3], TRY = [0, 1, 3, 1, 1, 1, 2, 3, 3, 2, 1, 5, 2, 4, 5, 3], KICK = [0, 0, 0, 0, 0, 0, 0, 0, 0, 9, 9, 0, 1, 0, 0, 3];
const WHY = [['Not rolling away', 6], ['Offside', 5], ['Other ruck offence', 4], ['High or dangerous tackle', 3], ['Scrum', 3], ['Lineout or maul', 2], ['Other', 1]];
// date, opponent, side, competition, [tries, conversions, penalty goals] for each team
const GAMES = [
  ['2026-03-07', 'Millbrook', 'home', 'Friendly', [2, 1, 1], [3, 2, 1]], ['2026-03-21', 'Fernhill', 'away', 'League', [2, 2, 2], [3, 1, 1]], ['2026-04-04', 'Ridgeway', 'home', 'League', [1, 1, 3], [3, 3, 2]],
  ['2026-04-18', 'Old Collegians', 'away', 'League', [3, 2, 1], [2, 2, 2]], ['2026-05-02', 'Harbour', 'away', 'League', 'analyst'], ['2026-05-16', 'Northgate', 'home', 'League', [3, 1, 2], [3, 2, 0]],
  ['2026-05-30', 'Kingsmead', 'away', 'Cup', [1, 0, 2], [2, 2, 2]], ['2026-06-13', 'Fernhill', 'home', 'League', [4, 3, 1], [2, 1, 1]], ['2026-06-27', 'Ridgeway', 'away', 'League', [3, 2, 2], [3, 3, 1]],
  ['2026-07-11', 'Old Collegians', 'home', 'League', [5, 3, 1], [1, 1, 2]], ['2026-07-25', 'Harbour', 'home', 'League', [3, 3, 1], [3, 1, 2]], ['2026-08-08', 'Northgate', 'away', 'League', [4, 2, 2], [2, 2, 1]] ];
const RESULTS = [['2025-03-15', 'Millbrook', 'away', 'Friendly', 12, 31], ['2025-04-12', 'Fernhill', 'home', 'League', 22, 19], ['2025-05-10', 'Ridgeway', 'away', 'League', 10, 34], ['2025-06-07', 'Harbour', 'home', 'League', 17, 17], ['2025-07-05', 'Old Collegians', 'away', 'League', 14, 27], ['2025-08-02', 'Northgate', 'home', 'League', 29, 24], ['2026-08-15', 'Millbrook', 'away', 'Friendly', 24, 20]];

export function makeDemo(analyst) {
  let s = 20260307; const rnd = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1)), weigh = (items, w) => { let r = rnd() * items.reduce((n, x) => n + w(x), 0); for (const x of items) if ((r -= w(x)) < 0) return x; return items.at(-1); };
  const ws = emptyClub(), names = [...analyst.players.map(p => p.name), ...EXTRA];
  ws.club = { name:'Kestrels', ground:'Mill Lane', colour:'Claret', split:false, impeded:false };
  ws.players = names.map((name, i) => ({ id:`demo${i + 1}`, name, position:Object.keys(GROUPS).find(g => GROUPS[g].includes(i)), number:i < 23 ? i + 1 : null, archived:false }));
  const entry = (no, i) => ({ no, pid:`demo${i + 1}`, name:names[i] });
  const base = (id, [date, them, side, competition]) => ({ id, us:'Kestrels', them, date, side, ground:side === 'home' ? 'Mill Lane' : '', competition, players:[], events:[], marks:[], position:0, activeMs:0, updated:Date.parse(date), final:null });
  const sheet = () => Object.keys(SHIRTS).flatMap(g => { const order = GROUPS[g].map((i, k) => ({ i, k:k + rnd() * 2.6 })).sort((a, b) => a.k - b.k); return SHIRTS[g].map((no, k) => entry(no, order[k].i)); }).sort((a, b) => a.no - b.no);

  GAMES.forEach((g, n) => {
    const m = base(`demo${n + 1}`, g); ws.matches[m.id] = m;
    if (g[4] === 'analyst') { m.analyst = true; m.players = analyst.players.map((p, i) => entry(p.no, i)); m.events = analyst.events; m.marks = analyst.match.halves.flatMap(h => [h.start, h.end]); return; }
    const k = n / (GAMES.length - 1), a = int(30, 60), b = a + int(2460, 2640), c = b + 660, d = c + int(2520, 2760), ev = [];
    m.players = sheet(); m.marks = [a, b, c, d]; m.position = d; m.activeMs = int(88, 125) * 60000;
    const at = () => { const x = rnd() * (b - a + d - c - 120) + 30; return x < b - a - 30 ? a + x : c + x - (b - a - 30) + 30; };
    const plays = Array.from({ length:16 }, (_, i) => [i, 0]); // shirt playing each role, with the time a replacement took over
    const swap = {}; for (const no of [16, 17, 18, 19, 20, 21, 22, 23]) if (rnd() < .84) { const off = COVER[no][int(0, COVER[no].length - 1)], t = c + int(300, 2000); swap[off] = { no, t }; ev.push({ t, type:'sub', team:'us', player:off, on:no }); }
    const who = (w, t) => { const role = weigh(plays.slice(1), x => w[x[0]])[0]; return swap[role] && t > swap[role].t ? swap[role].no : role; };
    const add = (count, make) => { for (let i = 0; i < count; i++) { const t = at(); ev.push({ t, team:'us', ...make(t) }); } };
    const made = .73 + k * .1 + (rnd() - .5) * .05;
    add(int(98, 128), t => { const r = rnd(); return { type:'tackle', outcome:r < made ? 'made' : r < made + .08 ? 'impeded' : 'missed', player:who(TACKLE, t) }; });
    add(int(68, 92), t => ({ type:'carry', outcome:rnd() < .58 + k * .06 ? 'won' : 'lost', player:who(CARRY, t) }));
    add(int(14, 23), t => ({ type:'kick', outcome:rnd() < .66 ? 'good' : 'poor', player:who(KICK, t) }));
    add(int(5, 9) + Math.round(k * 2), t => ({ type:'won', player:who(TURN, t) })); add(int(6, 10) - Math.round(k * 2), t => ({ type:'lost', player:who(CARRY, t) }));
    add(Math.round(11 - k * 4) + int(-1, 2), t => ({ type:'error', player:who(HANDS, t) })); add(int(6, 11), () => ({ type:'error', team:'them' }));
    const why = () => { const detail = weigh(WHY, x => x[1])[0]; return detail === 'Scrum' ? { detail, area:'Scrum' } : { detail }; };
    add(Math.round(15.5 - k * 7) + int(-1, 1), t => ({ type:'penalty', player:who(FAULT, t), ...why() })); add(int(8, 13), () => ({ type:'penalty', team:'them', ...why() }));
    for (const team of ['us', 'them']) { add(int(9, 14), () => ({ type:'lineout', team, outcome:rnd() < (team === 'us' ? .7 + k * .17 : .8) ? 'won' : 'lost' })); add(int(6, 9), () => { const r = rnd(); return { type:'scrum', team, outcome:r < .15 ? 'reset' : r < .9 ? 'good' : 'poor' }; }); }
    if (rnd() < .5 - k * .3) add(1, t => ({ type:'card', detail:'Yellow', player:who(FAULT, t) })); if (rnd() < .3) add(1, () => ({ type:'card', detail:'Yellow', team:'them' }));
    for (const [team, [tries, cons, pens]] of [['us', g[4]], ['them', g[5]]]) {
      const kicker = t => team === 'us' ? { player:swap[10] && t > swap[10].t ? swap[10].no : 10 } : {};
      for (let i = 0; i < tries; i++) { const t = at(); ev.push({ t, type:'try', team, ...(team === 'us' && { player:who(TRY, t) }) }, { t:t + 75, type:'conversion', team, outcome:i < cons ? 'good' : 'missed', ...kicker(t) }); }
      for (let i = 0; i < pens; i++) { const t = at(); ev.push({ t, type:'penalty-goal', team, outcome:'good', ...kicker(t) }); }
    }
    m.events = ev.sort((x, y) => x.t - y.t).map((e, i) => ({ id:i + 1, level:2, ...e, t:Math.round(e.t * 10) / 10 }));
  });
  RESULTS.forEach((r, i) => { const m = base(`demo${i + 20}`, r); m.final = { us:r[4], them:r[5] }; ws.matches[m.id] = m; });
  // One match half scored and one still to do, so the list shows every state.
  const half = base('demo30', ['2026-08-22', 'Kingsmead', 'home', 'League']), from = ws.matches.demo10; half.players = from.players.map(p => ({ ...p })); half.marks = from.marks.slice(0, 2); half.events = from.events.filter(e => e.t < half.marks[1]); half.position = half.marks[1]; half.activeMs = 3000000;
  ws.matches.demo30 = half; const todo = base('demo31', ['2026-08-29', 'Ridgeway', 'home', 'Cup']); todo.players = half.players.map(p => ({ ...p })); ws.matches.demo31 = todo;
  return ws;
}
