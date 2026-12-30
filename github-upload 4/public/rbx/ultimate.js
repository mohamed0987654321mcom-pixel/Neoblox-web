// rbx/ultimate.js — Lobby Avenue Ultimate: the Storm event, travel and the new lobby UI.
//
// THE STORM (a live event, the same moment for everyone): an admin schedules it (/event 10 →
// in 10 minutes, /event start → in 15 seconds). A countdown shows in the lobby; then storm
// clouds roll in, a giant vortex lowers over Lobby Avenue, rain, lightning strikes all over the
// island, an energy column charges at the plaza — and one huge bolt ZAPS the lobby. Out of the
// white flash comes Lobby Avenue Ultimate (rbx/ultimate-world.js), and it stays that way for
// everyone (the server remembers). /event skip goes straight there, /event reset goes back.
//
// TRAVEL: every game has an island. Pick one (Islands panel, the map, or walk up to it) and you
// get directions: a glowing path on the water, a light beam over the island, a compass with the
// distance. Get there by motor boat (drive it, or let it drive you), by seaplane (a short flight
// that lands at the island's dock), or swim. Walk into an island's portal to play.
//
// Everyone arrives through a portal: when you (or anyone) comes into the lobby, a ring opens and
// you step out of it — in the old lobby too.
'use strict';
(function(){
  const NU = window.NeoUltimate = window.NeoUltimate || {};
  const W = NU.World;
  const V3 = THREE.Vector3, TAU = Math.PI * 2;
  const $ = (q, r)=> (r || document).querySelector(q);
  const esc = (t)=> String(t == null ? '' : t).replace(/[&<>"']/g, c=>({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const toast = (m)=>{ try{ showToast(m); }catch(e){} };
  const clamp = (v, a, b)=> Math.max(a, Math.min(b, v));
  const sm = (a, b, x)=>{ const t = clamp((x - a) / (b - a), 0, 1); return t*t*(3 - 2*t); };
  const angDiff = (a, b)=> Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const touch = ()=> typeof isTouchDevice === 'function' && isTouchDevice();
  // the lobby on the continent (rbx/lobby-avenue.js): districts along one avenue instead of islands
  const AV = ()=> window.NeoAvenue && NeoAvenue.on && NeoAvenue.on() ? NeoAvenue : null;
  // (two decimals: the districts are 230 m apart, so "156 km" for all of them would say nothing)
  const far = (m)=> m < 2000 ? Math.round(m).toLocaleString('en-US') + ' m' : (m / 1000).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' km';
  // where everything in the list is, by its key: a district, the plaza, or the capital of a country ('c:' and its parcel)
  const NC = ()=> window.NeoCountries && NeoCountries.list ? NeoCountries : null, placeOf = (k)=>{ if(k.slice(0, 2) === 'c:'){ const c = NC() && NC().get(k.slice(2)); return c ? { x: c.x, z: c.z } : null; } return W.islands.find(x=> x.key === k) || null; };
  const landSig = ()=> NC() && window.NeoAvenue && NeoAvenue.on() ? NC().list().map(c=> c.parcelId + c.countryName + c.accentColor + JSON.stringify(c.flag) + c.game.title).join('|') : ''; let landWas = '';
  const hubName = ()=> AV() ? 'Avenue Plaza' : 'Avenue Island', placeWord = ()=> AV() ? ' District' : ' Island';

  // ------------------------------------------------------------------ the event's clock
  const EV = { ZAP: 24.5, SWAP: 25.2, END: 36 }; // seconds after the storm starts
  let ev = { phase: 'idle', at: 0 }, offset = 0, preview = false;
  const serverNow = ()=> Date.now() + offset;
  const evT = ()=> (serverNow() - ev.at) / 1000;
  NU.onEvent = function(m){
    if(!m) return;
    ev = { phase: m.phase || 'idle', at: +m.at || 0 };
    if(typeof m.now === 'number') offset = m.now - Date.now();
  };
  NU.isUltimate = ()=> preview || ev.phase === 'done' || (ev.phase === 'scheduled' && ev.at > 0 && evT() >= EV.SWAP);
  NU.on = ()=> !!App.lobbyUltimate;
  NU._ev = ()=> ({ phase: ev.phase, t: evT() });

  // admin chat commands
  NU.command = function(raw){
    const parts = raw.trim().split(/\s+/), arg = (parts[1] || '').toLowerCase();
    const isAdmin = typeof Admin !== 'undefined' && Admin.isAdmin;
    if(!arg){
      if(ev.phase === 'scheduled' && evT() < 0) toast('⚡ The Storm starts in ' + fmtClock(-evT()));
      else if(NU.isUltimate()) toast('🏝️ Lobby Avenue Ultimate is here' + (preview ? ' (preview on this device)' : ''));
      else toast('⚡ No Storm scheduled' + (isAdmin ? ' — /event 10 (minutes), /event start, /event skip, /event reset, /event preview' : ''));
      return true;
    }
    if(!isAdmin){ toast('🔒 /event is admin-only — use /admin <password> first'); return true; }
    if(arg === 'preview'){
      preview = !preview;
      toast(preview ? '👀 Previewing Lobby Avenue Ultimate (only on this device)' : 'Preview off');
      if(App.mode === 'lobby') goToLobby();
      return true;
    }
    if(typeof Net === 'undefined' || !Net.connected){ toast('The Storm needs the live server'); return true; }
    if(arg === 'start' || arg === 'now') netSend({ t:'lobby_event_admin', action:'schedule', seconds: 15 });
    else if(arg === 'skip') netSend({ t:'lobby_event_admin', action:'skip' });
    else if(arg === 'reset') netSend({ t:'lobby_event_admin', action:'reset' });
    else if(isFinite(+arg) && +arg > 0) netSend({ t:'lobby_event_admin', action:'schedule', seconds: Math.round(+arg * 60) });
    else toast('Usage: /event 10 (minutes) · /event start · /event skip · /event reset · /event preview');
    return true;
  };
  function fmtClock(s){ s = Math.max(0, Math.ceil(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); }

  // ------------------------------------------------------------------ building the new lobby
  const COLORS = [0x4de3ff, 0xb06bff, 0x69db7c, 0xff922b, 0xf06595, 0x15aabf, 0xfab005, 0x845ef7, 0x20c997, 0x339af0];
  const BUILTIN = [
    { key: 'sky', name: 'Sky Rush', creator: null, ref: { kind: 'builtin', id: 'skyrush' }, color: 0xff5c72 },
    { key: 'battle', name: 'Thunder Battle', creator: null, ref: { kind: 'builtin', id: 'thunderbattle' }, color: 0xffd23f },
    { key: 'race', name: 'NeoNitro', creator: null, ref: { kind: 'builtin', id: 'neonitro' }, color: 0x29e7ff },
  ];
  let community = [];
  NU.buildScene = function(){
    teardownScene();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 3200);
    App.scene = scene; App.camera = camera;
    App.lobbyBus = null; App.portals = [];
    App.communityPortalAnchor = { x: 0, z: 0, spread: 0 }; App.communityPortals = [];
    W.build(scene, camera, App.renderer);
    App.lobbyUltimate = true;
    setGames();
    if(NU.Life) NU.Life.start(scene);
    return scene;
  };
  function gamesList(){
    let list = community.slice();
    // most popular first when the home page knows the numbers
    try{
      if(window.NeoHome && NeoHome.vrGames){ const order = NeoHome.vrGames().map(g=> g.key); list.sort((a, b)=> (order.indexOf(String(a.id)) + 1 || 999) - (order.indexOf(String(b.id)) + 1 || 999)); }
    }catch(e){}
    return BUILTIN.concat(list.slice(0, W.SLOTS - BUILTIN.length).map((w, i)=> ({
      key: String(w.id), name: String(w.name || 'Untitled').slice(0, 40), creator: w.authorName || 'a builder', ref: { kind: 'community', id: w.id, data: w }, color: COLORS[i % COLORS.length],
    })));
  }
  NU.refreshPortals = function(){ if(W.ready()) App.portals = W.portalMarkers().map(m=>{ const o = new THREE.Object3D(); o.userData = { x: m.x, z: m.z, worldRef: m.worldRef }; return o; }); };
  function setGames(){
    if(!W.ready()) return;
    const changed = W.setGames(gamesList());
    NU.refreshPortals();
    if(target){ const again = W.islands.find(is=> is.key === target.key); setTarget(again || null, true); }
    if(changed !== false) renderIslands();
  }
  NU.setCommunity = function(worlds){ community = (worlds || []).filter(w=> w && w.id); setGames(); };

  NU.teardown = function(){
    stopRide(true);
    clearRoute();
    if(NU.Life) NU.Life.stop();
    if(App.lobbyUltimate){ W.dispose(); App.lobbyUltimate = false; }
    storm = null; arrivals.length = 0; foams.length = 0; boatsAdrift.length = 0;
    stopSounds();
    exitUi();
  };

  // ------------------------------------------------------------------ entering the lobby
  NU.onEnterLobby = function(){
    const p = App.player;
    if(App.lobbyUltimate){
      enterUi();
      const at = AV() && AV().arrive();
      if(p){ if(at){ p.pos.set(at.x, at.y, at.z); App.yaw = at.yaw; App.pitch = at.pitch; } else p.pos.set(0, W.TOP, 7); p.rig.group.position.copy(p.pos); }
      const inShow = ev.phase === 'scheduled' && evT() >= EV.SWAP && evT() < EV.END;
      if(!inShow && !preview){
        try{ if(!localStorage.getItem('nb_ult_seen')){ localStorage.setItem('nb_ult_seen', '1'); setTimeout(()=> toast(AV() ? '🌍 Welcome to Lobby Avenue! Every game has a district. E: planes and cars · M: the whole continent' : '⚡ The Storm turned the lobby into Lobby Avenue Ultimate! Every game has its own island 🏝️'), 900); } }catch(e){}
      }
    } else exitUi();
    if(p) NU.arrive(p.rig, p.pos);
    lobbyEnteredAt = performance.now();
  };
  let lobbyEnteredAt = 0;

  // ------------------------------------------------------------------ arriving through a portal
  const arrivals = [];
  let ringGeo = null;
  NU.arrive = function(rig, pos){
    if(!App.scene || !rig) return;
    if(!ringGeo) ringGeo = new THREE.TorusGeometry(1.3, 0.09, 8, 40);
    const g = new THREE.Group();
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xc8ff4d, transparent: true }));
    const swirl = new THREE.Mesh(new THREE.CircleGeometry(1.25, 40), W && W.swirlMaterial ? W.swirlMaterial(0x4de3ff) : new THREE.MeshBasicMaterial({ color: 0x4de3ff, transparent: true, opacity: 0.6 }));
    const flash = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    g.add(ring, swirl, flash);
    g.position.set(pos.x, pos.y + 1.15, pos.z);
    g.rotation.y = (App.yaw || 0);
    g.scale.setScalar(0.01);
    App.scene.add(g);
    rig.group.scale.setScalar(0.01);
    arrivals.push({ g, rig, t0: performance.now(), swirl, flash, ring });
    try{ SFX.portal(); }catch(e){}
  };
  NU.maybeArrive = function(av, peer){
    if(!av || !peer || !peer.arrivedAt) return;
    if(Date.now() - peer.arrivedAt > 4000 || performance.now() - lobbyEnteredAt < 1500) return;
    NU.arrive(av.rig, av.rig.group.position);
  };
  function tickArrivals(){
    const now = performance.now();
    for(let i = arrivals.length - 1; i >= 0; i--){
      const a = arrivals[i], t = (now - a.t0) / 1000;
      const open = sm(0, 0.35, t) * (1 - sm(1.15, 1.6, t));
      a.g.scale.setScalar(Math.max(0.01, open));
      a.g.position.x = a.rig.group.position.x; a.g.position.z = a.rig.group.position.z;
      if(a.swirl.material.uniforms) a.swirl.material.uniforms.uTime.value = t * 2;
      a.flash.material.opacity = Math.max(0, 0.7 - Math.abs(t - 0.45) * 2.5);
      a.flash.scale.setScalar(0.5 + t * 2);
      a.rig.group.scale.setScalar(Math.max(0.01, sm(0.25, 0.75, t)));
      if(t > 1.7){ a.rig.group.scale.setScalar(1); if(a.g.parent) a.g.parent.remove(a.g); arrivals.splice(i, 1); }
    }
  }

  // ------------------------------------------------------------------ sounds (made here)
  let noiseBuf = null, rainNode = null, engine = null;
  function ac(){ try{ return typeof actx === 'function' ? actx() : null; }catch(e){ return null; } }
  function vol(){ return (App.settings && App.settings.volume !== undefined) ? App.settings.volume : 1; }
  function noise(ctx){
    if(noiseBuf) return noiseBuf;
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); let last = 0;
    for(let i = 0; i < d.length; i++){ const w = Math.random()*2 - 1; last = (last + 0.02*w) / 1.02; d[i] = w*0.5 + last*3.5; }
    return noiseBuf;
  }
  function thunder(delay, power){
    const ctx = ac(); if(!ctx) return;
    const t0 = ctx.currentTime + (delay || 0);
    const src = ctx.createBufferSource(); src.buffer = noise(ctx);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260 + power*500;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.5 * power * vol() + 0.001, t0 + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.6 + power*1.4);
    src.connect(lp); lp.connect(g); g.connect(ctx.destination); src.start(t0); src.stop(t0 + 3.2);
    const crack = ctx.createBufferSource(); crack.buffer = noise(ctx);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
    const g2 = ctx.createGain(); g2.gain.setValueAtTime(0.3 * power * vol() + 0.001, t0); g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);
    crack.connect(hp); hp.connect(g2); g2.connect(ctx.destination); crack.start(t0); crack.stop(t0 + 0.3);
  }
  function rain(level){
    const ctx = ac(); if(!ctx) return;
    if(!rainNode && level > 0.01){
      const src = ctx.createBufferSource(); src.buffer = noise(ctx); src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.6;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(bp); bp.connect(g); g.connect(ctx.destination); src.start();
      rainNode = { src, g };
    }
    if(rainNode) rainNode.g.gain.value = level * 0.16 * vol();
  }
  function engineSound(level, pitch){
    const ctx = ac(); if(!ctx) return;
    if(!engine && level > 0.01){
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
      const g = ctx.createGain(); g.gain.value = 0;
      o.connect(lp); lp.connect(g); g.connect(ctx.destination); o.start();
      engine = { o, g };
    }
    if(engine){ engine.g.gain.value = level * 0.035 * vol(); engine.o.frequency.value = pitch; }
  }
  function stopSounds(){
    try{ if(rainNode){ rainNode.src.stop(); rainNode = null; } }catch(e){ rainNode = null; }
    try{ if(engine){ engine.o.stop(); engine = null; } }catch(e){ engine = null; }
  }

  // ------------------------------------------------------------------ THE STORM (on the old lobby)
  let storm = null;
  function swirlTexture(){
    const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(N/2, N/2, 10, N/2, N/2, N/2);
    g.addColorStop(0, 'rgba(190,150,255,0.95)'); g.addColorStop(0.08, 'rgba(70,50,120,0.95)'); g.addColorStop(0.5, 'rgba(34,30,52,0.92)'); g.addColorStop(1, 'rgba(20,18,30,0)');
    x.fillStyle = g; x.fillRect(0, 0, N, N);
    x.globalCompositeOperation = 'source-atop';
    for(let arm = 0; arm < 7; arm++){
      x.beginPath();
      for(let t = 0; t < 1; t += 0.01){ const r = 20 + t * N * 0.48, a = arm / 7 * TAU + t * 5.5; const px = N/2 + Math.cos(a)*r, py = N/2 + Math.sin(a)*r; t === 0 ? x.moveTo(px, py) : x.lineTo(px, py); }
      x.strokeStyle = 'rgba(120,100,170,0.35)'; x.lineWidth = 26; x.stroke();
    }
    const t = new THREE.CanvasTexture(c); return t;
  }
  function makeBolt(from, to, thick){
    // a jagged bolt: midpoints pushed sideways, a branch or two
    let pts = [from.clone(), to.clone()];
    for(let lv = 0; lv < 6; lv++){
      const out = [pts[0]];
      for(let i = 0; i < pts.length - 1; i++){
        const a = pts[i], b = pts[i+1], m = a.clone().add(b).multiplyScalar(0.5), len = a.distanceTo(b);
        m.x += (Math.random() - 0.5) * len * 0.45; m.z += (Math.random() - 0.5) * len * 0.45; m.y += (Math.random() - 0.5) * len * 0.12;
        out.push(m, b);
      }
      pts = out;
    }
    const g = new THREE.Group();
    const path = new THREE.CurvePath(); for(let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i+1]));
    const core = new THREE.Mesh(new THREE.TubeGeometry(path, pts.length * 2, 0.1 * thick, 4, false), new THREE.MeshBasicMaterial({ color: 0xeef4ff }));
    const glow = new THREE.Mesh(new THREE.TubeGeometry(path, pts.length, 0.55 * thick, 5, false), new THREE.MeshBasicMaterial({ color: 0x9b7cff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    g.add(core, glow);
    // a branch
    const k = Math.floor(pts.length * (0.3 + Math.random()*0.3)), s = pts[k];
    const e = s.clone().add(new V3((Math.random() - 0.5) * 10, -6 - Math.random()*6, (Math.random() - 0.5) * 10));
    const bp = new THREE.CurvePath(); bp.add(new THREE.LineCurve3(s, s.clone().lerp(e, 0.5).add(new V3(Math.random() - 0.5, 0, Math.random() - 0.5)))); bp.add(new THREE.LineCurve3(bp.curves[0].v2, e));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(bp, 8, 0.06 * thick, 4, false), core.material));
    return g;
  }
  function stormStart(){
    const sc = App.scene; if(!sc) return null;
    const s = { group: new THREE.Group(), bolts: [], scorches: [], next: 5, zapped: false, shake: 0 };
    sc.add(s.group);
    // darkness closing in, the fog turning stormy
    s.dark = new THREE.Mesh(new THREE.SphereGeometry(180, 24, 16), new THREE.MeshBasicMaterial({ color: 0x17152a, side: THREE.BackSide, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    s.dark.renderOrder = -5; s.group.add(s.dark);
    s.fog0 = sc.fog ? { c: sc.fog.color.clone(), n: sc.fog.near, f: sc.fog.far } : null;
    s.lights = []; sc.traverse(o=>{ if(o.isLight) s.lights.push({ o, i: o.intensity }); });
    // the vortex
    s.vortex = new THREE.Mesh(new THREE.CircleGeometry(85, 64), new THREE.MeshBasicMaterial({ map: swirlTexture(), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    s.vortex.rotation.x = Math.PI/2; s.group.add(s.vortex);
    s.eye = new THREE.PointLight(0xa58bff, 0, 120); s.group.add(s.eye);
    // rain around the camera
    const N = touch() ? 700 : 1500, rp = new Float32Array(N * 6);
    for(let i = 0; i < N; i++){ const x = (Math.random() - 0.5) * 60, y = Math.random() * 34, z = (Math.random() - 0.5) * 60; rp.set([x, y, z, x - 0.15, y - 0.9, z], i*6); }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    s.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xb4bfe0, transparent: true, opacity: 0, depthWrite: false }));
    s.rain.frustumCulled = false; s.group.add(s.rain);
    // the energy column that charges up at the plaza
    s.column = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 70, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xc9b8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    s.column.position.set(0, 35, 0); s.group.add(s.column);
    s.flashLight = new THREE.PointLight(0xdcd6ff, 0, 60); s.group.add(s.flashLight);
    // a dark storm tint over everything (drawn last), lit up by each flash
    s.tint = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ color: 0x120d24, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false }));
    s.tint.renderOrder = 9990; s.tint.frustumCulled = false; s.group.add(s.tint);
    return s;
  }
  function strike(s, x, z, power, sky){
    const from = new V3(x + (Math.random() - 0.5) * 20, sky || 42, z + (Math.random() - 0.5) * 20), to = new V3(x, 0.05, z);
    const b = makeBolt(from, to, power); b.userData.t = 0; b.userData.life = 0.22 + power * 0.12;
    b.traverse(o=>{ if(o.isMesh){ o.renderOrder = 9995; o.frustumCulled = false; } });
    s.lit = 1;
    s.group.add(b); s.bolts.push(b);
    s.flashLight.position.set(x, 4, z); s.flashLight.intensity = 5 * power; s.flashAt = performance.now();
    const sc = new THREE.Mesh(new THREE.CircleGeometry(1.2 + power, 20), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.75, depthWrite: false }));
    sc.rotation.x = -Math.PI/2; sc.position.set(x, 0.06, z); s.group.add(sc); s.scorches.push({ m: sc, t: 0 });
    const cam = App.camera ? App.camera.position : new V3();
    thunder(Math.min(1.2, Math.hypot(cam.x - x, cam.z - z) / 60), power);
    s.shake = Math.max(s.shake, 0.18 * power);
  }
  function stormTick(dt, e){
    if(!storm) storm = stormStart();
    const s = storm; if(!s) return;
    const k = sm(0, 6, e), sc = App.scene, cam = App.camera;
    s.dark.material.opacity = 0.86 * k;
    if(cam){
      s.dark.position.copy(cam.position); s.rain.position.set(cam.position.x, 0, cam.position.z);
      s.tint.position.copy(cam.position).add(new V3(0, 0, -0.2).applyQuaternion(cam.quaternion)); s.tint.quaternion.copy(cam.quaternion);
    }
    s.lit = (s.lit || 0) * Math.pow(0.002, dt);
    s.tint.material.opacity = Math.max(0, 0.5 * k - 0.45 * s.lit);
    if(sc.fog && s.fog0){ sc.fog.color.copy(s.fog0.c).lerp(new THREE.Color(0x221d36), k); sc.fog.near = s.fog0.n * (1 - 0.5*k); sc.fog.far = s.fog0.f * (1 - 0.35*k); }
    s.lights.forEach(l=>{ if(l.o !== s.eye && l.o !== s.flashLight) l.o.intensity = l.i * (1 - 0.68*k); });
    s.vortex.material.opacity = 0.95 * k;
    s.vortex.position.y = 62 - 24 * k;
    s.vortex.rotation.z += dt * (0.15 + 0.5 * sm(16, 24, e));
    s.eye.position.set(0, s.vortex.position.y - 3, 0);
    s.eye.intensity = k * (1.2 + Math.sin(e*3)*0.4) + sm(18, 24.5, e) * 4;
    // rain falls
    s.rain.material.opacity = 0.55 * sm(2, 7, e);
    const P = s.rain.geometry.attributes.position, a = P.array, fall = 38 * dt;
    for(let i = 0; i < a.length; i += 6){ a[i+1] -= fall; a[i+4] -= fall; if(a[i+4] < 0){ a[i+1] += 34; a[i+4] += 34; } }
    P.needsUpdate = true;
    rain(sm(2, 7, e));
    // lightning, faster and faster, then everything aims at the plaza
    if(e >= s.next && e < EV.ZAP){
      const charge = sm(18, 24, e);
      const r = (1 - charge*0.7) * (6 + Math.random()*16), a2 = Math.random()*TAU;
      strike(s, Math.cos(a2)*r, Math.sin(a2)*r, 0.8 + Math.random()*0.5 + charge*0.4);
      s.next = e + (1.5 - 1.15 * sm(5, 20, e)) * (0.6 + Math.random()*0.8);
    }
    s.column.material.opacity = 0.55 * sm(18, 24, e) * (0.75 + 0.25*Math.sin(e*30));
    const cr = 0.3 + sm(18, 24.5, e) * 3.2; s.column.scale.set(cr, 1, cr);
    // THE ZAP
    if(e >= EV.ZAP && !s.zapped){
      s.zapped = true;
      strike(s, 0, 0, 3.2, 70);
      thunder(0, 2.2);
      flash(1, 0.6);
      s.shake = 0.9;
    }
    // bolts flicker out, scorch marks fade
    for(let i = s.bolts.length - 1; i >= 0; i--){ const b = s.bolts[i]; b.userData.t += dt; b.visible = Math.random() > 0.25; if(b.userData.t > b.userData.life){ s.group.remove(b); b.traverse(o=>{ if(o.geometry) o.geometry.dispose(); }); s.bolts.splice(i, 1); } }
    s.scorches.forEach(x=>{ x.t += dt; x.m.material.opacity = 0.75 * (1 - sm(4, 9, x.t)); });
    if(s.flashAt) s.flashLight.intensity *= Math.pow(0.0005, dt);
    // shake the camera
    if(cam && s.shake > 0.002){ cam.position.x += (Math.random() - 0.5) * s.shake; cam.position.y += (Math.random() - 0.5) * s.shake; cam.position.z += (Math.random() - 0.5) * s.shake; }
    s.shake *= Math.pow(0.02, dt);
    cam && s.shake > 0.3 && cam.updateMatrixWorld();
  }

  // full-screen flash + the big title
  function flash(to, secs){ const f = $('#nuFlash'); if(!f) return; f.style.transition = 'opacity ' + (secs || 0.4) + 's ease'; f.style.opacity = String(to); }
  function title(show){ const t = $('#nuTitle'); if(t) t.classList.toggle('on', !!show); }

  // ------------------------------------------------------------------ the lobby UI
  let ui = null;
  function ensureUi(){
    if(ui) return ui;
    const root = document.createElement('div'); root.id = 'nuUi';
    root.innerHTML = `
      <div class="nu-countdown" id="nuCountdown" hidden><span class="bolt">⚡</span><span>THE STORM ARRIVES IN</span><b id="nuCountdownT">0:00</b></div>
      <div class="nu-flash" id="nuFlash"></div>
      <div class="nu-title" id="nuTitle"><div class="t1">LOBBY AVENUE</div><div class="t2">ULTIMATE</div><div class="t3">Every game has its own island — take a boat, catch a flight, or swim 🏝️</div></div>
      <div class="nu-ult" id="nuUlt" hidden>
        <div class="nu-isl" id="nuIsl">
          <button class="nu-isl-h" id="nuIslToggle"><span>🏝️ ISLANDS</span><small>Pick a game — we'll show you the way</small><i>▾</i></button>
          <div class="nu-isl-list" id="nuIslList"></div>
        </div>
        <div class="nu-compass" id="nuCompass" hidden>
          <span class="arr" id="nuArr">➤</span>
          <span class="nm"><b id="nuTgtName"></b><small id="nuTgtDist"></small></span>
          <button data-a="boat" title="Take a boat">🚤 Boat</button><button data-a="fly" title="Take a flight">✈️ Fly</button><button data-a="x" title="Stop directions">✕</button>
        </div>
        <div class="nu-drive" id="nuDrive" hidden>
          <span class="spd"><b id="nuSpd">0</b><small id="nuSpdU">knots</small></span>
          <span class="msg" id="nuDriveMsg"></span>
          <button data-a="auto" id="nuAuto">🧭 Auto</button><button data-a="exit" id="nuExit">⬅ Get off</button>
        </div>
        <button class="nu-prompt" id="nuPrompt" hidden></button>
        <div class="nu-map" id="nuMapWrap"><canvas id="nuMap" width="180" height="180"></canvas><div class="nu-map-n">N</div></div>
      </div>`;
    document.body.appendChild(root);
    ui = root;
    $('#nuIslToggle').addEventListener('click', ()=> $('#nuIsl').classList.toggle('closed'));
    $('#nuCompass').addEventListener('click', (e)=>{ const a = e.target.dataset && e.target.dataset.a; if(a === 'boat'){ if(AV()) AV().callCar(); else takeBoat(); } else if(a === 'fly'){ if(AV()) AV().toTarget(target); else takeFlight(); } else if(a === 'x') setTarget(null); });
    $('#nuDrive').addEventListener('click', (e)=>{ const a = e.target.dataset && e.target.dataset.a; if(a === 'auto') toggleAuto(); else if(a === 'exit') getOff(); });
    $('#nuPrompt').addEventListener('click', ()=> interact());
    $('#nuMap').addEventListener('click', (e)=>{
      if(AV()){ AV().openMap(); return; }
      const r = e.currentTarget.getBoundingClientRect(), mx = (e.clientX - r.left) / r.width * 2 - 1, my = (e.clientY - r.top) / r.height * 2 - 1;
      const wx = mx * MAP_R, wz = my * MAP_R;
      let best = null, bd = 30; W.islands.forEach(is=>{ const d = Math.hypot(is.x - wx, is.z - wz) - is.r; if(d < bd){ bd = d; best = is; } });
      if(best) setTarget(best);
    });
    window.addEventListener('keydown', onKey);
    return ui;
  }
  function onKey(e){
    if(App.mode !== 'lobby' || !App.lobbyUltimate || App.overlayOpen) return;
    const tg = e.target; if(tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable)) return;
    if(e.code === 'KeyE'){ interact(); }
    else if(e.code === 'KeyT' && ride && ride.kind === 'boat'){ toggleAuto(); }
  }
  function enterUi(){
    ensureUi();
    document.body.classList.add('nu-ult');
    $('#nuUlt').hidden = false;
    const st = document.querySelector('#namePlate .status'); if(st) st.innerHTML = '<span class="dot-online"></span>Online — Lobby Avenue Ultimate';
    const tc = document.getElementById('touchControls'); if(tc && touch()) tc.hidden = false;
    if(touch()) $('#nuIsl').classList.add('closed');
    const av = AV();
    $('#nuIslToggle').innerHTML = av ? '<span>🌆 <u>GAME </u>DISTRICTS</span><small>Pick a game — we\'ll show you the way</small><i>▾</i>' : '<span>🏝️ ISLANDS</span><small>Pick a game — we\'ll show you the way</small><i>▾</i>';
    $('#nuCompass [data-a="boat"]').textContent = av ? '🚗 Car' : '🚤 Boat'; $('#nuCompass [data-a="fly"]').textContent = av ? '⚡ Go now' : '✈️ Fly';
    $('#nuTitle .t3').textContent = av ? 'One continent, bigger than Asia. Every game has its own district — walk, drive or fly 🌍' : 'Every game has its own island — take a boat, catch a flight, or swim 🏝️';
    renderIslands();
  }
  function exitUi(){
    document.body.classList.remove('nu-ult');
    if(!ui) return;
    $('#nuUlt').hidden = true; $('#nuCompass').hidden = true; $('#nuDrive').hidden = true; $('#nuPrompt').hidden = true;
    const st = document.querySelector('#namePlate .status'); if(st && /Ultimate/.test(st.textContent)) st.innerHTML = '<span class="dot-online"></span>Online — Lobby Avenue';
  }
  function playingOf(key){ try{ const g = window.NeoHome && NeoHome.vrGames ? NeoHome.vrGames().find(x=> x.key === key) : null; return g ? g.playing : 0; }catch(e){ return 0; } }
  // under the districts: every country, and how far it is to its capital (where its game stands)
  function countryCards(p){
    if(!landSig()) return ''; const L = NC().list().slice().sort((a, b)=> Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    return '<div class="nu-sub">🏳️ COUNTRIES</div>' + L.map(c=> `<button class="nu-card" data-land="${esc(c.parcelId)}" style="--c:${esc(c.accentColor)}"><span class="pic" data-nuflag="${esc(c.parcelId)}"></span><span class="tx"><b>${esc(c.countryName)}</b><small>🎮 ${esc(c.game.title)} · in ${esc(c.capitalName)}</small><small class="m"><span class="d" data-dist="c:${esc(c.parcelId)}">${far(Math.hypot(c.x - p.x, c.z - p.z))}</span></small></span></button>`).join('');
  }
  function renderIslands(){
    if(!ui || !App.lobbyUltimate) return;
    const p = App.player ? App.player.pos : { x: 0, z: 0 };
    const list = W.islands.slice(1).concat(W.islands[0] ? [W.islands[0]] : []);
    $('#nuIslList').innerHTML = list.map(is=>{
      const pl = is.kind === 'game' ? playingOf(is.key) : 0;
      let pic = '';
      try{ pic = is.kind === 'game' && window.NeoHome && NeoHome.thumbUrl ? NeoHome.thumbUrl(is.key, 160, 100) : ''; }catch(e){}
      const sub = is.kind === 'hub' ? 'Home · Locker · NeoStudio' : (is.creator ? 'by ' + is.creator : 'Neoblox original');
      return `<button class="nu-card${target === is ? ' on' : ''}" data-key="${esc(is.key)}" style="--c:#${new THREE.Color(is.color || 0xc8ff4d).getHexString()}">
        <span class="pic">${pic ? `<img alt="" src="${pic}">` : '🏠'}</span>
        <span class="tx"><b>${esc(is.kind === 'hub' ? hubName() : is.name)}</b><small>${esc(sub)}</small><small class="m"><span class="d" data-dist="${esc(is.key)}">${far(Math.hypot(is.x - p.x, is.z - p.z))}</span>${pl ? ` · <span class="pl">● ${pl} playing</span>` : ''}</small></span>
      </button>`;
    }).join('') + countryCards(p); landWas = landSig(); if(NC()) ui.querySelectorAll('[data-nuflag]').forEach(e=>{ const c = NC().get(e.dataset.nuflag); if(c) e.replaceChildren(NC().flagEl(c.flag, 64)); });
    ui.querySelectorAll('.nu-card[data-land]').forEach(b=> b.addEventListener('click', ()=>{ NC().gps(b.dataset.land); if(touch()) $('#nuIsl').classList.add('closed'); }));
    ui.querySelectorAll('.nu-card[data-key]').forEach(b=> b.addEventListener('click', ()=>{ const is = W.islands.find(x=> x.key === b.dataset.key); setTarget(target === is ? null : is); if(touch()) $('#nuIsl').classList.add('closed'); }));
  }

  // ------------------------------------------------------------------ directions
  let target = null, route = [], routeAt = 0, chev = null, beam = null, arrivedShown = false;
  const MAP_R = 215;
  function setTarget(is, quiet){
    target = is || null; arrivedShown = false;
    if(!ui) return;
    clearRoute(true);
    if(target){
      $('#nuTgtName').textContent = target.kind === 'hub' ? hubName() : target.name;
      $('#nuCompass').hidden = false;
      $('#nuCompass').style.setProperty('--c', '#' + new THREE.Color(target.color || 0xc8ff4d).getHexString());
      makeBeam(target);
      routeAt = 0;
      if(!quiet) toast('🧭 Directions to ' + (target.kind === 'hub' ? hubName() : target.name) + ' — follow the glowing path' + (AV() ? ', or take a 🚗 car' : ', or take a 🚤 boat / ✈️ flight'));
    } else $('#nuCompass').hidden = true;
    ui.querySelectorAll('.nu-card').forEach(b=> b.classList.toggle('on', !!target && b.dataset.key === target.key));
    if(ride && ride.kind === 'boat' && ride.auto && !target) ride.auto = null;
  }
  NU.setTarget = (key)=> setTarget(W.islands.find(x=> x.key === key) || null);
  NU.target = ()=> target;
  function clearRoute(keepTarget){
    if(chev && chev.parent) chev.parent.remove(chev);
    if(beam && beam.parent) beam.parent.remove(beam);
    chev = null; beam = null; route = [];
    if(!keepTarget) target = null;
  }
  function makeBeam(is){
    const geo = new THREE.CylinderGeometry(1.6, 1.6, 170, 20, 1, true);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color(is.color || 0xc8ff4d) }, uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uTime; varying vec2 vUv; void main(){ float a = pow(1.0 - vUv.y, 1.6) * (0.55 + 0.15*sin(uTime*3.0 + vUv.y*30.0)); gl_FragColor = vec4(uColor * a, a); }',
    });
    beam = new THREE.Mesh(geo, mat);
    beam.position.set(is.portal.x, 85, is.portal.z);
    App.scene.add(beam);
  }
  function chevronGeo(){
    const s = new THREE.Shape();
    s.moveTo(0, 0.9); s.lineTo(0.9, -0.3); s.lineTo(0.55, -0.55); s.lineTo(0, 0.25); s.lineTo(-0.55, -0.55); s.lineTo(-0.9, -0.3); s.closePath();
    const g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI/2); g.rotateY(Math.PI); // points along +Z, lying flat
    return g;
  }
  function segHits(a, b, c, R){
    const abx = b.x - a.x, abz = b.z - a.z, L = abx*abx + abz*abz || 1;
    const t = clamp(((c.x - a.x)*abx + (c.z - a.z)*abz) / L, 0, 1);
    const px = a.x + abx*t, pz = a.z + abz*t;
    return Math.hypot(c.x - px, c.z - pz) < R ? { px, pz } : null;
  }
  // a route over the water from where you are to an island's portal, going around islands
  function computeRoute(from, is){
    if(AV()) return AV().route(from, is);
    const pts = [{ x: from.x, z: from.z }];
    const here = W.islandAt(from.x, from.z);
    if(here === is || (here && W.fOf(is, from.x, from.z) < 1.0)){ pts.push(is.portal); return pts; }
    let A = { x: from.x, z: from.z };
    if(here && W.groundAt(from.x, from.z) > -0.6){
      // walk to the shore facing where you're headed (from the hub, along its boat pier when that way)
      const th = Math.atan2(is.dock.z - here.z, is.dock.x - here.x);
      const out = W.shoreOut(here, th, 1.12); pts.push(out); A = out;
    }
    let legs = [A, { x: is.dock.x, z: is.dock.z }];
    for(let it = 0; it < 6; it++){
      let changed = false;
      for(let k = 0; k < legs.length - 1 && !changed; k++){
        for(const o of W.islands){
          if(o === is || o === here) continue;
          const R = o.r * 1.42, hit = segHits(legs[k], legs[k+1], o, R);
          if(hit){
            let dx = hit.px - o.x, dz = hit.pz - o.z, d = Math.hypot(dx, dz);
            if(d < 0.01){ dx = -(legs[k+1].z - legs[k].z); dz = legs[k+1].x - legs[k].x; d = Math.hypot(dx, dz) || 1; }
            legs.splice(k + 1, 0, { x: o.x + dx/d * R * 1.2, z: o.z + dz/d * R * 1.2 });
            changed = true; break;
          }
        }
      }
      if(!changed) break;
    }
    legs.slice(1).forEach(p=> pts.push(p));
    pts.push(is.dock.tip, is.portal);
    return pts;
  }
  function routeLength(pts){ let L = 0; for(let i = 0; i < pts.length - 1; i++) L += Math.hypot(pts[i+1].x - pts[i].x, pts[i+1].z - pts[i].z); return L; }
  function updateRoute(t){
    if(!target || !App.player) return;
    const p = App.player.pos;
    if(performance.now() - routeAt > 500){
      routeAt = performance.now();
      route = computeRoute(p, target);
      // chevrons every 5 m along it (on the ground or floating on the water)
      const marks = [];
      let carry = 2.5;
      for(let i = 0; i < route.length - 1 && marks.length < 240; i++){
        const a = route[i], b = route[i+1], L = Math.hypot(b.x - a.x, b.z - a.z), ang = Math.atan2(b.x - a.x, b.z - a.z);
        for(let s = carry; s < L && marks.length < 240; s += 5){ const x = a.x + (b.x - a.x)*s/L, z = a.z + (b.z - a.z)*s/L; marks.push({ x, z, ang }); }
        carry = (carry - L) % 5; if(carry < 0) carry += 5;
      }
      if(!chev){
        chev = new THREE.InstancedMesh(chevronGeo(), new THREE.MeshBasicMaterial({ color: new THREE.Color(target.color || 0xc8ff4d), transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide }), 240);
        chev.frustumCulled = false; chev.renderOrder = 3; App.scene.add(chev);
      }
      chev.userData.marks = marks;
    }
    if(chev){
      const marks = chev.userData.marks || [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new V3(0, 1, 0);
      marks.forEach((k, i)=>{
        const g = W.groundAt(k.x, k.z), y = g > W.WATER_Y - 0.3 ? g + 0.12 : W.waveAt(k.x, k.z, t).y + 0.3;
        const pulse = 0.75 + 0.35 * Math.max(0, Math.sin(i*0.55 - t*5));
        q.setFromAxisAngle(up, k.ang);
        m.compose(new V3(k.x, y, k.z), q, new V3(pulse, pulse, pulse));
        chev.setMatrixAt(i, m);
      });
      chev.count = marks.length; chev.instanceMatrix.needsUpdate = true;
    }
    if(beam) beam.material.uniforms.uTime.value = t;
  }
  function updateCompass(){
    if(!target || !App.player || !ui) return;
    const p = App.player.pos;
    const next = route[1] || target.portal;
    const yawT = Math.atan2(next.x - p.x, next.z - p.z), rel = angDiff(yawT, App.yaw || 0);
    $('#nuArr').style.transform = 'rotate(' + (-rel - Math.PI/2) + 'rad)';
    const left = Math.round(route.length ? routeLength(route) : Math.hypot(target.portal.x - p.x, target.portal.z - p.z));
    const close = Math.hypot(target.portal.x - p.x, target.portal.z - p.z) < 9;
    $('#nuTgtDist').textContent = close ? 'You\'re here! Walk into the portal ✨' : far(left);
    if(close && !arrivedShown && target.kind === 'game'){ arrivedShown = true; toast((AV() ? '🎮' : '🏝️') + ' Welcome to ' + target.name + placeWord() + '! Walk into the portal to play'); }
  }
  function updateMap(){
    if(!ui) return;
    if(AV()){ AV().drawMini($('#nuMap'), target, route); return; }
    const cv = $('#nuMap'), x = cv.getContext('2d'), S = cv.width, k = S / (MAP_R * 2);
    const tx = (wx)=> S/2 + wx*k, tz = (wz)=> S/2 + wz*k;
    const g = x.createRadialGradient(S/2, S/2, 10, S/2, S/2, S/2); g.addColorStop(0, '#1f8fb0'); g.addColorStop(1, '#0d4a6e');
    x.fillStyle = g; x.fillRect(0, 0, S, S);
    W.islands.forEach(is=>{
      x.beginPath(); x.arc(tx(is.x), tz(is.z), Math.max(4, is.r * k * 1.05), 0, TAU); x.fillStyle = '#e8d3a2'; x.fill();
      x.beginPath(); x.arc(tx(is.x), tz(is.z), Math.max(3, is.r * k * 0.8), 0, TAU); x.fillStyle = '#6c9a43'; x.fill();
      if(is.kind === 'game'){ x.beginPath(); x.arc(tx(is.portal.x), tz(is.portal.z), 2.4, 0, TAU); x.fillStyle = '#' + new THREE.Color(is.color).getHexString(); x.fill(); }
      if(target === is){ x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.arc(tx(is.x), tz(is.z), is.r * k * 1.05 + 3, 0, TAU); x.stroke(); }
    });
    if(target && route.length){
      x.strokeStyle = '#' + new THREE.Color(target.color || 0xc8ff4d).getHexString(); x.lineWidth = 2; x.setLineDash([4, 3]);
      x.beginPath(); route.forEach((p, i)=> i ? x.lineTo(tx(p.x), tz(p.z)) : x.moveTo(tx(p.x), tz(p.z))); x.stroke(); x.setLineDash([]);
    }
    Object.values(App.remoteAvatars || {}).forEach(av=>{ const pp = av.rig.group.position; x.fillStyle = '#ffffff'; x.beginPath(); x.arc(tx(pp.x), tz(pp.z), 2, 0, TAU); x.fill(); });
    if(App.player){
      const p = App.player.pos, yaw = ride ? ride.yaw : App.player.rig.group.rotation.y;
      x.save(); x.translate(tx(p.x), tz(p.z)); x.rotate(Math.atan2(Math.cos(yaw), Math.sin(yaw)));
      x.fillStyle = '#c8ff4d'; x.strokeStyle = '#0b1020'; x.lineWidth = 1.5;
      x.beginPath(); x.moveTo(7, 0); x.lineTo(-5, 4.5); x.lineTo(-2, 0); x.lineTo(-5, -4.5); x.closePath(); x.fill(); x.stroke(); x.restore();
    }
  }

  // ------------------------------------------------------------------ boats & flights
  let ride = null;
  const foams = [], boatsAdrift = [];
  let foamGeo = null, foamMat = null;
  const BOAT_MAX = 26;
  NU.riding = ()=> ride ? ride.kind : null;
  NU.netAnim = ()=>{
    if(!App.lobbyUltimate) return null;
    if(ride) return ride.kind;
    if(App.player && App.player.swimming) return 'swim';
    return null;
  };
  function vrBlocked(){ if(typeof vrOn === 'function' && vrOn()){ toast('🥽 Boats and flights aren\'t in VR yet — swim there!'); return true; } return false; }
  function boardBoat(rec, auto){
    const p = App.player; if(!p || vrBlocked()) return;
    stopRide();
    rec.taken = true;
    ride = { kind: 'boat', rec, mesh: rec.mesh, x: rec.x, z: rec.z, yaw: rec.yaw, speed: 0, auto: null, foamT: 0 };
    rec.mesh.rotation.order = 'YXZ';
    if(p.rig.group.rotation.order !== 'YXZ') p.rig.group.rotation.order = 'YXZ';
    App.yaw = rec.yaw;
    if(auto && target) startAuto();
    showDrive();
    try{ SFX.portal(); }catch(e){}
    toast(auto && target ? '🚤 Off to ' + target.name + '! (T: drive it yourself)' : '🚤 W/S speed · A/D steer · E get off' + (target ? ' · T auto-drive' : ''));
  }
  // the boat button: take a boat from the pier if you're near it, otherwise one comes to the
  // nearest shore, pointed where you're going
  function takeBoat(){
    const p = App.player; if(!p || !App.lobbyUltimate || vrBlocked()) return;
    if(ride && ride.kind === 'boat'){ if(target) startAuto(); return; }
    if(ride) return;
    const near = nearestParked('boat', 30);
    if(near){ placeAt(near); boardBoat(near, true); return; }
    const here = W.islandAt(p.pos.x, p.pos.z);
    let x = p.pos.x, z = p.pos.z, yaw = p.rig.group.rotation.y;
    if(here && W.groundAt(x, z) > W.SWIM_FEET){
      const goal = target ? target.dock : { x: here.x + Math.sin(yaw)*100, z: here.z + Math.cos(yaw)*100 };
      const th = Math.atan2(goal.z - here.z, goal.x - here.x);
      const spot = W.shoreOut(here, th, 1.2); x = spot.x; z = spot.z; yaw = Math.atan2(Math.cos(th), Math.sin(th));
      yaw = Math.atan2(goal.x - x, goal.z - z);
    }
    if(W.boatBlocked(x, z)){ toast('Can\'t bring a boat here — walk to the beach'); return; }
    const mesh = W.makeBoat(0xff5c72); App.scene.add(mesh);
    const rec = { mesh, x, z, yaw, kind: 'boat', mine: true };
    mesh.position.set(x, 0, z);
    boardBoat(rec, true);
  }
  function placeAt(rec){ rec.mesh.position.set(rec.x, rec.mesh.position.y, rec.z); }
  function nearestParked(kind, max){
    const p = App.player.pos; let best = null, bd = max;
    W.parked().concat(boatsAdrift).forEach(r=>{ if(r.kind !== kind || r.taken) return; const d = Math.hypot(r.x - p.x, r.z - p.z); if(d < bd){ bd = d; best = r; } });
    return best;
  }
  function startAuto(){ if(!ride || !target || AV()) return;   /* (the districts are on land) */ ride.auto = { i: 1 }; ride.route = computeRoute({ x: ride.x, z: ride.z }, target).filter((pt, i, a)=> i < a.length - 2); updateAutoBtn(); }
  function toggleAuto(){ if(!ride || ride.kind !== 'boat' || AV()) return; if(ride.auto) ride.auto = null; else if(target) startAuto(); else toast('Pick an island first (🏝️ Islands)'); updateAutoBtn(); }
  function updateAutoBtn(){ if(ui && ride) $('#nuAuto').textContent = ride.auto ? '🧭 Auto: on' : '🧭 Auto: off'; }
  function showDrive(){ if(!ui) return; $('#nuDrive').hidden = false; $('#nuDrive').classList.toggle('fly', ride && ride.kind === 'plane'); $('#nuAuto').hidden = !!AV() || !!(ride && ride.kind === 'plane'); $('#nuExit').hidden = !!(ride && ride.kind === 'plane'); updateAutoBtn(); }
  // off the boat: onto the nearest pier or beach if one is close, otherwise into the water
  function getOff(){
    if(!ride || ride.kind !== 'boat') return;
    const p = App.player, r = ride;
    let spot = null;
    for(const pl of W.platforms){ const tx = pl.cx + pl.ux*pl.hl, tz = pl.cz + pl.uz*pl.hl; if(Math.hypot(tx - r.x, tz - r.z) < 9){ spot = { x: tx - pl.ux*1.2, z: tz - pl.uz*1.2, y: pl.y }; break; } }
    if(!spot){ const is = W.islandAt(r.x, r.z); if(is && W.fOf(is, r.x, r.z) < 1.5){ const th = Math.atan2(r.z - is.z, r.x - is.x); const l = W.landIn(is, th); spot = { x: l.x, z: l.z, y: W.groundAt(l.x, l.z) }; } }
    stopRide();
    if(spot) p.pos.set(spot.x, spot.y + 0.05, spot.z);
    else p.pos.set(r.x + Math.cos(r.yaw)*2.2, 0, r.z - Math.sin(r.yaw)*2.2);
    p.vel.set(0, 0, 0); p.rig.group.position.copy(p.pos);
  }
  function stopRide(silent){
    if(!ride) return;
    const r = ride; ride = null;
    engineSound(0, 60);
    if(App.player){ App.player.pose = null; if(App.player.rig){ App.player.rig.group.rotation.x = 0; App.player.rig.group.rotation.z = 0; } }
    if(r.kind === 'boat'){
      r.rec.taken = false; r.rec.x = r.x; r.rec.z = r.z; r.rec.yaw = r.yaw;
      r.mesh.rotation.set(0, r.yaw, 0);
      if(r.rec.mine && boatsAdrift.indexOf(r.rec) < 0){ r.rec.leftAt = performance.now(); boatsAdrift.push(r.rec); }
    } else if(r.mesh && r.mesh.parent && !silent){
      // the plane taxis off and takes off again without you
      planesLeaving.push({ mesh: r.mesh, yaw: r.yaw, t: 0 });
    } else if(r.mesh && r.mesh.parent) r.mesh.parent.remove(r.mesh);
    if(ui){ $('#nuDrive').hidden = true; }
  }
  const planesLeaving = [];
  function takeFlight(){
    const p = App.player; if(!p || !App.lobbyUltimate || vrBlocked()) return;
    if(!target){ toast('Pick an island to fly to (🏝️ Islands)'); return; }
    if(ride && ride.kind === 'plane') return;
    if(ride) getOff();
    const here = W.islandAt(p.pos.x, p.pos.z);
    if(here === target && W.groundAt(p.pos.x, p.pos.z) > -0.6){ toast('You\'re already on ' + (target.kind === 'hub' ? hubName() : target.name + ' Island') + '!'); return; }
    let sx = p.pos.x, sz = p.pos.z;
    if(here && W.groundAt(sx, sz) > W.SWIM_FEET){ const th = Math.atan2(target.z - here.z, target.x - here.x); const s = W.shoreOut(here, th, 1.32); sx = s.x; sz = s.z; }
    const dk = target.dock, dirx = Math.cos(dk.th), dirz = Math.sin(dk.th);
    const ex = dk.x + dirx * 4, ez = dk.z + dirz * 4;   // land in front of the dock, taxi in
    const dist = Math.hypot(ex - sx, ez - sz);
    const mesh = W.makePlane(target.color || 0xff8a2b); mesh.rotation.order = 'YXZ'; App.scene.add(mesh);
    stopRide();
    ride = { kind: 'plane', mesh, sx, sz, ex, ez, dist, dur: clamp(dist / 22, 9, 16), t0: performance.now(), x: sx, z: sz, yaw: Math.atan2(ex - sx, ez - sz), speed: 0, dest: target };
    if(p.rig.group.rotation.order !== 'YXZ') p.rig.group.rotation.order = 'YXZ';
    App.yaw = ride.yaw; App.pitch = -0.22;
    showDrive();
    try{ SFX.portal(); }catch(e){}
    toast('✈️ Flight to ' + (target.kind === 'hub' ? hubName() : target.name) + ' — enjoy the view!');
  }
  NU.takeBoat = takeBoat; NU.takeFlight = takeFlight; NU.getOff = getOff;
  function interact(){
    if(!App.lobbyUltimate || !App.player) return;
    if(ride && ride.kind === 'boat'){ getOff(); return; }
    if(ride) return;
    if(AV() && AV().interact()) return;   // a plane, a car, a spawn pad — or getting out of one
    const b = nearestParked('boat', 5);
    if(b){ boardBoat(b, false); return; }
    const pl = nearestParked('plane', 9);
    if(pl){ if(target) takeFlight(); else { toast('Pick an island first — then ✈️ Fly'); $('#nuIsl').classList.remove('closed'); } }
  }
  // driving / flying: moves the vehicle, sits you in it, camera follows (returns true = handled)
  NU.controls = function(dt, p){
    if(!ride && AV() && AV().controls(dt, p)) return true;   // in a plane or a car (rbx/lobby-planes.js, rbx/lobby-cars.js)
    if(!ride || !App.lobbyUltimate) return false;
    if(typeof vrOn === 'function' && vrOn()){ stopRide(); return false; }
    const t = App.clockT;
    if(ride.kind === 'boat') driveBoat(dt, t); else if(!flyPlane(dt, t, p)) return false;
    const r = ride; if(!r) return false;
    r.mesh.updateMatrixWorld(true);
    const seat = r.mesh.localToWorld(r.mesh.userData.seat.clone());
    p.pos.copy(seat); p.vel.set(0, 0, 0); p.grounded = true; p.swimming = false;
    p.rig.group.position.copy(p.pos);
    p.rig.group.rotation.set(r.mesh.rotation.x, r.yaw, r.mesh.rotation.z);
    p.pose = 'sit';
    animateLocalAvatar(p, false);
    // camera: behind and above, turning with the vehicle
    App.yaw += angDiff(r.yaw, App.yaw) * Math.min(1, dt * (r.kind === 'plane' ? 1.6 : 2.4));
    const camDir = camDirFromYawPitch(App.yaw, App.pitch);
    const head = new V3(p.pos.x, p.pos.y + 1.4, p.pos.z);
    const camPos = head.clone().sub(camDir.multiplyScalar(r.kind === 'plane' ? 17 : 9.5));
    camPos.y = Math.max(camPos.y, W.WATER_Y + 1.0);
    App.camera.position.copy(camPos); App.camera.lookAt(head);
    sendPresence();
    return true;
  };
  function driveBoat(dt, t){
    const r = ride;
    let thr = 0, steer = 0;
    if(r.auto && r.route && r.route.length){
      const pt = r.route[Math.min(r.auto.i, r.route.length - 1)];
      const d = Math.hypot(pt.x - r.x, pt.z - r.z);
      if(d < 7 && r.auto.i < r.route.length - 1) r.auto.i++;
      const last = r.auto.i >= r.route.length - 1;
      const want = Math.atan2(pt.x - r.x, pt.z - r.z);
      steer = clamp(angDiff(want, r.yaw) * 1.8, -1, 1);
      thr = last ? clamp(d / 30, 0.18, 1) : 1;
      if(Math.abs(angDiff(want, r.yaw)) > 1.2) thr = Math.min(thr, 0.35);
      if(last && d < 3.5){ arriveByBoat(); return; }
      if(App.input.forward || App.input.back || App.input.left || App.input.right){ r.auto = null; updateAutoBtn(); }
    } else {
      thr = (App.input.forward ? 1 : 0) - (App.input.back ? 0.5 : 0);
      steer = (App.input.left ? 1 : 0) - (App.input.right ? 1 : 0);
      const an = App.inputAnalog; if(an && (an.x || an.y)){ thr = an.y; steer = -an.x; }
    }
    r.speed += (thr * BOAT_MAX - r.speed) * Math.min(1, dt * (thr ? 0.8 : 0.5));
    r.yaw += steer * dt * 1.5 * clamp(Math.abs(r.speed) / 9, 0.25, 1) * (r.speed < -0.5 ? -1 : 1);
    const fx = Math.sin(r.yaw), fz = Math.cos(r.yaw);
    const nx = r.x + fx * r.speed * dt, nz = r.z + fz * r.speed * dt;
    const bowX = nx + fx * 2.8 * Math.sign(r.speed || 1), bowZ = nz + fz * 2.8 * Math.sign(r.speed || 1);
    if(W.boatBlocked(bowX, bowZ) || W.boatBlocked(nx, nz)){ r.speed *= -0.25; if(Math.abs(r.speed) < 0.5 && !r.bumped){ r.bumped = true; toast('🏖️ Too shallow — press E to get off here, or steer away'); } }
    else { r.x = nx; r.z = nz; r.bumped = false; }
    const w = W.waveAt(r.x, r.z, t);
    const slopeF = w.gx * fx + w.gz * fz, slopeS = w.gx * fz - w.gz * fx;
    r.mesh.position.set(r.x, w.y - 0.05 + Math.abs(r.speed) / BOAT_MAX * 0.18, r.z);
    r.mesh.rotation.set(-Math.atan(slopeF) * 0.9 - Math.abs(r.speed) / BOAT_MAX * 0.07, r.yaw, Math.atan(slopeS) * 0.9 + steer * r.speed / BOAT_MAX * 0.12);
    // the wake, bow spray, prop wash, slams and turns (rbx/ultimate-fx.js)
    if(NU.Splash) NU.Splash.boat('me', r.x, r.mesh.position.y, r.z, r.yaw, r.speed, dt, { mine: true });
    engineSound(0.35 + Math.abs(r.speed) / BOAT_MAX * 0.65, 48 + Math.abs(r.speed) * 3.2);
    if(ui){ $('#nuSpd').textContent = Math.round(Math.abs(r.speed) * 1.3); $('#nuSpdU').textContent = 'knots'; $('#nuDriveMsg').textContent = r.auto && target ? 'Auto-driving to ' + (target.kind === 'hub' ? hubName() : target.name) : (target && !AV() ? 'T: auto-drive' : 'W/S · A/D'); }
  }
  function arriveByBoat(){
    const r = ride, dest = target;
    r.speed = 0;
    getOff();
    if(dest){ App.yaw = Math.atan2(dest.portal.x - App.player.pos.x, dest.portal.z - App.player.pos.z); toast(dest.kind === 'hub' ? '🏝️ Back on Avenue Island' : '🏝️ ' + dest.name + ' Island — walk into the portal to play!'); }
  }
  function flyPlane(dt, t, p){
    const r = ride;
    const s = clamp((performance.now() - r.t0) / 1000 / r.dur, 0, 1);
    const e = s < 0.5 ? 2*s*s : 1 - Math.pow(-2*s + 2, 2) / 2;
    const alt = 44 * sm(0.05, 0.32, s) * (1 - sm(0.66, 0.93, s));
    const x = r.sx + (r.ex - r.sx) * e, z = r.sz + (r.ez - r.sz) * e;
    const w = W.waveAt(x, z, t);
    const y = Math.max(w.y, w.y + alt);
    const dy = y - (r.y !== undefined ? r.y : y), dh = Math.hypot(x - r.x, z - r.z);
    r.speed = dh / Math.max(dt, 1e-3);
    r.x = x; r.z = z; r.y = y;
    const pitch = clamp(Math.atan2(dy, Math.max(dh, 1e-3)), -0.35, 0.35);
    r.pitch = r.pitch === undefined ? pitch : r.pitch + (pitch - r.pitch) * Math.min(1, dt * 3);
    r.mesh.position.set(x, y - 0.05, z);
    r.mesh.rotation.set(-r.pitch, r.yaw, Math.sin(t * 0.9) * 0.05 * sm(0.1, 0.3, s) * (1 - sm(0.7, 0.9, s)));
    if(r.mesh.userData.prop) r.mesh.userData.prop.rotation.z += dt * 45;
    // on the water: spray off the floats; touching down: a big sheet of it
    if(alt < 0.4 && r.speed > 4){
      if(NU.Splash){
        NU.Splash.skim('me-plane', x, z, r.yaw, r.speed, dt);
        if(r.inAir && s > 0.5){ for(const sd of [-1, 1]) NU.Splash.burst(x + Math.cos(r.yaw) * sd * 1.4, z - Math.sin(r.yaw) * sd * 1.4, { n: 40, out: [1, 4], up: [2, 5], r: 0.8, size: [0.06, 0.13], vx: Math.sin(r.yaw) * r.speed * 0.3, vz: Math.cos(r.yaw) * r.speed * 0.3, mist: 6, mistSize: 1.5 }); NU.Splash.sound(0.7, x, z); }
      }
      r.inAir = false;
    } else if(alt > 1) r.inAir = true;
    engineSound(0.6 + 0.4 * sm(0.03, 0.2, s), 70 + r.speed * 1.6);
    if(ui){ $('#nuSpd').textContent = Math.round(r.speed * 1.9); $('#nuSpdU').textContent = 'km/h'; $('#nuDriveMsg').textContent = '✈️ ' + (r.dest.kind === 'hub' ? hubName() : r.dest.name) + ' · ' + Math.max(0, Math.ceil(r.dur * (1 - s))) + 's'; $('#nuAuto').hidden = true; $('#nuExit').hidden = true; }
    if(s >= 1){
      const dest = r.dest;
      stopRide();
      p.pos.set(dest.dock.tip.x - Math.cos(dest.dock.th) * 1.2, W.TOP + 0.05, dest.dock.tip.z - Math.sin(dest.dock.th) * 1.2);
      p.vel.set(0, 0, 0); p.rig.group.position.copy(p.pos);
      App.yaw = Math.atan2(dest.portal.x - p.pos.x, dest.portal.z - p.pos.z); App.pitch = -0.18;
      if(ui){ $('#nuAuto').hidden = false; $('#nuExit').hidden = false; }
      toast(dest.kind === 'hub' ? '🛬 Welcome back to Avenue Island' : '🛬 Landed at ' + dest.name + ' Island — walk into the portal to play!');
      return false;
    }
    return true;
  }
  function foam(x, z, k){
    if(!foamGeo){ foamGeo = new THREE.PlaneGeometry(2, 2); foamGeo.rotateX(-Math.PI/2); foamMat = new THREE.MeshBasicMaterial({ map: NU.Splash ? NU.Splash.foamTex() : null, color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); }
    let f = foams.find(o=> !o.alive);
    if(!f){ if(foams.length >= 70) return; f = { m: new THREE.Mesh(foamGeo, foamMat.clone()) }; f.m.renderOrder = 2; foams.push(f); }
    if(!f.m.parent) App.scene.add(f.m);
    f.alive = true; f.t = 0; f.k = k; f.x = x; f.z = z; f.m.rotation.y = Math.random() * Math.PI * 2;
  }
  NU._foam = (x, z, k)=> foam(x, z, k);
  function tickFoam(dt, t){
    foams.forEach(f=>{
      if(!f.alive) return;
      f.t += dt;
      const life = 2.2;
      if(f.t > life){ f.alive = false; f.m.visible = false; return; }
      f.m.visible = true;
      const s = 0.5 + f.t * 1.1 * (0.4 + f.k);
      f.m.scale.set(s, 1, s);
      f.m.position.set(f.x, W.waveAt(f.x, f.z, t).y + 0.06, f.z);
      f.m.material.opacity = 0.75 * Math.pow(1 - f.t / life, 1.5) * (0.3 + f.k * 0.7);
    });
    for(let i = planesLeaving.length - 1; i >= 0; i--){
      const pl = planesLeaving[i]; pl.t += dt;
      const sp = 6 + pl.t * 14; pl.mesh.position.x += Math.sin(pl.yaw) * sp * dt; pl.mesh.position.z += Math.cos(pl.yaw) * sp * dt;
      pl.mesh.position.y += Math.max(0, pl.t - 2) * 6 * dt; pl.mesh.rotation.x = -Math.min(0.3, Math.max(0, pl.t - 2) * 0.2);
      if(pl.mesh.userData.prop) pl.mesh.userData.prop.rotation.z += dt * 45;
      if(pl.t > 9){ if(pl.mesh.parent) pl.mesh.parent.remove(pl.mesh); planesLeaving.splice(i, 1); }
    }
    // your own boats drift a bit and go away after a while
    for(let i = boatsAdrift.length - 1; i >= 0; i--){
      const b = boatsAdrift[i];
      if(b.taken) continue;
      const w = W.waveAt(b.x, b.z, t); b.mesh.position.set(b.x, w.y - 0.05, b.z); b.mesh.rotation.set(-w.gz*0.6, b.yaw, w.gx*0.6);
      if(performance.now() - b.leftAt > 45000){ if(b.mesh.parent) b.mesh.parent.remove(b.mesh); boatsAdrift.splice(i, 1); }
    }
  }
  // what other players are riding: their boat / plane under them
  NU.remoteVehicle = function(av, anim, peer){
    if(window.NeoAvenue && NeoAvenue.remote && NeoAvenue.remote(av, peer)) anim = null;   // they're in one of the continent's planes or cars
    // their splashes: wake and spray under their boat or seaplane, strokes when they swim
    if(NU.Splash && W.ready() && av.rig){
      const dt = Math.min(0.1, Math.max(0, App.clockT - (av._wkAt === undefined ? App.clockT : av._wkAt))), g = av.rig.group;
      av._wkAt = App.clockT;
      const sp = dt > 0 && av._wkX !== undefined ? Math.hypot(g.position.x - av._wkX, g.position.z - av._wkZ) / dt : 0;
      av._wkX = g.position.x; av._wkZ = g.position.z;
      av._wkSp = (av._wkSp || 0) * 0.85 + Math.min(sp, 80) * 0.15;
      if(!av._wkId) av._wkId = 'peer-' + Math.random().toString(36).slice(2, 9);
      if(anim === 'boat') NU.Splash.boat(av._wkId, g.position.x, g.position.y - 0.2, g.position.z, g.rotation.y, av._wkSp, dt);
      else if(anim === 'plane'){ if(g.position.y - W.waveAt(g.position.x, g.position.z, App.clockT).y < 1.6 && av._wkSp > 4) NU.Splash.skim(av._wkId, g.position.x, g.position.z, g.rotation.y, av._wkSp, dt); }
      else if(anim === 'swim') waterBody(av, g.position.x, g.position.z, g.rotation.y, av._wkSp > 0.5, true, dt);
    }
    const want = anim === 'boat' || anim === 'plane' ? anim : null;
    const have = av._veh ? av._veh.userData.kind : null;
    if(want === have) return;
    if(av._veh){ av.rig.group.remove(av._veh); av._veh = null; }
    if(!want || !W.ready()) return;
    const m = want === 'boat' ? W.makeBoat(0x4dabf7) : W.makePlane(0x7048e8);
    m.userData.kind = want; m.position.copy(m.userData.seat).negate();
    av.rig.group.add(m); av._veh = m;
  };

  // ------------------------------------------------------------------ prompts
  let promptAt = 0;
  function updatePrompt(){
    if(!ui || performance.now() - promptAt < 200) return;
    promptAt = performance.now();
    const el = $('#nuPrompt');
    if(ride || !App.player || (AV() && AV().busy())){ el.hidden = true; return; }
    const key = touch() ? 'Tap' : 'E';
    const here = AV() && AV().prompt(); if(here){ el.hidden = false; el.textContent = key + ' · ' + here; return; }
    if(nearestParked('boat', 5)){ el.hidden = false; el.textContent = key + ' · 🚤 Drive this boat'; return; }
    if(nearestParked('plane', 9)){ el.hidden = false; el.textContent = key + ' · ✈️ ' + (target ? 'Fly to ' + (target.kind === 'hub' ? hubName() : target.name) : 'Pick an island, then fly'); return; }
    el.hidden = true;
  }

  // ------------------------------------------------------------------ every frame in the lobby
  let mapAt = 0, listAt = 0, cdAt = 0;
  NU.tick = function(dt){
    if(App.mode !== 'lobby') return;
    const t = App.clockT, e = evT();
    const scheduled = ev.phase === 'scheduled' && ev.at > 0;
    // countdown, then the storm on the old lobby, then the swap
    ensureUi();
    if(performance.now() - cdAt > 250){
      cdAt = performance.now();
      const cd = $('#nuCountdown');
      const show = scheduled && e < 0 && e > -86400 * 7 && !App.lobbyUltimate && !preview;
      cd.hidden = !show; cd.classList.toggle('soon', show && e > -10);
      if(show) $('#nuCountdownT').textContent = fmtClock(-e);
    }
    if(!App.lobbyUltimate){
      if(scheduled && e >= 0 && e < EV.SWAP && !preview) stormTick(dt, e);
      if(NU.isUltimate()){ // the zap: build the new lobby (inside the white flash)
        flash(1, 0.15);
        rain(0);
        goToLobby();
        return;
      }
    } else {
      if(!NU.isUltimate()){ goToLobby(); return; } // reset back to the old lobby
      if(scheduled && e >= EV.SWAP && e < EV.END){
        if(e > 26) flash(0, 2.2);
        title(e > 26.8 && e < 34.5);
        if(!NU._fanfare && e > 26.8){ NU._fanfare = true; try{ [523, 659, 784, 1047].forEach((f, i)=> setTimeout(()=> beep(f, 0.35, 'triangle', 0.06), i * 140)); }catch(err){} }
      } else { title(false); if(ui && $('#nuFlash').style.opacity !== '0') flash(0, 0.6); }
      if(!App.lobbyUltimate) return;
      W.update(dt, t, App.camera);
      if(NU.Life) NU.Life.tick(dt, t, App.camera);
      updateRoute(t);
      tickFoam(dt, t);
      if(performance.now() - mapAt > 180){ mapAt = performance.now(); updateMap(); updateCompass(); updatePrompt(); }
      // how far to each of them, from where you really are (in a plane or a car too)
      if(performance.now() - listAt > 150){ listAt = performance.now(); if(landSig() !== landWas) renderIslands(); const p = App.player && App.player.pos; if(p && !$('#nuIsl').classList.contains('closed')) ui.querySelectorAll('[data-dist]').forEach(el=>{ const q = placeOf(el.dataset.dist), t = q && far(Math.hypot(q.x - p.x, q.z - p.z)); if(t && el.textContent !== t) el.textContent = t; }); }
    }
    tickArrivals();
  };

  // the old lobby: if the event was reset while you were in the new one, etc.
  // splashes from someone in the water: strokes in time with their arms, legs kicking, treading
  // water, and little splashes with every step when wading
  function waterBody(o, x, z, yaw, moving, swim, dt){
    const S = NU.Splash; if(!S || !dt) return;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    if(swim){
      if(moving){
        // the swim animation's arms (same clock): a hand goes in, in front, every half stroke
        const cyc = Math.floor((App.clockT * 4.6 - Math.PI * 1.5 - 0.3) / Math.PI);
        if(o._cyc !== undefined && cyc !== o._cyc){ const sd = (cyc % 2 === 0) ? 1 : -1; S.stroke(x + fx * 0.75 + rx * sd * 0.32, z + fz * 0.75 + rz * sd * 0.32, fx, fz, 1); }
        o._cyc = cyc;
        o._kick = (o._kick || 0) + dt; if(o._kick > 0.14){ o._kick = 0; S.kick(x - fx * 0.95, z - fz * 0.95, fx, fz); }
      } else {
        o._cyc = undefined;
        o._tread = (o._tread || 0) + dt;
        if(o._tread > 0.75){ o._tread = 0; const sd = Math.random() < 0.5 ? -1 : 1; S.burst(x + rx * sd * 0.5, z + rz * sd * 0.5, { n: 3, out: [0.1, 0.4], up: [0.4, 0.9], r: 0.1, size: [0.03, 0.05] }); }
      }
    } else if(moving){
      o._step = (o._step || 0) + dt;
      if(o._step > 0.3){ o._step = 0; S.burst(x + fx * 0.3, z + fz * 0.3, { n: 7, dir: Math.atan2(fx, fz), spread: 1.3, out: [0.3, 1.2], up: [0.8, 1.8], r: 0.2, size: [0.035, 0.075] }); S.sound(0.07, x, z); }
    }
  }
  NU.feet = function(p){
    const f = W.feet(p.pos.x, p.pos.z, App.clockT, p.pos.y);
    p.swimming = f.swim;
    const fdt = Math.min(0.1, Math.max(0, App.clockT - (p._feetAt === undefined ? App.clockT : p._feetAt))); p._feetAt = App.clockT;
    // landing in the water from a jump or a fall: a big splash (bigger the harder you hit it)
    const above = p.pos.y - f.y;
    if(f.wet && p._inAir && above < 0.3 && p.vel && p.vel.y < -2.5){
      if(NU.Splash) NU.Splash.jump(p.pos.x, p.pos.z, Math.min(1.3, -p.vel.y / 11) * (f.swim ? 1 : 0.55)); else foam(p.pos.x, p.pos.z, 1);
    }
    p._inAir = above > 0.45;
    if(f.wet && fdt > 0){
      const sp = p._spX !== undefined ? Math.hypot(p.pos.x - p._spX, p.pos.z - p._spZ) / fdt : 0; p._spX = p.pos.x; p._spZ = p.pos.z;
      waterBody(p, p.pos.x, p.pos.z, p.rig ? p.rig.group.rotation.y : App.yaw, sp > 0.6, f.swim, fdt);
    } else { p._spX = undefined; }
    // ripples around you while you swim or wade
    if(f.wet){
      const now = performance.now(), lp = p._ripLast || (p._ripLast = { x: p.pos.x, z: p.pos.z, at: 0 });
      const moved = Math.hypot(p.pos.x - lp.x, p.pos.z - lp.z);
      if(now - lp.at > (moved > 0.15 ? 320 : 1400)){ foam(p.pos.x, p.pos.z, moved > 0.15 ? (f.swim ? 0.28 : 0.16) : 0.06); lp.at = now; lp.x = p.pos.x; lp.z = p.pos.z; }
    }
    return f.y;
  };
})();
