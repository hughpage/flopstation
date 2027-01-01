// Tries the access rules as each kind of user, and as people who shouldn't get in. Usage: node rules.mjs <url> <key>
import assert from 'node:assert/strict';
const [url, key] = process.argv.slice(2), tag = Date.now().toString(36); let n = 0; const ok = m => { n++; console.log('ok', m); };
const call = async (who, method, path, body) => { const r = await fetch(url + path, { method, headers:{ apikey:key, 'content-type':'application/json', prefer:'return=representation', ...(who && { authorization:`Bearer ${who.token}` }) }, body:body && JSON.stringify(body) }); const t = await r.text(); return { s:r.status, d:t ? JSON.parse(t) : null }; };
const rpc = (who, f, a = {}) => call(who, 'POST', `/rest/v1/rpc/${f}`, a);
async function signIn(name) { const email = `${name}-${tag}@example.com`; assert.equal((await call(null, 'POST', '/auth/v1/otp', { email, create_user:true })).s, 200); let code; for (let i = 0; i < 20 && !code; i++) { code = await (await fetch(`${url}/test/code?email=${email}`)).text(); if (!code) await new Promise(r => setTimeout(r, 100)); }
  assert.match(code, /^\d{6}$/); assert.notEqual((await call(null, 'POST', '/auth/v1/verify', { email, token:code === '000000' ? '111111' : '000000', type:'email' })).s, 200); const v = await call(null, 'POST', '/auth/v1/verify', { email, token:code, type:'email' }); assert.equal(v.s, 200, JSON.stringify(v.d)); return { email, token:v.d.access_token, id:v.d.user.id }; }
const [ann, cole, pat, eve] = await Promise.all(['ann', 'cole', 'pat', 'eve'].map(signIn)); ok('codes by email sign people in, wrong codes do not');
const club = (await rpc(ann, 'create_club', { p_name:'Oak', p_ground:'', p_colour:'Navy', p_split:false, p_impeded:false })).d; assert.match(club, /^[0-9a-f-]{36}$/);
const other = (await rpc(eve, 'create_club', { p_name:'Elm', p_ground:'', p_colour:'Navy', p_split:false, p_impeded:false })).d; ok('anyone signed in can start a club');
const P = (id, name) => ({ club_id:club, id, name }); assert.equal((await call(ann, 'POST', '/rest/v1/players', [P('sam', 'Sam'), P('jo', 'Jo'), P('kit', 'Kit')])).s, 201);
const match = { players:[{ no:7, pid:'sam' }, { no:8, pid:'jo' }, { no:20, pid:null, name:'Guest' }], events:[{ id:1, type:'tackle', player:7, team:'us' }, { id:2, type:'tackle', player:8, team:'us', outcome:'missed' }, { id:3, type:'sub', player:7, on:20, team:'us' }, { id:4, type:'try', team:'them' }], marks:[0] };
assert.equal((await rpc(ann, 'save_match', { p_club:club, p_id:'m1', p_version:0, p_data:match })).d, 1);

// invitations
assert.ok((await call(cole, 'POST', '/rest/v1/invites', { club_id:club, email:cole.email, role:'admin' })).s >= 400); assert.ok((await call(eve, 'POST', '/rest/v1/invites', { club_id:club, email:eve.email, role:'admin' })).s >= 400); ok('outsiders cannot invite themselves');
assert.equal((await call(ann, 'POST', '/rest/v1/invites', [{ club_id:club, email:cole.email, role:'coach', player_id:null }, { club_id:club, email:pat.email, role:'player', player_id:'sam' }])).s, 201);
assert.equal((await rpc(eve, 'claim_invites')).d, 0); assert.equal((await rpc(cole, 'claim_invites')).d, 1); assert.equal((await rpc(pat, 'claim_invites')).d, 1); assert.equal((await rpc(pat, 'claim_invites')).d, 0); ok('invitations work once, only for the invited address');

// outsiders and visitors
for (const [who, name] of [[null, 'visitors'], [eve, 'another club']]) {
  for (const t of ['clubs', 'players', 'members', 'invites', 'matches']) { const r = await call(who, 'GET', `/rest/v1/${t}?${t === 'clubs' ? 'id' : 'club_id'}=eq.${club}`); assert.ok(r.s >= 400 || r.d.length === 0, `${name} read ${t}`); }
  for (const [f, a] of [['list_matches', {}], ['get_matches', { p_ids:['m1'] }]]) { const r = await rpc(who, f, { p_club:club, ...a }); assert.ok(r.s >= 400 || r.d.length === 0, `${name} ${f}`); }
  for (const [f, a] of [['save_match', { p_id:'m1', p_version:1, p_data:match }], ['delete_match', { p_id:'m1' }], ['erase_player', { p_id:'sam' }], ['set_member', { p_user:ann.id, p_role:null, p_player:null }]]) assert.ok((await rpc(who, f, { p_club:club, ...a })).s >= 400, `${name} ${f}`);
  assert.ok((await call(who, 'POST', '/rest/v1/players', P('bad', 'Bad'))).s >= 400); const u = await call(who, 'PATCH', `/rest/v1/clubs?id=eq.${club}`, { name:'Hacked' }); assert.ok(u.s >= 400 || u.d.length === 0); ok(`${name} can read and change nothing`); }
