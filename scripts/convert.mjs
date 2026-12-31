// Converts a timeline XML export (instances with code + label groups) into our own
// match format. Real team and player names are always replaced with made-up ones.
const NAMES = ['Theo Marsh','Luca Pretorius','Sam Adeyemi','Ben Hollis','Kyle Jacobs','Owen Tait','Musa Dlamini','Jack Verwey',
  'Finn Okafor','Dan Meyer','Leo Barnard','Caleb Nkosi','Harry Quinn','Aiden Fourie','Noah Petersen','Max Dube','Joe Lambert',
  'Ethan Sithole','Will Carver','Zane Botes','Tom Abrahams','Ryan Mokoena','Alex Prins'];
const POSITIONS = ['Loosehead prop','Hooker','Tighthead prop','Lock','Lock','Blindside flanker','Openside flanker','Number eight',
  'Scrum-half','Fly-half','Left wing','Inside centre','Outside centre','Right wing','Full-back'];
const PENALTIES = {
  'NOT ROLLING AWAY':'Not rolling away','STAPLING-DEFENDING':'Sealing or pinning (defence)','SEALING OFF-ATTACK':'Sealing off (attack)',
  'PLAYING BALL OFF FEET':'Playing ball off feet','PREVENTING RELEASE':'Preventing release','COLLAPSE':'Scrum collapse','STAND UP':'Scrum stand-up',
  'NO ARMS TACKLE':'No-arms tackle','HIGH TACKLE':'High tackle','EARLY TACKLE':'Early tackle','DELIBERATE KNOCK DOWN':'Deliberate knock-down',
  'IN FRONT OF KICK':'Offside at kick','MAUL ENRTY':'Illegal maul entry','LEAVING LINEOUT':'Leaving lineout early' };
const PASSES = ['SIMPLE','OFF GROUND','PLAYMAKER','OFFLOAD','LINEOUT PASS'];
const TACKLE = { MADE:'made', DOMINANT:'dominant', TURNOVER:'turnover', IMPEDED:'impeded', MISSED:'missed' };

