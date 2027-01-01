// Where records live: an online club, a club kept only in this browser, or the demo season, which is never saved.
import { emptyClub, fromV1, erasePlayer as erase } from './club.js';
import * as cloud from './cloud.js';
const KEY = 'club-match-stats.club.v2', OLD = 'club-match-stats.matches.v1';
let works = true, mine = null, demo = null, space = 'demo';
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
export function load(makeDemo) {
  try { localStorage.setItem(KEY + '.test', '1'); localStorage.removeItem(KEY + '.test'); } catch { works = false; }
  mine = read(KEY); demo = makeDemo();
  // Matches from the first version are copied across once. The originals are left alone as a fallback.
  if (!mine?.club) { const old = fromV1(read(OLD)); mine = old.club ? old : emptyClub(); if (old.club) write(); }
  space = mine.club ? 'mine' : 'demo';
}
const write = () => { try { localStorage.setItem(KEY, JSON.stringify(mine)); works = true; } catch { works = false; } return works; };
export const ws = () => space === 'cloud' && cloud.current() ? cloud.current().ws : space === 'mine' ? mine : demo;
export const isCloud = () => space === 'cloud' && !!cloud.current();
export const role = () => isCloud() ? cloud.current().role : 'admin';
export const canEdit = () => role() !== 'player';
export const local = () => mine;
export const spaceKey = () => isCloud() ? cloud.current().id : space;
export const isDemo = () => space === 'demo' || (space === 'cloud' && !cloud.current());
export const hasClub = () => !!mine.club;
export const use = s => { space = s; };
export const replaceMine = w => { mine = w; space = 'mine'; return write(); };
export const commit = () => isDemo() || (isCloud() ? cloud.changed() : write());
/** After a club goes online, its browser copy is set aside rather than deleted. */
export const setAside = () => { try { localStorage.setItem(`${KEY}.moved`, JSON.stringify(mine)); } catch { return; } mine = emptyClub(); write(); };
export const erasePlayer = id => { if (isCloud()) cloud.forget('players', id); erase(ws(), id); return commit(); };
const SYNC = { saved:'Saved online', saving:'Saving online…', waiting:'Saving online…', offline:'No connection. Saved here, and will be sent later', problem:'Couldn’t save online. Saved here, and will try again', refused:'Your access to this club has changed' };
export const saveNote = () => isDemo() ? 'Demo: changes are lost when you refresh' : isCloud() ? SYNC[cloud.syncState()] : works ? 'Saved in this browser' : 'Not saving: this browser is blocking storage or it’s full. Save a file before you close.';
export const getMatch = id => Object.hasOwn(ws().matches, id) ? ws().matches[id] : undefined;
export const putMatch = m => { m.updated = Date.now(); ws().matches[m.id] = m; return commit(); };
export const removeMatch = id => { if (isCloud()) cloud.forget('matches', id); delete ws().matches[id]; commit(); };
/** Another tab saved. Take its version, but keep the match being scored here. */
export function syncFrom(ev, scoringId) {
  if (ev.key !== KEY || !ev.newValue) return false; const keep = scoringId && space === 'mine' ? mine.matches[scoringId] : null;
  try { mine = JSON.parse(ev.newValue); } catch { return false; } if (keep) mine.matches[scoringId] = keep; return true;
}
