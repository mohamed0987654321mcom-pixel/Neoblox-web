// rbx/tb-vr.js — Thunder Battle in VR, in the Meta Quest browser (WebXR). "🥽 PLAY IN VR" in the
// lobby (or the match menu) starts it; tb.js stays in charge of the game and asks here only for what
// is different in a headset: where you are, where your gun points, what you see in your hands.
//
// Controllers (left-handed: the two hands swap):
//   left stick    move (the way you look)         right stick   turn · up/down: next weapon / piece
//   left trigger  open / pick up                  right trigger shoot · swing · heal · place
//   left grip     aim steady (hold the barrel:    right grip    open / pick up (flying: down)
//                 two hands), look down a scope   A             jump · leave the bus
//   X             drop the magazine (building:    B             build on / off
//                 material)
//   Y             menu    stick click: map        swing the pickaxe for real, too
//
// - Your play space is a group (`rig`) that is put where your character is, every frame. Your height is
//   measured at the start, so your eyes are your character's eyes, standing or sitting.
// - Nothing on the page can be seen in a headset: what matters is drawn on panels — a board to point
//   at (lobby, menu, results; many of its buttons press the page's own), your stats over your free hand,
//   and messages in front of you. Cutscenes play on a big screen, so the camera never flies you around.
// - You reload by hand, the way that gun is really loaded: tb-vr-reload.js. (Settings: or with X.)
// - Comfort: snap turning, no shaking camera, edges that darken while you move (all can be changed).
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {}, VR = TB.VR = {};
  const V3 = THREE.Vector3, Q4 = THREE.Quaternion;
  const EYE = 1.74, SNAP = Math.PI / 6, SMOOTH = 2.1, DEAD = 0.18, GUN = 0.64, FONT = '"Nunito Sans", system-ui, sans-serif';
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v, lerp = (a, b, t)=> a + (b - a) * t, ease = (dt, k)=> 1 - Math.exp(-dt * k);
  const wrap = (a)=> Math.atan2(Math.sin(a), Math.cos(a));
  const set = Object.assign({ hand: 'right', turn: 'snap', dim: true, reload: 'real' }, (()=>{ try{ return JSON.parse(localStorage.getItem('tb_vr')) || {}; }catch(e){ return {}; } })());
  const save = ()=>{ try{ localStorage.setItem('tb_vr', JSON.stringify(set)); }catch(e){} };

  let G = null;                                    // tb.js: its state and the few functions used here
  let session = null, starting = false, supported = false, floor = true, keep = null, raw = null, R = null;
  let scale = 1, yaw = 0, measured = false, lastT = 0, drew = false, where = null, jobs = [];
  const rig = new THREE.Group(); rig.name = 'tb-vr-space';
  const cam = new THREE.PerspectiveCamera(80, 1, 0.08, 3000); rig.add(cam);
  const head = { p: new V3(0, EYE, 0), q: new Q4(), last: null, w: new V3(), local: 0 };
  const aim = { lq: new Q4(), fresh: true, two: 0, p: new V3(), q: new Q4(), d: new V3(0, 0, -1), bend: null, tip: null, swingT: 0 };
  const FWD = new V3(0, 0, -1), UP = new V3(0, 1, 0), BACK = new Q4().setFromAxisAngle(UP, Math.PI);
  const $ = (q)=>{ const S = G.S(); return S && S.el.querySelector(q); }, $$ = (q)=>{ const S = G.S(); return S ? [...S.el.querySelectorAll(q)] : []; };

  VR.active = ()=> !!session;
  VR.supported = ()=> supported;
  VR.init = (api)=>{ G = api; };
  // reloading by hand
  const hit = (h, n)=> !!(h && h.now[n] && !h.was[n]), down = (h, n)=> !!(h && h.now[n]);
  const RL = TB.VRReload({ G: ()=> G, rig, head, aim, set, GUN, hit, down, main: ()=> main(), other: ()=> other(), buzz: (h, s, ms)=> buzz(h, s, ms), floor: ()=> floor });
  VR.byHand = ()=> RL.on();
  VR.ready = (it)=> RL.ready(it);
  VR.reloading = ()=> RL.working(G.curWeapon(G.S().M.me));
  function check(){
    if(!navigator.xr || !navigator.xr.isSessionSupported) return;
    navigator.xr.isSessionSupported('immersive-vr').then((ok)=>{ supported = !!ok; VR.buttons(); }).catch(()=>{});
  }
  // the page's own buttons to go into VR
  VR.buttons = ()=>{ if(G && G.S()) $$('.tb-vronly').forEach(b=>{ b.hidden = !supported || !!session; }); };

  // ------------------------------------------------------------------ start / stop
  VR.enter = async function(){
    const S = G.S();
    if(!S || session || starting || !navigator.xr) return;
    if(S.M && S.M.bg){ G.toast("🥽 Thunder Battlegrounds isn't in VR yet — the other modes are"); return; }
    if(S.bgm){ const c = $('#tbBgm'); if(c) c.click(); }
    starting = true; let s = null;
    try{
      // (first thing after the tap, so the browser counts it as your choice)
      s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'hand-tracking'] });
      floor = true; try{ await s.requestReferenceSpace('local-floor'); }catch(e){ floor = false; }
      // two eyes, 72+ times a second: the Fast picture, and less detail at the edges. (touch: no mouse to catch)
      keep = { gfx: S.gfx, touch: S.touch }; S.touch = true;
      if(S.gfx === 'high'){ S.gfx = 'low'; G.applyGfx(); }
      R = S.renderer; R.xr.enabled = true; R.xr.setReferenceSpaceType(floor ? 'local-floor' : 'local');
      await R.xr.setSession(s);
      session = s; s.addEventListener('end', stopped); s.addEventListener('visibilitychange', ()=>{ if(session && session.visibilityState !== 'visible') calm(); });
      try{ const l = s.renderState.baseLayer; if(l && 'fixedFoveation' in l) l.fixedFoveation = 1; if(s.updateTargetFrameRate && [...(s.supportedFrameRates || [])].includes(72)) s.updateTargetFrameRate(72).catch(()=>{}); }catch(e){}
      raw = R.render; R.render = render;
      measured = false; where = null; head.last = null; page = 'main'; aim.fresh = true; lastT = performance.now();
      build(); VR.buttons();
      R.xr.setAnimationLoop(onFrame);
    }catch(e){
      if(session) stopped(); else { if(R) R.xr.enabled = false; if(keep) restore(S); }
      if(s) s.end().catch(()=>{});
      G.toast("🥽 Couldn't start VR" + (e && e.message ? ': ' + e.message : ''));
    }finally{ starting = false; }
  };
  VR.exit = ()=>{ if(session) session.end().catch(()=>{}); };
  // the headset menu is open, or the headset is off: a match on your own waits for you
  function calm(){ const S = G.S(); if(S && S.mode === 'match' && S.M && !S.M.net && !S.paused && !S.adminOn) G.setPaused(true); }
  function restore(S){ if(!S || !keep) return; S.touch = keep.touch; if(keep.gfx === 'high' && S.gfx !== 'high'){ S.gfx = 'high'; G.applyGfx(); } keep = null; }
  function stopped(closing){
    if(!session) return;
    session = null; const S = G.S(); if(!S || closing === true) RL.stop();
    if(rig.parent) rig.parent.remove(rig);
    [reticle, beam, lens, tag].concat(nums).forEach(o=>{ if(o && o.parent) o.parent.remove(o); });
    if(R){ if(raw) R.render = raw; raw = null; R.xr.enabled = false; R.setAnimationLoop(null); }
    hands.forEach(h=> rig.remove(h.ray, h.grip, h.mesh, h.laser)); hands.length = 0; jobs.forEach(j=> j.done()); jobs = [];
    if(!S || closing === true){ keep = null; return; }
    RL.stop(S.M && S.M.me && S.M.me.gun); if(S.M && S.M.me) wing(S.M.me, false);
    Object.assign(S.tin, { mx: 0, mz: 0, fire: false, aim: false, use: false, jump: false, down: false });
    restore(S); S.last = performance.now(); S.fpK = 0; if(S.mapOn) G.toggleMap(false);
    calm(); G.resize(); VR.buttons();
  }
  // Thunder Battle itself is closing
  VR.close = ()=>{ if(session){ const s = session; stopped(true); s.end().catch(()=>{}); } };

  // ------------------------------------------------------------------ every frame
  let bad = 0;
  function onFrame(time, xf){
    // (something wrong, over and over: out of the headset, rather than a frozen picture on your face)
    try{ oneFrame(xf); bad = 0; }
    catch(e){ if(!bad) console.error(e); if(++bad > 20){ bad = 0; VR.exit(); G.toast('🥽 Something went wrong in VR — back on the screen'); } }
  }
  function oneFrame(xf){
    const S = G.S(); if(!S || !session) return;
    const now = performance.now(), dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
    const ref = R.xr.getReferenceSpace(), vp = ref && xf.getViewerPose(ref);
    if(vp){
      const p = vp.transform.position, o = vp.transform.orientation; head.p.set(p.x, p.y, p.z); head.q.set(o.x, o.y, o.z, o.w);
      const d = _a.copy(FWD).applyQuaternion(head.q); head.local = Math.atan2(d.x, d.z);
      // your eyes become your character's eyes, however tall you are (or if you're sitting)
      if(!measured && (!floor || head.p.y > 0.4)){ scale = floor ? clamp(EYE / head.p.y, 0.7, 2.2) : 1; measured = true; }
    }
    drew = false;
    if(S.manual){   // (tests: a number of steps at a time)
      const j = jobs.shift(); if(!j) return;
      for(let n = 0; n < j.n && session; n++){ before(j.dt); if(session) TB._step(j.dt, j.dt, n === j.n - 1); }
      if(session && !drew) den();
      j.done(); return;
    }
    before(dt); if(!session) return;
    G.frame();
    if(session && !drew) den();
  }
  VR._step = (n, dt)=> new Promise(done=>{ if(session) jobs.push({ n: n || 1, dt: dt || 1 / 30, done }); else done(); });
  const _a = new V3(), _b = new V3(), _c = new V3(), _q = new Q4(), _m = new THREE.Matrix4();

  // tb.js draws as always (scene, camera): the match and the lobby are drawn from your head; anything
  // else is a cutscene, and goes on the big screen
  function flat(sc, c){ const on = R.xr.enabled; R.xr.enabled = false; raw.call(R, sc, c); R.xr.enabled = on; }
  function render(sc, c){
    const S = G.S();
    if(!session || !S || R.getRenderTarget()){ flat(sc, c); return; }
    if((S.M && sc === S.scene && c === S.camera && S.mode !== 'event') || (S.lobby && sc === S.lobby.scene)){
      if(S.lobby && sc === S.lobby.scene) stand('lobby', 0, 0, 4.6);
      show(sc); return;
    }
    const a = c.aspect; c.aspect = 16 / 9; c.updateProjectionMatrix();
    R.setRenderTarget(film.rt); flat(sc, c); R.setRenderTarget(null);
    c.aspect = a; c.updateProjectionMatrix(); film.at = performance.now();
  }
  function show(sc){ if(rig.parent !== sc) sc.add(rig); rig.updateMatrixWorld(true); raw.call(R, sc, cam); drew = true; }

  // ------------------------------------------------------------------ where you are
  const face = (y)=>{ yaw = y - head.local; };                          // turn the space so you look that way
  function at(x, y, z){                                                  // your head over (x, z), the floor at y
    const s = Math.sin(yaw), c = Math.cos(yaw), hx = head.p.x * scale, hz = head.p.z * scale;
    rig.position.set(x - (hx * c + hz * s), y + (floor ? 0 : EYE), z - (hz * c - hx * s));
    rig.rotation.y = yaw; rig.scale.setScalar(scale); rig.updateMatrixWorld(true);
    head.w.copy(head.p).applyMatrix4(rig.matrixWorld);
  }
  function turn(a){ const p = head.w.clone(), y = rig.position.y; yaw += a; at(p.x, y - (floor ? 0 : EYE), p.z); }
  // a place that stays put (the lobby, the cinema): you can walk round your own room in it
  function stand(k, x, y, z){ dim.k = dim.blink = dim.tint = 0; dim.mesh.visible = false; if(where !== k){ where = k; face(Math.PI); at(x, y, z); board.placed = false; } else { rig.updateMatrixWorld(true); head.w.copy(head.p).applyMatrix4(rig.matrixWorld); } }
  function den(){
    stand('den', 0, 0, 0);
    film.mesh.visible = performance.now() - film.at < 400;
    show(film.scene);
  }
  // the match: called by tb.js instead of its own camera
  VR.camera = function(dt){
    const S = G.S(), M = S.M, me = M.me, st = me.state;
    if(where !== M){ where = M; face(S.yaw); head.last = null; S.vrY = null; board.placed = false; }
    let t = me, mode = st;
    if(!me.alive){ t = S.spectate && S.spectate.alive ? S.spectate : null; mode = t ? 'watch' : 'gone'; }
    const F = yaw + Math.PI, fx = Math.sin(F), fz = Math.cos(F);         // the way your play space faces
    if(mode === 'watch' || mode === 'gone'){
      // out of the match: following whoever got you, from behind and above (it glides, and never turns you)
      const c = t ? t.pos : S.camTarget || me.pos, d = t ? 4.5 : 9; _b.set(c.x - fx * d, c.y + (t ? 0.8 : 2.5), c.z - fz * d);
      S.vrAt = S.vrAt && S.vrAt.distanceTo(_b) < 60 ? S.vrAt.lerp(_b, ease(dt, 3)) : _b.clone(); at(S.vrAt.x, S.vrAt.y, S.vrAt.z); S.camTarget = c;
    } else if(mode === 'bus' && M.bus.mesh.visible){ const c = M.bus.mesh.position; at(c.x, c.y + 2.4, c.z); S.camTarget = c; }   // on its roof
    else if(mode === 'meteor'){ at(me.pos.x - fx * 13, me.pos.y + 3, me.pos.z - fz * 13); S.camTarget = me.pos; }                 // behind it
    else {
      // in your character's shoes (your eyes glide up steps and ramps instead of jumping)
      const y = me.pos.y; S.vrY = S.vrY != null && st === 'ground' && me.onGround && Math.abs(y - S.vrY) < 1 ? lerp(S.vrY, y, ease(dt, 20)) : y;
      at(me.pos.x, S.vrY, me.pos.z); S.camTarget = S.arrive && !S.arrive.landed ? S.arrive.at : me.pos; S.vrAt = null;
    }
    const c = S.camera; c.position.copy(head.w); c.quaternion.copy(rig.quaternion).multiply(head.q); c.updateMatrixWorld(true);
    look(S); point(); wing(me, st === 'glide' && me.alive);
    [reticle, beam, lens, tag].forEach(o=>{ o.visible = false; });
    // darker edges while you're moved about without moving yourself
    const go = Math.hypot(S.tin.mx, S.tin.mz), fast = mode === 'sky' || mode === 'meteor' || (S.arrive && !S.arrive.landed);
    const k = !set.dim ? 0 : fast ? 0.55 : mode === 'ground' ? (go > 0.1 ? 0.3 + go * 0.3 : 0) + (set.turn === 'smooth' && spinning ? 0.35 : 0) : 0;
    dim.k = lerp(dim.k, Math.min(0.8, Math.max(k, dim.blink)), ease(dt, 9)); dim.blink = Math.max(0, dim.blink - dt * 4); dim.tint = Math.max(0, dim.tint - dt * 2.2);
    const u = dim.mesh.material.uniforms; u.k.value = dim.k; u.tint.value = dim.tint; dim.mesh.visible = dim.k > 0.01 || dim.tint > 0.01;
  };
  function look(S){ const d = _a.copy(FWD).applyQuaternion(head.q).applyAxisAngle(UP, yaw); S.yaw = Math.atan2(d.x, d.z); S.pitch = Math.asin(clamp(d.y, -1, 1)); }
  // your glider, over your head (it hangs on your character, whom you don't see)
  function wing(me, on){
    const g = me.glider, sc = G.S().scene; if(!sc) return;
    if(on){ if(g.parent !== sc) sc.add(g); const y = yaw + Math.PI; g.position.set(me.pos.x + Math.sin(y) * 0.9, me.pos.y + 3.7, me.pos.z + Math.cos(y) * 0.9); g.rotation.y = y; }
    else if(g.parent === sc){ me.rig.group.add(g); g.position.set(0, 3.05, 0.05); g.rotation.y = 0; }
  }

  // ------------------------------------------------------------------ hands
  const hands = [];                                                      // [{ ray, grip, src, side, ok, now, was, … }]
  const main = ()=> hands.find(h=> h.ok && h.side === set.hand), other = ()=> hands.find(h=> h.ok && h.side !== set.hand);
  function buzz(h, s, ms){ try{ const a = h && h.src && h.src.gamepad && h.src.gamepad.hapticActuators && h.src.gamepad.hapticActuators[0]; if(a && a.pulse) a.pulse(clamp(s, 0, 1), ms); }catch(e){} }
  function readHands(){
    const src = session.inputSources || [];
    hands.forEach((h, i)=>{
      const s = src[i]; h.src = s || null; h.side = s ? s.handedness : ''; h.ok = !!(s && h.ray.visible);
      const b = s && s.gamepad ? s.gamepad.buttons : [], a = s && s.gamepad ? s.gamepad.axes : [];
      h.was = h.now; h.now = [0, 1, 2, 3, 4, 5].map(n=> !!(h.ok && b[n] && (b[n].pressed || b[n].value > 0.6)));
      const x = a.length > 3 ? a[2] : a[0] || 0, y = a.length > 3 ? a[3] : a[1] || 0, d = Math.hypot(x, y), k = d > DEAD ? Math.min(1, (d - DEAD) / (1 - DEAD - 0.05)) / d : 0;
      h.x = h.ok ? x * k : 0; h.y = h.ok ? y * k : 0;
      h.mesh.visible = h.ok; h.mesh.position.copy(h.src && h.src.gripSpace ? h.grip.position : h.ray.position); h.mesh.quaternion.copy(h.ray.quaternion);
    });
  }
  // before tb.js moves the world on: read the controllers, press buttons, and pass the rest on as a phone's would be
  let spinning = false, snapOK = true, flickOK = true, uiHeld = false;
  function before(dt){
    const S = G.S(), M = S.M;
    rig.rotation.y = yaw; rig.updateMatrixWorld(true);
    readHands();
    const m = main(), o = other();
    panels(dt); if(!session) return;
    // turning, everywhere
    spinning = false;
    if(m){
      if(set.turn === 'smooth'){ if(Math.abs(m.x) > 0.2 && Math.abs(m.x) > Math.abs(m.y)){ turn(-m.x * SMOOTH * dt); spinning = true; } }
      else if(Math.abs(m.x) > 0.7 && snapOK){ turn(m.x > 0 ? -SNAP : SNAP); snapOK = false; if(set.dim) dim.blink = 0.5; }
      if(Math.abs(m.x) < 0.35) snapOK = true;
    }
    const T = S.tin, play = S.mode === 'match' && M && M.me.alive && !S.paused && !S.adminOn, me = play ? M.me : null;
    if(!down(m, 0)) uiHeld = false;
    if(S.mode === 'match' && !S.adminOn && hit(o, 5)){ page = 'main'; G.setPaused(!S.paused); }
    if(!play){ Object.assign(T, { mx: 0, mz: 0, fire: false, aim: false, use: false, jump: false, down: false }); head.last = null; RL.rest(); return; }
    RL.tick(dt, S, me, m, o);
    T.mx = o ? o.x : 0; T.mz = o ? -o.y : 0;
    T.fire = down(m, 0) && !uiHeld; T.aim = down(o, 1) && !RL.busy(); T.jump = down(m, 4);
    const fly = S.fly && G.adminOK(); T.down = fly && down(m, 1); T.use = down(o, 0) && !overUI.off || (!fly && down(m, 1));
    if(hit(m, 4)) S.jumpPressed = true;
    if(hit(o, 3)) G.toggleMap();
    if(me.state === 'ground'){
      if(hit(m, 5)) G.setBuild(!S.build.on);
      if(hit(o, 4)){ if(S.build.on) G.cycleMat(); else if(RL.on()) RL.release(me); else G.startReload(me); }
      if(m && Math.abs(m.y) > 0.7 && Math.abs(m.y) > Math.abs(m.x) * 1.4 && flickOK){ flickOK = false; next(S, me, m.y > 0 ? 1 : -1); buzz(m, 0.25, 18); }
      if(!m || Math.abs(m.y) < 0.35) flickOK = true;
      // walking round your room walks your character (walls stop it, and you)
      if(head.last && me.onGround && !me.swim){
        const dx = (head.p.x - head.last.x) * scale, dz = (head.p.z - head.last.z) * scale, s = Math.sin(yaw), c = Math.cos(yaw);
        if(dx * dx + dz * dz < 0.25){ me.pos.x += dx * c + dz * s; me.pos.z += dz * c - dx * s; M.sys.pushOut(me.pos, 0.42, me.pos.y, me.pos.y + 2.06); M.objs.pushOut(me.pos, 0.42, me.pos.y); }
      }
    }
    (head.last = head.last || new V3()).copy(head.p);
    steady(dt, S, me, m, o); aim.bend = null; point();
    if(me.state === 'ground') realSwing(dt, S, me, m);
  }
  const PIECES = ['wall', 'floor', 'ramp', 'cone'];
  function next(S, me, by){
    if(S.build.on){ G.setBuild(true, PIECES[(PIECES.indexOf(S.build.piece) + by + 4) % 4]); return; }
    let n = me.sel; for(let i = 0; i < 6; i++){ n = (n + by + 6) % 6; if(n === 0 || me.slots[n - 1]) break; }
    G.select(me, n);
  }

  // ------------------------------------------------------------------ aiming: where the gun in your hand points
  // (in your play space, so moving about doesn't disturb it; a little smoothing takes out the shakes)
  function steady(dt, S, me, m, o){
    if(!m) return;
    const q = _q.copy(m.ray.quaternion), f = _a.copy(FWD).applyQuaternion(q);
    // your other hand on the barrel: the gun lies along the line between your hands
    let two = 0; const d = _b.set(0, 0, 0);
    if(o && S.tin.aim && G.curWeapon(me)){ d.copy(o.mesh.position).sub(m.mesh.position); const l = d.length(); if(l > 0.12 && d.multiplyScalar(1 / l).dot(f) > 0.6) two = 1; }
    aim.two = lerp(aim.two, two, ease(dt, 14));
    if(two) q.premultiply(new Q4().slerp(new Q4().setFromUnitVectors(f, d), aim.two));
    if(aim.fresh){ aim.lq.copy(q); aim.fresh = false; } else aim.lq.slerp(q, ease(dt, S.ads ? 24 : 55));
  }
  function point(){
    const m = main(); if(!m) return;
    aim.q.copy(rig.quaternion).multiply(aim.lq); aim.d.copy(FWD).applyQuaternion(aim.q);
    aim.p.copy(m.mesh.position).applyMatrix4(rig.matrixWorld).add(_c.set(0, 0.1, -0.04).multiplyScalar(scale).applyQuaternion(aim.q));
  }
  // (never from the far side of a wall you've put your hand through)
  function clear(to, me){
    const d = _c.copy(to).sub(head.w), l = d.length(); if(l < 0.01) return to;
    const h = G.trace(head.w.clone(), d.multiplyScalar(1 / l).clone(), l, me); return h ? head.w.clone().addScaledVector(d, Math.max(0.05, h.dist - 0.12)) : to;
  }
  VR.aimRay = ()=>{ const o = clear(aim.p.clone(), G.S().M.me); return { o, d: (aim.bend || aim.d).clone() }; };
  VR.muzzle = ()=> clear(aim.p.clone().addScaledVector(aim.d, 0.75 * GUN * scale), G.S().M.me);
  VR.aimYaw = ()=> Math.atan2(aim.d.x, aim.d.z);
  VR.aimPitch = ()=> Math.asin(clamp(aim.d.y, -1, 1));
  VR.eye = ()=> aim.p;
  // THUNDER+ auto aim can't turn your head: the shot bends to them when you point close by
  VR.bend = (ch)=>{ const d = new V3(ch.pos.x, ch.pos.y + (ch.state === 'ground' ? 1.35 : 1), ch.pos.z).sub(aim.p).normalize(); if(d.angleTo(aim.d) < 0.21) aim.bend = d; };
  VR.kick = (def)=>{ const s = clamp(0.35 + def.kick * 12, 0.35, 1); buzz(main(), s, 45); if(aim.two > 0.5) buzz(other(), s * 0.6, 40); };
  // the pickaxe, swung for real: the head of it moving fast enough hits what's there
  function realSwing(dt, S, me, m){
    const tip = _a.set(0, 0.36, -0.4).applyQuaternion(aim.lq).add(m ? m.mesh.position : aim.p); aim.swingT -= dt;
    if(m && aim.tip && me.sel === 0 && !S.build.on && dt > 0){
      const v = tip.distanceTo(aim.tip) / dt;
      if(v > 2.6 && v < 30 && aim.swingT <= 0 && me.fireCd <= 0){
        // (it lands in front of you, wherever in the swing it got going)
        aim.swingT = 0.5; const d = tip.clone().applyMatrix4(rig.matrixWorld).sub(head.w), l = Math.hypot(d.x, d.z); d.y = clamp(d.y, -0.5 * l, 0.1 * l);
        G.swingPickaxe(me, head.w.clone(), l > 0.12 ? d.normalize() : aim.d.clone()); me.swing = 0; buzz(m, 0.7, 60);
      }
    }
    (aim.tip = aim.tip || new V3()).copy(tip);
  }

  // ------------------------------------------------------------------ what you hold (tb.js has just put it in your character's hand)
  VR.held = function(me, it, building, dt){
    const S = G.S(), M = S.M, m = main(), sc = S.scene, o = me.gun;
    if(!m || building){ if(o) o.visible = false; me.pick.visible = false; return; }
    const put = (g, q, off, s)=>{ g.quaternion.copy(aim.q).multiply(q); g.position.copy(aim.p).add(_c.copy(off).multiplyScalar(scale).applyQuaternion(aim.q)); g.scale.setScalar(s * scale); g.userData.fp = true; g.visible = true; };
    const kick = S.kickT > 0 ? S.kickT / 0.08 : 0;
    if(me.sel === 0){
      const w = me.swing > 0 ? Math.sin(Math.min(1, (1 - me.swing / 0.52) * 1.5) * Math.PI) : 0;
      put(me.pick, _q.setFromEuler(new THREE.Euler(-0.85 - w * 1.1, 0, 0)).multiply(BACK), _b.set(0, -0.1, 0.04), 0.72);
    } else if(o && it){
      if(it.kind === 'weapon'){
        const rl = me.reload ? Math.sin(clamp(1 - me.reload.t / me.reload.total, 0, 1) * Math.PI) : 0;
        put(o, _q.setFromEuler(new THREE.Euler(kick * 0.1 - rl * 0.5, 0, rl * 0.5)).multiply(BACK), _b.set(0, kick * 0.01, kick * 0.05), GUN);
        RL.dress(o, it);
      } else put(o, _q.copy(BACK), _b.set(0, -0.02, -0.08), 0.5);
    }
    // where it'll hit: a ring on the spot, and a faint line to it
    const wpn = G.curWeapon(me), def = wpn && TB.Items.WEAPONS[wpn.w], r = VR.aimRay(), far = def ? Math.min(def.range, 220) : 7;
    if(!wpn && me.sel !== 0) return;
    const h = G.trace(r.o, r.d, far, me), l = h ? h.dist : far, scoped = !!(def && def.scope && S.ads);
    if(reticle.parent !== sc) sc.add(reticle, beam, lens, tag);
    hitT = Math.max(0, hitT - dt);
    const col = hitT > 0 ? (hitKill ? 0xff4040 : 0xffd23f) : S.lock && S.lock.alive ? 0xc8ff4d : h && h.ch ? 0xff6a6a : 0xffffff;
    if(def || h){
      reticle.visible = !scoped; reticle.position.copy(r.o).addScaledVector(r.d, l - 0.05);
      const dist = reticle.position.distanceTo(head.w); reticle.scale.setScalar(dist * (def ? 0.012 + Math.min(0.03, G.curSpread(me, def) * 0.35) : 0.008) * (hitT > 0 ? 1.5 : 1));
      reticle.quaternion.copy(S.camera.quaternion); reticle.children.forEach(c=> c.material.color.setHex(col));
    }
    if(!def) return;
    const mz = VR.muzzle(); beam.visible = !scoped; beam.position.copy(mz); beam.quaternion.setFromUnitVectors(FWD, r.d); beam.scale.set(1, 1, Math.max(0.1, Math.min(14, l - 0.7))); beam.material.color.setHex(col);
    // ammo, by the sights
    const step = me.reload ? null : RL.step(), s = wpn.mag + '|' + me.ammo[def.ammo] + '|' + !!me.reload + '|' + (step && step.t);
    if(s !== tag.key){
      tag.key = s; const x = tag.x; x.clearRect(0, 0, 256, 96); x.textAlign = 'center'; x.lineWidth = 8; x.strokeStyle = 'rgba(0,0,0,.75)';
      const T = (t, f, X, Y, c)=>{ x.font = f; x.strokeText(t, X, Y, 246); x.fillStyle = c; x.fillText(t, X, Y, 246); };
      if(me.reload) T('RELOADING', '900 40px ' + FONT, 128, 62, '#ffd23f');
      else if(step){ T(step.t, '900 38px ' + FONT, 128, 42, '#ffd23f'); T(wpn.mag + ' / ' + me.ammo[def.ammo], '800 32px ' + FONT, 128, 84, '#cfd6ea'); }
      else { T(String(wpn.mag), '900 74px ' + FONT, 92, 72, wpn.mag <= def.mag * 0.25 ? '#ff6a5a' : '#fff'); T('/ ' + me.ammo[def.ammo], '800 34px ' + FONT, 192, 70, '#cfd6ea'); }
      tag.tex.needsUpdate = true;
    }
    tag.visible = !scoped; tag.quaternion.copy(aim.q); tag.scale.setScalar(scale); tag.position.copy(aim.p).add(_c.set(0, 0.15, 0.06).multiplyScalar(scale).applyQuaternion(aim.q));
    // a sniper's scope: a little screen on the gun that shows what it's pointed at, close up
    if(scoped){
      lens.visible = true; lens.quaternion.copy(aim.q); lens.scale.setScalar(scale); lens.position.copy(aim.p).add(_c.set(0, 0.19, 0.06).multiplyScalar(scale).applyQuaternion(aim.q));
      if((lens.n = (lens.n || 0) + 1) % 2){
        const c = lens.cam; c.fov = 27 / def.zoom; c.far = S.camera.far; c.updateProjectionMatrix(); c.position.copy(mz); c.quaternion.copy(aim.q); c.updateMatrixWorld(true);
        lens.visible = false; R.setRenderTarget(lens.rt); flat(sc, c); R.setRenderTarget(null); lens.visible = true;
      }
    }
  };

  // ------------------------------------------------------------------ hits and hurts
  let hitT = 0, hitKill = false; const nums = [];
  VR.hit = (kill)=>{ hitT = kill ? 0.4 : 0.16; hitKill = !!kill; buzz(main(), kill ? 1 : 0.4, kill ? 120 : 25); };
  VR.hurt = (kind)=>{ dim.tint = 0.75; dim.mesh.material.uniforms.c.value.setHex(kind === 'storm' ? 0x8a3cff : kind === 'shield' ? 0x3aa0ff : 0xff2020); hands.forEach(h=> buzz(h, kind === 'storm' ? 0.3 : 0.8, 90)); };
  VR.dmg = function(p, n, shield, crit){
    const sc = G.S().scene; let s = nums.find(o=> !o.parent) || (nums.length < 10 ? null : nums[0]);
    if(!s){ const c = document.createElement('canvas'); c.width = 128; c.height = 64; const t = new THREE.CanvasTexture(c); s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false })); s.renderOrder = 45; s.userData = { x: c.getContext('2d'), t }; nums.push(s); }
    const x = s.userData.x; x.clearRect(0, 0, 128, 64); x.font = '900 52px ' + FONT; x.textAlign = 'center'; x.lineWidth = 8; x.strokeStyle = 'rgba(0,0,0,.8)'; x.strokeText(n, 64, 50); x.fillStyle = crit ? '#ffd23f' : shield ? '#6fd3ff' : '#fff'; x.fillText(n, 64, 50);
    s.userData.t.needsUpdate = true; s.userData.age = 0; s.userData.at = p.clone().add(_a.set((Math.random() - 0.5) * 0.7, 0.2, (Math.random() - 0.5) * 0.7)); sc.add(s);
  };
  // instead of the page's on-screen info (it's still brought up to date a few times a second: the panels read it)
  let hudT = 0;
  VR.hud = function(dt){
    if((hudT -= dt) <= 0){ hudT = 0.2; G.updateHud(0.2); }
    nums.forEach(s=>{ if(!s.parent) return; const u = s.userData; u.age += dt; if(u.age > 0.9){ s.parent.remove(s); return; } s.position.copy(u.at); s.position.y += u.age * 1.2; const d = s.position.distanceTo(head.w) * 0.09; s.scale.set(d, d / 2, 1); s.material.opacity = Math.min(1, (0.9 - u.age) * 4); });
  };

  // ------------------------------------------------------------------ things made once
  let reticle, beam, lens, tag, film, dim, board, stats, note;
  function build(){
    const skin = new THREE.Color((typeof Profile !== 'undefined' && Profile.skin) || '#f0b98d'), cloth = new THREE.Color((typeof Profile !== 'undefined' && Profile.shirt) || '#4dabf7');
    for(let i = 0; i < 2; i++){
      const ray = R.xr.getController(i), grip = R.xr.getControllerGrip(i), mesh = new THREE.Group();
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.095, 0.11), new THREE.MeshLambertMaterial({ color: skin })), cuff = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.1, 0.13), new THREE.MeshLambertMaterial({ color: cloth }));
      cuff.position.z = 0.12; mesh.add(palm, cuff);
      const laser = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, 1), new THREE.MeshBasicMaterial({ color: 0x4de3ff, depthTest: false, transparent: true, opacity: 0.8 })); laser.geometry.translate(0, 0, -0.5); laser.renderOrder = 62; laser.visible = false;
      rig.add(ray, grip, mesh, laser); hands.push({ ray, grip, mesh, laser, src: null, side: '', ok: false, now: [], was: [], x: 0, y: 0 });
    }
    if(board) return;
    const basic = (o)=> new THREE.MeshBasicMaterial(Object.assign({ transparent: true, depthTest: false, depthWrite: false, fog: false }, o));
    reticle = new THREE.Group(); [[0.75, 1], [0, 0.22]].forEach(([a, b])=>{ const m = new THREE.Mesh(new THREE.RingGeometry(a, b, 28), basic({ opacity: 0.9 })); m.renderOrder = 40; reticle.add(m); });
    beam = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.006, 1), basic({ opacity: 0.22, depthTest: true })); beam.geometry.translate(0, 0, -0.5); beam.frustumCulled = false;
    const plate = (w, h, W, H)=>{ const c = document.createElement('canvas'); c.width = W; c.height = H; const t = new THREE.CanvasTexture(c); t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), basic({ map: t })); m.tex = t; m.x = c.getContext('2d'); m.c = c; m.frustumCulled = false; return m; };
    tag = plate(0.16, 0.06, 256, 96); tag.renderOrder = 41;
    // the scope
    lens = new THREE.Group(); lens.rt = new THREE.WebGLRenderTarget(512, 512, { stencilBuffer: true }); lens.cam = new THREE.PerspectiveCamera(8, 1, 0.3, 3000);
    const rim = new THREE.Mesh(new THREE.RingGeometry(0.078, 0.09, 40), basic({ color: 0x0b0d14, opacity: 1 })), glass = new THREE.Mesh(new THREE.CircleGeometry(0.079, 40), basic({ map: lens.rt.texture, opacity: 1 })); glass.renderOrder = 42; rim.renderOrder = 43; lens.add(glass, rim);
    [[0.15, 0.0009], [0.0009, 0.15]].forEach(([a, b])=>{ const m = new THREE.Mesh(new THREE.PlaneGeometry(a, b), basic({ color: 0xff3030, opacity: 0.85 })); m.position.z = 0.0005; m.renderOrder = 44; lens.add(m); });
    // darker edges / a flash of colour when you're hurt
    dim = { k: 0, blink: 0, tint: 0, mesh: new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { k: { value: 0 }, tint: { value: 0 }, c: { value: new THREE.Color(0xff2020) } },
      vertexShader: 'varying vec2 v; void main(){ v = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 v; uniform float k, tint; uniform vec3 c; void main(){ float r = length(v), a = smoothstep(mix(1.5, 0.45, k), mix(2.0, 1.05, k), r) * min(1.0, k * 2.0), t = tint * (0.12 + 0.88 * smoothstep(0.25, 1.1, r)); gl_FragColor = vec4(c * (t / max(0.001, a + t)), min(1.0, a + t)); }' })) };
    dim.mesh.position.z = -1; dim.mesh.frustumCulled = false; dim.mesh.renderOrder = 50; dim.mesh.visible = false; cam.add(dim.mesh);
    // the cinema: a big screen in the dark
    film = { rt: new THREE.WebGLRenderTarget(1280, 720, { stencilBuffer: true }),   // (with a stencil, the depth is 24 bits: no stripes far away)
      scene: new THREE.Scene(), at: 0 }; film.scene.background = new THREE.Color(0x05060f);
    film.mesh = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 4.16), new THREE.MeshBasicMaterial({ map: film.rt.texture })); film.mesh.position.set(0, 2.35, -5.4);
    const ground = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.16, 48), new THREE.MeshBasicMaterial({ color: 0x4de3ff })); ground.rotation.x = -Math.PI / 2; film.scene.add(film.mesh, ground, new THREE.HemisphereLight(0xffffff, 0x8890a8, 1));
    const panel = (w, h, W, H, ord)=>{ const m = plate(w, h, W, H); m.w = w; m.h = h; m.btns = []; m.hover = -1; m.renderOrder = ord; m.visible = false; rig.add(m); return m; };
    board = panel(1.5, 1, 1000, 640, 60); stats = panel(0.25, 0.225, 600, 540, 52); note = panel(1.4, 0.42, 1000, 300, 55);
  }

  // ------------------------------------------------------------------ panels: pointing and pressing
  const overUI = { main: false, off: false };
  function meets(pn, h){
    const iq = _q.copy(pn.quaternion).invert(), o = _a.copy(h.ray.position).sub(pn.position).applyQuaternion(iq), d = _b.copy(FWD).applyQuaternion(h.ray.quaternion).applyQuaternion(iq);
    if(Math.abs(d.z) < 1e-4) return null; const t = -o.z / d.z; if(t < 0.02 || t > 6) return null;
    const x = o.x + d.x * t, y = o.y + d.y * t; if(Math.abs(x) > pn.w / 2 || Math.abs(y) > pn.h / 2) return null;
    return { t, x: (x / pn.w + 0.5) * pn.c.width, y: (0.5 - y / pn.h) * pn.c.height };
  }
  function panels(dt){
    // (what they say is read from the page a dozen times a second: plenty, and it leaves the headset its time)
    const S = G.S(), now = performance.now(), fresh = S.manual || now - (panels.at || 0) > 80; if(fresh){ panels.at = now; panels.pg = spec(S); }
    const pg = panels.pg; if((board.visible = !!pg)) drawBoard(pg, S);
    drawStats(dt, S); drawNote(dt, S, fresh);
    let hb = -1, hs = -1, press = null; overUI.main = overUI.off = false;
    hands.forEach(h=>{
      h.laser.visible = false; if(!h.ok) return;
      let pn = null, p = null;
      if(board.visible && (p = meets(board, h))) pn = board;
      else if(stats.visible && h.side === set.hand && (p = meets(stats, h)) && p.t < 1.2) pn = stats;
      if(!pn) return;
      const i = pn.btns.findIndex(b=> p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
      if(pn === stats && i < 0) return;
      overUI[h.side === set.hand ? 'main' : 'off'] = true;
      if(i >= 0){ if(pn === board) hb = i; else hs = i; if(h.now[0] && !h.was[0]) press = [h, pn.btns[i]]; }
      h.laser.visible = true; h.laser.position.copy(h.ray.position); h.laser.quaternion.copy(h.ray.quaternion); h.laser.scale.z = p.t;
    });
    if(overUI.main && down(main(), 0)) uiHeld = true;
    if(hb !== board.hover){ board.hover = hb; board.key = ''; if(hb >= 0) hands.forEach(h=>{ if(h.laser.visible) buzz(h, 0.12, 10); }); }
    if(hs !== stats.hover){ stats.hover = hs; stats.key = ''; }
    if(press){ buzz(press[0], 0.4, 25); try{ press[1].act(); }catch(e){ console.error(e); } if(board) board.key = ''; panels.at = 0; }
  }
  function box(x, X, Y, W, H, r){ x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r); x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath(); }
  function wrapText(x, t, w){ const out = []; let l = ''; String(t).split(' ').forEach(k=>{ if(l && x.measureText(l + ' ' + k).width > w){ out.push(l); l = k; } else l = l ? l + ' ' + k : k; }); if(l) out.push(l); return out; }
  const facing = (m, p)=> m.quaternion.setFromRotationMatrix(_m.lookAt(head.p, p, UP));

  // ---- what the board says: { t: title, l: lines, r: rows of buttons, map, low: under the cinema screen }
  let page = 'main';
  const words = (e)=> [...e.childNodes].map(n=> n.nodeType === 3 ? n.data : words(n)).join(' ');
  const text = (e)=> e ? words(e).replace(/\s+/g, ' ').replace(/ ([,.:!?])/g, '$1').trim() : '';
  const seen = (e)=>{ if(!e || e.hidden) return false; const r = e.getClientRects(); return r.length > 0 && +getComputedStyle(e).opacity > 0.05; };
  // the page's own buttons, on the board: pressing one here presses it there
  const mirror = (sel, tucked)=> $$(sel).filter(b=> !b.disabled && !b.hidden && (tucked || !b.closest('[hidden]'))).map(b=>({ t: text(b) || b.title, on: b.classList.contains('on'), act: ()=> b.click() }));
  const rows = (a, n)=>{ const out = []; for(let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };
  const go = (t, p)=>({ t, act: ()=>{ page = p; } });
  function options(S){
    return { t: '⚙️ VR SETTINGS', r: [
      [{ t: '✋ Left-handed', on: set.hand === 'left', act: ()=>{ set.hand = 'left'; aim.fresh = true; save(); } }, { t: '🤚 Right-handed', on: set.hand === 'right', act: ()=>{ set.hand = 'right'; aim.fresh = true; save(); } }],
      [{ t: '↪️ Snap turning', on: set.turn === 'snap', act: ()=>{ set.turn = 'snap'; save(); } }, { t: '🔄 Smooth turning', on: set.turn === 'smooth', act: ()=>{ set.turn = 'smooth'; save(); } }],
      [{ t: '🔫 Reload by hand', on: RL.on(), act: ()=>{ set.reload = 'real'; RL.forget(); save(); } }, { t: '🔘 Reload with ' + (set.hand === 'right' ? 'X' : 'A'), on: !RL.on(), act: ()=>{ set.reload = 'easy'; RL.forget(); save(); } }],
      [{ t: '😌 Dark edges while moving: ' + (set.dim ? 'ON' : 'OFF'), on: set.dim, act: ()=>{ set.dim = !set.dim; save(); } }],
      [{ t: '📏 Measure my height again', act: ()=>{ measured = false; board.placed = false; } }, go('‹ Back', 'main')]] };
  }
  function helpPage(){
    const R1 = set.hand === 'right', A = R1 ? 'A' : 'X', B = R1 ? 'B' : 'Y', X = R1 ? 'X' : 'A', Y = R1 ? 'Y' : 'B', m = R1 ? 'Right' : 'Left', o = R1 ? 'Left' : 'Right';
    return { t: '🎮 CONTROLS', l: [`${o} stick: move · ${m} stick: turn, up/down: next weapon`, `${m} trigger: shoot, swing, heal, place`, `${o} trigger (or ${m.toLowerCase()} grip): open chests, pick up`, `${o} grip: aim steady — put that hand on the barrel to hold the gun with both. Snipers: look into the scope`, `${A}: jump, leave the bus · ${B}: build on / off`, RL.on() ? `Reload: ${X} drops the magazine, your ${o.toLowerCase()} hand takes a new one from the pouch on your hip (grip), push it in — and if it was empty, pull the slide back` : `${X}: reload`,
      `${X} while building: wood, brick, metal · ${Y}: menu`, `Click the ${o.toLowerCase()} stick: map`, 'You can swing the pickaxe for real, and walk round your room'], r: [[go('‹ Back', 'main')]] };
  }
  function spec(S){
    if(S.cine && S.cine.stage === 2) return { low: true, l: ['.lvl', '.cap', '.duocap', '.note span'].map(q=> $('.tb-cine ' + q)).filter(e=> e && !e.closest('[hidden]')).map(text), r: [mirror('.tb-cine .btns button')] };
    if(S.mode === 'event') return { low: true, l: $$('.tbe-cap, .tbe-say, .tbe-title b').filter(seen).map(text).filter(Boolean), r: [$$('.tbe [data-e]').filter(seen).map(b=>({ t: text(b), act: ()=> b.click() }))] };
    if(S.mode === 'loading' || S.presim) return { t: '⚡ THUNDER BATTLE', l: [text($('#tbLoadingText')) || 'Loading…'] };
    if(page === 'settings' && (S.mode === 'lobby' || S.paused)) return options(S);
    if(page === 'help' && (S.mode === 'lobby' || S.paused)) return helpPage();
    if(S.mode === 'lobby'){
      if(S.launch) return null;
      if(!$('#tbRoyaleBox').hidden) return { t: '☄️ ULTIMATE ROYALE', l: [text($('#tbRoyaleBox p'))], r: [mirror('#tbRoyaleBox [data-ry]')] };
      if(!$('#tbWait').hidden) return { t: text($('#tbWait h2')), l: ['.set', '.who', '.cnt', '.hint', 'p'].map(q=> text($('#tbWait ' + q))).filter(Boolean), r: [mirror('#tbWait [data-w]')] };
      const m = $('#tbOnMsg'), click = (q)=> ()=>{ const e = $(q); if(e) e.click(); };
      const mode = (u, d)=> ()=>{ if(S.duo !== d) $('#tbDuo').click(); if(S.ult !== u) $('#tbUlt').click(); };
      return { t: '⚡ THUNDER BATTLE VR', l: [text($('.tb-sub'))].concat(m && !m.hidden ? ['⚠️ ' + text(m)] : []), r: [
        [{ t: '👤 Solo', on: !S.online, act: click('#tbModeSel [data-m=solo]') }, { t: '🌐 Online', on: S.online, act: click('#tbModeSel [data-m=online]') }],
        [{ t: '⚡ Battle Royale', on: !S.ult && !S.duo, act: mode(false, false) }, { t: '☄️ Ultimate', on: S.ult && !S.duo, act: mode(true, false) }].concat(TB.Duo ? [{ t: '📱 iPhone Duo', on: S.duo, act: mode(S.ult, true) }] : []),
        mirror('#tbBotLv [data-b]', true),
        mirror('#tbRoyale').map(b=>({ t: text($('#tbRoyale b')), c: '#a33bff', act: b.act })),
        [{ t: S.online ? 'PLAY ONLINE' : 'PLAY', big: true, act: click('#tbPlay') }],
        [go('🎮 Controls', 'help'), go('⚙️ Settings', 'settings'), { t: '🚪 Exit VR', act: VR.exit }]] };
    }
    if(S.mode === 'over'){
      if(!$('#tbResults').hidden) return { t: text($('#tbResults .place')) + '  ' + text($('#tbResults .title')), l: [text($('#tbResults .by'))].concat($$('#tbResults .grid > div').map(d=> text(d.querySelector('span')) + ': ' + text(d.querySelector('b'))).join(' · ')).concat($$('#tbResults .tb-xpwin span, #tbResults .tb-unlock b').map(text)).filter(Boolean), r: rows(mirror('#tbResults button'), 3) };
      if(!$('#tbSpec').hidden) return { low: true, l: [text($('#tbSpec')).replace(/Results$/, '')], r: [mirror('#tbSpec button')] };
      return null;
    }
    if(S.mode !== 'match') return null;
    if(S.adminOn) return { t: '🛡️ ADMIN TOOLS', l: [text($('#tbAdmin .off') || $('#tbAdmin .ft'))], small: true, r: $$('#tbAdmin .sec').reduce((a, s)=> a.concat(rows([...s.querySelectorAll('button')].filter(()=> G.adminOK()).map(b=>({ t: text(b), on: b.classList.contains('on'), act: ()=> b.click() })), 7)), []).concat([[{ t: '✕ Close', act: ()=> G.toggleAdmin(false) }]]) };
    if(S.mapOn) return { t: '🗺 MAP', map: true, r: [[{ t: 'Close', act: ()=> G.toggleMap(false) }]] };
    if(!S.paused) return null;
    const M = S.M, act = (a)=> ()=> G.pauseAction(a);
    return { t: 'MENU', l: [M.net ? 'The match goes on while this is open!' : ''].filter(Boolean), r: [
      [{ t: '▶ Resume', big: true, act: act('resume') }],
      [{ t: '🗺 Map', act: ()=>{ G.setPaused(false); G.toggleMap(true); } }, go('🎮 Controls', 'help'), go('⚙️ Settings', 'settings')],
      M.plus ? [{ t: '⚡ Auto aim', on: S.autoAim, act: act('aa') }, { t: '⚡ Auto shoot', on: S.autoShoot, act: act('as') }] : [],
      G.isAdmin() ? [{ t: '🛡️ Admin tools', c: '#8a35d6', act: act('admin') }] : [],
      [{ t: '🚪 Leave match', c: '#b3303c', act: act('leave') }, { t: 'Exit VR', act: VR.exit }]] };
  }
  function drawBoard(p, S){
    const pn = board, x = pn.x, W = 1000, r = (p.r || []).filter(a=> a && a.length), empty = !p.t && !(p.l && p.l.length) && !r.length;
    if(empty){ pn.visible = false; pn.btns = []; pn.says = []; pn.key = ''; return; }
    // (put in front of you when it opens; again if you've turned well away from it, or walked off)
    const a = wrap(Math.atan2(pn.position.x - head.p.x, pn.position.z - head.p.z) - head.local), d = Math.hypot(pn.position.x - head.p.x, pn.position.z - head.p.z), room = (p.low ? 'low' : S.mode) + (typeof where === 'string' ? where : 'match');
    const key = JSON.stringify([p.t, p.l, r.map(q=> q.map(b=> [b.t, !!b.on])), pn.hover, !!p.map]) + (p.map ? Math.floor(performance.now() / 250) : '');
    if(key !== pn.key){
      pn.key = key; pn.btns = []; pn.says = [p.t].concat(p.l || []).filter(Boolean);
      const rh = p.small ? 66 : 84; x.font = '700 30px ' + FONT;
      const lines = [].concat(...(p.l || []).map(t=> wrapText(x, t, W - 90)));
      const H = 30 + (p.t ? 74 : 0) + lines.length * 40 + (lines.length ? 14 : 0) + (p.map ? 720 : 0) + r.reduce((h, q)=> h + (q[0].big ? 118 : rh) + 14, 0) + 16;
      if(pn.c.height !== H){ pn.c.height = H; pn.tex.dispose(); pn.h = pn.w * H / W; pn.geometry.dispose(); pn.geometry = new THREE.PlaneGeometry(pn.w, pn.h); }
      x.clearRect(0, 0, W, H); box(x, 3, 3, W - 6, H - 6, 34); x.fillStyle = 'rgba(16,14,40,.93)'; x.fill(); x.strokeStyle = 'rgba(200,255,77,.5)'; x.lineWidth = 4; x.stroke();
      let y = 30; x.textAlign = 'center'; x.textBaseline = 'middle';
      if(p.t){ x.font = 'italic 900 50px ' + FONT; x.fillStyle = '#ffe27a'; x.fillText(p.t, W / 2, y + 34, W - 60); y += 74; }
      x.font = '700 30px ' + FONT; x.fillStyle = '#e6e9f7'; lines.forEach(t=>{ x.fillText(t, W / 2, y + 20, W - 60); y += 40; }); if(lines.length) y += 14;
      if(p.map){ x.drawImage($('#tbMapC'), W / 2 - 350, y, 700, 700); y += 720; }
      r.forEach(q=>{
        const h = q[0].big ? 118 : rh, w = (W - 60 - (q.length - 1) * 14) / q.length;
        q.forEach((b, i)=>{
          const X = 30 + i * (w + 14), n = pn.btns.length, hot = n === pn.hover;
          box(x, X, y, w, h, 18); x.fillStyle = b.big ? '#ffd23f' : b.on ? '#c8ff4d' : b.c || 'rgba(255,255,255,.13)'; x.fill();
          if(hot){ x.fillStyle = 'rgba(255,255,255,.25)'; x.fill(); x.strokeStyle = '#4de3ff'; x.lineWidth = 6; x.stroke(); }
          x.fillStyle = b.big || b.on ? '#1d1600' : '#fff'; x.font = '900 ' + (b.big ? 54 : p.small ? 24 : 31) + 'px ' + FONT; x.fillText(b.t, X + w / 2, y + h / 2 + 2, w - 18);
          pn.btns.push({ x: X, y, w, h, t: b.t, act: b.act });
        });
        y += h + 14;
      });
      pn.tex.needsUpdate = true;
    }
    if(!pn.placed || pn.room !== room || Math.abs(a) > 1.25 || d > 3.2){
      pn.placed = true; pn.room = room;
      const side = S.mode === 'lobby' && !p.low ? 0.62 : 0, g = head.local + side, dist = 1.75 / scale;   // (in the lobby: to your left, so you see yourself)
      pn.position.set(head.p.x + Math.sin(g) * dist, head.p.y - (p.low ? 0.75 : 0.06), head.p.z + Math.cos(g) * dist); facing(pn, pn.position);
    }
  }

  // ---- your stats, over your free hand: health, shield, map, storm, players, materials, and your slots (point + trigger picks one)
  const pics = {};
  const pic = (k)=>{ if(!pics[k]){ const u = TB.Items.icon(k); if(typeof u !== 'string') pics[k] = u; else { pics[k] = new Image(); pics[k].onload = ()=>{ stats.key = ''; }; pics[k].src = u; } } return pics[k]; };
  const paint = (x, k, X, Y, W, H)=>{ const i = pic(k); if(i && (i.width || i.naturalWidth) && i.complete !== false) x.drawImage(i, X, Y, W, H); };
  function drawStats(dt, S){
    const M = S.M, me = M && M.me, o = other(), on = !!(me && me.alive && S.mode === 'match' && !board.visible && o && !(S.tin.aim && G.curWeapon(me)) && !RL.close(G.curWeapon(me), o) && !S.cine);
    stats.visible = on; if(!on){ stats.btns = []; return; }
    stats.position.copy(o.mesh.position).add(_a.set(0, 0.18, 0)); facing(stats, stats.position);
    if((stats.t = (stats.t || 0) - dt) > 0 && stats.key) return; stats.t = 0.2;
    const st = G.stormTimer(), key = [Math.ceil(me.hp), Math.ceil(me.sh), M.alive, M.kills, st.secs | 0, me.sel, me.slots.map(s=> s ? (s.w || s.c) + s.r + (s.mag || s.n) : 0).join(), Object.values(me.mats).join(), S.build.on, S.build.piece, S.build.mat, stats.hover, Math.round(me.pos.x), Math.round(me.pos.z)].join('|');
    if(key === stats.key) return; stats.key = key; stats.btns = [];
    const x = stats.x, I = TB.Items; x.clearRect(0, 0, 600, 540); box(x, 3, 3, 594, 534, 30); x.fillStyle = 'rgba(12,14,32,.86)'; x.fill();
    x.textBaseline = 'middle'; x.textAlign = 'left';
    const fit = (t, w)=>{ x.font = '900 28px ' + FONT; while(t && x.measureText(t).width > w) t = t.slice(0, -1).trim(); return t; };
    const T = (t, X, Y, s, c, al)=>{ x.font = '900 ' + s + 'px ' + FONT; x.textAlign = al || 'left'; x.fillStyle = c || '#fff'; x.fillText(t, X, Y); };
    [['🛡', me.sh, '#3aa8ff'], ['✚', me.hp, '#4fd64a']].forEach(([i, v, c], n)=>{ const y = 26 + n * 50; T(i, 20, y + 16, 28); box(x, 62, y, 420, 32, 10); x.fillStyle = 'rgba(255,255,255,.14)'; x.fill(); if(v > 0){ box(x, 62, y, Math.max(20, 4.2 * v), 32, 10); x.fillStyle = c; x.fill(); } T(String(Math.ceil(v)), 498, y + 17, 34); });
    x.drawImage($('#tbMini'), 20, 136, 236, 236); x.strokeStyle = 'rgba(255,255,255,.7)'; x.lineWidth = 4; x.strokeRect(20, 136, 236, 236);
    T('🌀 ' + G.fmtT(st.secs), 280, 160, 34, st.label === 'Shrinking' ? '#d59bff' : '#fff'); T('👤 ' + M.alive, 280, 208, 34); T('🎯 ' + M.kills, 440, 208, 34);
    ['wood', 'brick', 'metal'].forEach((k, n)=>{ const X = 280 + n * 104; if(S.build.on && S.build.mat === k){ box(x, X - 4, 240, 98, 60, 12); x.fillStyle = 'rgba(200,255,77,.35)'; x.fill(); } paint(x, k, X, 246, 46, 46); T(String(me.mats[k]), X + 46, 272, 24); });
    T(S.build.on ? '🧱 ' + S.build.piece.toUpperCase().replace('CONE', 'ROOF') : fit(me.sel ? (me.slots[me.sel - 1] ? I.itemName(me.slots[me.sel - 1]) : '') : 'Pickaxe', 290), 280, 336, 28, '#ffe27a');
    for(let n = 0; n < 6; n++){
      const it = n ? me.slots[n - 1] : null, X = 20 + n * 95, rar = it && I.RAR[I.itemRar(it)], sel = me.sel === n && !S.build.on;
      box(x, X, 396, 86, 104, 14); x.fillStyle = rar ? rar.color : 'rgba(255,255,255,.12)'; x.globalAlpha = it ? 0.75 : 1; x.fill(); x.globalAlpha = 1;
      if(sel || stats.hover === stats.btns.length){ x.strokeStyle = sel ? '#fff' : '#4de3ff'; x.lineWidth = 6; x.stroke(); }
      if(!n || it) paint(x, n ? it.w || it.c : 'pickaxe', X + 10, 402, 66, 66); if(it) T(String(it.kind === 'weapon' ? it.mag : '×' + it.n), X + 43, 484, 24, '#fff', 'center');
      stats.btns.push({ x: X, y: 396, w: 86, h: 104, act: ()=>{ if(!n || me.slots[n - 1]) G.select(me, n); } });
    }
    stats.tex.needsUpdate = true;
  }

  // ---- messages in front of you: what the page's banners and prompts say, in a headset's words
  let said = [];
  function drawNote(dt, S, fresh){
    const M = S.M, me = M && M.me, L = fresh ? [] : said; said = L;
    if(fresh && me && S.mode === 'match' && !board.visible){
      const A = set.hand === 'right' ? 'A' : 'X', bus = $('#tbBus'), pr = $('#tbPrompt'), msg = $('#tbMsg'), mine = $$('#tbFeed .ln.me').pop();
      const say = (e, c, s)=>{ const t = (typeof e === 'string' ? e : text(e)).replace('TAP ⤒', 'PRESS ' + A).replace(/Press SPACE to jump out.*/, 'Press ' + A + ' to jump out').replace('⤒', A).trim(); if(t) L.push([t, c || '#fff', s || 40]); };
      if(!bus.hidden){ const sm = text(bus.querySelector('small')); say(sm ? text(bus).slice(0, -sm.length) : text(bus), '#ffe27a', 46); say(sm, '#cfd6ff', 28); }
      if(S.arrive) S.arrive.el.querySelectorAll('.tb-pill:not([hidden]) b, .cap:not([hidden])').forEach(e=> say(e, '#ffb3ec'));
      if(msg.classList.contains('on')) [...msg.children].forEach((e, n)=> say(e, n ? '#fff' : '#ffe27a', n ? 28 : 46));
      if(me.using) say($('#tbUseT'), '#9ff0c0', 34);
      else if(!pr.hidden && !S.build.on){ const it = pr.querySelector('.it'), lock = pr.querySelector('.lock'), c = it ? getComputedStyle(it).getPropertyValue('--c').trim() : ''; say(pr.querySelector('.it b'), c || '#fff', 38); L.push([(lock ? '🔒 ' : 'GRIP · ') + text(pr.querySelector('.it small')) + (pr.querySelector('em') ? ' · ' + text(pr.querySelector('em')) : ''), '#dfe4ff', 27]); }
      if(RL.lesson()){ note.x.font = '900 34px ' + FONT; wrapText(note.x, '🔫 ' + RL.lesson(), 700).forEach(t=> L.push([t, '#8ff0ff', 34])); }
      if(mine) say(mine, '#ffb0a0', 27);
      if(hands.some(h=> h.ok && h.src.hand)) L.push(['🎮 Pick up your controllers to play', '#ffe27a', 38]);
      if(S.stormK > 0.5) L.push(['🌀 IN THE STORM — GET TO THE SAFE ZONE', '#d59bff', 30]);
    }
    note.visible = L.length > 0; if(!L.length){ note.key = ''; return; }
    // (it drifts round after you, so it isn't stuck to your face)
    const off = wrap(head.local - (note.a == null ? head.local : note.a)); note.a = note.a == null || Math.abs(off) > 1.4 ? head.local : note.a + off * ease(dt, Math.abs(off) > 0.3 ? 4 : 0.6);
    const dist = 1.6 / scale; note.position.set(head.p.x + Math.sin(note.a) * dist, head.p.y - (RL.lesson() ? 0.12 : 0.5), head.p.z + Math.cos(note.a) * dist); facing(note, note.position);
    const key = JSON.stringify(L); if(key === note.key) return; note.key = key;
    const x = note.x; x.clearRect(0, 0, 1000, 300); x.textAlign = 'center'; x.textBaseline = 'alphabetic'; let y = 8;
    L.slice(0, 6).forEach(([t, c, s])=>{ y += s + 6; x.font = '900 ' + s + 'px ' + FONT; x.lineJoin = 'round'; x.lineWidth = s / 5; x.strokeStyle = 'rgba(8,8,24,.85)'; x.strokeText(t, 500, y, 960); x.fillStyle = c; x.fillText(t, 500, y, 960); });
    note.tex.needsUpdate = true;
  }

  // ------------------------------------------------------------------ test hooks
  VR._state = ()=>({ yaw, scale, where: typeof where === 'string' ? where : where ? 'match' : null, head: head.w.toArray(), aim: aim.d.toArray(), gun: aim.p.toArray(), two: aim.two, set, page, dim: dim && dim.k, tint: dim && dim.tint, film: !!(film && film.mesh.visible), lens: !!(lens && lens.visible), reticle: !!(reticle && reticle.visible), note: note && note.visible ? JSON.parse(note.key || '[]').map(l=> l[0]) : [], stats: !!(stats && stats.visible), board: board && board.visible ? { at: board.position.toArray(), q: board.quaternion.toArray(), w: board.w, h: board.h, W: board.c.width, H: board.c.height, btns: board.btns.map(b=>({ x: b.x, y: b.y, w: b.w, h: b.h, t: b.t })), says: board.says } : null });
  VR._stats = ()=> stats && stats.visible ? { at: stats.position.toArray(), q: stats.quaternion.toArray(), w: stats.w, h: stats.h, W: stats.c.width, H: stats.c.height, btns: stats.btns.map(b=>({ x: b.x, y: b.y, w: b.w, h: b.h })) } : null;
  VR._reload = ()=> RL._state(G.curWeapon(G.S().M.me));
  VR._press = (t)=>{ const p = spec(G.S()), b = p && [].concat(...(p.r || []).filter(Boolean)).find(q=> q.t.indexOf(t) >= 0); if(b) b.act(); return !!b; };
  check();
  if(navigator.xr && navigator.xr.addEventListener) navigator.xr.addEventListener('devicechange', check);
})();
