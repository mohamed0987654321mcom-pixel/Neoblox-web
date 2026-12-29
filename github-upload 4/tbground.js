// tbground.js — THUNDER BATTLEGROUNDS on the server: the endless war (public/rbx/tb-bg-war.js), kept going,
// connected to the players' sockets, and saved. There's no limit on how many people may join.
//
//  - It starts in the server's own thread and costs next to nothing while nobody is playing. When it gets
//    busy it starts more threads by itself (one for every ~250 players, up to TB_BG_THREADS, or one less
//    than the machine's processors) and new regions of the world are run there. The game code is the same
//    in both: regions only ever talk in messages, so another machine could run them the same way.
//  - Players send where they are 15 times a second in a small binary message (38 bytes); everything else
//    is JSON. What comes back is only what's near them (tb-bg-war.js: area of interest).
//  - Saved every minute in data/bg_war.json: the score of the war so far.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const RBX = path.join(__dirname, 'public', 'rbx');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

// the same weapons as the game's (tb-items.js is written for the page: read here for its tables only)
function items(){ const c = { window: {}, Math }; vm.createContext(c); vm.runInContext(fs.readFileSync(path.join(RBX, 'tb-items.js'), 'utf8'), c); const I = c.window.NeoTB.Items; return { WEAPONS: I.WEAPONS, CONS: I.CONS, AMMO: I.AMMO }; }
const gen = ()=>{ const G = require(path.join(RBX, 'tb-bg-gen.js')); G.TILE_CACHE = 6000; G.SQ_CACHE = 12000; return G; };
const clock = ()=> Number(process.hrtime.bigint()) / 1e6;

