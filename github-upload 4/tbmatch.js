// tbmatch.js — online Thunder Battle matches: matchmaking rooms (real players, the rest of the 24
// filled with bots), and passing each player's moves and game events on to everyone else in the
// same match. The game itself runs in the players' browsers: each one runs its own character, and
// one player (the host) also runs the bots and the storm clock. The server only:
//  - groups players into a room and starts it (after a short wait, when it's full, or when the
//    host says go), with one shared random seed so everyone gets the same island and loot,
//  - decides who got an item or chest when two people grab it at once (first claim wins),
//  - picks a new host when the host leaves, and tells everyone when someone leaves,
//  - keeps a party together: when the party leader queues, the rest of the party (if they're in
//    the Thunder Battle lobby) is told to come along, and party members go into the same room,
//  - lets one player INVADE a match that's already going (continuing an Ultimate Royale run):
//    it remembers what has happened in each match (chests opened, loot dropped, builds, who's
//    out, where everyone is) so the invader's screen can catch up.
'use strict';
const crypto = require('crypto');

module.exports = function({ players, send, onCheat, partyOf, onStatus }){
  const HOLD_MS = 25000;            // how long a seat is kept for a party member who's on the way
  const MAX_PLAYERS = 24, WAIT_MS = 30000, ROOM_TTL_MS = 25 * 60 * 1000;
  // invading: one invader per match, only after the drop is over and not in the last few minutes,
  // and only while enough people are still in it
  const INV_MIN_MS = (+process.env.TB_INVADE_MIN_S || 40) * 1000, INV_MAX_MS = 400 * 1000, INV_MIN_ALIVE = 4;
  const LOGGED = new Set(['ch', 'bx', 'pk', 'el', 'bd', 'pd', 'od']), LOG_MAX = 9000, LOG_BYTES = 1500000;

  // ---- anti-cheat: each screen runs its own character, so the server checks everything a screen
  // says before passing it on — you can only move yourself, only report your own elimination,
  // only hit as yourself (the host: as its bots), with damage a real weapon could do, at a rate a
  // real weapon could fire, and only drop real items. Anything else is dropped (and noted).
  const KNOWN = new Set(['hit', 'el', 'pk', 'ch', 'bx', 'bd', 'pd', 'od', 'sh', 'rk', 'iv']);
  const WEAPON_KEYS = new Set(['ar', 'smg', 'pistol', 'pump', 'sniper', 'rocket', 'burst', 'lmg', 'minigun', 'tac', 'hunting', 'dmr', 'revolver', 'grenade']);
  const CONS_KEYS = new Set(['bandage', 'medkit', 'small', 'big']), AMMO_KEYS = new Set(['light', 'medium', 'heavy', 'shells', 'rockets']), MAT_KEYS = new Set(['wood', 'brick', 'metal']);
  const PIECES = new Set(['wall', 'floor', 'ramp', 'cone']);
  const MAX_HIT = 380;           // the hardest single hit there is (an Ultimate sniper headshot)
  const num = (v)=> typeof v === 'number' && isFinite(v);
  const isBotId = (v)=> typeof v === 'string' && /^b\d{1,3}$/.test(v);
  function cheat(player, what, detail){ if(onCheat) try{ onCheat(player, what, detail); }catch(e){} }
  function bucket(o, rate, burst, cost){
    const now = Date.now(); if(o.t === undefined){ o.t = burst; o.at = now; }
    o.t = Math.min(burst, o.t + (now - o.at) / 1000 * rate); o.at = now;
    if(o.t < (cost || 1)) return false; o.t -= (cost || 1); return true;
  }
  function itemOk(it){
    if(!it || typeof it !== 'object') return false;
    if(it.kind === 'weapon') return WEAPON_KEYS.has(it.w) && Number.isInteger(it.r) && it.r >= 0 && it.r <= 6 && (it.mag === undefined || (Number.isInteger(it.mag) && it.mag >= 0 && it.mag <= 200));
    if(it.kind === 'ammo') return AMMO_KEYS.has(it.a) && Number.isInteger(it.n) && it.n > 0 && it.n <= 999;
    if(it.kind === 'mats') return MAT_KEYS.has(it.m) && Number.isInteger(it.n) && it.n > 0 && it.n <= 999;
    if(it.kind === 'cons') return CONS_KEYS.has(it.c) && Number.isInteger(it.n) && it.n > 0 && it.n <= 15;
    return false;
  }
  function spawnsOk(list){ return Array.isArray(list) && list.length <= 40 && list.every(a => Array.isArray(a) && a.length <= 8 && typeof a[0] === 'string' && a[0].length <= 40 && itemOk(a[1]) && [2, 3, 4].every(i => num(a[i]) && Math.abs(a[i]) < 5000)); }
  // what one screen may say, and how often
  function checkEvents(room, player, list){
    const host = room.host === player.id, out = [];
    const st = player.tbAC = player.tbAC || { dmg: {}, spawn: {}, build: {}, hurt: {} };
    for(const e of list){
      if(!Array.isArray(e) || !KNOWN.has(e[0]) || e.length > 12){ cheat(player, 'bad_event', e && e[0]); continue; }
      switch(e[0]){
        case 'hit': {
          const by = e[5], dmg = e[2];
          if(!(by === player.id || (host && isBotId(by)))){ cheat(player, 'hit_as_someone_else', by); continue; }
          if(!num(dmg) || dmg <= 0 || dmg > MAX_HIT){ cheat(player, 'impossible_damage', dmg); continue; }
          // no weapon deals more than ~700 damage a second (an Ultimate minigun is about 430)
          const b = st.dmg[by] = st.dmg[by] || {};
          if(!bucket(b, 700, 1100, dmg)){ cheat(player, 'damage_too_fast', by); continue; }
          break;
        }
        case 'el': {
          const v = e[1];
          if(!(v === player.id || (host && isBotId(v)))){ cheat(player, 'eliminated_someone_else', v); continue; }
          if(e[4] !== undefined && !spawnsOk(e[4])){ cheat(player, 'bad_loot', 'el'); continue; }
          break;
        }
        case 'pk': if(!spawnsOk([e[1]]) || !bucket(st.spawn, 12, 40)){ cheat(player, 'spawned_items', 'pk'); continue; } break;
        case 'ch': case 'bx': if(!Number.isInteger(e[1]) || e[1] < 0 || e[1] > 5000 || (e[2] !== undefined && !spawnsOk(e[2])) || !bucket(st.spawn, 12, 40, (e[2] || []).length || 1)){ cheat(player, 'spawned_items', e[0]); continue; } break;
        case 'bd': {
          const sp = e[1];
          if(!sp || typeof sp !== 'object' || !PIECES.has(sp.t) || !MAT_KEYS.has(sp.mat) || ![sp.i, sp.j, sp.k].every(v => Number.isInteger(v) && Math.abs(v) < 400)){ cheat(player, 'bad_build', sp && sp.t); continue; }
          if(!bucket(st.build, 10, 25)){ cheat(player, 'building_too_fast'); continue; }
          break;
        }
        case 'pd': case 'od': if(!num(e[2]) || e[2] < 0 || e[2] > 1200 || !bucket(st.hurt, 60, 150)){ cheat(player, 'impossible_damage', e[0]); continue; } break;
        case 'sh': case 'rk':
          if(!(e[1] === player.id || (host && isBotId(e[1])))){ cheat(player, 'shot_as_someone_else', e[1]); continue; }
          if(e[0] === 'sh' && e[7] !== undefined && !(Array.isArray(e[7]) && e[7].length <= 90 && e[7].every(num))) continue;
          break;
        case 'iv': if(room.invaded !== player.id) { cheat(player, 'fake_invader'); continue; } break;
      }
      out.push(e);
    }
    return out;
  }
  const MODES = new Set(['classic', 'ult', 'duo']), BOTS = new Set(['none', 'easy', 'normal', 'hard', 'insane']);
  // 'none' = real players only: those rooms need at least two people to start
  const EASIER = ['easy', 'normal', 'hard', 'insane'];
  const playersOnly = (room)=> room.settings.bots === 'none';
  const rooms = new Map();          // id -> room
  const roomOf = new Map();         // player id -> room id

  function info(p){ return { id: p.id, name: p.name, avatar: p.avatar, isAdmin: !!p.isAdmin }; }
  function members(room){ return room.members.map(id => players.get(id)).filter(Boolean); }
  // seats kept for party members on their way here
  function coming(room){ const now = Date.now(); for(const [id, at] of room.holds) if(at < now || !players.has(id) || roomOf.get(id) === room.id) room.holds.delete(id); return [...room.holds.keys()]; }
  const seats = (room, forId)=> MAX_PLAYERS - room.members.length - coming(room).filter(id => id !== forId).length;
  const status = (ids)=>{ if(onStatus) try{ onStatus(ids); }catch(e){} };
  function toRoom(room, msg, exceptId){ for(const p of members(room)) if(p.id !== exceptId) send(p.ws, msg); }
  function roomMsg(room){
    return { t:'tb_room', id: room.id, state: room.state, host: room.host, settings: room.settings,
      players: members(room).map(info), coming: coming(room).map(id => ({ id, name: players.get(id).name })), max: MAX_PLAYERS, startsIn: room.state === 'wait' ? Math.max(0, room.startAt - Date.now()) : 0 };
  }
  // a room that's waiting for the match you picked: the same mode (Classic, Ultimate, iPhone Duo — so
  // what you chose is what you get), and players-only rooms and rooms with bots don't mix. The same
  // bots first; otherwise any, and the room takes the easier of the two. `need`: seats for your party.
  function openRoom(settings, player, need){
    const ok = [...rooms.values()].filter(r => r.state === 'wait' && r.settings.mode === settings.mode && playersOnly(r) === (settings.bots === 'none') && seats(r, player.id) >= need);
    return ok.find(r => r.settings.bots === settings.bots) || ok[0] || null;
  }
  function join(player, settings){
    leave(player, true);
    // a party sticks together: go where a party member is waiting (if there's room)
    let room = null;
    const pt = partyOf ? partyOf(player) : null;
    if(pt) for(const m of pt.mates){ const r = rooms.get(roomOf.get(m.id)); if(r && r.state === 'wait' && seats(r, player.id) >= 1){ room = r; break; } }
    if(!room){ room = openRoom(settings, player, 1 + (pt && pt.leader === player.id ? pt.mates.length : 0)); if(room && settings.bots !== 'none' && EASIER.indexOf(settings.bots) < EASIER.indexOf(room.settings.bots)) room.settings = Object.assign({}, room.settings, { bots: settings.bots }); }
    if(!room){
      room = { id: crypto.randomBytes(6).toString('hex'), state: 'wait', host: player.id, members: [], settings, createdAt: Date.now(), startAt: Date.now() + WAIT_MS, taken: new Set(), holds: new Map() };
      rooms.set(room.id, room);
    }
    room.members.push(player.id);
    roomOf.set(player.id, room.id); room.holds.delete(player.id);
    toRoom(room, roomMsg(room)); status([player.id]);
    if(room.members.length >= MAX_PLAYERS || (room.go && !coming(room).length)) start(room);
  }
  function start(room){
    if(room.state !== 'wait') return;
    if(playersOnly(room) && room.members.length < 2) return;
    room.holds.clear();
    room.state = 'live'; room.startedAt = Date.now();
    room.seed = crypto.randomBytes(4).readUInt32BE(0);
    const roster = members(room).map(info);
    room.roster = roster; room.log = []; room.logBytes = 0; room.snaps = new Map(); room.al = null;
    toRoom(room, { t:'tb_go', id: room.id, seed: room.seed, host: room.host, settings: room.settings, roster });
    status(room.members);
  }
  function leave(player, quiet){
    const rid = roomOf.get(player.id); if(!rid) return;
    roomOf.delete(player.id);
    const room = rooms.get(rid); if(!room) return;
    room.members = room.members.filter(id => id !== player.id); if(!quiet) status([player.id]);
    if(!room.members.length){ rooms.delete(rid); return; }
    if(room.host === player.id){ room.host = room.members[0]; if(room.state === 'live') toRoom(room, { t:'tb_host', id: room.host }); }
    if(room.state === 'live') toRoom(room, { t:'tb_left', id: player.id });
    else toRoom(room, roomMsg(room));
  }
  setInterval(() => {
    const now = Date.now();
    for(const room of rooms.values()){
      // (a players-only room with one person in it keeps waiting for someone else)
      if(room.state === 'wait' && now >= room.startAt && playersOnly(room) && room.members.length < 2){ room.startAt = now + WAIT_MS; toRoom(room, roomMsg(room)); }
      else if(room.state === 'wait' && room.go && (now >= room.go || !coming(room).length)) start(room);
      else if(room.state === 'wait' && now >= room.startAt) start(room);
      else if(room.state === 'wait') toRoom(room, { t:'tb_tick', startsIn: room.startAt - now, n: room.members.length });
      if(room.state === 'live' && now - room.startedAt > ROOM_TTL_MS){ for(const id of room.members) roomOf.delete(id); rooms.delete(room.id); }
    }
  }, 1000);

  // up to 90 messages a second each is plenty (moves go out about 15 times a second)
  function allowed(player){
    const now = Date.now();
    if(!player.tbWin || now - player.tbWin > 1000){ player.tbWin = now; player.tbN = 0; }
    return ++player.tbN <= 90;
  }
  function handle(player, msg){
    switch(msg.t){
      case 'tb_queue': {
        const settings = { mode: MODES.has(msg.mode) ? msg.mode : 'classic', bots: BOTS.has(msg.bots) ? msg.bots : 'normal' };
        join(player, settings);
        // the party leader queued: the rest of the party comes along (if they're in the lobby)
        const pt = partyOf ? partyOf(player) : null;
        if(pt && pt.leader === player.id && Date.now() - (player.tbPartyAt || 0) > 3000){
          player.tbPartyAt = Date.now();
          const room = rooms.get(roomOf.get(player.id));
          if(!room || room.state !== 'wait') return;
          // everyone who isn't here yet, wherever they are: called in, a seat kept, and time to get to it
          const far = pt.mates.filter(m => roomOf.get(m.id) !== room.id);
          for(const m of far) room.holds.set(m.id, Date.now() + HOLD_MS);
          if(far.length) room.startAt = Math.max(room.startAt, Date.now() + 15000);
          for(const m of far) send(m.ws, { t:'tb_party_go', mode: room.settings.mode, bots: room.settings.bots, by: player.name, startsIn: room.startAt - Date.now() });
          if(far.length) toRoom(room, roomMsg(room));
        }
        return;
      }
      case 'tb_pass': {
        // a party member who isn't coming this time: their seat is free, nobody waits for them
        for(const room of rooms.values()) if(room.state === 'wait' && room.holds.delete(player.id)){ toRoom(room, roomMsg(room)); if(room.go && !coming(room).length) start(room); }
        return;
      }
      case 'tb_party_bg': {
        // the party leader dropped into Battlegrounds: the same call (it has no rooms and no seats — drop in any time)
        const pt = partyOf ? partyOf(player) : null;
        if(!pt || pt.leader !== player.id || Date.now() - (player.tbPartyAt || 0) < 3000) return;
        player.tbPartyAt = Date.now(); for(const m of pt.mates) send(m.ws, { t:'tb_party_go', mode: 'bg', bots: 'none', by: player.name });
        return;
      }
      case 'tb_leave': leave(player); return;
      case 'tb_start': {
        const room = rooms.get(roomOf.get(player.id));
        if(!room || room.host !== player.id || room.state !== 'wait') return;
        // (friends on their way: as soon as they're in, or in 8 seconds)
        if(coming(room).length){ room.go = Date.now() + 8000; room.startAt = Math.min(room.startAt, room.go); toRoom(room, roomMsg(room)); } else start(room);
        return;
      }
      case 'tb_s': case 'tb_ev': {
        const room = rooms.get(roomOf.get(player.id));
        if(!room || room.state !== 'live' || !allowed(player)) return;
        const d0 = msg.d;
        if(!d0 || typeof d0 !== 'object' || Array.isArray(d0)) return;
        const s = JSON.stringify(d0);
        if(s.length > 24000) return;
        // only what each screen is allowed to say gets through
        const host = room.host === player.id, d = {};
        if(d0.m !== undefined){ if(Array.isArray(d0.m) && d0.m.length <= 16 && d0.m[0] === player.id && [1, 2, 3].every(i => num(d0.m[i]) && Math.abs(d0.m[i]) < 5000)) d.m = d0.m; else cheat(player, 'moved_someone_else'); }
        if(d0.b !== undefined){ if(host && Array.isArray(d0.b) && d0.b.length <= 30) d.b = d0.b.filter(b => Array.isArray(b) && isBotId(b[0]) && b.length <= 16); else if(!host) cheat(player, 'ran_bots_without_hosting'); }
        if(host && Array.isArray(d0.al)) d.al = d0.al.slice(0, 64);
        if(host && num(d0.tm)) d.tm = d0.tm;
        if(Array.isArray(d0.e)){ const e = checkEvents(room, player, d0.e.slice(0, 120)); if(e.length) d.e = e; }
        if(!d.m && !d.b && !d.e && !d.al) return;
        toRoom(room, { t: msg.t, from: player.id, d }, player.id);
        remember(room, player, d);
        return;
      }
      case 'tb_invade': {
        // continuing a run: crash into an online match that's already going, if there is one
        leave(player, true);
        const room = invadable(msg.mode === 'classic' ? 'classic' : 'ult', player);
        if(!room){ send(player.ws, { t:'tb_inv_none' }); return; }
        room.invaded = player.id;
        room.members.push(player.id);
        roomOf.set(player.id, room.id); status([player.id]);
        // (their Ultimate level: how many vaults their arrival opens)
        const lv = Math.max(1, Math.min(99, Math.floor(+msg.lv) || 1));
        toRoom(room, { t:'tb_invader', p: Object.assign(info(player), { lv }) }, player.id);
        send(player.ws, { t:'tb_inv_go', id: room.id, seed: room.seed, host: room.host, settings: room.settings, roster: room.roster,
          elapsed: room.tmAt ? room.tm * 1000 + (Date.now() - room.tmAt) : Date.now() - room.startedAt, log: room.log, al: room.al, snaps: [...room.snaps.values()], taken: [...room.taken],
          humans: members(room).filter(p => p.id !== player.id).map(info) });
        return;
      }
      case 'tb_claim': {
        // an item on the ground, a chest or an ammo box: the first to claim it gets it
        const room = rooms.get(roomOf.get(player.id));
        const k = typeof msg.k === 'string' && /^[pcx]:[a-zA-Z0-9_.\-]{1,44}$/.test(msg.k) ? msg.k : '';
        if(!room || room.state !== 'live' || !k) return;
        // (grabbing everything at once isn't something a real player can do)
        if(!bucket(player.tbClaim = player.tbClaim || {}, 8, 25)){ cheat(player, 'grabbing_too_fast'); send(player.ws, { t:'tb_claim', k, ok: false }); return; }
        if(room.taken.has(k)){ send(player.ws, { t:'tb_claim', k, ok: false }); return; }
        if(room.taken.size > 20000) return;
        room.taken.add(k);
        toRoom(room, { t:'tb_claim', k, ok: true, by: player.id, who: typeof msg.who === 'string' ? msg.who.slice(0, 24) : player.id });
        return;
      }
    }
  }
  // what each match remembers, for someone who joins late
  function remember(room, player, d){
    if(Array.isArray(d.m) && d.m[0] === player.id) room.snaps.set(player.id, d.m);
    if(player.id === room.host){
      if(Array.isArray(d.b)) for(const b of d.b) if(Array.isArray(b) && typeof b[0] === 'string') room.snaps.set(b[0], b);
      if(Array.isArray(d.al)) room.al = d.al.slice(0, 64).filter(v => typeof v === 'string' || typeof v === 'number');
      // (the match's own clock, which can run a little behind the wall clock)
      if(typeof d.tm === 'number' && isFinite(d.tm) && d.tm >= 0){ room.tm = d.tm; room.tmAt = Date.now(); }
    }
    if(Array.isArray(d.e) && !room.noInvade){
      for(const e of d.e){
        if(!Array.isArray(e) || !LOGGED.has(e[0])) continue;
        room.log.push(e); room.logBytes += JSON.stringify(e).length;
      }
      if(room.log.length > LOG_MAX || room.logBytes > LOG_BYTES){ room.noInvade = true; room.log = []; }
    }
  }
  function invadable(mode, player){
    const now = Date.now();
    const ok = [...rooms.values()].filter(r => r.state === 'live' && !r.invaded && !r.noInvade && r.members.length < MAX_PLAYERS && !r.members.includes(player.id)
      && now - r.startedAt >= INV_MIN_MS && now - r.startedAt <= INV_MAX_MS && r.al && r.al.length >= INV_MIN_ALIVE);
    // the same kind of match first (Ultimate), then any; the one with the most real people in it
    ok.sort((a, b)=> ((b.settings.mode === mode) - (a.settings.mode === mode)) || (b.members.length - a.members.length));
    return ok[0] || null;
  }
  function onClose(player){ leave(player); }
  // for the party window: waiting for a match, in one, or neither
  function statusOf(id){ const r = rooms.get(roomOf.get(id)); return !r ? null : r.state === 'wait' ? 'queue' : 'match'; }
  // someone joined a party that's in a waiting room: a seat for them there, and the call to come
  function callIn(player){
    const pt = partyOf ? partyOf(player) : null; if(!pt || roomOf.has(player.id)) return;
    for(const m of pt.mates){ const r = rooms.get(roomOf.get(m.id)); if(!r || r.state !== 'wait' || seats(r, player.id) < 1) continue; r.holds.set(player.id, Date.now() + HOLD_MS); r.startAt = Math.max(r.startAt, Date.now() + 12000); send(player.ws, { t:'tb_party_go', mode: r.settings.mode, bots: r.settings.bots, by: m.name, startsIn: r.startAt - Date.now() }); toRoom(r, roomMsg(r)); return; }
  }
  return { handle, onClose, callIn, status: statusOf };
};
