// rbx/tb-build.js — Thunder Battle's building + physics (NeoTB.Build): the grid of walls, floors,
// ramps and roofs (wood, brick or metal) that both the island's houses and players' builds are
// made of, drawn with a handful of instanced meshes; what characters stand on and bump into;
// what bullets hit; and the trees, rocks and cars you can harvest for materials.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {};
  const W = TB.World;
  const C = W.CELL, L = W.LEVEL, T = 0.3;
  const B = TB.Build = {};
  const MATS = B.MATS = {
    wood:  { hp: 150, time: 0.3,  name: 'Wood',  harvest: 'wood' },
    brick: { hp: 300, time: 0.55, name: 'Brick', harvest: 'brick' },
    metal: { hp: 500, time: 0.8,  name: 'Metal', harvest: 'metal' },
  };
  const TYPES = ['wall', 'door', 'window', 'floor', 'ramp', 'cone'];
  // (the world's houses, towers and bridges, plus room for everything players build)
  const CAP = { wall: 6000, door: 700, window: 4500, floor: 6500, ramp: 2200, cone: 1600 };

  // ------------------------------------------------------------------ textures (drawn once)
  function canvasTex(draw){
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    draw(cv.getContext('2d'));
    const t = new THREE.CanvasTexture(cv); t.anisotropy = 4;
    return t;
  }
  const TEX = {};
  function texFor(mat){
    if(TEX[mat]) return TEX[mat];
    const r = W.rng(mat.length * 31);
    if(mat === 'wood') TEX[mat] = canvasTex((x)=>{
      x.fillStyle = '#b07a43'; x.fillRect(0, 0, 256, 256);
      for(let n = 0; n < 8; n++){ const v = 150 + (r() * 40) | 0; x.fillStyle = `rgb(${v + 20},${v - 30},${v - 80})`; x.fillRect(14, 14 + n * 29, 228, 26); }
      x.strokeStyle = 'rgba(70,40,15,0.55)'; x.lineWidth = 3; for(let n = 0; n <= 8; n++){ x.beginPath(); x.moveTo(14, 13 + n * 29); x.lineTo(242, 13 + n * 29); x.stroke(); }
      x.fillStyle = 'rgba(60,35,12,0.35)'; for(let n = 0; n < 60; n++) x.fillRect(14 + r() * 228, 14 + r() * 228, 10 + r() * 30, 1);
      x.fillStyle = '#7a4a22'; x.fillRect(0, 0, 256, 14); x.fillRect(0, 242, 256, 14); x.fillRect(0, 0, 14, 256); x.fillRect(242, 0, 14, 256);
      x.fillStyle = '#3d2a18'; [[7, 7], [249, 7], [7, 249], [249, 249], [128, 7], [128, 249]].forEach(([a, b])=>{ x.beginPath(); x.arc(a, b, 3, 0, 7); x.fill(); });
    });
    else if(mat === 'brick') TEX[mat] = canvasTex((x)=>{
      x.fillStyle = '#d9cfc2'; x.fillRect(0, 0, 256, 256);
      for(let row = 0; row < 11; row++) for(let col = -1; col < 6; col++){
        const v = r(); x.fillStyle = `rgb(${170 + v * 40 | 0},${78 + v * 25 | 0},${58 + v * 15 | 0})`;
        x.fillRect(18 + col * 46 + (row % 2) * 23, 18 + row * 20.5, 42, 17);
      }
      x.fillStyle = '#8d8a86'; x.fillRect(0, 0, 256, 16); x.fillRect(0, 240, 256, 16); x.fillRect(0, 0, 16, 256); x.fillRect(240, 0, 16, 256);
    });
    else TEX[mat] = canvasTex((x)=>{
      const g = x.createLinearGradient(0, 0, 256, 256); g.addColorStop(0, '#8fa3b5'); g.addColorStop(1, '#6d8193'); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
      x.strokeStyle = 'rgba(40,52,64,0.6)'; x.lineWidth = 4; x.strokeRect(20, 20, 216, 216); x.beginPath(); x.moveTo(128, 20); x.lineTo(128, 236); x.moveTo(20, 128); x.lineTo(236, 128); x.stroke();
      x.strokeStyle = 'rgba(255,255,255,0.18)'; x.lineWidth = 8; for(let n = -2; n < 6; n++){ x.beginPath(); x.moveTo(n * 60, 256); x.lineTo(n * 60 + 256, 0); x.stroke(); }
      x.fillStyle = '#4a5a68'; for(let a = 0; a < 4; a++) for(let b = 0; b < 4; b++){ x.beginPath(); x.arc(30 + a * 65, 30 + b * 65, 4, 0, 7); x.fill(); }
      x.fillStyle = '#56687a'; x.fillRect(0, 0, 256, 10); x.fillRect(0, 246, 256, 10); x.fillRect(0, 0, 10, 256); x.fillRect(246, 0, 10, 256);
    });
    return TEX[mat];
  }

  // ------------------------------------------------------------------ geometry for each kind of piece
  function boxG(x0, y0, z0, x1, y1, z1){ const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return g; }
  // the openings of door and window walls, in wall space (x along the wall 0..C, y up 0..L)
  const DOOR = [[0, 0, 2.2, L], [3.8, 0, C, L], [2.2, 3.2, 3.8, L]];
  const WINDOW = [[0, 0, C, 1.5], [0, 3.1, C, L], [0, 1.5, 1.7, 3.1], [4.3, 1.5, C, 3.1]];
  B.DOOR = DOOR; B.WINDOW = WINDOW;
  const GEO = {};
  function geoFor(type){
    if(GEO[type]) return GEO[type];
    let g;
    if(type === 'wall') g = boxG(-C / 2, -L / 2, -T / 2, C / 2, L / 2, T / 2);
    else if(type === 'door' || type === 'window') g = W.mergeGeoms((type === 'door' ? DOOR : WINDOW).map(([a, b, c, d])=>{
      const p = boxG(a - C / 2, b - L / 2, -T / 2, c - C / 2, d - L / 2, T / 2);
      // keep the texture where it would be on a full wall
      const uv = p.attributes.uv, pos = p.attributes.position, nrm = p.attributes.normal;
      for(let n = 0; n < uv.count; n++) if(Math.abs(nrm.getZ(n)) > 0.5) uv.setXY(n, (pos.getX(n) + C / 2) / C, (pos.getY(n) + L / 2) / L);
      return p;
    }));
    else if(type === 'floor') g = boxG(-C / 2, -T / 2, -C / 2, C / 2, T / 2, C / 2);
    else if(type === 'ramp'){
      const len = Math.hypot(C, L);
      g = new THREE.BoxGeometry(C, T, len);
      g.rotateX(-Math.atan2(L, C)); g.translate(0, -T / 2 / Math.cos(Math.atan2(L, C)), 0);
      // steps drawn along the slope
      const uv = g.attributes.uv; for(let n = 0; n < uv.count; n++) uv.setXY(n, uv.getX(n), uv.getY(n) * 2);
    }
    else if(type === 'cone'){ g = new THREE.ConeGeometry(C / Math.SQRT2, L * 0.5, 4, 1); g.rotateY(Math.PI / 4); g.translate(0, L * 0.25, 0); }
    return (GEO[type] = g);
  }

  // ------------------------------------------------------------------ a building system for one match
  B.create = function(scene, opts){
    opts = opts || {};
    const sys = { pieces: new Map(), cols: new Map(), growing: new Set(), onDestroy: opts.onDestroy || null };
    // (how many of each piece there's room for: plenty in a match; opts.caps for just a few, e.g. one country's houses)
    const cap = {}; TYPES.forEach(t=> cap[t] = opts.caps ? Math.max(1, opts.caps[t] | 0) : CAP[t]);
    // one instanced mesh per kind of piece per material
    const meshes = {};
    TYPES.forEach(type=> Object.keys(MATS).forEach(mat=>{
      let material;
      if(opts.real) material = TB.Real.pieceMaterial(type, mat);
      else {
        const tex = texFor(mat);
        let map = tex;
        if(type === 'ramp'){ map = tex.clone(); map.needsUpdate = true; map.wrapS = map.wrapT = THREE.RepeatWrapping; }
        material = new THREE.MeshLambertMaterial({ map });
      }
      const m = new THREE.InstancedMesh(geoFor(type), material, cap[type]);
      // (colours first: setColorAt sizes its buffer from .count)
      const white = new THREE.Color(1, 1, 1); for(let n = 0; n < cap[type]; n++) m.setColorAt(n, white);
      m.count = 0; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
      meshes[type + ':' + mat] = { mesh: m, free: [], top: 0 };
    }));
    sys.meshes = meshes;
    const tmpO = new THREE.Object3D(), tmpC = new THREE.Color();
    let ox = 0, oz = 0;                              // where the instances are measured from (Battlegrounds moves it along with you)

    function keyOf(p){
      if(p.t === 'floor') return 'f:' + p.i + ',' + p.j + ',' + p.k;
      if(p.t === 'ramp' || p.t === 'cone') return 'rc:' + p.i + ',' + p.j + ',' + p.k;
      return 'w' + p.axis + ':' + p.i + ',' + p.j + ',' + p.k;
    }
    sys.keyOf = keyOf;
    // the solid boxes of a piece (walls, doors, windows, floors), in world space
    function boxesOf(p){
      const y0 = p.j * L;
      if(p.t === 'floor') return [[p.i * C, y0 - T / 2, p.k * C, (p.i + 1) * C, y0 + T / 2, (p.k + 1) * C]];
      if(p.t === 'ramp' || p.t === 'cone') return [];
      const parts = p.t === 'door' ? DOOR : p.t === 'window' ? WINDOW : [[0, 0, C, L]];
      return parts.map(([a, b, c, d])=> p.axis === 'x'
        ? [p.i * C + a, y0 + b, p.k * C - T / 2, p.i * C + c, y0 + d, p.k * C + T / 2]
        : [p.i * C - T / 2, y0 + b, p.k * C + a, p.i * C + T / 2, y0 + d, p.k * C + c]);
    }
    // columns a piece touches (walls sit on the edge between two)
    function colsOf(p){
      if(p.t === 'wall' || p.t === 'door' || p.t === 'window') return p.axis === 'x' ? [[p.i, p.k], [p.i, p.k - 1]] : [[p.i, p.k], [p.i - 1, p.k]];
      return [[p.i, p.k]];
    }
    function place(p, s){
      const y0 = p.j * L;
      if(p.t === 'floor') tmpO.position.set((p.i + 0.5) * C, y0, (p.k + 0.5) * C), tmpO.rotation.set(0, 0, 0);
      else if(p.t === 'ramp') tmpO.position.set((p.i + 0.5) * C, y0 + L / 2, (p.k + 0.5) * C), tmpO.rotation.set(0, p.dir * Math.PI / 2, 0);
      else if(p.t === 'cone') tmpO.position.set((p.i + 0.5) * C, y0, (p.k + 0.5) * C), tmpO.rotation.set(0, 0, 0);
      else if(p.axis === 'x') tmpO.position.set((p.i + 0.5) * C, y0 + L / 2, p.k * C), tmpO.rotation.set(0, 0, 0);
      else tmpO.position.set(p.i * C, y0 + L / 2, (p.k + 0.5) * C), tmpO.rotation.set(0, Math.PI / 2, 0);
      tmpO.position.x -= ox; tmpO.position.z -= oz;
      if(p.shake > 0){ tmpO.rotation.x += Math.sin(p.shake * 60) * 0.02 * p.shake * 4; tmpO.rotation.z += Math.cos(p.shake * 50) * 0.02 * p.shake * 4; }
      tmpO.scale.setScalar(s);
      tmpO.updateMatrix();
      const slot = meshes[p.t + ':' + p.mat];
      slot.mesh.setMatrixAt(p.slot, tmpO.matrix);
      slot.mesh.instanceMatrix.needsUpdate = true;
    }
    function tint(p){
      const k = 0.55 + 0.45 * Math.max(0, p.hp / p.maxHp);
      tmpC.setRGB(k, k * (0.9 + 0.1 * k), k * (0.9 + 0.1 * k));
      const slot = meshes[p.t + ':' + p.mat];
      slot.mesh.setColorAt(p.slot, tmpC); slot.mesh.instanceColor.needsUpdate = true;
    }

    sys.rebase = function(x, z){ ox = x; oz = z; Object.keys(meshes).forEach(k=> meshes[k].mesh.position.set(x, 0, z)); for(const p of sys.pieces.values()) place(p, 0.15 + 0.85 * (1 - Math.pow(1 - p.build, 3))); };
    // add a piece; `grow` makes it build up over its material's build time (player builds)
    sys.add = function(spec, grow, owner){
      const p = Object.assign({}, spec);
      p.key = keyOf(p);
      if(sys.pieces.has(p.key)) return null;
      const slot = meshes[p.t + ':' + p.mat];
      if(!slot) return null;
      p.slot = slot.free.length ? slot.free.pop() : (slot.top < cap[p.t] ? slot.top++ : -1);
      if(p.slot < 0) return null;
      slot.mesh.count = Math.max(slot.mesh.count, p.slot + 1);
      p.maxHp = MATS[p.mat].hp * (p.house ? 1 : 1);
      p.owner = owner || null;
      p.boxes = boxesOf(p);
      if(grow){ p.build = 0; p.hp = p.maxHp * 0.12; sys.growing.add(p); }
      else { p.build = 1; p.hp = p.maxHp; }
      sys.pieces.set(p.key, p);
      colsOf(p).forEach(([i, k])=>{ const ck = i + ',' + k; let a = sys.cols.get(ck); if(!a) sys.cols.set(ck, a = []); a.push(p); });
      place(p, grow ? 0.15 : 1); tint(p);
      return p;
    };
    sys.remove = function(p){
      if(!sys.pieces.has(p.key)) return;
      sys.pieces.delete(p.key); sys.growing.delete(p);
      colsOf(p).forEach(([i, k])=>{ const a = sys.cols.get(i + ',' + k); if(a){ const n = a.indexOf(p); if(n >= 0) a.splice(n, 1); } });
      const slot = meshes[p.t + ':' + p.mat];
      tmpO.position.set(0, -999, 0); tmpO.scale.setScalar(0); tmpO.rotation.set(0, 0, 0); tmpO.updateMatrix();
      slot.mesh.setMatrixAt(p.slot, tmpO.matrix); slot.mesh.instanceMatrix.needsUpdate = true;
      slot.free.push(p.slot);
      p.dead = true;
    };
    // damage a piece; true when it breaks
    sys.damage = function(p, amount){
      if(p.dead) return false;
      p.hp -= amount; p.shake = 0.18; sys.growing.add(p);
      if(p.hp <= 0){ sys.remove(p); if(sys.onDestroy) sys.onDestroy(p); return true; }
      tint(p);
      return false;
    };
    sys.update = function(dt){
      for(const p of sys.growing){
        if(p.dead){ sys.growing.delete(p); continue; }
        if(p.build < 1){
          const t = MATS[p.mat].time;
          p.build = Math.min(1, p.build + dt / t);
          p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.88 * dt / t);
          tint(p);
        }
        if(p.shake > 0) p.shake = Math.max(0, p.shake - dt);
        place(p, 0.15 + 0.85 * (1 - Math.pow(1 - p.build, 3)));
        if(p.build >= 1 && !(p.shake > 0)) sys.growing.delete(p);
      }
    };

    // ---------------------------------------------------------------- physics queries
    function colPieces(x, z, rad, out){
      const i0 = Math.floor((x - rad) / C), i1 = Math.floor((x + rad) / C), k0 = Math.floor((z - rad) / C), k1 = Math.floor((z + rad) / C);
      for(let i = i0; i <= i1; i++) for(let k = k0; k <= k1; k++){ const a = sys.cols.get(i + ',' + k); if(a) for(const p of a) if(out.indexOf(p) < 0) out.push(p); }
      return out;
    }
    const near = [];
    // the height of a ramp or roof's top surface at (x, z), or null if (x, z) isn't over it
    function slopeY(p, x, z, pad){
      const x0 = p.i * C, z0 = p.k * C;
      if(x < x0 - pad || x > x0 + C + pad || z < z0 - pad || z > z0 + C + pad) return null;
      const u = Math.min(1, Math.max(0, (x - x0) / C)), v = Math.min(1, Math.max(0, (z - z0) / C));
      if(p.t === 'ramp'){ const f = p.dir === 0 ? v : p.dir === 1 ? u : p.dir === 2 ? 1 - v : 1 - u; return p.j * L + f * L; }
      return p.j * L + L * 0.5 * (1 - Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2);
    }
    sys.slopeY = slopeY;
    // the highest thing to stand on at (x, z) no higher than feet + step
    sys.groundAt = function(x, z, feet, step, rad){
      near.length = 0; colPieces(x, z, rad, near);
      let best = -Infinity, piece = null;
      for(const p of near){
        if(p.t === 'floor'){
          const b = p.boxes[0];
          if(x > b[0] - rad * 0.6 && x < b[3] + rad * 0.6 && z > b[2] - rad * 0.6 && z < b[5] + rad * 0.6 && b[4] <= feet + step && b[4] > best){ best = b[4]; piece = p; }
        } else if(p.t === 'ramp' || p.t === 'cone'){
          const y = slopeY(p, x, z, rad * 0.3);
          if(y != null && y <= feet + step + (p.t === 'ramp' ? 0.5 : 0.2) && y > best){ best = y; piece = p; }
        }
      }
      return { y: best, piece };
    };
    // the lowest ceiling above the head
    sys.ceilingAt = function(x, z, feet, head, rad){
      near.length = 0; colPieces(x, z, rad, near);
      let best = Infinity;
      for(const p of near){
        if(p.t === 'floor'){ const b = p.boxes[0]; if(x > b[0] - rad * 0.5 && x < b[3] + rad * 0.5 && z > b[2] - rad * 0.5 && z < b[5] + rad * 0.5 && b[1] >= feet + 0.6 && b[1] < best) best = b[1]; }
        else if(p.t === 'ramp'){ const y = slopeY(p, x, z, 0); if(y != null && y - T >= feet + 1.2 && y - T < best) best = y - T; }
      }
      return best;
    };
    // push a character (a circle in x/z, from feet to head) out of walls
    sys.pushOut = function(pos, rad, feet, head){
      near.length = 0; colPieces(pos.x, pos.z, rad + 0.3, near);
      let hit = null;
      for(const p of near){
        if(p.t === 'floor' || p.t === 'ramp' || p.t === 'cone') continue;
        for(const b of p.boxes){
          if(head <= b[1] + 0.05 || feet + 0.45 >= b[4]) continue;
          const cx = Math.max(b[0], Math.min(pos.x, b[3])), cz = Math.max(b[2], Math.min(pos.z, b[5]));
          const dx = pos.x - cx, dz = pos.z - cz, d2 = dx * dx + dz * dz;
          if(d2 >= rad * rad) continue;
          if(d2 > 1e-8){ const d = Math.sqrt(d2), k = (rad - d) / d; pos.x += dx * k; pos.z += dz * k; }
          else { // centre inside the box: out the nearest side
            const o = [pos.x - b[0], b[3] - pos.x, pos.z - b[2], b[5] - pos.z], m = Math.min(...o);
            if(m === o[0]) pos.x = b[0] - rad; else if(m === o[1]) pos.x = b[3] + rad; else if(m === o[2]) pos.z = b[2] - rad; else pos.z = b[5] + rad;
          }
          hit = p;
        }
      }
      return hit;
    };
    // is there a wall/floor between two points? (line of sight, cheap)
    sys.blocked = function(a, b){ const d = new THREE.Vector3().subVectors(b, a), len = d.length(); if(len < 1e-3) return false; d.divideScalar(len); const h = sys.raycast(a, d, len); return !!(h && h.dist < len - 0.2); };

    // ---------------------------------------------------------------- ray casting (bullets, aim)
    function rayBox(o, d, b, tmax){
      let t0 = 0, t1 = tmax, nAxis = -1, nSign = 0;
      for(let a = 0; a < 3; a++){
        const oa = a === 0 ? o.x : a === 1 ? o.y : o.z, da = a === 0 ? d.x : a === 1 ? d.y : d.z, lo = b[a], hi = b[a + 3];
        if(Math.abs(da) < 1e-9){ if(oa < lo || oa > hi) return null; continue; }
        let ta = (lo - oa) / da, tb = (hi - oa) / da, s = -1;
        if(ta > tb){ const q = ta; ta = tb; tb = q; s = 1; }
        if(ta > t0){ t0 = ta; nAxis = a; nSign = s; }
        if(tb < t1) t1 = tb;
        if(t0 > t1) return null;
      }
      return { t: t0, axis: nAxis, sign: nSign };
    }
    function raySlope(o, d, p, tmax){
      // clip to the piece's cell box, then march
      const b = [p.i * C, p.j * L - 0.2, p.k * C, (p.i + 1) * C, p.j * L + (p.t === 'ramp' ? L : L * 0.5) + 0.05, (p.k + 1) * C];
      const h = rayBox(o, d, b, tmax); if(!h) return null;
      const exit = Math.min(tmax, h.t + 12);
      for(let t = h.t; t <= exit; t += 0.15){
        const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
        const s = slopeY(p, x, z, 0);
        if(s != null && y <= s + 0.02 && y >= s - T - 0.1) return { t };
        if(x < b[0] - 0.2 || x > b[3] + 0.2 || z < b[2] - 0.2 || z > b[5] + 0.2) break;
      }
      return null;
    }
    const seen = new Set();
    sys.raycast = function(o, d, maxDist){
      seen.clear();
      let best = null;
      // walk the columns the ray passes over (2D DDA)
      let i = Math.floor(o.x / C), k = Math.floor(o.z / C);
      const si = d.x > 0 ? 1 : -1, sk = d.z > 0 ? 1 : -1;
      const tdi = Math.abs(d.x) > 1e-9 ? C / Math.abs(d.x) : Infinity, tdk = Math.abs(d.z) > 1e-9 ? C / Math.abs(d.z) : Infinity;
      let ti = Math.abs(d.x) > 1e-9 ? ((d.x > 0 ? (i + 1) * C - o.x : o.x - i * C) / Math.abs(d.x)) : Infinity;
      let tk = Math.abs(d.z) > 1e-9 ? ((d.z > 0 ? (k + 1) * C - o.z : o.z - k * C) / Math.abs(d.z)) : Infinity;
      let tEnter = 0;
      for(let guard = 0; guard < 400 && tEnter <= maxDist; guard++){
        const a = sys.cols.get(i + ',' + k);
        if(a) for(const p of a){
          if(seen.has(p)) continue; seen.add(p);
          if(p.t === 'ramp' || p.t === 'cone'){
            const h = raySlope(o, d, p, best ? best.dist : maxDist);
            if(h && (!best || h.t < best.dist)) best = { piece: p, dist: h.t, normal: new THREE.Vector3(0, 1, 0) };
          } else for(const b of p.boxes){
            const h = rayBox(o, d, b, best ? best.dist : maxDist);
            if(h && (!best || h.t < best.dist)){ const n = new THREE.Vector3(); if(h.axis >= 0) n.setComponent(h.axis, h.sign); best = { piece: p, dist: h.t, normal: n }; }
          }
        }
        const tNext = Math.min(ti, tk);
        if(best && best.dist <= tNext) break;
        tEnter = tNext;
        if(ti < tk){ i += si; ti += tdi; } else { k += sk; tk += tdk; }
      }
      if(best) best.point = new THREE.Vector3().copy(o).addScaledVector(d, best.dist);
      return best;
    };
    // the ground: march along the ray, then refine
    sys.rayTerrain = function(o, d, maxDist){
      let prev = 0, step = 1.0;
      if(o.y - W.height(o.x, o.z) < 0) return { dist: 0 };
      for(let t = step; t <= maxDist; t += step){
        const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
        if(y < W.height(x, z)){
          let a = prev, b = t;
          for(let n = 0; n < 12; n++){ const m = (a + b) / 2; if(o.y + d.y * m < W.height(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; }
          return { dist: b, point: new THREE.Vector3(o.x + d.x * b, o.y + d.y * b, o.z + d.z * b) };
        }
        prev = t;
        if(t > 30) step = 2;
      }
      return null;
    };
    return sys;
  };

  // ------------------------------------------------------------------ trees, rocks and cars: obstacles you can harvest
  B.objects = function(onGone){
    const list = [], grid = new Map(), G = 12;
    const o3 = new THREE.Object3D();
    const add = (o)=>{
      list.push(o);
      const gi = Math.floor(o.x / G), gk = Math.floor(o.z / G);
      for(let a = gi - 1; a <= gi + 1; a++) for(let b = gk - 1; b <= gk + 1; b++){ const key = a + ',' + b; let arr = grid.get(key); if(!arr) grid.set(key, arr = []); arr.push(o); }
    };
    W.trees.forEach(t=> add({ kind:'tree', src:t, x:t.x, z:t.z, y:t.y, r: 0.55 * t.s, h: 3.2 * t.s, cr: 2.4 * t.s, ch: 9.5 * t.s, hp: Math.round(150 * t.s), mat:'wood', per: 7 }));
    W.rocks.forEach(t=> add({ kind:'rock', src:t, x:t.x, z:t.z, y:t.y, r: 1.55 * t.s, h: 1.5 * t.s, hp: Math.round(260 * t.s), mat:'brick', per: 8 }));
    W.cars.forEach(c=>{
      const ax = Math.cos(c.yaw), az = -Math.sin(c.yaw);
      add({ kind:'car', src:c, x:c.x, z:c.z, y:c.y, r: 1.25, h: 2.4, hp: 400, mat:'metal', per: 10, pts: [[c.x + ax * 1.2, c.z + az * 1.2], [c.x - ax * 1.2, c.z - az * 1.2]] });
    });
    const near = (x, z)=> grid.get(Math.floor(x / G) + ',' + Math.floor(z / G)) || [];
    const centers = (o)=> o.pts || [[o.x, o.z]];
    const api = { list };
    api.near = near;
    // stand on top of rocks and cars
    api.groundAt = function(x, z, feet, step, rad){
      let best = -Infinity;
      for(const o of near(x, z)){
        if(o.gone || o.kind === 'tree') continue;
        for(const [cx, cz] of centers(o)) if(Math.hypot(x - cx, z - cz) < o.r + rad * 0.3 && o.y + o.h <= feet + step && o.y + o.h > best) best = o.y + o.h;
      }
      return best;
    };
    api.pushOut = function(pos, rad, feet){
      for(const o of near(pos.x, pos.z)){
        if(o.gone || feet >= o.y + o.h - 0.05) continue;
        for(const [cx, cz] of centers(o)){
          const dx = pos.x - cx, dz = pos.z - cz, d = Math.hypot(dx, dz), m = o.r + rad;
          if(d < m && d > 1e-6){ pos.x = cx + dx / d * m; pos.z = cz + dz / d * m; }
        }
      }
    };
    // bullets: trunks and canopies stop them, so do rocks and cars
    api.raycast = function(o, d, maxDist){
      let best = null;
      const seen = new Set();
      const steps = Math.ceil(maxDist / G) + 1;
      for(let s = 0; s <= steps; s++){
        const t = Math.min(maxDist, s * G);
        for(const ob of near(o.x + d.x * t, o.z + d.z * t)){
          if(ob.gone || seen.has(ob)) continue; seen.add(ob);
          const cyl = (cx, cz, r, y0, y1)=>{
            const ox = o.x - cx, oz = o.z - cz, a = d.x * d.x + d.z * d.z, b = 2 * (ox * d.x + oz * d.z), c = ox * ox + oz * oz - r * r;
            if(a < 1e-9) return null;
            const disc = b * b - 4 * a * c; if(disc < 0) return null;
            const sq = Math.sqrt(disc); let tt = (-b - sq) / (2 * a); if(tt < 0) tt = (-b + sq) / (2 * a); if(tt < 0 || tt > maxDist) return null;
            const y = o.y + d.y * tt; return y >= y0 && y <= y1 ? tt : null;
          };
          for(const [cx, cz] of centers(ob)){
            let tt = cyl(cx, cz, ob.r, ob.y - 0.5, ob.y + ob.h);
            if(ob.cr){ const t2 = cyl(cx, cz, ob.cr, ob.y + ob.h, ob.y + ob.ch); if(t2 != null && (tt == null || t2 < tt)) tt = t2; }
            if(tt != null && (!best || tt < best.dist)) best = { obj: ob, dist: tt };
          }
        }
        if(best && best.dist < t) break;
      }
      if(best) best.point = new THREE.Vector3().copy(o).addScaledVector(d, best.dist);
      return best;
    };
    // a pickaxe hit: shake it, and remove it when it's used up
    api.damage = function(ob, amount){
      if(ob.gone) return false;
      ob.hp -= amount; ob.shake = 0.25;
      if(ob.hp <= 0){
        ob.gone = true;
        if(ob.src._slots) ob.src._slots.forEach(([m, n])=>{ o3.position.set(0, -999, 0); o3.scale.setScalar(0); o3.updateMatrix(); m.setMatrixAt(n, o3.matrix); m.instanceMatrix.needsUpdate = true; });
        if(ob.src.mesh) ob.src.mesh.visible = false;
        if(onGone) onGone(ob);
        return true;
      }
      return false;
    };
    api.update = function(dt){
      for(const ob of list){
        if(!(ob.shake > 0) || ob.gone) continue;
        ob.shake = Math.max(0, ob.shake - dt);
        const w = Math.sin(ob.shake * 70) * ob.shake * 0.25;
        if(ob.src._slots) ob.src._slots.forEach(([m, n])=>{
          // (instance positions are relative to their batch, which sits at its country's centre)
          o3.position.set(ob.src.x - m.position.x, ob.src.y - 0.1 - m.position.y, ob.src.z - m.position.z); o3.rotation.set(w * 0.5, ob.src.rot || (ob.src.x * 7.3 % 6.28), w); o3.scale.setScalar(ob.src.s || 1); o3.updateMatrix();
          m.setMatrixAt(n, o3.matrix); m.instanceMatrix.needsUpdate = true;
        });
        if(ob.src.mesh) ob.src.mesh.rotation.z = w * 0.3;
      }
    };
    return api;
  };

  // ------------------------------------------------------------------ the see-through preview of what you're about to build
  B.ghost = function(scene){
    const mats = { ok: new THREE.MeshBasicMaterial({ color: 0x5fd0ff, transparent: true, opacity: 0.38, depthWrite: false }), bad: new THREE.MeshBasicMaterial({ color: 0xff5a5a, transparent: true, opacity: 0.38, depthWrite: false }) };
    const lineM = { ok: new THREE.LineBasicMaterial({ color: 0xc8f4ff }), bad: new THREE.LineBasicMaterial({ color: 0xffb3b3 }) };
    const g = new THREE.Group(); g.visible = false; scene.add(g);
    const parts = {};
    ['wall', 'floor', 'ramp', 'cone'].forEach(t=>{
      const m = new THREE.Mesh(geoFor(t), mats.ok), e = new THREE.LineSegments(new THREE.EdgesGeometry(geoFor(t)), lineM.ok);
      const grp = new THREE.Group(); grp.add(m, e); grp.visible = false; g.add(grp); parts[t] = { grp, m, e };
    });
    return {
      group: g,
      show(spec, ok){
        g.visible = !!spec;
        Object.keys(parts).forEach(t=> parts[t].grp.visible = !!spec && t === spec.t);
        if(!spec) return;
        const p = parts[spec.t]; p.m.material = ok ? mats.ok : mats.bad; p.e.material = ok ? lineM.ok : lineM.bad;
        const y0 = spec.j * L, o = p.grp;
        if(spec.t === 'floor'){ o.position.set((spec.i + 0.5) * C, y0, (spec.k + 0.5) * C); o.rotation.set(0, 0, 0); }
        else if(spec.t === 'ramp'){ o.position.set((spec.i + 0.5) * C, y0 + L / 2, (spec.k + 0.5) * C); o.rotation.set(0, spec.dir * Math.PI / 2, 0); }
        else if(spec.t === 'cone'){ o.position.set((spec.i + 0.5) * C, y0, (spec.k + 0.5) * C); o.rotation.set(0, 0, 0); }
        else if(spec.axis === 'x'){ o.position.set((spec.i + 0.5) * C, y0 + L / 2, spec.k * C); o.rotation.set(0, 0, 0); }
        else { o.position.set(spec.i * C, y0 + L / 2, (spec.k + 0.5) * C); o.rotation.set(0, Math.PI / 2, 0); }
      },
    };
  };
})();
