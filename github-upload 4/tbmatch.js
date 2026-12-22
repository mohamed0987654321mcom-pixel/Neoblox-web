// tbmatch.js — online Thunder Battle matches: matchmaking rooms (real players, the rest of the 24
// filled with bots), and passing each player's moves and game events on to everyone else in the
// same match. The game itself runs in the players' browsers: each one runs its own character, and
// one player (the host) also runs the bots and the storm clock. The server only:
//  - groups players into a room and starts it (after a short wait, when it's full, or when the
//    host says go), with one shared random seed so everyone gets the same island and loot,
//  - decides who got an item or chest when two people grab it at once (first claim wins),
//  - picks a new host when the host leaves, and tells everyone when someone leaves,
//  - lets one player INVADE a match that's already going (continuing an Ultimate Royale run):
//    it remembers what has happened in each match (chests opened, loot dropped, builds, who's
//    out, where everyone is) so the invader's screen can catch up.
'use strict';
const crypto = require('crypto');

module.exports = function({ players, send }){
  const MAX_PLAYERS = 24, WAIT_MS = 30000, ROOM_TTL_MS = 25 * 60 * 1000;
  // invading: one invader per match, only after the drop is over and not in the last few minutes,
  // and only while enough people are still in it
  const INV_MIN_MS = (+process.env.TB_INVADE_MIN_S || 40) * 1000, INV_MAX_MS = 400 * 1000, INV_MIN_ALIVE = 4;
  const LOGGED = new Set(['ch', 'bx', 'pk', 'el', 'bd', 'pd', 'od']), LOG_MAX = 9000, LOG_BYTES = 1500000;
  const MODES = new Set(['classic', 'ult']), BOTS = new Set(['none', 'easy', 'normal', 'hard', 'insane']);
  // 'none' = real players only: those rooms need at least two people to start
  const playersOnly = (room)=> room.settings.bots === 'none';
  const rooms = new Map();          // id -> room
  const roomOf = new Map();         // player id -> room id

  function info(p){ return { id: p.id, name: p.name, avatar: p.avatar, isAdmin: !!p.isAdmin }; }
  function members(room){ return room.members.map(id => players.get(id)).filter(Boolean); }
  function toRoom(room, msg, exceptId){ for(const p of members(room)) if(p.id !== exceptId) send(p.ws, msg); }
  function roomMsg(room){
    return { t:'tb_room', id: room.id, state: room.state, host: room.host, settings: room.settings,
      players: members(room).map(info), max: MAX_PLAYERS, startsIn: room.state === 'wait' ? Math.max(0, room.startAt - Date.now()) : 0 };
  }
  function openRoom(settings){
    // players-only rooms and rooms with bots don't mix
    for(const r of rooms.values()) if(r.state === 'wait' && r.members.length < MAX_PLAYERS && playersOnly(r) === (settings.bots === 'none')) return r;
    return null;
  }
  function join(player, settings){
    leave(player, true);
    let room = openRoom(settings);
    if(!room){
      room = { id: crypto.randomBytes(6).toString('hex'), state: 'wait', host: player.id, members: [], settings, createdAt: Date.now(), startAt: Date.now() + WAIT_MS, taken: new Set() };
      rooms.set(room.id, room);
    }
    room.members.push(player.id);
    roomOf.set(player.id, room.id);
    toRoom(room, roomMsg(room));
    if(room.members.length >= MAX_PLAYERS) start(room);
  }
  function start(room){
    if(room.state !== 'wait') return;
    if(playersOnly(room) && room.members.length < 2) return;
    room.state = 'live'; room.startedAt = Date.now();
    room.seed = crypto.randomBytes(4).readUInt32BE(0);
    const roster = members(room).map(info);
    room.roster = roster; room.log = []; room.logBytes = 0; room.snaps = new Map(); room.al = null;
    toRoom(room, { t:'tb_go', id: room.id, seed: room.seed, host: room.host, settings: room.settings, roster });
  }
  function leave(player, quiet){
    const rid = roomOf.get(player.id); if(!rid) return;
    roomOf.delete(player.id);
    const room = rooms.get(rid); if(!room) return;
    room.members = room.members.filter(id => id !== player.id);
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
        return;
      }
      case 'tb_leave': leave(player); return;
      case 'tb_start': {
        const room = rooms.get(roomOf.get(player.id));
        if(room && room.host === player.id) start(room);
        return;
      }
      case 'tb_s': case 'tb_ev': {
        const room = rooms.get(roomOf.get(player.id));
        if(!room || room.state !== 'live' || !allowed(player)) return;
        const d = msg.d;
        if(d == null) return;
        const s = JSON.stringify(d);
        if(s.length > 24000) return;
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
        roomOf.set(player.id, room.id);
        toRoom(room, { t:'tb_invader', p: info(player) }, player.id);
        send(player.ws, { t:'tb_inv_go', id: room.id, seed: room.seed, host: room.host, settings: room.settings, roster: room.roster,
          elapsed: room.tmAt ? room.tm * 1000 + (Date.now() - room.tmAt) : Date.now() - room.startedAt, log: room.log, al: room.al, snaps: [...room.snaps.values()], taken: [...room.taken],
          humans: members(room).filter(p => p.id !== player.id).map(info) });
        return;
      }
      case 'tb_claim': {
        // an item on the ground, a chest or an ammo box: the first to claim it gets it
        const room = rooms.get(roomOf.get(player.id));
        const k = typeof msg.k === 'string' ? msg.k.slice(0, 48) : '';
        if(!room || room.state !== 'live' || !k) return;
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
  return { handle, onClose };
};
