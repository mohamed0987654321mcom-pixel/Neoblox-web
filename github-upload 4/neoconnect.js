// neoconnect.js — NeoConnect: direct messages and 1:1 voice / video calls between players.
//
// Everyone online has a contact key: 'u:<account id>' when logged in (chats are saved to
// data/neoconnect.json, and messages sent while they're offline wait for them) or
// 'g:<connection id>' for a guest (their chats only last while that guest is connected).
//
// Calls are plain WebRTC straight between the two browsers. The server only rings the other
// person (every tab they have open), relays the offer / answer / ICE between the two people who
// are actually in the call, and writes "Voice call · 2:31" / "Missed call" lines into the chat.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

module.exports = function neoconnect({ players, accounts, send, DATA_DIR }){
  const FILE = path.join(DATA_DIR, 'neoconnect.json');
  const MAX_TEXT = 1000;          // characters per message
  const KEEP = 300;               // newest messages kept per conversation
  const HISTORY = 150;            // sent when a chat is opened
  const RING_MS = 35000;          // unanswered calls end after this
  const RATE_N = 12, RATE_MS = 10000; // at most 12 messages / call attempts per 10 seconds
  const MAX_SIG = 32000;          // a WebRTC offer/answer/candidate, as JSON

  const convs = new Map();  // conversation id ('a|b', keys sorted) -> { a, b, msgs:[], read:{ key: ts } }
  const byKey = new Map();  // key -> Set of conversation ids
  const faces = new Map();  // account key -> their last avatar look (headshots while they're offline)
  const blocks = new Map(); // key -> Set of keys they blocked
  const calls = new Map();  // call id -> call
  const inCall = new Map(); // player (connection) id -> call id
  let dirty = false;

  const isUser = (k) => typeof k === 'string' && k.startsWith('u:');
  const keyOf = (p) => p.userId ? 'u:' + p.userId : 'g:' + p.id;
  const cidOf = (a, b) => a < b ? a + '|' + b : b + '|' + a;
  const otherOf = (c, k) => c.a === k ? c.b : c.a;
  function index(c){
    const id = cidOf(c.a, c.b);
    for(const k of [c.a, c.b]){ if(!byKey.has(k)) byKey.set(k, new Set()); byKey.get(k).add(id); }
  }

  (function load(){
    try{
      const d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
      (d.convs || []).forEach(c => {
        if(!c || !isUser(c.a) || !isUser(c.b) || !Array.isArray(c.msgs)) return;
        const conv = { a: c.a, b: c.b, msgs: c.msgs.slice(-KEEP), read: c.read || {} };
        convs.set(cidOf(c.a, c.b), conv); index(conv);
      });
      Object.entries(d.faces || {}).forEach(([k, v]) => { if(isUser(k) && v) faces.set(k, v); });
      Object.entries(d.blocks || {}).forEach(([k, v]) => { if(isUser(k) && Array.isArray(v)) blocks.set(k, new Set(v.filter(isUser))); });
    }catch(e){ /* no file yet */ }
  })();
  function save(){
    if(!dirty) return;
    dirty = false;
    const out = {
      convs: [...convs.values()].filter(c => isUser(c.a) && isUser(c.b)),
      faces: Object.fromEntries(faces),
      blocks: Object.fromEntries([...blocks].filter(([k]) => isUser(k)).map(([k, s]) => [k, [...s].filter(isUser)])),
    };
    try{
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(FILE + '.tmp', JSON.stringify(out));
      fs.renameSync(FILE + '.tmp', FILE);
    }catch(e){ console.error('failed to save neoconnect.json', e); dirty = true; }
  }
  setInterval(save, 10000).unref();
  // before accounts.js's own handler, which exits the process
  process.prependListener('SIGTERM', save);
  process.prependListener('SIGINT', save);

  // ---- who's who ----
  function socketsOf(key){
    const out = [];
    for(const p of players.values()) if(keyOf(p) === key) out.push(p);
    return out;
  }
  const sendKey = (key, msg) => socketsOf(key).forEach(p => send(p.ws, msg));
  const sendPid = (pid, msg) => { const p = players.get(pid); if(p) send(p.ws, msg); };
  function exists(key){
    if(typeof key !== 'string') return false;
    if(isUser(key)) return !!accounts.getUser(key.slice(2));
    return key.startsWith('g:') && players.has(key.slice(2));
  }
  function nameOf(key){
    if(isUser(key)){ const u = accounts.getUser(key.slice(2)); return u ? u.username : 'Player'; }
    const p = players.get(key.slice(2)); return p ? p.name : 'Guest';
  }
  function lookOf(a){
    if(!a) return null;
    return { skin: a.skin || null, shirt: a.shirt || null, pants: a.pants || null, accessories: a.accessories || [], face: a.face || null, customSkin: a.customSkin || null };
  }
  function info(key){
    const socks = socketsOf(key);
    const p = socks[0];
    return { key, name: nameOf(key), guest: !isUser(key), online: socks.length > 0, pid: p ? p.id : null, world: p ? p.world : null,
      face: p ? lookOf(p.avatar) : (faces.get(key) || null) };
  }
  const isBlocked = (by, who) => !!(blocks.get(by) && blocks.get(by).has(who));

  function inboxFor(key){
    const list = [];
    for(const id of byKey.get(key) || []){
      const c = convs.get(id);
      if(!c || !c.msgs.length) continue;
      const other = otherOf(c, key);
      const seenAt = c.read[key] || 0;
      let unread = 0;
      for(const m of c.msgs) if(m.from !== key && m.ts > seenAt) unread++;
      list.push(Object.assign(info(other), { last: c.msgs[c.msgs.length - 1], unread, seen: c.read[other] || 0 }));
    }
    list.sort((x, y) => y.last.ts - x.last.ts);
    return list.slice(0, 200);
  }
  function sendInbox(p){
    const me = keyOf(p);
    send(p.ws, { t: 'nc_inbox', me, list: inboxFor(me), blocked: [...(blocks.get(me) || [])] });
  }

  // ---- messages ----
  function addMsg(a, b, m, ref){
    const id = cidOf(a, b);
    let c = convs.get(id);
    if(!c){ c = { a, b, msgs: [], read: {} }; convs.set(id, c); index(c); }
    const last = c.msgs[c.msgs.length - 1];
    m.id = crypto.randomBytes(6).toString('hex');
    m.ts = Math.max(Date.now(), last ? last.ts + 1 : 0);
    c.msgs.push(m);
    if(c.msgs.length > KEEP) c.msgs.splice(0, c.msgs.length - KEEP);
    if(m.kind !== 'call') c.read[m.from] = m.ts; // you've seen what you just wrote
    if(isUser(a) && isUser(b)) dirty = true;
    const to = m.from === a ? b : a;
    sendKey(m.from, { t: 'nc_msg', with: to, contact: info(to), msg: m, ref: ref || null });
    sendKey(to, { t: 'nc_msg', with: m.from, contact: info(m.from), msg: m });
    return m;
  }
  function cleanText(s){
    return String(s == null ? '' : s)
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
      .replace(/\n{4,}/g, '\n\n\n')
      .trim()
      .slice(0, MAX_TEXT);
  }
  function rateOk(p){
    const now = Date.now();
    p.ncTimes = (p.ncTimes || []).filter(t => now - t < RATE_MS);
    if(p.ncTimes.length >= RATE_N) return false;
    p.ncTimes.push(now);
    return true;
  }
  function markRead(me, w){
    const c = convs.get(cidOf(me, w));
    if(!c || !c.msgs.length) return;
    const ts = c.msgs[c.msgs.length - 1].ts;
    if((c.read[me] || 0) >= ts) return;
    c.read[me] = ts;
    if(isUser(me) && isUser(w)) dirty = true;
    sendKey(w, { t: 'nc_seen', with: me, ts });
    sendKey(me, { t: 'nc_read', with: w, ts }); // your other tabs clear their badge too
  }

  // ---- calls ----
  function endCall(call, reason, byPid){
    if(!call || call.done) return;
    call.done = true;
    clearTimeout(call.timer);
    calls.delete(call.id);
    const everyone = [call.caller, call.callee, ...call.ringing].filter(Boolean);
    for(const pid of everyone){
      if(inCall.get(pid) === call.id) inCall.delete(pid);
      if(pid !== byPid) sendPid(pid, { t: 'nc_call_end', id: call.id, reason });
    }
    if(exists(call.callerKey) && exists(call.calleeKey)){
      const m = { from: call.callerKey, kind: 'call', video: call.video };
      if(call.startedAt) m.dur = Math.max(1, Math.round((Date.now() - call.startedAt) / 1000));
      else m.missed = true;
      addMsg(call.callerKey, call.calleeKey, m);
    }
  }
  function leaveCall(p, reason){
    const call = calls.get(inCall.get(p.id));
    if(!call){ inCall.delete(p.id); return; }
    if(call.state === 'ringing' && call.ringing.has(p.id)){
      // one of the callee's tabs said no (or closed) — the call keeps ringing on their others
      call.ringing.delete(p.id); inCall.delete(p.id);
      if(!call.ringing.size) endCall(call, reason === 'declined' ? 'declined' : 'no_answer', p.id);
      return;
    }
    endCall(call, call.state === 'live' ? (reason === 'dropped' ? 'dropped' : 'ended') : 'cancelled', p.id);
  }
  function startCall(p, msg){
    const me = keyOf(p), to = String(msg.to || ''), video = !!msg.video;
    const ref = typeof msg.ref === 'string' ? msg.ref.slice(0, 40) : null;
    const fail = (reason) => send(p.ws, { t: 'nc_call_end', id: null, ref, with: to, reason });
    if(to === me || !exists(to)) return fail('not_found');
    if(isBlocked(to, me) || isBlocked(me, to)) return fail('blocked');
    if(!rateOk(p)) return fail('slow');
    if(inCall.has(p.id)) leaveCall(p, 'hangup');
    const targets = socketsOf(to);
    if(!targets.length) return fail('offline');
    const free = targets.filter(t => !inCall.has(t.id));
    if(!free.length) return fail('busy');
    const call = { id: crypto.randomBytes(8).toString('hex'), callerKey: me, calleeKey: to, caller: p.id, callee: null,
      ringing: new Set(free.map(t => t.id)), video, state: 'ringing', startedAt: 0 };
    calls.set(call.id, call);
    inCall.set(p.id, call.id);
    free.forEach(t => inCall.set(t.id, call.id));
    call.timer = setTimeout(() => endCall(call, 'no_answer'), RING_MS);
    send(p.ws, { t: 'nc_calling', id: call.id, ref, with: to, contact: info(to), video });
    const from = info(me);
    free.forEach(t => send(t.ws, { t: 'nc_ring', id: call.id, with: me, contact: from, video }));
  }

  // ---- the socket messages ----
  function handle(p, msg){
    const me = keyOf(p);
    switch(msg.t){
      case 'nc_inbox': sendInbox(p); break;
      case 'nc_open': {
        const w = String(msg.with || '');
        if(w === me || !exists(w)){ send(p.ws, { t: 'nc_history', with: w, gone: true, msgs: [] }); break; }
        const c = convs.get(cidOf(me, w));
        send(p.ws, { t: 'nc_history', with: w, contact: info(w), msgs: c ? c.msgs.slice(-HISTORY) : [], seen: c ? (c.read[w] || 0) : 0,
          blocked: isBlocked(me, w) });
        markRead(me, w);
        break;
      }
      case 'nc_read': markRead(me, String(msg.with || '')); break;
      case 'nc_send': {
        const to = String(msg.to || ''), text = cleanText(msg.text);
        const ref = typeof msg.ref === 'string' ? msg.ref.slice(0, 40) : null;
        const fail = (reason) => send(p.ws, { t: 'nc_error', ref, with: to, reason });
        if(!text) break;
        if(to === me || !exists(to)) return fail('not_found');
        if(isBlocked(me, to)) return fail('you_blocked');
        if(isBlocked(to, me)) return fail('blocked');
        if(!rateOk(p)) return fail('slow');
        if(p.userId){ const u = accounts.getUser(p.userId); if(u) accounts.noteChat(u); }
        addMsg(me, to, { from: me, text }, ref);
        break;
      }
      case 'nc_typing': {
        const to = String(msg.to || '');
        if(to !== me && exists(to) && !isBlocked(to, me)) sendKey(to, { t: 'nc_typing', from: me });
        break;
      }
      case 'nc_lookup': {
        const name = String(msg.name || '').trim().slice(0, 40);
        const u = accounts.findUser(name);
        const key = u ? 'u:' + u.id : null;
        send(p.ws, { t: 'nc_lookup', name, contact: key && key !== me ? info(key) : null });
        break;
      }
      case 'nc_block': {
        const w = String(msg.with || '');
        if(w === me || !exists(w)) break;
        if(!blocks.has(me)) blocks.set(me, new Set());
        const set = blocks.get(me);
        if(msg.on){ set.add(w); } else set.delete(w);
        if(isUser(me)) dirty = true;
        sendKey(me, { t: 'nc_blocked', with: w, on: !!msg.on });
        // blocking someone also hangs up on them
        if(msg.on){
          for(const call of [...calls.values()]){
            if((call.callerKey === me && call.calleeKey === w) || (call.callerKey === w && call.calleeKey === me)) endCall(call, 'ended');
          }
        }
        break;
      }
      case 'nc_call': startCall(p, msg); break;
      case 'nc_answer': {
        const call = calls.get(String(msg.id || ''));
        if(!call || call.state !== 'ringing' || !call.ringing.has(p.id)){ send(p.ws, { t: 'nc_call_end', id: msg.id || null, reason: 'gone' }); break; }
        clearTimeout(call.timer);
        call.state = 'live'; call.callee = p.id; call.startedAt = Date.now();
        for(const pid of call.ringing){
          if(pid === p.id) continue;
          inCall.delete(pid);
          sendPid(pid, { t: 'nc_call_end', id: call.id, reason: 'elsewhere' });
        }
        call.ringing.clear();
        sendPid(call.caller, { t: 'nc_answered', id: call.id });
        break;
      }
      case 'nc_decline': {
        const call = calls.get(String(msg.id || ''));
        if(call && call.state === 'ringing' && call.ringing.has(p.id)) leaveCall(p, 'declined');
        break;
      }
      case 'nc_hangup': {
        const call = calls.get(String(msg.id || ''));
        if(call && inCall.get(p.id) === call.id) leaveCall(p, 'hangup');
        break;
      }
      case 'nc_sig': {
        const call = calls.get(String(msg.id || ''));
        if(!call || call.state !== 'live' || !msg.data || typeof msg.data !== 'object') break;
        const to = p.id === call.caller ? call.callee : p.id === call.callee ? call.caller : null;
        if(!to) break;
        let size = 0; try{ size = JSON.stringify(msg.data).length; }catch(e){ break; }
        if(size > MAX_SIG) break;
        sendPid(to, { t: 'nc_sig', id: call.id, data: msg.data });
        break;
      }
      default: break;
    }
  }

  // a guest's chats end when they leave (or log in and become someone else)
  function dropGuest(key){
    if(isUser(key)) return;
    for(const id of byKey.get(key) || []){
      const c = convs.get(id);
      if(!c) continue;
      convs.delete(id);
      const other = otherOf(c, key);
      const s = byKey.get(other); if(s){ s.delete(id); if(!s.size) byKey.delete(other); }
    }
    byKey.delete(key);
    blocks.delete(key);
  }

  return {
    keyOf,
    handle,
    // after every 'hello' — prevKey is who this connection was before it (a guest who just logged in, say)
    onHello(p, prevKey){
      const k = keyOf(p);
      if(prevKey && prevKey !== k){
        if(inCall.has(p.id)) leaveCall(p, 'dropped');
        dropGuest(prevKey);
      }
      if(isUser(k) && p.avatar){
        const look = lookOf(p.avatar), was = faces.get(k);
        if(JSON.stringify(look) !== JSON.stringify(was)){ faces.set(k, look); dirty = true; }
      }
      sendInbox(p);
    },
    onClose(p){
      if(inCall.has(p.id)) leaveCall(p, 'dropped');
      const k = keyOf(p);
      if(!isUser(k)) dropGuest(k);
    },
    save,
    _state: () => ({ convs: convs.size, calls: calls.size, inCall: inCall.size }),
  };
};
