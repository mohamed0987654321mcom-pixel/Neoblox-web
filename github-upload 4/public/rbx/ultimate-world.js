// rbx/ultimate-world.js — Lobby Avenue Ultimate, the place itself: a golden-hour sky, a real
// ocean (rolling waves, sky reflections, sun glints, turquoise lagoons and surf at every beach),
// the hub island (Avenue Island) with its plaza, shops, boat pier and seaplane pier, and one
// island per game, each with a glowing portal, a sign, a picture of the game and its own dock.
// It also knows the ground under your feet: land, beach, shallow water you wade in, deep water
// you swim in, and piers. rbx/ultimate.js runs the Storm event, boats, flights, directions and
// the HUD on top of this.
'use strict';
(function(){
  const NU = window.NeoUltimate = window.NeoUltimate || {};
  const W = NU.World = {};
  const V3 = THREE.Vector3;
  const TAU = Math.PI * 2;
  W.WATER_Y = 0;          // sea level
  W.TOP = 1.0;            // island tops, piers and plazas
  W.SWIM_FEET = -1.25;    // where your feet float while swimming (head above the water)
  W.SLOTS = 12;           // game islands sit on a ring of 12 places around the hub
  W.RING = 165;
  const low = ()=> (typeof isTouchDevice === 'function' && isTouchDevice());
  const rand = (seed)=>{ let t = seed >>> 0 || 1; return ()=>{ t = (t * 16807) % 2147483647; return t / 2147483647; }; };

  // ------------------------------------------------------------------ waves (shader + here)
  // [dir x, dir z, height, wavelength, phase] — boats and swimmers ride exactly these
  const WAVES = [[0.8, 0.6, 0.16, 46, 0], [-0.4, 0.92, 0.11, 31, 1.3], [0.97, -0.25, 0.07, 22, 2.1], [0.2, -0.98, 0.06, 63, 0.7]]
    .map(([x, z, a, len, ph])=>{ const l = Math.hypot(x, z), k = TAU / len; return { x: x/l, z: z/l, a, k, w: Math.sqrt(9.8 * k) * 0.55, ph }; });

  // ------------------------------------------------------------------ islands
  // shape: radius wobbles with three harmonics; height comes from a radial profile (fraction of
  // the local radius → height), the same numbers the island mesh is built from
  const PF = [0, 0.82, 0.9, 1.0, 1.08, 1.25, 1.6];
  const PH = (top)=> [top, top, top - 0.35, 0.12, -0.6, -2.6, -6];
  const RINGS = [0, 0.15, 0.3, 0.45, 0.6, 0.72, 0.82, 0.86, 0.9, 0.95, 1.0, 1.04, 1.08, 1.16, 1.25, 1.4, 1.6];
  W.islands = [];   // [0] is the hub
  W.platforms = []; // piers: { cx, cz, ux, uz, hl, hw, y }
  function makeIsland(o){
    const r = rand(o.seed || 7);
    return Object.assign({ top: W.TOP, h: [0.05 + r()*0.04, r()*TAU, 0.03 + r()*0.03, r()*TAU, 0.015 + r()*0.015, r()*TAU] }, o);
  }
  function edgeR(is, th){ const h = is.h; return is.r * (1 + h[0]*Math.sin(3*th + h[1]) + h[2]*Math.sin(5*th + h[3]) + h[4]*Math.sin(9*th + h[5])); }
  W.edgeR = edgeR;
  function fOf(is, x, z){ const dx = x - is.x, dz = z - is.z; return Math.hypot(dx, dz) / edgeR(is, Math.atan2(dz, dx)); }
  W.fOf = fOf;
  function profile(top, f){
    const H = PH(top);
    if(f >= PF[PF.length - 1]) return -Infinity;
    for(let i = 1; i < PF.length; i++) if(f <= PF[i]){ const t = (f - PF[i-1]) / (PF[i] - PF[i-1]); return H[i-1] + (H[i] - H[i-1]) * t; }
    return -Infinity;
  }
  function onPier(x, z){
    let y = -Infinity;
    for(const p of W.platforms){
      const dx = x - p.cx, dz = z - p.cz, a = dx*p.ux + dz*p.uz, b = -dx*p.uz + dz*p.ux;
      if(Math.abs(a) <= p.hl && Math.abs(b) <= p.hw) y = Math.max(y, p.y);
    }
    return y;
  }
  // the height of the ground (or sea floor) here, -Infinity out in the open ocean
  W.groundAt = function(x, z){
    let g = -Infinity;
    for(const is of W.islands){
      const dx = x - is.x, dz = z - is.z;
      if(dx*dx + dz*dz > (is.r * 1.9) * (is.r * 1.9)) continue;
      g = Math.max(g, profile(is.top, fOf(is, x, z)));
    }
    return Math.max(g, onPier(x, z));
  };
  // how calm the sea is here: still at the beach, full waves out at sea
  function calmAt(x, z){
    let m = 99;
    for(const is of W.islands){ const dx = x - is.x, dz = z - is.z; if(dx*dx + dz*dz < (is.r*2.2)*(is.r*2.2)) m = Math.min(m, fOf(is, x, z)); }
    const t = Math.min(1, Math.max(0, (m - 1.0) / 0.7));
    return t * t * (3 - 2*t);
  }
  W.waveAt = function(x, z, t){
    const c = calmAt(x, z);
    let y = 0, gx = 0, gz = 0;
    for(const w of WAVES){ const ph = w.k * (w.x*x + w.z*z) - w.w*t + w.ph; y += w.a * Math.sin(ph); const d = w.a * w.k * Math.cos(ph); gx += d * w.x; gz += d * w.z; }
    return { y: W.WATER_Y + y*c, gx: gx*c, gz: gz*c };
  };
  // where your feet go: on the ground, wading in the shallows, or floating while you swim
  W.feet = function(x, z, t){
    const g = W.groundAt(x, z);
    if(g >= W.SWIM_FEET + 0.05) return { y: g, swim: false, wet: g < W.WATER_Y - 0.2 };
    return { y: W.waveAt(x, z, t).y + W.SWIM_FEET, swim: true, wet: true };
  };
  W.canGo = (x, z)=> Math.hypot(x, z) < W.RING + 260;
  // boats need real water under them and stay off piers
  W.boatBlocked = function(x, z){ if(!W.canGo(x, z)) return true; if(onPier(x, z) > -Infinity) return true; return W.groundAt(x, z) > -0.7; };
  W.islandAt = function(x, z){ let best = null, bf = 1.35; for(const is of W.islands){ const f = fOf(is, x, z); if(f < bf){ bf = f; best = is; } } return best; };
  // a spot in the water just off an island, toward a direction
  W.shoreOut = function(is, th, f){ const rr = edgeR(is, th) * (f || 1.18); return { x: is.x + Math.cos(th)*rr, z: is.z + Math.sin(th)*rr }; };
  // a spot on the beach top of an island, toward a direction
  W.landIn = function(is, th){ const rr = edgeR(is, th) * 0.8; return { x: is.x + Math.cos(th)*rr, z: is.z + Math.sin(th)*rr }; };

  // ------------------------------------------------------------------ textures (made here, no downloads)
  // tileable: sums of sines with whole-number frequencies wrap seamlessly
  function waterTexture(){
    const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
    const x = c.getContext('2d'), img = x.createImageData(N, N);
    const r = rand(42), comps = [], foamC = [];
    for(let i = 0; i < 26; i++){ const fx = Math.round((r()*2 - 1) * (2 + i*0.5)), fy = Math.round((r()*2 - 1) * (2 + i*0.5)); comps.push([fx || 1, fy, 1 / (1 + i*0.35), r()*TAU]); }
    for(let i = 0; i < 14; i++){ const fx = Math.round((r()*2 - 1) * (3 + i)), fy = Math.round((r()*2 - 1) * (3 + i)); foamC.push([fx, fy || 1, 1 / (1 + i*0.5), r()*TAU]); }
    const hgt = new Float32Array(N*N), fm = new Float32Array(N*N);
    for(let j = 0; j < N; j++) for(let i = 0; i < N; i++){
      let h = 0, f = 0;
      for(const [a, b, amp, ph] of comps) h += amp * Math.sin(TAU*(a*i + b*j)/N + ph);
      for(const [a, b, amp, ph] of foamC) f += amp * Math.sin(TAU*(a*i + b*j)/N + ph);
      hgt[j*N + i] = h; fm[j*N + i] = f;
    }
    let fmin = Infinity, fmax = -Infinity; for(const v of fm){ fmin = Math.min(fmin, v); fmax = Math.max(fmax, v); }
    for(let j = 0; j < N; j++) for(let i = 0; i < N; i++){
      const h = (a, b)=> hgt[((b + N) % N)*N + ((a + N) % N)];
      let nx = -(h(i+1, j) - h(i-1, j)), ny = -(h(i, j+1) - h(i, j-1)), nz = 1.6;
      const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const k = (j*N + i)*4;
      img.data[k] = (nx*0.5 + 0.5)*255; img.data[k+1] = (ny*0.5 + 0.5)*255; img.data[k+2] = (nz*0.5 + 0.5)*255;
      img.data[k+3] = (fm[j*N + i] - fmin) / (fmax - fmin) * 255;
    }
    x.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    return t;
  }
  // soft tileable value noise (clouds, grass)
  function noiseCanvas(N, octaves, seed, paint){
    const c = document.createElement('canvas'); c.width = c.height = N;
    const x = c.getContext('2d'), img = x.createImageData(N, N), r = rand(seed);
    const layers = [];
    for(let o = 0; o < octaves; o++){ const g = 4 << o, v = new Float32Array(g*g); for(let i = 0; i < v.length; i++) v[i] = r(); layers.push({ g, v, a: 1 / (1 << o) }); }
    const sm = (t)=> t*t*(3 - 2*t);
    for(let j = 0; j < N; j++) for(let i = 0; i < N; i++){
      let s = 0, tot = 0;
      for(const L of layers){
        const fx = i / N * L.g, fy = j / N * L.g, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = sm(fx - x0), ty = sm(fy - y0);
        const at = (a, b)=> L.v[((b % L.g + L.g) % L.g)*L.g + ((a % L.g + L.g) % L.g)];
        s += L.a * ((at(x0, y0)*(1-tx) + at(x0+1, y0)*tx)*(1-ty) + (at(x0, y0+1)*(1-tx) + at(x0+1, y0+1)*tx)*ty); tot += L.a;
      }
      paint(img.data, (j*N + i)*4, s / tot);
    }
    x.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  function leafTexture(){
    const c = document.createElement('canvas'); c.width = 128; c.height = 512;
    const x = c.getContext('2d');
    x.strokeStyle = '#5b7a2a'; x.lineWidth = 6; x.beginPath(); x.moveTo(64, 0); x.lineTo(64, 512); x.stroke();
    for(let i = 0; i < 46; i++){
      const y = 12 + i * 10.6, len = 58 * Math.sin(Math.PI * (0.1 + 0.9 * i / 46));
      const g = 90 + (i % 3) * 18;
      x.strokeStyle = `rgb(${40 + (i%4)*8},${g + 30},${30})`; x.lineWidth = 5;
      x.beginPath(); x.moveTo(64, y); x.lineTo(64 - len, y + 22); x.stroke();
      x.beginPath(); x.moveTo(64, y); x.lineTo(64 + len, y + 22); x.stroke();
    }
    const t = new THREE.CanvasTexture(c); return t;
  }
  function planksTexture(){
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const x = c.getContext('2d'), r = rand(9);
    for(let i = 0; i < 8; i++){ const v = 120 + r()*40; x.fillStyle = `rgb(${v},${v*0.72},${v*0.48})`; x.fillRect(0, i*32, 256, 31); x.fillStyle = 'rgba(40,25,10,0.5)'; x.fillRect(0, i*32 + 31, 256, 1);
      for(let k = 0; k < 30; k++){ x.fillStyle = `rgba(60,40,20,${0.05 + r()*0.1})`; x.fillRect(r()*256, i*32 + r()*30, 20 + r()*60, 1); } }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  }
  function stoneTexture(){
    return noiseCanvas(256, 5, 77, (d, k, v)=>{ const s = 168 + v*70; d[k] = s; d[k+1] = s*0.96; d[k+2] = s*0.9; d[k+3] = 255; });
  }
  // a soft, swirly storm cloud with see-through edges (Thunder Battle's island)
  let _stormTex = null;
  function stormCloudTexture(){
    if(_stormTex) return _stormTex;
    const t = noiseCanvas(256, 5, 23, (d, k, v)=>{ d[k] = 50 + v*40; d[k+1] = 44 + v*36; d[k+2] = 70 + v*50; d[k+3] = 255; });
    const c = t.image, x = c.getContext('2d');
    x.globalCompositeOperation = 'destination-in';
    const g = x.createRadialGradient(128, 128, 20, 128, 128, 128); g.addColorStop(0, 'rgba(0,0,0,0.95)'); g.addColorStop(0.6, 'rgba(0,0,0,0.7)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
    _stormTex = t; return t;
  }
  function textSign(lines, color, w, h){
    const c = document.createElement('canvas'); c.width = w || 1024; c.height = h || 256;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, 'rgba(14,18,30,0.92)'); g.addColorStop(1, 'rgba(6,8,16,0.92)');
    x.fillStyle = g; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = color; x.fillRect(0, c.height - 14, c.width, 14);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff';
    x.font = '900 ' + Math.round(c.height * 0.38) + 'px "Nunito Sans", system-ui, sans-serif';
    let size = Math.round(c.height * 0.38);
    while(x.measureText(lines[0]).width > c.width * 0.92 && size > 20){ size -= 4; x.font = '900 ' + size + 'px "Nunito Sans", system-ui, sans-serif'; }
    x.fillText(lines[0], c.width/2, c.height * (lines[1] ? 0.4 : 0.48));
    if(lines[1]){ x.font = '700 ' + Math.round(c.height * 0.17) + 'px "Nunito Sans", system-ui, sans-serif'; x.fillStyle = '#c9d2e3'; x.fillText(lines[1], c.width/2, c.height * 0.74); }
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
  }

  // ------------------------------------------------------------------ geometry helpers
  function merge(geos){
    const parts = geos.map(g=> g.index ? g.toNonIndexed() : g);
    let n = 0; parts.forEach(g=> n += g.attributes.position.count);
    const pos = new Float32Array(n*3), nor = new Float32Array(n*3), uv = new Float32Array(n*2);
    let o = 0;
    parts.forEach(g=>{
      pos.set(g.attributes.position.array, o*3);
      if(g.attributes.normal) nor.set(g.attributes.normal.array, o*3);
      if(g.attributes.uv) uv.set(g.attributes.uv.array, o*2);
      o += g.attributes.position.count;
    });
    const m = new THREE.BufferGeometry();
    m.setAttribute('position', new THREE.BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); m.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return m;
  }
  W.merge = merge;
  function islandGeometry(is){
    const SEG = low() ? 64 : 96, pos = [], col = [], uv = [], idx = [];
    const grass = new THREE.Color(0x5f8f3a), grass2 = new THREE.Color(0x7aa447), sand = new THREE.Color(0xe8d3a2), wet = new THREE.Color(0xb59b6b), deep = new THREE.Color(0x8a7a5a);
    const H = PH(is.top), r = rand(is.seed * 13 + 1), c = new THREE.Color();
    RINGS.forEach((f, ri)=>{
      for(let s = 0; s <= SEG; s++){
        const th = s / SEG * TAU, rr = edgeR(is, th) * f;
        const x = is.x + Math.cos(th)*rr, z = is.z + Math.sin(th)*rr;
        pos.push(x, profile(is.top, Math.min(f, 1.5999)), z);
        uv.push(x * 0.12, z * 0.12);
        if(f < 0.84){ c.copy(grass).lerp(grass2, r()*0.8); if(is.hub && f < 0.27) c.lerp(new THREE.Color(0x6c9a43), 0.3); }
        else if(f < 0.9) c.copy(grass).lerp(sand, (f - 0.84) / 0.06);
        else if(f < 1.0) c.copy(sand).lerp(new THREE.Color(0xf1e1b8), r()*0.3);
        else if(f < 1.1) c.copy(sand).lerp(wet, (f - 1.0) / 0.1);
        else c.copy(wet).lerp(deep, Math.min(1, (f - 1.1) / 0.5));
        col.push(c.r, c.g, c.b);
      }
    });
    for(let ri = 0; ri < RINGS.length - 1; ri++) for(let s = 0; s < SEG; s++){
      const a = ri*(SEG + 1) + s, b = a + SEG + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  }
  // a palm: a leaning, curving trunk with coconuts, and eight drooping fronds (merged meshes, so
  // every palm in the lobby is two draw calls in total)
  function palmGeos(){
    const trunk = [], fronds = [];
    const pos = new V3(), dir = new V3(0, 1, 0), up = new V3(0, 1, 0), q = new THREE.Quaternion();
    const SEGS = 8, segH = 0.95;
    for(let i = 0; i < SEGS; i++){
      const r0 = 0.3 - i*0.018, r1 = r0 - 0.018;
      const g = new THREE.CylinderGeometry(r1, r0, segH * 1.04, 8, 1);
      q.setFromUnitVectors(up, dir); g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
      const c = pos.clone().addScaledVector(dir, segH/2); g.translate(c.x, c.y, c.z);
      trunk.push(g);
      pos.addScaledVector(dir, segH);
      dir.applyAxisAngle(new V3(0, 0, 1), -0.06).normalize();
    }
    for(let i = 0; i < 3; i++){ const s = new THREE.SphereGeometry(0.2, 8, 6); const a = i / 3 * TAU; s.translate(pos.x + Math.cos(a)*0.25, pos.y - 0.25, pos.z + Math.sin(a)*0.25); trunk.push(s); }
    for(let i = 0; i < 8; i++){
      const g = new THREE.PlaneGeometry(1.1, 4.4, 1, 8);
      const P = g.attributes.position;
      for(let k = 0; k < P.count; k++){ const t = (P.getY(k) + 2.2) / 4.4; P.setXYZ(k, P.getX(k), t * 3.9, -t*t*2.2 + t*0.6); }
      g.rotateX(-Math.PI/2 + 0.5); g.rotateY(i / 8 * TAU + (i % 2) * 0.2);
      g.translate(pos.x, pos.y, pos.z);
      g.computeVertexNormals();
      fronds.push(g);
    }
    return { trunk: merge(trunk), fronds: merge(fronds) };
  }

  // ------------------------------------------------------------------ shaders
  const ISL_MAX = 16;
  const islGlsl = `
    uniform vec4 uIsl[${ISL_MAX}]; uniform vec4 uHarm[${ISL_MAX}]; uniform vec2 uHarm3[${ISL_MAX}]; uniform int uIslN;
    float islF(vec2 p){
      float m = 99.0;
      for(int i = 0; i < ${ISL_MAX}; i++){
        if(i >= uIslN) break;
        vec4 a = uIsl[i]; vec2 d = p - a.xy;
        if(dot(d, d) > a.z*a.z*6.0) continue;
        float th = atan(d.y, d.x); vec4 h = uHarm[i]; vec2 h3 = uHarm3[i];
        float rr = a.z * (1.0 + h.x*sin(3.0*th + h.y) + h.z*sin(5.0*th + h.w) + h3.x*sin(9.0*th + h3.y));
        m = min(m, length(d) / rr);
      }
      return m;
    }`;
  function waterMaterial(normTex, env, sunDir){
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uNorm: { value: null }, uEnv: { value: null },
      uSunDir: { value: sunDir.clone() }, uSunCol: { value: new THREE.Color(1.0, 0.88, 0.66) },
      uDeep: { value: new THREE.Color(0x0b3a5c) }, uMid: { value: new THREE.Color(0x13608a) }, uShallow: { value: new THREE.Color(0x2fc4c4) }, uFoam: { value: new THREE.Color(0xf4fbff) },
      uWaves: { value: WAVES.map(w=> new THREE.Vector4(w.x, w.z, w.a, w.k)) }, uWaveT: { value: WAVES.map(w=> new THREE.Vector2(w.w, w.ph)) },
      uIsl: { value: Array.from({ length: ISL_MAX }, ()=> new THREE.Vector4()) }, uHarm: { value: Array.from({ length: ISL_MAX }, ()=> new THREE.Vector4()) },
      uHarm3: { value: Array.from({ length: ISL_MAX }, ()=> new THREE.Vector2()) }, uIslN: { value: 0 },
    }]);
    uniforms.uNorm.value = normTex; uniforms.uEnv.value = env;
    return new THREE.ShaderMaterial({
      uniforms, fog: true,
      vertexShader: `
        uniform float uTime; uniform vec4 uWaves[4]; uniform vec2 uWaveT[4];
        ${islGlsl}
        varying vec3 vW; varying vec3 vN; varying float vF;
        #include <fog_pars_vertex>
        void main(){
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float f = islF(wp.xz);
          float calm = smoothstep(1.0, 1.7, f);
          float y = 0.0; vec2 g = vec2(0.0);
          for(int i = 0; i < 4; i++){
            vec4 w = uWaves[i]; vec2 t = uWaveT[i];
            float ph = w.w * dot(w.xy, wp.xz) - t.x*uTime + t.y;
            y += w.z * sin(ph); g += w.z * w.w * cos(ph) * w.xy;
          }
          wp.y += y * calm; g *= calm;
          vN = normalize(vec3(-g.x, 1.0, -g.y)); vW = wp.xyz; vF = f;
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform float uTime; uniform sampler2D uNorm; uniform samplerCube uEnv;
        uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uDeep; uniform vec3 uMid; uniform vec3 uShallow; uniform vec3 uFoam;
        varying vec3 vW; varying vec3 vN; varying float vF;
        #include <fog_pars_fragment>
        void main(){
          vec2 uv = vW.xz;
          vec4 s1 = texture2D(uNorm, uv*0.043 + vec2(uTime*0.017, uTime*0.011));
          vec4 s2 = texture2D(uNorm, uv*0.11 - vec2(uTime*0.012, -uTime*0.019));
          vec3 dn = (s1.xyz*2.0 - 1.0) + (s2.xyz*2.0 - 1.0)*0.6;
          float dist = length(cameraPosition - vW);
          vec3 V = normalize(cameraPosition - vW);
          // small ripples up close, fading at a distance and at grazing angles (no streaks)
          float near = (1.0 - smoothstep(25.0, 320.0, dist)) * (0.3 + 0.7 * smoothstep(0.05, 0.5, V.y));
          vec3 n = normalize(vN + vec3(dn.x, 0.0, dn.y) * 0.3 * near);
          float NdV = max(dot(n, V), 0.0);
          float fres = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
          vec3 R = reflect(-V, n); R.y = abs(R.y);
          vec3 refl = textureCube(uEnv, R).rgb;
          float lagoon = 1.0 - smoothstep(1.02, 1.75, vF);
          vec3 body = mix(uDeep, uMid, 0.35 + 0.25*sin(vW.x*0.004 + vW.z*0.003));
          body = mix(body, uShallow, lagoon);
          body *= 0.75 + 0.35 * max(dot(n, uSunDir), 0.0);
          vec3 col = mix(body, refl, clamp(fres * 0.9, 0.0, 1.0));
          vec3 Hh = normalize(uSunDir + V);
          float nh = max(dot(n, Hh), 0.0);
          col += uSunCol * (pow(nh, 420.0) * 3.2 + pow(nh, 70.0) * 0.12);
          // surf: a broken white band where the water meets each beach, rolling in
          float fn = s2.a;
          float band = smoothstep(1.075, 1.01, vF) * smoothstep(0.985, 1.01, vF);
          float roll = 0.55 + 0.45 * sin(uTime*1.7 - vF*55.0);
          float foam = clamp(band * roll * 1.3 - (1.0 - fn) * 0.55, 0.0, 1.0);
          foam += smoothstep(0.82, 0.95, s1.a) * 0.12 * near * (1.0 - lagoon);
          col = mix(col, uFoam, clamp(foam, 0.0, 0.9));
          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }`,
    });
  }
  function skyMaterial(cloudTex, sunDir){
    return new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uSunDir: { value: sunDir.clone() }, uClouds: { value: cloudTex }, uTime: { value: 0 }, uDim: { value: 0 } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec3 uSunDir; uniform sampler2D uClouds; uniform float uTime; uniform float uDim;
        varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          float e = d.y, cs = max(dot(d, uSunDir), 0.0);
          vec3 zen = vec3(0.13, 0.33, 0.70), mid = vec3(0.40, 0.62, 0.90), hor = vec3(0.86, 0.86, 0.84), horSun = vec3(1.0, 0.76, 0.50);
          vec3 h = mix(hor, horSun, pow(cs, 3.0) * 0.85);
          vec3 col = e > 0.0 ? mix(h, mix(mid, zen, smoothstep(0.25, 0.9, e)), smoothstep(0.0, 0.32, e)) : mix(h, vec3(0.56, 0.70, 0.80), smoothstep(0.0, -0.3, e));
          col += vec3(1.0, 0.78, 0.5) * pow(cs, 10.0) * 0.32 + vec3(1.0, 0.9, 0.72) * pow(cs, 180.0) * 0.9;
          col = mix(col, vec3(1.0, 0.98, 0.9), smoothstep(0.99925, 0.9997, cs));
          if(e > 0.0){
            vec2 uv = d.xz / (e + 0.12) * 0.22 + vec2(uTime*0.003, uTime*0.0017);
            float c1 = texture2D(uClouds, uv).r, c2 = texture2D(uClouds, uv*2.3 + 0.31).r;
            float cl = smoothstep(0.52, 0.82, c1*0.72 + c2*0.36) * smoothstep(0.0, 0.14, e);
            vec3 cc = mix(vec3(0.97, 0.97, 0.99), vec3(1.0, 0.84, 0.66), pow(cs, 2.0) * 0.75) * (0.82 + 0.2*(1.0 - c2));
            col = mix(col, cc, cl * 0.88);
          }
          col = mix(col, vec3(0.08, 0.08, 0.12), uDim);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
  }
  // the inside of a game portal: a swirl in its color
  function swirlMaterial(color){
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
        void main(){
          vec2 p = vUv * 2.0 - 1.0; float r = length(p), a = atan(p.y, p.x);
          float v = 0.5 + 0.5 * sin(a*5.0 + r*14.0 - uTime*4.0);
          float alpha = smoothstep(1.0, 0.15, r) * (0.35 + 0.65*v);
          vec3 c = mix(uColor, vec3(1.0), smoothstep(0.55, 0.0, r) * 0.7);
          gl_FragColor = vec4(c * alpha, alpha);
        }`,
    });
  }
  W.swirlMaterial = swirlMaterial;

  // ------------------------------------------------------------------ props
  const M = {};  // shared materials for this build
  function mats(){
    M.wood = new THREE.MeshStandardMaterial({ map: planksTexture(), roughness: 0.85 });
    M.post = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.9 });
    M.stone = new THREE.MeshStandardMaterial({ map: stoneTexture(), color: 0xb3ab9f, roughness: 0.92, envMapIntensity: 0.35 });
    M.white = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.35, metalness: 0.05 });
    M.dark = new THREE.MeshStandardMaterial({ color: 0x23272f, roughness: 0.6 });
    M.glass = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.45 });
    M.rock = new THREE.MeshStandardMaterial({ color: 0x8b8278, roughness: 1, flatShading: true });
    M.trunk = new THREE.MeshStandardMaterial({ color: 0x6b5034, roughness: 0.95, envMapIntensity: 0.5 });
    const leaf = leafTexture();
    M.frond = new THREE.MeshStandardMaterial({ map: leaf, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8, envMapIntensity: 0.6 });
    M.frondDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leaf, alphaTest: 0.45 });
    M.frond.onBeforeCompile = (sh)=>{
      sh.uniforms.uTime = W._time;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n#ifdef USE_INSTANCING\n float sway = sin(uTime*1.3 + instanceMatrix[3].x*0.21 + instanceMatrix[3].z*0.17);\n transformed.x += sway * 0.05 * max(transformed.y - 6.5, 0.0);\n transformed.z += sway * 0.03 * max(transformed.y - 6.5, 0.0);\n#endif');
    };
    M.sandMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, map: noiseCanvas(128, 4, 5, (d, k, v)=>{ const s = 205 + v*50; d[k] = s; d[k+1] = s; d[k+2] = s; d[k+3] = 255; }), envMapIntensity: 0.5 });
  }
  W._time = { value: 0 };

  // a pier from (x, z) out along angle th, len long: walkable deck at TOP, posts into the water
  function makePier(x, z, th, len, wid){
    const g = new THREE.Group();
    const ux = Math.cos(th), uz = Math.sin(th);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, wid), M.wood);
    deck.material.map.repeat.set(len / 4, 1);
    deck.position.set(len/2, W.TOP - 0.11, 0); deck.receiveShadow = true; deck.castShadow = true; g.add(deck);
    for(let s = 3; s <= len; s += 4) for(const side of [-1, 1]){
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 4.2, 7), M.post);
      p.position.set(s, W.TOP - 2.1, side * (wid/2 - 0.15)); g.add(p);
    }
    // little bollards and a lamp at the end
    for(const side of [-1, 1]){ const b = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.45, 8), M.dark); b.position.set(len - 0.6, W.TOP + 0.22, side * (wid/2 - 0.3)); g.add(b); }
    g.position.set(x, 0, z); g.rotation.y = -th;
    W.platforms.push({ cx: x + ux*len/2, cz: z + uz*len/2, ux, uz, hl: len/2, hw: wid/2, y: W.TOP });
    return { group: g, tip: { x: x + ux*len, z: z + uz*len }, dir: th };
  }

  // a motor boat: white hull, a stripe in its color, windshield, seat, outboard motor (bow +Z)
  W.makeBoat = function(color){
    const g = new THREE.Group();
    const hull = new THREE.BoxGeometry(2.2, 0.9, 5.6, 2, 2, 8);
    const P = hull.attributes.position;
    for(let i = 0; i < P.count; i++){
      let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      if(z > 0.8){ const t = (z - 0.8) / 2.0; x *= 1 - t*0.88; if(y < 0) y += t*0.35; }
      if(y < 0) x *= 0.72;
      P.setXYZ(i, x, y, z);
    }
    hull.computeVertexNormals();
    const h = new THREE.Mesh(hull, M.white); h.position.y = 0.2; h.castShadow = true; g.add(h);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.14, 4.2), new THREE.MeshStandardMaterial({ color, roughness: 0.4 }));
    stripe.position.set(0, 0.42, -0.4); g.add(stripe);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 3.6), M.wood); deck.position.set(0, 0.62, -0.55); g.add(deck);
    const shield = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 0.06), M.glass); shield.position.set(0, 0.95, 0.7); shield.rotation.x = -0.35; g.add(shield);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.35, 0.6), M.dark); seat.position.set(0, 0.82, -0.6); g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.6, 0.15), M.dark); back.position.set(0, 1.1, -0.95); g.add(back);
    const motor = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 0.5), M.dark); motor.position.set(0, 0.55, -2.95); g.add(motor);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.03, 6, 16), M.dark); wheel.position.set(0, 1.05, 0.25); wheel.rotation.x = -0.6; g.add(wheel);
    g.userData.seat = new V3(0, 0.2, -0.6); // where the rider's feet-origin goes so their hips sit on the seat
    return g;
  };
  // a seaplane: fuselage, cockpit, high wings, tail, two floats and a spinning propeller (nose +Z)
  W.makePlane = function(color){
    const g = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.15 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.45, 6.4, 14), M.white); body.rotation.x = Math.PI/2; body.position.set(0, 1.6, 0); body.castShadow = true; g.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.0, 14), paint); nose.rotation.x = Math.PI/2; nose.position.set(0, 1.6, 3.7); g.add(nose);
    const cock = new THREE.Mesh(new THREE.SphereGeometry(0.62, 14, 10, 0, TAU, 0, Math.PI/2), M.glass); cock.position.set(0, 2.15, 1.2); cock.scale.set(1, 0.8, 1.6); g.add(cock);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(12, 0.16, 1.7), paint); wing.position.set(0, 2.55, 0.9); wing.castShadow = true; g.add(wing);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.4, 1.1), paint); tail.position.set(0, 2.35, -2.8); g.add(tail);
    const stab = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.1, 0.9), paint); stab.position.set(0, 1.8, -2.9); g.add(stab);
    for(const s of [-1, 1]){
      const fl = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 5.0, 10), M.white); fl.rotation.x = Math.PI/2; fl.position.set(s*1.4, 0.25, 0.3); g.add(fl);
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.2, 0.08), M.dark); st.position.set(s*1.0, 0.9, 1.0); st.rotation.z = s*0.45; g.add(st);
      const st2 = st.clone(); st2.position.z = -0.6; g.add(st2);
    }
    const prop = new THREE.Group(); prop.position.set(0, 1.6, 4.25);
    for(let i = 0; i < 2; i++){ const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.4, 0.05), M.dark); b.rotation.z = i * Math.PI/2; prop.add(b); }
    g.add(prop); g.userData.prop = prop;
    g.userData.seat = new V3(0, 0.75, 1.1);
    return g;
  };
  function makeUmbrella(color){
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6), M.dark); pole.position.y = 1.3; g.add(pole);
    const top = new THREE.Mesh(new THREE.ConeGeometry(1.5, 0.6, 12, 1, true), new THREE.MeshStandardMaterial({ color, roughness: 0.8, side: THREE.DoubleSide })); top.position.y = 2.6; top.castShadow = true; g.add(top);
    const chair = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 1.8), M.white); chair.position.set(0.9, 0.3, 0); chair.rotation.x = -0.12; g.add(chair);
    return g;
  }

  // ------------------------------------------------------------------ a game's island
  function gameIsland(slot, game){
    const th = slot / W.SLOTS * TAU + 0.26;
    const r = rand(slot * 31 + 5);
    const is = makeIsland({ key: game.key, name: game.name, kind: 'game', slot, x: Math.cos(th) * W.RING, z: Math.sin(th) * W.RING, r: 19 + r()*4, seed: slot + 3, ref: game.ref, color: game.color, creator: game.creator });
    return is;
  }
  function buildGameIsland(is, game, scene){
    const g = new THREE.Group(); g.name = 'island:' + is.key;
    const mesh = new THREE.Mesh(islandGeometry(is), M.sandMat); mesh.receiveShadow = true; g.add(mesh);
    // faces the hub: portal, sign and dock all point home
    const toHub = Math.atan2(-is.z, -is.x);
    const pier = makePier(is.x + Math.cos(toHub) * edgeR(is, toHub) * 0.86, is.z + Math.sin(toHub) * edgeR(is, toHub) * 0.86, toHub, 15, 3.2);
    g.add(pier.group);
    is.dock = { x: pier.tip.x + Math.cos(toHub) * 3.5, z: pier.tip.z + Math.sin(toHub) * 3.5, tip: pier.tip, th: toHub };
    // the portal: stone arch, a glowing ring and a swirl in the game's color
    const pg = new THREE.Group();
    const px = is.x + Math.cos(toHub) * 3, pz = is.z + Math.sin(toHub) * 3;
    pg.position.set(px, W.TOP, pz); pg.rotation.y = Math.PI/2 - toHub;
    for(const s of [-1, 1]){ const pil = new THREE.Mesh(new THREE.BoxGeometry(0.9, 5.4, 0.9), M.stone); pil.position.set(s*2.9, 2.7, 0); pil.castShadow = true; pg.add(pil); }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.9, 1.0), M.stone); beam.position.set(0, 5.6, 0); beam.castShadow = true; pg.add(beam);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.14, 8, 48), new THREE.MeshBasicMaterial({ color: game.color })); ring.position.y = 2.75; pg.add(ring);
    const sw = new THREE.Mesh(new THREE.CircleGeometry(2.3, 48), swirlMaterial(game.color)); sw.position.y = 2.75; pg.add(sw);
    is.swirl = sw.material;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 1.9), new THREE.MeshBasicMaterial({ map: textSign([game.name, game.creator ? 'by ' + game.creator : 'Neoblox original'], '#' + new THREE.Color(game.color).getHexString()), side: THREE.DoubleSide, transparent: true }));
    sign.position.y = 7.25; pg.add(sign);
    g.add(pg);
    is.portal = { x: px, z: pz };
    // a big screen with a picture of the game, beside the portal
    const sx = is.x + Math.cos(toHub + 1.1) * 9, sz = is.z + Math.sin(toHub + 1.1) * 9;
    const scr = new THREE.Group(); scr.position.set(sx, W.TOP, sz); scr.rotation.y = Math.PI/2 - toHub;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(6.4, 4.2, 0.3), M.dark); frame.position.y = 4.1; frame.castShadow = true; scr.add(frame);
    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.2, 0.3), M.dark); legs.position.y = 1.1; scr.add(legs);
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(6.0, 3.8), new THREE.MeshBasicMaterial({ color: 0x222831 })); pic.position.set(0, 4.1, 0.16); scr.add(pic);
    g.add(scr);
    is.picture = pic;
    // themes
    if(is.key === 'sky'){
      const blocks = new THREE.Group(); const cols = [0xff5c5c, 0xffb347, 0xffe066, 0x4dabf7, 0xb197fc, 0xffd43b];
      for(let i = 0; i < 9; i++){ const b = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 1.6), new THREE.MeshStandardMaterial({ color: cols[i % cols.length], roughness: 0.5 })); const a = i / 9 * TAU; b.position.set(Math.cos(a)*8, 9 + i*0.8, Math.sin(a)*8); b.castShadow = true; blocks.add(b); }
      blocks.position.set(is.x, 0, is.z); g.add(blocks); is.spin = blocks;
    } else if(is.key === 'battle' && typeof makeBus === 'function'){
      const bus = makeBus(); bus.position.set(is.x - Math.cos(toHub)*4, 15, is.z - Math.sin(toHub)*4); g.add(bus); is.bus = bus;
      const cloud = new THREE.Mesh(new THREE.CircleGeometry(18, 40), new THREE.MeshBasicMaterial({ map: stormCloudTexture(), transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
      cloud.rotation.x = Math.PI/2; cloud.position.set(is.x, 30, is.z); g.add(cloud); is.cloud = cloud;
    }
    scene.add(g);
    is.group = g;
    return is;
  }

  // ------------------------------------------------------------------ the whole place
  let st = null;
  W.build = function(scene, camera, renderer){
    W.islands = []; W.platforms = [];
    mats();
    st = { scene, camera, renderer, palms: [], rocks: [], extra: [] };
    const sunDir = new V3().setFromSphericalCoords(1, Math.PI/2 - 0.36, 3.6).normalize(); // low golden sun
    st.sunDir = sunDir;
    // sky + a reflection of it for the water and every shiny surface
    const clouds = noiseCanvas(256, 5, 11, (d, k, v)=>{ const s = v*255; d[k] = s; d[k+1] = s; d[k+2] = s; d[k+3] = 255; });
    const skyMat = skyMaterial(clouds, sunDir);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(2400, 48, 24), skyMat); sky.renderOrder = -10; sky.frustumCulled = false;
    scene.add(sky); st.sky = sky;
    const envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat));
    st.cubeRT = new THREE.WebGLCubeRenderTarget(128, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const cubeCam = new THREE.CubeCamera(0.1, 1000, st.cubeRT); cubeCam.update(renderer, envScene);
    try{ st.pmrem = new THREE.PMREMGenerator(renderer); st.envRT = st.pmrem.fromCubemap(st.cubeRT.texture); scene.environment = st.envRT.texture; }catch(e){ /* older GPUs: no image lighting */ }
    scene.background = null;
    scene.fog = new THREE.Fog(0xd9dcdc, 160, 1300);
    // light: warm low sun with shadows that follow you, blue sky fill
    const hemi = new THREE.HemisphereLight(0xa9cdf2, 0x6d6048, 0.55); scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffe7c4, 1.05);
    sun.position.copy(sunDir).multiplyScalar(90); sun.userData.offset = sun.position.clone();
    sun.castShadow = !(App.settings && App.settings.shadows === false);
    const half = 42; Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 260 });
    sun.shadow.mapSize.set(low() ? 1024 : 2048, low() ? 1024 : 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02;
    scene.add(sun); scene.add(sun.target);
    App.sunLight = sun;
    if(renderer && !renderer.shadowMap.enabled){ renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; }
    st.lights = { hemi, sun };
    // the ocean: rings that get wider away from you, following the camera
    const waterGeo = (function(){
      const SEG = low() ? 96 : 160, grow = low() ? 1.08 : 1.055, pos = [], idx = [];
      const rings = [0]; let r = 1.5; while(r < 2600){ rings.push(r); r *= grow; } rings.push(2600);
      rings.forEach((rr, i)=>{ for(let s = 0; s < SEG; s++){ const a = s / SEG * TAU; pos.push(Math.cos(a)*rr, 0, Math.sin(a)*rr); } });
      for(let i = 0; i < rings.length - 1; i++) for(let s = 0; s < SEG; s++){
        const a = i*SEG + s, b = i*SEG + (s + 1) % SEG, c = (i+1)*SEG + s, d = (i+1)*SEG + (s + 1) % SEG;
        idx.push(a, b, c, b, d, c);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      return g;
    })();
    st.waterMat = waterMaterial(waterTexture(), st.cubeRT.texture, sunDir);
    st.waterMat.side = THREE.DoubleSide;
    const water = new THREE.Mesh(waterGeo, st.waterMat); water.frustumCulled = false; water.renderOrder = -1;
    scene.add(water); st.water = water;
    // Avenue Island: the hub
    const hub = makeIsland({ key: 'hub', name: 'Avenue Island', kind: 'hub', hub: true, x: 0, z: 0, r: 36, seed: 1, color: 0xc8ff4d, h: [0.04, 0.7, 0.025, 2.1, 0.012, 4.0] });
    W.islands.push(hub);
    const hubMesh = new THREE.Mesh(islandGeometry(hub), M.sandMat); hubMesh.receiveShadow = true; scene.add(hubMesh);
    // plaza + paths
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(9.5, 48), M.stone); plaza.rotation.x = -Math.PI/2; plaza.position.y = W.TOP + 0.02; plaza.receiveShadow = true;
    M.stone.map.repeat.set(3, 3); scene.add(plaza);
    const pathMat = M.stone.clone(); pathMat.map = M.stone.map.clone(); pathMat.map.needsUpdate = true; pathMat.map.repeat.set(1, 6);
    [[0, 1], [Math.PI, 1], [-Math.PI/2, 0.7]].forEach(([a, k])=>{
      const len = 22 * k + 6, p = new THREE.Mesh(new THREE.PlaneGeometry(3.6, len), pathMat);
      p.rotation.x = -Math.PI/2; p.rotation.z = -a + Math.PI/2; p.position.set(Math.cos(a)*(9 + len/2 - 2), W.TOP + 0.015, Math.sin(a)*(9 + len/2 - 2)); p.receiveShadow = true; scene.add(p);
    });
    const ringMat = new THREE.MeshStandardMaterial({ color: 0xc8ff4d, emissive: 0x4a6a10, emissiveIntensity: 0.6, roughness: 0.4 });
    const pring = new THREE.Mesh(new THREE.TorusGeometry(9.5, 0.12, 6, 64), ringMat); pring.rotation.x = Math.PI/2; pring.position.y = W.TOP + 0.04; scene.add(pring);
    // the NEOBLOX sign, the Locker and NeoStudio
    if(typeof makeLogoSign === 'function'){ const logo = makeLogoSign(); logo.position.set(0, W.TOP, -13); scene.add(logo); }
    const portals = [];
    if(typeof makeBuilding === 'function'){
      const locker = makeBuilding(-13, 4, 0xf3ead9, 0x8a6a3a, 0xd9b25a, 'Locker'); locker.position.y = W.TOP; scene.add(locker);
      const studio = makeBuilding(13, 4, 0x3a2d55, 0xb06bff, 0xd39bff, 'NeoStudio'); studio.position.y = W.TOP; scene.add(studio);
      locker.traverse(o=>{ if(o.isMesh){ o.castShadow = true; o.receiveShadow = true; } }); studio.traverse(o=>{ if(o.isMesh){ o.castShadow = true; o.receiveShadow = true; } });
      portals.push({ x: -13, z: 4, worldRef: { kind: 'locker' } }, { x: 13, z: 4, worldRef: { kind: 'studio' } });
    }
    // boat pier (east) and seaplane pier (west)
    const boatPier = makePier(edgeR(hub, 0) * 0.84, 0, 0, 18, 4); scene.add(boatPier.group);
    const planePier = makePier(-edgeR(hub, Math.PI) * 0.84, 0, Math.PI, 18, 4); scene.add(planePier.group);
    hub.dock = { x: boatPier.tip.x + 3.5, z: 0, tip: boatPier.tip, th: 0 };
    hub.planeDock = { x: planePier.tip.x - 4, z: 0, tip: planePier.tip, th: Math.PI };
    hub.portal = { x: 0, z: 0 };
    st.parked = [];
    [[0, 4.4, 0xff5c72], [0, -4.4, 0x4dabf7], [-5.5, 4.4, 0xffd43b], [-5.5, -4.4, 0x69db7c]].forEach(([dx, z, c])=>{
      const b = W.makeBoat(c); const x = boatPier.tip.x - 1.5 + dx;
      b.position.set(x, 0, z); b.rotation.y = Math.PI/2; scene.add(b); st.parked.push({ mesh: b, x, z, yaw: Math.PI/2, color: c, kind: 'boat' });
    });
    [[9.5, 0xff8a2b], [-9.5, 0x7048e8]].forEach(([z, c])=>{
      const p = W.makePlane(c); const x = planePier.tip.x + 2;
      p.position.set(x, 0, z); p.rotation.y = -Math.PI/2; scene.add(p); st.parked.push({ mesh: p, x, z, yaw: -Math.PI/2, color: c, kind: 'plane' });
    });
    // lamps, umbrellas
    if(typeof makeStreetlamp === 'function') [[-5, 11], [5, 11], [11, -5], [-11, -5], [18, 2.6], [-18, 2.6]].forEach(([x, z])=>{ const l = makeStreetlamp(x, z); l.position.y = W.TOP; scene.add(l); });
    [[0.5, 0xff5c72], [1.2, 0x4dabf7], [2.0, 0xffd43b], [3.6, 0x69db7c], [4.4, 0xb197fc], [5.4, 0xff922b]].forEach(([a, c])=>{
      const u = makeUmbrella(c), rr = edgeR(hub, a) * 0.93; u.position.set(Math.cos(a)*rr, profile(hub.top, 0.93) , Math.sin(a)*rr); u.rotation.y = -a; scene.add(u);
    });
    // palms + rocks on the hub (game islands add theirs)
    scatter(hub, 26, 0.3, 0.8);
    st.portals = portals;
    W.games = [];
    return { portals, spawn: { x: 0, z: 5 } };
  };
  // palms between f0 and f1 of an island's radius, kept off paths/plaza/portal; rocks on its beach
  function scatter(is, n, f0, f1){
    const r = rand(is.seed * 101 + 3);
    for(let i = 0, tries = 0; i < n && tries < n*8; tries++){
      const a = r()*TAU, f = f0 + r()*(f1 - f0), rr = edgeR(is, a) * f;
      const x = is.x + Math.cos(a)*rr, z = is.z + Math.sin(a)*rr;
      if(is.hub){ if(Math.hypot(x, z) < 12) continue; if(Math.abs(z) < 4 && Math.abs(x) > 8) continue; if(Math.abs(x) < 3 && z < -8) continue; if(Math.hypot(Math.abs(x) - 13, z - 4) < 5) continue; }
      else { const dp = Math.hypot(x - is.portal.x, z - is.portal.z); if(dp < 7) continue; const toHub = Math.atan2(-is.z, -is.x); let da = Math.abs(((a - toHub) % TAU + TAU) % TAU); da = Math.min(da, TAU - da); if(da < 0.3) continue; }
      st.palms.push({ x, z, y: profile(is.top, f), s: 0.85 + r()*0.4, ry: r()*TAU, lean: (r() - 0.5)*0.4 });
      i++;
    }
    for(let i = 0; i < Math.round(n*0.6); i++){
      const a = r()*TAU, f = 0.9 + r()*0.16, rr = edgeR(is, a) * f;
      st.rocks.push({ x: is.x + Math.cos(a)*rr, z: is.z + Math.sin(a)*rr, y: profile(is.top, f) - 0.1, s: 0.4 + r()*1.0, ry: r()*TAU });
    }
  }
  function rebuildInstances(){
    const sc = st.scene;
    ['palmT', 'palmF', 'rockI'].forEach(k=>{ if(st[k]){ sc.remove(st[k]); st[k].dispose && st[k].dispose(); st[k] = null; } });
    if(!st.palmGeo) st.palmGeo = palmGeos();
    const n = st.palms.length, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    st.palmT = new THREE.InstancedMesh(st.palmGeo.trunk, M.trunk, n);
    st.palmF = new THREE.InstancedMesh(st.palmGeo.fronds, M.frond, n);
    st.palmF.customDepthMaterial = M.frondDepth;
    st.palms.forEach((p, i)=>{ e.set(p.lean, p.ry, 0); q.setFromEuler(e); m.compose(new V3(p.x, p.y - 0.1, p.z), q, new V3(p.s, p.s, p.s)); st.palmT.setMatrixAt(i, m); st.palmF.setMatrixAt(i, m); });
    [st.palmT, st.palmF].forEach(o=>{ o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; sc.add(o); });
    st.rockI = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), M.rock, st.rocks.length);
    st.rocks.forEach((r, i)=>{ e.set(r.ry*0.3, r.ry, 0); q.setFromEuler(e); m.compose(new V3(r.x, r.y, r.z), q, new V3(r.s, r.s*0.7, r.s)); st.rockI.setMatrixAt(i, m); });
    st.rockI.castShadow = true; st.rockI.receiveShadow = true; st.rockI.frustumCulled = false; sc.add(st.rockI);
  }
  function pushIslandUniforms(){
    const u = st.waterMat.uniforms;
    W.islands.slice(0, ISL_MAX).forEach((is, i)=>{ u.uIsl.value[i].set(is.x, is.z, is.r, is.top); u.uHarm.value[i].set(is.h[0], is.h[1], is.h[2], is.h[3]); u.uHarm3.value[i].set(is.h[4], is.h[5]); });
    u.uIslN.value = Math.min(ISL_MAX, W.islands.length);
  }
  // games: [{ key, name, creator, ref, color }] — builtins first; up to 12 islands
  W.setGames = function(games){
    if(!st) return;
    const sc = st.scene;
    const want = games.slice(0, W.SLOTS);
    const same = W.games.length === want.length && W.games.every((g, i)=> g.key === want[i].key && g.name === want[i].name);
    if(same) return false;
    // keep the hub, rebuild every game island
    W.islands.slice(1).forEach(is=>{ if(is.group){ sc.remove(is.group); if(typeof disposeObj === 'function') disposeObj(is.group); } });
    W.islands = W.islands.slice(0, 1);
    W.platforms = W.platforms.slice(0, 2);
    st.palms = st.palms.filter(p=> Math.hypot(p.x, p.z) < 80); st.rocks = st.rocks.filter(p=> Math.hypot(p.x, p.z) < 80);
    want.forEach((g, i)=>{
      const is = gameIsland(i, g);
      W.islands.push(is);
      buildGameIsland(is, g, sc);
      scatter(is, 9, 0.35, 0.8);
    });
    W.games = want.map(g=> ({ key: g.key, name: g.name }));
    pushIslandUniforms();
    rebuildInstances();
    // pictures of each game (drawn a little later so the scene appears first)
    W.islands.slice(1).forEach((is, i)=> setTimeout(()=>{
      try{
        const url = window.NeoHome && NeoHome.thumbUrl ? NeoHome.thumbUrl(is.key, 512, 320) : null;
        if(!url || !is.picture) return;
        new THREE.TextureLoader().load(url, (t)=>{ if(is.picture){ is.picture.material.map = t; is.picture.material.color.set(0xffffff); is.picture.material.needsUpdate = true; } });
      }catch(e){}
    }, 300 + i*120));
    return true;
  };
  W.portalMarkers = function(){
    const out = (st && st.portals ? st.portals.slice() : []);
    W.islands.forEach(is=>{ if(is.kind === 'game' && is.portal) out.push({ x: is.portal.x, z: is.portal.z, worldRef: is.ref }); });
    return out;
  };
  W.parked = ()=> st ? st.parked : [];
  W.update = function(dt, t, camera){
    if(!st) return;
    W._time.value = t;
    st.waterMat.uniforms.uTime.value = t;
    st.sky.material.uniforms.uTime.value = t;
    if(camera){
      st.sky.position.copy(camera.position);
      const s = 4; st.water.position.set(Math.round(camera.position.x / s) * s, 0, Math.round(camera.position.z / s) * s);
    }
    W.islands.forEach(is=>{
      if(is.swirl) is.swirl.uniforms.uTime.value = t;
      if(is.spin){ is.spin.rotation.y = t * 0.25; is.spin.children.forEach((b, i)=>{ b.position.y = 9 + i*0.8 + Math.sin(t*1.3 + i)*0.4; }); }
      if(is.bus){ is.bus.position.y = 15 + Math.sin(t*0.7)*0.8; is.bus.rotation.y = t*0.1; }
      if(is.cloud) is.cloud.rotation.z = t*0.05;
    });
    // parked boats bob on the waves, planes too
    st.parked.forEach(b=>{ if(b.taken) return; const w = W.waveAt(b.x, b.z, t); b.mesh.position.y = w.y - 0.05; b.mesh.rotation.x = -w.gz*0.6; b.mesh.rotation.z = w.gx*0.6; });
  };
  W.setDim = function(v){ if(st) st.sky.material.uniforms.uDim.value = v; };
  W.sunDir = ()=> st ? st.sunDir : new V3(0, 1, 0);
  W.dispose = function(){
    if(!st) return;
    try{ st.cubeRT.dispose(); if(st.envRT) st.envRT.dispose(); if(st.pmrem) st.pmrem.dispose(); }catch(e){}
    st = null; W.islands = []; W.platforms = []; W.games = [];
  };
  W.ready = ()=> !!st;
})();