const decode = s => s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const tag = (s, t) => { const m = s.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`)); return m ? decode(m[1]) : ''; };
const sentence = s => s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : '';
const good = s => /^(EFFECTIVE|EFF TURNOVER|WON|WON POSSESSION|TURNOVER EFF|CONVERTED)$/.test(s);

export function parseInstances(xml, squadGroup) {
  return [...xml.matchAll(/<instance>([\s\S]*?)<\/instance>/g)].map(([, body]) => {
    const labels = {}; let player = null;
    for (const [, l] of body.matchAll(/<label>([\s\S]*?)<\/label>/g)) {
      const group = tag(l,'group'), text = tag(l,'text');
      if (group === squadGroup) player = parseInt(text, 10) || null; else labels[group] = text;
    }
    return { t: +tag(body,'start'), end: +tag(body,'end'), code: tag(body,'code'), player, labels };
  }).sort((a, b) => a.t - b.t);
}

/* level 2 = a volunteer could capture it from video; level 3 = needs a trained analyst.
   Events with no player are the opposition's ONLY for types in which our own are always named. */
function convertOne(r, all) {
  const L = r.labels, first = Object.entries(L)[0] || ['', ''];
  const side = r.player ? 'us' : 'them';
  const near = (test, before, after) => all.some(x => x.player && x.t >= r.t - before && x.t <= r.t + after && test(x));
  switch (r.code) {
    case 'TACKLE': {
      const main = L['1ST ACTIVE'] || L['TRY SAVER'];
      return main ? { type:'tackle', level:2, team:'us', outcome:TACKLE[main], detail:L['TRY SAVER'] ? 'Try-saving' : '', contact:sentence(L.CONTACT) }
                  : { type:'assist', level:3, team:'us', outcome:TACKLE[L.ASSIST], contact:sentence(L.CONTACT) };
    }
    case 'COLLISION': return { type:'carry', level:2, team:'us', outcome:good(L.OUTCOME) ? 'won' : 'lost', detail:sentence(L['HIT UP']) };
    case 'BALL CARRIER': return { type:'carry-note', level:3, team:'us', detail:sentence(L.CARRIER) };
    case 'PASSING': {
      const ok = good(first[1]);
      return PASSES.includes(first[0]) ? { type:'pass', level:ok ? 3 : 2, team:side, outcome:ok ? 'good' : 'error', detail:sentence(first[0]) }
                                       : { type:'feed', level:3, team:side, detail:sentence(first[0]) };
    }
    case 'SHORT KICK': case 'LONG KICK': return { type:'kick', level:2, team:'us', outcome:good(first[1]) ? 'good' : 'poor', detail:first[0] === 'KICK LONG' ? 'Long' : sentence(first[0]) };
    case 'POSSESSION': return { type:L.OUTCOME === 'WON' ? 'won' : 'lost', level:2, team:'us' };
    case 'HANDLING ERROR': return { type:'error', level:2, team:side };
    case 'PENALTY': return { type:'penalty', level:2, team:side, detail:PENALTIES[first[1]] || sentence(first[1]), area:sentence(first[0]) };
    case 'YELLOW CARD': return { type:'card', level:2, team:side };
    case 'TRY': return { type:'try', level:2, team:side };
    case 'CONVERSIONS': return { type:'conversion', level:2, team:side, outcome:'good' };
    case 'MISSED SCORING KICK': return { type:'conversion', level:2, team:side, outcome:'missed' };
    case 'PENALTY GOAL': return { type:'penalty-goal', level:2, team:side, outcome:'good' };
    case 'LINEOUT GROUP': {
      const ours = near(x => x.code === 'LINEOUT SUPPORT' && x.labels['LINEOUT THROW'], 6, 6);
      return { type:'lineout', level:2, team:ours ? 'us' : 'them', outcome:good(L.OUTCOME) ? 'won' : 'lost', detail:sentence(L.POSITION) };
    }
    case 'SCRUM': {
      const next = all.find(x => x.code === 'SCRUM' && x.t > r.t)?.t ?? Infinity;
      const ours = near(x => x.code === 'PASSING' && x.labels['FEEDING SCRUM'], 0, Math.min(25, next - r.t - .01));
      const reset = L.RESULT === 'RESET';
      return { type:'scrum', level:2, team:ours ? 'us' : 'them', outcome:reset ? 'reset' : good(L.OUTCOME) ? 'good' : 'poor' };
    }
    case 'Substitution': return { type:'sub', level:2, team:null };
    case 'RUCK FORMATION': return { type:'ruck', level:3, team:'us', outcome:good(first[1]) ? 'good' : 'poor', detail:sentence(first[0]) };
    case 'RUCK CONTEST': return { type:'jackal', level:3, team:'us', outcome:Object.values(L).some(good) ? 'good' : 'poor' };
    case 'MAUL FORMATION': return { type:'maul', level:3, team:'us', outcome:good(L.OUTCOME) ? 'good' : 'poor', detail:sentence(L.TYPE) };
    case 'CATCHING': return { type:'catch', level:3, team:'us', outcome:good(first[1]) ? 'good' : 'poor', detail:sentence(first[0]).replace('Ariel','Aerial') };
    default: return null;
  }
}

export function convert(xml, { squadGroup, us, them, kickOffs, halfEnds }) {
  const raw = parseInstances(xml, squadGroup), skipped = {}, events = [];
  for (const r of raw) {
    const e = convertOne(r, raw);
    if (!e) { skipped[r.code] = (skipped[r.code] || 0) + 1; continue; }
    const out = { id: events.length + 1, t: Math.round(r.t * 10) / 10, end: Math.round(r.end * 10) / 10, ...e };
    if (r.player) out.player = r.player;
    for (const k in out) if (out[k] === '' || out[k] === undefined) delete out[k];
    events.push(out);
  }
  const numbers = [...new Set(raw.map(r => r.player).filter(Boolean))].sort((a, b) => a - b);
  const players = numbers.map(no => ({ no, name: NAMES[no - 1] || `Player ${no}`, position: POSITIONS[no - 1] || 'Replacement' }));
  return { match: { us, them, sample: true, halves: kickOffs.map((start, i) => ({ start, end: halfEnds[i] })), rawEvents: raw.length }, players, events, skipped };
}
