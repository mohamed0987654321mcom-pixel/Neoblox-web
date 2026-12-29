// rbx/tb-bg.js — THUNDER BATTLEGROUNDS (NeoTB.BG): an endless war on a world bigger than Asia. No timer,
// no rounds, no storm circle, no winner, no player limit: drop in, fight, leave; it carries on.
//
//  - It opens on the Warfront Map: the whole world, live, from 9,000 km down to a street. INSTANT DROP
//    puts you where the fight is; or pick a front, a squadmate, or any spot on the map.
//  - You come down in a drop pod from 820 m. Eliminated? The map opens and you can drop again in 3 seconds.
//  - You play with tb.js's own player, weapons, building and HUD. This file is what's different:
//    the war's messages (who's near you, hits, loot), the pod, the map, sectors, and the F3 telemetry.
//  - The world is TBGen, the war TBWar (on the server; here in the page if there's no connection),
//    the land TB.BGView, the sky TB.BGSky.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {}, G = window.TBGen, War = window.TBWar; if(!G || !War || !TB.BGView || !TB.BGSky) return;
  const BG = TB.BG = {}, V3 = THREE.Vector3, W = TB.World, I = TB.Items, F = War.FACTIONS, WK = Object.keys(I.WEAPONS), CK = Object.keys(I.CONS), TAU = Math.PI * 2;
  const NAMEKEY = {}; WK.forEach(k=> NAMEKEY[I.WEAPONS[k].name] = k);
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v, lerp = (a, b, t)=> a + (b - a) * t, r2 = (v)=> Math.round(v * 100) / 100, km = (v)=> (v / 1000).toLocaleString('en-US', { maximumFractionDigits: 0 });
  let K = null, C = null, S = null;                      // tb.js's toolbox · this visit to the war · tb.js's state

  // ------------------------------------------------------------------ Thunder Battle's World, swapped for this one while you're here (and back)
  let saved = null; const OBJ = [];
  function useWorld(on){
    if(on && !saved){
      saved = {}; const N = { height: (x, z)=> G.heightQ(x, z), onLand: (x, z)=> G.heightQ(x, z) > G.SEA + 0.35, inside: ()=> 100, countryAt: ()=> null, roadDist: (x, z)=>{ const r = G.road(x, z); return r ? Math.abs(r[0]) : 99; }, poiAt: ()=> null, normalY: (x, z)=> G.normalY(x, z), randomLand: ()=> ({ x: 0, z: 0 }), WORLD_R: 6400000, COUNTRIES: [], POIS: [], cars: [], trees: [], rocks: [], pieces: [], chestSpots: [], lootSpots: [], ammoSpots: [] };
      Object.keys(N).forEach(k=>{ saved[k] = W[k]; W[k] = N[k]; });
    } else if(!on && saved){ Object.assign(W, saved); saved = null; }
  }
  BG.active = ()=> !!C;

  // ------------------------------------------------------------------ what's solid here: buildings, cover, trees, rocks (the shape the game expects of its obstacles)
  const solidOf = (h)=> h.box ? { kind: 'box', mat: h.box[6] || 'brick', per: 6, hp: Infinity, x: (h.box[0] + h.box[3]) / 2, y: h.box[1], z: (h.box[2] + h.box[5]) / 2, r: 1 } : { kind: h.post[7] && h.post[5] ? 'tree' : 'rock', mat: h.post[7] && h.post[7].length === 6 ? 'wood' : h.post[7] ? 'brick' : 'metal', per: 7, hp: Infinity, x: h.post[0], y: h.post[3], z: h.post[1], r: h.post[2] };
  const solids = ()=>({ list: [], near: ()=> OBJ, groundAt: (x, z, feet, step, rad)=> G.standAt(x, z, feet, step, rad, false), pushOut: (p, rad, feet)=>{ G.pushOut(p, rad, feet, feet + 2.06, false); }, raycast: (o, d, far)=>{ const h = G.ray(o.x, o.y, o.z, d.x, d.y, d.z, far, false); return h ? { obj: solidOf(h), dist: h.d, point: new V3(o.x + d.x * h.d, o.y + d.y * h.d, o.z + d.z * h.d) } : null; }, damage: ()=> false, update: ()=>{} });

  // ------------------------------------------------------------------ the shared light and haze, put on anything the game makes (people, guns, loot)
  const skins = new WeakMap();
  function skinOf(m){
    if(!m || m.userData.bg || !(m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshBasicMaterial)) return m; let c = skins.get(m); if(c) return c;
    c = m.clone(); const old = m.onBeforeCompile && m.onBeforeCompile.toString().length > 30 ? m.onBeforeCompile : null; if(old) c.onBeforeCompile = old; c.userData = Object.assign({}, m.userData, { bg: true }); if('envMapIntensity' in c) c.envMapIntensity = Math.min(0.6, c.envMapIntensity); if(c.emissive && c.emissiveIntensity) c.emissiveIntensity *= 0.7;
    TB.BGSky.patch(c, { key: 'x' + (old ? old.toString().length : 0) }); skins.set(m, c); return c;
  }
  const dress = (o)=>{ if(o) o.traverse(n=>{ if(n.isMesh && n.material) n.material = Array.isArray(n.material) ? n.material.map(skinOf) : skinOf(n.material); }); return o; };

  // ================================================================== joining and leaving
  BG.start = function(kit){
    K = kit; S = K.S; useWorld(true); const el = S.el, high = S.gfx === 'high', B = TB.Build, sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(78, innerWidth / innerHeight, 0.12, 3000), rng = G.rng(Date.now() >>> 0);
    sc.fog = new THREE.FogExp2(0x9fb4cc, 0.00006); const R = S.renderer;
    C = { id: 0, f: 0, sq: 0, ents: new Map(), feed: null, squad: [], online: false, hub: null, off: 0, view: null, sky: null, t: 0, out: [], sendT: 0, frames: 0, fps: 60, fpsT: 0, me: [0, 0, 0], score: 0, bank: { kills: 0, dmg: 0, built: 0, heals: 0, t: 0 }, tel: K.ls.get('tb_bg_tel', '1') === '1', kit: K.ls.get('tb_bg_kit', 'assault'), wait: new Map(), smoke: [], booms: [], dead: null, places: new Map(), rng };
    if(!War.KITS[C.kit]) C.kit = 'assault';
    const V = C.view = TB.BGView.create(R, sc, { gfx: S.gfx, onPlace: place }), Sk = C.sky = V.sky = TB.BGSky.create(R, sc, { gfx: S.gfx, onThunder: (d)=>{ if(!S.paused || C.online) K.Audio.thunder(d); } });
    const flashL = new THREE.PointLight(0xffd59a, 0, 16, 2); flashL.layers.enable(1); sc.add(flashL);
    S.scene = sc; S.camera = cam; S.sun = Sk.sun;
    const M = S.M = { t: 0, r: rng, phase: 'war', chars: [], pickups: [], chests: [], boxes: [], rockets: [], fx: null, tracers: [], feed: [], alive: 0, place: 0, ended: false, kills: 0, later: [], ult: false, real: true, duo: false, arena: false, phases: null, flashL, sky: new THREE.Group(), sea: null, terrain: new THREE.Group(), nature: new THREE.Group(), plus: K.plusOwned(), ticket: null, reward: null, botLevel: 'normal', stormR: rng, pseq: 0, pick: new Map(), recorded: true,
      net: { host: false, hostId: null, ids: new Map(), claims: new Map(), out: [], sendT: 0, seq: 0, goAt: performance.now() }, storm: { idx: -1, cx: 0, cz: 0, r: 1e9, from: { cx: 0, cz: 0, r: 1e9 }, next: null, dmg: 0 }, bus: { mesh: { visible: false, position: new V3(), userData: {} }, t: 0 }, bg: MODE };
    M.sky.add(new THREE.Group());
    M.sys = B.create(sc, { real: true, caps: { wall: 2600, door: 320, window: 2200, floor: 2800, ramp: 800, cone: 300 }, onDestroy: (p)=>{ const at = new V3((p.i + 0.5) * 6, p.j * 4.5 + 2.2, (p.k + 0.5) * 6); if(at.distanceTo(cam.position) < 260){ M.fx.emit('break', at, 1, p.mat === 'wood' ? 0xb07a43 : p.mat === 'brick' ? 0xb85a40 : 0x8fa3b5); K.Audio.breakPiece(p.mat, at); } } });
    Object.keys(M.sys.meshes).forEach(k=>{ const m = M.sys.meshes[k].mesh; m.material = skinOf(m.material); if(m.material.envMapIntensity > 0.5) m.material.envMapIntensity = 0.5; });
    M.objs = solids(); M.ghost = B.ghost(sc); M.fx = K.makeFx(sc);
    const me = M.me = K.makeChar('me', (K.acct() && K.acct().username) || (typeof Profile !== 'undefined' ? Profile.name : 'You'), false, rng); M.chars.push(me); me.alive = false; me.state = 'dead'; me.team = 0; me.rig.group.visible = false; dress(me.rig.group); dress(me.pick);
    S.build = { on: false, piece: 'wall', mat: 'wood', last: null, cd: 0 }; S.ads = false; S.mapOn = false; S.celebrate = 0; S.spectate = null; S.paused = false; S.camTarget = null; S.lock = null; S.flash = 0; S.stormK = 0; S.shake = 0; S.fpK = 0; S.country = null; S.countryT = 0; S.yaw = 0; S.pitch = -0.2;
    M.api = K.botApi(); K.$('#tbFeed').innerHTML = ''; K.$('#tbDmgs').innerHTML = ''; K.clearDmgs(); K.$('#tbMsg').className = 'tb-msg'; K.$('#tbSpec').hidden = true; K.$('#tbTouch').hidden = !S.touch; K.$('#tbBus').hidden = true;
    if(high && !S.post) S.post = TB.Real.post(R);
    crowdMake(sc); hudMake(el); el.classList.add('bgon'); S.mode = 'match'; K.$('#tbHud').hidden = false; S.mini = document.createElement('canvas'); K.renderPlusChip(); K.renderPauseAssist(); K.hotbarDirty(); K.resize(); K.endLaunch();
    // somewhere to look down on while you choose: moved to the hottest front as soon as we hear where that is
    C.back = { x: -572000, z: 1018000 }; C.orbit = 0; mapOpen(true); say('Joining the war…'); connect();
  };
  function connect(){
    const net = typeof Net !== 'undefined' && Net.connected && typeof netSend === 'function'; C.joinAt = performance.now();
    if(net){ C.online = true; C.asked = performance.now(); netSend({ t: 'tb_bg_join' }); } else local();
  }
  // no server: the same war, run right here (soldiers, but no other people)
  function local(){
    C.online = false; C.ht = Date.now(); C.off = C.ht - performance.now(); C.acc = 0; const box = C.box = [];
    C.hub = War.Hub({ gen: G, items: I, send: (id, d)=>{ box.push(d); } }); C.hub.tick(C.ht); C.hub.join({ name: S.M.me.name, avatar: null }); drainLocal(); toastLater('📴 No connection to the Neoblox server: this war is just you and the soldiers until it\'s back');
  }
  const toastLater = (t)=> setTimeout(()=>{ if(C) K.pushFeed(t, true); }, 600);
  function drainLocal(){ const b = C.box; for(let n = 0; n < b.length; n++){ const d = b[n]; if(typeof d === 'string') BG.onMsg(JSON.parse(d), true); else BG.onBin(d.buffer, true); } b.length = 0; }
  const act = (e)=>{ C.out.push(e); };
  const tellHub = (m)=>{ if(C.hub){ const h = C.hub, id = C.id; if(m.t === 'tb_bg_deploy') h.deploy(id, m); else if(m.t === 'tb_bg_act') h.act(id, m.e); else if(m.t === 'tb_bg_look') h.look(id, m.on); } else if(typeof netSend === 'function') netSend(m); };
  function stop(){
    if(!C) return; bank(); if(C.online && typeof netSend === 'function') netSend({ t: 'tb_bg_leave' }); K.Audio.rain(0); K.Audio.pod(false);
    C.map && C.map.remove(); C.hudEl && C.hudEl.remove(); C.telEl && C.telEl.remove(); C.telB && C.telB.remove(); S.el.classList.remove('bgon', 'bgdead'); C.view.dispose(); C.sky.dispose(); useWorld(false); S.mapOn = false; S.sun = null; C = null;
  }
  // kills and the rest count toward your level and quests: put in the bank every time you go down, and when you leave
  function bank(){ const M = S.M, me = M.me, b = C.bank, n = { kills: M.kills, dmg: me.dmgDealt || 0, built: me.built || 0, heals: M.myHeals || 0, t: M.t }; if(n.kills === b.kills && n.dmg === b.dmg) return; try{ const r = K.PG().match({ ended: 0, endedXp: 0, kills: n.kills - b.kills, place: 24, won: false, left: true, dmg: n.dmg - b.dmg, chests: 0, builds: n.built - b.built, heals: n.heals - b.heals, alive: n.t - b.t, ult: false, online: C.online }); if(r && r.xp) C.xp = (C.xp || 0) + r.xp; }catch(e){} C.bank = n; }

  // ================================================================== messages from the war
  BG.onMsg = function(m, mine){
    if(!C || (!mine && !C.online)) return; C.heard = performance.now();
    if(m.t === 'tb_bgw'){ C.id = m.id; C.f = m.f; C.sq = m.sq; S.M.me.team = m.f; S.M.me.netId = m.id; C.off = m.now - performance.now(); S.el.style.setProperty('--bgme', F[m.f].color); S.el.style.setProperty('--bgfoe', F[1 - m.f].color); if(C.map) C.map.classList.toggle('ember', m.f === 1); feed(m.map.shared, m.map.squad); K.$('#tbLoading').hidden = true; say(''); tellHub({ t: 'tb_bg_look', on: true }); return; }
    if(m.t === 'tb_bgm'){ clockTo(m.now); C.me = m.me; feed(m.m, m.squad); return; }
    if(m.t === 'tb_bg') for(const e of m.e){ try{ EV[e[0]] && EV[e[0]](e); }catch(err){ if(!C.errd){ C.errd = true; console.error(err); } } }
  };
  const clockTo = (now)=>{ const o = now - performance.now(); C.off = Math.abs(o - C.off) > 1500 ? o : C.off + (o - C.off) * 0.1; };
  const T = ()=> performance.now() + C.off;                 // the war's clock, in ms
  function feed(m, squad){ const first = !C.feed; C.feed = m; C.squad = squad || []; S.M.alive = m.n[0] + m.n[1]; if(first){ const f = m.fronts.slice().sort((a, b)=> b[10] - a[10] || Math.abs(a[6] - a[7]) - Math.abs(b[6] - b[7]))[0]; if(f && !S.M.me.alive){ C.back = { x: f[3], z: f[4] }; C.sel = null; } } if(C.map && !C.map.hidden) mapSide(); }
  // the binary part: where everyone near you is
  BG.onBin = function(buf, mine){
    if(!C || (!mine && !C.online) || buf.byteLength < 17) return; const d = new DataView(buf), b = new Uint8Array(buf); if(b[0] !== War.MAGIC || b[1] !== 1) return; C.heard = performance.now(); clockTo(d.getFloat64(2, true)); const me = S.M.me;
    if(me.alive && b[12] !== 4 && performance.now() - (C.healT || 0) > 700){ me.hp = b[10]; me.sh = b[11]; } const n = d.getUint16(13, true); C.around = d.getUint16(15, true); C.recs = (C.recs || 0) + n;
    for(let q = 0, o = 17; q < n; q++, o += War.REC){
      const ch = C.ents.get(d.getUint32(o, true)); if(!ch) continue; const x = d.getFloat64(o + 5, true), y = d.getFloat32(o + 13, true), z = d.getFloat64(o + 17, true), st = War.ST[b[o + 35]], was = ch.state; if(ch.gone) continue;
      ch.netT.set(x, y, z); ch.vel.set(d.getInt16(o + 25, true) / 100, d.getInt16(o + 27, true) / 100, d.getInt16(o + 29, true) / 100); ch.yaw = d.getUint16(o + 31, true) / 10430; ch.pitch = d.getInt16(o + 33, true) / 20000; if(!ch.seen || ch.pos.distanceTo(ch.netT) > 14){ ch.pos.copy(ch.netT); ch.seen = true; }
      if(st !== was){ ch.state = st; if(was === 'pod' && st === 'ground') podLands(ch.netT.clone(), false); if(ch.glider) ch.glider.visible = st === 'glide'; if(ch.rig && st === 'ground') ch.rig.group.rotation.x = 0; }
      const w = b[o + 37], rr = b[o + 38], hk = w + ':' + rr; if(hk !== ch.heldK){ ch.heldK = hk; if(!w){ ch.slots[0] = null; ch.sel = 0; } else if(w <= WK.length){ ch.slots[0] = { kind: 'weapon', w: WK[w - 1], r: rr, mag: 1 }; ch.sel = 1; } else { ch.slots[0] = CK[w - 21] ? { kind: 'cons', c: CK[w - 21], n: 1 } : null; ch.sel = 1; } }
      ch.hp = b[o + 39]; ch.sh = b[o + 40]; const fl = b[o + 36]; ch.onGround = !!(fl & 1); ch.reload = fl & 2 ? (ch.reload || { fake: true }) : null; ch.using = fl & 4 ? (ch.using || { fake: true }) : null; ch.netBuild = !!(fl & 8); if((fl & 16) && ch.swing <= 0) ch.swing = 0.52; ch.swim = !!(fl & 32); ch.speed = Math.hypot(ch.vel.x, ch.vel.z);
    }
  };
  const nm = (id, n)=> id === C.id ? 'You' : K.esc(n);
  let shotN = 0, shotT = 0;
  const EV = {
    in(e){ if(e[1] === C.id || C.ents.has(e[1])) return; const ch = { id: 'n' + e[1], netId: e[1], name: e[2], team: e[3], isBot: !!e[4], human: !e[4], av: e[5], sq: e[6], puppet: true, alive: true, state: 'ground', rig: null, pick: null, glider: null, gun: null, gunKey: '', pos: new V3(), vel: new V3(), netT: new V3(), yaw: 0, pitch: 0, onGround: true, hp: 100, sh: 0, slots: [null, null, null, null, null], sel: 0, ammo: {}, mats: {}, fireCd: 0, reload: null, bloom: 0, using: null, kills: 0, dmgDealt: 0, swing: 0, speed: 0, fallTop: 0, hurtT: -9, aimPt: new V3(), ph: Math.random() * 6 }; C.ents.set(e[1], ch); S.M.chars.push(ch); S.M.net.ids.set(e[1], ch); },
    out(e){ gone(e[1]); },
    die(e){
      const [, id, by, byName, name, how, head, f] = e, ch = C.ents.get(id), M = S.M; if(id === C.id) return; if(ch){ const at = ch.pos.clone().add(new V3(0, 1, 0)); if(at.distanceTo(S.camera.position) < 320){ M.fx.emit('despawn', at, 1); K.Audio.despawn(ch.pos); } gone(id); }
      if(by === C.id){ M.kills++; M.me.kills++; C.streak = (C.streak || 0) + 1; K.message(C.streak >= 5 && C.streak % 5 === 0 ? C.streak + ' STREAK' : 'ELIMINATED', name, 2, 'elim'); K.hitMarker(true); K.Audio.elim(); pts((ch && ch.human ? 100 : 40) + (head ? 20 : 0), head ? 'HEADSHOT' : ''); }
      const mate = C.squad.some(q=> q[0] === by || q[0] === id); if(by === C.id || mate || (ch && ch.human) || (M.t - (C.feedT || -9) > 1.6)){ C.feedT = M.t; K.pushFeed(by ? `<b style="color:${F[1 - f].color}">${nm(by, byName)}</b> eliminated <b style="color:${F[f].color}">${K.esc(name)}</b> <i>${K.esc(how)}</i>` : `<b style="color:${F[f].color}">${K.esc(name)}</b> ${how === 'fall' ? 'fell' : 'is down'}`, by === C.id); }
    },
    dead(e){ const M = S.M, me = M.me; if(!me.alive) return; me.alive = false; me.state = 'dead'; me.hp = 0; M.fx.emit('despawn', me.pos.clone().add(new V3(0, 1, 0)), 1); K.Audio.despawn(me.pos); me.rig.group.visible = false; if(me.gun) me.gun.visible = false; me.pick.visible = false; me.glider.visible = false; me.using = me.reload = null; K.setBuild(false); M.ghost.show(null); S.mouse.l = S.mouse.r = false; S.scoped = false; K.$('#tbScope').hidden = true; K.Audio.pod(false); podGone(); C.streak = 0; bank(); C.dead = { by: e[1], how: e[2], d: e[3], at: performance.now() }; C.back = { x: me.pos.x, z: me.pos.z }; S.el.classList.add('bgdead'); banner(e[1] ? 'ELIMINATED BY ' + e[1].toUpperCase() : 'YOU FELL', e[1] ? `${e[2]} · ${e[3]} m` : 'Mind the edge', 2.2); setTimeout(()=>{ if(C && !S.M.me.alive && C.dead) mapOpen(true); }, S.manual ? 0 : 1300); },
    drop(e){ dropIn(e); }, nodrop(){ say('That spot isn\'t reachable: pick another'); C.asking = false; },
    sh(e){
      const ch = C.ents.get(e[1]), a = new V3(e[4], e[5], e[6]), p = e[7], def = I.WEAPONS[e[2]]; if(!def) return; if(ch && ch.rig && ch.gun && ch.gun.visible){ ch.gun.updateMatrixWorld(); a.set(0, 0.05, 0.75).applyMatrix4(ch.gun.matrixWorld); }
      const d = a.distanceTo(S.camera.position); if(d > 520) return; for(let n = 0; n + 2 < p.length; n += 3) K.tracer(a, new V3(p[n], p[n + 1], p[n + 2]), e[3]); if(d < 230) K.M_fx('flash', a); const now = performance.now(); if(now - shotT > 110){ shotT = now; shotN = 0; } if(++shotN < 7) K.Audio.shot(e[2], a, false); if(ch){ ch.fireCd = 0.1; ch.shotAt = S.M.t; }
      // one that went right past your head
      if(p.length >= 3 && ch && ch.team !== C.f){ const o = S.camera.position, dx = p[0] - a.x, dy = p[1] - a.y, dz = p[2] - a.z, l = dx * dx + dy * dy + dz * dz, t = clamp(((o.x - a.x) * dx + (o.y - a.y) * dy + (o.z - a.z) * dz) / l, 0, 1), m = Math.hypot(a.x + dx * t - o.x, a.y + dy * t - o.y, a.z + dz * t - o.z); if(m < 1.6 && t > 0.05) S.shake = Math.max(S.shake || 0, 0.16); }
    },
    rk(e){ const ch = C.ents.get(e[1]); if(!ch) return; const w = e[9], def = I.WEAPONS[w]; if(!def) return; const a = new V3(e[3], e[4], e[5]); K.fireRocket(ch, a, new V3(e[6], e[7], e[8]).normalize(), def, { r: e[2] | 0 }, w); K.Audio.shot(w, a, false); },
    hurt(e){ if(!S.M.me.alive) return; K.hurtFlash(e[2] ? 'shield' : 'hp'); if(e[3]){ C.hurtA = { x: e[4], z: e[5], t: 1 }; } S.shake = Math.max(S.shake || 0, 0.1 + e[1] / 300); },
    pk(e){ if(S.M.pick.has(e[1])) return; const p = K.addPickup(e[2], new V3(e[3], e[4], e[5]), e[6] || e[7] || e[8] ? new V3(e[6], e[7], e[8]) : null, e[1]); dress(p.mesh); },
    px(e){ const p = S.M.pick.get(e[1]); if(p) K.removePickup(p); },
    no(e){ const p = S.M.pick.get(e[1]); C.wait.delete(e[1]); if(p) K.removePickup(p); },
    got(e){
      const w = C.wait.get(e[1]); if(!w) return; C.wait.delete(e[1]); const me = S.M.me; if(S.M.pick.has(e[1])) K.removePickup(S.M.pick.get(e[1])); let left = K.give(me, w.it);
      if(left && w.swap && me.sel > 0){ const o = me.slots[me.sel - 1]; me.slots[me.sel - 1] = Object.assign({}, w.it); left = null; me.reload = null; if(o) act(['put', o]); } if(left) act(['put', left]); K.Audio.pickup(); K.hotbarDirty();
    },
    sup(e){ if(S.M.chests.some(c=> c.sid === e[1])) return; const m = crateMesh(); m.position.set(e[2], e[4] + e[5] * 13, e[3]); S.scene.add(m); S.M.chests.push({ sid: e[1], pos: new V3(e[2], e[3], e[4]), mesh: m, open: false, pending: e[5] > 0, good: true, t: 0, left: e[5], g: e[3] }); const c = S.M.chests[S.M.chests.length - 1]; m.position.set(e[2], e[3] + e[5] * 13, e[4]); if(e[5] > 5 && c.pos.distanceTo(S.M.me.pos) < 420) K.pushFeed('📦 Supply drop inbound', true); },
    opn(e){ const c = S.M.chests.find(q=> q.sid === e[1]); if(!c) return; c.open = true; c.t = 0; c.mesh.userData.glow.visible = false; if(c.pos.distanceTo(S.camera.position) < 60) K.Audio.chestOpen(); setTimeout(()=>{ if(!C) return; const n = S.M.chests.indexOf(c); if(n >= 0) S.M.chests.splice(n, 1); S.scene.remove(c.mesh); }, e[2] ? 6000 : 0); },
    bd(e){ const s = e[1], sys = S.M.sys; if(!sys.pieces.has(sys.keyOf(s))){ sys.add(s, !e[3], 'net'); if(!e[3]) K.Audio.build(s.mat, new V3((s.i + 0.5) * 6, s.j * 4.5 + 1, (s.k + 0.5) * 6), false); } },
    pd(e){ const p = S.M.sys.pieces.get(e[1]); if(p) S.M.sys.damage(p, e[2]); }, bk(e){ C.broken = C.broken || new Set(); C.broken.add(e[1]); const p = S.M.sys.pieces.get(e[1]); if(p) S.M.sys.remove(p); }, mend(e){ if(C.broken) C.broken.delete(e[1]); },
    cap(e){ const mine = e[2] === C.f; if(e[2] < 0){ K.pushFeed(`◇ Sector ${K.esc(e[1])} is contested`, false); return; } banner(`${mine ? 'WE' : 'THEY'} TOOK SECTOR ${e[1]}`, e[3], 2.2, mine ? 'good' : 'bad'); K.Audio.sector(mine); },
    won(e){ const mine = e[2] === C.f; banner(mine ? 'FRONT WON' : 'FRONT LOST', `${e[1]} · the war moves on`, 4, mine ? 'good' : 'bad'); K.Audio.sector(mine); }, move(e){ K.message('NEW FRONT: ' + e[1], `${km(Math.hypot(e[2] - S.M.me.pos.x, e[3] - S.M.me.pos.z) * 1000) / 1000 | 0} km away · M: map`, 5, 'banner'); C.goTo = { x: e[2], z: e[3], n: e[1] }; },
    new(e){ banner('CONTACT', `${e[1]} · ${e[2]} m ahead`, 3); }, pts(e){ pts(e[1], e[2]); },
    fix(e){ const me = S.M.me; me.pos.set(e[1], e[2], e[3]); me.vel.set(0, 0, 0); C.fixes = (C.fixes || 0) + 1; },
  };
  function gone(id){ const ch = C.ents.get(id); if(!ch) return; C.ents.delete(id); ch.gone = true; ch.alive = false; undress(ch, true); S.M.net.ids.delete(id); const a = S.M.chars, n = a.indexOf(ch); if(n >= 0) a.splice(n, 1); }
  const banner = (a, b, s, c)=>{ K.message(a, b, s, 'banner' + (c ? ' ' + c : '')); };
  function pts(n, why){ C.score += n; const el = C.hudEl.querySelector('.pts'), d = document.createElement('div'); d.innerHTML = `<b>+${n}</b>${why ? ' ' + K.esc(why) : ''}`; el.appendChild(d); while(el.children.length > 4) el.firstChild.remove(); setTimeout(()=> d.remove(), 2200); }

  // ================================================================== everyone else: real figures close to you, a crowd further off
  const RIGS = ()=> S.gfx === 'high' ? 18 : 8; const spare = [[], []];
  function soldierRig(f){
    const q = spare[f].pop(); if(q) return q; const tones = typeof SKIN_TONES !== 'undefined' ? SKIN_TONES : ['#f0c08a', '#8d5a3a'], rig = buildAvatar({ skin: tones[Math.random() * tones.length | 0], shirt: f ? '#5a3524' : '#24405a', pants: '#24272d', accessories: [], face: null }); rig.group.rotation.order = 'YXZ';
    // a helmet, a vest and a band in their side's colour
    const box = (w, h, d, c, x, y, z, e)=>{ const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, emissive: e || 0, emissiveIntensity: 0.6 })); m.position.set(x, y, z); return m; }, col = F[f].hex, bb = new THREE.Box3().setFromObject(rig.headPivot || rig.group), H = rig.headPivot;
    if(H){ H.updateWorldMatrix(true, false); const c = new V3(), s = new V3(); bb.getCenter(c); bb.getSize(s); H.worldToLocal(c); const h = new THREE.Mesh(new THREE.SphereGeometry(Math.max(s.x, s.z) * 0.62, 14, 8, 0, TAU, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: f ? 0x3c2f28 : 0x27323c, roughness: 0.6 })); h.position.copy(c).add(new V3(0, s.y * 0.12, 0)); H.add(h, box(s.x * 1.18, s.y * 0.10, 0.05, col, c.x, c.y + s.y * 0.22, c.z + s.z * 0.56, col)); }
    rig.group.add(box(0.86, 0.62, 0.52, f ? 0x40322a : 0x2a3640, 0, 1.18, 0), box(0.88, 0.09, 0.54, col, 0, 1.40, 0, col)); const pick = I.pickaxeMesh(), glider = K.makeGlider(); glider.visible = false; rig.group.add(glider); dress(rig.group); dress(pick); rig.group.traverse(o=>{ if(o.isMesh) o.castShadow = true; }); return { rig, pick, glider, f };
  }
  function wear(ch){
    let q; if(ch.human){ q = ch.own; if(!q){ const rig = K.remoteRig({ avatar: ch.av || {} }), pick = I.pickaxeMesh(), glider = K.makeGlider(); glider.visible = false; rig.group.add(glider); q = ch.own = { rig, pick, glider }; rig.group.traverse(o=>{ if(o.isMesh) o.castShadow = true; }); ch.rig = rig; K.addNameTag(ch); if(ch.tag) ch.tag.material.color.set(F[ch.team].color); dress(rig.group); dress(pick); } } else q = soldierRig(ch.team);
    ch.set = q; ch.rig = q.rig; ch.pick = q.pick; ch.glider = q.glider; ch.glider.visible = ch.state === 'glide'; S.scene.add(q.rig.group, q.pick); q.pick.visible = false; ch.gunKey = '';
  }
  function undress(ch, final){ const q = ch.set; if(q){ S.scene.remove(q.rig.group, q.pick); if(!ch.human) spare[ch.team].push(q); else if(final) K.disposeTree(q.rig.group); ch.set = null; } if(ch.gun){ S.scene.remove(ch.gun); ch.gun = null; } ch.rig = ch.pick = ch.glider = null; }
  function crowdMake(sc){
    const P = [], add = (w, h, d, x, y, z, part, c, k)=> P.push([new THREE.BoxGeometry(w, h, d).translate(x, y, z), part, c, k]); const leg = [0.14, 0.15, 0.17], sk = [0.72, 0.50, 0.35], ve = [0.18, 0.21, 0.24];
    add(0.32, 0.92, 0.36, -0.20, 0.46, 0, 1, leg, 0); add(0.32, 0.92, 0.36, 0.20, 0.46, 0, 2, leg, 0); add(0.84, 0.70, 0.46, 0, 1.24, 0, 0, ve, 0.35); add(0.86, 0.10, 0.50, 0, 1.42, 0, 0, ve, 1); add(0.24, 0.24, 0.66, -0.44, 1.36, 0.30, 0, ve, 0.35); add(0.24, 0.24, 0.62, 0.36, 1.32, 0.26, 0, ve, 0.35); add(0.52, 0.42, 0.50, 0, 1.80, 0, 0, sk, 0); add(0.60, 0.22, 0.60, 0, 2.02, 0, 0, ve, 0.2); add(0.10, 0.16, 0.95, -0.22, 1.42, 0.72, 0, [0.09, 0.095, 0.11], 0);
    const g = W.mergeGeoms(P.map(p=> p[0])), n = g.attributes.position.count, part = new Float32Array(n), col = new Float32Array(n * 3), k = new Float32Array(n); let o = 0; P.forEach(([b, pa, c, kk])=>{ const m = b.index.count; for(let q = 0; q < m; q++, o++){ part[o] = pa; col.set(c, o * 3); k[o] = kk; } }); g.setAttribute('pt', new THREE.BufferAttribute(part, 1)); g.setAttribute('pc', new THREE.BufferAttribute(col, 3)); g.setAttribute('pk', new THREE.BufferAttribute(k, 1)); const MAX = 320; C.crowdA = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3); g.setAttribute('ia', C.crowdA);
    const m = TB.BGSky.patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), { linear: true, key: 'crowd', vpars: 'attribute float pt, pk; attribute vec3 pc, ia; varying vec4 vPc; varying float vFa;', vert: 'if(pt > 0.5){ float a = sin(ia.x + (pt > 1.5 ? 3.1416 : 0.0)) * 0.75 * ia.y, y = transformed.y - 0.92; float s = sin(a), c = cos(a); float z = transformed.z; transformed.z = z * c - y * s; transformed.y = 0.92 + y * c + z * s; } vPc = vec4(pc, pk); vFa = ia.z;', fpars: 'varying vec4 vPc; varying float vFa;', frag: 'diffuseColor.rgb = mix(vPc.rgb * vPc.rgb, mix(vec3(0.045, 0.26, 0.62), vec3(0.72, 0.17, 0.03), vFa), vPc.w);' });
    const im = C.crowd = new THREE.InstancedMesh(g, m, MAX); im.count = 0; im.frustumCulled = false; im.castShadow = S.gfx === 'high'; sc.add(im);
    // a marker over everyone on your side
    const cg = new THREE.ConeGeometry(0.17, 0.26, 4); cg.rotateX(Math.PI); const cm = C.marks = new THREE.InstancedMesh(cg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false, fog: false }), 160); cm.count = 0; cm.frustumCulled = false; cm.renderOrder = 9; sc.add(cm);
    // other people's drop pods
    const pm = C.pods = new THREE.InstancedMesh(podGeo(), skinOf(new THREE.MeshStandardMaterial({ color: 0x59626c, roughness: 0.45, metalness: 0.5 })), 24); pm.count = 0; pm.frustumCulled = false; sc.add(pm);
  }
  const o3 = new THREE.Object3D(); let sortT = 0;
  function people(dt){
    const M = S.M, cp = S.camera.position, k = 1 - Math.exp(-dt * 13); let n = 0, m = 0, p = 0;
    for(const ch of C.ents.values()){ if(!ch.seen) continue; if(ch.state !== 'dead') ch.netT.addScaledVector(ch.vel, Math.min(dt, 0.05)); ch.pos.lerp(ch.netT, k); ch.dist = ch.pos.distanceTo(cp); if(ch.state === 'ground' && ch.dist < 260 && !ch.swim){ const g = G.heightQ(ch.pos.x, ch.pos.z); if(ch.pos.y < g) ch.pos.y = g; } }
    // who gets a real figure: the closest, looked at again three times a second
    if((sortT -= dt) <= 0){ sortT = 0.33; const L = [...C.ents.values()].filter(c=> c.seen && c.state !== 'pod' && c.dist < 130).sort((a, b)=> a.dist * (a.rig ? 0.85 : 1) - b.dist * (b.rig ? 0.85 : 1)), on = new Set(L.slice(0, RIGS())); let made = 0; for(const c of C.ents.values()) if(c.rig && !on.has(c)) undress(c); for(const c of on) if(!c.rig && made < (S.manual ? 99 : 2)){ wear(c); made++; } if(made === 2 && !S.manual) sortT = 0.05; }
    const im = C.crowd, a = C.crowdA.array, bx = C.view.ox, bz = C.view.oz; im.position.set(bx, 0, bz); C.marks.position.set(bx, 0, bz); C.pods.position.set(bx, 0, bz);
    for(const c of C.ents.values()){
      if(!c.seen) continue; if(c.state === 'pod'){ if(p < 24){ o3.position.set(c.pos.x - bx, c.pos.y, c.pos.z - bz); o3.rotation.set(0, c.yaw, 0); o3.scale.setScalar(1); o3.updateMatrix(); C.pods.setMatrixAt(p++, o3.matrix);  } continue; }
      if(!c.rig && n < 320 && c.dist < 800){ c.ph += dt * 9; o3.position.set(c.pos.x - bx, c.pos.y, c.pos.z - bz); o3.rotation.set(0, c.yaw, 0); o3.scale.setScalar(1); o3.updateMatrix(); im.setMatrixAt(n, o3.matrix); a[n * 3] = c.ph; a[n * 3 + 1] = clamp(c.speed / 5, 0, 1); a[n * 3 + 2] = c.team; n++; }
      if(c.team === C.f && m < 160 && c.dist < 240){ const s = 1 + c.dist * 0.018; o3.position.set(c.pos.x - bx, c.pos.y + 2.75 + s * 0.12, c.pos.z - bz); o3.rotation.set(0, M.t * 2, 0); o3.scale.setScalar(s * (c.sq === C.sq && c.human ? 1.5 : 1)); o3.updateMatrix(); C.marks.setMatrixAt(m++, o3.matrix); }
    }
    im.count = n; C.marks.count = m; C.pods.count = p; if(n){ im.instanceMatrix.needsUpdate = true; C.crowdA.needsUpdate = true; } if(m) C.marks.instanceMatrix.needsUpdate = true; if(p) C.pods.instanceMatrix.needsUpdate = true; C.marks.material.color.setHex(F[C.f].hex); C.shown = n;
    // what the game makes as it goes (a gun in a hand, first-person arms, a skin that has just loaded) gets this world's light too
    for(const c of M.chars) if(c.gun && !c.gun.userData.bgd){ c.gun.userData.bgd = true; dress(c.gun); } if(M.fpArms && !M.fpArms.userData.bgd){ M.fpArms.userData.bgd = true; dress(M.fpArms); } if((C.dressT = (C.dressT || 0) - dt) <= 0){ C.dressT = 1.5; dress(M.me.rig.group); for(const c of C.ents.values()) if(c.human && c.rig) dress(c.rig.group); M.rockets.forEach(r=> dress(r.mesh)); }
  }

  // ================================================================== the drop pod
  function podGeo(){ const c = (a, b, h, y, n)=> new THREE.CylinderGeometry(a, b, h, n || 12).translate(0, y, 0), f = []; for(let k = 0; k < 4; k++) f.push(new THREE.BoxGeometry(0.14, 1.5, 0.9).translate(0, 3.0, 1.35).rotateY(k * Math.PI / 2)); return W.mergeGeoms([c(0.85, 1.15, 2.4, 1.6), c(0.25, 0.85, 0.8, 3.2), c(1.15, 0.55, 0.5, 0.2)].concat(f)); }
  // painted panels, rivets, scorch marks at the bottom, and a hatch
  let pdT = null; function podTex(){ if(pdT) return pdT; const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d'), r = G.rng(9); x.fillStyle = '#77808a'; x.fillRect(0, 0, 512, 256); for(let i = 0; i < 8; i++) for(let k = 0; k < 3; k++){ const v = 104 + r() * 38 | 0; x.fillStyle = `rgb(${v},${v + 7},${v + 13})`; x.fillRect(i * 64 + 2, k * 85 + 2, 60, 81); x.fillStyle = '#4a5058'; for(const [a, b] of [[7, 7], [55, 7], [7, 76], [55, 76]]) x.fillRect(i * 64 + a, k * 85 + b, 3, 3); } x.fillStyle = '#2c3138'; x.fillRect(208, 66, 96, 176); x.fillStyle = '#5a636d'; x.fillRect(214, 72, 84, 164); x.fillStyle = '#20252b'; x.fillRect(232, 88, 48, 30); x.fillStyle = '#d9a527'; for(let k = 0; k < 9; k++) x.fillRect(214 + k * 10, 226, 5, 10); for(let k = 0; k < 420; k++){ x.fillStyle = `rgba(20,18,16,${r() * 0.12})`; x.fillRect(r() * 512, r() * 256, 1 + r() * 14, 1 + r() * 2); } const g = x.createLinearGradient(0, 256, 0, 150); g.addColorStop(0, 'rgba(14,12,11,0.9)'); g.addColorStop(1, 'rgba(14,12,11,0)'); x.fillStyle = g; x.fillRect(0, 150, 512, 106); pdT = new THREE.CanvasTexture(c); pdT.encoding = THREE.sRGBEncoding; pdT.anisotropy = 4; return pdT; }
  function podMesh(){ const g = new THREE.Group(), pm = skinOf(new THREE.MeshStandardMaterial({ map: podTex(), roughness: 0.5, metalness: 0.45 })), dark = skinOf(new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.6, metalness: 0.4 })), b = new THREE.Group(); [[new THREE.CylinderGeometry(0.85, 1.15, 2.4, 20).translate(0, 1.6, 0), pm], [new THREE.CylinderGeometry(0.25, 0.85, 0.8, 20).translate(0, 3.2, 0), dark], [new THREE.CylinderGeometry(1.15, 0.55, 0.5, 20).translate(0, 0.2, 0), dark]].forEach(([q, m])=>{ const z = new THREE.Mesh(q, m); z.castShadow = true; b.add(z); }); for(let k = 0; k < 4; k++){ const z = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.1, 0.62).translate(0, 3.2, 1.12), dark); z.rotation.y = k * Math.PI / 2; z.castShadow = true; b.add(z); } const s = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.06, 0.22, 12), skinOf(new THREE.MeshStandardMaterial({ color: F[C.f].hex, emissive: F[C.f].hex, emissiveIntensity: 0.16 }))); s.position.y = 2.1; const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: I.glowTex(), color: 0xffa040, blending: THREE.AdditiveBlending, depthWrite: false })); fl.position.y = -0.9; g.add(b, s, fl); g.flame = fl; return g; }
  function podGone(){ if(C.pod){ S.scene.remove(C.pod); C.pod = null; } }
  function dropIn(e){
    const M = S.M, me = M.me, kit = War.KITS[e[4]]; podGone(); C.dead = null; C.asking = false; S.el.classList.remove('bgdead'); me.alive = true; me.state = 'pod'; me.hp = 100; me.sh = 50; me.pos.set(e[1], e[2], e[3]); me.vel.set(0, -90, 0); me.slots = kit.slots.map(s=> s[0] === 'w' ? { kind: 'weapon', w: s[1], r: s[2], mag: I.WEAPONS[s[1]].mag } : { kind: 'cons', c: s[1], n: s[2] }); while(me.slots.length < 5) me.slots.push(null); me.sel = 1; Object.keys(me.ammo).forEach(k=> me.ammo[k] = kit.ammo[k] || 0); Object.keys(me.mats).forEach(k=> me.mats[k] = kit.mats); me.reload = me.using = null; me.fireCd = 0; me.bloom = 0; me.onGround = false; me.swim = false; me.burstLeft = 0;
    C.pod = podMesh(); S.scene.add(C.pod); C.podT = 0; S.pitch = -0.55; const f = C.feed && C.feed.fronts.find(q=> q[1] === e[5]); if(f) S.yaw = Math.atan2(f[3] - e[1], f[4] - e[3]); S.camera.position.copy(me.pos).add(new V3(0, 8, 0)); C.view.jump(); K.setBuild(false); K.hotbarDirty(); K.updateHud(0, true); C.goTo = null; C.land0 = M.t; mapOpen(false); K.Audio.pod(true, 1); if(e[5]) banner(e[5].toUpperCase(), 'Drop pod away · ' + (S.touch ? 'stick' : 'WASD') + ' to steer', 2.6);
  }
  // the smoke it leaves behind it
  function trail(dt){ if((C.trT = (C.trT || 0) - dt) > 0) return; C.trT = 0.035; const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex(), transparent: true, depthWrite: false, fog: false, rotation: Math.random() * 6 })), l = 0.12 + TB.BGSky.U.uDay.value * 0.42; m.material.color.setRGB(l, l * 0.98, l * 0.96); m.position.copy(S.M.me.pos).add(new V3((Math.random() - 0.5) * 0.7, 4.2, (Math.random() - 0.5) * 0.7)); m.layers.enable(1); S.scene.add(m); C.smoke.push({ m, t: 0, life: 1.7, grow: 5 }); }
  function podLands(at, mine){ const M = S.M; M.fx.emit('boom', at, 1); for(let n = 0; n < 5; n++) M.fx.emit('dirt', at, 1); if(at.distanceTo(S.camera.position) < 200) K.Audio.boom(at); if(mine){ S.shake = 1.1; K.Audio.pod(false); } }
  function flyPod(dt, wx, wz){
    const me = S.M.me, v = me.vel, g = K.groundY(me.pos.x, me.pos.z, me.pos.y), up = me.pos.y - Math.max(g, G.SEA); C.podT += dt; const hold = !C.view.ready && C.podT < 25;
    // full speed, then the brakes; (it waits a moment, high up, if the ground isn't there yet)
    const want = up < 105 ? -(9 + up * 1.05) : hold && up < 330 ? -14 : -128; v.y = lerp(v.y, want, 1 - Math.exp(-dt * (up < 105 ? 7 : 1.6))); v.x = lerp(v.x, wx * 27, 1 - Math.exp(-dt * 1.8)); v.z = lerp(v.z, wz * 27, 1 - Math.exp(-dt * 1.8)); me.pos.addScaledVector(v, dt); me.yaw = S.yaw; me.speed = 0;
    C.pod.position.copy(me.pos); C.pod.rotation.set(v.z * 0.006, S.yaw, -v.x * 0.006); const b = up < 150 ? 1 : 0.35; C.pod.flame.scale.setScalar((2.2 + Math.random() * 1.6) * (0.4 + b)); K.Audio.pod(true, b); trail(dt); S.shake = Math.max(S.shake || 0, up < 150 ? 0.35 : 0.12);
    if(me.pos.y <= g + 0.12 || me.pos.y <= G.SEA){ me.pos.y = Math.max(g, G.SEA); podLands(me.pos.clone(), true); const shell = C.pod; C.pod = null; shell.flame.visible = false; shell.position.copy(me.pos).add(new V3(0, -0.35, 0)); shell.rotation.set(0.10, S.yaw, 0.06); const fx = Math.sin(S.yaw), fz = Math.cos(S.yaw); me.pos.add(new V3(fz * 2.6 - fx * 2.6, 0, -fx * 2.6 - fz * 2.6)); G.pushOut(me.pos, 0.42, me.pos.y, me.pos.y + 2, true); me.pos.y = Math.max(G.SEA - 1.3, K.groundY(me.pos.x, me.pos.z, me.pos.y + 1.5)); me.state = 'ground'; me.onGround = true; v.set(0, 0, 0); me.rig.group.visible = true; S.pitch = -0.04; C.landed = S.M.t; C.shells = C.shells || []; C.shells.push({ m: shell, t: 9 }); }
  }

  // ================================================================== places near you: their houses, as pieces you can go into and break
  const q_ = [];
  function place(p, on){ if(on){ const L = G.layout(p); C.places.set(p.key, L.pieces); for(const s of L.pieces) q_.push([p.key, s]); } else { const a = C.places.get(p.key); C.places.delete(p.key); if(a) for(const s of a){ const q = S.M.sys.pieces.get(S.M.sys.keyOf(s)); if(q && q.house) S.M.sys.remove(q); } } }
  function placeSome(n){ while(q_.length && n-- > 0){ const [k, s] = q_.shift(); if(!C.places.has(k)) continue; const key = S.M.sys.keyOf(s); if(!(C.broken && C.broken.has(key))) S.M.sys.add(Object.assign({ house: true }, s)); } }
  function crateMesh(){ const g = I.chestMesh(); g.scale.setScalar(1.35); const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 70, 10, 1, true).translate(0, 35, 0), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false })); const ch = new THREE.Mesh(new THREE.SphereGeometry(3.1, 16, 8, 0, TAU, 0, Math.PI * 0.42).translate(0, 2.2, 0), new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.9, side: THREE.DoubleSide })); dress(g); ch.material = skinOf(ch.material); g.add(beam, ch); g.userData.chute = ch; g.userData.glow = g.userData.glow || beam; return g; }

  // ================================================================== the mode, as tb.js calls it (M.bg)
  const MODE = {
    stop, telOn: ()=> C.tel, telemetry(){ C.tel = !C.tel; K.ls.set('tb_bg_tel', C.tel ? '1' : '0'); C.telEl.hidden = !C.tel; const b = K.$('#tbPause [data-a=tel]'); if(b) b.textContent = '📡 Telemetry: ' + (C.tel ? 'On' : 'Off'); },
    key(e){ if(e.code === 'F3'){ e.preventDefault(); MODE.telemetry(); return true; } if(e.code === 'Escape' && C.map && !C.map.hidden && S.M.me.alive){ mapOpen(false); return true; } if((e.code === 'Enter' || e.code === 'Space') && !S.M.me.alive && C.map && !C.map.hidden){ e.preventDefault(); askDrop(C.pin ? { x: C.pin.x, z: C.pin.z } : C.sel ? { front: C.sel } : {}); return true; } return !S.M.me.alive && e.code !== 'Escape'; },
    // damage: the server keeps the count. Your own falls are reported; hits on others go out as messages
    damage(ch, n, by, how){ if(ch === S.M.me){ if(how === 'fall') act(['fall', Math.round(n)]); return true; } return ch.team === C.f || !ch.puppet; },
    healed(c){ act(['heal', c]); C.healT = performance.now(); },
    pick(p, swap){ if(C.wait.has(p.id) || p.pending) return false; const me = S.M.me, full = me.slots.indexOf(null) < 0, it = p.it; if(full && !swap && (it.kind === 'weapon' || it.kind === 'cons') && !(it.kind === 'cons' && me.slots.some(s=> s && s.kind === 'cons' && s.c === it.c && s.n < I.CONS[it.c].stack))) return false; p.pending = true; C.wait.set(p.id, { it, swap }); act(['pick', p.id, swap ? 1 : 0]); return true; },
    open(c){ c.pending = true; act(['open', c.sid]); setTimeout(()=>{ if(!c.open) c.pending = false; }, 1200); },
    control(dt, wx, wz){ const me = S.M.me; if(me.state === 'pod'){ flyPod(dt, wx, wz); return true; } return !me.alive; },
    camera(dt){
      const me = S.M.me, cam = S.camera; if(me.alive && me.state !== 'pod') return false; S.scoped = false; S.fpK = 0; K.$('#tbScope').hidden = true; let fov = 72;
      if(me.alive){ const f = new V3(Math.sin(S.yaw) * Math.cos(S.pitch), Math.sin(S.pitch), Math.cos(S.yaw) * Math.cos(S.pitch)); S.pitch = clamp(S.pitch, -1.35, 0.6); const want = me.pos.clone().add(new V3(0, 3.4, 0)).addScaledVector(f, -13); const g = G.heightQ(want.x, want.z) + 1.2; if(want.y < g) want.y = g; cam.position.lerp(want, 1 - Math.exp(-dt * 14)); if(cam.position.distanceTo(want) > 60) cam.position.copy(want); cam.lookAt(me.pos.x + f.x * 14, me.pos.y + 3 + f.y * 14, me.pos.z + f.z * 14); fov = 88; S.camTarget = me.pos; }
      else { C.orbit += dt * 0.05; const b = C.back, d = C.dead && performance.now() - C.dead.at < 1300 ? 16 : 330, g = Math.max(G.SEA, G.heightQ(b.x, b.z)), a = C.orbit; C.od = C.od == null ? d : lerp(C.od, d, 1 - Math.exp(-dt * 1.2)); cam.position.set(b.x + Math.cos(a) * C.od, 0, b.z + Math.sin(a) * C.od); cam.position.y = Math.max(g + C.od * 0.62, G.heightQ(cam.position.x, cam.position.z) + 12); cam.lookAt(b.x, g + 4, b.z); S.camTarget = new V3(b.x, g, b.z); }
      if(S.shake > 0){ const k = S.shake * S.shake * 0.3; cam.position.x += (Math.random() - 0.5) * k; cam.position.y += (Math.random() - 0.5) * k; S.shake = Math.max(0, S.shake - dt * 1.5); }
      if(Math.abs(cam.fov - fov) > 0.01){ cam.fov = lerp(cam.fov, fov, 1 - Math.exp(-dt * 8)); cam.updateProjectionMatrix(); } return true;
    },
    map(on){ if(!S.M.me.alive) return; mapOpen(on === undefined ? C.map.hidden : on); },
    tick, render, hud, mini,
  };
  function tick(dt){
    const M = S.M, me = M.me, V = C.view; C.t += dt;
    // the war in this page (no server): on its own clock, 15 times a second
    if(C.hub){ C.acc += dt; let n = 0; while(C.acc >= 1 / 15 && n++ < 6){ C.acc -= 1 / 15; C.ht += 1000 / 15; C.off = C.ht - performance.now(); C.hub.tick(C.ht); drainLocal(); } if(typeof Net !== 'undefined' && Net.connected && !me.alive && !S.manual && performance.now() - C.joinAt > 4000){ C.hub = null; reset(); connect(); } }
    else if(C.online){ const silent = performance.now() - (C.heard || C.joinAt); if(!S.manual && !(typeof Net !== 'undefined' && Net.connected)){ if(!C.lost){ C.lost = true; C.lostAt = performance.now(); banner('CONNECTION LOST', 'Reconnecting…', 6); } if(performance.now() - C.lostAt > 9000){ C.lost = false; reset(); local(); } } else if(C.lost){ C.lost = false; reset(); connect(); } else if(!C.id && silent > 6000 && !S.manual){ reset(); local(); } }
    // where you are and what you've done, to the server
    if(me.alive && (C.sendT -= dt) <= 0){
      C.sendT = 1 / 15; const b = new Uint8Array(38), d = new DataView(b.buffer), it = K.held(me), vx = clamp(me.vel.x * 100, -32000, 32000); b[0] = War.MAGIC; b[1] = 1; d.setFloat64(2, me.pos.x, true); d.setFloat32(10, me.pos.y, true); d.setFloat64(14, me.pos.z, true); d.setInt16(22, vx, true); d.setInt16(24, clamp(me.vel.y * 100, -32000, 32000), true); d.setInt16(26, clamp(me.vel.z * 100, -32000, 32000), true); d.setUint16(28, ((me.yaw % TAU + TAU) % TAU) * 10430, true); d.setInt16(30, clamp(S.pitch, -1.6, 1.6) * 20000, true); b[32] = War.ST.indexOf(me.state); b[33] = (me.onGround ? 1 : 0) | (me.reload ? 2 : 0) | (me.using ? 4 : 0) | (S.build.on ? 8 : 0) | (me.swing > 0.3 ? 16 : 0) | (me.swim ? 32 : 0); b[34] = !it ? 0 : it.kind === 'weapon' ? WK.indexOf(it.w) + 1 : 21 + CK.indexOf(it.c); b[35] = it && it.kind === 'weapon' ? it.r : 0;
      if(C.hub) C.hub.state(C.id, b); else if(Net.ws && Net.ws.readyState === 1) Net.ws.send(b);
      for(const e of M.net.out){ if(e[0] === 'sh') act(['sh', e[2], e[3], e[4], e[5], e[6], (e[7] || []).slice(0, 9)]); else if(e[0] === 'rk') act(['rk', e[2]].concat(e.slice(3, 10))); else if(e[0] === 'hit'){ const w = NAMEKEY[e[4]], s = w && me.slots.find(q=> q && q.kind === 'weapon' && q.w === w); act(['hit', e[1], e[2], e[3], e[4] === 'Pickaxe' ? 'Pickaxe' : '', w || '', s ? s.r : (C.lastR || {})[w] || 0]); } else if(e[0] === 'bd') act(['bd', e[1]]); else if(e[0] === 'pd') act(['pd', e[1], Math.min(450, e[2]), M.sys.pieces.has(e[1]) ? 0 : 1]); }
      M.net.out = []; if(it && it.kind === 'weapon') (C.lastR = C.lastR || {})[it.w] = it.r; if(C.out.length){ tellHub({ t: 'tb_bg_act', e: C.out }); C.out = []; }
    } else if(!me.alive){ M.net.out = []; C.out = []; }
    people(dt); placeSome(S.manual ? 4000 : 70);
    if(me.alive){ const L = G.HALF - 400; me.pos.x = clamp(me.pos.x, -L, L); me.pos.z = clamp(me.pos.z, -L, L); }
    // drawn from a point near you: effects, and the pieces you build
    M.fx.from(V.ox, V.oz); if(Math.hypot(V.ox - (C.sx == null ? 1e12 : C.sx), V.oz - (C.sz || 0)) > 1500){ C.sx = V.ox; C.sz = V.oz; M.sys.rebase(V.ox, V.oz); }
    for(const c of M.chests){ if(c.left > 0){ c.left -= dt; const y = c.g + Math.max(0, c.left) * 13; c.mesh.position.y = y; c.mesh.rotation.y += dt * 0.4; if(c.left <= 0){ c.pending = false; c.mesh.userData.chute.visible = false; M.fx.emit('dirt', c.pos, 1); } } else if(c.mesh.userData.chute.visible) c.mesh.userData.chute.visible = false; }
    distant(dt); if(C.sky.here > 0.02 || C.rained){ K.Audio.rain(me.alive ? C.sky.here : C.sky.here * 0.4); C.rained = C.sky.here > 0.02; }
    for(let n = (C.shells || []).length - 1; n >= 0; n--){ const s = C.shells[n]; s.t -= dt; if(s.t < 2) s.m.position.y -= dt * 2; if(s.t <= 0){ S.scene.remove(s.m); C.shells.splice(n, 1); } }
    for(let n = C.booms.length - 1; n >= 0; n--) if((C.booms[n].t -= dt) <= 0){ K.Audio.far(C.booms[n].d); C.booms.splice(n, 1); }
  }
  function reset(){ for(const id of [...C.ents.keys()]) gone(id); S.M.pickups.slice().forEach(p=> K.removePickup(p)); S.M.chests.slice().forEach(c=> S.scene.remove(c.mesh)); S.M.chests.length = 0; const me = S.M.me; if(me.alive){ me.alive = false; me.state = 'dead'; me.rig.group.visible = false; if(me.gun) me.gun.visible = false; me.pick.visible = false; } podGone(); K.Audio.pod(false); C.id = 0; C.feed = null; C.wait.clear(); C.asking = false; C.heard = 0; mapOpen(true); }
  // battles you can see but not reach yet: smoke over the sectors, flashes, and their thud, late
  function distant(dt){
    const cp = S.camera.position; if(C.feed && (C.farT = (C.farT || 0) - dt) <= 0){ C.farT = 0.35 + Math.random() * 0.5; const L = C.feed.fronts.filter(f=> Math.hypot(f[3] - cp.x, f[4] - cp.z) < 5200); C.nearF = L; if(L.length){ const f = L[Math.random() * L.length | 0], s = f[8][Math.random() * f[8].length | 0], d = Math.hypot(s[1] - cp.x, s[2] - cp.z); if(d > 420 && d < 4600){ const x = s[1] + (Math.random() - 0.5) * 120, z = s[2] + (Math.random() - 0.5) * 120, m = new THREE.Sprite(new THREE.SpriteMaterial({ map: I.glowTex(), color: 0xffb060, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true })); m.position.set(x, G.heightQ(x, z) + 4, z); m.scale.setScalar(16 + d * 0.012); m.layers.enable(1); m.life = 0.16; S.scene.add(m); C.smoke.push({ m, flash: true, t: 0 }); C.booms.push({ d, t: d / 343 }); } } }
    // columns of smoke
    const want = new Set(); (C.nearF || []).forEach(f=> f[8].forEach(s=>{ if(s[6] || f[10]) want.add(f[0] + s[0]); })); C.cols = C.cols || new Map();
    (C.nearF || []).forEach(f=> f[8].forEach((s, n)=>{ const k = f[0] + s[0]; if(!want.has(k) || C.cols.has(k) || C.cols.size > 6 || n % 2) return; const g = new THREE.Group(), a = Math.random() * 6; for(let q = 0; q < 9; q++){ const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex(), color: 0x2a2826, transparent: true, depthWrite: false, fog: false, opacity: 0 })); p.layers.enable(1); p.u = q / 9; g.add(p); } g.position.set(s[1] + Math.cos(a) * 34, G.heightQ(s[1] + Math.cos(a) * 34, s[2] + Math.sin(a) * 34), s[2] + Math.sin(a) * 34); g.renderOrder = 5; S.scene.add(g); C.cols.set(k, g); }));
    for(const [k, g] of C.cols){ const on = want.has(k); g.fade = clamp((g.fade || 0) + (on ? dt : -dt) * 0.25, 0, 1); if(!on && g.fade <= 0){ S.scene.remove(g); C.cols.delete(k); continue; } g.children.forEach(p=>{ p.u += dt * 0.045; if(p.u > 1) p.u -= 1; const u = p.u, h = u * 150; p.position.set(h * 0.34 + Math.sin(u * 9 + g.position.x) * 3, h + 2, h * 0.16); const s = 9 + u * 46; p.scale.set(s, s, 1); p.material.opacity = Math.min(1, u * 9) * (1 - u) * 0.62 * g.fade; p.material.rotation = u * 2 + g.position.z; const l = 0.10 + TB.BGSky.U.uDay.value * 0.16 + u * 0.12; p.material.color.setRGB(l + (u < 0.1 ? 0.35 : 0), l * 0.96 + (u < 0.1 ? 0.12 : 0), l * 0.93); }); }
    for(let n = C.smoke.length - 1; n >= 0; n--){ const s = C.smoke[n]; s.t += dt; const L = s.life || 0.16; s.m.material.opacity = Math.max(0, 1 - s.t / L) * (s.grow ? 0.55 : 1); if(s.grow) s.m.scale.setScalar(1.6 + s.t / L * s.grow); if(s.t > L){ S.scene.remove(s.m); s.m.material.dispose(); C.smoke.splice(n, 1); } }
  }
  let smT = null; function smokeTex(){ if(smT) return smT; const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), r = G.rng(4); for(let n = 0; n < 46; n++){ const a = r() * 6.28, d = r() * 34, R = 12 + r() * 20, X = 64 + Math.cos(a) * d, Y = 64 + Math.sin(a) * d, g = x.createRadialGradient(X, Y, 0, X, Y, R), v = 150 + r() * 105 | 0; g.addColorStop(0, `rgba(${v},${v},${v},0.34)`); g.addColorStop(1, `rgba(${v},${v},${v},0)`); x.fillStyle = g; x.fillRect(0, 0, 128, 128); } return (smT = new THREE.CanvasTexture(c)); }

  function render(dt){
    const M = S.M, me = M.me, cam = S.camera, V = C.view, vel = me.alive ? me.vel : null; V.update(dt, cam.position, vel); const f = S.camTarget || cam.position; if(!C.map.hidden && !C.fresh){ C.frames++; return; } C.fresh = false; C.sky.update(dt, cam.position, T() / 1000, V.ox, V.oz); C.sky.follow(f, G.heightQ(f.x, f.z)); M.flashL.intensity = S.mflash > 0 ? 2.6 : 0; if(S.sun && S.sun.castShadow !== (S.gfx === 'high')) S.sun.castShadow = S.gfx === 'high';
    if(S.post && S.gfx === 'high') S.post.render(S.scene, cam, { draw: ()=> V.render(cam), bloom: 0.34, threshold: 0.93, time: S.t, storm: 0, flash: (S.flash || 0) + C.sky.flash * 0.10 }); else { S.renderer.setRenderTarget(null); V.render(cam); }
    C.frames++; const now = performance.now(); if(now - C.fpsT > 500){ C.fps = C.frames * 1000 / (now - C.fpsT); C.frames = 0; C.fpsT = now; }
  }

  // ================================================================== HUD
  function hudMake(el){
    const h = C.hudEl = document.createElement('div'); h.className = 'tb-bgh'; h.innerHTML = `<div class="top"><span class="v"><b></b><i></i></span><span class="mid"><b></b><small></small></span><span class="e"><i></i><b></b></span></div><div class="cap" hidden><span class="l"></span><div class="bar"><b></b></div><small></small></div><div class="marks"></div><div class="pts"></div><div class="hurt"></div>`; K.$('#tbHud').appendChild(h);
    const t = C.telEl = document.createElement('div'); t.className = 'tb-bgtel'; t.hidden = !C.tel; el.appendChild(t); const b = C.telB = document.createElement('button'); b.className = 'tb-bgtelb'; b.textContent = '📡'; b.setAttribute('aria-label', 'Telemetry'); b.addEventListener('click', (e)=>{ e.stopPropagation(); MODE.telemetry(); }); el.appendChild(b);
    mapMake(el);
  }
  const _p = new V3();
  function hud(dt){
    const M = S.M, me = M.me, h = C.hudEl, m = C.feed; if(C.hurtA){ const a = C.hurtA; a.t -= dt; const e = h.querySelector('.hurt'); if(a.t <= 0){ e.style.opacity = 0; C.hurtA = null; } else { const an = Math.atan2(a.x - me.pos.x, a.z - me.pos.z) - S.yaw; e.style.opacity = Math.min(1, a.t * 2); e.style.transform = `translate(-50%,-50%) rotate(${-an}rad)`; } }
    // the sectors of your front, where they are on the screen
    const box = h.querySelector('.marks'), L = []; if(m && me.alive){ let f = null, bd = 2600; for(const q of m.fronts){ const d = Math.hypot(q[3] - me.pos.x, q[4] - me.pos.z) - q[5]; if(d < bd){ bd = d; f = q; } } C.front = f; if(f) f[8].forEach(s=> L.push({ k: s[0], x: s[1], z: s[2], y: (s[8] || 0) + 14, own: s[4], prog: s[5], hot: s[6], R: s[3], n: s[7] })); C.squad.forEach(q=>{ if(q[0] !== C.id && q[4] !== 4) L.push({ k: '●', x: q[2], z: q[3], y: null, own: C.f, mate: q[1] }); }); if(C.goTo && (!f || f[1] !== C.goTo.n)) L.push({ k: '➤', x: C.goTo.x, z: C.goTo.z, y: null, own: -1, mate: C.goTo.n }); M.chests.forEach(c=>{ if(!c.open) L.push({ k: '📦', x: c.pos.x, z: c.pos.z, y: c.pos.y + 3, own: -1, box: true }); }); }
    while(box.children.length < L.length){ const d = document.createElement('div'); d.innerHTML = '<b></b><small></small>'; box.appendChild(d); } while(box.children.length > L.length) box.lastChild.remove(); const cam = S.camera, W2 = innerWidth / 2, H2 = innerHeight / 2;
    L.forEach((s, n)=>{ const d = box.children[n], dist = Math.hypot(s.x - me.pos.x, s.z - me.pos.z), y = s.y == null ? me.pos.y + 6 : s.y + Math.min(30, dist * 0.03); _p.set(s.x, y, s.z).applyMatrix4(cam.matrixWorldInverse); const behind = _p.z > -0.1; _p.applyMatrix4(cam.projectionMatrix); let x = clamp(_p.x, -0.95, 0.95), yy = clamp(_p.y, -0.7, 0.84); if(behind){ x = _p.x > 0 ? -0.95 : 0.95; yy = clamp(-_p.y, -0.6, 0.3); } d.style.transform = `translate(${W2 + x * W2}px, ${H2 - yy * H2}px) translate(-50%,-50%)`; const cls = 'mk' + (s.own < 0 ? '' : s.own === 0 ? ' v' : ' e') + (s.hot ? ' hot' : '') + (s.mate ? ' mate' : '') + (s.box ? ' box' : '') + (dist < (s.R || 12) ? ' in' : ''); if(d.className !== cls) d.className = cls; const t = (s.mate ? s.mate + ' · ' : '') + (dist > 9999 ? km(dist) + ' km' : dist > 1500 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m'); if(d._t !== s.k + t){ d._t = s.k + t; d.firstChild.textContent = s.k; d.lastChild.textContent = t; } });
    if((C.hudT = (C.hudT || 0) - dt) > 0) return; C.hudT = 0.2;
    if(m){ const q = (s)=> h.querySelector(s); q('.top .v b').textContent = K.fmtN(m.score[0]); q('.top .e b').textContent = K.fmtN(m.score[1]); const f = C.front; q('.top .mid b').textContent = f ? f[1].toUpperCase() : (G.BIOMES[C.biome] || {}).name || ''; q('.top .mid small').textContent = f ? f[8].map(s=> s[4] === 0 ? '🔵' : s[4] === 1 ? '🟠' : '⚪').join('') : `${m.fronts.length} fronts`; if(f){ q('.top .v i').style.width = clamp(f[6] / 2.2, 2, 100) + '%'; q('.top .e i').style.width = clamp(f[7] / 2.2, 2, 100) + '%'; }
      const s = me.alive && me.state === 'ground' && f && f[8].find(z=> Math.hypot(z[1] - me.pos.x, z[2] - me.pos.z) < z[3]); const c = q('.cap'); c.hidden = !s; if(s){ q('.cap .l').textContent = s[0]; q('.cap b').style.cssText = `width:${Math.abs(s[5]) * 100}%;background:${s[5] < 0 ? F[0].color : F[1].color}`; q('.cap small').textContent = s[6] ? 'CONTESTED' : s[4] === C.f ? 'HOLDING ' + s[7].toUpperCase() : 'CAPTURING ' + s[7].toUpperCase(); c.className = 'cap' + (s[6] ? ' hot' : ''); } }
    if((C.bioT = (C.bioT || 0) - 0.2) <= 0){ C.bioT = 1; const cp = S.camera.position, b = G.biome(cp.x, cp.z); if(b !== C.biome){ if(C.biome && me.alive && me.state === 'ground'){ const c = b === 'city' && G.cityNear(cp.x, cp.z); K.message(G.BIOMES[b].icon + ' ' + (c ? c.name : G.BIOMES[b].name).toUpperCase(), '', 2.2, 'country'); } C.biome = b; } }
    if(C.tel) tel();
  }
  // ---- F3: where you really are, and what it takes to show it
  function tel(){
    const V = C.view, s = V.stats, p = S.M.me.alive ? S.M.me.pos : S.camera.position, m = C.feed, st = C.sky.storms[0], f = (v)=> (v / 1000).toFixed(6), d = C.sky.dayT || 0, hh = Math.floor(d * 24), mm = Math.floor(d * 1440) % 60;
    const n = m ? m.n[0] + m.n[1] : 0; if(S.touch){ C.telEl.innerHTML = `<table><tr><td>X</td><td>${f(p.x)} km</td></tr><tr><td>Z</td><td>${f(p.z)} km</td></tr><tr><td>Y</td><td>${p.y.toFixed(1)} m · ${(G.BIOMES[C.biome] || {}).icon || ''} ${(G.BIOMES[C.biome] || {}).name || '…'}</td></tr><tr><td>Chunks</td><td>${s.tiles} (+${s.pending})</td></tr><tr><td>FPS</td><td>${Math.round(C.fps)} · ${((s.tris || 0) / 1e6).toFixed(2)}M tris</td></tr><tr><td>Players</td><td><b>${n}</b> · ${C.ents.size} near</td></tr></table>`; return; }
    C.telEl.innerHTML = `<h4>📡 TELEMETRY <kbd>F3</kbd></h4><table>
      <tr><td>X</td><td>${f(p.x)} km</td></tr><tr><td>Z</td><td>${f(p.z)} km</td></tr><tr><td>Y</td><td>${p.y.toFixed(3)} m</td></tr>
      <tr><td>Biome</td><td>${(G.BIOMES[C.biome] || {}).icon || ''} ${(G.BIOMES[C.biome] || {}).name || '…'}</td></tr>
      <tr><td>World</td><td>${km(G.SIZE)} × ${km(G.SIZE)} km · 64-bit</td></tr>
      <tr><td>Drawn from</td><td>${km(V.ox)}, ${km(V.oz)} km (you: ${(p.x - V.ox).toFixed(1)}, ${(p.z - V.oz).toFixed(1)} m)</td></tr>
      <tr><td>Chunks</td><td>${s.tiles} loaded · ${s.nodes} drawn · ${s.pending} on the way</td></tr>
      <tr><td>FPS</td><td>${Math.round(C.fps)} · ${s.calls || 0} calls · ${((s.tris || 0) / 1e6).toFixed(2)}M tris</td></tr>
      <tr><td>Players</td><td><b>${n}</b> online · ${C.ents.size} soldiers and players near you</td></tr>
      <tr><td>War</td><td>${C.online ? 'server' : 'this device'} · region ${War.regionKey(p.x, p.z)} · ${m ? m.regions : 0} live</td></tr>
      <tr><td>Weather</td><td>${st ? (C.sky.here > 0.05 ? '⛈️ in a storm' : '⛈️ ' + (Math.max(0, st.d - st.r) / 1000).toFixed(1) + ' km away') : 'clear for 70 km'} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}</td></tr></table>`;
  }

  // ================================================================== maps: pictures of the ground from the workers, at any zoom
  // A coarse picture comes first and the sharp one replaces it; what you've scrolled past is taken off the list,
  // so the map never holds up the ground you're about to land on.
  const tiles = new Map(); let tidyT = 0;
  function tileOf(z, i, k, pr){
    const key = z + ':' + i + ':' + k, now = performance.now(); let t = tiles.get(key); if(t){ t.at = now; return t.c; } if(pr == null) return null;
    tiles.set(key, t = { c: null, at: now, job: null }); const st = 2 * Math.pow(2, z);
    t.job = C.view.job({ k: 'map', x: i * 256 * st, z: k * 256 * st, s: st, w: 256 }, (r)=>{ const c = document.createElement('canvas'); c.width = c.height = 256; c.getContext('2d').putImageData(new ImageData(r.d, 256, 256), 0, 0); t.c = c; t.job = null; }, pr); return null;
  }
  function tidy(){
    const now = performance.now(); if(now - tidyT < 250) return; tidyT = now; for(const [k, t] of tiles) if(!t.c && now - t.at > 450 && C.view.cancel(t.job)) tiles.delete(k);
    if(tiles.size > 480) [...tiles.entries()].filter(q=> q[1].c).sort((a, b)=> a[1].at - b[1].at).slice(0, 120).forEach(([k])=> tiles.delete(k));
  }
  // every tile of zoom z that shows in this view
  function cover(z, cx, cz, mpp, w, h, f){ const T0 = 512 * Math.pow(2, z), L = Math.floor(-G.HALF / T0), R = Math.floor((G.HALF - 1) / T0), i0 = Math.max(L, Math.floor((cx - w / 2 * mpp) / T0)), i1 = Math.min(R, Math.floor((cx + w / 2 * mpp) / T0)), k0 = Math.max(L, Math.floor((cz - h / 2 * mpp) / T0)), k1 = Math.min(R, Math.floor((cz + h / 2 * mpp) / T0)); if((i1 - i0 + 1) * (k1 - k0 + 1) > 160) return; for(let i = i0; i <= i1; i++) for(let k = k0; k <= k1; k++) f(i, k, T0); }
  const zoomOf = (mpp, q)=> clamp(Math.round(Math.log2(mpp * q / 2)), 0, 14);
  // ask for what a view will need: the coarse tiles, then (once those are there) the sharp ones
  function fetchView(cx, cz, mpp, w, h, q, pr){ const z = zoomOf(mpp, q), c = Math.min(14, z + 3); let all = true; if(c > z) cover(c, cx, cz, mpp, w, h, (i, k)=>{ if(!tileOf(c, i, k, pr - 20)) all = false; }); if(all) cover(z, cx, cz, mpp, w, h, (i, k)=> tileOf(z, i, k, pr)); }
  function drawGround(x, cx, cz, mpp, w, h, q, pr, still){
    const z = zoomOf(mpp, q); x.fillStyle = '#0a1c33'; x.fillRect(0, 0, w, h); x.imageSmoothingEnabled = true; if(!still) fetchView(cx, cz, mpp, w, h, q, pr);
    cover(z, cx, cz, mpp, w, h, (i, k, T0)=>{ const X = (i * T0 - cx) / mpp + w / 2, Y = (k * T0 - cz) / mpp + h / 2, s = T0 / mpp, c = tileOf(z, i, k); if(c){ x.drawImage(c, X, Y, s + 0.6, s + 0.6); return; }
      for(let u = 1; u < 14 - z + 1; u++){ const p = tileOf(z + u, Math.floor(i / (1 << u)), Math.floor(k / (1 << u))); if(p){ const n = 1 << u, a = ((i % n) + n) % n, b = ((k % n) + n) % n; x.drawImage(p, a * 256 / n, b * 256 / n, 256 / n, 256 / n, X, Y, s + 0.6, s + 0.6); break; } } });
    tidy();
  }
  function mini(){
    const cv = K.$('#tbMini'), x = cv.getContext('2d'), w = cv.width, me = S.M.me, c = S.camTarget || me.pos, mpp = 340 / w, px = (X, Z)=> [(X - c.x) / mpp + w / 2, (Z - c.z) / mpp + w / 2]; x.save(); drawGround(x, c.x, c.z, mpp, w, w, 1, -4);
    const f = C.front; if(f) f[8].forEach(s=>{ const [X, Y] = px(s[1], s[2]); x.strokeStyle = s[4] < 0 ? '#fff' : F[s[4]].color; x.lineWidth = 2; x.beginPath(); x.arc(X, Y, s[3] / mpp, 0, TAU); x.stroke(); const a = clamp(X, 11, w - 11), b = clamp(Y, 11, w - 11); x.fillStyle = s[4] < 0 ? '#39424e' : F[s[4]].color; x.beginPath(); x.arc(a, b, 9, 0, TAU); x.fill(); x.fillStyle = '#fff'; x.font = '900 12px "Nunito Sans", sans-serif'; x.textAlign = 'center'; x.fillText(s[0], a, b + 4); });
    for(const ch of C.ents.values()){ if(!ch.seen || ch.state === 'pod') continue; const mine = ch.team === C.f; if(!mine && S.M.t - (ch.shotAt || -9) > 2.5) continue; const [X, Y] = px(ch.pos.x, ch.pos.z); x.fillStyle = F[ch.team].color; x.beginPath(); x.arc(X, Y, ch.human ? 4 : 2.6, 0, TAU); x.fill(); if(ch.human){ x.strokeStyle = '#fff'; x.lineWidth = 1.4; x.stroke(); } }
    S.M.chests.forEach(q=>{ if(q.open) return; const [X, Y] = px(q.pos.x, q.pos.z); x.fillStyle = '#ffd23f'; x.fillRect(clamp(X, 5, w - 5) - 4, clamp(Y, 5, w - 5) - 4, 8, 8); });
    const [X, Y] = px(me.pos.x, me.pos.z); x.translate(X, Y); x.rotate(-S.yaw + Math.PI); x.fillStyle = '#fff'; x.strokeStyle = '#111'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, -8); x.lineTo(6, 7); x.lineTo(0, 3); x.lineTo(-6, 7); x.closePath(); x.fill(); x.stroke(); x.restore();
  }

  // ================================================================== THE WARFRONT MAP
  function mapMake(el){
    const m = C.map = document.createElement('div'); m.className = 'tb-bgmap'; m.hidden = true;
    m.innerHTML = `<canvas></canvas><div class="hd"><div class="ti"><small>THUNDER BATTLEGROUNDS</small><b>WARFRONT MAP</b></div><div class="sc"><span class="v"><i>${F[0].name}</i><b></b></span><span class="e"><b></b><i>${F[1].name}</i></span></div><div class="on"></div><button class="x" data-m="close" aria-label="Close">✕</button></div>
      <div class="side"><h4>LIVE FRONTS</h4><div class="fr"></div><h4>YOUR SQUAD</h4><div class="sq"></div><h4 class="tph">TOP SOLDIERS NOW</h4><div class="tp"></div></div>
      <div class="zm"><button data-m="in" aria-label="Zoom in">+</button><button data-m="out" aria-label="Zoom out">−</button><button data-m="all" aria-label="Whole world">🌍</button></div>
      <div class="ft"><div class="say"></div><div class="kits">${Object.keys(War.KITS).map(k=> `<button data-k="${k}"><img src="${I.icon(War.KITS[k].icon)}" alt=""><b>${War.KITS[k].name}</b><small>${War.KITS[k].slots.filter(s=> s[0] === 'w').map(s=> I.WEAPONS[s[1]].name.replace(' Rifle', '').replace('Light Machine Gun', 'LMG').replace(' Shotgun', '')).join(' + ')}</small></button>`).join('')}</div>
        <div class="go"><button class="here" data-m="here" hidden></button><button class="inst" data-m="inst"><b>⚡ INSTANT DROP</b><small>straight into the hottest fight</small></button><button class="lv" data-m="leave">Leave the war</button></div></div>`;
    el.appendChild(m); const cv = C.mc = m.querySelector('canvas'); C.mv = { x: 0, z: 0, s: 0 };
    m.addEventListener('click', (e)=>{ const b = e.target.closest('button'); if(!b) return; e.stopPropagation(); K.Audio.resume(); K.Audio.ui(); const a = b.dataset; if(a.k){ C.kit = a.k; K.ls.set('tb_bg_kit', a.k); mapSide(); } else if(a.f){ const f = C.feed.fronts.find(q=> q[0] === a.f); if(f){ C.sel = f[0]; C.pin = null; flyTo(f[3], f[4], Math.max(5, f[5] * 3.2 / Math.min(cv.width, cv.height))); } mapSide(); } else if(a.q){ const q = C.squad.find(z=> z[0] === +a.q); if(q){ if(!S.M.me.alive && q[4] !== 4) askDrop({ mate: q[0] }); else flyTo(q[2], q[3], 4); } } else if(a.m === 'close') mapOpen(false); else if(a.m === 'inst') askDrop({}); else if(a.m === 'here') askDrop(C.pin ? { x: C.pin.x, z: C.pin.z } : { front: C.sel }); else if(a.m === 'leave') K.pauseAction('leave'); else if(a.m === 'in') zoom(0.4); else if(a.m === 'out') zoom(2.5); else if(a.m === 'all') whole(); });
    // drag to move, wheel or pinch to zoom, tap to choose a place
    const P = new Map(); let mvd = 0, pin0 = 0; const at = (e)=>{ const r = cv.getBoundingClientRect(), k = cv.width / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]; };
    cv.addEventListener('pointerdown', (e)=>{ cv.setPointerCapture(e.pointerId); P.set(e.pointerId, at(e)); mvd = 0; pin0 = 0; C.fly = null; });
    cv.addEventListener('pointermove', (e)=>{ const o = P.get(e.pointerId); if(!o) return; const n = at(e), v = C.mv; if(P.size === 1){ v.x -= (n[0] - o[0]) * v.s; v.z -= (n[1] - o[1]) * v.s; mvd += Math.hypot(n[0] - o[0], n[1] - o[1]); } P.set(e.pointerId, n); if(P.size === 2){ const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if(pin0) scaleAt(pin0 / d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pin0 = d; mvd = 99; } C.mapDirty = true; });
    const up = (e)=>{ const o = P.get(e.pointerId); P.delete(e.pointerId); pin0 = 0; if(o && mvd < 8 && e.type === 'pointerup') choose(o[0], o[1]); }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', (e)=>{ e.preventDefault(); e.stopPropagation(); const p = at(e); scaleAt(Math.exp(clamp(e.deltaY, -240, 240) * 0.0022), p[0], p[1]); }, { passive: false });
  }
  const say = (t)=>{ C.saying = t; const e = C.map && C.map.querySelector('.say'); if(e) e.textContent = t; };
  const free = ()=>{ const k = dpr(), w = C.mc.width / k, h = C.mc.height / k, low = h <= 460, tall = !low && w <= 760, l = low ? 230 : tall ? 0 : 300, t = tall ? 178 : low ? 58 : 66, b = tall ? 178 : low ? 74 : 150; return { s: G.SIZE * 1.02 / Math.max(120, Math.min(w - l - 70, h - t - b)) / k, x: -l / 2 * k, z: (b - t) / 2 * k }; };
  const maxS = ()=> free().s;
  function scaleAt(k, px, py){ const v = C.mv, n = clamp(v.s * k, 0.5, maxS()), dx = px - C.mc.width / 2, dy = py - C.mc.height / 2; v.x += dx * (v.s - n); v.z += dy * (v.s - n); v.s = n; C.mapDirty = true; }
  const zoom = (k)=>{ const v = C.fly || C.mv; flyTo(v.x, v.z, clamp(v.s * k, 0.5, maxS())); }; const flyTo = (x, z, s)=>{ C.fly = { x, z, s }; }; const whole = ()=>{ const f = free(); flyTo(f.x * f.s, f.z * f.s, f.s); };
  function choose(px, py){
    const v = C.mv, x = (px - C.mc.width / 2) * v.s + v.x, z = (py - C.mc.height / 2) * v.s + v.z; if(Math.abs(x) > G.HALF || Math.abs(z) > G.HALF || !C.feed) return;
    const f = C.feed.fronts.find(q=> Math.hypot(q[3] - x, q[4] - z) < Math.max(20 * v.s * dpr(), q[5] * 0.35)); if(f && v.s > 3){ C.sel = f[0]; C.pin = null; flyTo(f[3], f[4], Math.max(5, f[5] * 3.2 / Math.min(C.mc.width, C.mc.height))); } else { C.sel = null; const l = G.landNear(x, z); C.pin = l || null; if(!l) say('Open ocean: nothing to land on for 60 km'); } K.Audio.ui(); mapSide(); C.mapDirty = true;
  }
  const dpr = ()=> C.mc.width / (C.mc.clientWidth || 1);
  function mapOpen(on){
    const m = C.map; m.hidden = !on; S.mapOn = on; S.el.classList.toggle('bgmapon', on); if(C.id) tellHub({ t: 'tb_bg_look', on }); if(!on){ if(!S.touch && S.M.me.alive && !S.manual) try{ S.canvas.requestPointerLock(); }catch(e){} return; }
    if(document.pointerLockElement) document.exitPointerLock(); S.mouse.l = S.mouse.r = false; S.keys = {}; const d = Math.min(window.devicePixelRatio || 1, S.touch ? 1.5 : 2); C.mc.width = innerWidth * d; C.mc.height = innerHeight * d; if(!C.mv.s){ const f = free(); C.mv.s = f.s; C.mv.x = f.x * f.s; C.mv.z = f.z * f.s; } if(S.M.me.alive) flyTo(S.M.me.pos.x, S.M.me.pos.z, 2.2 / 1); C.mapDirty = true; mapSide(); if(!C.mraf) mapLoop();
  }
  function mapLoop(){ if(!C || C.map.hidden){ if(C) C.mraf = 0; return; } C.mraf = requestAnimationFrame(mapLoop); mapDraw(); }
  const esc = (t)=> K.esc(t);
  function mapSide(){
    const m = C.map, d = C.feed, me = S.M.me; if(!d || m.hidden) return; const q = (s)=> m.querySelector(s); q('.sc .v b').textContent = K.fmtN(d.score[0]); q('.sc .e b').textContent = K.fmtN(d.score[1]); const n = d.n[0] + d.n[1]; q('.on').innerHTML = `<b>${K.fmtN(n)}</b> ${n === 1 ? 'player' : 'players'} · <b>${d.fronts.length}</b> fronts · ${C.online ? 'live' : 'offline'}<small>You fight for <em style="color:${F[C.f].color}">${F[C.f].name}</em></small>`;
    const L = d.fronts.filter(f=> !f[9] || Math.hypot(f[3] - C.back.x, f[4] - C.back.z) < 9000).sort((a, b)=> b[10] - a[10] || (a[0] < b[0] ? -1 : 1)), fr = q('.fr'), html = L.map(f=>{ const t = f[6] / Math.max(1, f[6] + f[7]) * 100, here = d.heat.reduce((a, h)=> Math.hypot((h[0] + 0.5) * 2048 - f[3], (h[1] + 0.5) * 2048 - f[4]) < f[5] + 2200 ? a + h[2] + h[3] : a, 0); return `<button data-f="${esc(f[0])}" class="${C.sel === f[0] ? 'on' : ''}"><span class="ic">${G.BIOMES[f[2]].icon}</span><span class="tx"><b>${esc(f[1])}</b><small>${G.BIOMES[f[2]].name}${here ? ' · <em>' + here + ' here</em>' : ''}</small><i><u style="width:${t}%"></u></i></span><span class="se">${f[8].map(s=> `<s class="${s[4] === 0 ? 'v' : s[4] === 1 ? 'e' : ''}${s[6] ? ' hot' : ''}">${s[0]}</s>`).join('')}</span></button>`; }).join(''); if(fr._h !== html){ fr._h = html; fr.innerHTML = html; }
    const sq = q('.sq'), sh = C.squad.map(p=> `<button data-q="${p[0]}"${p[0] === C.id ? ' disabled' : ''}><b>${esc(p[1])}${p[0] === C.id ? ' (you)' : ''}</b><small>${p[4] === 4 ? 'at the map' : p[0] === C.id ? 'in the fight' : me.alive ? 'in the fight' : '⤵ drop to them'} · ${p[5]} kills</small></button>`).join(''); if(sq._h !== sh){ sq._h = sh; sq.innerHTML = sh; }
    const tp = q('.tp'), th = (d.top || []).filter(p=> p[3] || p[2]).slice(0, 3).map((p, n)=> `<div><i>${n + 1}</i><b style="color:${F[p[1]].color}">${esc(p[0])}</b><span>${K.fmtN(p[3])}</span></div>`).join(''); if(tp._h !== th){ tp._h = th; tp.innerHTML = th; q('.tph').hidden = !th; }
    if(!me.alive){ const g = C.pin || (C.sel && d.fronts.find(z=> z[0] === C.sel)), to = C.pin ? g : g ? { x: g[3], z: g[4] } : null; if(to && Math.hypot(to.x - C.back.x, to.z - C.back.z) > 900) C.back = { x: to.x, z: to.z }; }
    m.querySelectorAll('[data-k]').forEach(b=> b.classList.toggle('on', b.dataset.k === C.kit)); m.classList.toggle('live', me.alive); const w = me.alive ? 0 : C.dead ? Math.max(0, 3 - (performance.now() - C.dead.at) / 1000) : 0; q('.inst').disabled = w > 0 || C.asking || !C.id; q('.inst b').textContent = w > 0 ? `REDEPLOY IN ${Math.ceil(w)}` : C.asking ? 'LAUNCHING…' : '⚡ INSTANT DROP';
    const h = q('.here'), f = C.sel && d.fronts.find(z=> z[0] === C.sel); h.hidden = me.alive || !(C.pin || f); h.disabled = w > 0 || C.asking; if(C.pin) h.innerHTML = `<b>📍 DROP HERE</b><small>${G.BIOMES[G.biome(C.pin.x, C.pin.z)].name} · ${km(C.pin.x)}, ${km(C.pin.z)} km</small>`; else if(f) h.innerHTML = `<b>⚔️ DROP HERE</b><small>${esc(f[1])} · ${G.BIOMES[f[2]].name}</small>`; if(w > 0 && !C.sideT) C.sideT = setTimeout(()=>{ if(C){ C.sideT = 0; mapSide(); } }, 250);
    if(!C.saying) q('.say').textContent = me.alive ? 'You\'re in the fight: this map is live. ✕ or M to go back' : C.dead ? '' : 'Pick a front, a squadmate, or tap anywhere in the world. Or just drop';
  }
  function askDrop(m){ if(!C.id || S.M.me.alive || C.asking || (C.dead && performance.now() - C.dead.at < 2900 && !S.manual)) return; C.asking = true; say(''); K.Audio.resume(); tellHub(Object.assign({ t: 'tb_bg_deploy', kit: C.kit }, m)); mapSide(); setTimeout(()=>{ if(C && C.asking){ C.asking = false; mapSide(); } }, 3500); if(C.hub) drainLocal(); }
  function mapDraw(){
    const v = C.mv, cv = C.mc, w = cv.width, h = cv.height, x = cv.getContext('2d'), k = dpr(), now = performance.now() / 1000; if(C.fly){ const f = C.fly, a = 0.13; const ls = Math.exp(lerp(Math.log(v.s), Math.log(f.s), a)); v.x = lerp(v.x, f.x, a * (f.s < v.s ? 1.7 : 1)); v.z = lerp(v.z, f.z, a * (f.s < v.s ? 1.7 : 1)); v.s = ls; if(Math.abs(Math.log(v.s / f.s)) < 0.01 && Math.hypot(v.x - f.x, v.z - f.z) < v.s){ Object.assign(v, f); C.fly = null; } }
    const px = (X, Z)=> [(X - v.x) / v.s + w / 2, (Z - v.z) / v.s + h / 2], inn = (X, Y, m)=> X > -m && Y > -m && X < w + m && Y < h + m; if(C.fly) fetchView(C.fly.x, C.fly.z, C.fly.s, w, h, k, -40); drawGround(x, v.x, v.z, v.s, w, h, k, -40, !!C.fly); x.fillStyle = 'rgba(6,10,22,0.20)'; x.fillRect(0, 0, w, h);
    // a grid you can read distances from
    const g = Math.pow(10, Math.ceil(Math.log10(v.s * 90 * k))), st = g / v.s > 260 * k ? g / 2 : g; x.strokeStyle = 'rgba(150,190,255,0.10)'; x.lineWidth = 1; x.beginPath(); for(let X = Math.ceil((v.x - w / 2 * v.s) / st) * st; X < v.x + w / 2 * v.s; X += st){ const q = px(X, 0)[0]; x.moveTo(q, 0); x.lineTo(q, h); } for(let Z = Math.ceil((v.z - h / 2 * v.s) / st) * st; Z < v.z + h / 2 * v.s; Z += st){ const q = px(0, Z)[1]; x.moveTo(0, q); x.lineTo(w, q); } x.stroke();
    // thunderstorms, once you're close enough to tell them apart
    if(v.s < 1500 && now - (C.stAt || 0) > 1){ C.stAt = now; C.stL = G.stormsNear(v.x, v.z, Math.min(320000, Math.hypot(w, h) / 2 * v.s), T() / 1000); } if(v.s < 1500) (C.stL || []).forEach(s=>{ const [X, Y] = px(s.x, s.z), r = s.r / v.s; if(r < 2 || !inn(X, Y, r)) return; const q = x.createRadialGradient(X, Y, 0, X, Y, r); q.addColorStop(0, `rgba(60,66,92,${0.72 * s.k})`); q.addColorStop(0.75, `rgba(60,66,92,${0.5 * s.k})`); q.addColorStop(1, 'rgba(60,66,92,0)'); x.fillStyle = q; x.beginPath(); x.arc(X, Y, r, 0, TAU); x.fill(); if(r > 14 * k){ x.font = `${Math.min(30, r * 0.6)}px sans-serif`; x.textAlign = 'center'; x.fillText('⛈️', X, Y + 8); } });
    const d = C.feed; if(!d) return; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    // far battles: blips
    d.heat.forEach(q=>{ const [X, Y] = px((q[0] + 0.5) * 2048, (q[1] + 0.5) * 2048); if(!inn(X, Y, 40)) return; const n = q[2] + q[3], r = (5 + Math.min(26, Math.sqrt(n * 6 + q[4]) * 2.4)) * k, a = 0.32 + 0.12 * Math.sin(now * 5 + q[0]), z = x.createRadialGradient(X, Y, 0, X, Y, r * 1.7); z.addColorStop(0, `rgba(255,180,60,${a + 0.25})`); z.addColorStop(1, 'rgba(255,90,20,0)'); x.fillStyle = z; x.beginPath(); x.arc(X, Y, r * 1.7, 0, TAU); x.fill(); });
    d.sup.forEach(s=>{ const [X, Y] = px(s[0], s[1]); if(v.s < 60 && inn(X, Y, 20)){ x.font = `${16 * k}px sans-serif`; x.fillText('📦', X, Y); } });
    const names = []; d.fronts.slice().sort((a, b)=> (b[0] === C.sel) - (a[0] === C.sel) || b[10] - a[10] || a[4] - b[4]).forEach(f=>{
      const [X, Y] = px(f[3], f[4]); if(!inn(X, Y, 200 * k)) return; const on = C.sel === f[0], near = f[5] / v.s > 26 * k, t = f[6] / Math.max(1, f[6] + f[7]);
      if(near) f[8].forEach(s=>{ const [a, b] = px(s[1], s[2]), r = Math.max(9 * k, s[3] / v.s); x.fillStyle = s[4] < 0 ? 'rgba(255,255,255,0.14)' : F[s[4]].color + '44'; x.strokeStyle = s[4] < 0 ? '#e8edf5' : F[s[4]].color; x.lineWidth = 2.5 * k; x.beginPath(); x.arc(a, b, r, 0, TAU); x.fill(); x.stroke(); if(s[6]){ x.globalAlpha = 1 - (now * 1.4 % 1); x.beginPath(); x.arc(a, b, r + (now * 1.4 % 1) * 12 * k, 0, TAU); x.stroke(); x.globalAlpha = 1; } x.fillStyle = '#fff'; x.font = `900 ${15 * k}px "Nunito Sans", sans-serif`; x.fillText(s[0], a, b); x.font = `800 ${11 * k}px "Nunito Sans", sans-serif`; x.lineWidth = 3 * k; x.strokeStyle = 'rgba(0,0,0,0.7)'; x.strokeText(s[7], a, b + r + 9 * k); x.fillText(s[7], a, b + r + 9 * k); });
      else { const r = (on ? 17 : 13) * k, u = now * 0.9 + (f[3] % 7), p = u - Math.floor(u); x.strokeStyle = 'rgba(255,196,90,' + (1 - p) * 0.8 + ')'; x.lineWidth = 2 * k; x.beginPath(); x.arc(X, Y, r + p * 17 * k, 0, TAU); x.stroke(); x.lineWidth = 5 * k; x.strokeStyle = F[0].color; x.beginPath(); x.arc(X, Y, r, -Math.PI / 2 - t * TAU, -Math.PI / 2); x.stroke(); x.strokeStyle = F[1].color; x.beginPath(); x.arc(X, Y, r, -Math.PI / 2, -Math.PI / 2 + (1 - t) * TAU); x.stroke(); x.fillStyle = 'rgba(10,14,28,0.88)'; x.beginPath(); x.arc(X, Y, r - 2 * k, 0, TAU); x.fill(); x.font = `${(on ? 17 : 13) * k}px sans-serif`; x.fillStyle = '#fff'; x.fillText(G.BIOMES[f[2]].icon, X, Y + k); }
      x.font = `900 ${(on ? 15 : 12) * k}px "Nunito Sans", sans-serif`; x.lineWidth = 4 * k; x.strokeStyle = 'rgba(0,0,0,0.75)'; const ly = near ? Y - f[5] / v.s - 12 * k : Y - 26 * k; const nw = x.measureText(f[1].toUpperCase()).width / 2 + 5 * k, nh = 9 * k; if(!near && names.some(q=> Math.abs(q[0] - X) < q[2] + nw && Math.abs(q[1] - ly) < q[3] + nh)) return; names.push([X, ly, nw, nh], [X, Y, 15 * k, 15 * k]); x.strokeText(f[1].toUpperCase(), X, ly); x.fillStyle = on ? '#ffd23f' : '#fff'; x.fillText(f[1].toUpperCase(), X, ly);
    });
    C.squad.forEach(q=>{ if(q[0] === C.id && !S.M.me.alive) return; if(q[4] === 4) return; const [X, Y] = px(q[0] === C.id ? S.M.me.pos.x : q[2], q[0] === C.id ? S.M.me.pos.z : q[3]); x.fillStyle = q[0] === C.id ? '#ffd23f' : '#7dff9a'; x.strokeStyle = '#0a0e1c'; x.lineWidth = 2.5 * k; x.beginPath(); if(q[0] === C.id){ x.save(); x.translate(X, Y); x.rotate(-S.yaw + Math.PI); x.moveTo(0, -11 * k); x.lineTo(8 * k, 9 * k); x.lineTo(0, 4 * k); x.lineTo(-8 * k, 9 * k); x.closePath(); x.restore(); } else x.arc(X, Y, 7 * k, 0, TAU); x.fill(); x.stroke(); x.font = `800 ${11 * k}px "Nunito Sans", sans-serif`; x.fillStyle = '#fff'; x.lineWidth = 3 * k; x.strokeText(q[1], X, Y + 17 * k); x.fillText(q[1], X, Y + 17 * k); });
    if(C.pin){ const [X, Y] = px(C.pin.x, C.pin.z); x.font = `${30 * k}px sans-serif`; x.fillText('📍', X, Y - 14 * k); }
    // scale: so nobody misses how big it is
    const L = Math.pow(10, Math.floor(Math.log10(v.s * 170 * k))), n = v.s * 170 * k / L >= 5 ? 5 : v.s * 170 * k / L >= 2 ? 2 : 1, bw = L * n / v.s, bx = w - bw - 22 * k, by = h - 128 * k; if(!S.touch){ x.strokeStyle = '#fff'; x.lineWidth = 2 * k; x.beginPath(); x.moveTo(bx, by - 5 * k); x.lineTo(bx, by); x.lineTo(bx + bw, by); x.lineTo(bx + bw, by - 5 * k); x.stroke(); x.font = `800 ${11 * k}px "Nunito Sans", sans-serif`; x.fillStyle = '#fff'; x.fillText(L * n >= 1000 ? km(L * n) + ' km' : L * n + ' m', bx + bw / 2, by - 10 * k); }
  }
  // test hooks
  BG._ = ()=> C; BG._mode = MODE; BG._ask = (m)=> askDrop(m || {}); BG._map = (on)=> mapOpen(on); BG._draw = ()=> mapDraw(); BG._ev = EV;
})();
