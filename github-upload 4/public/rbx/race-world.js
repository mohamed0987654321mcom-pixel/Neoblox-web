// rbx/race-world.js — the world of NeoNitro (rbx/race.js): a 4.2 km night circuit through a
// desert city by the sea — marina straight, an elevated highway, a jump, a tunnel, a barrel-roll
// ramp, a hairpin made for drifting — plus the sky, city, lights and the post-processing
// (HDR bloom, speed blur, grading) that make it look like a real racing game.
//
// World.build(scene, renderer, mood) -> track: the centre line sampled every 2 m, with helpers to
// find where a car is on it (locate) and how high / tilted the road is there (surface).
'use strict';
(function(){
  const W = (window.NeoRace = window.NeoRace || {}).World = {};
  const TAU = Math.PI * 2;
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v;
  const lerp = (a, b, t)=> a + (b - a) * t;
  const smooth = (t)=> t*t*(3 - 2*t);
  function rng(seed){ let s = seed >>> 0 || 1; return ()=>{ s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

  // ------------------------------------------------------------------ the circuit
  // control points (x, z, height) — driven in this order; start line at #1
  const CTRL = [
    [0,-260,0],[0,0,0],[0,300,0],[20,470,0],[110,600,2],[270,670,7],[450,680,12],[610,630,14],
    [720,520,13],[760,370,10],[750,220,6],[700,90,2],[690,-40,0],[760,-170,0],[880,-250,0],
    [990,-330,0],[1030,-450,0],[990,-560,0],[890,-600,0],[800,-560,0],[770,-470,0],[720,-390,0],
    [600,-360,0],[420,-370,0],[260,-420,0],[150,-520,0],[60,-520,0],[10,-420,0],
  ];
  const DS = 2;            // metres between samples
  const HALF = 10;         // half road width (5 lanes of 4 m)
  W.HALF = HALF;

  function catmull(p0, p1, p2, p3, n){
    const tj = (ti, a, b)=> ti + Math.pow(Math.hypot(b[0]-a[0], b[1]-a[1], b[2]-a[2]), 0.5);
    const t0 = 0, t1 = tj(t0, p0, p1), t2 = tj(t1, p1, p2), t3 = tj(t2, p2, p3), out = [];
    for(let k=0;k<n;k++){
      const t = t1 + (t2 - t1) * k / n;
      const A1 = [], A2 = [], A3 = [], B1 = [], B2 = [], C = [];
      for(let j=0;j<3;j++){
        A1[j] = (t1-t)/(t1-t0)*p0[j] + (t-t0)/(t1-t0)*p1[j];
        A2[j] = (t2-t)/(t2-t1)*p1[j] + (t-t1)/(t2-t1)*p2[j];
        A3[j] = (t3-t)/(t3-t2)*p2[j] + (t-t2)/(t3-t2)*p3[j];
        B1[j] = (t2-t)/(t2-t0)*A1[j] + (t-t0)/(t2-t0)*A2[j];
        B2[j] = (t3-t)/(t3-t1)*A2[j] + (t-t1)/(t3-t1)*A3[j];
        C[j] = (t2-t)/(t2-t1)*B1[j] + (t-t1)/(t2-t1)*B2[j];
      }
      out.push(C);
    }
    return out;
  }
  function buildCentre(){
    const P = CTRL.map(p=> [p[0], p[2], p[1]]); // -> x, y, z
    const n = P.length; let dense = [];
    for(let i=0;i<n;i++) dense = dense.concat(catmull(P[(i-1+n)%n], P[i], P[(i+1)%n], P[(i+2)%n], 60));
    // start at control point #1
    const startIdx = 60;
    dense = dense.slice(startIdx).concat(dense.slice(0, startIdx));
    // resample every DS metres
    const cum = [0];
    for(let i=1;i<=dense.length;i++){ const a = dense[i-1], b = dense[i % dense.length]; cum.push(cum[i-1] + Math.hypot(b[0]-a[0], b[1]-a[1], b[2]-a[2])); }
    const total = cum[cum.length-1];
    const N = Math.round(total / DS);
    const ds = total / N;
    const px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N);
    let j = 0;
    for(let i=0;i<N;i++){
      const s = i * ds;
      while(cum[j+1] < s) j++;
      const a = dense[j], b = dense[(j+1) % dense.length], t = (s - cum[j]) / Math.max(1e-6, cum[j+1] - cum[j]);
      px[i] = lerp(a[0], b[0], t); py[i] = lerp(a[1], b[1], t); pz[i] = lerp(a[2], b[2], t);
    }
    // heights: smooth a little more (no kinks on the ramps up to the highway)
    const sm = (arr, r)=>{ const o = new Float32Array(N); for(let i=0;i<N;i++){ let s = 0, w = 0; for(let k=-r;k<=r;k++){ const ww = 1 - Math.abs(k)/(r+1); s += arr[(i+k+N)%N]*ww; w += ww; } o[i] = s/w; } return o; };
    const ys = sm(py, 12); for(let i=0;i<N;i++) ys[i] = Math.max(0, ys[i]);
    return { N, ds, L: total, px, py: ys, pz };
  }

  function buildTrack(){
    const C = buildCentre(), N = C.N;
    const T = Object.assign(C, {
      tx: new Float32Array(N), ty: new Float32Array(N), tz: new Float32Array(N),
      rx: new Float32Array(N), ry: new Float32Array(N), rz: new Float32Array(N),
      ux: new Float32Array(N), uy: new Float32Array(N), uz: new Float32Array(N),
      bank: new Float32Array(N), curv: new Float32Array(N), half: HALF,
    });
    const at = (i)=> (i + N) % N;
    for(let i=0;i<N;i++){
      const a = at(i-1), b = at(i+1);
      let x = C.px[b]-C.px[a], y = C.py[b]-C.py[a], z = C.pz[b]-C.pz[a]; const l = Math.hypot(x, y, z);
      T.tx[i] = x/l; T.ty[i] = y/l; T.tz[i] = z/l;
    }
    // signed curvature in the ground plane (+ = turning left)
    for(let i=0;i<N;i++){
      const a = at(i-3), b = at(i+3);
      const h0 = Math.atan2(T.tx[a], T.tz[a]), h1 = Math.atan2(T.tx[b], T.tz[b]);
      let dh = h1 - h0; while(dh > Math.PI) dh -= TAU; while(dh < -Math.PI) dh += TAU;
      T.curv[i] = dh / (6 * C.ds);
    }
    // banking into the corners, smoothed
    const raw = new Float32Array(N);
    for(let i=0;i<N;i++) raw[i] = clamp(T.curv[i] * 14, -0.11, 0.11);
    for(let i=0;i<N;i++){ let s = 0, w = 0; for(let k=-20;k<=20;k++){ const ww = 1 - Math.abs(k)/21; s += raw[at(i+k)]*ww; w += ww; } T.bank[i] = s/w; }
    for(let i=0;i<N;i++){
      // right = forward x up (car faces +Z with +X on its left, so "right" is -X in local space)
      const tx = T.tx[i], tz = T.tz[i]; const hl = Math.hypot(tx, tz);
      let rx = -tz/hl, rz = tx/hl;            // flat right
      const b = T.bank[i];                     // + bank lifts the outside of a left turn (the right edge)
      const ry = Math.sin(b); rx *= Math.cos(b); rz *= Math.cos(b);
      T.rx[i] = rx; T.ry[i] = ry; T.rz[i] = rz;
      // up = right x forward
      const fx = T.tx[i], fy = T.ty[i], fz = T.tz[i];
      let ux = ry*fz - rz*fy, uy = rz*fx - rx*fz, uz = rx*fy - ry*fx; const ul = Math.hypot(ux, uy, uz) || 1;
      if(uy < 0){ ux = -ux; uy = -uy; uz = -uz; }
      T.ux[i] = ux/ul; T.uy[i] = uy/ul; T.uz[i] = uz/ul;
    }
    // features, by distance from the start line
    const sAt = (x, z)=>{ let best = 0, bd = 1e18; for(let i=0;i<N;i++){ const d = (C.px[i]-x)**2 + (C.pz[i]-z)**2; if(d < bd){ bd = d; best = i; } } return best * C.ds; };
    T.tunnel = [sAt(640, -362), sAt(300, -400)];
    T.ramps = [
      // straight jump in the middle lanes, coming down off the highway
      { s: sAt(0, -200), len: 16, d0: -4.2, d1: 4.2, h0: 1.6, h1: 1.6, kind:'jump' },
      // twisted ramp on the right lanes: the outer edge is higher -> barrel roll
      { s: sAt(0, 170), len: 18, d0: 3.0, d1: 9.4, h0: 0.3, h1: 2.4, kind:'roll' },
    ];
    T.startS = 0;
    T.grid = [];
    for(let k=0;k<6;k++) T.grid.push({ s: T.L - 12 - k * 9, d: (k % 2 ? 1 : -1) * 3.2 + (k % 3 - 1) * 0.0 });
    return T;
  }

  // nearest centre sample to (x, z), searching near a previous index when we have one
  function locate(T, x, z, hint){
    const N = T.N;
    let best = -1, bd = 1e18;
    if(hint != null && hint >= 0){
      for(let k=-40;k<=40;k++){ const i = (hint + k + N) % N; const d = (T.px[i]-x)**2 + (T.pz[i]-z)**2; if(d < bd){ bd = d; best = i; } }
      if(bd > 60*60) best = -1;
    }
    if(best < 0){ bd = 1e18; for(let i=0;i<N;i+=2){ const d = (T.px[i]-x)**2 + (T.pz[i]-z)**2; if(d < bd){ bd = d; best = i; } } }
    if(best < 0) best = hint >= 0 ? hint : 0;
    const i = best;
    const dx = x - T.px[i], dz = z - T.pz[i];
    const hl = Math.hypot(T.tx[i], T.tz[i]) || 1;
    const along = (dx * T.tx[i] + dz * T.tz[i]) / hl;
    const rl = Math.hypot(T.rx[i], T.rz[i]) || 1;
    const d = (dx * T.rx[i] + dz * T.rz[i]) / rl;
    let s = i * T.ds + along; if(s < 0) s += T.L; if(s >= T.L) s -= T.L;
    return { i, s, d };
  }
  // interpolated frame at distance s
  function frame(T, s, out){
    out = out || {};
    s = ((s % T.L) + T.L) % T.L;
    const f = s / T.ds, i = Math.floor(f) % T.N, j = (i + 1) % T.N, t = f - Math.floor(f);
    for(const k of ['px','py','pz','tx','ty','tz','rx','ry','rz','ux','uy','uz','bank','curv']) out[k] = lerp(T[k][i], T[k][j], t);
    out.i = i;
    return out;
  }
  // road height (and normal) at (s, d), including ramps
  const _f = {};
  function surface(T, s, d, out){
    out = out || {};
    const f = frame(T, s, _f);
    const rl = Math.hypot(f.rx, f.rz) || 1;
    let y = f.py + (f.ry / rl) * d;
    let nx = f.ux, ny = f.uy, nz = f.uz, ramp = null, lip = false;
    for(const r of T.ramps){
      let ds = s - r.s; if(ds < -T.L/2) ds += T.L; if(ds > T.L/2) ds -= T.L;
      if(ds < 0 || ds > r.len || d < r.d0 - 0.2 || d > r.d1 + 0.2) continue;
      const u = clamp((d - r.d0) / (r.d1 - r.d0), 0, 1);
      // a kicker: steepest at the lip, so you fly off it
      const k = ds / r.len, H = lerp(r.h0, r.h1, u);
      y += H * Math.pow(k, 1.6); ramp = r; lip = ds > r.len - 1.2;
      // slope -> tilt the normal (pitch up, and roll for the twisted one)
      const slope = H * 1.6 * Math.pow(k, 0.6) / r.len;
      const roll = (r.h1 - r.h0) / (r.d1 - r.d0) * Math.pow(k, 1.6);
      nx -= f.tx * slope + f.rx * roll; nz -= f.tz * slope + f.rz * roll;
      const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      break;
    }
    out.y = y; out.nx = nx; out.ny = ny; out.nz = nz; out.ramp = ramp; out.lip = lip; out.f = f;
    return out;
  }
  W.locate = locate; W.frame = frame; W.surface = surface; W.track = buildTrack; W.sweep = (...a)=> sweep(...a);   // (the last two: for NeoNitro's country on the continent, lobby-country-race.js)

  // ------------------------------------------------------------------ textures (drawn once)
  function canvas(w, h){ const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function noiseFill(ctx, w, h, base, amp, seed){
    const r = rng(seed), img = ctx.createImageData(w, h), d = img.data;
    for(let i=0;i<w*h;i++){ const v = base + (r() - 0.5) * amp; d[i*4] = d[i*4+1] = d[i*4+2] = clamp(v, 0, 255); d[i*4+3] = 255; }
    ctx.putImageData(img, 0, 0);
  }
  function tex(c, repeat, srgb){
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if(repeat) t.repeat.set(repeat[0], repeat[1]);
    if(srgb) t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 8;
    return t;
  }
  function roadTextures(){
    const S = 1024;
    // colour: dark asphalt with aggregate, tyre-polished lanes, white lines, yellow edge lines
    const c = canvas(S, S), x = c.getContext('2d');
    noiseFill(x, S, S, 50, 18, 7);
    const r = rng(11);
    for(let i=0;i<7000;i++){ const v = 38 + r()*50; x.fillStyle = `rgba(${v},${v},${v+3},${0.25 + r()*0.3})`; x.fillRect(r()*S, r()*S, 1 + r()*1.8, 1 + r()*1.8); }
    // darker tyre lanes (where everyone drives)
    const lane = (u0, u1, a)=>{ const g = x.createLinearGradient(u0*S, 0, u1*S, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(u0*S, 0, (u1-u0)*S, S); };
    for(let k=0;k<5;k++){ lane(0.04 + k*0.2, 0.11 + k*0.2, 0.18); lane(0.09 + k*0.2, 0.16 + k*0.2, 0.18); }
    // cracks/patches
    for(let i=0;i<14;i++){ x.fillStyle = `rgba(20,20,22,${0.15 + r()*0.2})`; x.fillRect(r()*S, r()*S, 40 + r()*140, 30 + r()*120); }
    // lines (u: 0 = left edge -10 m, 1 = right edge +10 m; v: 20 m)
    const um = (m)=> (m + HALF) / (2*HALF) * S;
    x.fillStyle = '#e9e3c8';
    x.fillRect(um(-9.75), 0, 0.15/20*S, S); x.fillRect(um(9.6), 0, 0.15/20*S, S);
    x.fillStyle = '#f2f2ee';
    for(const m of [-6, -2, 2, 6]) x.fillRect(um(m) - 0.06/20*S, 0.1*S, 0.12/20*S, 0.3*S);
    // wear on the paint
    for(let i=0;i<4000;i++){ x.fillStyle = 'rgba(60,60,60,0.5)'; x.fillRect(r()*S, r()*S, 1.5, 1.5); }
    const map = tex(c, null, true);
    // normal: from a height made of the same noise
    const n = canvas(512, 512), nx = n.getContext('2d');
    const r2 = rng(3), H = new Float32Array(512*512);
    for(let i=0;i<H.length;i++) H[i] = r2();
    for(let k=0;k<2;k++){ const H2 = new Float32Array(H.length); for(let yy=0;yy<512;yy++) for(let xx=0;xx<512;xx++){ let s = 0; for(let a=-1;a<=1;a++) for(let b=-1;b<=1;b++) s += H[((yy+a+512)%512)*512 + (xx+b+512)%512]; H2[yy*512+xx] = s/9; } H.set(H2); }
    const img = nx.createImageData(512, 512);
    for(let yy=0;yy<512;yy++) for(let xx=0;xx<512;xx++){
      const hL = H[yy*512 + (xx+511)%512], hR = H[yy*512 + (xx+1)%512], hD = H[((yy+511)%512)*512 + xx], hU = H[((yy+1)%512)*512 + xx];
      let vx = (hL - hR) * 6, vy = (hD - hU) * 6, vz = 1; const l = Math.hypot(vx, vy, vz);
      const o = (yy*512 + xx)*4; img.data[o] = (vx/l*0.5+0.5)*255; img.data[o+1] = (vy/l*0.5+0.5)*255; img.data[o+2] = (vz/l*0.5+0.5)*255; img.data[o+3] = 255;
    }
    nx.putImageData(img, 0, 0);
    const normal = tex(n, [4, 4]);
    // roughness: polished lanes and damp patches are smoother (they reflect the city)
    const rc = canvas(256, 256), rx = rc.getContext('2d');
    noiseFill(rx, 256, 256, 165, 50, 21);
    for(let i=0;i<10;i++){ const g = rx.createRadialGradient(r()*256, r()*256, 0, r()*256, r()*256, 30 + r()*60); g.addColorStop(0, 'rgba(40,40,40,0.8)'); g.addColorStop(1, 'rgba(40,40,40,0)'); rx.fillStyle = g; rx.fillRect(0, 0, 256, 256); }
    const rough = tex(rc);
    return { map, normal, rough };
  }
  function stripeTex(a, b, n){
    const c = canvas(256, 64), x = c.getContext('2d');
    x.fillStyle = a; x.fillRect(0, 0, 256, 64);
    x.fillStyle = b; for(let i=-2;i<n*2;i++){ x.beginPath(); x.moveTo(i*256/n, 0); x.lineTo(i*256/n + 32, 0); x.lineTo(i*256/n + 32 - 64, 64); x.lineTo(i*256/n - 64, 64); x.fill(); }
    return tex(c, null, true);
  }
  function glowTex(inner, outer){
    const c = canvas(128, 128), x = c.getContext('2d');
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, inner); g.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.55)')); g.addColorStop(1, outer);
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  W.glowTex = glowTex;
  function palmTex(){
    const c = canvas(256, 256), x = c.getContext('2d');
    x.translate(128, 128);
    for(let k=0;k<9;k++){
      x.save(); x.rotate(k / 9 * TAU);
      x.strokeStyle = '#2e5a23'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(60, -10, 124, 18); x.stroke();
      for(let i=6;i<120;i+=6){ const y = (i/124)**2 * 18 - i*0.08; x.strokeStyle = i % 12 ? '#3f7a2c' : '#2b5b20'; x.lineWidth = 2; x.beginPath(); x.moveTo(i, y); x.lineTo(i + 8, y - 26 + i*0.12); x.moveTo(i, y); x.lineTo(i + 8, y + 22 - i*0.1); x.stroke(); }
      x.restore();
    }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }

  // ------------------------------------------------------------------ geometry helpers
  // a strip that follows the track: cols = [[d, h], ...] across, one row per sample step
  function sweep(T, s0, s1, step, cols, opts){
    opts = opts || {};
    const pos = [], uv = [], idx = [];
    const rows = [], nrm = [];
    let s = s0, len = s1 - s0; if(len <= 0) len += T.L;
    const n = Math.max(1, Math.round(len / step));
    const f = {};
    for(let r=0;r<=n;r++){
      const ss = s0 + len * r / n;
      frame(T, ss, f);
      const rl = Math.hypot(f.rx, f.rz) || 1;
      for(let c=0;c<cols.length;c++){
        const [d, h] = cols[c];
        const yb = opts.flat ? f.py : f.py + (f.ry/rl) * d;
        const x = f.px + (f.rx/rl) * d, z = f.pz + (f.rz/rl) * d;
        const y = (opts.absY ? 0 : yb) + h + (opts.lift || 0);
        pos.push(x, opts.ground ? h : y, z);
        if(opts.trackNormals) nrm.push(f.ux, f.uy, f.uz);
        uv.push(opts.u ? opts.u[c] : c / (cols.length - 1), (ss - s0) / (opts.vScale || 20));
      }
      rows.push(ss);
    }
    const C = cols.length;
    for(let r=0;r<n;r++) for(let c=0;c<C-1;c++){
      const a = r*C + c, b = a + 1, cc = a + C, dd = cc + 1;
      if(opts.flip) idx.push(a, cc, b, b, cc, dd); else idx.push(a, b, cc, b, dd, cc);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    if(opts.trackNormals) g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); else g.computeVertexNormals();
    return g;
  }
  function inRange(T, s, a, b){ let x = s - a; if(x < 0) x += T.L; let len = b - a; if(len < 0) len += T.L; return x <= len; }

  // ------------------------------------------------------------------ moods
  const MOODS = {
    night: { sky0: 0x02040b, sky1: 0x0b1633, horizon: 0x3a2a55, glow: 0xff7a3a, fog: 0x0b1020, fogD: 0.00085, hemi: [0x4a5c8a, 0x1a1410, 0.55], sun: [0x9fb2ff, 0.45], sunDir: [-0.35, 0.55, -0.6], windows: 1.0, lamps: 1.0, stars: 1, exposure: 1.0, bloom: 0.95, threshold: 1.0 },
    sunset: { sky0: 0x24427e, sky1: 0xd9826a, horizon: 0xffb268, glow: 0xff7428, fog: 0xd99868, fogD: 0.00042, hemi: [0xffcfa8, 0x2a2018, 0.5], sun: [0xffa050, 1.7], sunDir: [-0.75, 0.12, -0.55], windows: 0.3, lamps: 0.35, stars: 0, exposure: 0.9, bloom: 0.45, threshold: 1.8 },
  };
  W.MOODS = MOODS;

  function skyMaterial(m){
    return new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { c0: { value: new THREE.Color(m.sky0) }, c1: { value: new THREE.Color(m.sky1) }, ch: { value: new THREE.Color(m.horizon) }, cg: { value: new THREE.Color(m.glow) },
        sunDir: { value: new THREE.Vector3().fromArray(m.sunDir).normalize() }, stars: { value: m.stars }, night: { value: m.stars } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: `
        uniform vec3 c0, c1, ch, cg, sunDir; uniform float stars, night; varying vec3 vDir;
        float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        void main(){
          vec3 d = normalize(vDir); float e = d.y;
          vec3 col = mix(c1, c0, smoothstep(0.0, 0.55, e));
          col = mix(col, ch, pow(1.0 - clamp(e, 0.0, 1.0), 6.0));
          float sd = max(dot(d, sunDir), 0.0);
          col += cg * pow(1.0 - clamp(abs(e), 0.0, 1.0), 10.0) * (0.25 + 0.75 * pow(sd, 3.0)) * 0.6;
          // moon / sun disc
          col += mix(vec3(1.6, 1.0, 0.55) * 2.2, vec3(0.9, 0.95, 1.1) * 2.5, night) * smoothstep(0.9990, 0.9995, sd);
          col += mix(vec3(1.0, 0.55, 0.25), vec3(0.5, 0.6, 0.9), night) * pow(sd, 40.0) * (night > 0.5 ? 0.25 : 0.55);
          if(stars > 0.0 && e > 0.02){
            vec3 g = floor(d * 380.0); float h = hash(g);
            float tw = step(0.9965, h) * smoothstep(0.02, 0.25, e) * (0.5 + 0.5 * hash(g + 3.1));
            col += vec3(0.9, 0.95, 1.0) * tw * 1.4;
          }
          if(e < 0.0) col = mix(ch, vec3(0.02), clamp(-e * 6.0, 0.0, 1.0)) * 0.6;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
  }

  // ------------------------------------------------------------------ build everything
  W.build = function(scene, renderer, moodName, quality){
    const m = MOODS[moodName] || MOODS.night;
    const hi = quality !== 'low';
    const T = buildTrack();
    const root = new THREE.Group(); root.name = 'raceWorld'; scene.add(root);
    const upd = []; // per-frame updaters
    scene.fog = new THREE.FogExp2(m.fog, m.fogD);
    scene.background = new THREE.Color(m.fog);

    // sky
    const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 16), skyMaterial(m));
    sky.frustumCulled = false; sky.renderOrder = -10; root.add(sky);
    // lights
    const hemi = new THREE.HemisphereLight(m.hemi[0], m.hemi[1], m.hemi[2]); root.add(hemi);
    const sun = new THREE.DirectionalLight(m.sun[0], m.sun[1]); sun.position.fromArray(m.sunDir).multiplyScalar(300); root.add(sun); root.add(sun.target);
    T.sun = sun; T.hemi = hemi; T.mood = m;

    // ---------------- road
    const rt = roadTextures();
    const roadMat = new THREE.MeshStandardMaterial({ map: rt.map, normalMap: rt.normal, normalScale: new THREE.Vector2(0.22, 0.22), roughnessMap: rt.rough, roughness: moodName === 'night' ? 0.74 : 0.88, metalness: 0.0, envMapIntensity: moodName === 'night' ? 0.5 : 0.4 });
    roadMat.onBeforeCompile = (sh)=>{
      // the normal/roughness maps tile 4x finer than the paint
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <normal_fragment_maps>', `
          vec3 mapN = texture2D( normalMap, vUv * 4.0 ).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale;
          #ifdef USE_TANGENT
            normal = normalize( vTBN * mapN );
          #else
            normal = perturbNormal2Arb( -vViewPosition, normal, mapN, faceDirection );
          #endif`)
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness; vec4 texelRoughness = texture2D( roughnessMap, vUv * vec2(2.0, 1.0) ); roughnessFactor = clamp(roughnessFactor * mix(0.82, 1.15, texelRoughness.g), 0.0, 1.0);`);
    };
    const cols = []; for(let k=0;k<=10;k++) cols.push([-HALF + k * 2, 0]);
    const road = new THREE.Mesh(sweep(T, 0, T.L, 2, cols, { vScale: 20, trackNormals: true }), roadMat);
    road.receiveShadow = true; road.name = 'road'; root.add(road);
    // kerb + shoulder strips (concrete), and the barriers
    const conc = new THREE.MeshStandardMaterial({ color: moodName === 'night' ? 0x8d8a84 : 0x77736c, roughness: 0.92, side: THREE.DoubleSide });
    const barrierMat = new THREE.MeshStandardMaterial({ color: moodName === 'night' ? 0x77746e : 0x8f8b83, roughness: 0.85, side: THREE.DoubleSide });
    for(const side of [-1, 1]){
      const sh = [[side*HALF, 0], [side*(HALF+1.0), 0]];
      root.add(new THREE.Mesh(sweep(T, 0, T.L, 4, side < 0 ? sh.slice().reverse() : sh, { vScale: 4 }), conc));
      const bd = side * (HALF + 1.0);
      const prof = [[0, 0], [0.08, 0.12], [0.22, 0.3], [0.3, 0.95], [0.55, 0.95], [0.6, 0]].map(([o, h])=> [bd + side * o, h]);
      const g = sweep(T, 0, T.L, 4, side < 0 ? prof : prof.slice().reverse(), { vScale: 6 });
      const b = new THREE.Mesh(g, barrierMat); root.add(b);
      // neon strip along the top of the barrier (cyan on the left, magenta on the right)
      const neon = new THREE.MeshBasicMaterial({ color: side < 0 ? 0x29e7ff : 0xff3df0, toneMapped: false, side: THREE.DoubleSide });
      neon.color.multiplyScalar(moodName === 'night' ? 2.2 : 1.2);
      const ns = [[bd + side*0.28, 0.9], [bd + side*0.28, 0.98]];
      root.add(new THREE.Mesh(sweep(T, 0, T.L, 4, side < 0 ? ns : ns.slice().reverse(), { vScale: 6 }), neon));
    }
    // elevated sections: deck sides, underside and pillars
    {
      const deck = new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: 0.9, side: THREE.DoubleSide });
      const segs = []; let inn = false, a = 0;
      for(let i=0;i<=T.N;i++){ const up = T.py[i % T.N] > 0.8; if(up && !inn){ inn = true; a = i; } if((!up || i === T.N) && inn){ inn = false; segs.push([a*T.ds, i*T.ds]); } }
      const pillars = [];
      for(const [s0, s1] of segs){
        for(const side of [-1, 1]){
          const skirt = [[side*(HALF+1.6), 0], [side*(HALF+1.6), -1.4]];
          root.add(new THREE.Mesh(sweep(T, s0, s1, 4, side < 0 ? skirt.slice().reverse() : skirt, { vScale: 6 }), deck));
        }
        const under = [[-(HALF+1.6), -1.4], [HALF+1.6, -1.4]];
        root.add(new THREE.Mesh(sweep(T, s0, s1, 4, under, { flip: true }), deck));
        for(let s=s0+10; s<s1-6; s+=30){ const f = frame(T, s); if(f.py > 2.5) pillars.push(f); }
      }
      const pg = new THREE.CylinderGeometry(1.4, 1.6, 1, 16); pg.translate(0, 0.5, 0);
      const pm = new THREE.InstancedMesh(pg, deck, pillars.length);
      const M = new THREE.Matrix4();
      pillars.forEach((f, k)=>{ M.makeScale(1, f.py - 1.3, 1); M.setPosition(f.px, 0, f.pz); pm.setMatrixAt(k, M); });
      root.add(pm);
    }
    // ---------------- ramps (yellow/black chevrons)
    {
      const rm = new THREE.MeshStandardMaterial({ map: stripeTex('#f6c400', '#161616', 6), roughness: 0.6, metalness: 0.1 });
      const side = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.8 });
      for(const r of T.ramps){
        const pos = [], uv = [], idx = [];
        const NL = 8, NW = 4, f = {};
        const at = (sl, wl)=>{ const s = r.s + r.len * sl / NL; const d = lerp(r.d0, r.d1, wl / NW); const sf = surface(T, s, d); frame(T, s, f); const rl = Math.hypot(f.rx, f.rz); return [f.px + f.rx/rl*d, sf.y + 0.02, f.pz + f.rz/rl*d, f.py + (f.ry/rl)*d]; };
        for(let a=0;a<=NL;a++) for(let b=0;b<=NW;b++){ const p = at(a, b); pos.push(p[0], p[1], p[2]); uv.push(b/NW*3, a/NL); }
        for(let a=0;a<NL;a++) for(let b=0;b<NW;b++){ const i0 = a*(NW+1)+b; idx.push(i0, i0+1, i0+NW+1, i0+1, i0+NW+2, i0+NW+1); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
        root.add(new THREE.Mesh(g, rm));
        // back face + sides down to the road
        const bp = [], bi = [];
        for(let b=0;b<=NW;b++){ const p = at(NL, b); bp.push(p[0], p[1], p[2], p[0], p[3], p[2]); }
        for(let b=0;b<NW;b++){ const i0 = b*2; bi.push(i0, i0+1, i0+2, i0+1, i0+3, i0+2); }
        for(const b of [0, NW]){ const base = bp.length/3; for(let a=0;a<=NL;a++){ const p = at(a, b); bp.push(p[0], p[1], p[2], p[0], p[3], p[2]); } for(let a=0;a<NL;a++){ const i0 = base + a*2; bi.push(i0, i0+2, i0+1, i0+1, i0+2, i0+3); } }
        const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); g2.setIndex(bi); g2.computeVertexNormals();
        const sm = side.clone(); sm.side = THREE.DoubleSide;
        root.add(new THREE.Mesh(g2, sm));
        // arrows painted on the road before it
        const arrow = new THREE.Mesh(new THREE.PlaneGeometry(r.d1 - r.d0, 6), new THREE.MeshBasicMaterial({ map: stripeTex('rgba(246,196,0,0.0)', '#f6c400', 3), transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
        const fa = frame(T, r.s - 14); const dm = (r.d0 + r.d1)/2; const rl = Math.hypot(fa.rx, fa.rz);
        arrow.position.set(fa.px + fa.rx/rl*dm, fa.py + 0.03, fa.pz + fa.rz/rl*dm);
        arrow.rotation.set(-Math.PI/2, 0, Math.atan2(fa.tx, fa.tz) + Math.PI); root.add(arrow);
      }
    }
    // ---------------- tunnel
    {
      const [t0, t1] = T.tunnel;
      const wall = new THREE.MeshStandardMaterial({ color: 0x9c968c, roughness: 0.7, metalness: 0.0, side: THREE.DoubleSide });
      const tile = (()=>{ const c = canvas(128, 128), x = c.getContext('2d'); x.fillStyle = '#c9c4b8'; x.fillRect(0,0,128,128); x.strokeStyle = '#8e897f'; x.lineWidth = 2; for(let i=0;i<=128;i+=32){ x.beginPath(); x.moveTo(i,0); x.lineTo(i,128); x.moveTo(0,i); x.lineTo(128,i); x.stroke(); } return tex(c, null, true); })();
      wall.map = tile;
      for(const side of [-1, 1]){
        const w = [[side*(HALF+1.7), 0], [side*(HALF+1.7), 7.2]];
        root.add(new THREE.Mesh(sweep(T, t0, t1, 4, side < 0 ? w.slice().reverse() : w, { vScale: 4, u: [0, 2] }), wall));
      }
      const ceil = new THREE.MeshStandardMaterial({ color: 0x2c2b29, roughness: 0.9, side: THREE.DoubleSide });
      root.add(new THREE.Mesh(sweep(T, t0, t1, 4, [[HALF+1.7, 7.2], [-(HALF+1.7), 7.2]], {}), ceil));
      // light strips
      const lg = new THREE.BoxGeometry(0.5, 0.12, 3.2);
      const lm = new THREE.MeshBasicMaterial({ color: 0xffe3b0, toneMapped: false }); lm.color.multiplyScalar(3.2);
      let len = t1 - t0; if(len < 0) len += T.L;
      const cnt = Math.floor(len / 6) * 2;
      const L = new THREE.InstancedMesh(lg, lm, cnt);
      const M = new THREE.Matrix4(), q = new THREE.Quaternion(), f = {};
      let k = 0;
      for(let s = 0; s < len && k < cnt; s += 6){ frame(T, t0 + s, f); const rl = Math.hypot(f.rx, f.rz); for(const d of [-4.5, 4.5]){ q.setFromAxisAngle(new THREE.Vector3(0,1,0), Math.atan2(f.tx, f.tz)); M.compose(new THREE.Vector3(f.px + f.rx/rl*d, f.py + 7.05, f.pz + f.rz/rl*d), q, new THREE.Vector3(1,1,1)); L.setMatrixAt(k++, M); } }
      L.count = k; root.add(L);
      // portals
      for(const s of [t0, t1]){ const fp = frame(T, s); const g = new THREE.Mesh(new THREE.BoxGeometry(2*HALF + 6, 3, 1.2), wall); g.position.set(fp.px, fp.py + 8.6, fp.pz); g.rotation.y = Math.atan2(fp.tx, fp.tz); root.add(g); }
    }

    // ---------------- ground, sidewalks, sea
    {
      const gc = canvas(512, 512), gx = gc.getContext('2d');
      noiseFill(gx, 512, 512, moodName === 'night' ? 92 : 150, 40, 5);
      const r = rng(9);
      for(let i=0;i<300;i++){ gx.fillStyle = `rgba(${170+r()*40},${140+r()*30},${100+r()*20},0.18)`; gx.beginPath(); gx.arc(r()*512, r()*512, 6 + r()*40, 0, TAU); gx.fill(); }
      const gt = tex(gc, [400, 400], true);
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshStandardMaterial({ map: gt, color: moodName === 'night' ? 0x5e564a : 0xc2ad8c, roughness: 0.97 }));
      ground.rotation.x = -Math.PI/2; ground.position.set(400, -0.3, 0); ground.receiveShadow = true; root.add(ground);
      // pavement next to the road where it's at ground level
      const pave = new THREE.MeshStandardMaterial({ color: moodName === 'night' ? 0x5c5852 : 0x7d776d, roughness: 0.88, side: THREE.DoubleSide });
      for(const side of [-1, 1]){
        const pv = [[side*(HALF+1.6), -0.02], [side*(HALF+14), -0.02]];
        root.add(new THREE.Mesh(sweep(T, 0, T.L, 6, side < 0 ? pv.slice().reverse() : pv, { flat: true, vScale: 6 }), pave));
      }
      // the sea west of the marina straight
      const wn = (()=>{ const c = canvas(256, 256), x = c.getContext('2d'); const img = x.createImageData(256, 256); const rr = rng(77);
        const H = new Float32Array(256*256); for(let i=0;i<H.length;i++) H[i] = rr();
        for(let it=0; it<3; it++){ const H2 = new Float32Array(H.length); for(let y=0;y<256;y++) for(let xx=0;xx<256;xx++){ let s=0; for(let a=-2;a<=2;a++) s += H[((y+a+256)%256)*256 + xx] + H[y*256 + (xx+a+256)%256]; H2[y*256+xx] = s/10; } H.set(H2); }
        for(let y=0;y<256;y++) for(let xx=0;xx<256;xx++){ const hx = H[y*256+(xx+1)%256] - H[y*256+(xx+255)%256], hy = H[((y+1)%256)*256+xx] - H[((y+255)%256)*256+xx]; const v = [-hx*14, -hy*14, 1]; const l = Math.hypot(...v); const o = (y*256+xx)*4; img.data[o] = (v[0]/l*0.5+0.5)*255; img.data[o+1] = (v[1]/l*0.5+0.5)*255; img.data[o+2] = (v[2]/l*0.5+0.5)*255; img.data[o+3] = 255; }
        x.putImageData(img, 0, 0); return tex(c, [60, 60]); })();
      const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: moodName === 'night' ? 0x061220 : 0x1d4a66, roughness: 0.06, metalness: 0.0, normalMap: wn, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.6 }));
      sea.rotation.x = -Math.PI/2; sea.position.set(-3060, 0.02, 0); root.add(sea);
      upd.push((dt, t)=>{ wn.offset.set(t * 0.004, t * 0.0025); });
      // marina promenade
      const prom = new THREE.Mesh(new THREE.BoxGeometry(8, 0.6, 1600), pave); prom.position.set(-58, 0.2, 40); root.add(prom);
    }

    // ---------------- street lamps + light pools on the road
    {
      const poleG = new THREE.CylinderGeometry(0.12, 0.16, 1, 8); poleG.translate(0, 0.5, 0);
      const armG = new THREE.BoxGeometry(0.16, 0.16, 1); armG.translate(0, 0, 0.5);
      const headG = new THREE.BoxGeometry(0.5, 0.18, 1.1);
      const poleM = new THREE.MeshStandardMaterial({ color: 0x4a4d52, roughness: 0.5, metalness: 0.7 });
      const headM = new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false }); headM.color.multiplyScalar(4 * m.lamps + 0.3);
      const spots = [];
      const f = {};
      for(let s=8; s<T.L; s+=42){
        if(inRange(T, s, T.tunnel[0] - 10, T.tunnel[1] + 10)) continue;
        for(const side of [-1, 1]){ frame(T, s + (side > 0 ? 21 : 0), f); spots.push({ f: Object.assign({}, f), side }); }
      }
      const n = spots.length;
      const poles = new THREE.InstancedMesh(poleG, poleM, n), arms = new THREE.InstancedMesh(armG, poleM, n), heads = new THREE.InstancedMesh(headG, headM, n);
      const M = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0,1,0);
      const pools = [];
      spots.forEach((sp, k)=>{
        const ff = sp.f, rl = Math.hypot(ff.rx, ff.rz), d = sp.side * (HALF + 1.3);
        const x = ff.px + ff.rx/rl*d, z = ff.pz + ff.rz/rl*d, yb = ff.py + (ff.ry/rl)*d;
        const yaw = Math.atan2(-sp.side*ff.rx, -sp.side*ff.rz);
        M.compose(new THREE.Vector3(x, yb + 0.9, z), q.identity(), new THREE.Vector3(1, 10.5, 1)); poles.setMatrixAt(k, M);
        q.setFromAxisAngle(Y, yaw);
        M.compose(new THREE.Vector3(x, yb + 11.3, z), q, new THREE.Vector3(1, 1, 3.2)); arms.setMatrixAt(k, M);
        const hx = x - sp.side*ff.rx/rl*3.2, hz = z - sp.side*ff.rz/rl*3.2;
        M.compose(new THREE.Vector3(hx, yb + 11.15, hz), q, new THREE.Vector3(1, 1, 1)); heads.setMatrixAt(k, M);
        pools.push([hx, ff.py + 0.04, hz]);
      });
      root.add(poles, arms, heads);
      // warm pools of light painted onto the road (cheap "street lights")
      const pg = new THREE.PlaneGeometry(1, 1); pg.rotateX(-Math.PI/2);
      const pm = new THREE.MeshBasicMaterial({ map: glowTex('rgba(255,228,190,1)', 'rgba(255,215,170,0)'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.16 * m.lamps, polygonOffset: true, polygonOffsetFactor: -4 });
      const P = new THREE.InstancedMesh(pg, pm, pools.length);
      pools.forEach((p, k)=>{ M.compose(new THREE.Vector3(p[0], p[1], p[2]), q.identity(), new THREE.Vector3(22, 1, 22)); P.setMatrixAt(k, M); });
      P.renderOrder = 2; root.add(P);
      T.lampHeads = pools;
    }

    // ---------------- palm trees
    {
      const trunkG = new THREE.CylinderGeometry(0.22, 0.36, 1, 7, 4); trunkG.translate(0, 0.5, 0);
      const trunkM = new THREE.MeshStandardMaterial({ color: 0x6b5338, roughness: 0.95 });
      const frondG = new THREE.PlaneGeometry(9, 9); frondG.rotateX(-Math.PI/2);
      const frondM = new THREE.MeshStandardMaterial({ map: palmTex(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.8 });
      const spots = [], f = {}, r = rng(42);
      for(let s=20; s<T.L; s+=26){
        frame(T, s, f);
        if(f.py > 0.6 || inRange(T, s, T.tunnel[0] - 20, T.tunnel[1] + 20)) continue;
        for(const side of [-1, 1]){ if(r() < 0.25) continue; const rl = Math.hypot(f.rx, f.rz); const d = side * (HALF + 7 + r()*4); spots.push([f.px + f.rx/rl*d, 0, f.pz + f.rz/rl*d, 7 + r()*5, r()*TAU]); }
      }
      const tr = new THREE.InstancedMesh(trunkG, trunkM, spots.length), fr = new THREE.InstancedMesh(frondG, frondM, spots.length * 2);
      const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      spots.forEach((p, k)=>{
        M.compose(new THREE.Vector3(p[0], 0, p[2]), q.identity(), new THREE.Vector3(1, p[3], 1)); tr.setMatrixAt(k, M);
        for(let j=0;j<2;j++){ e.set((j ? 0.25 : -0.18), p[4] + j*0.7, j ? 0.2 : -0.1); q.setFromEuler(e); M.compose(new THREE.Vector3(p[0], p[3] - 0.2 - j*0.5, p[2]), q, new THREE.Vector3(1 - j*0.15, 1, 1 - j*0.15)); fr.setMatrixAt(k*2 + j, M); }
      });
      tr.castShadow = true; root.add(tr, fr);
    }

    // ---------------- the city
    const city = buildCity(T, m, root, moodName);
    // the start/finish gantry
    {
      const f = frame(T, 0);
      const g = new THREE.Group(); g.position.set(f.px, f.py, f.pz); g.rotation.y = Math.atan2(f.tx, f.tz);
      const steel = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.4, metalness: 0.8 });
      for(const x of [-(HALF+2), HALF+2]){ const p = new THREE.Mesh(new THREE.BoxGeometry(0.8, 9, 0.8), steel); p.position.set(x, 4.5, 0); g.add(p); }
      const c = canvas(1024, 128), x = c.getContext('2d');
      for(let i=0;i<32;i++) for(let j=0;j<4;j++){ x.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f4'; x.fillRect(i*32, j*32, 32, 32); }
      x.fillStyle = 'rgba(0,0,0,0.65)'; x.fillRect(250, 18, 524, 92);
      x.font = 'bold 76px Arial Black, Arial'; x.textAlign = 'center'; x.fillStyle = '#7ff6ff'; x.fillText('NEONITRO', 512, 92);
      const banner = new THREE.Mesh(new THREE.BoxGeometry(2*HALF + 4.8, 1.6, 0.5), [steel, steel, steel, steel, new THREE.MeshBasicMaterial({ map: tex(c, null, true) }), new THREE.MeshBasicMaterial({ map: tex(c, null, true) })]);
      banner.position.y = 8.6; g.add(banner);
      // painted start line
      const line = new THREE.Mesh(new THREE.PlaneGeometry(2*HALF, 1.6), new THREE.MeshStandardMaterial({ map: (()=>{ const cc = canvas(256, 32), xx = cc.getContext('2d'); for(let i=0;i<32;i++) for(let j=0;j<4;j++){ xx.fillStyle = (i+j)%2 ? '#111' : '#eee'; xx.fillRect(i*8, j*8, 8, 8); } return tex(cc, null, true); })(), roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
      line.rotation.x = -Math.PI/2; line.position.y = 0.025; g.add(line);
      root.add(g);
    }

    // ---------------- environment map for reflections (sky + glowing city)
    const pm = new THREE.PMREMGenerator(renderer);
    const env = new THREE.Scene();
    {
      // a vertex-coloured copy of the sky (custom shaders don't survive PMREM well)
      const sg = new THREE.SphereGeometry(40, 32, 16), cs = [], pa = sg.attributes.position;
      const c0 = new THREE.Color(m.sky0), c1 = new THREE.Color(m.sky1), ch = new THREE.Color(m.horizon), cg = new THREE.Color(m.glow);
      const sd = new THREE.Vector3().fromArray(m.sunDir).normalize(), v = new THREE.Vector3(), c = new THREE.Color();
      for(let i=0;i<pa.count;i++){
        v.fromBufferAttribute(pa, i).normalize();
        const e = v.y;
        c.copy(c1).lerp(c0, clamp(e / 0.55, 0, 1));
        c.lerp(ch, Math.pow(1 - clamp(e, 0, 1), 6));
        const sdot = Math.max(0, v.dot(sd));
        c.add(cg.clone().multiplyScalar(Math.pow(1 - Math.min(1, Math.abs(e)), 10) * (0.25 + 0.75 * sdot*sdot*sdot) * 0.6));
        if(e < 0) c.copy(ch).lerp(new THREE.Color(0.02, 0.02, 0.02), clamp(-e * 6, 0, 1)).multiplyScalar(0.6);
        cs.push(c.r, c.g, c.b);
      }
      sg.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
      env.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
      const disc = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(m.stars ? 0xc8d4ff : 0xffc080).multiplyScalar(m.stars ? 3 : 12) }));
      disc.position.copy(sd).multiplyScalar(36); env.add(disc);
    }
    const er = rng(3);
    for(let i=0;i<60;i++){
      const a = er() * TAU, h = 2 + er() * 14, w = 3 + er() * 10;
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(0.08 + er()*0.08, 0.6, 0.12 + er()*0.2 * m.windows + 0.05) }));
      box.position.set(Math.cos(a)*70, h/2 - 2, Math.sin(a)*70); box.lookAt(0, h/2 - 2, 0); env.add(box);
    }
    for(let i=0;i<14;i++){ const a = er()*TAU; const l = new THREE.Mesh(new THREE.SphereGeometry(1.2, 8, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd0a0).multiplyScalar(6 * m.lamps + 0.5) })); l.position.set(Math.cos(a)*30, 14, Math.sin(a)*30); env.add(l); }
    const strip = new THREE.Mesh(new THREE.CylinderGeometry(60, 60, 0.6, 48, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x29e7ff).multiplyScalar(1.5), side: THREE.BackSide })); strip.position.y = -0.5; env.add(strip);
    const envTex = pm.fromScene(env, 0.03).texture;
    scene.environment = envTex;
    pm.dispose();

    T.root = root;
    T.update = (dt, t)=>{ for(const f of upd) f(dt, t); city.update(dt, t); };
    T.dispose = ()=>{ scene.remove(root); root.traverse(o=>{ if(o.geometry) o.geometry.dispose(); if(o.material){ (Array.isArray(o.material) ? o.material : [o.material]).forEach(mm=>{ for(const k in mm){ if(mm[k] && mm[k].isTexture) mm[k].dispose(); } mm.dispose(); }); } }); envTex.dispose(); scene.environment = null; scene.fog = null; };
    return T;
  };

  // ------------------------------------------------------------------ skyscrapers
  function buildCity(T, m, root, moodName){
    const r = rng(1234);
    // a coarse grid of "near the road" cells so buildings keep clear of the track
    const CELL = 20, near = new Set();
    for(let i=0;i<T.N;i++){
      const cx = Math.floor(T.px[i]/CELL), cz = Math.floor(T.pz[i]/CELL);
      for(let a=-2;a<=2;a++) for(let b=-2;b<=2;b++) near.add((cx+a) + ',' + (cz+b));
    }
    const clear = (x, z, rad)=>{ const k = Math.ceil(rad/CELL); const cx = Math.floor(x/CELL), cz = Math.floor(z/CELL); for(let a=-k;a<=k;a++) for(let b=-k;b<=k;b++) if(near.has((cx+a)+','+(cz+b))) return false; return true; };
    const boxes = [];
    const centre = [330, 120];
    for(let x = -40; x < 1450; x += 62){
      for(let z = -1000; z < 1050; z += 62){
        const jx = x + (r()-0.5)*20, jz = z + (r()-0.5)*20;
        const w = 22 + r()*26, dpt = 22 + r()*26;
        if(!clear(jx, jz, Math.max(w, dpt)*0.6 + 6)) continue;
        const dc = Math.hypot(jx - centre[0], jz - centre[1]);
        const tall = Math.exp(-dc/420);
        let h = 18 + r()*40 + tall * (60 + r()*240);
        if(r() < 0.12) h *= 0.4;
        const kind = r() < 0.35 ? 1 : 0; // 1 = glass tower
        boxes.push([jx, jz, w, h, dpt, r()*0.3 - 0.15, kind, r()]);
        // set-back crown on tall ones
        if(h > 120 && r() < 0.6) boxes.push([jx, jz, w*0.66, h*0.28, dpt*0.66, 0, kind, r(), h]);
      }
    }
    // the sea side gets a line of marina towers
    for(let z = -700; z < 800; z += 70){ const h = 80 + r()*180; boxes.push([-120 - r()*80, z, 30, h, 30, r()*0.4, 1, r()]); }
    const geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.35, envMapIntensity: 1.0 });
    const night = m.windows;
    mat.onBeforeCompile = (sh)=>{
      sh.uniforms.uWin = { value: night };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aB; varying vec3 vWP; varying vec3 vON; varying vec4 vB;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 wp4 = instanceMatrix * vec4(position, 1.0); vWP = wp4.xyz; vON = normalize(mat3(instanceMatrix) * normal); vB = aB;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uWin; varying vec3 vWP; varying vec3 vON; varying vec4 vB;\nfloat h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            vec3 n = normalize(vON);
            float side = step(0.5, abs(n.x));
            float u = mix(vWP.x * sign(n.z + 0.001), vWP.z * sign(n.x + 0.001), side);
            float v = vWP.y;
            float glass = vB.z;
            vec2 cell = vec2(floor(u / mix(3.2, 2.0, glass)), floor(v / 3.6));
            vec2 f = vec2(fract(u / mix(3.2, 2.0, glass)), fract(v / 3.6));
            float win = step(0.16, f.x) * step(f.x, mix(0.84, 0.94, glass)) * step(0.22, f.y) * step(f.y, 0.86);
            float wall = 1.0 - step(0.9, abs(n.y));
            float r = h21(cell + vB.w * 97.0);
            float lit = step(0.42 - 0.12 * uWin, r) * wall * win * step(4.0, v);
            vec3 wc = mix(vec3(1.0, 0.72, 0.38), vec3(0.62, 0.82, 1.0), step(0.75, h21(cell.yx + 3.0)));
            totalEmissiveRadiance += wc * lit * (0.45 + 1.0 * r) * (0.25 + 0.85 * uWin);
            diffuseColor.rgb *= mix(1.0, mix(0.45, 0.18, glass), win * wall);
            // a lit band at the top of glass towers
            totalEmissiveRadiance += vec3(0.25, 0.75, 1.0) * glass * wall * step(vB.y - 2.0, v) * (0.3 + uWin * 1.4);
          }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, vB.z);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(0.05, 0.85, vB.z);');
    };
    const im = new THREE.InstancedMesh(geo, mat, boxes.length);
    const aB = new Float32Array(boxes.length * 4);
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    boxes.forEach((b, k)=>{
      const y0 = b[8] || 0;
      q.setFromAxisAngle(Y, b[5]);
      M.compose(new THREE.Vector3(b[0], y0, b[1]), q, new THREE.Vector3(b[2], b[3], b[4]));
      im.setMatrixAt(k, M);
      const dk = moodName === 'night' ? 0.55 : 0.62; if(b[6]) col.setHSL(0.55 + b[7]*0.08, 0.25, (0.3 + b[7]*0.12) * dk); else col.setHSL(0.07 + b[7]*0.05, 0.22 + b[7]*0.1, (0.5 + b[7]*0.2) * dk);
      im.setColorAt(k, col);
      aB[k*4] = b[2]; aB[k*4+1] = y0 + b[3]; aB[k*4+2] = b[6]; aB[k*4+3] = b[7];
    });
    im.geometry.setAttribute('aB', new THREE.InstancedBufferAttribute(aB, 4));
    root.add(im);
    // the landmark: a super-tall tower with a spire and a red beacon
    const lm = new THREE.Group(); lm.position.set(330, 0, 120);
    const lmMat = new THREE.MeshStandardMaterial({ color: 0xaab4c2, roughness: 0.18, metalness: 0.9, envMapIntensity: 1.3, emissive: 0x1a3550, emissiveIntensity: 0.6 * m.windows });
    let y = 0;
    [[34, 120], [28, 110], [22, 100], [16, 90], [10, 70], [6, 50]].forEach(([w, h], i)=>{
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(w*0.78, w, h, 6), lmMat); seg.position.y = y + h/2; seg.rotation.y = i * 0.3; lm.add(seg); y += h;
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(w*0.8, w*0.8, 1.2, 6, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9fd8ff).multiplyScalar(2.5 * m.windows + 0.4), side: THREE.DoubleSide, toneMapped: false })); ring.position.y = y - 0.6; ring.rotation.y = i * 0.3; lm.add(ring);
    });
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 3, 110, 8), lmMat); spire.position.y = y + 55; lm.add(spire);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff2020, toneMapped: false })); beacon.position.y = y + 112; lm.add(beacon);
    root.add(lm);
    // a far skyline all around (one cylinder with a painted silhouette)
    const sc = document.createElement('canvas'); sc.width = 4096; sc.height = 256; const x = sc.getContext('2d');
    x.clearRect(0, 0, 4096, 256);
    for(let i=0;i<420;i++){
      const bx = r()*4096, bw = 10 + r()*40, bh = 20 + r()*r()*200;
      x.fillStyle = moodName === 'night' ? '#070912' : '#6b5d6a'; x.fillRect(bx, 256 - bh, bw, bh);
      if(moodName === 'night'){ for(let k=0;k<bh*bw/60;k++){ if(r() < 0.5) continue; x.fillStyle = r() < 0.7 ? 'rgba(255,200,120,0.85)' : 'rgba(150,200,255,0.8)'; x.fillRect(bx + 2 + r()*(bw-4), 256 - bh + 3 + r()*(bh-6), 2, 2); } }
    }
    const st = new THREE.CanvasTexture(sc); st.encoding = THREE.sRGBEncoding; st.wrapS = THREE.RepeatWrapping; st.repeat.x = 3;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(3200, 3200, 340, 64, 1, true), new THREE.MeshBasicMaterial({ map: st, transparent: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    ring.position.set(400, 150, 0); root.add(ring);
    let blink = 0;
    return { update(dt){ blink += dt; beacon.visible = (blink % 1.6) < 0.8; } };
  }

  // ------------------------------------------------------------------ post-processing
  // HDR scene -> bloom (two blur levels) -> composite with radial speed blur, chromatic shift on
  // nitro, ACES tone mapping, vignette and grain.
  W.createPost = function(renderer){
    const gl2 = renderer.capabilities.isWebGL2;
    const type = renderer.extensions.has('EXT_color_buffer_half_float') || gl2 ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const mk = (w, h, ms)=>{
      const o = { type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: !!ms };
      if(ms && gl2 && THREE.WebGLMultisampleRenderTarget){ const t = new THREE.WebGLMultisampleRenderTarget(w, h, o); t.samples = 4; return t; }
      return new THREE.WebGLRenderTarget(w, h, o);
    };
    let w = 2, h = 2;
    let main = mk(w, h, true), a = mk(1,1), b = mk(1,1), c = mk(1,1), d = mk(1,1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    const qs = new THREE.Scene(); qs.add(quad); const qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const vs = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    const bright = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, th: { value: 1.0 } }, vertexShader: vs, depthTest: false, depthWrite: false,
      fragmentShader: 'uniform sampler2D t; uniform float th; varying vec2 vUv; void main(){ vec3 c = texture2D(t, vUv).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(th, th * 2.2, l), 1.0); }' });
    const blur = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, dir: { value: new THREE.Vector2() } }, vertexShader: vs, depthTest: false, depthWrite: false,
      fragmentShader: 'uniform sampler2D t; uniform vec2 dir; varying vec2 vUv; void main(){ vec3 s = texture2D(t, vUv).rgb * 0.227; s += (texture2D(t, vUv + dir*1.385).rgb + texture2D(t, vUv - dir*1.385).rgb) * 0.316; s += (texture2D(t, vUv + dir*3.23).rgb + texture2D(t, vUv - dir*3.23).rgb) * 0.0703; gl_FragColor = vec4(s, 1.0); }' });
    const comp = new THREE.ShaderMaterial({
      uniforms: { t: { value: null }, b1: { value: null }, b2: { value: null }, bloom: { value: 0.9 }, speed: { value: 0 }, nitro: { value: 0 }, exposure: { value: 1 }, time: { value: 0 }, aspect: { value: 1 }, flash: { value: 0 } },
      vertexShader: vs, depthTest: false, depthWrite: false,
      fragmentShader: `
        uniform sampler2D t, b1, b2; uniform float bloom, speed, nitro, exposure, time, aspect, flash; varying vec2 vUv;
        vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){
          vec2 c = vUv - 0.5; c.x *= aspect;
          float r = length(c);
          // speed blur: smear towards the centre, more at the edges
          float amt = (speed * smoothstep(0.2, 0.8, r) * 0.032 + nitro * 0.016 * smoothstep(0.1, 0.7, r)) * mix(1.0, 0.3, smoothstep(0.55, 0.95, vUv.y));
          vec2 dir = (vUv - 0.5) * amt;
          vec3 col = vec3(0.0);
          for(int i=0;i<8;i++){ float k = float(i) / 7.0; col += texture2D(t, vUv - dir * k).rgb; }
          col /= 8.0;
          // nitro: a little chromatic split at the edges
          if(nitro > 0.01){ vec2 o = (vUv - 0.5) * 0.006 * nitro * r; col.r = mix(col.r, texture2D(t, vUv + o).r, 0.7); col.b = mix(col.b, texture2D(t, vUv - o).b, 0.7); }
          col += (texture2D(b1, vUv).rgb * 0.75 + texture2D(b2, vUv).rgb * 1.0) * bloom;
          col *= exposure;
          col = aces(col);
          col = pow(col, vec3(1.0/2.2));
          // grade: a touch of teal in the shadows, warm highlights
          float l = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(col, col * vec3(0.92, 1.0, 1.06), (1.0 - l) * 0.35);
          col = mix(col, col * vec3(1.05, 1.0, 0.95), l * 0.25);
          col *= 1.0 - smoothstep(0.45, 1.05, r) * 0.55;
          col += (h(vUv * 811.0 + time) - 0.5) * 0.025;
          col = mix(col, vec3(1.0), flash);
          gl_FragColor = vec4(col, 1.0);
        }` });
    function pass(mat, target){ quad.material = mat; renderer.setRenderTarget(target); renderer.render(qs, qc); }
    return {
      setSize(W2, H2){
        w = Math.max(2, W2|0); h = Math.max(2, H2|0);
        main.setSize(w, h);
        a.setSize(w >> 2, h >> 2); b.setSize(w >> 2, h >> 2); c.setSize(w >> 3, h >> 3); d.setSize(w >> 3, h >> 3);
        comp.uniforms.aspect.value = w / h;
      },
      render(scene, camera, p){
        renderer.setRenderTarget(main); renderer.render(scene, camera);
        bright.uniforms.t.value = main.texture; bright.uniforms.th.value = p.threshold || 1.0; pass(bright, a);
        blur.uniforms.t.value = a.texture; blur.uniforms.dir.value.set(1 / (w >> 2), 0); pass(blur, b);
        blur.uniforms.t.value = b.texture; blur.uniforms.dir.value.set(0, 1 / (h >> 2)); pass(blur, a);
        blur.uniforms.t.value = a.texture; blur.uniforms.dir.value.set(1 / (w >> 3), 0); pass(blur, c);
        blur.uniforms.t.value = c.texture; blur.uniforms.dir.value.set(0, 1 / (h >> 3)); pass(blur, d);
        blur.uniforms.t.value = d.texture; blur.uniforms.dir.value.set(2 / (w >> 3), 0); pass(blur, c);
        blur.uniforms.t.value = c.texture; blur.uniforms.dir.value.set(0, 2 / (h >> 3)); pass(blur, d);
        const u = comp.uniforms;
        u.t.value = main.texture; u.b1.value = a.texture; u.b2.value = d.texture;
        u.bloom.value = p.bloom; u.speed.value = p.speed; u.nitro.value = p.nitro; u.exposure.value = p.exposure; u.time.value = (p.time || 0) % 100; u.flash.value = p.flash || 0;
        pass(comp, null);
      },
      dispose(){ [main, a, b, c, d].forEach(t=> t.dispose()); [bright, blur, comp].forEach(m=> m.dispose()); quad.geometry.dispose(); },
    };
  };
})();