assert.ok((await rpc(ann, 'redact_match', { d:match, p_player:'sam' })).s >= 400);

// player
const seen = (await rpc(pat, 'get_matches', { p_club:club, p_ids:['m1'] })).d[0].data, text = JSON.stringify(seen);
assert.deepEqual(seen.events.map(e => e.player ?? null), [7, null, 7, null]); assert.equal(seen.events.length, 4); assert.ok(!('on' in seen.events[2])); assert.ok(!/jo|Guest/.test(text)); assert.equal(seen.players[0].pid, 'sam'); ok('a player gets team events with only their own name');
assert.deepEqual((await call(pat, 'GET', `/rest/v1/players?club_id=eq.${club}`)).d.map(p => p.id), ['sam']); assert.equal((await call(pat, 'GET', `/rest/v1/members?club_id=eq.${club}`)).d.length, 1); assert.ok((await call(pat, 'GET', '/rest/v1/matches')).s >= 400);
for (const [f, a] of [['save_match', { p_id:'m1', p_version:1, p_data:match }], ['delete_match', { p_id:'m1' }], ['erase_player', { p_id:'jo' }], ['set_member', { p_user:pat.id, p_role:'admin', p_player:null }]]) assert.ok((await rpc(pat, f, { p_club:club, ...a })).s >= 400, f);
assert.equal((await call(pat, 'PATCH', `/rest/v1/players?club_id=eq.${club}&id=eq.sam`, { name:'X' })).d.length, 0); assert.ok((await call(pat, 'PATCH', `/rest/v1/members?club_id=eq.${club}`, { role:'admin' })).s >= 400); ok('a player cannot see others, edit, or promote themselves');

// coach
assert.equal((await rpc(cole, 'get_matches', { p_club:club, p_ids:['m1'] })).d[0].data.events[1].player, 8); assert.equal((await call(cole, 'GET', `/rest/v1/players?club_id=eq.${club}`)).d.length, 3);
assert.ok((await rpc(cole, 'set_member', { p_club:club, p_user:cole.id, p_role:'admin', p_player:null })).s >= 400); assert.ok((await call(cole, 'POST', '/rest/v1/invites', { club_id:club, email:'x@example.com', role:'admin' })).s >= 400); assert.equal((await call(cole, 'PATCH', `/rest/v1/clubs?id=eq.${club}`, { name:'X' })).d.length, 0);
assert.ok((await call(cole, 'PATCH', `/rest/v1/players?club_id=eq.${club}&id=eq.kit`, { club_id:other })).s >= 400); ok('a coach sees everyone but cannot manage people or the club');

// two people saving
const a = { ...match, marks:[1] }, b = { ...match, marks:[2] }, save = (w, v, d) => rpc(w, 'save_match', { p_club:club, p_id:'m1', p_version:v, p_data:d }).then(r => r.d);
const both = await Promise.all([save(ann, 1, a), save(cole, 1, b)]); assert.deepEqual([...both].sort((x, y) => (x === null) - (y === null)), [2, null]); ok('when two people save at once, one is told');
const won = both[0] ? a : b; assert.equal(await save(ann, 1, won), 2); assert.equal(await save(ann, 0, match), null); ok('repeating a save is harmless'); assert.ok((await rpc(ann, 'save_match', { p_club:club, p_id:'m2', p_version:0, p_data:{ players:[] } })).s >= 400);

// erasing and leaving
assert.ok((await rpc(cole, 'erase_player', { p_club:club, p_id:'sam' })).s < 300); const after = (await rpc(ann, 'get_matches', { p_club:club, p_ids:['m1'] })).d[0]; assert.ok(!JSON.stringify(after).includes('sam')); assert.equal(after.data.events.length, 4); assert.equal(after.version, 3); assert.equal((await rpc(pat, 'list_matches', { p_club:club })).d.length, 0); ok('erasing a player removes their name and access, not team totals');
assert.ok((await rpc(ann, 'set_member', { p_club:club, p_user:ann.id, p_role:null, p_player:null })).s >= 400); assert.ok((await rpc(ann, 'set_member', { p_club:club, p_user:ann.id, p_role:'coach', p_player:null })).s >= 400); assert.ok((await rpc(ann, 'set_member', { p_club:club, p_user:cole.id, p_role:'admin', p_player:null })).s < 300); assert.ok((await rpc(ann, 'set_member', { p_club:club, p_user:ann.id, p_role:null, p_player:null })).s < 300); assert.equal((await call(ann, 'GET', `/rest/v1/clubs?id=eq.${club}`)).d.length, 0); ok('a club keeps one admin, and people who leave lose access');
console.log(`${n} groups passed`);
