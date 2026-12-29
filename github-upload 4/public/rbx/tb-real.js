// rbx/tb-real.js — Thunder Battle ULTIMATE's look (NeoTB.Real): an ultra-realistic version of the
// island. A sky with a sun and soft clouds that also lights everything (environment reflections),
// natural ground with detail and bumps, a field of grass that sways in the wind around you, leafy
// trees and pines, lumpy rocks, glossy cars, water with moving waves, builds with real-looking
// wood / brick / metal, the purple meteors you drop in, and a picture pass (bloom, colour grade,
// vignette). All textures are drawn in code — nothing to download.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {};
  const W = TB.World;
  const RL = TB.Real = {};
  const SUN = RL.SUN = new THREE.Vector3(0.42, 0.78, 0.46).normalize();
  const cache = {};
  const once = (k, make)=> cache[k] || (cache[k] = make());

  // ------------------------------------------------------------------ texture helpers
  function canvas(w, h){ const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; }
  function texOf(c, rep){ const t = new THREE.CanvasTexture(c); if(rep){ t.wrapS = t.wrapT = THREE.RepeatWrapping; } t.anisotropy = 8; return t; }
  // tileable value noise
  function hash(x, y, s){ let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
  function tnoise(x, y, p, s){
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const w = (v)=> ((v % p) + p) % p;
    const a = hash(w(ix), w(iy), s), b = hash(w(ix + 1), w(iy), s), c = hash(w(ix), w(iy + 1), s), d = hash(w(ix + 1), w(iy + 1), s);
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, p, s, oct){ let t = 0, amp = 0.5, f = 1, n = 0; for(let o = 0; o < (oct || 4); o++){ t += tnoise(x * f, y * f, p * f, s + o) * amp; n += amp; amp *= 0.5; f *= 2; } return t / n; }
  // draw per pixel: fn(u, v) -> [r, g, b, a?] in 0..1
  function paint(size, fn){
    const c = canvas(size), x = c.getContext('2d'), img = x.createImageData(size, size), d = img.data;
    for(let j = 0; j < size; j++) for(let i = 0; i < size; i++){
      const p = fn(i / size, j / size, i, j), o = (j * size + i) * 4;
      d[o] = p[0] * 255; d[o + 1] = p[1] * 255; d[o + 2] = p[2] * 255; d[o + 3] = (p[3] == null ? 1 : p[3]) * 255;
    }
    x.putImageData(img, 0, 0);
    return c;
  }
  // a normal map from a height canvas (red channel)
  function normalFrom(hc, strength){
    const w = hc.width, h = hc.height, src = hc.getContext('2d').getImageData(0, 0, w, h).data;
    const out = canvas(w, h), x = out.getContext('2d'), img = x.createImageData(w, h), d = img.data;
    const H = (i, j)=> src[((((j % h) + h) % h) * w + (((i % w) + w) % w)) * 4] / 255;
    for(let j = 0; j < h; j++) for(let i = 0; i < w; i++){
      const dx = (H(i + 1, j) - H(i - 1, j)) * strength, dy = (H(i, j + 1) - H(i, j - 1)) * strength;
      const l = Math.hypot(dx, dy, 1), o = (j * w + i) * 4;
      d[o] = (-dx / l * 0.5 + 0.5) * 255; d[o + 1] = (dy / l * 0.5 + 0.5) * 255; d[o + 2] = (1 / l * 0.5 + 0.5) * 255; d[o + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    return out;
  }

  // ------------------------------------------------------------------ the ground
  RL.groundTex = ()=> once('ground', ()=>{
    // grass: fine blade strokes and clumps (a near-white detail multiplied over the ground colours)
    const S = 512, hc = canvas(S), hx = hc.getContext('2d');
    const al = paint(S, (u, v)=>{ const n = fbm(u * 8, v * 8, 8, 3, 5); const k = 0.8 + n * 0.25; return [k, k, k * 0.98]; });
    const ax = al.getContext('2d');
    hx.fillStyle = '#777'; hx.fillRect(0, 0, S, S);
    const r = W.rng(42);
    for(let n = 0; n < 9000; n++){
      const x = r() * S, y = r() * S, len = 4 + r() * 10, ang = -Math.PI / 2 + (r() - 0.5) * 0.9, w = 0.8 + r() * 1.2;
      const g = 150 + r() * 105;
      for(const [ctx, col] of [[ax, `rgba(${g * 0.96 | 0},${g | 0},${g * 0.9 | 0},0.4)`], [hx, `rgba(${g | 0},${g | 0},${g | 0},0.6)`]]){
        ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath();
        for(const [dx, dy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]){ ctx.moveTo(x + dx, y + dy); ctx.lineTo(x + dx + Math.cos(ang) * len, y + dy + Math.sin(ang) * len); }
        ctx.stroke();
      }
    }
    const map = texOf(al, true), normalMap = texOf(normalFrom(hc, 2.2), true);
    return { map, normalMap };
  });

  // ------------------------------------------------------------------ grass blades: a field that follows you around
  RL.grass = function(scene, opts){
    opts = opts || {};
    const N = opts.count || 9000, RAD = opts.radius || 58, isFree = opts.isFree || (()=> true);
    const bladeTex = once('blades', ()=>{
      const c = canvas(128, 128), x = c.getContext('2d'), r = W.rng(7);
      for(let n = 0; n < 70; n++){
        const bx = 6 + r() * 116, h = 50 + r() * 74, bend = (r() - 0.5) * 26, w = 2.2 + r() * 2.6;
        const g = x.createLinearGradient(0, 128, 0, 128 - h); g.addColorStop(0, '#1f3410'); g.addColorStop(0.5, '#3f5f1e'); g.addColorStop(1, '#68863a');
        x.fillStyle = g; x.beginPath(); x.moveTo(bx - w, 128); x.quadraticCurveTo(bx + bend * 0.3, 128 - h * 0.6, bx + bend, 128 - h); x.quadraticCurveTo(bx + bend * 0.3 + w * 0.4, 128 - h * 0.6, bx + w, 128); x.fill();
      }
      return texOf(c);
    });
    // a tuft: three crossed quads, normals straight up so it's lit like the ground under it
    const quads = [];
    [0, 1, 2].forEach((k)=>{ [0, Math.PI].forEach((flip)=>{ const q = new THREE.PlaneGeometry(0.8, 0.5); q.translate(0, 0.25, 0); q.rotateY(k * Math.PI / 3 + flip); quads.push(q); }); });
    const geo = W.mergeGeoms(quads);
    const nrm = geo.attributes.normal; for(let n = 0; n < nrm.count; n++) nrm.setXYZ(n, 0, 1, 0);
    const mat = new THREE.MeshLambertMaterial({ map: bladeTex, alphaTest: 0.42 });
    const uTime = { value: 0 };
    mat.onBeforeCompile = (sh)=>{
      sh.uniforms.uTime = uTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float sway = sin(uTime * 1.7 + wp.x * 0.21 + wp.z * 0.17) * 0.6 + sin(uTime * 3.1 + wp.x * 0.7) * 0.25;
          transformed.x += sway * 0.11 * uv.y * uv.y;
          transformed.z += sway * 0.06 * uv.y * uv.y;
        #endif`);
    };
    const mesh = new THREE.InstancedMesh(geo, mat, N);
    mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false;
    const col = new THREE.Color(); for(let n = 0; n < N; n++){ const k = 0.78 + ((n * 7919) % 100) / 450, y = ((n * 104729) % 100) / 100; mesh.setColorAt(n, col.setRGB(k * (1 + y * 0.15), k, k * (0.85 - y * 0.1))); }
    mesh.count = 0;
    scene.add(mesh);
    const o3 = new THREE.Object3D();
    let cx = 1e9, cz = 1e9;
    const SP = Math.sqrt(Math.PI * RAD * RAD / N) * 1.02;
    function rebuild(px, pz){
      cx = px; cz = pz;
      let n = 0;
      const i0 = Math.floor((px - RAD) / SP), i1 = Math.floor((px + RAD) / SP), k0 = Math.floor((pz - RAD) / SP), k1 = Math.floor((pz + RAD) / SP);
      for(let i = i0; i <= i1 && n < N; i++) for(let k = k0; k <= k1 && n < N; k++){
        const x = (i + hash(i, k, 1)) * SP, z = (k + hash(i, k, 2)) * SP;
        const d = Math.hypot(x - px, z - pz);
        if(d > RAD) continue;
        const h = W.height(x, z);
        if(h < W.SEA + 0.7 || W.normalY(x, z) < 0.86 || !isFree(x, z)) continue;
        const s = (0.7 + hash(i, k, 3) * 0.6) * (1 - Math.max(0, (d - RAD * 0.75) / (RAD * 0.25)));
        if(s < 0.05) continue;
        o3.position.set(x, h - 0.04, z); o3.rotation.set(0, hash(i, k, 4) * 6.28, 0); o3.scale.set(s, s * (0.8 + hash(i, k, 5) * 0.6), s); o3.updateMatrix();
        mesh.setMatrixAt(n++, o3.matrix);
      }
      mesh.count = n; mesh.instanceMatrix.needsUpdate = true;
    }
    return {
      mesh,
      update(t, cam){
        uTime.value = t;
        // (from high up it's just a blur: don't bother)
        mesh.visible = cam.y - Math.max(W.SEA, W.height(cam.x, cam.z)) < 70;
        if(mesh.visible && Math.hypot(cam.x - cx, cam.z - cz) > 7) rebuild(cam.x, cam.z);
      },
      refresh(){ cx = 1e9; },
    };
  };

  // ------------------------------------------------------------------ trees, rocks, bushes
  // leaves: green, or cherry blossom pink
  RL.leafTex = (variant)=> once('leaf' + (variant || ''), ()=>{
    const c = canvas(256), x = c.getContext('2d'), r = W.rng(11), pink = variant === 'pink';
    for(let n = 0; n < 340; n++){
      const px = 16 + r() * 224, py = 16 + r() * 224, d = Math.hypot(px - 128, py - 128) / 128;
      if(d > 0.95 && r() < 0.7) continue;
      const s = 6 + r() * 9, g = 0.55 + r() * 0.45 - d * 0.25;
      x.fillStyle = pink ? `rgb(${(200 + 50 * g) | 0},${(120 + 70 * g) | 0},${(150 + 60 * g) | 0})` : `rgb(${(48 + 40 * g) | 0},${(82 + 70 * g) | 0},${(26 + 26 * g) | 0})`;
      x.beginPath(); x.ellipse(px, py, s, s * 0.55, r() * 3.14, 0, 7); x.fill();
    }
    return texOf(c);
  });
  // pine needles (with snow on them in Norway)
  RL.needleTex = (variant)=> once('needle' + (variant || ''), ()=>{
    const c = canvas(256), x = c.getContext('2d'), r = W.rng(12), snow = variant === 'snow';
    // a drooping branch: a stem with needles both sides, fading out toward the tip
    for(let b = 0; b < 3; b++){
      const y0 = 70 + b * 55;
      x.strokeStyle = '#3b2a1a'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, y0); x.quadraticCurveTo(140, y0 + 10, 250, y0 + 40); x.stroke();
      for(let n = 0; n < 260; n++){
        const t = r(), sx = t * 250, sy = y0 + t * t * 40, l = 10 + (1 - t) * 26, a = (r() < 0.5 ? -1 : 1) * (0.6 + r() * 0.9);
        const g = 0.6 + r() * 0.4;
        x.strokeStyle = snow && (r() < 0.45 || sy < y0 + 8) ? `rgb(${(225 + 25 * g) | 0},${(232 + 20 * g) | 0},${(240 + 15 * g) | 0})` : `rgb(${(22 + 30 * g) | 0},${(52 + 52 * g) | 0},${(30 + 24 * g) | 0})`; x.lineWidth = 1.6;
        x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + Math.cos(a) * l * 0.4, sy + Math.sin(a) * l); x.stroke();
      }
    }
    return texOf(c);
  });
  // a palm frond: a stem with long leaflets both sides
  RL.frondTex = ()=> once('frond', ()=>{
    const c = canvas(256, 64), x = c.getContext('2d'), r = W.rng(14);
    x.strokeStyle = '#6b5a2a'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, 32); x.lineTo(252, 32); x.stroke();
    for(let n = 0; n < 90; n++){
      const t = n / 90, sx = t * 250, l = 26 * (1 - t * 0.7) * (0.85 + r() * 0.3), g = 0.6 + r() * 0.4;
      x.strokeStyle = `rgb(${(50 + 40 * g) | 0},${(105 + 60 * g) | 0},${(35 + 20 * g) | 0})`; x.lineWidth = 3;
      [-1, 1].forEach((sd)=>{ x.beginPath(); x.moveTo(sx, 32); x.lineTo(sx + 9, 32 + sd * l); x.stroke(); });
    }
    return texOf(c);
  });
  RL.palmTrunkGeo = ()=> once('palmT', ()=>{
    const h = 7.2, g = new THREE.CylinderGeometry(0.2, 0.32, h, 9, 10); g.translate(0, h / 2, 0);
    const p = g.attributes.position, uv = g.attributes.uv;
    for(let n = 0; n < p.count; n++){ const y = p.getY(n) / h; p.setX(n, p.getX(n) + y * y * 1.3); const ring = 1 + 0.06 * Math.sin(y * 60); p.setZ(n, p.getZ(n) * ring); }
    for(let n = 0; n < uv.count; n++) uv.setXY(n, uv.getX(n) * 2, uv.getY(n) * 5);
    g.computeVertexNormals(); return g;
  });
  RL.palmFrondGeo = ()=> once('palmF', ()=>{
    const geos = [];
    for(let n = 0; n < 11; n++){
      const g = new THREE.PlaneGeometry(3.8, 1.1, 6, 1); g.translate(1.9, 0, 0); g.rotateX(-Math.PI / 2);
      const p = g.attributes.position; for(let k = 0; k < p.count; k++){ const xx = p.getX(k); p.setY(k, 0.5 * xx - 0.16 * xx * xx); }
      g.rotateY(n / 11 * Math.PI * 2 + (n % 2) * 0.2); g.translate(1.3, 7.0, 0);
      const nrm = g.attributes.normal; for(let k = 0; k < nrm.count; k++) nrm.setXYZ(k, 0, 1, 0);
      geos.push(g);
    }
    return W.mergeGeoms(geos);
  });
  RL.barkTex = ()=> once('bark', ()=>{
    const S = 256;
    const hc = paint(S, (u, v)=>{ const n = fbm(u * 3, v * 22, 3, 5, 4) * 0.7 + fbm(u * 16, v * 4, 16, 6, 3) * 0.3; return [n, n, n]; });
    const al = paint(S, (u, v)=>{ const n = fbm(u * 3, v * 22, 3, 5, 4); const k = 0.32 + n * 0.38; return [k * 1.0, k * 0.78, k * 0.58]; });
    return { map: texOf(al, true), normalMap: texOf(normalFrom(hc, 4), true) };
  });
  RL.rockTex = ()=> once('rock', ()=>{
    const S = 256;
    const hc = paint(S, (u, v)=>{ const n = fbm(u * 6, v * 6, 6, 9, 5); return [n, n, n]; });
    const al = paint(S, (u, v)=>{ const n = fbm(u * 6, v * 6, 6, 9, 5), m = fbm(u * 3 + 7, v * 3, 3, 13, 3); let k = 0.42 + n * 0.32; const moss = Math.max(0, m - 0.58) * 2.2; return [k * (1 - moss * 0.45), k * (1 + moss * 0.25), k * (1 - moss * 0.5)]; });
    return { map: texOf(al, true), normalMap: texOf(normalFrom(hc, 5), true) };
  });
  // a canopy of leaf cards round a centre; normals point outward so it shades like a ball of leaves
  function cards(list, center, card){
    const geos = list.map(([x, y, z, ry, rx, s])=>{
      const g = new THREE.PlaneGeometry(card * s, card * s);
      g.rotateX(rx); g.rotateY(ry); g.translate(x, y, z);
      const nrm = g.attributes.normal, pos = g.attributes.position;
      for(let n = 0; n < nrm.count; n++){ const v = new THREE.Vector3(pos.getX(n) - center.x, (pos.getY(n) - center.y) * 0.7 + 0.6, pos.getZ(n) - center.z).normalize(); nrm.setXYZ(n, v.x, v.y, v.z); }
      return g;
    });
    return W.mergeGeoms(geos);
  }
  RL.roundTreeGeo = ()=> once('rtree', ()=>{
    const r = W.rng(21), c = new THREE.Vector3(0, 6.0, 0), list = [];
    for(let n = 0; n < 34; n++){
      const a = r() * 6.28, e = (r() - 0.35) * 2.2, d = Math.sqrt(r());
      list.push([Math.cos(a) * 2.7 * d, 6.0 + e * 1.1 * d, Math.sin(a) * 2.7 * d, r() * 6.28, (r() - 0.5) * 1.2, 0.8 + r() * 0.5]);
    }
    return cards(list, c, 2.6);
  });
  RL.pineGeo = ()=> once('ptree', ()=>{
    const r = W.rng(22), geos = [];
    for(let k = 0; k < 9; k++){
      const y = 2.1 + k * 0.92, rad = 3.1 * (1 - k / 10.5);
      const nb = 7 - Math.floor(k / 3);
      for(let b = 0; b < nb; b++){
        const g = new THREE.PlaneGeometry(rad, 1.55); g.translate(rad / 2, 0, 0);
        g.rotateX(Math.PI / 2 * 0.15); g.rotateZ(-0.32); g.rotateY((b / nb) * 6.28 + k * 0.7 + r() * 0.4); g.translate(0, y, 0);
        const nrm = g.attributes.normal, pos = g.attributes.position;
        for(let n = 0; n < nrm.count; n++){ const v = new THREE.Vector3(pos.getX(n), 0.9, pos.getZ(n)).normalize(); nrm.setXYZ(n, v.x, v.y, v.z); }
        geos.push(g);
      }
    }
    const tip = new THREE.PlaneGeometry(0.9, 1.6); tip.translate(0, 10.6, 0); geos.push(tip);
    return W.mergeGeoms(geos);
  });
  RL.trunkGeo = (kind)=> once('trunk' + kind, ()=>{ const g = new THREE.CylinderGeometry(kind === 'pine' ? 0.22 : 0.26, kind === 'pine' ? 0.42 : 0.4, kind === 'pine' ? 10.5 : 5.2, 9, 1); g.translate(0, kind === 'pine' ? 5.25 : 2.6, 0); const uv = g.attributes.uv; for(let n = 0; n < uv.count; n++) uv.setXY(n, uv.getX(n) * 2, uv.getY(n) * (kind === 'pine' ? 4 : 2)); return g; });
  RL.bushGeo = ()=> once('bush', ()=>{
    const r = W.rng(23), list = [];
    for(let n = 0; n < 9; n++){ const a = r() * 6.28, d = r() * 0.7; list.push([Math.cos(a) * d, 0.55 + r() * 0.45, Math.sin(a) * d, r() * 6.28, (r() - 0.5) * 1.0, 0.8 + r() * 0.4]); }
    return cards(list, new THREE.Vector3(0, 0.5, 0), 1.2);
  });
  RL.rockGeo = ()=> once('rockg', ()=>{
    const g = new THREE.IcosahedronGeometry(1.4, 3), p = g.attributes.position, v = new THREE.Vector3();
    for(let n = 0; n < p.count; n++){
      v.set(p.getX(n), p.getY(n), p.getZ(n));
      const k = 1 + (tnoise(v.x * 1.3 + 9, v.y * 1.3 + v.z * 0.7, 64, 3) - 0.5) * 0.55 + (tnoise(v.x * 3.1, v.z * 3.1 + v.y, 64, 4) - 0.5) * 0.18;
      v.multiplyScalar(k); v.y = v.y < 0 ? v.y * 0.35 : v.y * 0.8;
      p.setXYZ(n, v.x * 1.15, v.y + 0.35, v.z);
    }
    g.computeVertexNormals();
    return g;
  });
  RL.leafMaterial = (tex)=>{
    const m = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, metalness: 0, envMapIntensity: 0.3 });
    m.userData.depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.5 });
    return m;
  };

  // ------------------------------------------------------------------ sky, clouds, the light from the sky
  function skyColor(dir, out){
    const y = Math.max(dir.y, 0);
    const zen = [0.20, 0.42, 0.80], hor = [0.74, 0.84, 0.94];
    const k = Math.pow(y, 0.45);
    let r = hor[0] + (zen[0] - hor[0]) * k, g = hor[1] + (zen[1] - hor[1]) * k, b = hor[2] + (zen[2] - hor[2]) * k;
    const s = Math.max(0, dir.x * SUN.x + dir.y * SUN.y + dir.z * SUN.z);
    const glow = Math.pow(s, 6) * 0.25;
    r += glow; g += glow * 0.9; b += glow * 0.7;
    if(dir.y < 0){ const d = Math.min(1, -dir.y * 3); r = r * (1 - d) + 0.42 * d; g = g * (1 - d) + 0.45 * d; b = b * (1 - d) + 0.40 * d; }
    return out.setRGB(r, g, b);
  }
  RL.horizon = new THREE.Color(0.74, 0.84, 0.94);
  RL.sky = function(){
    const grp = new THREE.Group();
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { sun: { value: SUN } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `uniform vec3 sun; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir); float y = max(d.y, 0.0);
          vec3 zen = vec3(0.20, 0.42, 0.80), hor = vec3(0.74, 0.84, 0.94);
          vec3 col = mix(hor, zen, pow(y, 0.45));
          float s = max(dot(d, sun), 0.0);
          col += vec3(1.0, 0.9, 0.7) * pow(s, 6.0) * 0.25 + vec3(1.0, 0.85, 0.6) * pow(s, 60.0) * 0.35;
          col += vec3(1.6, 1.5, 1.3) * smoothstep(0.9993, 0.9997, s);
          if(d.y < 0.0) col = mix(col, vec3(0.42, 0.45, 0.40), min(1.0, -d.y * 3.0));
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), mat); sky.renderOrder = -10;
    grp.add(sky);
    // cumulus clouds: lit tops, grey bottoms
    const tex = [0, 1, 2].map((v)=> once('cloud' + v, ()=>{
      const c = canvas(256, 128), x = c.getContext('2d'), img = x.createImageData(256, 128), d = img.data, r = W.rng(30 + v);
      const blobs = []; for(let n = 0; n < 9; n++) blobs.push([40 + r() * 176, 60 + (r() - 0.3) * 30, 22 + r() * 26]);
      for(let j = 0; j < 128; j++) for(let i = 0; i < 256; i++){
        let a = 0; for(const [bx, by, br] of blobs){ const q = 1 - Math.hypot(i - bx, (j - by) * 1.25) / br; if(q > a) a = q; }
        const n = fbm(i / 40 + v * 7, j / 40, 64, 40 + v, 5);
        a = Math.max(0, Math.min(1, a * 1.8 + (n - 0.5) * 1.2 - 0.25)) * (j > 92 ? Math.max(0, 1 - (j - 92) / 18) : 1);
        const lit = 0.72 + (1 - j / 128) * 0.3 + (n - 0.5) * 0.15;
        const o = (j * 256 + i) * 4; d[o] = Math.min(255, lit * 255); d[o + 1] = Math.min(255, lit * 252); d[o + 2] = Math.min(255, lit * 250); d[o + 3] = a * 235;
      }
      x.putImageData(img, 0, 0);
      return texOf(c);
    }));
    const r = W.rng(19);
    grp.clouds = [];
    for(let n = 0; n < 64; n++){
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex[n % 3], transparent: true, depthWrite: false, fog: false }));
      const a = r() * 6.28, d = 120 + r() * 1250;
      s.position.set(Math.cos(a) * d, 170 + r() * 110, Math.sin(a) * d);
      const w = 160 + r() * 200; s.scale.set(w, w * 0.45, 1);
      s.material.opacity = 0.75 + r() * 0.25;
      grp.add(s); grp.clouds.push(s);
    }
    return grp;
  };
  // the environment (reflections + soft fill) from the same sky, as a vertex-coloured ball
  RL.envMap = function(renderer){
    const g = new THREE.SphereGeometry(50, 48, 24), col = new Float32Array(g.attributes.position.count * 3), c = new THREE.Color(), v = new THREE.Vector3();
    for(let n = 0; n < g.attributes.position.count; n++){
      v.set(g.attributes.position.getX(n), g.attributes.position.getY(n), g.attributes.position.getZ(n)).normalize();
      skyColor(v, c);
      if(v.dot(SUN) > 0.985) c.setRGB(3, 2.8, 2.4);
      col[n * 3] = c.r; col[n * 3 + 1] = c.g; col[n * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const sc = new THREE.Scene(); sc.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromScene(sc, 0.02);
    pm.dispose(); g.dispose();
    return rt.texture;
  };

  // ------------------------------------------------------------------ water
  RL.sea = function(){
    const nt = once('waterN', ()=>{ const hc = paint(256, (u, v)=>{ const n = fbm(u * 6, v * 6, 6, 50, 5) * 0.6 + fbm(u * 14 + 3, v * 9, 14, 51, 3) * 0.4; return [n, n, n]; }); return texOf(normalFrom(hc, 3.5), true); });
    const n1 = nt, n2 = once('waterN2', ()=>{ const t = nt.clone(); t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; });
    n1.repeat.set(440, 440); n2.repeat.set(280, 280);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000, 1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x08303f, roughness: 0.06, metalness: 0.1, normalMap: n1, normalScale: new THREE.Vector2(0.55, 0.55), transparent: true, opacity: 0.88, envMapIntensity: 1.0 }));
    m.position.y = W.SEA;
    m.receiveShadow = true;
    // a second, slower layer of waves
    const m2 = new THREE.Mesh(m.geometry, new THREE.MeshStandardMaterial({ color: 0x1d6478, roughness: 0.15, metalness: 0.1, normalMap: n2, normalScale: new THREE.Vector2(0.35, 0.35), transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 0.8 }));
    m2.position.y = W.SEA + 0.03;
    const grp = new THREE.Group(); grp.add(m, m2);
    grp.update = (t)=>{ n1.offset.set(t * 0.004, t * 0.002); n2.offset.set(-t * 0.0025, t * 0.0035); };
    return grp;
  };

  // ------------------------------------------------------------------ builds: wood, brick and metal that look real
  RL.pieceMaterial = function(type, mat){
    const set = once('piece' + mat, ()=>{
      const S = 512;
      // one pass per pixel gives the colour and a height (for the bumps)
      const hc = canvas(S), ac = canvas(S), hx = hc.getContext('2d'), ax = ac.getContext('2d');
      const hi = hx.createImageData(S, S), ai = ax.createImageData(S, S), hd = hi.data, ad = ai.data;
      const put = (o, r, g, b, h)=>{ ad[o] = r * 255; ad[o + 1] = g * 255; ad[o + 2] = b * 255; ad[o + 3] = 255; hd[o] = hd[o + 1] = hd[o + 2] = h * 255; hd[o + 3] = 255; };
      const FR = 26;
      for(let j = 0; j < S; j++) for(let i = 0; i < S; i++){
        const o = (j * S + i) * 4, u = i / S, v = j / S;
        const frame = i < FR || j < FR || i >= S - FR || j >= S - FR;
        if(mat === 'wood'){
          if(frame){ const n = fbm(u * 24, v * 24, 24, 61, 3); const k = 0.36 + n * 0.12; put(o, k * 1.05, k * 0.72, k * 0.44, 0.8 + n * 0.1); continue; }
          const pl = Math.floor((j - FR) / 58), y = (j - FR) % 58;
          const tone = 0.78 + hash(pl, 3, 5) * 0.3;
          const g = fbm(u * 5 + pl * 3.1, v * 0.7 + pl, 64, 60, 4), grain = Math.sin(u * 70 + g * 16 + pl * 2) * 0.5 + 0.5;
          const knot = Math.max(0, 1 - Math.hypot((u - hash(pl, 1, 9)) * 9, (y - 29) / 14)) ;
          const k = tone * (0.55 + g * 0.3 + grain * 0.12) * (1 - knot * 0.5);
          const seam = y < 2 || y > 56;
          if(seam) put(o, 0.12, 0.07, 0.03, 0.15);
          else put(o, k * 0.62, k * 0.42, k * 0.25, 0.55 + grain * 0.2 + g * 0.2);
        } else if(mat === 'brick'){
          if(frame){ const n = fbm(u * 20, v * 20, 20, 71, 3); const k = 0.5 + n * 0.15; put(o, k, k * 0.98, k * 0.95, 0.85); continue; }
          const bw = 58, bh = 26, row = Math.floor((j - FR) / bh), x = i - FR + (row % 2) * (bw / 2), col = Math.floor(x / bw);
          const bx = ((x % bw) + bw) % bw, by = (j - FR) % bh;
          const mortar = bx < 3 || by < 3;
          const n = fbm(u * 12, v * 12, 12, 70, 4), vv = hash(col, row, 7);
          if(mortar){ const k = 0.58 + n * 0.12; put(o, k, k * 0.96, k * 0.9, 0.18 + n * 0.1); }
          else { const k = 0.7 + vv * 0.25 + (n - 0.5) * 0.3; const edge = Math.min(bx - 3, bw - bx, by - 3, bh - by); put(o, 0.62 * k, 0.29 * k, 0.21 * k, 0.6 + n * 0.3 + Math.min(1, edge / 3) * 0.1); }
        } else {
          const n = fbm(u * 5, v * 5, 5, 81, 4), rust = Math.max(0, fbm(u * 3 + 5, v * 3, 3, 82, 4) - 0.6) * 2.5;
          const ridge = Math.abs(Math.sin(u * Math.PI * 18));
          const k = 0.5 + n * 0.25;
          if(frame){ put(o, k * 0.6, k * 0.64, k * 0.68, 0.9); continue; }
          const bolt = [0.12, 0.5, 0.88].some(a=> [0.12, 0.88].some(b2=> Math.hypot(u - a, v - b2) < 0.012));
          put(o, k * 0.74 + rust * 0.32, k * 0.78 + rust * 0.1, k * 0.82 - rust * 0.08, bolt ? 1 : 0.35 + ridge * 0.4 + n * 0.08);
        }
      }
      hx.putImageData(hi, 0, 0); ax.putImageData(ai, 0, 0);
      const props = mat === 'wood' ? { roughness: 0.8, metalness: 0 } : mat === 'brick' ? { roughness: 0.92, metalness: 0 } : { roughness: 0.42, metalness: 0.7 };
      return Object.assign({ map: texOf(ac), normalMap: texOf(normalFrom(hc, mat === 'metal' ? 3 : 4)) }, props);
    });
    let map = set.map, normalMap = set.normalMap;
    // (ramps repeat the texture along the slope: their own copies, made once)
    if(type === 'ramp') ({ map, normalMap } = once('ramp' + mat, ()=>{
      const a = set.map.clone(), b = set.normalMap.clone();
      [a, b].forEach(t=>{ t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; });
      return { map: a, normalMap: b };
    }));
    return new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(0.9, 0.9), roughness: set.roughness, metalness: set.metalness, envMapIntensity: mat === 'metal' ? 0.9 : 0.3 });
  };

  // ------------------------------------------------------------------ the purple meteor you fall in
  RL.meteor = function(){
    const g = new THREE.Group();
    const em = once('meteorEm', ()=>{
      const c = canvas(256), x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256);
      const r = W.rng(66);
      x.strokeStyle = '#d07bff'; x.lineCap = 'round';
      for(let n = 0; n < 26; n++){ let px = r() * 256, py = r() * 256; x.lineWidth = 1 + r() * 3.5; x.beginPath(); x.moveTo(px, py); for(let k = 0; k < 6; k++){ px += (r() - 0.5) * 60; py += (r() - 0.5) * 60; x.lineTo(px, py); } x.stroke(); }
      return texOf(c);
    });
    const geo = new THREE.IcosahedronGeometry(1.7, 1), p = geo.attributes.position, r = Math.random;
    for(let n = 0; n < p.count; n++){ const k = 0.82 + r() * 0.36; p.setXYZ(n, p.getX(n) * k, p.getY(n) * k, p.getZ(n) * k); }
    geo.computeVertexNormals();
    const rock = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x2b1d38, roughness: 0.85, metalness: 0.1, emissive: 0xb347ff, emissiveMap: em, emissiveIntensity: 2.2, flatShading: true }));
    const glowTex = TB.Items.glowTex();
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xa24dff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); glow.scale.set(9, 9, 1);
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffd6ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); core.scale.set(4.2, 4.2, 1);
    // the tail of fire behind it
    const trailTex = once('trail', ()=>{ const c = canvas(64, 256), x = c.getContext('2d'); const gr = x.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, 'rgba(255,230,255,1)'); gr.addColorStop(0.25, 'rgba(200,110,255,0.8)'); gr.addColorStop(1, 'rgba(90,20,200,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 256); const g2 = x.createLinearGradient(0, 0, 64, 0); g2.addColorStop(0, 'rgba(0,0,0,1)'); g2.addColorStop(0.5, 'rgba(0,0,0,0)'); g2.addColorStop(1, 'rgba(0,0,0,1)'); x.globalCompositeOperation = 'destination-out'; x.fillStyle = g2; x.fillRect(0, 0, 64, 256); return texOf(c); });
    const tg = new THREE.CylinderGeometry(1.5, 0.05, 12, 16, 1, true); tg.translate(0, 6, 0);
    const trail = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ map: trailTex, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    const trail2 = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 0.05, 7, 16, 1, true).translate(0, 3.5, 0), trail.material.clone()); trail2.material.color.set(0x9a50e0); trail2.material.opacity = 0.7;
    const pivot = new THREE.Group(); pivot.add(trail, trail2);
    g.add(rock, pivot, glow, core);
    g.userData = { rock, trail: pivot, glow, core };
    return g;
  };

  // ------------------------------------------------------------------ the picture pass: bloom, grade, vignette
  RL.post = function(renderer){
    const gl2 = renderer.capabilities.isWebGL2;
    const type = renderer.extensions.has('EXT_color_buffer_half_float') || gl2 ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const mk = (w, h, ms)=>{
      // (stencil too, so the depth buffer gets 24 bits: 16 isn't enough for an island seen from a meteor)
      const o = { type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: !!ms, stencilBuffer: !!ms };
      if(ms && gl2 && THREE.WebGLMultisampleRenderTarget){ const t = new THREE.WebGLMultisampleRenderTarget(w, h, o); t.samples = 4; return t; }
      return new THREE.WebGLRenderTarget(w, h, o);
    };
    let w = 2, h = 2;
    const main = mk(2, 2, true), a = mk(1, 1), b = mk(1, 1), c = mk(1, 1), d = mk(1, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), qs = new THREE.Scene(); qs.add(quad);
    const qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const vs = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    const bright = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, th: { value: 0.85 } }, vertexShader: vs, depthTest: false, depthWrite: false,
      fragmentShader: 'uniform sampler2D t; uniform float th; varying vec2 vUv; void main(){ vec3 c = texture2D(t, vUv).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(th, th + 0.6, l), 1.0); }' });
    const blur = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, dir: { value: new THREE.Vector2() } }, vertexShader: vs, depthTest: false, depthWrite: false,
      fragmentShader: 'uniform sampler2D t; uniform vec2 dir; varying vec2 vUv; void main(){ vec3 s = texture2D(t, vUv).rgb * 0.227; s += (texture2D(t, vUv + dir*1.385).rgb + texture2D(t, vUv - dir*1.385).rgb) * 0.316; s += (texture2D(t, vUv + dir*3.23).rgb + texture2D(t, vUv - dir*3.23).rgb) * 0.0703; gl_FragColor = vec4(s, 1.0); }' });
    const comp = new THREE.ShaderMaterial({
      uniforms: { t: { value: null }, b1: { value: null }, b2: { value: null }, bloom: { value: 0.6 }, exposure: { value: 1 }, time: { value: 0 }, aspect: { value: 1 }, flash: { value: 0 }, storm: { value: 0 }, hurt: { value: 0 } },
      vertexShader: vs, depthTest: false, depthWrite: false,
      fragmentShader: `
        uniform sampler2D t, b1, b2; uniform float bloom, exposure, time, aspect, flash, storm, hurt; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){
          vec2 c = vUv - 0.5; c.x *= aspect; float r = length(c);
          vec3 col = texture2D(t, vUv).rgb;
          col += (texture2D(b1, vUv).rgb * 0.6 + texture2D(b2, vUv).rgb * 0.9) * bloom;
          col *= exposure;
          // a filmic shoulder for the highlights, then a little contrast and saturation
          // (it only ever rolls off: the brightest light stays the brightest, it doesn't turn grey)
          vec3 hi = max(col - 0.8, 0.0); col = min(col, vec3(0.8)) + hi / (1.0 + hi * 4.0);
          col = mix(col, col * col * (3.0 - 2.0 * col), 0.32);
          float l = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(vec3(l), col, 1.1);
          // grade: cool shadows, warm light
          col = mix(col, col * vec3(0.93, 0.99, 1.07), (1.0 - l) * 0.4);
          col = mix(col, col * vec3(1.06, 1.01, 0.93), l * 0.3);
          // the storm: purple and murky
          col = mix(col, vec3(l) * vec3(0.62, 0.42, 0.95), storm * 0.45);
          col *= 1.0 - smoothstep(0.42, 1.0, r) * (0.42 + storm * 0.3);
          col = mix(col, col * vec3(1.3, 0.55, 0.5), hurt * smoothstep(0.25, 0.9, r));
          col += (h(vUv * 761.0 + time) - 0.5) * 0.018;
          col = mix(col, vec3(1.0), flash);
          gl_FragColor = vec4(col, 1.0);
        }` });
    function pass(m, target){ quad.material = m; renderer.setRenderTarget(target); renderer.render(qs, qc); }
    return {
      setSize(W2, H2){ w = Math.max(2, W2 | 0); h = Math.max(2, H2 | 0); main.setSize(w, h); a.setSize(w >> 2, h >> 2); b.setSize(w >> 2, h >> 2); c.setSize(w >> 3, h >> 3); d.setSize(w >> 3, h >> 3); comp.uniforms.aspect.value = w / h; },
      render(scene, camera, p){
        renderer.setRenderTarget(main); if(p.draw) p.draw(); else renderer.render(scene, camera);
        bright.uniforms.t.value = main.texture; bright.uniforms.th.value = p.threshold || 0.85; pass(bright, a);
        blur.uniforms.t.value = a.texture; blur.uniforms.dir.value.set(1 / (w >> 2), 0); pass(blur, b);
        blur.uniforms.t.value = b.texture; blur.uniforms.dir.value.set(0, 1 / (h >> 2)); pass(blur, a);
        blur.uniforms.t.value = a.texture; blur.uniforms.dir.value.set(1 / (w >> 3), 0); pass(blur, c);
        blur.uniforms.t.value = c.texture; blur.uniforms.dir.value.set(0, 1 / (h >> 3)); pass(blur, d);
        blur.uniforms.t.value = d.texture; blur.uniforms.dir.value.set(2 / (w >> 3), 0); pass(blur, c);
        blur.uniforms.t.value = c.texture; blur.uniforms.dir.value.set(0, 2 / (h >> 3)); pass(blur, d);
        const u = comp.uniforms;
        u.t.value = main.texture; u.b1.value = a.texture; u.b2.value = d.texture;
        u.bloom.value = p.bloom; u.exposure.value = p.exposure || 1; u.time.value = (p.time || 0) % 100; u.flash.value = p.flash || 0; u.storm.value = p.storm || 0; u.hurt.value = p.hurt || 0;
        pass(comp, null);
      },
      dispose(){ [main, a, b, c, d].forEach(t=> t.dispose()); [bright, blur, comp].forEach(m=> m.dispose()); quad.geometry.dispose(); },
    };
  };
})();
