// rbx/tb-bg-terrain.js — THUNDER BATTLEGROUNDS' land, drawn (NeoTB.BGView): whatever part of the
// 9,000 km world is around you, streamed in from background workers while you move.
//
//  - 64-bit floating origin: everything in the game has its true place in the world (64-bit numbers).
//    The picture is drawn around a point near you (V.ox, V.oz: moved along every 1,024 m), so the graphics card,
//    which only has 32-bit numbers, never sees a big one: no shaking, 5 m or 5,000 km from the middle.
//  - Ground: a quadtree. 64 m tiles with a corner every 2 m where you stand, bigger and bigger ones out
//    to the horizon; a tile is only swapped for finer ones once they're all there, so there are no holes.
//  - Two passes: far away first (1.5 km and up), then what's near, each with its own depth range.
//  - Ground material: 8 layers of colour/height + bumps/roughness, projected from three sides on slopes
//    (tri-planar) so cliffs don't stretch; streets, road markings, puddles and rain rings in the shader.
//  - Pooled trees, rocks and wrecks near you, painted ones further off; city blocks; places; grass.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {}, BV = TB.BGView = {}, V3 = THREE.Vector3;
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v;
  const SNAP = 1024, TOP = 11, NV = 33, FAR = 1, SPLIT = 1500, NEAR_FAR = 2600;

  BV.create = function(renderer, scene, o){
    const G = window.TBGen, Y = TB.BGSky, high = o.gfx === 'high', aniso = Math.min(high ? 8 : 2, renderer.capabilities.getMaxAnisotropy());
    const V = { ox: 0, oz: 0, ready: false, stats: { nodes: 0, made: 0, pending: 0, tiles: 0, trees: 0, far: 0 }, gone: new Set(), poiOn: new Map() };
    const RF = o.rf || (high ? 1.75 : 1.25), TREE_R = high ? 135 : 70, TREE_FAR = high ? 1050 : 480, GRASS_R = high ? 46 : 24, CITY_R = high ? 13000 : 5200, POI_R = high ? 2300 : 1100, PIECE_R = high ? 330 : 240;
    const disposables = [];
    const once = (x)=>{ disposables.push(x); return x; };

    // ------------------------------------------------------------------ the workers: the most wanted thing first
    const NW = clamp((navigator.hardwareConcurrency || 4) - 1, 1, 3), workers = [], flying = new Map(), done = []; let seq = 0, wants = [], dead = false;
    for(let n = 0; n < NW; n++){
      const w = new Worker('rbx/tb-bg-worker.js'); w.busy = 0;
      w.onmessage = (e)=>{ w.busy--; const j = flying.get(e.data.id); flying.delete(e.data.id); if(j){ inFlight.delete(j.key); if(!e.data.err) done.push([j, e.data]); else console.warn('battlegrounds worker:', e.data.err); } pump(); };
      w.onerror = (e)=>{ V.error = 'worker: ' + (e.message || 'failed to load'); }; workers.push(w);
    }
    const inFlight = new Set();
    function pump(){
      if(dead) return;
      for(;;){ const w = workers.reduce((a, b)=> b.busy < a.busy ? b : a); if(w.busy >= 2 || !wants.length) return; const j = wants.shift(); if(inFlight.has(j.key)) continue; inFlight.add(j.key); j.msg.id = ++seq; flying.set(seq, j); w.busy++; w.postMessage(j.msg); }
    }
    // ask for something else done in the background (map pictures); pr: smaller is sooner
    V.job = (msg, cb, pr)=>{ const j = { key: 'x' + (++seq), msg, cb, pr: pr == null ? 50 : pr }; extra.push(j); return j; };
    // not wanted any more: true if it hadn't been started
    V.cancel = (j)=>{ if(inFlight.has(j.key)) return false; let n = extra.indexOf(j); if(n < 0) return false; extra.splice(n, 1); n = wants.indexOf(j); if(n >= 0) wants.splice(n, 1); return true; };
    const extra = [];

    // ------------------------------------------------------------------ the ground's textures
    const white = (l)=>{ const t = new THREE.DataTexture2DArray(new Uint8Array(4 * l).fill(128), 1, 1, l); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; return t; };
    const uT = { tAlb: { value: white(8) }, tNrm: { value: white(8) } };
    V.job({ k: 'tex', S: high ? 512 : 256 }, (r)=>{
      const mk = (d)=>{ const t = once(new THREE.DataTexture2DArray(d, r.S, r.S, 8)); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; return t; };
      uT.tAlb.value = mk(r.alb); uT.tNrm.value = mk(r.nr);
      const n = once(new THREE.DataTexture(r.noise, r.M, r.M, THREE.RGBAFormat)); n.wrapS = n.wrapT = THREE.RepeatWrapping; n.magFilter = THREE.LinearFilter; n.minFilter = THREE.LinearMipmapLinearFilter; n.generateMipmaps = true; n.needsUpdate = true; Y.U.uNoise.value = n; V.tex = true; if(V.sky) V.sky.refreshEnv();
    }, -100);

    // ------------------------------------------------------------------ the ground's material
    const LAYER_F = `precision highp sampler2DArray; uniform sampler2DArray tAlb, tNrm; varying vec4 vW0, vW1; varying vec3 vRd; varying vec3 vNw;
      vec4 bgA; vec3 bgT; vec2 bgR; float bgWs; vec3 bgPx, bgPy;
      void bgTap(float L, float sc, vec3 P, vec3 bl, float k, inout vec4 a, inout vec2 r, inout vec3 t){
        if(bl.y > 0.0){ vec3 q = vec3(P.xz * sc, L); vec4 m = textureGrad(tNrm, q, bgPx.xz * sc, bgPy.xz * sc); a += textureGrad(tAlb, q, bgPx.xz * sc, bgPy.xz * sc) * bl.y * k; r += m.zw * bl.y * k; vec2 b = m.xy * 2.0 - 1.0; t += vec3(b.x, 0.0, b.y) * bl.y * k; }
        if(bl.x > 0.0){ vec3 q = vec3(P.zy * sc, L); vec4 m = textureGrad(tNrm, q, bgPx.zy * sc, bgPy.zy * sc); a += textureGrad(tAlb, q, bgPx.zy * sc, bgPy.zy * sc) * bl.x * k; r += m.zw * bl.x * k; vec2 b = m.xy * 2.0 - 1.0; t += vec3(0.0, b.y, b.x) * bl.x * k; }
        if(bl.z > 0.0){ vec3 q = vec3(P.xy * sc, L); vec4 m = textureGrad(tNrm, q, bgPx.xy * sc, bgPy.xy * sc); a += textureGrad(tAlb, q, bgPx.xy * sc, bgPy.xy * sc) * bl.z * k; r += m.zw * bl.z * k; vec2 b = m.xy * 2.0 - 1.0; t += vec3(b.x, b.y, 0.0) * bl.z * k; }
      }
      // one layer: fine detail close up, the same material eight times bigger far off; the higher parts of a layer win where two meet
      float bgFl = 0.0;
      void bgLayer(float L, float w, float sc, vec3 P, vec3 bl, float f, vec3 tint){
        if(w < 0.02) return; vec4 a = vec4(0.0); vec2 r = vec2(0.0); vec3 t = vec3(0.0);
        if(f < 1.0) bgTap(L, sc, P, bl, 1.0 - f, a, r, t); if(f > 0.0) bgTap(L, sc * 0.125, P, bl, f, a, r, t);
        float hh = mix(a.a, 0.5, bgFl), k = w * (0.12 + hh * hh * 2.4); a.rgb = a.rgb * a.rgb * 1.30 * tint; bgA += a * k; bgT += t * k; bgR += r * k; bgWs += k;
      }
      float bgHash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
      vec2 bgRing(vec2 p, float o){ vec2 c = floor(p), f = fract(p) - 0.5; float h = bgHash(c + o), t = fract(uTime * 1.25 + h); f -= (vec2(h, fract(h * 37.0)) - 0.5) * 0.5; float r = length(f), e = r - t * 0.46; return f / max(r, 0.02) * sin(e * 42.0) * exp(-abs(e) * 26.0) * (1.0 - t); }`;
    const LAYER_M = `
      vec3 bN0 = normalize(vNw); float bD = length(vBP - cameraPosition); bgPx = dFdx(vBP); bgPy = dFdy(vBP); { float fl = smoothstep(130.0, 640.0, bD); float need = mix(0.0, 18.0, fl), have = max(length(bgPx), length(bgPy)); float up = max(1.0, need / max(have, 0.0001)); bgPx *= up; bgPy *= up; bgFl = fl; }
      vec3 bBl = pow(abs(bN0), vec3(5.0)); bBl /= bBl.x + bBl.y + bBl.z; bBl = max(bBl - 0.10, 0.0); bBl /= bBl.x + bBl.y + bBl.z;
      float bF = smoothstep(45.0, 210.0, bD); bgA = vec4(0.0); bgT = vec3(0.0); bgR = vec2(0.0); bgWs = 0.0;
      vec4 bNo = texture2D(uNoise, vBP.xz / 1024.0), bNf = texture2D(uNoise, vBP.xz / 64.0);
      // roads: tar, edge lines, a dashed line between the lanes, a double yellow one in the middle
      float bRo = (1.0 - smoothstep(12.0, 12.6, abs(vRd.x))) * step(bD, 6000.0), bMk = 0.0; vec3 bMc = vec3(0.62), bTi = vec3(0.5); float bAx = fwidth(vRd.x) * 0.8 + 0.02;
      if(bRo > 0.0){ float x = abs(vRd.x); bTi = vec3(0.15) * (0.9 + bNf.r * 0.35); bMk = (1.0 - smoothstep(0.09, 0.09 + bAx, abs(x - 11.2))) + (1.0 - smoothstep(0.08, 0.08 + bAx, abs(x - 5.7))) * step(fract(vRd.y / 12.0), 0.42); float ye = 1.0 - smoothstep(0.08, 0.08 + bAx, abs(x - 0.22)); bMc = mix(bMc, vec3(0.60, 0.38, 0.04), step(x, 2.0)); bMk = (bMk + ye) * (1.0 - smoothstep(250.0, 700.0, bD)) * (0.55 + 0.45 * bNf.a); }
      // city streets every 128 m: tar, kerbs and pavements, crossings, street lamps at night
      float bCi = vW1.z * (1.0 - bRo), bLamp = 0.0;
      if(bCi > 0.02){
        vec2 q = mod(vBP.xz + 64.0, 128.0) - 64.0, a = abs(q); float st = max(1.0 - smoothstep(8.9, 9.1, a.x), 1.0 - smoothstep(8.9, 9.1, a.y)), wk = max(1.0 - smoothstep(13.8, 14.0, a.x), 1.0 - smoothstep(13.8, 14.0, a.y)) - st;
        vec2 sl = step(0.03, fract(vBP.xz / 2.0)) * step(fract(vBP.xz / 2.0), vec2(0.97)); bTi = mix(vec3(0.42), mix(vec3(0.62) * mix(0.72, 1.0, min(sl.x, sl.y)), vec3(0.15) * (0.9 + bNf.r * 0.4), st), clamp(st + wk, 0.0, 1.0));
        float ax = fwidth(vBP.x) + fwidth(vBP.z) + 0.03, nx = step(a.x, 9.0) * step(14.0, a.y), nz = step(a.y, 9.0) * step(14.0, a.x);
        bMk = nx * (1.0 - smoothstep(0.08, 0.08 + ax, a.x)) * step(fract(vBP.z / 8.0), 0.5) + nz * (1.0 - smoothstep(0.08, 0.08 + ax, a.y)) * step(fract(vBP.x / 8.0), 0.5);
        bMk += nx * step(15.0, a.y) * step(a.y, 18.5) * step(fract(vBP.x / 1.6), 0.5) * step(a.x, 8.4) + nz * step(15.0, a.x) * step(a.x, 18.5) * step(fract(vBP.z / 1.6), 0.5) * step(a.y, 8.4); bMk *= (1.0 - smoothstep(200.0, 520.0, bD)) * (0.5 + 0.5 * bNf.a); bMc = vec3(0.58);
        vec2 lp = mod(vBP.xz + 16.0, 32.0) - 16.0; float l1 = exp(-(lp.x * lp.x + (a.y - 11.0) * (a.y - 11.0)) / 34.0) * step(9.0, a.x), l2 = exp(-(lp.y * lp.y + (a.x - 11.0) * (a.x - 11.0)) / 34.0) * step(9.0, a.y); bLamp = (l1 + l2) * bCi * (1.0 - uDay);
      }
      float bSn = vW1.x;
      bgLayer(0.0, vW0.x, 0.25, vBP, bBl, bF, mix(vec3(0.80, 0.92, 0.72), vec3(1.25, 1.12, 0.85), bNo.r)); bgLayer(1.0, vW0.y, 0.25, vBP, bBl, bF, vec3(0.85 + bNo.g * 0.4)); bgLayer(2.0, vW0.z, 0.125, vBP, bBl, bF, mix(vec3(1.0), mix(vec3(1.95, 0.80, 0.42), vec3(1.75, 1.10, 0.70), smoothstep(0.35, 0.65, fract(vBP.y / 26.0 + bNf.r * 0.12))), smoothstep(0.2, 0.7, vRd.z)) * (0.8 + bNo.r * 0.45));
      bgLayer(3.0, vW0.w, 0.25, vBP, bBl, bF, mix(vec3(0.80), mix(vec3(1.02, 0.66, 0.44), vec3(0.92, 0.72, 0.52), bNo.r), smoothstep(0.2, 0.7, vRd.z))); bgLayer(4.0, bSn, 0.125, vBP, bBl, bF, vec3(0.62)); bgLayer(5.0, vW1.y, 0.125, vBP, bBl, bF, vec3(0.62, 0.60, 0.62) * (0.8 + bNo.r * 0.45)); bgLayer(6.0, max(bCi, bRo), 0.25, vBP, bBl, bF, bTi); bgLayer(7.0, vW1.w * (1.0 - bRo), 0.25, vBP, bBl, bF, vec3(0.9));
      bgA /= max(bgWs, 0.0001); bgT /= max(bgWs, 0.0001); bgR /= max(bgWs, 0.0001);
      vec3 bC = bgA.rgb; bC = mix(bC, bMc, clamp(bMk, 0.0, 1.0) * max(bCi, bRo) * 0.9);
      // forests far away: from here on the trees are part of the ground's colour
      float bWo = (vW0.x + vW0.y) * smoothstep(${(TREE_FAR * 0.72).toFixed(1)}, ${(TREE_FAR * 1.05).toFixed(1)}, bD) * step(0.72, bN0.y) * (1.0 - bSn); bC = mix(bC, vec3(0.020, 0.042, 0.017) * (0.35 + bNo.b * 0.9 + bNf.r * 0.6), bWo * 0.90 * smoothstep(0.30, 0.52, bNo.r + 0.12));
      // rain: darker, shinier, and puddles where it's flat, with rings from every drop
      float bPu = bWet * smoothstep(0.955, 0.992, bN0.y) * smoothstep(0.50, 0.60, texture2D(uNoise, vBP.xz / 32.0).g * 0.7 + bNf.r * 0.3 + (1.0 - bgA.a) * 0.10) * (1.0 - bSn); bC *= mix(1.0, 0.56, bWet * (1.0 - bSn * 0.8)); bC = mix(bC, bC * 0.42, bPu);
      diffuseColor.rgb = bC;`;
    const LAYER_N = `
      vec3 bNn = normalize(bN0 + bgT * (1.0 - bF * 0.35)); if(bPu > 0.0){ vec2 g = vec2(0.0); if(bD < 40.0) g = (bgRing(vBP.xz * 1.5, 0.0) + bgRing(vBP.xz * 2.3 + 5.0, 7.0)) * 0.30 * (1.0 - bD / 40.0); bNn = normalize(mix(bNn, normalize(vec3(g.x, 1.0, g.y)), bPu)); }
      normal = normalize((viewMatrix * vec4(bNn, 0.0)).xyz);`;
    const groundM = once(Y.patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, envMapIntensity: 0.62 }), { linear: true, key: 'ground' + high, extra: uT,
      vpars: 'attribute vec4 w0, w1; attribute vec3 rd; varying vec4 vW0, vW1; varying vec3 vRd; varying vec3 vNw;', vert: 'vW0 = w0; vW1 = w1; vRd = rd; vNw = normal;', fpars: LAYER_F, frag: LAYER_M, normal: LAYER_N,
      rough: 'roughnessFactor = mix(mix(bgR.x, bgR.x * 0.52, bWet), 0.035, bPu);', light: 'reflectedLight.indirectDiffuse *= bgR.y; reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.72, 0.42) * bLamp * 1.6;' }));

    // ------------------------------------------------------------------ ground tiles
    const idx = (()=>{ const a = []; const q = (i, k)=> k * NV + i; for(let k = 0; k < NV - 1; k++) for(let i = 0; i < NV - 1; i++){ const A = q(i, k), B = q(i + 1, k), C = q(i, k + 1), D = q(i + 1, k + 1); a.push(A, C, B, B, C, D); }
      const base = NV * NV; for(let e = 0; e < 4; e++) for(let n = 0; n < NV - 1; n++){ const s = (m)=> e === 0 ? m : e === 1 ? (NV - 1) * NV + m : e === 2 ? m * NV : m * NV + NV - 1, A = s(n), B = s(n + 1), C = base + e * NV + n, D = C + 1; if(e === 0 || e === 3) a.push(A, B, C, B, D, C); else a.push(A, C, B, B, C, D); } return new THREE.BufferAttribute(new Uint16Array(a), 1); })();
    const nodes = new Map(); let shown = new Set();
    const keyN = (l, i, k)=> l + ':' + i + ':' + k;
    function nodeOf(l, i, k){ const key = keyN(l, i, k); let n = nodes.get(key); if(!n){ const S = 64 * Math.pow(2, l); nodes.set(key, n = { key, l, i, k, S, x: i * S, z: k * S, m: null, lo: -300, hi: 1200, use: 0 }); } return n; }
    function makeNode(n, r){
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(r.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(r.nrm, 4, true)); g.setAttribute('w0', new THREE.BufferAttribute(r.w0, 4, true)); g.setAttribute('w1', new THREE.BufferAttribute(r.w1, 4, true)); g.setAttribute('rd', new THREE.BufferAttribute(r.rd, 3)); g.setIndex(idx);
      const c = new V3(n.S / 2, (r.lo + r.hi) / 2, n.S / 2); g.boundingSphere = new THREE.Sphere(c, Math.hypot(n.S * 0.7072, (r.hi - r.lo) / 2));
      const m = new THREE.Mesh(g, groundM); m.position.set(n.x, 0, n.z); m.matrixAutoUpdate = false; m.updateMatrix(); m.receiveShadow = true; m.castShadow = high && n.l <= 1; n.m = m; n.lo = r.lo; n.hi = r.hi; V.stats.made++;
      if(r.tile) G.putTile(n.i, n.k, r.tile);
      // (all under water: the sea hides it)
      n.sunk = r.hi < -14;
    }
    function dropNode(n){ if(n.m){ scene.remove(n.m); n.m.geometry.dispose(); } nodes.delete(n.key); }
    const cam = new V3(), ahead = new V3(); let tick = 0;
    const distTo = (n, p)=>{ const dx = Math.max(n.x - p.x, 0, p.x - n.x - n.S), dz = Math.max(n.z - p.z, 0, p.z - n.z - n.S), dy = Math.max(n.lo - p.y, 0, p.y - n.hi); return Math.sqrt(dx * dx + dz * dz + dy * dy); };
    const wantNode = (n, d)=>{ n.use = tick; if(!n.m) wants.push({ key: n.key, pr: (12 - n.l) * 0.02 + d / n.S - n.l * 1.2, msg: { k: 'node', l: n.l, i: n.i, j: n.k }, cb: (r)=>{ if(nodes.get(n.key) === n && !n.m) makeNode(n, r); } }); };
    function visit(n, out){
      const d = distTo(n, cam); n.use = tick;
      if(n.l > 0 && d < n.S * RF){
        const c = [nodeOf(n.l - 1, n.i * 2, n.k * 2), nodeOf(n.l - 1, n.i * 2 + 1, n.k * 2), nodeOf(n.l - 1, n.i * 2, n.k * 2 + 1), nodeOf(n.l - 1, n.i * 2 + 1, n.k * 2 + 1)];
        if(c[0].m && c[1].m && c[2].m && c[3].m){ for(const q of c) visit(q, out); return; }
        if(n.m || n.l >= TOP - 1) for(const q of c){ wantNode(q, distTo(q, cam)); }
      }
      if(n.m) out.push(n); else { wantNode(n, d); V.holes++; }
    }
    // where you'll be in a moment: ask for that ground already
    function prefetch(n){ const d = distTo(n, ahead); if(n.l > 0 && d < n.S * RF && n.m) for(let q = 0; q < 4; q++) prefetch(nodeOf(n.l - 1, n.i * 2 + (q & 1), n.k * 2 + (q >> 1))); else if(!n.m) wantNode(n, d + n.S * 0.5); else n.use = tick; }
    function streamGround(){
      const S = 64 * Math.pow(2, TOP), out = [], i = Math.floor(cam.x / S), k = Math.floor(cam.z / S); V.holes = 0;
      for(let a = -1; a <= 1; a++) for(let b = -1; b <= 1; b++) visit(nodeOf(TOP, i + a, k + b), out);
      if(ahead.distanceTo(cam) > 20) for(let a = -1; a <= 1; a++) for(let b = -1; b <= 1; b++) prefetch(nodeOf(TOP, i + a, k + b));
      const now = new Set(out); shown.forEach(n=>{ if(!now.has(n) && n.m) scene.remove(n.m); }); let far = 0;
      out.forEach(n=>{
        if(!shown.has(n) || !n.m.parent) scene.add(n.m); n.m.visible = !n.sunk; const d = distTo(n, cam), e = d + n.S * 1.4143 + (n.hi - n.lo);
        n.m.layers.mask = (d < NEAR_FAR ? 1 : 0) | (e > SPLIT ? 2 : 0); if(d >= NEAR_FAR) far++;
      });
      shown = now; V.stats.nodes = out.length; V.stats.far = far;
      if(tick % 24 === 0) for(const n of nodes.values()) if(tick - n.use > 40 && !shown.has(n)) dropNode(n);
      // the ground where you are has to be there, fine, before it counts as ready
      const at = nodeOf(0, Math.floor(cam.x / 64), Math.floor(cam.z / 64)); V.fine = !!at.m; if(!at.m) at.use = tick;
      V.level = 0; for(const n of out) if(cam.x >= n.x && cam.x < n.x + n.S && cam.z >= n.z && cam.z < n.z + n.S) V.level = n.l;
    }

    // ------------------------------------------------------------------ the sea
    const seaG = once(new THREE.BufferGeometry()); (()=>{ const P = [0, 0, 0], I = [], R = [30, 80, 180, 400, 900, 2000, 4500, 10000, 24000, 60000, 170000], N = 48; R.forEach((r)=>{ for(let n = 0; n < N; n++){ const a = n / N * 6.2831853; P.push(Math.cos(a) * r, 0, Math.sin(a) * r); } }); for(let n = 0; n < N; n++) I.push(0, 1 + (n + 1) % N, 1 + n); for(let q = 0; q < R.length - 1; q++) for(let n = 0; n < N; n++){ const a = 1 + q * N + n, b = 1 + q * N + (n + 1) % N, c = a + N, d = b + N; I.push(a, b, c, b, d, c); } seaG.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); seaG.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((v, n)=> n % 3 === 1 ? 1 : 0), 3)); seaG.setIndex(I); })();
    const seaM = once(Y.patch(new THREE.MeshStandardMaterial({ color: 0x0b2c38, roughness: 0.09, metalness: 0, transparent: true, envMapIntensity: 0.85 }), { linear: true, key: 'sea', wet: true,
      frag: 'float sD = length(vBP - cameraPosition); vec2 sg = vec2(0.0); { vec2 p = vBP.xz; for(int i = 0; i < 3; i++){ float s = i == 0 ? 256.0 : i == 1 ? 64.0 : 16.0, k = i == 0 ? 0.9 : i == 1 ? 0.55 : 0.30; vec2 u = p / s + uTime * (i == 1 ? vec2(-0.021, 0.027) : vec2(0.017, 0.012)) * (i == 2 ? 2.4 : 1.0); float e = 0.012, a = texture2D(uNoise, u).g; sg += vec2(texture2D(uNoise, u + vec2(e, 0.0)).g - a, texture2D(uNoise, u + vec2(0.0, e)).g - a) * k * 3.0 * exp(-sD / (s * 26.0)); } } vec3 sN = normalize(vec3(-sg.x, 1.0, -sg.y)); vec3 sV = normalize(cameraPosition - vBP); float sF = pow(1.0 - max(dot(sN, sV), 0.0), 4.0); diffuseColor.rgb = mix(vec3(0.010, 0.060, 0.072), vec3(0.006, 0.026, 0.046), smoothstep(30.0, 900.0, sD)) * (1.0 + bWet * 0.3); diffuseColor.a = mix(0.80, 1.0, max(sF, smoothstep(60.0, 420.0, sD)));',
      normal: 'normal = normalize((viewMatrix * vec4(sN, 0.0)).xyz);', rough: 'roughnessFactor = 0.07 + smoothstep(200.0, 5000.0, sD) * 0.2;' }));
    const sea = new THREE.Mesh(seaG, seaM); sea.frustumCulled = false; sea.layers.enable(FAR); sea.renderOrder = 1; scene.add(sea);

    // ------------------------------------------------------------------ trees, rocks, wrecks: real ones near you, from pools
    const RL = TB.Real, uTR = { value: TREE_R }, W = TB.World;
    const swap = (near)=> `
      #ifdef USE_INSTANCING
        vec3 iP = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz; float iD = distance(iP.xz, cameraPosition.xz); transformed *= ${near ? 'step(iD, uTR)' : 'step(uTR, iD)'};
        SWAY
      #endif`;
    const SWAY = 'float sw = (sin(uTime * 1.3 + iP.x * 0.11 + iP.z * 0.07) * 0.6 + sin(uTime * 2.9 + iP.x * 0.31) * 0.25) * (1.0 + bgWet(iP.xz) * 2.5); transformed.x += sw * 0.0022 * position.y * position.y; transformed.z += sw * 0.0014 * position.y * position.y;';
    const vG = 'uniform float uTR;\n' + 'uniform vec4 uStorm[4]; uniform float uTime; float bgWet(vec2 p){ float w = 0.0; for(int i = 0; i < 4; i++) w = max(w, uStorm[i].w * (1.0 - smoothstep(uStorm[i].z * 0.70, uStorm[i].z, distance(p, uStorm[i].xy)))); return w; }';
    const THICK = (w, h)=> `{ vec2 q = vUv * vec2(${w}.0, ${h}.0); float l = max(0.0, 0.5 * log2(max(dot(dFdx(q), dFdx(q)), dot(dFdy(q), dFdy(q))))); diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + l * 0.85)); }`;
    const leaf = (tex)=>{ const m = once(new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, metalness: 0, envMapIntensity: 0.45 })); m.userData.depth = once(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.5 })); return Y.patch(m, { extra: { uTR }, vpars: vG, vert: swap(true).replace('SWAY', SWAY), frag: 'diffuseColor.rgb *= 0.92 / max(0.10, texture2D(map, vUv).a); ' + THICK(256, 128), light: 'reflectedLight.directDiffuse += diffuseColor.rgb * uSunC * pow(max(dot(normalize(vBP - cameraPosition), uSun), 0.0), 4.0) * uDay * 0.5 * bSh;', normal: 'normal = normalize(vNormal);', key: 'leaf' }); };
    const solid = (p, key, frag)=> once(Y.patch(new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.9, metalness: 0, envMapIntensity: 0.5 }, p)), { extra: { uTR }, vpars: vG, vert: swap(true).replace('SWAY', ''), key, frag: frag || '' }));
    const barkM = solid({ map: RL.barkTex().map || RL.barkTex(), color: 0x8c8078 }, 'bark');
    const merge = W.mergeGeoms, cyl = (r0, r1, h, x, y, z, rx, rz, n)=>{ const g = new THREE.CylinderGeometry(r1, r0, h, n || 7, 1); g.translate(0, h / 2, 0); if(rx) g.rotateX(rx); if(rz) g.rotateZ(rz); g.translate(x, y, z); return g; };
    const deadG = once(merge([cyl(0.36, 0.10, 6.4, 0, 0, 0), cyl(0.13, 0.03, 2.6, 0, 3.2, 0, 0.9, 0.3), cyl(0.12, 0.03, 2.3, 0, 3.9, 0, -0.8, 0.5), cyl(0.10, 0.02, 1.9, 0, 4.7, 0, 0.2, -0.95), cyl(0.08, 0.02, 1.5, 0, 5.3, 0, -0.5, 0.8)]));
    const cacG = once(merge([cyl(0.40, 0.36, 4.0, 0, 0, 0, 0, 0, 10), new THREE.SphereGeometry(0.36, 10, 6).translate(0, 4.0, 0), cyl(0.24, 0.24, 0.9, 0.3, 1.5, 0, 0, -1.57, 8), cyl(0.24, 0.21, 1.5, 1.15, 1.42, 0, 0, 0, 8), new THREE.SphereGeometry(0.21, 8, 5).translate(1.15, 2.92, 0), cyl(0.22, 0.22, 0.8, -0.3, 2.1, 0, 0, 1.57, 8), cyl(0.22, 0.19, 1.1, -1.05, 2.02, 0, 0, 0, 8), new THREE.SphereGeometry(0.19, 8, 5).translate(-1.05, 3.12, 0)]));
    // a wrecked car: body, cabin, wheels (one mesh, coloured by where it is)
    const carG = once((()=>{ const parts = [], add = (g, k)=> parts.push([g, k]), b = (w, h, d, x, y, z)=>{ const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); add(g, 1); }; b(4.3, 0.52, 1.8, 0, 0.60, 0); b(1.1, 0.16, 1.7, 1.5, 0.90, 0); b(0.8, 0.14, 1.7, -1.7, 0.90, 0); b(1.5, 0.06, 1.36, -0.24, 1.45, 0);
      const cab = new THREE.BoxGeometry(2.2, 0.62, 1.62), p = cab.attributes.position; for(let n = 0; n < p.count; n++) if(p.getY(n) > 0){ p.setX(n, p.getX(n) * 0.72 - 0.08); p.setZ(n, p.getZ(n) * 0.86); } cab.translate(-0.15, 1.13, 0); cab.computeVertexNormals(); add(cab, 0.22);
      [[1.35, 0.84], [1.35, -0.84], [-1.35, 0.84], [-1.35, -0.84]].forEach(([x, z])=>{ const g = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14); g.rotateX(Math.PI / 2); g.translate(x, 0.34, z); add(g, 0.2); });
      const g = merge(parts.map(q=> q[0])), c = new Float32Array(g.attributes.position.count * 3); let o = 0; parts.forEach(([q, k])=>{ const n = (q.index ? q.index.count : q.attributes.position.count) * 3; c.fill(k, o, o + n); o += n; }); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; })());
    const leafT = RL.leafTex(), texOf = (t)=> t.map || t;
    // a fir branch from above: a spray of twigs thick with needles, dark inside, lighter at the tips
    const pineT = once((()=>{ const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d'), r = G.rng(12); x.lineCap = 'round';
      const twig = (x0, y0, a, l, w)=>{ x.strokeStyle = '#2a1f14'; x.lineWidth = w; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x0 + Math.cos(a) * l, y0 + Math.sin(a) * l); x.stroke(); const n = l * 1.5 | 0; for(let q = 0; q < n; q++){ const t = q / n, px = x0 + Math.cos(a) * l * t, py = y0 + Math.sin(a) * l * t, s = q % 2 ? 1 : -1, na = a + s * (0.75 + r() * 0.5), nl = 6 + r() * 6, g = 0.45 + t * 0.45 + r() * 0.25; x.strokeStyle = `rgb(${52 * g + 12 | 0},${98 * g + 16 | 0},${50 * g + 12 | 0})`; x.lineWidth = 1.7; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(na) * nl, py + Math.sin(na) * nl); x.stroke(); } };
      for(let q = 0; q < 17; q++){ const t = q / 17, px = 4 + t * 214, s = q % 2 ? 1 : -1; twig(px, 64, s * (0.80 - t * 0.35), (62 - t * 44) * (0.85 + r() * 0.25), 2); twig(px + 5, 64, s * (0.35 - t * 0.12), (40 - t * 22) * (0.8 + r() * 0.3), 1.5); } twig(0, 64, 0, 250, 4); const t = new THREE.CanvasTexture(c); t.anisotropy = aniso; return t; })());
    const firG = once((()=>{ const r = G.rng(22), geos = [], tiers = high ? 13 : 9; for(let k = 0; k < tiers; k++){ const u = k / tiers, y = 1.7 + u * 8.7, rad = 3.5 * Math.pow(1 - u, 0.85) + 0.35, nb = Math.round((high ? 8 : 6) - u * 3); for(let b = 0; b < nb; b++){ const l = rad * (0.85 + r() * 0.3), g = new THREE.PlaneGeometry(l, l * 0.62, 2, 1); g.rotateX(-Math.PI / 2 + (r() - 0.5) * 0.5); g.translate(l / 2 - 0.05, 0, 0); const p = g.attributes.position; for(let n = 0; n < p.count; n++){ const q = p.getX(n) / l; p.setY(n, p.getY(n) - q * q * l * 0.26 + q * l * (0.10 + u * 0.25)); } g.rotateY(b / nb * 6.283 + k * 1.1 + r() * 0.5); g.translate(0, y, 0); const m = g.attributes.normal; for(let n = 0; n < m.count; n++){ const v = new V3(p.getX(n), 1.6, p.getZ(n)).normalize(); m.setXYZ(n, v.x, v.y, v.z); } geos.push(g); } }
      [0, 1.57].forEach(a=>{ const g = new THREE.PlaneGeometry(2.0, 1.0); g.rotateZ(Math.PI / 2); g.rotateY(a); g.translate(0, 10.6, 0); const m = g.attributes.normal; for(let n = 0; n < m.count; n++) m.setXYZ(n, 0, 1, 0); geos.push(g); }); return merge(geos); })());
    const POOLS = { pine: [firG, leaf(pineT), high ? 3600 : 900], pineT: [RL.trunkGeo('pine'), barkM, high ? 3600 : 900], round: [RL.roundTreeGeo(), leaf(texOf(leafT)), 1500], roundT: [RL.trunkGeo('round'), barkM, 1500], dead: [deadG, solid({ color: 0x4a3f35 }, 'dead'), 500], cactus: [cacG, solid({ color: 0x4d6b3a, roughness: 0.75 }, 'cactus'), 500],
      rock: [RL.rockGeo(), solid({ map: texOf(RL.rockTex()), color: 0xa39d92 }, 'rock'), 1600], car: [carG, solid({ color: 0xffffff, roughness: 0.42, metalness: 0.45, envMapIntensity: 1, vertexColors: true }, 'car'), 260] };
    const pool = {}, o3 = new THREE.Object3D(), tint = new THREE.Color();
    Object.keys(POOLS).forEach(k=>{ const [g, m, n] = POOLS[k], im = new THREE.InstancedMesh(g, m, n); for(let q = 0; q < n; q++) im.setColorAt(q, tint.setRGB(1, 1, 1)); im.count = 0; im.frustumCulled = false; im.castShadow = high; im.receiveShadow = high; if(m.userData.depth) im.customDepthMaterial = m.userData.depth; scene.add(im); pool[k] = im; });
    const decor = new Map(); let poolAt = new V3(1e12, 0, 0), poolDirty = true;
    const keep = (ref)=> !V.gone.has(ref);
    function fillPools(){
      const bx = Math.floor(cam.x / SNAP) * SNAP, bz = Math.floor(cam.z / SNAP) * SNAP, cnt = {}; Object.keys(pool).forEach(k=>{ cnt[k] = 0; pool[k].position.set(bx, 0, bz); });
      const put = (k, x, y, z, s, t, c, sy)=>{ const im = pool[k]; if(cnt[k] >= POOLS[k][2]) return; o3.position.set(x - bx, y, z - bz); o3.rotation.set(0, t, 0); o3.scale.set(s, sy || s, s); o3.updateMatrix(); im.setMatrixAt(cnt[k], o3.matrix); im.setColorAt(cnt[k]++, c || tint.setRGB(1, 1, 1)); };
      const R = TREE_R + 14, RR = high ? 420 : 200, near = [...decor.values()].filter(d=> d.D && Math.max(d.x - cam.x, cam.x - d.x - 128, d.z - cam.z, cam.z - d.z - 128) < RR).sort((a, b)=> Math.hypot(a.x + 64 - cam.x, a.z + 64 - cam.z) - Math.hypot(b.x + 64 - cam.x, b.z + 64 - cam.z));
      for(const d of near){
        for(const t of d.D.trees){ const dx = t[0] - cam.x, dz = t[2] - cam.z; if(dx * dx + dz * dz > R * R || !keep(t)) continue; const k = t[5], v = 0.82 + (t[4] * 7 % 1) * 0.3; if(k < 2){ put('pine', t[0], t[1] - 0.15, t[2], t[3], t[4], k ? tint.setRGB(1.35, 1.40, 1.55) : tint.setRGB(v, v, v)); put('pineT', t[0], t[1] - 0.15, t[2], t[3] * 0.62, t[4], null, t[3]); } else if(k === 2){ put('round', t[0], t[1] - 0.1, t[2], t[3], t[4], tint.setRGB(v * 0.82, v * 0.80, v * 0.62)); put('roundT', t[0], t[1] - 0.1, t[2], t[3], t[4]); } else put(k === 3 ? 'dead' : 'cactus', t[0], t[1] - 0.15, t[2], t[3], t[4]); }
        for(const t of d.D.rocks) if(keep(t)) put('rock', t[0], t[1] - 0.15 * t[3], t[2], t[3], t[4]);
        for(const t of d.D.cars) if(keep(t)){ const c = [[0.42, 0.06, 0.05], [0.10, 0.17, 0.34], [0.30, 0.31, 0.32], [0.06, 0.065, 0.07], [0.46, 0.44, 0.40], [0.36, 0.27, 0.05]][t[4] * 6 | 0] || [0.3, 0.3, 0.3]; put('car', t[0], t[1], t[2], 1, t[3], tint.setRGB(Math.pow(c[0], 0.45), Math.pow(c[1], 0.45), Math.pow(c[2], 0.45))); }
      }
      Object.keys(pool).forEach(k=>{ const im = pool[k]; im.count = cnt[k]; im.visible = cnt[k] > 0; im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; }); V.stats.trees = cnt.pine + cnt.round + cnt.dead + cnt.cactus; poolAt.copy(cam); poolDirty = false;
    }
    // ---- further off: pictures of the same trees, taken once, on two crossed cards
    const thinG = once(cyl(0.24, 0.20, 2.6, 0, 0, 0));
    const shotM = (()=>{ // [pine, snowy pine, round, dead, cactus] side by side
      const w = 128, h = 256, top = new THREE.OrthographicCamera(-3.5, 3.5, 3.5, -3.5, 0.1, 60); top.position.set(0, 40, 0); top.up.set(0, 0, -1); top.lookAt(0, 0, 0); const rt = once(new THREE.WebGLRenderTarget(w * 5, h + w, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true })), sc = new THREE.Scene(), c = new THREE.OrthographicCamera(-3.5, 3.5, 6.2, -6.2, 0.1, 60), aim = (e)=>{ c.position.set(0, 6 + Math.sin(e) * 24, Math.cos(e) * 24); c.lookAt(0, 6, 0); }; aim(0);
      const col = new THREE.Color(), oldT = renderer.getRenderTarget(), oldA = renderer.getClearAlpha(), oldS = renderer.shadowMap.enabled; renderer.getClearColor(col); renderer.setRenderTarget(rt); renderer.setClearColor(0x1c2414, 0); renderer.clear(); renderer.shadowMap.enabled = false; sc.add(new THREE.HemisphereLight(0xffffff, 0x777777, 0.95)); const dl = new THREE.DirectionalLight(0xffffff, 0.35); dl.position.set(0.4, 1, 0.8); sc.add(dl);
      const L = (m, c)=> new THREE.MeshBasicMaterial({ map: m || null, color: c || 0xffffff, alphaTest: m ? 0.5 : 0, side: THREE.DoubleSide });
      const sets = [[[firG, L(pineT)], [thinG, L(texOf(RL.barkTex()), 0x7a6e64)]], [[firG, L(pineT, 0xffffff)], [thinG, L(texOf(RL.barkTex()), 0x7a6e64)]], [[RL.roundTreeGeo(), L(texOf(leafT), 0xb4b088)], [RL.trunkGeo('round'), L(texOf(RL.barkTex()))]], [[deadG, L(null, 0x4a3f35)]], [[cacG, L(null, 0x4d6b3a)]]];
      const ac = renderer.autoClear; renderer.autoClear = false; sets.forEach((s, n)=>{ const g = new THREE.Group(); s.forEach(([geo, m])=>{ if(n === 1) m.color.setRGB(1.35, 1.4, 1.55); g.add(new THREE.Mesh(geo, m)); }); sc.add(g); aim(n < 2 ? 0.52 : 0.08); rt.viewport.set(n * w, 0, w, h); rt.scissor.set(n * w, 0, w, h); rt.scissorTest = true; renderer.setRenderTarget(rt); renderer.render(sc, c); rt.viewport.set(n * w, h, w, w); rt.scissor.set(n * w, h, w, w); renderer.setRenderTarget(rt); renderer.render(sc, top); sc.remove(g); s.forEach(([, m])=> m.dispose()); });
      rt.viewport.set(0, 0, w * 5, h + w); rt.scissorTest = false; renderer.autoClear = ac; renderer.setRenderTarget(oldT); renderer.setClearColor(col, oldA); renderer.shadowMap.enabled = oldS;
      return once(Y.patch(new THREE.MeshStandardMaterial({ map: rt.texture, alphaTest: 0.34, side: THREE.DoubleSide, roughness: 0.95, metalness: 0, envMapIntensity: 0.35 }), { extra: { uTR }, key: 'card', normal: 'normal = normalize(vNormal);', vpars: vG + '\nattribute vec4 a0; attribute vec2 a1; varying float vTen, a1v;', fpars: 'varying float vTen, a1v;',
        vert: `vUv = vec2((uv.x + a1.y) / 5.0, uv.y); vec3 iP = (modelMatrix * vec4(a0.xyz, 1.0)).xyz; float iD = distance(iP.xz, cameraPosition.xz); float cs = cos(a1.x), sn = sin(a1.x), ten = step(0.667, uv.y), up = smoothstep(0.30, 0.62, (cameraPosition.y - iP.y) / max(1.0, iD)); vTen = ten; a1v = a1.x; transformed = (ten > 0.5 ? up : 1.0) * vec3(position.x * cs - position.z * sn, position.y, position.x * sn + position.z * cs) * a0.w * step(uTR, iD) * (1.0 - smoothstep(${(TREE_FAR * 0.86).toFixed(1)}, ${TREE_FAR.toFixed(1)}, iD)) + a0.xyz;`, frag: '{ float a = diffuseColor.a; vec3 q = texture2D(map, vUv).rgb; diffuseColor.rgb = pow(min(q / max(a, 0.05), vec3(0.62)), vec3(2.2)) * (vTen > 0.5 ? 0.30 : 0.13 + 0.36 * min(1.0, vUv.y * 1.5)) * (0.75 + 0.5 * fract(a1v * 7.0)); } if(vUv.x < 0.6) ' + THICK(640, 384) })); })();
    const cardG = (()=>{ const q = (r)=>{ const g = new THREE.PlaneGeometry(7, 12.4); g.translate(0, 6.0, 0); g.rotateY(r); return g; }, side = merge([q(0.3), q(1.87)]), P = [], U = [], I = [];
      // …and over them a tent with the picture from above on it, so they're trees from a drop pod too
      const N = 7; for(let k = 0; k < N; k++){ const p = (a, r, y)=>{ P.push(Math.cos(a) * r, y, Math.sin(a) * r); U.push(0.5 + Math.cos(a) * r / 7, 0.5 - Math.sin(a) * r / 7); }, a = k / N * 6.2832, b = (k + 1) / N * 6.2832; p(0, 0, 9.2); p(b, 3.4, 2.9); p(a, 3.4, 2.9); }
      const sp = side.attributes.position, su = side.attributes.uv, ix = side.index, vs = (n)=> ix ? ix.getX(n) : n, cnt = ix ? ix.count : sp.count, pos = [], uv = [], nor = []; for(let n = 0; n < cnt; n++){ const v = vs(n); pos.push(sp.getX(v), sp.getY(v), sp.getZ(v)); uv.push(su.getX(v), su.getY(v) * 2 / 3); nor.push(0, 1, 0); } for(let n = 0; n < P.length / 3; n++){ pos.push(P[n * 3], P[n * 3 + 1], P[n * 3 + 2]); uv.push(U[n * 2], 2 / 3 + U[n * 2 + 1] / 3); const l = Math.hypot(P[n * 3], 3.2, P[n * 3 + 2]); nor.push(P[n * 3] / l * 0.6, 1, P[n * 3 + 2] / l * 0.6); }
      const g = once(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g; })();
    function cards(d){
      const t = d.D.trees; if(!t.length) return; const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', cardG.attributes.position); g.setAttribute('normal', cardG.attributes.normal); g.setAttribute('uv', cardG.attributes.uv);
      const a = new Float32Array(t.length * 4), b = new Float32Array(t.length * 2); let lo = 1e9, hi = -1e9; t.forEach((q, n)=>{ a.set([q[0] - d.x, q[1] - 0.2, q[2] - d.z, q[3]], n * 4); b.set([q[4], q[5]], n * 2); lo = Math.min(lo, q[1]); hi = Math.max(hi, q[1] + 16); }); g.setAttribute('a0', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('a1', new THREE.InstancedBufferAttribute(b, 2)); g.instanceCount = t.length; g.boundingSphere = new THREE.Sphere(new V3(64, (lo + hi) / 2, 64), Math.hypot(92, (hi - lo) / 2));
      const m = new THREE.Mesh(g, shotM); m.position.set(d.x, 0, d.z); m.matrixAutoUpdate = false; m.updateMatrix(); d.m = m; scene.add(m);
    }
    function streamDecor(){
      const D = 128, R = TREE_FAR, i0 = Math.floor((cam.x - R) / D), i1 = Math.floor((cam.x + R) / D), k0 = Math.floor((cam.z - R) / D), k1 = Math.floor((cam.z + R) / D);
      // (from high up only the painted trees matter; they come as you come down)
      if(cam.y - V.gy < 2200) for(let i = i0; i <= i1; i++) for(let k = k0; k <= k1; k++){
        const x = i * D, z = k * D, d = Math.hypot(Math.max(x - cam.x, 0, cam.x - x - D), Math.max(z - cam.z, 0, cam.z - z - D)); if(d > R) continue; const key = 'd' + i + ':' + k; let c = decor.get(key); if(!c) decor.set(key, c = { key, x, z, D: null, m: null }); c.use = tick;
        if(!c.D) wants.push({ key, pr: 1.2 + d / 90, msg: { k: 'decor', i, j: k }, cb: (r)=>{ if(decor.get(key) !== c) return; G.putDecor(r.D); c.D = G.decor(i, k); cards(c); if(d < 460) poolDirty = true; } });
        else if(c.m) c.m.layers.mask = 1;
      }
      if(tick % 12 === 0) for(const c of decor.values()) if(tick - c.use > 30){ if(c.m){ scene.remove(c.m); c.m.geometry.dispose(); } decor.delete(c.key); }
      if(poolDirty || Math.hypot(cam.x - poolAt.x, cam.z - poolAt.z) > 12) fillPools();
    }
    V.objectGone = (ref)=>{ V.gone.add(ref); poolDirty = true; const d = [...decor.values()].find(c=> c.D && c.D.trees.indexOf(ref) >= 0); if(d && d.m){ const n = d.D.trees.indexOf(ref), a = d.m.geometry.attributes.a0; a.setW(n, 0); a.needsUpdate = true; } };

    // ------------------------------------------------------------------ grass
    // a tuft: a dozen bent blades, each three thin triangles (no picture needed)
    const tuftG = once((()=>{ const r = G.rng(7), P = [], U2 = [], B = high ? 12 : 8; for(let b = 0; b < B; b++){ const a = r() * 6.283, d = Math.sqrt(r()) * 0.30, x = Math.cos(a) * d, z = Math.sin(a) * d, f = r() * 6.283, h = 0.24 + r() * 0.34, w = 0.010 + r() * 0.010, be = (0.10 + r() * 0.28) * h, cx = Math.cos(f), cz = Math.sin(f), v = (t, s)=>{ const k = w * (1 - t * 0.55) * s; P.push(x + cz * k + cx * be * t * t, h * t, z - cx * k + cz * be * t * t); U2.push(b / B, t); }; v(0, -1); v(0, 1); v(0.55, -1); v(0.55, -1); v(0, 1); v(0.55, 1); v(0.55, -1); v(0.55, 1); v(1, 0); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((q, n)=> n % 3 === 1 ? 1 : 0), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U2, 2)); return g; })());
    const grassM = once(Y.patch(new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.75, metalness: 0, envMapIntensity: 0.5 }), { linear: true, key: 'grass', vpars: vG.replace('uniform float uTR;', '') + '\nattribute vec4 a0; attribute vec2 a1; varying vec2 vSh; varying vec2 vT;',
      vert: `vec3 iP = (modelMatrix * vec4(a0.xyz, 1.0)).xyz; float iD = distance(iP, cameraPosition), cs = cos(a1.x), sn = sin(a1.x), sk = a0.w * (1.0 - smoothstep(${(GRASS_R * 0.55).toFixed(1)}, ${GRASS_R.toFixed(1)}, iD)); float sw = (sin(uTime * 1.7 + iP.x * 0.21 + iP.z * 0.17) * 0.6 + sin(uTime * 3.7 + iP.x * 0.7 + uv.x * 9.0) * 0.25) * (1.0 + bgWet(iP.xz) * 1.8); vec3 q = position; q.xz *= 1.0 + iD * 0.045; transformed = vec3(q.x * cs - q.z * sn, q.y, q.x * sn + q.z * cs) * sk; transformed.x += sw * 0.13 * uv.y * uv.y * sk; transformed.z += sw * 0.08 * uv.y * uv.y * sk; transformed += a0.xyz; vSh = vec2(fract(a1.y * 0.5) * 2.0, step(1.5, a1.y)); vT = uv;`,
      fpars: 'varying vec2 vSh; varying vec2 vT;', frag: 'vec4 gN = texture2D(uNoise, vBP.xz / 64.0); diffuseColor.rgb = mix(vec3(0.020, 0.042, 0.010), mix(vec3(0.095, 0.150, 0.030), vec3(0.190, 0.185, 0.060), clamp(vSh.x * 0.55 + gN.r * 0.6 - 0.2 + fract(vT.x * 7.0) * 0.25, 0.0, 1.0)), vT.y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.155, 0.075) * (0.25 + vT.y), vSh.y * 0.85);', light: 'reflectedLight.directDiffuse += diffuseColor.rgb * uSunC * pow(max(dot(normalize(vBP - cameraPosition), uSun), 0.0), 3.0) * uDay * 1.1 * bSh * vT.y;' }));
    const tufts = new Map();
    function streamGrass(){
      if(cam.y - V.gy < 60) for(let i = Math.floor((cam.x - GRASS_R) / 32); i <= Math.floor((cam.x + GRASS_R) / 32); i++) for(let k = Math.floor((cam.z - GRASS_R) / 32); k <= Math.floor((cam.z + GRASS_R) / 32); k++){
        const x = i * 32, z = k * 32, d = Math.hypot(Math.max(x - cam.x, 0, cam.x - x - 32), Math.max(z - cam.z, 0, cam.z - z - 32)); if(d > GRASS_R) continue; const key = 'g' + i + ':' + k; let c = tufts.get(key); if(!c) tufts.set(key, c = { key, x, z, m: null, got: false }); c.use = tick;
        if(!c.got) wants.push({ key, pr: 0.6 + d / 40, msg: { k: 'grass', i, j: k, d: high ? 5.2 : 2.6 }, cb: (r)=>{ if(tufts.get(key) !== c || c.got) return; c.got = true; if(!r.n) return; const g = new THREE.InstancedBufferGeometry(); ['position', 'normal', 'uv'].forEach(a=> g.setAttribute(a, tuftG.attributes[a])); const ib = new THREE.InstancedInterleavedBuffer(r.a, 6); g.setAttribute('a0', new THREE.InterleavedBufferAttribute(ib, 4, 0)); g.setAttribute('a1', new THREE.InterleavedBufferAttribute(ib, 2, 4)); g.instanceCount = r.n; g.boundingSphere = new THREE.Sphere(new V3(16, r.a[1], 16), 34); const m = new THREE.Mesh(g, grassM); m.position.set(x, 0, z); m.matrixAutoUpdate = false; m.updateMatrix(); m.receiveShadow = high; c.m = m; scene.add(m); } });
      }
      for(const c of tufts.values()) if(tick - c.use > 14){ if(c.m){ scene.remove(c.m); c.m.geometry.dispose(); } tufts.delete(c.key); }
    }

    // ------------------------------------------------------------------ boxes that look like things: city buildings, containers, walls, crates, houses far away
    const boxG = once((()=>{ const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); return g; })());
    const BOX_V = 'attribute vec2 st; varying vec3 vL, vSz, vFn; varying vec2 vSt;', BOX_VM = 'vSz = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vL = position * vSz; vFn = normal; vSt = st;', BOX_F = 'varying vec3 vL, vSz, vFn; varying vec2 vSt; float bgH2(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }';
    const cityM = once(Y.patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0, envMapIntensity: 0.9 }), { linear: true, key: 'city', vpars: BOX_V, vert: BOX_VM, fpars: BOX_F + ' float cRo, cMe; vec3 cEm;',
      frag: `vec3 fn = abs(vFn); vec2 fu = fn.x > 0.5 ? vec2(vL.z + vSz.z * 0.5, vL.y) : vec2(vL.x + vSz.x * 0.5, vL.y); float fw = fn.x > 0.5 ? vSz.z : vSz.x; cRo = 0.85; cMe = 0.0; cEm = vec3(0.0); float sd = vSt.y; vec4 gr = texture2D(uNoise, vBP.xz / 32.0 + vBP.y / 64.0);
        vec3 wall = vSt.x < 0.5 ? mix(vec3(0.10, 0.12, 0.14), vec3(0.22, 0.23, 0.24), fract(sd * 7.0)) : vSt.x < 1.5 ? mix(vec3(0.24, 0.225, 0.205), vec3(0.38, 0.345, 0.29), fract(sd * 5.0)) : mix(vec3(0.155, 0.055, 0.035), vec3(0.23, 0.13, 0.085), fract(sd * 9.0));
        if(fn.y > 0.5){ vec2 e = vec2(vSz.x, vSz.z) * 0.5 - abs(vL.xz); diffuseColor.rgb = mix(vec3(0.17, 0.17, 0.165), vec3(0.24), gr.r) * (0.8 + gr.a * 0.4); if(min(e.x, e.y) < 0.55) diffuseColor.rgb = wall * 0.9; }
        else {
          float cw = vSt.x < 0.5 ? 1.75 : 3.3; float nC = max(1.0, floor(fw / cw)); vec2 c = vec2(fu.x / fw * nC, (fu.y - 2.0) / 4.0), id = floor(c), f = fract(c); vec2 fwd = fwidth(c); float lod = clamp(max(fwd.x, fwd.y) * 1.6 - 0.25, 0.0, 1.0);
          vec4 rc = vSt.x < 0.5 ? vec4(0.045, 0.035, 0.955, 0.86) : vec4(0.20, 0.22, 0.80, 0.80); if(id.y < 0.5) rc = vec4(0.06, 0.02, 0.94, 0.82); vec2 aa = fwd + 0.004;
          float win = smoothstep(rc.x - aa.x, rc.x + aa.x, f.x) * (1.0 - smoothstep(rc.z - aa.x, rc.z + aa.x, f.x)) * smoothstep(rc.y - aa.y, rc.y + aa.y, f.y) * (1.0 - smoothstep(rc.w - aa.y, rc.w + aa.y, f.y)); float av = (rc.z - rc.x) * (rc.w - rc.y); win = mix(win, av, lod); if(fu.y < 2.0) win = 0.0;
          float h = bgH2(id + floor(sd * 997.0) + vFn.xz * 13.0), lit = step(vSt.x < 0.5 ? 0.80 : 0.76, h) * step(uDay, 0.7) * (1.0 - uDay); lit = mix(lit, 0.21 * (1.0 - uDay), lod);
          vec3 gl = mix(vec3(0.016, 0.026, 0.036), vec3(0.03, 0.055, 0.06), fract(sd * 3.0)); float dirt = 0.72 + gr.r * 0.4 - smoothstep(8.0, 0.0, fu.y) * 0.16; if(vSt.x > 1.5){ vec2 b = fu / vec2(0.5, 0.17); b.x += 0.5 * mod(floor(b.y), 2.0); vec2 bf = fract(b); float mo = step(0.05, bf.x) * step(0.10, bf.y); wall *= mix(mix(0.72, 1.0, mo) * (0.82 + 0.36 * bgH2(floor(b))), 0.98, clamp(fwidth(b.y) * 1.4, 0.0, 1.0)); }
          diffuseColor.rgb = mix(wall * dirt, gl, win); cRo = mix(0.82, 0.07 + h * 0.05, win * (1.0 - lod * 0.6)); cMe = win * 0.62; cEm = mix(vec3(1.0, 0.70, 0.36), vec3(0.72, 0.86, 1.0), step(0.80, fract(h * 17.0))) * win * lit * (0.05 + 0.24 * fract(h * 31.0));
        }`, rough: 'roughnessFactor = mix(cRo, cRo * 0.55, bWet);', light: 'totalEmissiveRadiance += cEm;' }));
    cityM.onBeforeCompile = ((f)=> function(sh, r){ f(sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <metalnessmap_fragment>', 'float metalnessFactor = cMe;'); })(cityM.onBeforeCompile);
    const PK = { container: 0, barrier: 1, hesco: 2, crate: 3, mast: 4, wood: 5, brick: 6, metal: 7 };
    const propM = once(Y.patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0, envMapIntensity: 0.8 }), { linear: true, key: 'prop', vpars: BOX_V, vert: BOX_VM, fpars: BOX_F + ' float cRo, cMe; vec3 cEm, cBn;',
      frag: `vec3 fn = abs(vFn); vec2 fu = fn.x > 0.5 ? vec2(vL.z + vSz.z * 0.5, vL.y) : fn.y > 0.5 ? vec2(vL.x + vSz.x * 0.5, vL.z + vSz.z * 0.5) : vec2(vL.x + vSz.x * 0.5, vL.y); vec2 fs = fn.x > 0.5 ? vSz.zy : fn.y > 0.5 ? vSz.xz : vSz.xy; float k = vSt.x, sd = vSt.y; vec4 g1 = texture2D(uNoise, fu / 4.0 + sd), g2 = texture2D(uNoise, fu / 1.0 + sd * 3.0); cRo = 0.8; cMe = 0.0; cEm = vec3(0.0); cBn = vec3(0.0); vec3 tx = fn.x > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0), c;
        if(k < 0.5){ float s = floor(sd * 6.0); c = s < 1.0 ? vec3(0.30, 0.055, 0.03) : s < 2.0 ? vec3(0.03, 0.09, 0.19) : s < 3.0 ? vec3(0.055, 0.13, 0.075) : s < 4.0 ? vec3(0.36, 0.17, 0.03) : s < 5.0 ? vec3(0.22, 0.225, 0.22) : vec3(0.10, 0.11, 0.09); float w = sin(fu.x * 6.2832 / 0.30), fr = step(0.12, fu.x) * step(fu.x, fs.x - 0.12) * step(0.12, fu.y) * step(fu.y, fs.y - 0.12); cBn = tx * -cos(fu.x * 6.2832 / 0.30) * 0.65 * fr; c *= 0.82 + 0.18 * w * fr; float ru = smoothstep(0.56, 0.74, g1.r * 0.6 + g2.g * 0.4); c = mix(c, vec3(0.16, 0.07, 0.03) * (0.6 + g2.r), ru); cRo = mix(0.5, 0.9, ru); cMe = mix(0.35, 0.0, ru); }
        else if(k < 1.5){ c = vec3(0.36, 0.35, 0.33) * (0.62 + g1.r * 0.5 + g2.a * 0.2); float s = step(0.5, fract((fu.x + fu.y) / 0.9)) * step(vSz.y * 0.72, vL.y) * step(0.5, fract(sd * 3.0)); c = mix(c, vec3(0.5, 0.33, 0.02), s * 0.7 * step(0.35, g2.g)); cRo = 0.92; }
        else if(k < 2.5){ if(fn.y > 0.5) c = vec3(0.34, 0.25, 0.155) * (0.7 + g2.r * 0.6); else { vec2 q = abs(fract(fu / 0.10) - 0.5); float wi = smoothstep(0.40, 0.46, max(q.x, q.y)); c = mix(vec3(0.25, 0.20, 0.135) * (0.7 + g1.r * 0.5), vec3(0.14), wi * 0.8 * (1.0 - clamp(fwidth(fu.x) * 9.0, 0.0, 1.0))); float bay = abs(fract(fu.x / 1.05) - 0.5); c *= 0.75 + 0.5 * smoothstep(0.5, 0.36, bay); } cRo = 0.95; }
        else if(k < 3.5){ float p = fract(fu.y / 0.24), fr = 1.0 - step(0.13, fu.x) * step(fu.x, fs.x - 0.13) * step(0.13, fu.y) * step(fu.y, fs.y - 0.13); c = vec3(0.26, 0.155, 0.075) * (0.6 + 0.6 * bgH2(vec2(floor(fu.y / 0.24), sd * 91.0)) * (1.0 - fr) + g2.r * 0.25) * mix(smoothstep(0.0, 0.07, p) * smoothstep(1.0, 0.93, p) * 0.7 + 0.3, 1.15, fr); cRo = 0.85; }
        else if(k < 4.5){ vec2 q = vec2(fu.x / fs.x, fract(fu.y / 1.6)); float e = min(q.x, 1.0 - q.x), x1 = abs(q.x - q.y), x2 = abs(1.0 - q.x - q.y); if(fn.y < 0.5 && e > 0.10 && min(x1, x2) > 0.07 && q.y > 0.05) discard; c = mix(vec3(0.40, 0.05, 0.03), vec3(0.5), step(0.5, fract(vL.y / 8.0))); cRo = 0.6; if(vL.y > vSz.y - 0.7) cEm = vec3(6.0, 0.2, 0.1) * step(0.5, fract(uTime * 0.7 + sd)); }
        else { vec2 q = vec2(fract(fu.x / 6.0), fract(vL.y / 4.5)); float w = step(0.28, q.x) * step(q.x, 0.72) * step(0.33, q.y) * step(q.y, 0.69) * step(fn.y, 0.5) * step(0.4, bgH2(floor(vec2(fu.x / 6.0, vL.y / 4.5)) + sd * 77.0)); c = k < 5.5 ? vec3(0.27, 0.155, 0.075) * (0.7 + 0.4 * step(0.08, fract(fu.y / 0.5))) : k < 6.5 ? vec3(0.27, 0.12, 0.08) : vec3(0.24, 0.27, 0.30); c *= 0.75 + g1.r * 0.45; c = mix(c, vec3(0.012), w); cMe = k > 6.5 ? 0.5 : 0.0; cRo = k > 6.5 ? 0.45 : 0.85; }
        diffuseColor.rgb = c;`, normal: 'normal = normalize(normal + (viewMatrix * vec4(cBn, 0.0)).xyz);', rough: 'roughnessFactor = mix(cRo, cRo * 0.5, bWet);', light: 'totalEmissiveRadiance += cEm;' }));
    propM.onBeforeCompile = ((f)=> function(sh, r){ f(sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <metalnessmap_fragment>', 'float metalnessFactor = cMe;'); })(propM.onBeforeCompile);
    // [x, y, z, w, h, d, style, seed] × n, placed from (x0, z0)
    function boxes(a, n, mat, x0, z0){
      const g = new THREE.BufferGeometry(); g.index = boxG.index; ['position', 'normal', 'uv'].forEach(k=> g.setAttribute(k, boxG.attributes[k])); const st = new Float32Array(n * 2), m = new THREE.InstancedMesh(g, mat, n), e = m.instanceMatrix.array; let lo = 1e9, hi = -1e9, x1 = 1e9, x2 = -1e9, z1 = 1e9, z2 = -1e9;
      for(let q = 0; q < n; q++){ const s = q * 8, t = q * 16; e[t] = a[s + 3]; e[t + 5] = a[s + 4]; e[t + 10] = a[s + 5]; e[t + 12] = a[s]; e[t + 13] = a[s + 1]; e[t + 14] = a[s + 2]; e[t + 15] = 1; st[q * 2] = a[s + 6]; st[q * 2 + 1] = a[s + 7]; lo = Math.min(lo, a[s + 1]); hi = Math.max(hi, a[s + 1] + a[s + 4]); x1 = Math.min(x1, a[s] - a[s + 3] / 2); x2 = Math.max(x2, a[s] + a[s + 3] / 2); z1 = Math.min(z1, a[s + 2] - a[s + 5] / 2); z2 = Math.max(z2, a[s + 2] + a[s + 5] / 2); }
      g.setAttribute('st', new THREE.InstancedBufferAttribute(st, 2)); g.boundingSphere = new THREE.Sphere(new V3((x1 + x2) / 2, (lo + hi) / 2, (z1 + z2) / 2), Math.hypot(x2 - x1, hi - lo, z2 - z1) / 2);
      m.position.set(x0, 0, z0); m.matrixAutoUpdate = false; m.updateMatrix(); m.castShadow = high; m.receiveShadow = true; scene.add(m); return m;
    }
    const blocks = new Map();
    function streamCity(){
      const S = 1024, seen = tick; for(let ci = Math.floor((cam.x - CITY_R) / G.CITY_CELL); ci <= Math.floor((cam.x + CITY_R) / G.CITY_CELL); ci++) for(let ck = Math.floor((cam.z - CITY_R) / G.CITY_CELL); ck <= Math.floor((cam.z + CITY_R) / G.CITY_CELL); ck++){
        const c = G.city(ci, ck); if(!c) continue; const R = c.R * 1.15; if(Math.hypot(c.x - cam.x, c.z - cam.z) - R > CITY_R) continue;
        for(let i = Math.floor(Math.max(c.x - R, cam.x - CITY_R) / S); i <= Math.floor(Math.min(c.x + R, cam.x + CITY_R) / S); i++) for(let k = Math.floor(Math.max(c.z - R, cam.z - CITY_R) / S); k <= Math.floor(Math.min(c.z + R, cam.z + CITY_R) / S); k++){
          const x = i * S, z = k * S, d = Math.hypot(Math.max(x - cam.x, 0, cam.x - x - S), Math.max(z - cam.z, 0, cam.z - z - S)); if(d > CITY_R) continue; const key = 'b' + i + ':' + k; let b = blocks.get(key); if(!b) blocks.set(key, b = { key, m: null, got: false }); b.use = seen;
          if(!b.got) wants.push({ key, pr: 0.8 + d / 1500, msg: { k: 'bld', i, j: k }, cb: (r)=>{ if(blocks.get(key) !== b || b.got) return; b.got = true; if(r.n) b.m = boxes(r.a, r.n, cityM, x, z); } }); else if(b.m) b.m.layers.mask = (d < NEAR_FAR ? 1 : 0) | (d + S * 1.42 > SPLIT ? 2 : 0);
        }
      }
      if(tick % 12 === 0) for(const b of blocks.values()) if(tick - b.use > 30){ if(b.m){ scene.remove(b.m); b.m.geometry.dispose(); } blocks.delete(b.key); }
    }
    // ---- places: cover and tanks, and their houses — as plain boxes until you're close, then as build pieces you can go in (o.onPlace)
    const tankG = once(new THREE.CylinderGeometry(1, 1, 1, 26)); tankG.translate(0, 0.5, 0); const tankM = solid({ color: 0xc9c7c0, roughness: 0.5, metalness: 0.35, envMapIntensity: 0.9 }, 'tank', 'diffuseColor.rgb *= 0.55 + texture2D(uNoise, vBP.xy / 16.0).r * 0.6;'); const places = new Map(); let placeQ = [];
    tankM.onBeforeCompile = ((f)=> function(sh, r){ f(sh, r); sh.vertexShader = sh.vertexShader.replace('* step(iD, uTR)', '').replace('transformed *= step(iD, uTR);', ''); })(tankM.onBeforeCompile);
    function streamPlaces(){
      placeQ = placeQ.filter(p=> places.get(p.key) && !p.box);
      for(const p of G.poisNear(cam.x, cam.z, POI_R)){ let q = places.get(p.key); if(!q){ places.set(p.key, q = { key: p.key, p, box: null }); placeQ.push(q); } q.use = tick; q.d = Math.hypot(p.x - cam.x, p.z - cam.z, Math.max(0, cam.y - p.y - 60));
        if(q.box){ const on = q.d < PIECE_R + p.R && (V.settled !== false); if(on && !q.on){ q.on = true; q.box.count = q.n1; if(o.onPlace) o.onPlace(p, true); } else if(q.on && q.d > PIECE_R + p.R + 90){ q.on = false; q.box.count = q.n; if(o.onPlace) o.onPlace(p, false); } } }
      placeQ.sort((a, b)=> a.d - b.d);
      if(tick % 6 === 0) for(const q of places.values()) if(tick - q.use > 30){ if(q.on && o.onPlace) o.onPlace(q.p, false); if(q.box){ scene.remove(q.box); q.box.geometry.dispose(); } if(q.tk) scene.remove(q.tk); places.delete(q.key); }
    }
    function buildPlace(){
      const q = placeQ.shift(); if(!q || !places.has(q.key)) return; const p = q.p, L = G.layout(p), a = []; L.props.forEach(b=> a.push(b.x - p.x, b.y - 0.05, b.z - p.z, b.w, b.h, b.d, PK[b.k], b.c)); q.n1 = a.length / 8; L.homes.forEach((b, n)=> a.push(b.x - p.x, b.y - 0.1, b.z - p.z, b.w, b.h + 0.1, b.d, PK[b.mat], (n * 0.37) % 1)); q.n = a.length / 8;
      q.box = boxes(a, q.n, propM, p.x, p.z);
      if(L.tanks.length){ q.tk = new THREE.InstancedMesh(tankG, tankM, L.tanks.length); L.tanks.forEach((t, n)=>{ o3.position.set(t.x - p.x, t.y - 0.1, t.z - p.z); o3.rotation.set(0, 0, 0); o3.scale.set(t.r, t.h, t.r); o3.updateMatrix(); q.tk.setMatrixAt(n, o3.matrix); }); q.tk.position.set(p.x, 0, p.z); q.tk.castShadow = high; q.tk.receiveShadow = true; q.tk.frustumCulled = false; scene.add(q.tk); }
    }

    // ------------------------------------------------------------------ every frame
    // p: where the camera is in the world (64-bit); vel: how it's moving
    let acc = 1; const last = new V3(1e12, 0, 0);
    V.update = function(dt, p, vel){
      cam.copy(p); V.ox = Math.round(p.x / SNAP) * SNAP; V.oz = Math.round(p.z / SNAP) * SNAP;
      sea.position.set(Math.round(p.x / 64) * 64, G.SEA, Math.round(p.z / 64) * 64);
      acc += dt; const moved = last.distanceTo(cam);
      if(acc > 0.085 || moved > 30){
        acc = 0; tick++; last.copy(cam); ahead.copy(cam); if(vel) ahead.addScaledVector(vel, 1.1); V.gy = G.heightQ(cam.x, cam.z); wants = []; if(moved > 4000) placeQ = [];
        streamGround(); streamDecor(); streamGrass(); streamCity(); streamPlaces();
        for(let n = extra.length - 1; n >= 0; n--){ const j = extra[n]; if(inFlight.has(j.key)) continue; wants.push(j); }
        wants = wants.filter(j=> !inFlight.has(j.key)).sort((a, b)=> a.pr - b.pr); V.stats.pending = wants.length + flying.size; V.groundLeft = wants.reduce((a, j)=> a + (j.msg.k === 'node' && j.pr < 6 ? 1 : 0), 0) + [...flying.values()].reduce((a, j)=> a + (j.msg.k === 'node' ? 1 : 0), 0); V.stats.tiles = nodes.size + decor.size + blocks.size + tufts.size;
        pump();
      }
      // put what has arrived into the world: a few milliseconds' worth a frame, so it never stutters
      const t0 = performance.now(), lim = V.ready ? (high ? 3.5 : 2.5) : 30; while(done.length && performance.now() - t0 < lim){ const [j, r] = done.shift(); const x = extra.indexOf(j); if(x >= 0) extra.splice(x, 1); j.cb(r); }
      if(placeQ.length && performance.now() - t0 < lim) buildPlace();
      if(!V.ready && V.tex && V.holes === 0 && V.groundLeft === 0 && !done.length){ V.ready = true; if(o.onReady) o.onReady(); }
      V.stats.streamMs = performance.now() - t0;
    };
    // the picture: far first, then near, round the floating origin. cam3 has its true place in the world; it gets it back after
    V.render = function(cam3){
      const px = cam3.position.x, pz = cam3.position.z, nr = cam3.near, fr = cam3.far, mask = cam3.layers.mask, ac = renderer.autoClear, sa = renderer.shadowMap.autoUpdate;
      scene.position.set(-V.ox, 0, -V.oz); cam3.position.x = px - V.ox; cam3.position.z = pz - V.oz; renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; renderer.clear();
      cam3.near = SPLIT; cam3.far = 420000; cam3.updateProjectionMatrix(); cam3.layers.set(FAR); renderer.render(scene, cam3); const i1 = renderer.info.render, c1 = i1.calls, t1 = i1.triangles;
      renderer.clearDepth(); cam3.near = V.near || 0.12; cam3.far = NEAR_FAR + 200; cam3.updateProjectionMatrix(); cam3.layers.set(0); renderer.shadowMap.needsUpdate = high; scene.autoUpdate = false; renderer.render(scene, cam3); scene.autoUpdate = true; V.stats.calls = c1 + i1.calls; V.stats.tris = t1 + i1.triangles;
      renderer.autoClear = ac; renderer.shadowMap.autoUpdate = sa; scene.position.set(0, 0, 0); scene.updateMatrix(); scene.matrixWorld.identity(); cam3.position.x = px; cam3.position.z = pz; cam3.near = nr; cam3.far = fr; cam3.layers.mask = mask; cam3.updateProjectionMatrix(); cam3.updateMatrixWorld(true); cam3.matrixWorldInverse.copy(cam3.matrixWorld).invert();
    };
    V.jump = ()=>{ V.ready = false; if(V.sky) V.sky.jump = true; };   // (somewhere else entirely)
    V.dispose = ()=>{ dead = true; workers.forEach(w=> w.terminate()); nodes.forEach(n=>{ if(n.m) n.m.geometry.dispose(); }); [decor, tufts, blocks].forEach(M=> M.forEach(c=>{ if(c.m) c.m.geometry.dispose(); })); places.forEach(q=>{ if(q.box) q.box.geometry.dispose(); }); disposables.forEach(d=> d.dispose()); };
    V._ = { nodes, decor, places, blocks, pool, wants: ()=> wants, shown: ()=> shown };
    return V;
  };
})();