if(!isMainThread && workerData && workerData.bg){
  // ---- a thread that runs some of the world's regions: messages in, messages out, a batch at a time
  const War = require(path.join(RBX, 'tb-bg-war.js')), G = gen(), env = { gen: G, items: items(), clock }, regions = new Map(); let out = [], move = [];
  const from = (key)=> (m)=>{ if(m.k === 'send' && m.b) move.push(m.b.buffer); out.push([key, m]); };
  const flush = ()=>{ if(!out.length) return; const o = out, t = move; out = []; move = []; parentPort.postMessage(o, t); };
  parentPort.on('message', (list)=>{
    for(const m of list){
      try{
        if(m.k === 'open'){ if(!regions.has(m.key)) regions.set(m.key, War.Region(m.key, env, from(m.key))); }
        else if(m.k === 'close') regions.delete(m.key);
        else if(m.k === 'tick'){ for(const R of regions.values()) R.step(m.now, m.dt); }
        else { const R = regions.get(m.to); if(R) R.on(m); }
      }catch(e){ parentPort.postMessage([['', { k: 'error', text: String(e && e.stack || e).slice(0, 800) }]]); }
    }
    flush();
  });
} else module.exports = function({ players, send, onCheat, partyOf, DATA_DIR }){
  let War = null; try{ War = require(path.join(RBX, 'tb-bg-war.js')); }catch(e){ console.error('Thunder Battlegrounds is off:', String(e.message).split('\n')[0]); return { binary(){}, handle(){}, onClose(){}, info: ()=> ({ players: 0 }) }; }
  const FILE = path.join(DATA_DIR, 'bg_war.json'), MAX = process.env.TB_BG_THREADS !== undefined ? Math.max(0, +process.env.TB_BG_THREADS | 0) : Math.max(0, Math.min(8, os.cpus().length - 1)), PER = +process.env.TB_BG_PER_THREAD || 250;
  let H = null, timer = null, saved = null, threads = [], slow = 0; const sock = new Map();   // number in the war → player
  try{ saved = JSON.parse(fs.readFileSync(FILE, 'utf8')); }catch(e){}
  const now = ()=> Date.now();
  function out(id, d){ const p = sock.get(id); if(!p || p.ws.readyState !== p.ws.OPEN) return; // (somebody whose connection can't keep up misses a few updates, instead of falling further and further behind)
    if(typeof d !== 'string' && p.ws.bufferedAmount > 400000) return; try{ p.ws.send(d); }catch(e){} }
  function boot(){
    if(H) return; H = War.Hub({ gen: gen(), items: items(), clock, saved, send: out, onCheat: (q, what, d)=>{ const p = sock.get(q.id); if(p && onCheat) onCheat(p, 'bg_' + what, d); } }); H.tick(now());   // (the fronts are there for the very first player)
  }
  function thread(){
    const w = new Worker(__filename, { workerData: { bg: true }, resourceLimits: { maxOldGenerationSizeMb: 768 } }); let q = [];
    const s = { load: 0, post: (m)=>{ q.push(m); if(m.k === 'tick' || q.length > 400) s.flush(); }, flush: ()=>{ if(q.length){ const a = q; q = []; w.postMessage(a); } } };
    w.on('message', (list)=>{ for(const [key, m] of list) if(m.k === 'error') console.error('battlegrounds thread:', m.text); else H.from(key, m); }); w.on('error', (e)=> console.error('battlegrounds thread stopped:', e && e.message)); w.unref(); threads.push(w); H.addShard(s);
    console.log('Battlegrounds: thread ' + threads.length + ' started (' + H.players.size + ' players)');
  }
  // 15 times a second while anybody's in; once every two seconds otherwise (the war goes on, in numbers)
  function loop(){
    const t = now(), busy = H.players.size > 0; const a = clock(); try{ H.tick(t); }catch(e){ console.error('battlegrounds tick', e); } const ms = clock() - a; slow = slow * 0.98 + ms * 0.02;
    if(threads.length < MAX && (H.players.size > PER * (threads.length + 1) || slow > 24)){ thread(); slow = 0; }
    timer = setTimeout(loop, busy ? Math.max(1, War.TICK - (now() - t)) : 2000); if(timer.unref) timer.unref();
  }
  const wake = ()=>{ if(timer){ clearTimeout(timer); } timer = setTimeout(loop, 1); };
  function save(){ if(!H) return; try{ fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(H.export())); fs.renameSync(FILE + '.tmp', FILE); }catch(e){} }
  setInterval(()=>{ if(H && H.players.size) save(); }, 60000).unref();
  function leave(p){ if(!p.bg) return; H.leave(p.bg); sock.delete(p.bg); p.bg = null; if(!H.players.size) save(); }
  function allowed(p){ const t = now(); if(!p.bgWin || t - p.bgWin > 1000){ p.bgWin = t; p.bgN = 0; } return ++p.bgN <= 70; }
  return {
    // small binary messages: where a player is
    binary(p, raw){ if(!p.bg || !H || raw.length !== 38 || raw[0] !== War.MAGIC || raw[1] !== 1 || !allowed(p)) return; H.state(p.bg, new Uint8Array(raw)); },
    handle(p, m){
      switch(m.t){
        case 'tb_bg_join': { if(p.bg) leave(p); boot(); const pt = partyOf ? partyOf(p) : null, first = !H.players.size;
          H.join({ name: p.name, avatar: p.avatar, party: pt ? pt.leader : null }, (n)=>{ p.bg = n; sock.set(n, p); }); if(first) wake(); return; }
        case 'tb_bg_leave': leave(p); return;
        case 'tb_bg_deploy': if(p.bg && allowed(p)) H.deploy(p.bg, { x: m.x, z: m.z, front: typeof m.front === 'string' ? m.front.slice(0, 40) : null, mate: Number.isInteger(m.mate) ? m.mate : null, kit: String(m.kit || '').slice(0, 12) }); return;
        case 'tb_bg_act': if(p.bg && allowed(p)) H.act(p.bg, m.e); return;
        case 'tb_bg_look': if(p.bg) H.look(p.bg, m.on); return;
      }
    },
    onClose: leave, save,
    info: ()=> H ? Object.assign(H.info(), { threads: threads.length, tickMs: Math.round(slow * 10) / 10 }) : { players: 0, asleep: true },
    _hub: ()=> H,
  };
};
