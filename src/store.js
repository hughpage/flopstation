// Scored matches live in this browser. If storage is blocked they last until the page closes.
const KEY = 'club-match-stats.matches.v1';
let all = {}, works = true;
try { all = JSON.parse(localStorage.getItem(KEY)) || {}; localStorage.setItem(KEY, JSON.stringify(all)); } catch { works = false; }
const write = () => { try { localStorage.setItem(KEY, JSON.stringify(all)); works = true; } catch { works = false; } return works; };
export const saves = () => works;
export const matches = () => Object.values(all).sort((a, b) => b.updated - a.updated);
export const getMatch = id => all[id];
export const putMatch = m => { m.updated = Date.now(); all[m.id] = m; return write(); };
export const removeMatch = id => { delete all[id]; write(); };
