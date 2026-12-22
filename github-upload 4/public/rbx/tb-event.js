// rbx/tb-event.js — ULTIMATE ROYALE's start: Thunder Battle's live event (NeoTB.Event).
//  - In the lobby (the same moment for everyone — an admin schedules it): the storm orb in the sky
//    bursts, meteors rain down on the island across the sea and circle round it, then one comes
//    straight at the lobby and hits it — ULTIMATE ROYALE — and you choose: JOIN the event in the
//    game, or stay and watch the island split from the lobby. (E.lobbyShow)
//  - In the game (JOIN, or watch it again later): you stand on Thunder Isle while meteors strike all
//    round you; they gather and circle the island; the ground cracks; and the island splits — the
//    four lands pressed up against it drift out across the sea, growing into the countries of the
//    new world (Emirates, Japan, Egypt, Norway), and the bridges build themselves across. Then you
//    drop in. (E.create)
// Both use the same split (E.layout) and the same meteors and explosions (E.fx). All three.js.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {};
  const W = TB.World, V3 = THREE.Vector3;
  const E = TB.Event = {};
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v;
  const lerp = (a, b, t)=> a + (b - a) * t;
  const smooth = (a, b, x)=>{ const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const ease = (t)=>{ t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  const _UP = new V3(0, 1, 0), _a = new V3(), _b = new V3(), _c = new V3();

  // ================================================================== the split
  // Thunder Isle stays where it is. Before: the four other lands are pressed up against it, half
  // size (one big island, cracked between the parts). After: each is a country, out where it is now.
  const D0 = 368, S0 = 0.5, SY0 = 0.8;
  E.layout = function(c, p){
    if(c.id === 'home') return { x: 0, z: 0, s: 1, sy: 1, yaw: 0 };
    const e = ease(p), d = Math.hypot(c.cx, c.cz), dd = lerp(D0, d, e);
    return { x: c.cx / d * dd, z: c.cz / d * dd, s: lerp(S0, 1, e), sy: lerp(SY0, 1, e), yaw: Math.sin(e * Math.PI) * 0.12 * (c.cx + c.cz > 0 ? 1 : -1) };
  };
  // a country's parts: outer (moves, turns, grows) holding inner (at minus its centre, so what's in
  // it can stay in world coordinates)
  function countryGroups(parent){
    const G = {};
    W.COUNTRIES.forEach(c=>{ const outer = new THREE.Group(), inner = new THREE.Group(); inner.position.set(-c.cx, 0, -c.cz); outer.add(inner); parent.add(outer); G[c.id] = { c, outer, inner }; });
    G.place = (p)=> W.COUNTRIES.forEach(c=>{ const L = E.layout(c, p), g = G[c.id].outer; g.position.set(L.x, 0, L.z); g.rotation.y = L.yaw; g.scale.set(L.s, L.sy, L.s); });
    return G;
  }
  const nearestCountry = (x, z)=>{ let b = W.COUNTRIES[0], bd = 1e9; for(const c of W.COUNTRIES){ const d = Math.hypot(x - c.cx, z - c.cz) - c.R; if(d < bd){ bd = d; b = c; } } return b; };
  E.countryOf = (x, z)=> W.countryAt(x, z) || nearestCountry(x, z);

  // ================================================================== textures (drawn once)
  const TEX = {};
  function cvTex(key, w, h, draw){ if(TEX[key]) return TEX[key]; const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return (TEX[key] = new THREE.CanvasTexture(c)); }
  const smokeTex = ()=> cvTex('smoke', 128, 128, (x)=>{ let s = 9; const r = ()=> ((s = (s * 16807) % 2147483647) / 2147483647); for(let n = 0; n < 16; n++){ const px = 34 + r() * 60, py = 34 + r() * 60, rr = 16 + r() * 26, g = x.createRadialGradient(px, py, 0, px, py, rr); g.addColorStop(0, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); } });
  const ringTex = ()=> cvTex('ring', 256, 256, (x)=>{ const g = x.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.72, 'rgba(255,255,255,0.05)'); g.addColorStop(0.9, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); });
  const craterTex = ()=> cvTex('crater', 256, 256, (x)=>{
    const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(255,220,255,1)'); g.addColorStop(0.16, 'rgba(190,90,255,0.95)'); g.addColorStop(0.34, 'rgba(40,14,50,0.95)'); g.addColorStop(0.7, 'rgba(30,20,24,0.55)'); g.addColorStop(1, 'rgba(30,20,24,0)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    x.strokeStyle = 'rgba(210,140,255,0.8)'; x.lineWidth = 2; let s = 5; const r = ()=> ((s = (s * 16807) % 2147483647) / 2147483647);
    for(let n = 0; n < 9; n++){ let a = r() * 6.3, d = 30; x.beginPath(); x.moveTo(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); for(let k = 0; k < 5; k++){ a += (r() - 0.5) * 0.7; d += 12 + r() * 10; x.lineTo(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); } x.stroke(); }
  });
  const glowTex = ()=> TB.Items.glowTex();

  // ================================================================== meteors and explosions
  // k: how big things are (1 = the island at full size; the lobby's far-away island is smaller)
  E.fx = function(scene, o){
    o = o || {};
    const F = { live: [], shake: 0, flash: 0, k: o.k || 1 };
    const light = new THREE.PointLight(0xe0b0ff, 0, 600 * F.k, 1.6); scene.add(light); F.light = light;
    const add = (it)=>{ F.live.push(it); return it; };
    function sprite(tex, color, blend, fog){
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, blending: blend === 'normal' ? THREE.NormalBlending : THREE.AdditiveBlending, fog: !!fog }));
      return sp;
    }
    // a meteor (its trail pointing back the way it came)
    F.rock = function(size){
      const m = TB.Real.meteor(); m.scale.setScalar(size); scene.add(m);
      m.aim = (vel)=>{ if(vel.lengthSq() > 1e-6) m.userData.trail.quaternion.setFromUnitVectors(_UP, _c.copy(vel).normalize().negate()); };
      return m;
    };
    F.drop = function(m){ if(!m) return; scene.remove(m); m.traverse(n=>{ if(n.geometry && !n.isSprite) n.geometry.dispose(); if(n.material) n.material.dispose(); }); };
    // fly from a to b on an arc in dur seconds, then onHit(b)
    F.meteor = function(a, b, dur, size, onHit, arc){
      const m = F.rock(size), ctl = a.clone().lerp(b, 0.5).add(new V3(0, arc != null ? arc : a.distanceTo(b) * 0.1, 0));
      return add({ kind: 'met', m, a: a.clone(), b: b.clone(), ctl, t: 0, dur, onHit, size });
    };
    const bez = (it, t, out)=>{ const u = 1 - t; return out.set(0, 0, 0).addScaledVector(it.a, u * u).addScaledVector(it.ctl, 2 * u * t).addScaledVector(it.b, t * t); };
    // an explosion: flash, fireballs, a shock ring, sparks and smoke — and, if parent is given, a crater
    // with the meteor stuck in it, still glowing (it stays, and moves with whatever it's on)
    F.impact = function(pos, size, parent, opt){
      opt = opt || {};
      size = size || 40;
      const fl = sprite(glowTex(), 0xf3dcff); fl.position.copy(pos).y += size * 0.1; fl.renderOrder = 6; scene.add(fl);
      add({ kind: 'grow', o: fl, t: 0, life: 0.55, s0: size * 0.9, s1: size * 2.4, a0: 1 });
      [[0xffb070, 0.55], [0xff6a3a, 0.75], [0xb050ff, 1]].forEach(([col, k], n)=>{
        const f = sprite(glowTex(), col); f.position.copy(pos).y += size * 0.12; f.renderOrder = 5; scene.add(f);
        add({ kind: 'grow', o: f, t: -n * 0.06, life: 1.3 + n * 0.2, s0: size * 0.3 * k, s1: size * 1.1 * k, a0: 0.95, rise: size * 0.25 });
      });
      const rg = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: ringTex(), color: 0xe7b8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      rg.position.copy(pos).y += size * 0.03; scene.add(rg);
      add({ kind: 'grow', o: rg, t: 0, life: 1.2, s0: size * 0.2, s1: size * 3.4, a0: 0.9, flat: true });
      // sparks
      const n = 46, g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), v = new Float32Array(n * 3);
      for(let i = 0; i < n; i++){ p.set([pos.x, pos.y + size * 0.05, pos.z], i * 3); const a = Math.random() * 6.3, up = 0.4 + Math.random(), sp = (0.3 + Math.random()) * size * 0.9; v.set([Math.cos(a) * sp, up * sp, Math.sin(a) * sp], i * 3); }
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      const pts = new THREE.Points(g, new THREE.PointsMaterial({ map: glowTex(), color: 0xffd6a8, size: Math.max(0.3, size * 0.05), transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      scene.add(pts); add({ kind: 'sparks', o: pts, v, t: 0, life: 1.8, gy: -size * 0.9 });
      // smoke rising from it for a while
      add({ kind: 'smoke', pos: pos.clone(), t: 0, life: opt.smokeFor || 9, next: 0.1, size: opt.smokeSize || size, color: opt.smoke || 0x3b3242 });
      // the light
      light.position.copy(pos).y += size * 0.4; light.intensity = Math.max(light.intensity, opt.light || 4); light.distance = size * 14;
      if(parent){
        parent.updateWorldMatrix(true, false);
        const lp = parent.worldToLocal(pos.clone());
        const cr = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: craterTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, fog: true }));
        cr.position.copy(lp).y += 0.12 * F.k; cr.scale.setScalar(size * 0.75); cr.renderOrder = 2; parent.add(cr);
        const rock = TB.Real.meteor(); rock.userData.trail.visible = false; rock.userData.core.visible = false; rock.scale.setScalar(size * 0.035);
        rock.position.copy(lp).y += size * 0.02; rock.rotation.set(0.6, Math.random() * 6, 0.3); parent.add(rock);
        const gl = sprite(glowTex(), 0xb64dff, 'add', true); gl.position.copy(lp).y += size * 0.08; gl.scale.setScalar(size * 0.6); parent.add(gl);
        add({ kind: 'ember', o: gl, t: Math.random() * 6, base: size * 0.6 });
        F.craters = (F.craters || 0) + 1;
      }
      F.shake = Math.max(F.shake, opt.shake || 0);
      F.hits = (F.hits || 0) + 1;
      if(opt.flash) F.flash = Math.max(F.flash, opt.flash);
    };
    F.puff = function(pos, size, color, vel, life, blend){
      const sp = sprite(smokeTex(), color || 0x3b3242, blend || 'normal', true); sp.position.copy(pos); scene.add(sp);
      return add({ kind: 'puff', o: sp, t: 0, life: life || 5, s0: size * 0.25, s1: size * 0.9, a0: 0.55, vel: vel || new V3(0, size * 0.09, 0) });
    };
    F.update = function(dt){
      F.shake = Math.max(0, F.shake - dt * 1.6);
      F.flash = Math.max(0, F.flash - dt * 2.2);
      light.intensity = Math.max(0, light.intensity - dt * 6);
      for(let i = F.live.length - 1; i >= 0; i--){
        const it = F.live[i];
        it.t += dt;
        if(it.kind === 'met'){
          const t = Math.min(1, it.t / it.dur);
          bez(it, t, it.m.position);
          const t2 = Math.min(1, t + 0.01); bez(it, t2, _a); _a.sub(it.m.position); it.m.aim(_a);
          it.m.userData.rock.rotation.x += dt * 2; it.m.userData.rock.rotation.y += dt * 2.6;
          if(t >= 1){ F.live.splice(i, 1); F.drop(it.m); if(it.onHit) it.onHit(it.b.clone()); }
          continue;
        }
        if(it.kind === 'ember'){ it.o.material.opacity = 0.55 + Math.sin(it.t * 5.3) * 0.15 + Math.sin(it.t * 13) * 0.08; continue; }
        if(it.kind === 'smoke'){
          it.next -= dt;
          if(it.next <= 0 && it.t < it.life){ it.next = 0.28; _a.copy(it.pos).add(_b.set((Math.random() - 0.5) * it.size * 0.2, it.size * 0.05, (Math.random() - 0.5) * it.size * 0.2)); F.puff(_a, it.size * (1 + it.t * 0.06), it.color, new V3((Math.random() - 0.5) * it.size * 0.02, it.size * 0.1, 0), 5.5); }
          if(it.t >= it.life){ F.live.splice(i, 1); }
          continue;
        }
        if(it.t < 0) continue;
        const k = Math.min(1, it.t / it.life);
        if(it.kind === 'sparks'){
          const a = it.o.geometry.attributes.position, v = it.v;
          for(let n = 0; n < a.count; n++){ v[n * 3 + 1] += it.gy * dt; a.setXYZ(n, a.getX(n) + v[n * 3] * dt, a.getY(n) + v[n * 3 + 1] * dt, a.getZ(n) + v[n * 3 + 2] * dt); }
          a.needsUpdate = true; it.o.material.opacity = 1 - k;
        } else {
          const s = lerp(it.s0, it.s1, 1 - Math.pow(1 - k, 2));
          if(it.flat) it.o.scale.set(s, 1, s); else it.o.scale.set(s, s, 1);
          it.o.material.opacity = it.a0 * (it.kind === 'puff' ? Math.sin(k * Math.PI) * 1.2 : 1 - k);
          if(it.rise) it.o.position.y += it.rise * dt / it.life;
          if(it.vel) it.o.position.addScaledVector(it.vel, dt);
        }
        if(k >= 1){ F.live.splice(i, 1); scene.remove(it.o); if(it.o.geometry && !it.o.isSprite) it.o.geometry.dispose(); it.o.material.dispose(); }
      }
    };
    F.clear = function(){ F.live.forEach(it=>{ if(it.m) F.drop(it.m); if(it.o && it.kind !== 'ember'){ scene.remove(it.o); if(it.o.geometry && !it.o.isSprite) it.o.geometry.dispose(); it.o.material.dispose(); } }); F.live = F.live.filter(it=> it.kind === 'ember'); };
    F.dispose = function(){ F.clear(); scene.remove(light); };
    return F;
  };

  // a jagged glowing line along the ground (the cracks between the island's parts)
  function ribbon(pts, width, color){
    const n = pts.length, pos = new Float32Array(n * 2 * 3), idx = [];
    for(let i = 0; i < n; i++){
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, nx = -dz / l * width / 2, nz = dx / l * width / 2;
      pos.set([pts[i].x + nx, pts[i].y, pts[i].z + nz, pts[i].x - nx, pts[i].y, pts[i].z - nz], i * 6);
      if(i < n - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  }
  // where the cracks run: round Thunder Isle's coast, facing each of the other lands, with branches in
  function crackLines(rng){
    const home = W.COUNTRIES[0], out = [];
    W.COUNTRIES.slice(1).forEach(c=>{
      const a0 = Math.atan2(c.cz, c.cx), seam = [];
      for(let n = 0; n <= 30; n++){
        const a = a0 - 0.66 + n * 0.044, r = home.coast(a) + 6 + (rng() - 0.5) * 9, x = Math.cos(a) * r, z = Math.sin(a) * r;
        seam.push(new V3(x, Math.max(W.height(x, z), W.SEA) + 0.7, z));
      }
      out.push({ pts: seam, w: 9, c });
      for(let b = 0; b < 3; b++){
        const s = seam[4 + ((rng() * 22) | 0)], br = [s.clone()]; let x = s.x, z = s.z, a = Math.atan2(-z, -x) + (rng() - 0.5) * 0.6;
        for(let k = 0; k < 9; k++){ a += (rng() - 0.5) * 0.7; x += Math.cos(a) * 9; z += Math.sin(a) * 9; br.push(new V3(x, Math.max(W.height(x, z), W.SEA) + 0.7, z)); }
        out.push({ pts: br, w: 4.5, c });
      }
    });
    return out;
  }

  // ================================================================== the island, small and far away (the lobby)
  //   MS: how big it is; it's flattened less than that (so its hills show from the lobby)
  E.miniWorld = function(MS, vert){
    MS = MS || 0.2; vert = vert || 3;
    const grp = new THREE.Group(), G = countryGroups(grp), col = new THREE.Color(), mats = [];
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true }); mats.push(mat);
    const cache = E._mini = E._mini || {};
    W.COUNTRIES.forEach(c=>{
      if(cache[c.id]){ const k = cache[c.id], g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(k.pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(k.cols, 3)); g.setIndex(k.idx); g.computeVertexNormals(); G[c.id].inner.add(new THREE.Mesh(g, mat)); lights(c); return; }
      const STEP = 8, R = c.R + 46, n = Math.ceil(R * 2 / STEP) + 1, pos = [], cols = [], idx = [], id = new Int32Array(n * n).fill(-1);
      for(let iz = 0; iz < n; iz++) for(let ix = 0; ix < n; ix++){
        const x = c.cx - R + ix * STEP, z = c.cz - R + iz * STEP;
        if(E.countryOf(x, z) !== c) continue;
        const h = W.height(x, z);
        if(h < -6) continue;
        id[iz * n + ix] = pos.length / 3;
        const hh = h > 18 ? 18 + (h - 18) * 0.4 : h;
        pos.push(x, Math.max(hh, W.SEA - 3), z);
        W.colorAt(x, z, h, false, col); cols.push(col.r, col.g, col.b);
      }
      for(let iz = 0; iz < n - 1; iz++) for(let ix = 0; ix < n - 1; ix++){
        const a = id[iz * n + ix], b = id[iz * n + ix + 1], d = id[(iz + 1) * n + ix], e = id[(iz + 1) * n + ix + 1];
        if(a >= 0 && b >= 0 && d >= 0) idx.push(a, d, b);
        if(b >= 0 && d >= 0 && e >= 0) idx.push(b, d, e);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.setIndex(idx); g.computeVertexNormals();
      G[c.id].inner.add(new THREE.Mesh(g, mat));
      cache[c.id] = { pos, cols, idx };
      lights(c);
    });
    // a few warm lights where the towns are
    function lights(c){ c.pois.forEach(p=>{ const m = new THREE.Mesh(new THREE.SphereGeometry(3.2, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffd88a, fog: true })); m.position.set(p.x, Math.min(18, Math.max(0, W.height(p.x, p.z))) + 3, p.z); G[c.id].inner.add(m); mats.push(m.material); }); }
    grp.scale.set(MS, MS * vert, MS);
    G.place(0);
    return { group: grp, G, MS, vert, setSplit: (p)=> G.place(p), dispose: ()=>{ grp.traverse(o=>{ if(o.geometry) o.geometry.dispose(); }); mats.forEach(m=> m.dispose()); } };
  };

  // ================================================================== the show in the lobby
  //   L: the lobby (scene, orb, world = the island far away, the spot the meteor hits);
  //   cb: { hit(): the meteor hit the lobby, choose(): time to choose, sound(kind, k) }
  //   Each frame: show.frame(T, dt) with T = seconds since the event started (the same for everyone);
  //   jumping in late shows how things are by then (without the bangs you missed).
  E.LOBBY = { burst: 4, lobbyHit: 25, choose: 25.8, split0: 30, split1: 45, end: 90 };
  // (how much the lobby camera is up over the sea watching the split: 0 → 1 → 0)
  E.watchK = (T)=> smooth(26.5, 30, T) * (1 - smooth(47, 51, T));
  E.lobbyShow = function(L, cb){
    const T0 = E.LOBBY, sc = L.scene, F = E.fx(sc, { k: 0.2 }), mw = L.world, r = W.rng(2026);
    const sh = { F, fired: new Set(), ring: [], last: -1 };
    const toWorld = (c, x, z)=>{ const g = mw.G[c.id]; g.inner.updateWorldMatrix(true, false); return g.inner.localToWorld(new V3(x, Math.max(W.height(x, z), 0) + 2, z)); };
    const landSpot = (c)=>{ for(let n = 0; n < 40; n++){ const a = r() * 6.3, d = Math.sqrt(r()) * c.R * 0.8, x = c.cx + Math.cos(a) * d, z = c.cz + Math.sin(a) * d; if(W.height(x, z) > 0.5 && E.countryOf(x, z) === c) return { c, x, z }; } return { c, x: c.cx, z: c.cz }; };
    // the meteors that hit the island (Thunder Isle, where the fires stay): when they land, and where
    const home = W.COUNTRIES[0], HITS = [];
    for(let n = 0; n < 14; n++) HITS.push(Object.assign({ at: T0.burst + 2.4 + n * 0.55 + r() * 0.35, side: n % 2 ? 1 : -1, hi: 0.7 + r() * 0.6 }, landSpot(home)));
    const center = ()=> mw.group.getWorldPosition(new V3());
    const skyNear = (side, hi)=>{ const c = center(); return new V3(c.x + side * (120 + r() * 160), c.y + 150 * hi + 60, c.z + (r() - 0.5) * 140); };
    const ringPos = (i, T, out)=>{ const c = center(), a = i / 6 * Math.PI * 2 + T * 0.45, R = 170 * (1 + 0.5 * smooth(T0.split0, T0.split1, T)); return out.set(c.x + Math.cos(a) * R, c.y + 40 + Math.sin(T * 1.3 + i) * 4, c.z + Math.sin(a) * R * 0.55); };
    const fires = [];
    const cracks = crackLines(W.rng(5)).map(l=>{ const m = ribbon(l.pts, l.w * 1.8, 0xe2a8ff); m.renderOrder = 3; m.position.y = 2.5; mw.G.home.inner.add(m); return m; });
    function cue(key, at, T, fn){ if(sh.fired.has(key) || T < at) return; sh.fired.add(key); if(T - at < 1.5) fn(); }
    sh.frame = function(T, dt0){
      // (everything runs on the event's clock, the same for everyone however fast their screen draws)
      const dt = sh.last < -0.5 ? 0 : clamp(T - sh.last, 0, 0.3);
      // the orb: shudders, then bursts
      const orb = L.orb;
      orb.visible = T < T0.burst;
      if(T < T0.burst){ const k = smooth(0, T0.burst, T); orb.position.x += (Math.random() - 0.5) * k * 0.5; orb.position.y += (Math.random() - 0.5) * k * 0.4; L.orbFury = k; }
      cue('burst', T0.burst, T, ()=>{
        const o = orb.position.clone();
        F.impact(o, 26, null, { smokeFor: 0.1, light: 8, smoke: 0x6a4a9a });
        if(cb.sound) cb.sound('burst', 0.9);
        // its pieces fly off into the sky
        for(let n = 0; n < 9; n++){ const a = n / 9 * Math.PI * 2, to = o.clone().add(new V3(Math.cos(a) * 70, 40 + Math.sin(a) * 50 + 30, -40 - r() * 60)); F.meteor(o, to, 1.1 + r() * 0.4, 0.8, null, 10); }
        for(let i = 0; i < 6; i++){ const m = F.rock(1.6); const fr = skyNear(i % 2 ? 1 : -1, 1.1); m.position.copy(fr); m.visible = false; sh.ring.push({ m, i, from: fr, t0: T0.burst + 2 + i * 0.6, at: T0.burst + 4.5 + i * 0.6, state: 'wait' }); }
      });
      // …then rain down on the island
      HITS.forEach((h, n)=> cue('hit' + n, h.at - 1.9, T, ()=>{
        const to = toWorld(h.c, h.x, h.z);
        F.meteor(skyNear(h.side, h.hi), to, 1.9, 1.5, (p)=>{
          F.impact(p, 28, null, { smokeFor: 18, light: 3 });
          const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: TB.Items.glowTex(), color: n % 3 ? 0xff7a3a : 0xc060ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
          f.position.copy(p).y += 5; f.scale.setScalar(34 + r() * 16); sc.add(f); fires.push(f);
          if(cb.sound) cb.sound('far', 0.35);
        }, 20);
      }));
      fires.forEach((f, n)=>{ f.material.opacity = 0.55 + Math.sin(T * 4 + n * 1.7) * 0.2 + Math.sin(T * 11 + n) * 0.1; });
      // six meteors circle the island; one breaks away and comes for the lobby
      sh.ring.forEach((g)=>{
        if(g.state === 'gone') return;
        if(g.state === 'wait' && T >= g.t0){ g.state = 'go'; g.m.visible = true; }
        if(g.state === 'go'){ const k = smooth(g.t0, g.at, T); ringPos(g.i, T, _a); _b.copy(g.from).lerp(_a, k); _c.copy(_b).sub(g.m.position); g.m.position.copy(_b); g.m.aim(_c); if(T >= g.at) g.state = 'ring'; }
        if(g.state === 'ring'){ ringPos(g.i, T, _a); _b.copy(_a).sub(g.m.position); g.m.position.copy(_a); g.m.aim(_b); g.m.userData.rock.rotation.y += dt; }
        if(g.i === 0 && g.state === 'ring' && T >= T0.lobbyHit - 5){
          g.state = 'gone'; F.drop(g.m);
          if(T < T0.lobbyHit){ F.meteor(g.m.position.clone(), L.hitSpot.clone(), T0.lobbyHit - T, 1.3, (p)=>{ F.impact(p, 9, null, { smokeFor: 7, smokeSize: 2.6, smoke: 0x9a86b8, light: 5, shake: 1.6, flash: 1 }); if(cb.hit) cb.hit(); }, 40); if(cb.sound) cb.sound('incoming', 1); }
        }
        if(g.i > 0 && g.state === 'ring' && T >= T0.split0 + g.i * 2){
          g.state = 'gone'; const c = W.COUNTRIES[1 + (g.i - 1) % 4], to = toWorld(c, c.cx, c.cz).add(new V3((r() - 0.5) * 30, 0, 0));
          F.drop(g.m); F.meteor(g.m.position.clone(), to, 2.4, 1.6, (p)=>{ F.impact(p, 34, mw.G[c.id].inner, { smokeFor: 10, light: 5 }); if(cb.sound) cb.sound('far', 0.5); }, 30);
        }
      });
      // (the meteor stays where it hit the lobby)
      L.crater.visible = T >= T0.lobbyHit;
      cue('choose', T0.choose, T, ()=>{ if(cb.choose) cb.choose(); });
      if(T >= T0.choose && !sh.fired.has('chose')){ sh.fired.add('chose'); if(T - T0.choose >= 1.5 && T < T0.end && cb.choose) cb.choose(); }
      // the split, far away: the island cracks, then breaks apart
      const glow = smooth(T0.split0 - 4, T0.split0, T) * (1 - smooth(T0.split0 + 4, T0.split0 + 10, T)) + (T > T0.split0 ? Math.max(0, 1 - (T - T0.split0) * 1.2) * 0.8 : 0);
      cracks.forEach(m=> m.material.opacity = clamp(glow, 0, 1));
      mw.setSplit(smooth(T0.split0, T0.split1, T));
      cue('split', T0.split0, T, ()=>{ if(cb.sound) cb.sound('rumble', 0.6); if(cb.say) cb.say('☄️ The island is splitting apart!'); F.impact(center().add(new V3(0, 4, 0)), 60, null, { smokeFor: 0.1, light: 6 }); });
      F.update(dt);
      sh.last = T;
    };
    sh.dispose = function(){ sh.ring.forEach(g=>{ if(g.state !== 'gone') F.drop(g.m); }); fires.forEach(f=>{ sc.remove(f); f.material.dispose(); }); cracks.forEach(m=>{ m.parent && m.parent.remove(m); m.geometry.dispose(); m.material.dispose(); }); F.dispose(); };
    return sh;
  };

  // ================================================================== the event in the game
  // api: { renderer, el, post() → the picture pass or null, envTex, gfx, makeRig(), animate(rig, t, o),
  //        audio: { burst(pos, mine), rumble(k), ui() }, onEnd(choice: 'drop' | 'lobby') }
  E.T = { strike: 2.2, close: 8.6, crane: 9.6, ring: 10, aerial: 14, crack: 20.5, split0: 21, split1: 33, bridges: 33.2, title: 36, end: 40.5, auto: 53 };
  E.create = function(api){
    const T0 = E.T, ev = { t: 0, done: false, p: 0 }, rng = W.rng(777);
    const sc = new THREE.Scene(); ev.scene = sc;
    const cam = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.5, 12000); ev.camera = cam;
    // a purple dusk sky with stars (it follows the camera)
    const skyG = new THREE.SphereGeometry(8000, 32, 16), sc0 = new THREE.Color(0x100830), sc1 = new THREE.Color(0x4a2a90), sc2 = new THREE.Color(0xf0a6cc), col = new THREE.Color();
    const skyC = new Float32Array(skyG.attributes.position.count * 3);
    for(let i = 0; i < skyG.attributes.position.count; i++){ const y = skyG.attributes.position.getY(i) / 8000; if(y > 0.12) col.copy(sc1).lerp(sc0, smooth(0.12, 0.7, y)); else col.copy(sc2).lerp(sc1, smooth(-0.05, 0.12, y)); skyC.set([col.r, col.g, col.b], i * 3); }
    skyG.setAttribute('color', new THREE.BufferAttribute(skyC, 3));
    const sky = new THREE.Mesh(skyG, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })); sky.renderOrder = -10; sc.add(sky);
    const stG = new THREE.BufferGeometry(), stP = new Float32Array(900 * 3);
    for(let n = 0; n < 900; n++){ const a = rng() * 6.3, e = 0.15 + rng() * 1.3; stP.set([Math.cos(a) * Math.cos(e) * 7600, Math.sin(e) * 7600, Math.sin(a) * Math.cos(e) * 7600], n * 3); }
    stG.setAttribute('position', new THREE.BufferAttribute(stP, 3));
    const stars = new THREE.Points(stG, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8, depthWrite: false })); stars.renderOrder = -9; sky.add(stars);
    sc.fog = new THREE.FogExp2(0x8c5cb8, 0.0012);
    sc.add(new THREE.HemisphereLight(0xc9b4ff, 0x4a3a44, 0.62));
    const sun = new THREE.DirectionalLight(0xffc6a6, 1.05); sc.add(sun, sun.target);
    sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
    const rim = new THREE.DirectionalLight(0xb06bff, 0.55); rim.position.set(-200, 160, -300); sc.add(rim);
    if(api.envTex) sc.environment = api.envTex;
    const sea = W.buildSea({ real: true }); sea.scale.set(3, 1, 3); sc.add(sea);
    sea.traverse(o=>{ if(o.material && o.material.roughness != null){ o.material.roughness = Math.max(0.42, o.material.roughness); } });
    // the world, in five parts that can move
    const G = countryGroups(sc);
    const terrain = W.buildTerrain({ real: true });
    terrain.children.slice().forEach(m=>{ const bs = m.geometry.boundingSphere, c = E.countryOf(bs.center.x, bs.center.z); G[c.id].inner.add(m); });
    sc.remove(terrain);
    const nature = W.buildNature({ real: true });
    nature.children.slice().forEach(m=>{
      const c = W.COUNTRIES.find(q=> Math.abs(q.cx - m.position.x) < 0.01 && Math.abs(q.cz - m.position.z) < 0.01) || E.countryOf(m.position.x, m.position.z);
      G[c.id].inner.add(m);
    });
    // houses (each land's own); the bridges come at the end
    const byC = {}, bridges = [];
    W.pieces.forEach(p=>{ const x = (p.i + 0.5) * W.CELL, z = (p.k + 0.5) * W.CELL, c = W.countryAt(x, z); if(!c) bridges.push(p); else (byC[c.id] = byC[c.id] || []).push(p); });
    const caps = (list)=>{ const o = {}; list.forEach(p=> o[p.t] = (o[p.t] || 0) + 1); return o; };
    const systems = [];
    W.COUNTRIES.forEach(c=>{ const list = byC[c.id] || []; if(!list.length) return; const s = TB.Build.create(G[c.id].inner, { real: true, caps: caps(list) }); list.forEach(p=> s.add(Object.assign({ house: true }, p))); systems.push(s); G[c.id].sys = s; });
    const bridgeSys = bridges.length ? TB.Build.create(sc, { real: true, caps: caps(bridges) }) : null;
    G.place(0);
    // you: on a road just outside Thunder Town
    const home = G.home.sys;
    // (a road outside town with an open view out over the land: nothing high and no houses ahead)
    let spot = null, best = -1e9;
    const houseAt = (x, z)=> home && home.groundAt(x, z, W.height(x, z) + 30, 40, 2.5).y > W.height(x, z) + 1;
    for(let a = 0; a < 6.3; a += 0.05) for(const rr of [58, 70, 84, 98]){
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr, h = W.height(x, z);
      if(!(h > 0.4 && W.roadDist(x, z) < 1.8) || houseAt(x, z)) continue;
      const fx = x / rr, fz = z / rr; let sc0 = 0, blocked = false;
      // (no trees by you, by the camera behind you, or just ahead)
      const near = (px, pz, rad)=> W.trees.some(t=> Math.abs(t.x - px) < rad && Math.abs(t.z - pz) < rad && Math.hypot(t.x - px, t.z - pz) < rad) || W.rocks.some(t=> Math.hypot(t.x - px, t.z - pz) < rad * 0.7);
      if(near(x, z, 5) || near(x - fx * 5 + fz * 2, z - fz * 5 - fx * 2, 6) || near(x - fx * 3, z - fz * 3, 5)) continue;
      for(let d = 10; d <= 40; d += 10) if(near(x + fx * d, z + fz * d, 6)) sc0 -= 12;
      for(let d = 15; d <= 150; d += 15){ const px = x + fx * d, pz = z + fz * d, ph = W.height(px, pz); sc0 -= Math.max(0, ph - h - d * 0.04) * 2; if(d <= 75 && houseAt(px, pz)) blocked = true; if(W.inside(px, pz) > 10) sc0 += 1; }
      if(blocked) sc0 -= 40;
      if(sc0 > best){ best = sc0; spot = new V3(x, h, z); }
    }
    spot = spot || new V3(30, W.height(30, 30), 30);
    ev.spot = spot;
    const rig = api.makeRig(); rig.group.position.copy(spot); rig.group.rotation.y = Math.atan2(spot.x, spot.z); sc.add(rig.group);
    rig.group.traverse(o=>{ if(o.isMesh) o.castShadow = true; });
    ev.rig = rig;
    const face = rig.group.rotation.y;
    // cracks
    const cracks = crackLines(rng).map(l=>{ const m = ribbon(l.pts, l.w, 0xd48bff); m.renderOrder = 3; sc.add(m); return Object.assign(m, { line: l }); });
    const seamPts = []; cracks.forEach(m=>{ if(m.line.w > 6) m.line.pts.forEach(p=> seamPts.push(p)); });
    const F = E.fx(sc, { k: 1 }); ev.fx = F;
    // ---- the overlay
    const el = document.createElement('div'); el.className = 'tbe';
    el.innerHTML = `<div class="tbe-bars"><i></i><i></i></div><div class="tbe-flash"></div>
      <div class="tbe-cap">☄️ ULTIMATE ROYALE · <b>THE SPLIT</b></div>
      <div class="tbe-say"></div>
      <div class="tbe-labels"></div>
      <div class="tbe-title"><small>THE NEW WORLD</small><b>ULTIMATE ROYALE</b><span>${W.COUNTRIES.map(c=> c.flag).join(' ')} · ${W.COUNTRIES.length} islands · World Update ${W.UPDATE}</span></div>
      <div class="tbe-end"><button class="tb-play" data-e="drop">☄️ DROP IN</button><button class="tb-btn ghost" data-e="lobby">Lobby</button><small>Dropping in <b>12</b>…</small></div>
      <button class="tbe-skip" data-e="skip">Skip ›</button>`;
    api.el.appendChild(el); ev.el = el;
    const q = (s)=> el.querySelector(s);
    el.querySelectorAll('[data-e]').forEach(b=> b.addEventListener('click', ()=>{ const a = b.dataset.e; if(api.audio && api.audio.ui) api.audio.ui(); if(a === 'skip') ev.skip(); else ev.finish(a); }));
    const labels = W.COUNTRIES.map(c=>{ const d = document.createElement('div'); d.className = 'tbe-label'; d.innerHTML = `<b>${c.flag} ${c.name.toUpperCase()}</b>`; q('.tbe-labels').appendChild(d); return { c, d, on: false }; });
    function say(txt, dur){ const s = q('.tbe-say'); s.textContent = txt; s.classList.remove('in'); void s.offsetWidth; s.classList.add('in'); ev.sayEnd = ev.t + (dur || 3); }
    // ---- the timeline
    const fired = new Set();
    const at = (key, t, fn)=>{ if(!fired.has(key) && ev.t >= t){ fired.add(key); fn(); } };
    const camFwd = ()=>{ cam.getWorldDirection(_a); _a.y = 0; return _a.normalize(); };
    const landAhead = (dMin, dMax, spread)=>{
      for(let n = 0; n < 30; n++){
        const f = camFwd(), a = Math.atan2(f.z, f.x) + (rng() - 0.5) * 2 * spread, d = dMin + rng() * (dMax - dMin), x = spot.x + Math.cos(a) * d, z = spot.z + Math.sin(a) * d;
        if(W.inside(x, z) > 12 && E.countryOf(x, z).id === 'home' && W.height(x, z) > 0.4) return new V3(x, W.height(x, z), z);
      }
      return new V3(spot.x + 120, W.height(spot.x + 120, spot.z), spot.z);
    };
    const skyFrom = (to)=>{ const f = camFwd().clone(), sd = new V3(-f.z, 0, f.x).multiplyScalar((rng() < 0.5 ? -1 : 1) * (260 + rng() * 220)); return to.clone().add(sd).add(f.multiplyScalar(-120 + rng() * 80)).add(new V3(0, 380 + rng() * 160, 0)); };
    const strike = (to, size, o)=>{ const from = skyFrom(to); F.meteor(from, to, 1.5 + rng() * 0.5, Math.max(2.2, size * 0.08), (p)=>{ const d = p.distanceTo(cam.position); F.impact(p, size, G.home.inner, Object.assign({ smokeFor: 14, light: 5, shake: clamp(60 / d, 0, 1.4) }, o)); if(api.audio){ if(d < 220) api.audio.burst(p, d < 60); else api.audio.rumble(clamp(140 / d, 0.1, 0.7)); } }, 80); };
    const ring = [];
    const ringPos = (i, t, out)=>{ const a = i / 8 * Math.PI * 2 + t * 0.32, R = 330; return out.set(Math.cos(a) * R, 95 + Math.sin(t * 1.1 + i) * 8, Math.sin(a) * R); };
    function timeline(dt){
      const t = ev.t;
      at('cap', 0.3, ()=> q('.tbe-cap').classList.add('in'));
      at('capOff', 5.5, ()=> q('.tbe-cap').classList.remove('in'));
      at('skip', 1.5, ()=> q('.tbe-skip').classList.add('in'));
      // meteors strike all round you
      [2.2, 3.1, 3.9, 4.6, 5.4, 6.1, 6.9, 7.6].forEach((s, n)=> at('s' + n, s - 1.6, ()=> strike(landAhead(n % 3 ? 90 : 55, n % 3 ? 260 : 130, 0.5), 34 + rng() * 22)));
      at('close', T0.close - 1.6, ()=> strike(landAhead(28, 36, 0.22), 34, { shake: 1.8, flash: 0.6 }));
      at('closeSay', T0.close, ()=> say('☄️ METEORS!', 2.2));
      // they gather and circle the island
      for(let i = 0; i < 8; i++) at('r' + i, T0.ring + i * 0.35, ()=>{ const m = F.rock(5.5); const a = skyFrom(new V3(0, 0, 0)); m.position.copy(a); ring.push({ m, i, from: a, t0: ev.t, state: 'in' }); });
      ring.forEach(g=>{
        if(g.state === 'in'){ const k = ease((t - g.t0) / 3.2); ringPos(g.i, t, _b); _c.copy(g.from).lerp(_b, k); _a.copy(_c).sub(g.m.position); g.m.position.copy(_c); g.m.aim(_a); if(k >= 1) g.state = 'ring'; }
        else if(g.state === 'ring'){ ringPos(g.i, t, _b); _a.copy(_b).sub(g.m.position); g.m.position.copy(_b); g.m.aim(_a); g.m.userData.rock.rotation.y += dt; }
      });
      at('ringSay', T0.aerial + 0.5, ()=> say('They\'re circling the island…', 3));
      // the ground cracks
      const glow = smooth(T0.aerial + 1, T0.crack, t) * (1 - smooth(T0.split0 + 4, T0.split0 + 11, t)) + (t > T0.crack ? Math.max(0, 1 - (t - T0.crack) * 1.5) * 0.8 : 0);
      cracks.forEach(m=>{ m.material.opacity = clamp(glow, 0, 1) * (m.line.w > 6 ? 1 : 0.8); });
      [15, 17.5, 19.3].forEach((s, n)=> at('rum' + n, s, ()=>{ F.shake = Math.max(F.shake, 0.25 + n * 0.15); if(api.audio) api.audio.rumble(0.35 + n * 0.15); }));
      at('crack', T0.crack, ()=>{ F.flash = 0.9; F.shake = 1.5; if(api.audio){ api.audio.rumble(1.1, 3.5); api.audio.burst(null, true); } say('THE ISLAND IS SPLITTING!', 3.2); });
      // the split
      ev.p = smooth(T0.split0, T0.split1, t) ; G.place(ev.p);
      if(t > T0.split0 && t < T0.split0 + 7){ F.shake = Math.max(F.shake, 0.35 * (1 - (t - T0.split0) / 7)); ev.sprayT = (ev.sprayT || 0) - dt; if(ev.sprayT <= 0){ ev.sprayT = 0.05; const sp = seamPts[(rng() * seamPts.length) | 0]; if(sp) F.puff(_a.copy(sp).add(new V3(0, 2, 0)), 70, 0xeaf2ff, new V3((rng() - 0.5) * 6, 9 + rng() * 6, (rng() - 0.5) * 6), 3.2, 'normal'); } }
      // the circling meteors dive into the new lands as they arrive
      ring.forEach(g=>{
        const c = W.COUNTRIES[1 + g.i % 4], when = T0.split0 + 6 + g.i * 0.8;
        if(g.state === 'ring' && t >= when){
          g.state = 'gone'; F.drop(g.m);
          const L = E.layout(c, 1), a = (g.i < 4 ? -1 : 1) * 0.35, to = new V3(L.x + Math.cos(a) * 60, 0, L.z + Math.sin(a) * 60); to.y = W.height(c.cx + Math.cos(a) * 60, c.cz + Math.sin(a) * 60) + 1;
          F.meteor(g.m.position.clone(), to, T0.split1 + 0.4 - when + g.i * 0.12, 5.5, (p)=>{ F.impact(p, 70, G[c.id].inner, { smokeFor: 10, light: 6 }); if(api.audio) api.audio.rumble(0.55); }, 160);
        }
      });
      // the lands' names, as they get there
      labels.forEach((l, n)=>{ if(!l.on && t >= T0.split1 - 1.5 + n * 0.5 && t < T0.title - 0.4){ l.on = true; l.d.classList.add('in'); if(api.audio && api.audio.ui) api.audio.ui(); } });
      at('labelsOff', T0.title - 0.4, ()=> labels.forEach(l=>{ l.on = false; l.d.classList.remove('in'); l.d.style.visibility = 'hidden'; }));
      at('bridges', T0.bridges, ()=>{ if(bridgeSys) bridges.forEach(p=> bridgeSys.add(Object.assign({ house: true }, p), true)); say('The bridges are building themselves…', 2.3); });
      at('title', T0.title, ()=>{ q('.tbe-title').classList.add('in'); if(api.audio && api.audio.burst) api.audio.burst(null, false); });
      at('end', T0.end, ()=> showEnd());
      if(fired.has('end') && !ev.done){ const left = Math.ceil(T0.auto - t); const b = q('.tbe-end small b'); if(b) b.textContent = Math.max(0, left); if(t >= T0.auto) ev.finish('drop'); }
    }
    function showEnd(){ q('.tbe-end').classList.add('in'); q('.tbe-skip').classList.remove('in'); q('.tbe-title').classList.add('in'); }
    // ---- the camera
    const P = spot.clone().add(new V3(0, 1.6, 0));
    const camAt = (t, pos, look)=>{
      const fx = Math.sin(face), fz = Math.cos(face), sx = fz, sz = -fx;   // (where you face; your right)
      const ground = (tt)=>{
        const k = smooth(0, 9, tt), back = lerp(4.2, 6.5, k), side = lerp(1.5, 2.6, k), up = lerp(1.9, 2.5, k);
        _a.set(spot.x - fx * back + sx * side, spot.y + up, spot.z - fz * back + sz * side);
        const ahead = lerp(40, 70, k), lift = lerp(8, 22, smooth(0.5, 6, tt));
        _b.set(spot.x + fx * ahead - sx * 6, spot.y + lift, spot.z + fz * ahead - sz * 6);
        return [_a, _b];
      };
      const aerial = (tt)=>{ const a = face + 2.4 + tt * 0.05, R = lerp(520, 1150, smooth(T0.split0, T0.split1 - 1, tt)), H = lerp(300, 1500, smooth(T0.split0 - 0.5, T0.split1 - 1, tt)); return [_a.set(Math.sin(a) * R, H, Math.cos(a) * R), _b.set(0, 0, 0)]; };
      const finale = (tt)=>{ const k = ease((tt - T0.split1 - 0.5) / 5); const [p1, l1] = aerial(T0.split1 - 0.5); const pp = p1.clone(), ll = l1.clone(); const a = face + 2.4 + tt * 0.02; pp.lerp(_c.set(Math.sin(a) * 860, 560, Math.cos(a) * 860), k); ll.lerp(_c.set(0, 0, 0), k); return [pp, ll]; };
      let p, l;
      if(t < T0.crane){ [p, l] = ground(t); pos.copy(p); look.copy(l); }
      else if(t < T0.aerial){ const k = ease((t - T0.crane) / (T0.aerial - T0.crane)); const [p0, l0] = ground(T0.crane); pos.copy(p0); look.copy(l0); const [p1, l1] = aerial(T0.aerial); pos.lerp(p1, k); look.lerp(l1, k); }
      else if(t < T0.split1 - 0.5){ [p, l] = aerial(t); pos.copy(p); look.copy(l); }
      else { [p, l] = finale(t); pos.copy(p); look.copy(l); }
    };
    const _p = new V3(), _l = new V3();
    ev.frame = function(dt, draw){
      if(ev.done) return;
      ev.t += dt;
      timeline(dt);
      if(ev.sayEnd && ev.t >= ev.sayEnd){ ev.sayEnd = 0; q('.tbe-say').classList.remove('in'); }
      F.update(dt);
      if(bridgeSys) bridgeSys.update(dt);
      if(sea.update) sea.update(ev.t);
      // you: a wave hello, then watching the sky (and a flinch when one lands close)
      const t = ev.t, em = t > 0.6 && t < 3.2 ? { type: 'wave', startedAt: 0.6 } : null;
      rig.group.userData.baseY = face;
      api.animate(rig, t, { speedFactor: 0, emote: em });
      if(!em && rig.headPivot) rig.headPivot.rotation.x = -0.35 * smooth(2, 4, t);
      camAt(t, _p, _l);
      const s = F.shake * (cam.position.y > 200 ? 6 : 0.35);
      cam.position.copy(_p).add(_a.set((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s));
      cam.lookAt(_l);
      sky.position.copy(cam.position);
      sc.fog.density = lerp(0.0012, 0.00018, smooth(30, 900, cam.position.y));
      sun.castShadow = api.gfx() === 'high' && t < T0.aerial;
      sun.position.copy(spot).add(_a.set(-140, 120, 90)); sun.target.position.copy(spot);
      // the flash and the names on screen
      const fl = q('.tbe-flash'); fl.style.opacity = F.flash.toFixed(3);
      if(draw){
        const w = innerWidth, h = innerHeight;
        labels.forEach(l=>{ if(!l.on) return; const L = E.layout(l.c, ev.p); _a.set(L.x, (l.c.id === 'japan' ? 120 : 60), L.z).project(cam); const on = _a.z < 1 && Math.abs(_a.x) < 1.1 && Math.abs(_a.y) < 1.1; l.d.style.visibility = on ? 'visible' : 'hidden'; l.d.style.transform = `translate(${((_a.x + 1) / 2 * w).toFixed(1)}px, ${((1 - _a.y) / 2 * h).toFixed(1)}px)`; });
        const post = api.post && api.post();
        if(post) post.render(sc, cam, { bloom: 0.42, threshold: 0.88, time: ev.t, flash: 0 });
        else { api.renderer.setRenderTarget(null); api.renderer.render(sc, cam); }
      }
    };
    // skip to the end: everything where it ends up
    ev.skip = function(){
      if(ev.done || ev.t >= T0.end) return;
      F.clear(); ring.forEach(g=>{ if(g.state !== 'gone'){ g.state = 'gone'; F.drop(g.m); } });
      ['cap', 'capOff', 'skip', 'close', 'closeSay', 'ringSay', 'crack', 'bridges', 'title', 'end'].forEach(k=> fired.add(k));
      for(let n = 0; n < 8; n++){ fired.add('s' + n); fired.add('r' + n); }
      [0, 1, 2].forEach(n=> fired.add('rum' + n));
      ev.t = T0.end; ev.p = 1; G.place(1);
      cracks.forEach(m=> m.material.opacity = 0);
      if(bridgeSys) bridges.forEach(p=> bridgeSys.add(Object.assign({ house: true }, p)));
      fired.add('labelsOff'); labels.forEach(l=>{ l.on = false; l.d.style.visibility = 'hidden'; });
      q('.tbe-cap').classList.remove('in'); q('.tbe-say').classList.remove('in'); ev.sayEnd = 0;
      showEnd();
    };
    ev.finish = function(choice){ if(ev.done) return; ev.done = true; api.onEnd(choice === 'lobby' ? 'lobby' : 'drop'); };
    ev.key = function(code){ if(code === 'Escape') ev.finish('lobby'); else if(code === 'Space' || code === 'Enter'){ if(ev.t >= T0.end) ev.finish('drop'); else ev.skip(); } };
    ev.dispose = function(){
      ev.done = true; clearTimeout(ev.sayT);
      F.dispose();
      sc.traverse(o=>{ if(o.geometry) o.geometry.dispose(); if(o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m=>{ if(m && m.dispose) m.dispose(); }); });
      el.remove();
    };
    ev.G = G; ev.cracks = cracks; ev.ring = ring; ev.bridges = bridges; ev.bridgeSys = bridgeSys;
    return ev;
  };
})();
