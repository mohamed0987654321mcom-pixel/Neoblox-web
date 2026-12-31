// rbx/race.js — NeoNitro: an arcade street racer in the style of the big mobile racing games,
// with real car models (public/race/cars/*.glb, prepared by a script: wheels cut out so they
// spin and steer, simplified, webp textures, meshopt).
//
//  - Garage: a showroom turntable, stats, paint, pick your car, Night / Sunset, auto-steer
//  - Race: 2 laps of the Dubai Night circuit (rbx/race-world.js) against 5 rivals
//  - Driving: auto-accelerate, steer, tap brake in a corner to DRIFT, NITRO (fills from drifting,
//    jumps, near misses and takedowns; a full bar gives a purple SHOCKWAVE), ramps with big air
//    and a barrel roll, wall scrapes and wrecks, TAKEDOWNS with a slow-motion camera
//  - Chase camera with speed FOV and shake; HDR bloom + speed blur; engine, tyres, wind,
//    nitro and a synthwave loop, all made on the fly with WebAudio
// Keys: ←/→ or A/D steer · ↓/S/Ctrl brake & drift · Space/Shift nitro · C camera · R reset ·
// M music · Esc pause. Touch: on-screen buttons. Gamepads work too.
'use strict';
(function(){
  const R = window.NeoRace = window.NeoRace || {};
  const TAU = Math.PI * 2;
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v;
  const lerp = (a, b, t)=> a + (b - a) * t;
  const angDiff = (a, b)=>{ let d = a - b; while(d > Math.PI) d -= TAU; while(d < -Math.PI) d += TAU; return d; };
  const $ = (q, r)=> (r || document).querySelector(q);
  const esc = (t)=> String(t == null ? '' : t).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const BASE = (typeof netHttpBase === 'function' ? netHttpBase() : '') + '/race/cars/';
  const LAPS = 2;
  const G = 15;

  // ------------------------------------------------------------------ the cars
  // top = top speed (km/h), zero = 0-100 km/h (s), hand/nitro 0..1, cyl = engine sound
  const CARS = [
    { id:'lexus', maker:'Lexus', name:'LC 500', tag:'WALD Sports Line', cls:'B', top: 292, zero: 4.4, hand: 0.80, nitro: 0.70, cyl: 8, rpm: 7300, tone: 0.9,
      paints: ['#eeeeea','#0d0f13','#b3121b','#1c3f9e','#c9a24a','#5e6b74'], ex: [[0.48, 0.3], [0.38, 0.3]], tail: 0.74 },
    { id:'gt4', maker:'Ferrari', name:'GTC4Lusso', tag:'V12 Grand Tourer', cls:'A', top: 335, zero: 3.4, hand: 0.83, nitro: 0.78, cyl: 12, rpm: 8800, tone: 1.15,
      paints: ['#9a0c0c','#f1f1ee','#111214','#e8c21a','#1e2f63','#3c4a3a'], ex: [[0.56, 0.3], [0.46, 0.3]], tail: 0.86 },
    { id:'f40', maker:'Ferrari', name:'F40', tag:'Liberty Walk', cls:'A', top: 324, zero: 3.8, hand: 0.90, nitro: 0.84, cyl: 8, rpm: 7800, tone: 1.0,
      paints: ['#ffb000','#b80d0d','#f2f2ef','#121314','#2ea84a','#2b5bd6'], ex: [[0.16, 0.46], [0.0, 0.46]], tail: 0.78 },
    { id:'svj', maker:'Lamborghini', name:'Aventador SVJ', tag:'Mansory Twin Turbo', cls:'S', top: 351, zero: 2.8, hand: 0.92, nitro: 0.9, cyl: 12, rpm: 8700, tone: 1.2,
      paints: null, ex: [[0.2, 0.62], [0.08, 0.62]], tail: 0.82 },
    { id:'mclaren', maker:'McLaren', name:'Ultimate Vision GT', tag:'Gran Turismo Concept', cls:'S', top: 372, zero: 2.4, hand: 0.97, nitro: 0.96, cyl: 8, rpm: 9500, tone: 1.3,
      paints: ['#a9e7ee','#f26a1b','#e7e7e2','#16181c','#d6f24a','#6b3cff'], ex: [[0.28, 0.58], [0.12, 0.58]], tail: 0.84 },
  ];
  const RIVAL_NAMES = ['Ghost', 'Viper', 'Nova', 'Falcon', 'Rex', 'Blaze', 'Kai', 'Zara', 'Omar', 'Layla', 'Hamad', 'Mira'];
  R.CARS = CARS;

  // ------------------------------------------------------------------ state
  let S = null;            // the open session (null when closed)
  R.active = ()=> !!S;
  R._s = ()=> S;

  // ------------------------------------------------------------------ loading models
  function ensureDecoder(){
    if(window.MeshoptDecoder) return MeshoptDecoder.ready || Promise.resolve();
    return new Promise((res, rej)=>{
      const s = document.createElement('script'); s.src = 'vendor/meshopt_decoder.js';
      s.onload = ()=> (window.MeshoptDecoder ? (MeshoptDecoder.ready || Promise.resolve()) : Promise.reject(new Error('no decoder'))).then(res, rej);
      s.onerror = rej; document.head.appendChild(s);
    });
  }
  // ---- the backup car: if a model file can't be loaded, a plain coupe is built right here with the same
  // length, width and wheels, so everyone can still race (it drives exactly the same)
  //            length width height front/rear axle   wheel sizes   half track  rear-engine  colour
  const SIZES = {
    lexus:   [4.85, 2.18, 1.30, 1.38, -1.42, 0.36, 0.365, 0.82, 0, '#eeeeea'],
    gt4:     [4.92, 2.09, 1.38, 1.56, -1.47, 0.36, 0.372, 0.83, 0, '#9a0c0c'],
    f40:     [4.40, 2.02, 1.16, 1.08, -1.29, 0.318, 0.318, 0.82, 1, '#ffb000'],
    svj:     [5.00, 2.27, 1.12, 1.26, -1.48, 0.352, 0.372, 0.86, 1, '#6a35d9'],
    mclaren: [4.80, 2.24, 1.13, 1.29, -1.54, 0.368, 0.407, 0.92, 1, '#a9e7ee'],
  };
  function backupCar(def){
    const [L, W, H, zF, zR, rF, rR, tr, mid, colour] = SIZES[def.id] || SIZES.lexus;
    const std = (hex, rough, metal, glow)=>{ const m = new THREE.MeshStandardMaterial({ roughness: rough, metalness: metal, side: THREE.DoubleSide }); m.color.set(hex).convertSRGBToLinear(); if(glow){ m.emissive.copy(m.color); m.emissiveIntensity = glow; } return m; };
    const paint = new THREE.MeshPhysicalMaterial({ metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.25, side: THREE.DoubleSide }); paint.color.set(colour).convertSRGBToLinear(); paint.userData.paint = true;
    const glass = std('#0b1016', 0.06, 0.3), dark = std('#0c0d10', 0.7, 0.1), tyre = std('#0a0a0b', 0.9, 0), rim = std('#b9bec8', 0.28, 0.9), white = std('#eaf4ff', 0.3, 0, 1.2), red = std('#ff1c2a', 0.3, 0, 1.1);
    glass.envMapIntensity = 2;
    // a curve through [place, value] pairs, eased between them
    const curve = (k)=> (t)=>{ let i = 1; while(i < k.length - 1 && t > k[i][0]) i++; const a = k[i-1], b = k[i], u = clamp((t - a[0]) / (b[0] - a[0]), 0, 1); return lerp(a[1], b[1], u * u * (3 - 2 * u)); };
    // skin stretched over rows of points
    const skin = (rows)=>{ const pos = [], idx = [], n = rows[0].length; rows.forEach(r=> r.forEach(q=> pos.push(q[0], q[1], q[2]))); for(let i = 0; i + 1 < rows.length; i++) for(let j = 0; j + 1 < n; j++){ const a = i * n + j, b = a + n; idx.push(a, b, a + 1, b, b + 1, a + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
    const root = new THREE.Group(), car = new THREE.Group(); car.name = def.id; root.add(car);
    const put = (g, m, to)=>{ const o = new THREE.Mesh(g, m); o.castShadow = true; (to || car).add(o); return o; };
    const box = (w, h, d, x, y, z, m)=>{ const o = put(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; };
    // body: the shoulder line and the plan shape run from the tail (-1) to the nose (+1), with real wheel arches
    const top = curve(mid ? [[-1, H * 0.74], [-0.55, H * 0.78], [0.1, H * 0.66], [0.6, H * 0.57], [1, H * 0.36]] : [[-1, H * 0.66], [-0.5, H * 0.69], [0.2, H * 0.66], [0.7, H * 0.58], [1, H * 0.42]]);
    const wide = curve([[-1, 0.86], [-0.6, 1], [0, 0.93], [0.55, 0.98], [0.85, 0.9], [1, 0.72]]);
    const under = (z)=>{ let y = 0.17; for(const [c, r] of [[zF, rF], [zR, rR]]){ const R1 = r + 0.075, d = z - c; if(Math.abs(d) < R1) y = Math.max(y, r + Math.sqrt(R1 * R1 - d * d)); } return y; };
    const body = [], floor = [], N = 90;
    for(let i = 0; i <= N; i++){
      const t = -1 + 2 * i / N, z = t * L / 2, y1 = top(t), y0 = Math.min(under(z), y1 - 0.06), w = wide(t) * W / 2, h = y1 - y0;
      const half = [[w * 0.95, y0], [w, y0 + h * 0.35], [w * 0.985, y0 + h * 0.7], [w * 0.9, y1 - 0.03], [w * 0.76, y1], [w * 0.4, y1 + 0.025], [0, y1 + 0.035]];
      body.push(half.concat(half.slice(0, -1).reverse().map(q=> [-q[0], q[1]])).map(q=> [q[0], q[1], z]));
      floor.push([[-w * 0.95, y0, z], [w * 0.95, y0, z]]);
    }
    put(skin(body), paint); put(skin(floor), dark);
    for(const e of [0, N]){ const r = body[e], y = r[0][1]; put(skin([r, r.map(q=> [q[0], y, q[2]])]), e ? paint : dark); }
    // cabin: dark glass all round with a painted roof
    const c0 = mid ? -0.62 : -0.82, c1 = mid ? 0.42 : 0.3, up = curve(mid ? [[0, 0], [0.42, 0.93], [0.62, 1], [1, 0]] : [[0, 0], [0.36, 0.94], [0.62, 1], [1, 0]]), cab = [], roof = [];
    for(let i = 0; i <= 28; i++){
      const u = i / 28, t = lerp(c0, c1, u), z = t * L / 2, y0 = top(t) - 0.03, y1 = lerp(y0 + 0.02, H, up(u)), w = W / 2 * lerp(0.74, 0.7, u), wt = lerp(w, W * 0.29, up(u));
      const half = [[w, y0], [lerp(w, wt, 0.55), lerp(y0, y1, 0.6)], [wt, y1 - 0.035], [wt * 0.8, y1], [0, y1 + 0.015]];
      cab.push(half.concat(half.slice(0, -1).reverse().map(q=> [-q[0], q[1]])).map(q=> [q[0], q[1], z]));
      if(u > 0.36 && u < 0.68) roof.push([[wt + 0.01, y1 - 0.05], [wt * 0.8, y1 + 0.012], [0, y1 + 0.028], [-wt * 0.8, y1 + 0.012], [-wt - 0.01, y1 - 0.05]].map(q=> [q[0], q[1], z]));
    }
    put(skin(cab), glass); put(skin(roof), paint);
    // trim: splitter, skirts, diffuser, lamps, exhausts, mirrors and (on the fast ones) a wing
    box(W * 0.8, 0.05, 0.3, 0, 0.15, L / 2 - 0.12, dark); box(W * 0.8, 0.2, 0.2, 0, 0.26, -L / 2 + 0.08, dark); box(W * 0.6, 0.12, 0.04, 0, 0.27, L / 2 + 0.005, dark);
    for(const x of [-1, 1]){
      box(0.07, 0.1, (zF - rF) - (zR + rR) - 0.2, x * W * 0.465, 0.17, (zF - rF + zR + rR) / 2, dark);
      const lamp = box(W * 0.17, 0.05, 0.16, x * W * 0.3, top(0.93) + 0.012, L / 2 * 0.93, white); lamp.rotation.x = 0.4; lamp.rotation.y = x * 0.35;
      box(W * 0.24, 0.06, 0.04, x * W * 0.27, top(-1) - 0.09, -L / 2 - 0.01, red);
      const t = mid ? 0.24 : 0.16; box(0.2, 0.11, 0.12, x * (W * 0.45), top(t) + 0.1, L / 2 * t, paint);
    }
    (def.ex || []).forEach(([x, y])=> (x ? [x, -x] : [0]).forEach(xx=>{ const o = put(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 14), rim); o.rotation.x = Math.PI / 2; o.position.set(xx, y, -L / 2 - 0.03); }));
    if(mid){ box(W * 0.84, 0.035, 0.32, 0, H * 0.97, -L / 2 + 0.2, paint); for(const x of [-1, 1]) box(0.05, H * 0.24, 0.16, x * W * 0.3, H * 0.86, -L / 2 + 0.24, dark); }
    // wheels
    const info = { L, W, H, wb: zF - zR, wheels: {} };
    [['FL', 1, zF, rF, 0.25], ['FR', -1, zF, rF, 0.25], ['RL', 1, zR, rR, 0.31], ['RR', -1, zR, rR, 0.31]].forEach(([k, x, z, r, wd])=>{
      const w = new THREE.Group(), sp = new THREE.Group(); w.name = 'Wheel' + k; sp.name = 'Spin'; w.userData.radius = r; w.position.set(x * tr, r, z); w.add(sp); car.add(w);
      const turn = (g, m)=>{ const o = put(g, m, sp); o.rotation.z = Math.PI / 2; return o; };
      turn(new THREE.CylinderGeometry(r, r, wd, 32), tyre);
      turn(new THREE.CylinderGeometry(r * 0.72, r * 0.72, wd + 0.012, 28), dark);
      const ring = put(new THREE.TorusGeometry(r * 0.71, 0.018, 8, 32), rim, sp); ring.rotation.y = Math.PI / 2; ring.position.x = x * (wd / 2 + 0.004);
      for(let i = 0; i < 5; i++){ const o = put(new THREE.BoxGeometry(0.03, r * 1.38, r * 0.13), rim, sp); o.position.x = x * (wd / 2 + 0.004); o.rotation.x = i * Math.PI / 5; }
      info.wheels[k] = { y: r, r, x: x * tr, z };
    });
    return { scene: root, info, backup: true };
  }
  const models = {};      // id -> { scene, info } (shared between garage and race)
  const loading = {};
  function loadCar(def, onProgress){
    if(models[def.id]) return Promise.resolve(models[def.id]);
    if(loading[def.id]) return loading[def.id];
    loading[def.id] = ensureDecoder().then(()=> new Promise((res, rej)=>{
      const l = new THREE.GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder);
      l.load(BASE + def.id + '.glb', (g)=>{
        const car = g.scene.getObjectByName(def.id) || g.scene.children[0];
        const ex = car.userData || {};
        g.scene.traverse(o=>{
          if(!o.isMesh) return;
          o.castShadow = true; o.receiveShadow = false;
          const fix = (m)=>{
            if(!m) return m;
            const nm = (m.name || '').toLowerCase();
            if(/^paint_/.test(nm)){
              const p = new THREE.MeshPhysicalMaterial({ color: m.color.clone(), map: m.map || null, metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.25 });
              p.name = m.name; p.userData.paint = true; return p;
            }
            if(m.transparent && m.opacity < 0.85 || /glass|window|windshield|lens/.test(nm)){
              m.transparent = true; m.depthWrite = false; m.opacity = clamp(m.opacity, 0.22, 0.6);
              m.roughness = 0.03; m.metalness = 0.1; m.envMapIntensity = 2.0;
              return m;
            }
            if(m.isMeshStandardMaterial) m.envMapIntensity = 1.0;
            return m;
          };
          o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material);
        });
        const info = { L: ex.length || 4.6, W: ex.width || 2.0, H: ex.height || 1.25, wb: ex.wheelbase || 2.7, wheels: {} };
        ['FL','FR','RL','RR'].forEach(k=>{ const w = car.getObjectByName('Wheel' + k); if(w) info.wheels[k] = { y: w.position.y, r: (w.userData && w.userData.radius) || 0.34, x: w.position.x, z: w.position.z }; });
        models[def.id] = { scene: g.scene, info };
        res(models[def.id]);
      }, (e)=>{ if(onProgress && e.total) onProgress(e.loaded / e.total); }, rej);
    })).catch((e)=>{ console.warn('NeoNitro: using a backup car for ' + def.id, e && e.message || e); return models[def.id] = backupCar(def); });
    return loading[def.id];
  }
  // a drivable instance: root (place/yaw) > air (rolls in the air) > tilt (body sway) > model,
  // with the four wheel pivots moved out of the body so they stay on the road
  function makeCarObject(def, paint){
    const src = models[def.id];
    const model = src.scene.clone(true);
    const root = new THREE.Group(), air = new THREE.Group(), tilt = new THREE.Group();
    root.add(air); air.add(tilt); tilt.add(model);
    const wheels = {};
    ['FL','FR','RL','RR'].forEach(k=>{
      const w = model.getObjectByName('Wheel' + k);
      if(!w) return;
      w.parent.remove(w); air.add(w);
      wheels[k] = { piv: w, spin: w.getObjectByName('Spin') || w, r: (w.userData && w.userData.radius) || 0.34, base: w.position.clone() };
    });
    // paint: own material per car so rivals can wear other colours
    const paints = [];
    model.traverse(o=>{
      if(!o.isMesh) return;
      const swap = (m)=>{ if(m && m.userData && m.userData.paint){ const c = m.clone(); c.userData.paint = true; paints.push(c); return c; } return m; };
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    });
    const car = { def, root, air, tilt, model, wheels, paints, info: src.info };
    if(paint) setPaint(car, paint);
    addLights(car);
    return car;
  }
  R.kit = { loadCar, makeCarObject, backupCar };                                // (for NeoNitro's country on the continent: lobby-country-race.js)
  function setPaint(car, hex){ car.paints.forEach(m=> m.color.set(hex).convertSRGBToLinear()); car.paintHex = hex; }
  // glowing head/tail lights and the exhaust flames (sprites/cones: no real lights needed)
  let glowTexW = null, glowTexR = null, flameTex = null;
  function addLights(car){
    if(!glowTexW){
      glowTexW = R.World.glowTex('rgba(235,245,255,1)', 'rgba(200,220,255,0)');
      glowTexR = R.World.glowTex('rgba(255,40,30,1)', 'rgba(255,0,0,0)');
      const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.15, 'rgba(140,200,255,1)'); g.addColorStop(0.5, 'rgba(90,110,255,0.75)'); g.addColorStop(1, 'rgba(120,60,255,0)');
      x.fillStyle = g; x.beginPath(); x.moveTo(32, 0); x.quadraticCurveTo(64, 60, 34, 256); x.lineTo(30, 256); x.quadraticCurveTo(0, 60, 32, 0); x.fill();
      flameTex = new THREE.CanvasTexture(c);
    }
    const { L, W } = car.info, d = car.def;
    const sp = (tex, s, op)=>{ const m = new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: op, fog: false }); const o = new THREE.Sprite(m); o.scale.set(s, s, s); return o; };
    car.heads = []; car.tails = [];
    const day = S && S.mood === 'sunset' && S.mode !== 'garage';
    for(const sx of [-1, 1]){
      const h = sp(glowTexW, day ? 0.32 : 0.42, day ? 0.35 : 0.85); h.userData.base = h.material.opacity; h.position.set(sx * (W/2 - 0.42), 0.66, L/2 - 0.3); car.tilt.add(h); car.heads.push(h);
      const t = sp(glowTexR, day ? 0.34 : 0.42, day ? 0.45 : 0.8); t.userData.base = day ? 0.3 : 0.55; t.position.set(sx * (W/2 - 0.45), d.tail, -L/2 + 0.12); car.tilt.add(t); car.tails.push(t);
    }
    // nitro flames
    car.flames = [];
    const fm = new THREE.MeshBasicMaterial({ map: flameTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, color: 0xffffff });
    const geo = new THREE.PlaneGeometry(0.34, 1.6); geo.translate(0, -0.8, 0); geo.rotateX(-Math.PI/2);
    d.ex.forEach(([x, y])=>{
      for(const sx of x > 0.01 ? [-1, 1] : [1]){
        const f = new THREE.Group();
        const a = new THREE.Mesh(geo, fm), b = new THREE.Mesh(geo, fm); b.rotation.z = Math.PI/2;
        f.add(a, b); f.position.set(sx * x, y, -L/2 + 0.02); f.visible = false; car.tilt.add(f); car.flames.push(f);
      }
    });
    car.flameMat = fm;
  }

  // ------------------------------------------------------------------ UI shell
  function buildUI(){
    const el = document.createElement('div');
    el.id = 'nr'; el.className = 'nr';
    el.innerHTML = `
      <canvas id="nrCanvas"></canvas>
      <div class="nr-garage" id="nrGarage">
        <button class="nr-back" id="nrExit">‹ Neoblox</button>
        <div class="nr-brand"><b>NEO<span>NITRO</span></b><small>Street Racing</small></div>
        <div class="nr-carinfo">
          <div class="nr-cls" id="nrCls">S</div>
          <div class="nr-maker" id="nrMaker"></div>
          <div class="nr-name" id="nrName"></div>
          <div class="nr-tag" id="nrTag"></div>
          <div class="nr-stats" id="nrStats"></div>
          <div class="nr-paint" id="nrPaint"></div>
        </div>
        <div class="nr-side">
          <div class="nr-opt"><span>Time</span><div class="nr-seg" id="nrMood"><button data-v="night" class="on">🌙 Night</button><button data-v="sunset">🌇 Sunset</button></div></div>
          <div class="nr-opt"><span>Steering</span><div class="nr-seg" id="nrSteer"><button data-v="manual" class="on">Manual</button><button data-v="auto">Auto-steer</button></div></div>
          <div class="nr-opt"><span>Graphics</span><div class="nr-seg" id="nrGfx"><button data-v="high" class="on">Ultra</button><button data-v="low">Fast</button></div></div>
          <div class="nr-track"><b>Dubai Night Circuit</b><small>4.2 km · ${LAPS} laps · 6 racers · jump, barrel roll, tunnel</small><small id="nrBest"></small></div>
          <button class="nr-go" id="nrGo">RACE <span>▶</span></button>
        </div>
        <div class="nr-cars" id="nrCars"></div>
        <div class="nr-loadcar" id="nrLoadCar" hidden><i></i><span>Loading car…</span></div>
      </div>
      <div class="nr-loading" id="nrLoading" hidden><div class="nr-brand big"><b>NEO<span>NITRO</span></b></div><div class="nr-bar"><i id="nrLoadBar"></i></div><small id="nrLoadTxt">Loading…</small>
        <div class="nr-tip" id="nrTip"></div></div>
      <div class="nr-hud" id="nrHud" hidden>
        <div class="nr-tl"><div class="nr-pos"><b id="nrPos">6</b><span id="nrPosN">/6</span></div><div class="nr-lap" id="nrLap">LAP 1/${LAPS}</div><div class="nr-time" id="nrTime">0:00.00</div><div class="nr-best" id="nrBestLap"></div></div>
        <canvas class="nr-map" id="nrMap" width="220" height="220"></canvas>
        <button class="nr-pause-btn" id="nrPauseBtn" aria-label="Pause">❚❚</button>
        <div class="nr-msgs" id="nrMsgs"></div>
        <div class="nr-count" id="nrCount"></div>
        <div class="nr-wrong" id="nrWrong" hidden>WRONG WAY</div>
        <div class="nr-speedo"><div class="nr-spd"><b id="nrSpd">0</b><span>KM/H</span></div><div class="nr-gear" id="nrGear">N</div>
          <div class="nr-nitro"><div class="nr-nbar"><i id="nrN1"></i></div><span id="nrNlbl">NITRO</span></div></div>
        <div class="nr-keys" id="nrKeys">←/→ steer · ↓ drift · SPACE nitro · C camera · R reset</div>
        <div class="nr-touch" id="nrTouch">
          <button class="t-l" data-k="left">◀</button><button class="t-r" data-k="right">▶</button>
          <button class="t-d" data-k="drift">DRIFT</button><button class="t-n" data-k="nitro">NITRO</button>
        </div>
      </div>
      <div class="nr-pause" id="nrPause" hidden><div class="nr-panel"><h2>PAUSED</h2><button data-a="resume">Resume</button><button data-a="restart">Restart</button><button data-a="garage">Garage</button><button data-a="music">Music: on</button><button data-a="exit">Exit to Neoblox</button></div></div>
      <div class="nr-results" id="nrResults" hidden></div>`;
    document.body.appendChild(el);
    return el;
  }

  // ------------------------------------------------------------------ open / close
  R.open = function(opts){
    if(S) return;
    opts = opts || {};
    const el = buildUI();
    const canvas = $('#nrCanvas', el);
    const touch = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, touch ? 1.25 : 1.5));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = false;
    S = {
      el, canvas, renderer, touch, mode: 'garage', t: 0, keys: {}, tkeys: {},
      carIdx: clamp(+(localStorageGet('nn_car') || 3), 0, CARS.length - 1),
      paint: JSON.parse(localStorageGet('nn_paint') || '{}'),
      mood: localStorageGet('nn_mood') || 'night', steerMode: localStorageGet('nn_steer') || (touch ? 'auto' : 'manual'),
      gfx: localStorageGet('nn_gfx') || (touch ? 'low' : 'high'),
      music: localStorageGet('nn_music') !== 'off',
      onClose: opts.onClose || null,
    };
    document.body.classList.add('nr-on');
    try{ if(document.pointerLockElement) document.exitPointerLock(); }catch(e){}
    S.post = R.World.createPost(renderer);
    resize(); window.addEventListener('resize', resize);
    installInput();
    Audio.init();
    wireGarage();
    enterGarage();
    S.last = performance.now();
    const loop = ()=>{ if(!S) return; S.raf = requestAnimationFrame(loop); frame(); };
    S.raf = requestAnimationFrame(loop);
    if(opts.quick) startRace(opts.quick);
  };
  R.close = function(){
    if(!S) return;
    cancelAnimationFrame(S.raf);
    window.removeEventListener('resize', resize);
    removeInput();
    Audio.stop();
    if(S.race) disposeRace();
    if(S.garage){ S.garage.dispose(); }
    S.post.dispose();
    S.renderer.dispose();
    try{ S.renderer.forceContextLoss(); }catch(e){}
    S.el.remove();
    document.body.classList.remove('nr-on');
    const cb = S.onClose; S = null;
    if(cb) try{ cb(); }catch(e){}
  };
  function localStorageGet(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
  function localStorageSet(k, v){ try{ localStorage.setItem(k, v); }catch(e){} }
  function resize(){
    if(!S) return;
    const w = window.innerWidth, h = window.innerHeight;
    S.renderer.setSize(w, h, false);
    S.canvas.style.width = w + 'px'; S.canvas.style.height = h + 'px';
    const pr = S.renderer.getPixelRatio();
    S.post.setSize(w * pr, h * pr);
    if(S.camera){ S.camera.aspect = w / h; S.camera.updateProjectionMatrix(); }
    if(S.garage){ S.garage.camera.aspect = w / h; S.garage.camera.updateProjectionMatrix(); }
  }

  // ------------------------------------------------------------------ the garage
  function wireGarage(){
    const el = S.el;
    $('#nrExit', el).addEventListener('click', ()=> R.close());
    $('#nrGo', el).addEventListener('click', ()=> startRace({}));
    const seg = (id, key, store)=>{
      const box = $(id, el);
      box.querySelectorAll('button').forEach(b=>{
        b.classList.toggle('on', b.dataset.v === S[key]);
        b.addEventListener('click', ()=>{ S[key] = b.dataset.v; localStorageSet(store, b.dataset.v); box.querySelectorAll('button').forEach(x=> x.classList.toggle('on', x === b)); Audio.click(); });
      });
    };
    seg('#nrMood', 'mood', 'nn_mood'); seg('#nrSteer', 'steerMode', 'nn_steer'); seg('#nrGfx', 'gfx', 'nn_gfx');
    const cars = $('#nrCars', el);
    cars.innerHTML = CARS.map((c, i)=> `<button data-i="${i}"><i class="cls c${c.cls}">${c.cls}</i><b>${esc(c.maker)}</b><span>${esc(c.name)}</span></button>`).join('');
    cars.addEventListener('click', (e)=>{ const b = e.target.closest('button'); if(b){ pickCar(+b.dataset.i); Audio.click(); } });
    // drag to spin the car
    let drag = null;
    S.canvas.addEventListener('pointerdown', (e)=>{ if(S && S.mode === 'garage') drag = { x: e.clientX, r: S.garage.spin }; });
    window.addEventListener('pointermove', S._pm = (e)=>{ if(drag && S && S.garage){ S.garage.spin = drag.r + (e.clientX - drag.x) * 0.01; S.garage.userSpin = 2.5; } });
    window.addEventListener('pointerup', S._pu = ()=>{ drag = null; });
  }
  function buildGarage(){
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x06070b);
    scene.fog = new THREE.Fog(0x06070b, 14, 38);
    const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.1, 200);
    // studio light for reflections: soft boxes overhead and neon strips
    const pm = new THREE.PMREMGenerator(S.renderer);
    const env = new THREE.Scene(); env.background = new THREE.Color(0x0a0b10);
    const box = (w, h, d, c, x, y, z)=>{ const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: c })); m.position.set(x, y, z); env.add(m); };
    box(10, 0.2, 5, new THREE.Color(1, 1, 1).multiplyScalar(3), 0, 8, 0);
    box(0.3, 4, 16, new THREE.Color(0.3, 0.9, 1).multiplyScalar(2), -9, 2, 0);
    box(0.3, 4, 16, new THREE.Color(1, 0.3, 0.9).multiplyScalar(1.6), 9, 2, 0);
    box(16, 3, 0.3, new THREE.Color(1, 0.85, 0.7).multiplyScalar(0.9), 0, 3, -10);
    box(30, 0.1, 30, new THREE.Color(0.01, 0.01, 0.012), 0, -1, 0);
    const envTex = pm.fromScene(env, 0.02).texture; pm.dispose();
    scene.environment = envTex;
    scene.add(new THREE.HemisphereLight(0x8899bb, 0x111111, 0.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(4, 8, 5); scene.add(key);
    const rim = new THREE.DirectionalLight(0x66ddff, 1.2); rim.position.set(-6, 3, -6); scene.add(rim);
    const rim2 = new THREE.DirectionalLight(0xff55dd, 0.9); rim2.position.set(6, 2, -5); scene.add(rim2);
    // floor: glossy dark, a turntable with a glowing ring
    const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ color: 0x040507, roughness: 0.32, metalness: 0.3, envMapIntensity: 0.35 }));
    floor.rotation.x = -Math.PI/2; scene.add(floor);
    const table = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.7, 0.08, 72), new THREE.MeshStandardMaterial({ color: 0x0c0d11, roughness: 0.22, metalness: 0.7, envMapIntensity: 0.5 }));
    table.position.y = 0.04; scene.add(table);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.68, 0.035, 8, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 0.95, 1).multiplyScalar(3) }));
    ring.rotation.x = Math.PI/2; ring.position.y = 0.08; scene.add(ring);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.05, 8, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(2.2) }));
    halo.rotation.x = Math.PI/2; halo.position.y = 6.5; scene.add(halo);
    for(let i=0;i<14;i++){ const a = i / 14 * TAU; const s = new THREE.Mesh(new THREE.BoxGeometry(0.12, 7, 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(i % 2 ? 0x29e7ff : 0xff3df0).multiplyScalar(1.6) })); s.position.set(Math.cos(a) * 14, 3.5, Math.sin(a) * 14); scene.add(s); }
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: R.World.glowTex('rgba(0,0,0,1)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false, opacity: 0.8 }));
    shadow.rotation.x = -Math.PI/2; shadow.position.y = 0.085; scene.add(shadow);
    const holder = new THREE.Group(); holder.position.y = 0.08; scene.add(holder);
    return { scene, camera, holder, table, ring, shadow, spin: 0.6, userSpin: 0, car: null,
      dispose(){ scene.traverse(o=>{ if(o.geometry && !o.userData.shared) o.geometry.dispose(); }); envTex.dispose(); } };
  }
  function enterGarage(){
    S.mode = 'garage';
    if(!S.garage) S.garage = buildGarage();
    $('#nrGarage', S.el).hidden = false; $('#nrHud', S.el).hidden = true; $('#nrResults', S.el).hidden = true; $('#nrPause', S.el).hidden = true; $('#nrLoading', S.el).hidden = true;
    pickCar(S.carIdx);
    Audio.music(S.music ? 0.5 : 0);
    Audio.engineOff();
  }
  function statBars(def){
    const top = clamp((def.top - 260) / 130, 0.1, 1), acc = clamp((5 - def.zero) / 3, 0.1, 1);
    const row = (n, v, t)=> `<div class="nr-stat"><span>${n}</span><div><i style="width:${(v*100).toFixed(0)}%"></i></div><b>${t}</b></div>`;
    return row('Top speed', top, def.top + ' km/h') + row('Acceleration', acc, def.zero.toFixed(1) + ' s') + row('Handling', def.hand, Math.round(def.hand * 100)) + row('Nitro', def.nitro, Math.round(def.nitro * 100));
  }
  function pickCar(i){
    S.carIdx = i; localStorageSet('nn_car', i);
    const def = CARS[i], el = S.el;
    $('#nrCls', el).textContent = def.cls; $('#nrCls', el).className = 'nr-cls c' + def.cls;
    $('#nrMaker', el).textContent = def.maker; $('#nrName', el).textContent = def.name; $('#nrTag', el).textContent = def.tag;
    $('#nrStats', el).innerHTML = statBars(def);
    el.querySelectorAll('#nrCars button').forEach(b=> b.classList.toggle('on', +b.dataset.i === i));
    const best = +localStorageGet('nn_best_' + def.id) || 0;
    $('#nrBest', el).textContent = best ? 'Your best lap: ' + fmtTime(best) : '';
    const pb = $('#nrPaint', el);
    pb.innerHTML = def.paints ? def.paints.map(p=> `<button style="--c:${p}" data-p="${p}" class="${(S.paint[def.id] || def.paints[0]) === p ? 'on' : ''}"></button>`).join('') : '<small>Factory livery</small>';
    pb.onclick = (e)=>{ const b = e.target.closest('button'); if(!b) return; S.paint[def.id] = b.dataset.p; localStorageSet('nn_paint', JSON.stringify(S.paint)); pb.querySelectorAll('button').forEach(x=> x.classList.toggle('on', x === b)); if(S.garage.car && S.garage.car.def === def) setPaint(S.garage.car, b.dataset.p); Audio.click(); };
    const g = S.garage;
    if(g.car){ g.holder.remove(g.car.root); g.car = null; }
    $('#nrLoadCar', el).hidden = false;
    $('#nrGo', el).disabled = true;
    loadCar(def).then(()=>{
      if(!S || S.carIdx !== i || S.mode !== 'garage') return;
      const car = makeCarObject(def, def.paints ? (S.paint[def.id] || def.paints[0]) : null);
      if(models[def.id].backup) $('#nrTag', el).textContent = def.tag + ' · backup car';
      car.heads.concat(car.tails).forEach(s=> s.visible = false); // lights off in the showroom
      g.car = car; g.holder.add(car.root);
      g.shadow.scale.set(car.info.W * 1.9, car.info.L * 1.35, 1);
      g.drop = 1;
      $('#nrLoadCar', el).hidden = true; $('#nrGo', el).disabled = false;
      // warm the others up in the background
      CARS.forEach(c=> loadCar(c).catch(()=>{}));
    }).catch((e)=>{ console.warn('NeoNitro car', e); $('#nrLoadCar', el).querySelector('span').textContent = 'Couldn\'t load this car'; });
  }
  function garageFrame(dt){
    const g = S.garage;
    g.userSpin = Math.max(0, g.userSpin - dt);
    if(g.userSpin <= 0) g.spin += dt * 0.22;
    g.holder.rotation.y = g.spin;
    if(g.drop){ g.drop = Math.max(0, g.drop - dt * 2.5); g.holder.position.y = 0.08 + g.drop * g.drop * 1.2; }
    const t = S.t;
    const narrow = window.innerWidth < 760;
    g.camera.position.set(Math.sin(t * 0.05) * 1.2, 2.35 + Math.sin(t * 0.13) * 0.15, narrow ? 12.5 : 11);
    g.camera.lookAt(0, narrow ? 0.1 : 0.45, 0);
    if(g.car){ const wh = g.car.wheels; for(const k in wh) wh[k].spin.rotation.x = 0; }
    g.ring.material.color.setHSL(0.52 + Math.sin(t * 0.4) * 0.04, 1, 0.6).multiplyScalar(1.8);
    S.post.render(g.scene, g.camera, { bloom: 0.5, speed: 0, nitro: 0, exposure: 1.1, time: t, threshold: 1.2 });
  }

  // ------------------------------------------------------------------ the race
  const TIPS = ['Tap DRIFT while you turn to slide through corners — drifting fills your nitro.', 'A full nitro bar turns purple: hit NITRO for a SHOCKWAVE — anything you touch gets taken down.', 'Hit the twisted ramp on the start straight for a barrel roll!', 'Ram rivals into the wall for a TAKEDOWN.', 'Near misses and big air give you nitro too.', 'Press C to change the camera.'];
  function startRace(opts){
    if(!S) return;
    const def = CARS[opts.car != null ? opts.car : S.carIdx];
    if(opts.mood) S.mood = opts.mood;
    if(opts.steer) S.steerMode = opts.steer;
    S.mode = 'loading';
    const el = S.el;
    $('#nrGarage', el).hidden = true; $('#nrLoading', el).hidden = false; $('#nrResults', el).hidden = true;
    $('#nrTip', el).textContent = '💡 ' + TIPS[Math.floor(Math.random() * TIPS.length)];
    const bar = $('#nrLoadBar', el), txt = $('#nrLoadTxt', el);
    let done = 0;
    const tick = (n)=>{ done += n; bar.style.width = Math.min(100, done) + '%'; };
    txt.textContent = 'Loading cars…';
    Promise.all(CARS.map(c=> loadCar(c).then(()=> tick(14)))).then(()=>{
      txt.textContent = 'Building the Dubai Night Circuit…';
      return new Promise(r=> setTimeout(r, 30));
    }).then(()=>{
      if(!S) return;
      if(S.race) disposeRace();
      buildRace(def, opts);
      tick(30);
      setTimeout(()=>{ if(!S) return; $('#nrLoading', el).hidden = true; beginCountdown(); }, 250);
    }).catch((e)=>{ console.error(e); txt.textContent = 'Couldn\'t load the race — check your connection.'; });
  }
  function buildRace(def, opts){
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.15, 6000);
    S.camera = camera;
    const T = R.World.build(scene, S.renderer, S.mood, S.gfx);
    // player headlights light the road for real
    const fx = makeFx(scene);
    const race = { scene, camera, T, fx, cars: [], t: 0, count: 3.999, intro: 0, ready: false, started: false, finished: false, slow: 1, slowT: 0, msgs: [], camMode: 0, shake: 0, flash: 0, lapStart: 0, laps: opts.laps || LAPS };
    S.race = race;
    // grid: rivals first, the player starts last (you work your way up)
    const others = CARS.filter(c=> c !== def);
    const field = others.concat([others[Math.floor(Math.random() * others.length)]]).slice(0, 5);
    const names = RIVAL_NAMES.slice().sort(()=> Math.random() - 0.5);
    field.forEach((d, k)=>{
      const paint = d.paints ? d.paints[(k + 1 + Math.floor(Math.random() * 3)) % d.paints.length] : null;
      race.cars.push(newRacer(d, paint, false, names[k], k));
    });
    const me = newRacer(def, def.paints ? (S.paint[def.id] || def.paints[0]) : null, true, (typeof Profile !== 'undefined' && Profile.name) || 'You', 5);
    race.cars.push(me); race.me = me;
    for(const c of race.cars){ scene.add(c.obj.root); scene.add(c.shadow); }
    // the player's headlight beam
    if(S.mood === 'night'){
      const spot = new THREE.SpotLight(0xe8f0ff, 3.2, 95, 0.42, 0.55, 1.2);
      spot.position.set(0, 0.8, 1.6); spot.target.position.set(0, 0, 22);
      me.obj.tilt.add(spot); me.obj.tilt.add(spot.target);
    }
    S.mode = 'race';
    $('#nrHud', S.el).hidden = false;
    $('#nrTouch', S.el).style.display = S.touch ? '' : 'none';
    $('#nrKeys', S.el).style.display = S.touch ? 'none' : '';
    $('#nrPosN', S.el).textContent = '/' + race.cars.length;
    buildMinimap(T);
    Audio.engineOn(def);
    Audio.music(S.music ? 1 : 0);
  }
  function newRacer(def, paint, player, name, slot){
    const T = S.race.T;
    const obj = makeCarObject(def, paint);
    const g = T.grid[slot];
    const st = R.World.frame(T, g.s);
    const rl = Math.hypot(st.rx, st.rz);
    const c = {
      def, obj, player, name, slot, info: obj.info,
      s: g.s, d: g.d, dist: g.s - T.L, lap: 0, done: false, finishT: 0, best: 0, lapT0: 0,
      x: st.px + st.rx/rl * g.d, z: st.pz + st.rz/rl * g.d, y: st.py, vy: 0, air: false, airT: 0,
      h: Math.atan2(st.tx, st.tz), phi: Math.atan2(st.tx, st.tz), speed: 0, steer: 0,
      vmax: def.top / 3.6 * 0.93, accel: (100/3.6) / def.zero * 1.05, hand: def.hand,
      nitro: player ? 0.35 : 0.5, nitroOn: false, shock: false, drifting: false, driftT: 0, slip: 0,
      pitch: 0, roll: 0, rollV: 0, airRoll: 0, airRollV: 0, n: new THREE.Vector3(0, 1, 0), wrecked: 0, wreckSpin: null,
      hl: obj.info.L/2 * 0.9, hw: obj.info.W/2 * 0.86, wheelRot: 0, hint: null,
      // rivals
      skill: player ? 1 : 0.92 + Math.random() * 0.08, lane: (Math.random() - 0.5) * 8, td: g.d, dv: 0, tvT: 0, tSpeed: 0, nitroT: 0, hitT: -9,
    };
    // blob shadow on the road
    c.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadowTex(), transparent: true, depthWrite: false, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -3 }));
    c.shadow.rotation.x = -Math.PI/2; c.shadow.scale.set(obj.info.W * 1.5, obj.info.L * 1.25, 1);
    c.shadow.renderOrder = 1;
    placeCar(c, 0);
    return c;
  }
  let _shadowTex = null;
  function shadowTex(){
    if(_shadowTex) return _shadowTex;
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const x = cv.getContext('2d');
    const g = x.createRadialGradient(64, 64, 10, 64, 64, 64); g.addColorStop(0, 'rgba(0,0,0,0.95)'); g.addColorStop(0.55, 'rgba(0,0,0,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    _shadowTex = new THREE.CanvasTexture(cv); return _shadowTex;
  }
  function disposeRace(){
    const r = S.race; if(!r) return;
    r.T.dispose();
    r.fx.dispose();
    r.scene.traverse(o=>{ if(o.isMesh && o.material && o.material.userData && o.material.userData.paint) o.material.dispose(); });
    S.race = null; S.camera = null;
  }

  // ------------------------------------------------------------------ countdown / flow
  function beginCountdown(){
    const r = S.race;
    r.count = 3.999; r.started = false;
    r.intro = 0; r.ready = true;
    Audio.beep(0);
  }
  function msg(text, cls, big){
    const box = $('#nrMsgs', S.el);
    const m = document.createElement('div');
    m.className = 'nr-msg ' + (cls || '') + (big ? ' big' : '');
    m.innerHTML = text;
    box.appendChild(m);
    setTimeout(()=>{ m.classList.add('out'); setTimeout(()=> m.remove(), 400); }, big ? 1400 : 1100);
    while(box.children.length > 4) box.firstChild.remove();
  }
  function fmtTime(t){ t = Math.max(0, t); const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2); }
  function ordinal(n){ return n + (['th','st','nd','rd'][(n % 100 - 20) % 10] || ['th','st','nd','rd'][n % 100] || 'th'); }
  function addNitro(c, v){ if(!c.shock) c.nitro = Math.min(1, c.nitro + v * c.def.nitro); }

  // ------------------------------------------------------------------ input
  function installInput(){
    const typing = (e)=>{ const t = e.target; if(!t || !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return false; if(S.el.contains(t)) return true; const q = t.getBoundingClientRect(), a = q.width ? document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2) : null; if(a && (a === t || t.contains(a))) return true; try{ t.blur(); }catch(err){} return false; };   // (a chat box underneath the game doesn't get your keys)
    S._kd = (e)=>{
      if(!S || typing(e)) return;
      Audio.resume();
      const k = e.key.toLowerCase();
      S.keys[k] = true;
      if(S.mode === 'race' || S.mode === 'garage') e.stopImmediatePropagation();
      if(S.mode === 'race'){
        if(['arrowleft','arrowright','arrowup','arrowdown',' '].includes(k)) e.preventDefault();
        if(k === 'escape' || k === 'p') togglePause();
        if(k === 'c'){ S.race.camMode = (S.race.camMode + 1) % 3; }
        if(k === 'r' && S.race.started && !S.race.me.wrecked) respawn(S.race.me, 0.45);
        if(k === 'm') setMusic(!S.music);
      } else if(S.mode === 'garage'){
        if(k === 'arrowleft') pickCar((S.carIdx + CARS.length - 1) % CARS.length);
        if(k === 'arrowright') pickCar((S.carIdx + 1) % CARS.length);
        if(k === 'enter' && !$('#nrGo', S.el).disabled) startRace({});
        if(k === 'escape') R.close();
      }
    };
    S._ku = (e)=>{ if(!S || typing(e)) return; S.keys[e.key.toLowerCase()] = false; if(S.mode === 'race' || S.mode === 'garage') e.stopImmediatePropagation(); };
    S.el.addEventListener('pointerdown', ()=> Audio.resume(), true);
    window.addEventListener('keydown', S._kd, true);
    window.addEventListener('keyup', S._ku, true);
    const tc = $('#nrTouch', S.el);
    const set = (e, v)=>{ const b = e.target.closest('[data-k]'); if(!b) return; e.preventDefault(); S.tkeys[b.dataset.k] = v; b.classList.toggle('on', v); };
    tc.addEventListener('pointerdown', (e)=> set(e, true));
    ['pointerup','pointercancel','pointerleave','pointerout'].forEach(ev=> tc.addEventListener(ev, (e)=> set(e, false)));
    $('#nrPauseBtn', S.el).addEventListener('click', togglePause);
    $('#nrPause', S.el).addEventListener('click', (e)=>{
      const b = e.target.closest('[data-a]'); if(!b) return;
      const a = b.dataset.a;
      if(a === 'resume') togglePause();
      if(a === 'restart'){ togglePause(); startRace({ car: CARS.indexOf(S.race.me.def) }); }
      if(a === 'garage'){ togglePause(); disposeRace(); enterGarage(); }
      if(a === 'music'){ setMusic(!S.music); b.textContent = 'Music: ' + (S.music ? 'on' : 'off'); }
      if(a === 'exit') R.close();
    });
    document.addEventListener('visibilitychange', S._vis = ()=>{ if(document.hidden && S && S.mode === 'race' && !S.paused) togglePause(); });
  }
  function removeInput(){
    window.removeEventListener('keydown', S._kd, true);
    window.removeEventListener('keyup', S._ku, true);
    window.removeEventListener('pointermove', S._pm);
    window.removeEventListener('pointerup', S._pu);
    document.removeEventListener('visibilitychange', S._vis);
  }
  function setMusic(on){ S.music = on; localStorageSet('nn_music', on ? 'on' : 'off'); Audio.music(on ? (S.mode === 'race' ? 1 : 0.5) : 0); }
  function togglePause(){
    if(!S || !S.race) return;
    S.paused = !S.paused;
    $('#nrPause', S.el).hidden = !S.paused;
    $('#nrPause [data-a="music"]', S.el).textContent = 'Music: ' + (S.music ? 'on' : 'off');
    Audio.pause(S.paused);
  }
  function readInput(){
    const k = S.keys, t = S.tkeys;
    let steer = 0;
    if(k.arrowleft || k.a || t.left) steer -= 1;
    if(k.arrowright || k.d || t.right) steer += 1;
    let drift = !!(k.arrowdown || k.s || k.control || t.drift);
    let nitro = !!(k[' '] || k.shift || k.n || t.nitro);
    // gamepad
    try{
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for(const p of pads){ if(!p) continue;
        const ax = p.axes[0] || 0; if(Math.abs(ax) > 0.15) steer = clamp(ax * 1.2, -1, 1);
        if(p.buttons[0] && p.buttons[0].pressed || p.buttons[7] && p.buttons[7].value > 0.4) nitro = true;
        if(p.buttons[1] && p.buttons[1].pressed || p.buttons[6] && p.buttons[6].value > 0.4) drift = true;
      }
    }catch(e){}
    return { steer, drift, nitro };
  }

  // ------------------------------------------------------------------ the main frame
  function frame(){
    const now = performance.now();
    let dt = Math.min(0.05, (now - S.last) / 1000); S.last = now;
    if(S.manual) return;
    tick(dt, true);
  }
  function tick(dt, draw){
    S.t += dt;
    if(S.mode === 'garage' && S.garage){ if(draw) garageFrame(dt); return; }
    if(S.mode === 'loading'){ S.renderer.setRenderTarget(null); S.renderer.setClearColor(0x05060a); S.renderer.clear(); return; }
    const r = S.race; if(!r) return;
    if(S.paused){ if(draw) render(r, 0); return; }
    // slow motion (takedowns, wrecks)
    if(r.slowT > 0){ r.slowT -= dt; r.slow = lerp(r.slow, 0.3, 1 - Math.exp(-dt * 10)); } else r.slow = lerp(r.slow, 1, 1 - Math.exp(-dt * 4));
    const gdt = dt * r.slow;
    // countdown
    if(!r.started){
      if(r.ready) r.count -= dt;
      const n = Math.ceil(r.count);
      const cd = $('#nrCount', S.el);
      if(n !== r.lastN){ r.lastN = n; if(n > 0){ cd.textContent = n; cd.className = 'nr-count show'; Audio.beep(0); } }
      if(r.count <= 0){
        r.started = true; r.t = 0; cd.textContent = 'GO!'; cd.className = 'nr-count show go'; Audio.beep(1);
        setTimeout(()=>{ if(S && S.el) $('#nrCount', S.el).className = 'nr-count'; }, 900);
        // perfect start: hold nitro as it says GO
        r.goT = 0;
      }
    } else if(!r.finished) r.t += gdt;
    const inp = readInput();
    if(r.started && r.goT != null){ r.goT += dt; if(r.goT < 0.45 && inp.nitro && !r.me.perfect){ r.me.perfect = true; r.me.speed = 24; r.me.nitro = Math.min(1, r.me.nitro + 0.15); msg('PERFECT START!', 'gold'); Audio.whoosh(); } if(r.goT > 1) r.goT = null; }
    // drive
    const steps = Math.max(1, Math.ceil(gdt / (1/120)));
    const h = gdt / steps;
    for(let i=0;i<steps;i++){
      for(const c of r.cars){
        if(c.wrecked){ stepWreck(c, h); continue; }
        if(c.player && !r.finished){
          const auto = S.steerMode === 'auto' ? autoDrive(c) : null;
          const pin = { steer: inp.steer, drift: inp.drift, nitro: inp.nitro };
          if(auto && Math.abs(inp.steer) < 0.1){ pin.steer = auto.steer; if(auto.drift && !inp.drift) pin.drift = auto.drift; }
          stepPlayer(c, h, r.started ? pin : { steer: 0, drift: false, nitro: false });
        } else if(c.player){ const a = autoDrive(c); stepPlayer(c, h, { steer: a.steer, drift: a.drift, nitro: false }); }
        else stepRival(c, h, r.started);
      }
      collide(r);
    }
    for(const c of r.cars) placeCar(c, gdt);
    progress(r);
    r.T.update(gdt, S.t);
    updateFx(r, gdt);
    updateCamera(r, dt, gdt);
    updateHud(r, dt);
    Audio.update(r, dt);
    if(draw) render(r, dt);
  }
  function render(r, dt){
    const me = r.me, sp = clamp(me.speed / 95, 0, 1);
    if(S.gfx === 'low'){
      S.renderer.setRenderTarget(null); S.renderer.toneMapping = THREE.ACESFilmicToneMapping; S.renderer.toneMappingExposure = 1.0;
      S.renderer.render(r.scene, r.camera); S.renderer.toneMapping = THREE.NoToneMapping; return;
    }
    r.flash = Math.max(0, r.flash - dt * 3);
    S.post.render(r.scene, r.camera, { bloom: r.T.mood.bloom, speed: sp * sp * (r.started ? 1 : 0), nitro: me.nitroOn ? (me.shock ? 1.3 : 0.8) : 0, exposure: r.T.mood.exposure, time: S.t, threshold: r.T.mood.threshold || 1.0, flash: r.flash });
  }

  // ------------------------------------------------------------------ driving
  const _sf = {};
  function stepPlayer(c, dt, inp){
    const T = S.race.T;
    if(!S.race.started){ c.speed = 0; vertical(c, dt); return; }
    c.steer += (inp.steer - c.steer) * Math.min(1, dt * (Math.abs(inp.steer) > Math.abs(c.steer) ? 7 : 10));
    const v = c.speed;
    // drift: tap brake while turning; it lasts while you keep turning
    if(!c.air && inp.drift && Math.abs(c.steer) > 0.3 && v > 17 && !c.drifting){
      c.drifting = true; c.driftT = 0; c.driftDir = Math.sign(c.steer); c.h -= c.driftDir * 0.16; Audio.chirp();
    }
    if(c.drifting){
      c.driftT += dt;
      const counter = Math.sign(c.steer) !== c.driftDir && Math.abs(c.steer) > 0.3;
      c.counterT = counter ? (c.counterT || 0) + dt : 0;
      if(Math.abs(c.steer) < 0.12 && !inp.drift || c.counterT > 0.22 || v < 12 || c.air){
        c.drifting = false;
        if(c.player && c.driftT > 0.8) msg('DRIFT <b>' + c.driftT.toFixed(1) + 's</b>', 'blue');
      }
    }
    const braking = inp.drift && !c.drifting;
    // nitro: hold it; a full bar is a SHOCKWAVE
    if(inp.nitro && !c.nitroOn && c.nitro > 0.08){ c.nitroOn = true; c.shock = c.nitro >= 0.995; if(c.player){ Audio.whoosh(c.shock); S.race.shake = Math.max(S.race.shake, 0.25); if(c.shock) msg('SHOCKWAVE!', 'purple', true); } }
    if(c.nitroOn){ c.nitro -= dt * (c.shock ? 0.28 : 0.33); if(c.nitro <= 0 || (!inp.nitro && !c.shock)){ c.nitroOn = false; c.shock = false; c.nitro = Math.max(0, c.nitro); } }
    // engine
    const vmax = c.vmax * (c.nitroOn ? (c.shock ? 1.24 : 1.14) : 1);
    let acc;
    if(braking) acc = -17;
    else if(v > vmax) acc = -(v - vmax) * 0.8;
    else acc = c.accel * (c.nitroOn ? 1.9 : 1) * Math.max(0.04, 1 - Math.pow(v / vmax, 1.7));
    acc -= 0.00025 * v * v;
    acc -= Math.abs(Math.sin(c.slip)) * v * (c.drifting ? 0.07 : 0.5);
    if(c.air) acc = Math.min(acc, 0) * 0.2;
    c.speed = Math.max(0, v + acc * dt);
    // steering
    const sf = clamp(c.speed / 95, 0, 1);
    let turn = c.hand * Math.min(1, c.speed / 7) * lerp(1.75, 0.66, sf);
    if(c.drifting) turn *= 1.6;
    if(c.air) turn *= 0.2;
    c.h -= c.steer * turn * dt;
    // the direction you travel follows where the car points, slowly while drifting
    const grip = c.air ? 0 : c.drifting ? 1.7 : 9;
    let slip = angDiff(c.h, c.phi);
    c.phi += slip * (1 - Math.exp(-grip * dt));
    slip = angDiff(c.h, c.phi);
    if(c.drifting && Math.abs(slip) > 0.62) c.phi = c.h - Math.sign(slip) * 0.62;
    c.slip = angDiff(c.h, c.phi);
    if(c.drifting && c.player) addNitro(c, Math.abs(c.slip) * dt * 0.32);
    // move
    c.x += Math.sin(c.phi) * c.speed * dt;
    c.z += Math.cos(c.phi) * c.speed * dt;
    const L = R.World.locate(T, c.x, c.z, c.hint);
    c.hint = L.i; c.s = L.s; c.d = L.d;
    // barriers
    const lim = T.half + 0.95 - c.hw;
    if(Math.abs(c.d) > lim && (!c.air || c.y - (c.groundY || c.y) < 1.1)){
      const f = R.World.frame(T, c.s, _sf);
      const rl = Math.hypot(f.rx, f.rz), over = Math.abs(c.d) - lim, sd = Math.sign(c.d);
      c.x -= f.rx/rl * over * sd; c.z -= f.rz/rl * over * sd; c.d = sd * lim;
      let th = Math.atan2(f.tx, f.tz); if(Math.abs(angDiff(c.phi, th)) > Math.PI/2) th += Math.PI;
      const a = angDiff(c.phi, th), impact = Math.abs(Math.sin(a));
      if(impact > 0.55 && c.speed > 40 && c.player){ wreck(c, 'WRECKED'); return; }
      c.phi = th + a * 0.2; c.h += angDiff(c.phi, c.h) * 0.25;
      c.speed *= 1 - 0.5 * impact - 0.01;
      if(c.player){ S.race.fx.sparks(c, sd); if(impact > 0.12){ S.race.shake = Math.max(S.race.shake, 0.3 + impact); Audio.hit(impact); } else Audio.scrape(); }
      c.wallT = S.race.t;
    }
    vertical(c, dt);
  }
  // height: follow the road, fly off ramps and crests
  const _srf = {};
  function vertical(c, dt){
    const T = S.race.T;
    const srf = R.World.surface(T, c.s, c.d, _srf);
    if(c.air){
      c.vy -= G * dt; c.y += c.vy * dt; c.airT += dt;
      c.airRoll += c.airRollV * dt;
      if(c.y <= srf.y && c.vy < 0){
        const hard = -c.vy;
        c.air = false; c.y = srf.y;
        // land square: finish any roll
        if(c.airRollV){ const full = Math.round(c.airRoll / TAU) * TAU; if(c.player && Math.abs(full) > 1) { msg('BARREL ROLL!', 'gold', true); addNitro(c, 0.3); } c.airRoll = 0; c.airRollV = 0; }
        c.pitchV = (c.pitchV || 0) - hard * 0.05;
        if(c.player){
          if(c.airT > 0.6){ msg('BIG AIR <b>' + c.airT.toFixed(1) + 's</b>', 'blue'); addNitro(c, c.airT * 0.12); }
          S.race.shake = Math.max(S.race.shake, Math.min(1, hard * 0.07)); Audio.land(hard);
          if(hard > 6) S.race.fx.sparks(c, 0);
        }
        c.vy = 0; c.airT = 0;
      }
    } else {
      const ny = c.y + c.vy * dt - 0.5 * G * dt * dt;
      if(ny > srf.y + 0.06 && c.vy > 1.5){
        c.air = true; c.airT = 0; c.y = ny;
        c.vy = Math.min(c.vy, 11.5);
        if(c.lastRamp){ c.vy = Math.min(11.5, c.vy * 1.05); if(c.lastRamp.kind === 'roll'){ const tAir = 2 * c.vy / G + 0.15; c.airRollV = (c.d > 0 ? -1 : 1) * TAU / tAir;
          // the player's barrel roll gets a slow-motion side camera
          if(c.player){ S.race.slowT = Math.max(S.race.slowT, tAir * 0.75); S.race.airCam = tAir * 0.9; S.race.airSide = c.d > 0 ? 1 : -1; } } }
        c.vy -= G * dt;
      } else {
        // following the road: vertical speed from how the surface moves under you. A sudden step
        // up (driving onto a ramp from its side) is a bump, not a launch.
        const rise = srf.y - c.y;
        const vy = rise / Math.max(dt, 1e-4);
        c.vy = rise > 0.3 ? Math.min(vy, 4) : clamp(vy, -30, 16);
        c.y = srf.y;
      }
    }
    c.lastRamp = srf.ramp || (c.air ? c.lastRamp : null);
    // ground normal (smoothed)
    c.n.lerp(new THREE.Vector3(srf.nx, srf.ny, srf.nz), c.air ? 0.02 : 0.25).normalize();
    c.groundY = srf.y;
  }
  // rivals drive along the track (fast, stable): s along it, d across it
  function stepRival(c, dt, go){
    const r = S.race, T = r.T, me = r.me;
    c.tvT -= dt;
    if(c.tvT <= 0){
      c.tvT = 0.15;
      // how fast can I take what's coming?
      let target = c.vmax * c.skill, f = {};
      for(let k=6; k<170; k+=8){
        R.World.frame(T, c.s + k, f);
        const curv = Math.abs(f.curv) + 1e-4;
        const vc = Math.sqrt(24 / curv);
        target = Math.min(target, Math.sqrt(vc*vc + 2 * 22 * k));
      }
      // rubber band: keep the race close
      const gap = me.dist - c.dist;
      if(gap > 60) target *= 1 + Math.min(0.12, gap / 1500);
      if(gap < -120) target *= 1 - Math.min(0.1, -gap / 3000);
      if(!go) target = 0;
      c.tSpeed = target;
      // racing line: inside of the coming corner, plus my own lane preference
      R.World.frame(T, c.s + 55, f);
      let td = c.lane - Math.sign(f.curv) * Math.min(1, Math.abs(f.curv) * 70) * 5.5;
      // overtake whoever is in front of me
      for(const o of r.cars){
        if(o === c || o.wrecked) continue;
        let ds = o.s - c.s; if(ds < -T.L/2) ds += T.L; if(ds > T.L/2) ds -= T.L;
        if(ds > 0 && ds < 22 && Math.abs(o.d - c.d) < 2.8 && o.speed < c.speed + 3){ td = o.d + (o.d > 0 ? -3.6 : 3.6); }
      }
      // nitro on straights
      if(go && !c.nitroOn && c.nitro > 0.4 && Math.abs(f.curv) < 0.003 && Math.random() < 0.06){ c.nitroOn = true; c.nitroT = 1.6 + Math.random(); }
      c.td = clamp(td, -T.half + c.hw + 0.4, T.half - c.hw - 0.4);
    }
    if(c.nitroOn){ c.nitroT -= dt; c.nitro -= dt * 0.25; if(c.nitroT <= 0 || c.nitro <= 0){ c.nitroOn = false; } } else if(go) c.nitro = Math.min(1, c.nitro + dt * 0.03);
    const tgt = c.tSpeed * (c.nitroOn ? 1.12 : 1);
    if(c.speed < tgt) c.speed = Math.min(tgt, c.speed + c.accel * (c.nitroOn ? 1.7 : 1) * Math.max(0.1, 1 - Math.pow(c.speed / (c.vmax * 1.15), 1.7)) * dt);
    else c.speed = Math.max(tgt, c.speed - 20 * dt);
    // sideways: steer towards the line, plus any shove from a collision
    const lat = clamp(c.td - c.d, -1, 1) * 4.5;
    c.dv *= Math.exp(-dt * 3);
    const dd = (lat + c.dv) * dt;
    c.d += dd;
    const lim = T.half + 0.95 - c.hw;
    if(Math.abs(c.d) > lim){
      if(Math.abs(c.dv) > 4.5 && r.t - c.hitT < 0.8){ takedown(c); return; }
      c.d = Math.sign(c.d) * lim; c.dv = 0;
    }
    c.s += c.speed * dt; if(c.s >= T.L) c.s -= T.L;
    const f = R.World.frame(T, c.s, _sf);
    const rl = Math.hypot(f.rx, f.rz);
    c.x = f.px + f.rx/rl * c.d; c.z = f.pz + f.rz/rl * c.d;
    const trackYaw = Math.atan2(f.tx, f.tz);
    c.phi = trackYaw - Math.atan2(dd / Math.max(dt, 1e-4), Math.max(c.speed, 5));
    // a little drift on the tight bends
    const drift = clamp(f.curv * c.speed * 0.9, -0.45, 0.45) * (c.speed > 25 ? 1 : 0);
    c.slip = lerp(c.slip, drift, 1 - Math.exp(-dt * 3));
    c.h = c.phi + c.slip;
    c.drifting = Math.abs(c.slip) > 0.18;
    c.hint = f.i;
    vertical(c, dt);
  }
  // steering for auto-steer (and the camera car after the finish): look ahead, aim, drift hairpins
  function autoDrive(c){
    const T = S.race.T, f = {};
    const ahead = 10 + c.speed * 0.55;
    R.World.frame(T, c.s + ahead, f);
    const rl = Math.hypot(f.rx, f.rz);
    let line = clamp(-Math.sign(f.curv) * Math.min(1, Math.abs(f.curv) * 70) * 5, -6, 6);
    // go for the ramps
    for(const rp of T.ramps){ let ds = rp.s - c.s; if(ds < 0) ds += T.L; if(ds < 170) line = (rp.d0 + rp.d1) / 2 + (rp.kind === 'roll' ? 1.2 : 0); }
    const tx = f.px + f.rx/rl * line, tz = f.pz + f.rz/rl * line;
    const want = Math.atan2(tx - c.x, tz - c.z);
    const err = angDiff(want, c.drifting ? c.phi : c.h);
    let steer = clamp(-err * 2.6, -1, 1);
    let maxCurv = 0;
    for(let k=10;k<80;k+=10){ R.World.frame(T, c.s + k, f); maxCurv = Math.max(maxCurv, Math.abs(f.curv)); }
    const drift = maxCurv > 0.012 && c.speed > 45;
    return { steer, drift };
  }

  // ------------------------------------------------------------------ crashes, takedowns
  function wreck(c, label){
    c.wrecked = 2.2; c.nitroOn = false; c.shock = false; c.drifting = false;
    c.wreckSpin = { x: (Math.random() - 0.5) * 7, y: (Math.random() - 0.5) * 6, z: (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 5) };
    c.wreckRot = { x: 0, y: 0, z: 0 };
    c.vy = 5 + c.speed * 0.06; c.air = true;
    const r = S.race;
    if(c.player){ msg(label || 'WRECKED', 'red', true); r.slowT = 1.3; r.shake = 1.2; r.flash = 0.25; Audio.crash(1); }
    else { Audio.crash(0.6); }
    r.fx.sparks(c, 0, 40);
  }
  function stepWreck(c, dt){
    c.wrecked -= dt;
    c.speed *= Math.exp(-dt * 1.1);
    c.x += Math.sin(c.phi) * c.speed * dt; c.z += Math.cos(c.phi) * c.speed * dt;
    const T = S.race.T;
    const L = R.World.locate(T, c.x, c.z, c.hint); c.hint = L.i; c.s = L.s; c.d = clamp(L.d, -T.half - 0.5, T.half + 0.5);
    const srf = R.World.surface(T, c.s, c.d, _srf);
    c.vy -= G * dt; c.y += c.vy * dt;
    if(c.y < srf.y + 0.4){ c.y = srf.y + 0.4; c.vy = Math.abs(c.vy) * 0.35; c.wreckSpin.x *= 0.7; c.wreckSpin.z *= 0.7; }
    c.wreckRot.x += c.wreckSpin.x * dt; c.wreckRot.y += c.wreckSpin.y * dt; c.wreckRot.z += c.wreckSpin.z * dt;
    if(c.wrecked <= 0) respawn(c, c.player ? 0.5 : 0.6);
  }
  function respawn(c, keep){
    const T = S.race.T;
    const back = c.player ? 0 : 25;
    c.s = (c.s - back + T.L) % T.L; c.dist -= back;
    c.d = clamp(c.d, -5, 5);
    const f = R.World.frame(T, c.s);
    const rl = Math.hypot(f.rx, f.rz);
    c.x = f.px + f.rx/rl * c.d; c.z = f.pz + f.rz/rl * c.d; c.y = f.py + 0.2; c.vy = 0; c.air = false;
    c.h = c.phi = Math.atan2(f.tx, f.tz);
    c.speed = Math.max(18, (c.speed || 0) * keep + (c.player ? 25 : 20));
    c.wrecked = 0; c.wreckRot = null; c.airRoll = 0; c.airRollV = 0; c.dv = 0; c.drifting = false;
    c.hint = f.i; c.ghost = 1.5;
  }
  function takedown(c){
    const r = S.race;
    if(c.wrecked) return;
    wreck(c);
    r.me.takedowns = (r.me.takedowns || 0) + 1;
    addNitro(r.me, 0.32);
    msg('TAKEDOWN!', 'red', true);
    r.slowT = 1.0; r.focus = c; r.focusT = 1.2; r.shake = Math.max(r.shake, 0.6);
  }
  // car-to-car contact (two circles per car)
  const _p = [0,0,0,0];
  function circles(c, out){
    const fx = Math.sin(c.h), fz = Math.cos(c.h), o = c.hl * 0.5;
    out[0] = c.x + fx * o; out[1] = c.z + fz * o; out[2] = c.x - fx * o; out[3] = c.z - fz * o;
    return out;
  }
  function collide(r){
    const me = r.me, cars = r.cars, T = r.T;
    // rivals vs rivals: keep apart sideways
    for(let i=0;i<cars.length;i++) for(let j=i+1;j<cars.length;j++){
      const a = cars[i], b = cars[j];
      if(a.player || b.player || a.wrecked || b.wrecked || a.ghost > 0 || b.ghost > 0) continue;
      let ds = b.s - a.s; if(ds < -T.L/2) ds += T.L; if(ds > T.L/2) ds -= T.L;
      if(Math.abs(ds) < a.hl + b.hl && Math.abs(b.d - a.d) < a.hw + b.hw){
        const push = (a.hw + b.hw - Math.abs(b.d - a.d)) * 0.5 * Math.sign(b.d - a.d || 1);
        a.d -= push; b.d += push;
        if(Math.abs(ds) < (a.hl + b.hl) * 0.6){ if(ds > 0) a.speed = Math.min(a.speed, b.speed); else b.speed = Math.min(b.speed, a.speed); }
      }
    }
    if(me.wrecked || me.ghost > 0) return;
    const pm = circles(me, [0,0,0,0]);
    for(const c of cars){
      if(c === me || c.wrecked || c.ghost > 0) continue;
      const dx0 = c.x - me.x, dz0 = c.z - me.z;
      if(dx0*dx0 + dz0*dz0 > 64) {
        // near miss: passing close at speed
        continue;
      }
      if(Math.abs(c.y - me.y) > 1.6) continue;
      const pc = circles(c, _p);
      const rad = me.hw + c.hw;
      let hit = false;
      for(let a=0;a<2;a++) for(let b=0;b<2;b++){
        let nx = pm[a*2] - pc[b*2], nz = pm[a*2+1] - pc[b*2+1];
        const dist = Math.hypot(nx, nz);
        if(dist >= rad || dist < 1e-4) continue;
        nx /= dist; nz /= dist;
        const pen = rad - dist;
        me.x += nx * pen * 0.5; me.z += nz * pen * 0.5;
        // the rival moves in track space
        const f = R.World.frame(T, c.s, _sf); const rl = Math.hypot(f.rx, f.rz), tl = Math.hypot(f.tx, f.tz);
        const rx = f.rx/rl, rz = f.rz/rl, tx = f.tx/tl, tz = f.tz/tl;
        c.d -= (nx * rx + nz * rz) * pen * 0.5;
        // velocities
        const vmx = Math.sin(me.phi) * me.speed, vmz = Math.cos(me.phi) * me.speed;
        const vcx = tx * c.speed + rx * c.dv, vcz = tz * c.speed + rz * c.dv;
        const vrel = (vmx - vcx) * nx + (vmz - vcz) * nz;
        if(vrel < 0){
          const j = -vrel * 1.1;
          const nvx = vmx + nx * j * 0.5, nvz = vmz + nz * j * 0.5;
          me.speed = Math.hypot(nvx, nvz); me.phi = Math.atan2(nvx, nvz); me.h += angDiff(me.phi, me.h) * 0.15;
          const cvx = vcx - nx * j * 0.5, cvz = vcz - nz * j * 0.5;
          c.speed = Math.max(0, cvx * tx + cvz * tz); c.dv = cvx * rx + cvz * rz;
          c.hitT = r.t;
          if(me.shock || j > 11) { takedown(c); hit = true; break; }
          if(j > 2){ r.shake = Math.max(r.shake, Math.min(0.8, j * 0.06)); Audio.hit(Math.min(1, j / 10)); r.fx.sparks(c, 0, 8); }
          me.bumpT = r.t;
        }
        hit = true;
      }
      if(hit) c.lastBump = r.t;
    }
    // near misses: a rival I just passed, close, without touching
    for(const c of cars){
      if(c === me || c.wrecked) continue;
      let ds = c.s - me.s; if(ds < -T.L/2) ds += T.L; if(ds > T.L/2) ds -= T.L;
      const side = ds > 0 ? 1 : -1;
      if(c.nmSide && side !== c.nmSide && Math.abs(ds) < 6){
        const gap = Math.abs(c.d - me.d) - me.hw - c.hw;
        if(gap < 1.1 && gap > -0.2 && me.speed - c.speed > 5 && r.t - (c.lastBump || -9) > 0.8){ msg('NEAR MISS', 'blue'); addNitro(me, 0.08); me.nearMiss = (me.nearMiss || 0) + 1; }
      }
      c.nmSide = side;
    }
  }

  // ------------------------------------------------------------------ placing the models
  const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _e = new THREE.Euler();
  function placeCar(c, dt){
    const o = c.obj;
    if(!(Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.z) && Number.isFinite(c.s) && Number.isFinite(c.d) && Number.isFinite(c.speed) && Number.isFinite(c.h))){
      c.s = Number.isFinite(c.prevS) ? c.prevS : 0; c.d = 0; c.speed = 20; c.vy = 0; c.air = false; c.wrecked = 0; c.airRoll = 0; c.airRollV = 0; c.slip = 0; c.dv = 0;
      if(!Number.isFinite(c.dist)) c.dist = 0;
      respawn(c, 0.5);
    }
    if(c.ghost > 0){ c.ghost -= dt; const vis = c.ghost <= 0 || Math.floor(c.ghost * 10) % 2 === 0; o.root.visible = vis; } else o.root.visible = true;
    o.root.position.set(c.x, c.y, c.z);
    _q.setFromUnitVectors(_up, c.n);
    _q2.setFromAxisAngle(_up, c.h);
    o.root.quaternion.copy(_q).multiply(_q2);
    if(c.wrecked && c.wreckRot){ o.air.rotation.set(c.wreckRot.x, c.wreckRot.y, c.wreckRot.z); }
    else {
      // in the air: nose follows the flight; barrel roll
      const airPitch = c.air ? clamp(-Math.atan2(c.vy, Math.max(c.speed, 1)) * 0.7, -0.5, 0.5) : 0;
      c.airPitch = lerp(c.airPitch || 0, airPitch, 1 - Math.exp(-dt * 6));
      o.air.rotation.set(c.airPitch, 0, c.airRoll || 0);
    }
    o.air.position.y = c.airRoll ? Math.abs(Math.sin(c.airRoll / 2)) * 0.6 : 0;
    // body: squat under power, dive braking, lean in corners, a little bounce
    const accel = c.lastSpeed != null && dt > 0 ? (c.speed - c.lastSpeed) / dt : 0; c.lastSpeed = c.speed;
    const lat = c.speed * (c.drifting ? c.slip * 1.5 : -c.steer * 0.35) * 0.012;
    c.pitch = lerp(c.pitch, clamp(-accel * 0.0028, -0.04, 0.035), 1 - Math.exp(-dt * 5));
    c.roll = lerp(c.roll, clamp(lat, -0.06, 0.06), 1 - Math.exp(-dt * 4));
    c.pitchV = (c.pitchV || 0) * Math.exp(-dt * 6); c.pk = (c.pk || 0) + (c.pitchV || 0) * dt; c.pk *= Math.exp(-dt * 8);
    o.tilt.rotation.set(c.pitch + c.pk, 0, c.roll);
    o.tilt.position.y = Math.sin(S.t * 13 + c.slot) * 0.004 * Math.min(1, c.speed / 30);
    // wheels: roll and steer
    c.wheelRot += c.speed * dt;
    const steerA = c.player ? -c.steer * lerp(0.45, 0.12, clamp(c.speed / 70, 0, 1)) + (c.drifting ? c.slip * 0.6 : 0) : clamp(-c.slip * 0.8, -0.3, 0.3);
    for(const k in o.wheels){
      const w = o.wheels[k];
      w.spin.rotation.x = c.wheelRot / w.r;
      if(k[0] === 'F') w.piv.rotation.y = steerA;
    }
    // lights: a lamp's glow only shows when you look at that end of the car, and fades up close
    const brake = c.player ? (S.keys.arrowdown || S.keys.s || S.tkeys.drift) : c.speed > c.tSpeed + 3;
    const cam = S.race && S.race.camera;
    let front = 0, near = 1;
    if(cam){ const dx = cam.position.x - c.x, dz = cam.position.z - c.z, dl = Math.hypot(dx, dz) || 1; front = (dx * Math.sin(c.h) + dz * Math.cos(c.h)) / dl; near = clamp((dl - 2.5) / 6, 0, 1); }
    for(const hd of o.heads) hd.material.opacity = (hd.userData.base || 0.85) * clamp(front * 2 - 0.2, 0, 1) * near;
    for(const t of o.tails) t.material.opacity = (brake ? 1 : (t.userData.base || 0.55)) * clamp(-front * 2 + 0.3, 0, 1) * (0.35 + 0.65 * near);
    // nitro flames
    const fl = c.nitroOn && !c.wrecked;
    for(const f of o.flames){
      f.visible = fl;
      if(fl){ const k = 0.75 + Math.random() * 0.5; f.scale.set(1 + Math.random()*0.2, 1, k * (c.shock ? 1.35 : 1)); }
    }
    if(fl) o.flameMat.color.setHex(c.shock ? 0xc060ff : 0x7fb4ff);
    // blob shadow on the road
    c.shadow.position.set(c.x, (c.groundY != null ? c.groundY : c.y) + 0.04, c.z);
    c.shadow.rotation.z = c.h;
    c.shadow.material.opacity = 0.85 * clamp(1 - (c.y - (c.groundY || c.y)) / 6, 0.15, 1);
  }

  // ------------------------------------------------------------------ race progress
  function progress(r){
    const T = r.T;
    for(const c of r.cars){
      if(c.prevS == null) c.prevS = c.s;
      let ds = c.s - c.prevS; if(ds < -T.L/2) ds += T.L; if(ds > T.L/2) ds -= T.L;
      c.prevS = c.s;
      if(!r.started) continue;
      const before = Math.floor(c.dist / T.L);
      c.dist += ds;
      const after = Math.floor(c.dist / T.L);
      if(after > before && after >= 1 && !c.done){
        const lapTime = r.t - c.lapT0; c.lapT0 = r.t;
        if(!c.best || lapTime < c.best) c.best = lapTime;
        if(c.player){
          if(after < r.laps) msg(after === r.laps - 1 ? 'FINAL LAP' : 'LAP ' + (after + 1), 'gold', true);
          const key = 'nn_best_' + c.def.id; const old = +localStorageGet(key) || 0;
          if(!old || lapTime < old){ localStorageSet(key, lapTime.toFixed(3)); if(old) msg('NEW BEST LAP ' + fmtTime(lapTime), 'blue'); }
        }
        if(after >= r.laps){ c.done = true; c.finishT = r.t; if(c.player) finishRace(r); }
      }
      // wrong way
      if(c.player){
        const f = R.World.frame(T, c.s, _sf);
        const back = Math.cos(angDiff(c.h, Math.atan2(f.tx, f.tz))) < -0.3 && c.speed > 3;
        c.wrongT = back ? (c.wrongT || 0) + 0.016 : 0;
        $('#nrWrong', S.el).hidden = !(c.wrongT > 1);
      }
    }
    // positions: finished first (by time), then by distance
    const order = r.cars.slice().sort((a, b)=> (a.done && b.done) ? a.finishT - b.finishT : a.done ? -1 : b.done ? 1 : b.dist - a.dist);
    order.forEach((c, i)=> c.pos = i + 1);
  }
  function finishRace(r){
    r.finished = true;
    const me = r.me;
    msg(ordinal(me.pos).toUpperCase() + '!', me.pos === 1 ? 'gold' : 'blue', true);
    if(me.pos === 1) Audio.win();
    setTimeout(()=> showResults(r), 2600);
  }
  function showResults(r){
    if(!S || S.race !== r) return;
    const me = r.me, T = r.T;
    // estimate times for rivals still driving
    const rows = r.cars.slice().sort((a, b)=> a.pos - b.pos).map(c=>{
      const t = c.done ? c.finishT : r.t + Math.max(0, (r.laps * T.L - c.dist)) / Math.max(30, c.speed || 30);
      return `<tr class="${c.player ? 'me' : ''}"><td>${c.pos}</td><td><b>${esc(c.name)}</b><small>${esc(c.def.maker + ' ' + c.def.name)}</small></td><td>${fmtTime(t)}</td><td>${c.best ? fmtTime(c.best) : '—'}</td></tr>`;
    }).join('');
    const box = $('#nrResults', S.el);
    box.innerHTML = `<div class="nr-panel wide">
      <div class="nr-place p${me.pos}">${ordinal(me.pos).toUpperCase()}</div>
      <div class="nr-sub">${me.pos === 1 ? 'You won the Dubai Night Circuit! 🏆' : me.pos <= 3 ? 'On the podium!' : 'Keep pushing — use drift and nitro!'}</div>
      <table class="nr-table"><tr><th>#</th><th>Racer</th><th>Time</th><th>Best lap</th></tr>${rows}</table>
      <div class="nr-awards"><span>⚡ Top speed <b>${Math.round((me.topSpeed || 0) * 3.6)} km/h</b></span><span>💥 Takedowns <b>${me.takedowns || 0}</b></span><span>🌀 Near misses <b>${me.nearMiss || 0}</b></span></div>
      <div class="nr-btns"><button data-a="again" class="go">Race again</button><button data-a="garage">Garage</button><button data-a="exit">Exit</button></div></div>`;
    box.hidden = false;
    box.onclick = (e)=>{ const b = e.target.closest('[data-a]'); if(!b) return; Audio.click();
      if(b.dataset.a === 'again') startRace({ car: CARS.indexOf(me.def) });
      if(b.dataset.a === 'garage'){ disposeRace(); enterGarage(); }
      if(b.dataset.a === 'exit') R.close(); };
  }

  // ------------------------------------------------------------------ camera
  const _v = new THREE.Vector3(), _look = new THREE.Vector3();
  function updateCamera(r, dt, gdt){
    const cam = r.camera, me = r.me;
    const sp = clamp(me.speed / 95, 0, 1);
    r.shake = Math.max(0, r.shake - dt * 1.8);
    if(!r.started){
      // intro: swing around the car
      r.intro += dt;
      const a = Math.PI * 0.85 - r.intro * 0.7, d = 7.5 - r.intro * 0.4;
      cam.position.set(me.x + Math.sin(me.h + a) * d, me.y + 1.4 + Math.sin(r.intro) * 0.3, me.z + Math.cos(me.h + a) * d);
      cam.lookAt(me.x, me.y + 0.7, me.z);
      cam.fov = 50; cam.updateProjectionMatrix();
      r.camYaw = me.h; r.camPos = null;
      return;
    }
    if(r.focus && r.focusT > 0){
      // takedown cam: watch the wreck
      r.focusT -= dt;
      const c = r.focus;
      _look.set(c.x, c.y + 0.6, c.z);
      const want = _v.set(c.x + Math.cos(c.h) * 6, c.y + 2.2, c.z - Math.sin(c.h) * 6);
      cam.position.lerp(want, 1 - Math.exp(-dt * 6)); cam.lookAt(_look);
      if(r.focusT <= 0){ r.focus = null; r.camPos = null; }
      return;
    }
    if(r.airCam > 0 && !me.wrecked){
      // barrel roll: swing out to the side and watch it turn over
      r.airCam -= dt;
      const sx = Math.cos(me.h) * r.airSide, sz = -Math.sin(me.h) * r.airSide, fx = Math.sin(me.h), fz = Math.cos(me.h);
      const want = _v.set(me.x + sx * 7 + fx * 3, me.y + 1.6, me.z + sz * 7 + fz * 3);
      if(!r.camPos) r.camPos = want.clone();
      r.camPos.lerp(want, 1 - Math.exp(-dt * 5));
      cam.position.copy(r.camPos);
      cam.lookAt(me.x, me.y + 0.5, me.z);
      cam.fov = lerp(cam.fov, 50, 1 - Math.exp(-dt * 4)); cam.updateProjectionMatrix();
      if(r.airCam <= 0) r.camYaw = me.h;
      return;
    }
    if(r.finished){
      r.orbit = (r.orbit || 0) + dt * 0.35;
      cam.position.set(me.x + Math.sin(me.h + 2.4 + r.orbit) * 7, me.y + 2, me.z + Math.cos(me.h + 2.4 + r.orbit) * 7);
      cam.lookAt(me.x, me.y + 0.7, me.z);
      return;
    }
    // chase cam: follows the direction of travel (so you see the car sideways in a drift)
    const yawT = me.wrecked ? me.phi : lerp(me.h, me.h - angDiff(me.h, me.phi), 0.7);
    if(r.camYaw == null) r.camYaw = yawT;
    r.camYaw += angDiff(yawT, r.camYaw) * (1 - Math.exp(-dt * (me.drifting ? 3.2 : 5)));
    const far = r.camMode === 1, hood = r.camMode === 2;
    const dist = hood ? -0.6 : (far ? 7.8 : 5.7) + sp * 1.3 + (me.nitroOn ? 0.6 : 0);
    const height = hood ? 1.18 : (far ? 2.5 : 1.85) + sp * 0.15;
    const fx = Math.sin(r.camYaw), fz = Math.cos(r.camYaw);
    const want = _v.set(me.x - fx * dist, me.y + height, me.z - fz * dist);
    if(!r.camPos) r.camPos = want.clone();
    if(hood) r.camPos.copy(want); else { r.camPos.x = lerp(r.camPos.x, want.x, 1 - Math.exp(-dt * 12)); r.camPos.z = lerp(r.camPos.z, want.z, 1 - Math.exp(-dt * 12)); r.camPos.y = lerp(r.camPos.y, want.y, 1 - Math.exp(-dt * 5)); }
    cam.position.copy(r.camPos);
    const sh = r.shake * r.shake * 0.25 + (me.nitroOn ? 0.02 + sp * 0.02 : 0) + sp * sp * 0.008;
    cam.position.x += (Math.random() - 0.5) * sh; cam.position.y += (Math.random() - 0.5) * sh;
    _look.set(me.x + fx * (hood ? 12 : 5), me.y + (hood ? 0.95 : 0.85), me.z + fz * (hood ? 12 : 5));
    cam.lookAt(_look);
    const fov = 57 + sp * 15 + (me.nitroOn ? (me.shock ? 12 : 8) : 0);
    cam.fov = lerp(cam.fov, fov, 1 - Math.exp(-dt * 4)); cam.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ HUD
  let mapPath = null;
  function buildMinimap(T){
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for(let i=0;i<T.N;i++){ minx = Math.min(minx, T.px[i]); maxx = Math.max(maxx, T.px[i]); minz = Math.min(minz, T.pz[i]); maxz = Math.max(maxz, T.pz[i]); }
    const sc = 190 / Math.max(maxx - minx, maxz - minz);
    const ox = 110 - (minx + maxx) / 2 * sc, oz = 110 - (minz + maxz) / 2 * sc;
    const pts = []; for(let i=0;i<T.N;i+=4) pts.push([T.px[i] * sc + ox, T.pz[i] * sc + oz]);
    mapPath = { pts, sc, ox, oz };
  }
  function updateHud(r, dt){
    const el = S.el, me = r.me;
    me.topSpeed = Math.max(me.topSpeed || 0, me.speed);
    const kmh = Math.round(me.speed * 3.6);
    $('#nrSpd', el).textContent = kmh;
    const gear = me.speed < 1 ? 'N' : String(Math.min(7, 1 + Math.floor(Math.pow(me.speed / (me.vmax * 1.05), 0.8) * 7)));
    $('#nrGear', el).textContent = gear;
    $('#nrPos', el).textContent = me.pos || r.cars.length;
    const lap = clamp(Math.floor(me.dist / r.T.L) + 1, 1, r.laps);
    $('#nrLap', el).textContent = 'LAP ' + lap + '/' + r.laps;
    $('#nrTime', el).textContent = fmtTime(r.t);
    $('#nrBestLap', el).textContent = me.best ? 'BEST ' + fmtTime(me.best) : '';
    const nb = $('#nrN1', el);
    nb.style.width = (me.nitro * 100).toFixed(1) + '%';
    nb.parentElement.parentElement.className = 'nr-nitro' + (me.nitro >= 0.995 && !me.nitroOn ? ' full' : '') + (me.nitroOn ? ' on' : '') + (me.shock ? ' shock' : '');
    $('#nrNlbl', el).textContent = me.nitro >= 0.995 && !me.nitroOn ? 'SHOCKWAVE READY' : me.nitroOn ? (me.shock ? 'SHOCKWAVE' : 'NITRO') : 'NITRO';
    // minimap, turning with you
    const c = $('#nrMap', el), x = c.getContext('2d');
    x.clearRect(0, 0, 220, 220);
    x.save();
    x.beginPath(); x.arc(110, 110, 104, 0, TAU); x.fillStyle = 'rgba(8,10,18,0.55)'; x.fill(); x.clip();
    const p = mapPath, sc = p.sc * 2.2;
    x.translate(110, 128); x.rotate(Math.PI + me.h); x.scale(sc / p.sc, sc / p.sc); x.translate(-(me.x * p.sc + p.ox), -(me.z * p.sc + p.oz));
    x.lineJoin = 'round';
    x.beginPath(); p.pts.forEach((q, i)=> i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); x.closePath();
    x.strokeStyle = 'rgba(255,255,255,0.85)'; x.lineWidth = 5 * p.sc / sc * 1.6; x.stroke();
    x.strokeStyle = 'rgba(40,231,255,0.9)'; x.lineWidth = 2 * p.sc / sc * 1.6; x.stroke();
    for(const o of r.cars){
      if(o === me) continue;
      x.beginPath(); x.arc(o.x * p.sc + p.ox, o.z * p.sc + p.oz, 5 * p.sc / sc * 1.6, 0, TAU); x.fillStyle = o.wrecked ? '#777' : '#ff3d5a'; x.fill();
    }
    x.restore();
    x.fillStyle = '#ffd23f'; x.beginPath(); x.moveTo(110, 118); x.lineTo(103, 134); x.lineTo(117, 134); x.closePath(); x.fill();
  }

  // ------------------------------------------------------------------ particles: smoke, sparks, skid marks
  function makeFx(scene){
    const N = 700;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 4), size = new Float32Array(N);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
    const tex = (()=>{ const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(0.5, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(cv); })();
    const mk = (blend)=> new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, scale: { value: window.innerHeight * 0.5 } },
      vertexShader: 'attribute vec4 color; attribute float size; varying vec4 vC; uniform float scale; void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = min(size * scale / -mv.z, 180.0); vC.a *= smoothstep(0.8, 3.0, -mv.z); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform sampler2D map; varying vec4 vC; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC.rgb, vC.a * t.a); }',
      transparent: true, depthWrite: false, blending: blend,
    });
    const smoke = new THREE.Points(geo, mk(THREE.NormalBlending)); smoke.frustumCulled = false;
    const sgeo = geo.clone(); const spos = sgeo.attributes.position.array, scol = sgeo.attributes.color.array, ssize = sgeo.attributes.size.array;
    const sparks = new THREE.Points(sgeo, mk(THREE.AdditiveBlending)); sparks.frustumCulled = false;
    scene.add(smoke, sparks);
    const P = [], SP = [];
    // skid marks: a ring buffer of quads
    const SK = 900;
    const kgeo = new THREE.BufferGeometry();
    const kpos = new Float32Array(SK * 4 * 3), ka = new Float32Array(SK * 4);
    const kidx = []; for(let i=0;i<SK;i++){ const b = i*4; kidx.push(b, b+1, b+2, b+1, b+3, b+2); }
    kgeo.setAttribute('position', new THREE.BufferAttribute(kpos, 3)); kgeo.setAttribute('a', new THREE.BufferAttribute(ka, 1)); kgeo.setIndex(kidx);
    const kmat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
      vertexShader: 'attribute float a; varying float vA; void main(){ vA = a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(0.02, 0.02, 0.02, vA); }' });
    const skids = new THREE.Mesh(kgeo, kmat); skids.frustumCulled = false; skids.renderOrder = 1; scene.add(skids);
    let kHead = 0;
    const lastMark = new Map();
    const fx = {
      puff(x, y, z, vx, vy, vz, s, a, c){ if(P.length >= N) P.shift(); P.push({ x, y, z, vx, vy, vz, s, a, life: 0, max: 1.6 + Math.random(), c: c || 0.75 }); },
      sparks(car, side, n){
        n = n || 6;
        for(let i=0;i<n;i++){
          if(SP.length >= N) SP.shift();
          const fx2 = Math.sin(car.h), fz2 = Math.cos(car.h);
          const ox = side ? -Math.cos(car.h) * side * car.hw : 0, oz = side ? Math.sin(car.h) * side * car.hw : 0;
          SP.push({ x: car.x + ox + (Math.random() - 0.5), y: car.y + 0.3 + Math.random() * 0.4, z: car.z + oz + (Math.random() - 0.5),
            vx: fx2 * car.speed * 0.7 + (Math.random() - 0.5) * 6, vy: Math.random() * 4, vz: fz2 * car.speed * 0.7 + (Math.random() - 0.5) * 6, life: 0, max: 0.3 + Math.random() * 0.4 });
        }
      },
      skid(car, k, x, y, z, a){
        const key = car.slot + k, last = lastMark.get(key);
        if(last && (Math.hypot(x - last[0], z - last[2]) > 3 || S.race.t - last[3] > 0.1)) lastMark.delete(key);
        const L0 = lastMark.get(key);
        if(L0 && Math.hypot(x - L0[0], z - L0[2]) < 0.5) return;
        if(L0){
          const dx = x - L0[0], dz = z - L0[2], l = Math.hypot(dx, dz) || 1, wx = -dz / l * 0.14, wz = dx / l * 0.14;
          const b = kHead * 4;
          kpos.set([L0[0] + wx, L0[1], L0[2] + wz, L0[0] - wx, L0[1], L0[2] - wz, x + wx, y, z + wz, x - wx, y, z - wz], b * 3);
          ka[b] = ka[b+1] = L0[4]; ka[b+2] = ka[b+3] = a;
          kHead = (kHead + 1) % SK;
          kgeo.attributes.position.needsUpdate = true; kgeo.attributes.a.needsUpdate = true;
        }
        lastMark.set(key, [x, y, z, S.race.t, a]);
      },
      update(dt, camY){
        for(let i=P.length-1;i>=0;i--){ const p = P[i]; p.life += dt; if(p.life > p.max){ P.splice(i, 1); continue; } p.x += p.vx*dt; p.y += p.vy*dt; p.z += p.vz*dt; p.vx *= Math.exp(-dt*1.5); p.vz *= Math.exp(-dt*1.5); p.vy += dt * 0.6; }
        for(let i=SP.length-1;i>=0;i--){ const p = SP[i]; p.life += dt; if(p.life > p.max){ SP.splice(i, 1); continue; } p.x += p.vx*dt; p.y += p.vy*dt; p.z += p.vz*dt; p.vy -= 15*dt; }
        for(let i=0;i<N;i++){
          const p = P[i];
          if(p){ const k = p.life / p.max; pos[i*3] = p.x; pos[i*3+1] = p.y; pos[i*3+2] = p.z; col[i*4] = col[i*4+1] = col[i*4+2] = p.c; col[i*4+3] = p.a * (1 - k) * Math.min(1, p.life * 8); size[i] = p.s * (1 + k * 2.2); }
          else size[i] = 0;
          const q = SP[i];
          if(q){ const k = q.life / q.max; spos[i*3] = q.x; spos[i*3+1] = q.y; spos[i*3+2] = q.z; scol[i*4] = 3.0; scol[i*4+1] = 1.6 - k; scol[i*4+2] = 0.5; scol[i*4+3] = 1 - k; ssize[i] = 0.3; }
          else ssize[i] = 0;
        }
        geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true; geo.attributes.size.needsUpdate = true;
        sgeo.attributes.position.needsUpdate = true; sgeo.attributes.color.needsUpdate = true; sgeo.attributes.size.needsUpdate = true;
        smoke.material.uniforms.scale.value = sparks.material.uniforms.scale.value = window.innerHeight * 0.55;
      },
      dispose(){ [geo, sgeo, kgeo].forEach(g=> g.dispose()); [smoke.material, sparks.material, kmat].forEach(m=> m.dispose()); tex.dispose(); },
    };
    return fx;
  }
  function updateFx(r, dt){
    const fx = r.fx, night = S.mood === 'night';
    for(const c of r.cars){
      if(c.wrecked){ if(Math.random() < 0.5) fx.puff(c.x, c.y + 0.5, c.z, 0, 1, 0, 1.4, 0.5, 0.35); continue; }
      const slide = Math.abs(c.slip) > 0.14 && c.speed > 12 && !c.air;
      if(!slide) continue;
      const fx2 = Math.sin(c.h), fz2 = Math.cos(c.h), rx = Math.cos(c.h), rz = -Math.sin(c.h);
      for(const sx of [-1, 1]){
        const wx = c.x - fx2 * c.info.wb * 0.5 + rx * sx * c.hw * 0.85, wz = c.z - fz2 * c.info.wb * 0.5 + rz * sx * c.hw * 0.85;
        if(Math.random() < dt * 40 * Math.min(1, Math.abs(c.slip) * 2)) fx.puff(wx, c.y + 0.25, wz, -fx2 * c.speed * 0.15 + (Math.random()-0.5)*2, 0.5, -fz2 * c.speed * 0.15 + (Math.random()-0.5)*2, 0.9, night ? 0.5 : 0.6, night ? 0.42 : 0.8);
        fx.skid(c, sx, wx, (c.groundY || c.y) + 0.035, wz, clamp(Math.abs(c.slip) * 1.2, 0.15, 0.6));
      }
    }
    fx.update(dt);
  }

  // ------------------------------------------------------------------ sound (all synthesized)
  const Audio = (function(){
    let ac = null, master = null, eng = null, music = null, noiseBuf = null, paused = false;
    function noise(){ if(noiseBuf) return noiseBuf; const b = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = b.getChannelData(0); for(let i=0;i<d.length;i++) d[i] = Math.random() * 2 - 1; return (noiseBuf = b); }
    function nsrc(){ const s = ac.createBufferSource(); s.buffer = noise(); s.loop = true; return s; }
    function env(node, t, a, d, peak){ node.gain.setValueAtTime(0.0001, t); node.gain.exponentialRampToValueAtTime(peak, t + a); node.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
    const A = {
      init(){
        try{ ac = new (window.AudioContext || window.webkitAudioContext)(); }catch(e){ ac = null; return; }
        master = ac.createGain(); master.gain.value = 0.8;
        const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
        master.connect(comp); comp.connect(ac.destination);
        A.slowF = ac.createBiquadFilter(); A.slowF.type = 'lowpass'; A.slowF.frequency.value = 20000;
        A.slowF.connect(master);
      },
      stop(){ if(ac){ try{ ac.close(); }catch(e){} } ac = null; eng = null; music = null; },
      // phones only let sound start from a tap
      resume(){ if(ac && ac.state === 'suspended' && !paused) ac.resume().catch(()=>{}); },
      pause(p){ paused = p; if(ac){ p ? ac.suspend() : ac.resume(); } },
      click(){ if(!ac) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 1400; o.type = 'triangle'; env(g, t, 0.005, 0.06, 0.12); o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.1); },
      engineOn(def){
        if(!ac) return;
        A.engineOff();
        const out = ac.createGain(); out.gain.value = 0; out.connect(A.slowF);
        const shaper = ac.createWaveShaper(); const curve = new Float32Array(1024); for(let i=0;i<1024;i++){ const x = i/512 - 1; curve[i] = Math.tanh(x * 2.4); } shaper.curve = curve;
        const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.2;
        const o1 = ac.createOscillator(), o2 = ac.createOscillator(), o3 = ac.createOscillator();
        o1.type = 'sawtooth'; o2.type = 'square'; o3.type = 'sawtooth';
        const g1 = ac.createGain(), g2 = ac.createGain(), g3 = ac.createGain(); g1.gain.value = 0.5; g2.gain.value = 0.25; g3.gain.value = 0.12;
        o1.connect(g1); o2.connect(g2); o3.connect(g3); [g1, g2, g3].forEach(g=> g.connect(shaper));
        shaper.connect(lp); lp.connect(out);
        // intake / exhaust rasp
        const n = nsrc(), nb = ac.createBiquadFilter(); nb.type = 'bandpass'; nb.Q.value = 1.5; const ng = ac.createGain(); ng.gain.value = 0.05; n.connect(nb); nb.connect(ng); ng.connect(out);
        // tyres + wind
        const tn = nsrc(), tb = ac.createBiquadFilter(); tb.type = 'bandpass'; tb.frequency.value = 1100; tb.Q.value = 3; const tg = ac.createGain(); tg.gain.value = 0; tn.connect(tb); tb.connect(tg); tg.connect(A.slowF);
        const wn = nsrc(), wb = ac.createBiquadFilter(); wb.type = 'lowpass'; wb.frequency.value = 700; const wg = ac.createGain(); wg.gain.value = 0; wn.connect(wb); wb.connect(wg); wg.connect(A.slowF);
        const sc = nsrc(), scb = ac.createBiquadFilter(); scb.type = 'highpass'; scb.frequency.value = 2500; const scg = ac.createGain(); scg.gain.value = 0; sc.connect(scb); scb.connect(scg); scg.connect(A.slowF);
        [o1, o2, o3, n, tn, wn, sc].forEach(s=> s.start());
        eng = { def, out, lp, o1, o2, o3, nb, tg, wg, scg, rpm: 900, gear: 1, srcs: [o1, o2, o3, n, tn, wn, sc] };
      },
      engineOff(){ if(eng){ eng.srcs.forEach(s=>{ try{ s.stop(); }catch(e){} }); eng.out.disconnect(); eng = null; } },
      update(r, dt){
        if(!ac || !eng || paused) return;
        const me = r.me, t = ac.currentTime, d = eng.def;
        // gears: rpm rises with speed within a gear, drops on the shift
        const frac = clamp(me.speed / (me.vmax * 1.12), 0, 1);
        const g = Math.min(7, 1 + Math.floor(Math.pow(frac, 0.8) * 7));
        const lo = Math.pow((g - 1) / 7, 1 / 0.8), hi = Math.pow(g / 7, 1 / 0.8);
        const inGear = clamp((frac - lo) / Math.max(1e-3, hi - lo), 0, 1);
        let rpm = !r.started ? 1100 + (S.keys[' '] || S.tkeys.nitro ? 4200 : 0) * (0.6 + Math.sin(S.t * 9) * 0.4) : 2600 + inGear * (d.rpm - 3000) + (me.drifting ? 500 : 0);
        if(me.air) rpm += 900;
        eng.rpm = lerp(eng.rpm, rpm, 1 - Math.exp(-dt * (g !== eng.gear ? 30 : 9)));
        if(g > eng.gear && r.started) A.shift();
        eng.gear = g;
        const f = eng.rpm / 60 * d.cyl / 2 * 0.5;
        eng.o1.frequency.setTargetAtTime(f, t, 0.02); eng.o2.frequency.setTargetAtTime(f * 0.5 * d.tone, t, 0.02); eng.o3.frequency.setTargetAtTime(f * 2.01, t, 0.02);
        eng.lp.frequency.setTargetAtTime(500 + eng.rpm * 0.5 + (me.nitroOn ? 1500 : 0), t, 0.05);
        eng.nb.frequency.setTargetAtTime(f * 3, t, 0.05);
        eng.out.gain.setTargetAtTime(me.wrecked ? 0.05 : 0.22 + inGear * 0.08 + (me.nitroOn ? 0.08 : 0), t, 0.05);
        const slip = clamp(Math.abs(me.slip) * 2.2, 0, 1) * (me.air ? 0 : 1) * clamp(me.speed / 20, 0, 1);
        eng.tg.gain.setTargetAtTime(slip * 0.22, t, 0.05);
        eng.wg.gain.setTargetAtTime(Math.pow(clamp(me.speed / 100, 0, 1), 2) * 0.35, t, 0.1);
        eng.scg.gain.setTargetAtTime(r.t - (me.wallT || -9) < 0.12 ? 0.25 : 0, t, 0.03);
        A.slowF.frequency.setTargetAtTime(r.slow < 0.8 ? 900 : 20000, t, 0.1);
      },
      shift(){ if(!eng) return; const t = ac.currentTime; eng.out.gain.cancelScheduledValues(t); eng.out.gain.setValueAtTime(0.06, t); eng.out.gain.linearRampToValueAtTime(0.28, t + 0.12); },
      chirp(){ if(!ac) return; const t = ac.currentTime, s = nsrc(), b = ac.createBiquadFilter(), g = ac.createGain(); b.type = 'bandpass'; b.frequency.value = 1500; b.Q.value = 5; env(g, t, 0.01, 0.35, 0.3); s.connect(b); b.connect(g); g.connect(master); s.start(t); s.stop(t + 0.5); },
      whoosh(shock){ if(!ac) return; const t = ac.currentTime, s = nsrc(), b = ac.createBiquadFilter(), g = ac.createGain(); b.type = 'bandpass'; b.Q.value = 2; b.frequency.setValueAtTime(300, t); b.frequency.exponentialRampToValueAtTime(shock ? 5000 : 3000, t + 0.5); env(g, t, 0.05, 0.9, shock ? 0.7 : 0.45); s.connect(b); b.connect(g); g.connect(master); s.start(t); s.stop(t + 1.1);
        const o = ac.createOscillator(), og = ac.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(60, t); o.frequency.exponentialRampToValueAtTime(shock ? 180 : 120, t + 0.6); env(og, t, 0.03, 0.7, 0.25); o.connect(og); og.connect(master); o.start(t); o.stop(t + 0.8); },
      hit(k){ if(!ac) return; const t = ac.currentTime, s = nsrc(), b = ac.createBiquadFilter(), g = ac.createGain(); b.type = 'lowpass'; b.frequency.value = 900 + k * 1500; env(g, t, 0.005, 0.25 + k * 0.2, 0.3 + k * 0.5); s.connect(b); b.connect(g); g.connect(master); s.start(t); s.stop(t + 0.6);
        const o = ac.createOscillator(), og = ac.createGain(); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.2); env(og, t, 0.005, 0.25, 0.5 * k + 0.1); o.connect(og); og.connect(master); o.start(t); o.stop(t + 0.3); },
      scrape(){},
      crash(k){ A.hit(1); if(!ac) return; const t = ac.currentTime + 0.08; const s = nsrc(), b = ac.createBiquadFilter(), g = ac.createGain(); b.type = 'bandpass'; b.frequency.value = 2400; b.Q.value = 0.8; env(g, t, 0.01, 0.9, 0.35 * k); s.connect(b); b.connect(g); g.connect(master); s.start(t); s.stop(t + 1.1); },
      land(h){ A.hit(Math.min(1, h / 12)); },
      beep(go){ if(!ac) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = 'square'; o.frequency.value = go ? 1320 : 660; env(g, t, 0.01, go ? 0.7 : 0.25, 0.2); o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.9); },
      win(){ if(!ac) return; [523, 659, 784, 1047].forEach((f, i)=>{ const t = ac.currentTime + i * 0.12, o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.value = f; env(g, t, 0.01, 0.5, 0.25); o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.6); }); },
      // a synthwave loop: 4-on-the-floor kick, snare, hats, a rolling bassline and a pad
      music(vol){
        if(!ac) return;
        if(!music){
          const out = ac.createGain(); out.gain.value = 0; out.connect(master);
          music = { out, next: ac.currentTime + 0.1, step: 0, timer: 0 };
          const bpm = 124, sp = 60 / bpm / 4;
          const bass = [0, 0, 12, 0, 0, 12, 0, 10, 0, 0, 12, 0, 7, 0, 10, 12];
          const roots = [45, 41, 36, 43]; // A, F, C, G
          const sched = ()=>{
            if(!ac || !music) return;
            while(music.next < ac.currentTime + 0.25){
              const t = music.next, st = music.step % 16, bar = Math.floor(music.step / 16) % 4;
              if(st % 4 === 0){ const o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); env(g, t, 0.003, 0.25, 0.9); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.3); }
              if(st === 4 || st === 12){ const s = nsrc(), b = ac.createBiquadFilter(), g = ac.createGain(); b.type = 'bandpass'; b.frequency.value = 1800; env(g, t, 0.002, 0.18, 0.45); s.connect(b); b.connect(g); g.connect(out); s.start(t); s.stop(t + 0.25); }
              if(st % 2 === 1){ const s = nsrc(), b = ac.createBiquadFilter(), g = ac.createGain(); b.type = 'highpass'; b.frequency.value = 7000; env(g, t, 0.001, 0.05, 0.18); s.connect(b); b.connect(g); g.connect(out); s.start(t); s.stop(t + 0.08); }
              { const n = roots[bar] + bass[st]; const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.value = 440 * Math.pow(2, (n - 69) / 12); f.type = 'lowpass'; f.frequency.setValueAtTime(1200, t); f.frequency.exponentialRampToValueAtTime(220, t + sp); env(g, t, 0.004, sp * 0.9, 0.32); o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + sp + 0.05); }
              if(st === 0){ [0, 3, 7, 12].forEach(iv=>{ const o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.value = 440 * Math.pow(2, (roots[bar] + 24 + iv + (iv === 3 && bar === 2 ? 1 : 0) - 69) / 12); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.05, t + 0.3); g.gain.linearRampToValueAtTime(0.0001, t + sp * 16); o.connect(g); g.connect(out); o.start(t); o.stop(t + sp * 16 + 0.05); }); }
              music.next += sp; music.step++;
            }
          };
          music.timer = setInterval(sched, 60);
        }
        music.out.gain.setTargetAtTime(0.22 * vol, ac.currentTime, 0.3);
      },
    };
    const stop0 = A.stop;
    A.stop = ()=>{ if(music) clearInterval(music.timer); stop0(); };
    return A;
  })();

  // ------------------------------------------------------------------ test hooks
  R._go = (o)=>{ if(!S) R.open({}); startRace(o || {}); };
  // tests / recording: drive the game by hand at a fixed step (S.manual stops the live loop)
  R._manual = (on)=>{ if(S) S.manual = !!on; };
  R._step = (sec, dt, draw)=>{ if(!S) return; dt = dt || 1/60; const n = Math.max(1, Math.round(sec / dt)); for(let i=0;i<n;i++) tick(dt, draw && i === n - 1); };
  R._input = (k)=>{ if(S) Object.assign(S.tkeys, k); };
})();
