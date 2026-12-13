// rbx/tb-world.js — Thunder Battle's island (NeoTB.World): a seeded island with hills, beaches
// and the sea around it, named places to land, houses made out of the same build pieces players
// place (so they can be shot through, harvested and climbed the same way), forests, rocks, cars,
// a sky with clouds, and the picture the minimap and the big map are drawn from.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {};
  const W = TB.World = {};
  const CELL = W.CELL = 6;        // build grid: 6 wide …
  const LEVEL = W.LEVEL = 4.5;    // … 4.5 tall (an avatar is 2.06)
  const SEA = W.SEA = -0.8;
  const HALF = W.HALF = 270;      // the heightfield covers -HALF..HALF
  const STEP = W.STEP = 3;        // terrain grid spacing
  const N = W.N = Math.round(HALF * 2 / STEP) + 1;

  // ------------------------------------------------------------------ noise
  function rng(seed){ let s = seed >>> 0; return ()=>{ s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  W.rng = rng;
  function hash2(ix, iz){ let h = (ix * 374761393 + iz * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
  function vnoise(x, z){
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
    const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
    const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  }
  const fbm = (x, z)=> vnoise(x, z) * 0.55 + vnoise(x * 2.03 + 17, z * 2.03 - 9) * 0.28 + vnoise(x * 4.1 - 31, z * 4.1 + 5) * 0.17;
  const smooth = (a, b, x)=>{ const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // ------------------------------------------------------------------ places to land
  const POIS = W.POIS = [
    { id:'town',   name:'Thunder Town', x:0,    z:0,    r:44, y:0, kind:'town' },
    { id:'pines',  name:'Pixel Pines',  x:-120, z:-104, r:36, y:0, kind:'cabins' },
    { id:'brick',  name:'Brickton',     x:116,  z:-110, r:40, y:0, kind:'brick' },
    { id:'scrap',  name:'Scrap Yard',   x:126,  z:100,  r:38, y:0, kind:'scrap' },
    { id:'shores', name:'Sunny Shores', x:-18,  z:162,  r:34, y:0, kind:'beach' },
    { id:'bolt',   name:'Bolt Peak',    x:-150, z:56,   r:26, y:9, kind:'tower' },
    { id:'ranch',  name:'Lucky Ranch',  x:42,   z:-176, r:28, y:0, kind:'ranch' },
  ];
  // the coastline: an island about 230 across from the middle, with bays and headlands
  const coastR = (a)=> 218 + 22 * Math.sin(3 * a + 1.1) + 11 * Math.sin(7 * a + 0.4) + 6 * Math.sin(13 * a + 2.0);
  W.coastR = coastR;
  function rawHeight(x, z){
    const r = Math.hypot(x, z), a = Math.atan2(z, x), inside = coastR(a) - r;
    if(inside < 0) return Math.max(-7, -1.2 + inside * 0.09);
    let h = -1.2 + smooth(0, 34, inside) * 2.2;                                  // beach up to grass
    h += (fbm(x / 70, z / 70) - 0.42) * 9 * smooth(24, 90, inside);              // rolling hills
    h += Math.max(0, fbm(x / 34 + 40, z / 34 - 20) - 0.55) * 14 * smooth(40, 110, inside); // a few bumps
    const bd = Math.hypot(x - POIS[5].x, z - POIS[5].z);                           // Bolt Peak's hill
    h += 10.5 * Math.exp(-(bd * bd) / (2 * 34 * 34));
    for(const p of POIS){
      const d = Math.hypot(x - p.x, z - p.z), w = 1 - smooth(p.r * 0.8, p.r * 1.35, d);
      if(w > 0) h = h + (p.y - h) * w;
    }
    return h;
  }

  // the heightfield everything walks on (and the terrain mesh is made of, triangle for triangle)
  const H = W.H = new Float32Array(N * N);
  for(let iz = 0; iz < N; iz++) for(let ix = 0; ix < N; ix++) H[iz * N + ix] = rawHeight(-HALF + ix * STEP, -HALF + iz * STEP);
  // each grid square is split along the diagonal from (ix, iz+1) to (ix+1, iz)
  W.height = function(x, z){
    const fx = (x + HALF) / STEP, fz = (z + HALF) / STEP;
    if(fx < 0 || fz < 0 || fx >= N - 1 || fz >= N - 1) return -7;
    const ix = fx | 0, iz = fz | 0, u = fx - ix, v = fz - iz;
    const h00 = H[iz * N + ix], h10 = H[iz * N + ix + 1], h01 = H[(iz + 1) * N + ix], h11 = H[(iz + 1) * N + ix + 1];
    return u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  };
  W.normalY = function(x, z){
    const e = 1.5, dx = W.height(x + e, z) - W.height(x - e, z), dz = W.height(x, z + e) - W.height(x, z - e);
    return 1 / Math.sqrt(1 + (dx * dx + dz * dz) / (4 * e * e));
  };
  W.onLand = (x, z)=> W.height(x, z) > SEA + 0.35;
  W.poiAt = function(x, z){ let best = null, bd = 1e9; for(const p of POIS){ const d = Math.hypot(x - p.x, z - p.z); if(d < p.r * 1.25 && d < bd){ bd = d; best = p; } } return best; };

  // ------------------------------------------------------------------ the island's contents (seeded, same every match)
  const R = rng(20261210);
  const pieces = W.pieces = [];      // houses: { t, i, j, k, axis|dir, mat }
  const chestSpots = W.chestSpots = [];
  const lootSpots = W.lootSpots = [];
  const ammoSpots = W.ammoSpots = [];
  const trees = W.trees = [];        // { x, z, y, kind, s }
  const rocks = W.rocks = [];        // { x, z, y, s }
  const cars = W.cars = [];          // { x, z, y, yaw, color }
  const bushes = W.bushes = [];
  const blocked = [];                // footprints (x0,z0,x1,z1) nothing else may grow on
  const free = (x, z, pad)=> !blocked.some(b=> x > b[0] - pad && x < b[2] + pad && z > b[1] - pad && z < b[3] + pad);
  const cellOf = (v)=> Math.floor(v / CELL);

  // a house: w x d cells, `floors` storeys, walls with a door and windows, an inside ramp, a roof
  function house(i0, k0, w, d, floors, mat, opts){
    opts = opts || {};
    const doorSide = opts.door != null ? opts.door : (R() * 4) | 0;   // 0:-z 1:+x 2:+z 3:-x
    const ramp = floors > 1 && d >= 2 ? { i: i0, k: k0, dir: 0 } : null; // rises toward +z from level 0
    for(let f = 0; f < floors; f++){
      for(let i = i0; i < i0 + w; i++) for(let k = k0; k < k0 + d; k++){
        // the ramps zigzag up the first column: no floor where a ramp comes up through it
        const hole = ramp && f > 0 && i === i0 && ((f % 2 === 1) ? k === k0 : k === k0 + 1);
        if(!hole) pieces.push({ t:'floor', i, j:f, k, mat });
      }
      if(ramp && f < floors - 1) pieces.push({ t:'ramp', i: i0, j: f, k: f % 2 === 0 ? k0 : k0 + 1, dir: f % 2 === 0 ? 0 : 2, mat });
      // outside walls
      const win = ()=> (R() < (opts.windows != null ? opts.windows : 0.45) ? 'window' : 'wall');
      for(let i = i0; i < i0 + w; i++){
        const mid = i === i0 + ((w - 1) >> 1);
        pieces.push({ t: f === 0 && doorSide === 0 && mid ? 'door' : win(), i, j:f, k:k0, axis:'x', mat });
        pieces.push({ t: f === 0 && doorSide === 2 && mid ? 'door' : win(), i, j:f, k:k0 + d, axis:'x', mat });
      }
      for(let k = k0; k < k0 + d; k++){
        const mid = k === k0 + ((d - 1) >> 1);
        pieces.push({ t: f === 0 && doorSide === 3 && mid ? 'door' : win(), i:i0, j:f, k, axis:'z', mat });
        pieces.push({ t: f === 0 && doorSide === 1 && mid ? 'door' : win(), i:i0 + w, j:f, k, axis:'z', mat });
      }
    }
    // roof: cones, or a flat roof you can stand on
    for(let i = i0; i < i0 + w; i++) for(let k = k0; k < k0 + d; k++){
      if(opts.flat) pieces.push({ t:'floor', i, j:floors, k, mat });
      else pieces.push({ t:'cone', i, j:floors, k, mat: opts.roof || mat });
    }
    // loot inside: a chest or two and some floor loot, on any floor but the ramp's cells
    const spots = [];
    for(let f = 0; f < floors; f++) for(let i = i0; i < i0 + w; i++) for(let k = k0; k < k0 + d; k++){
      if(ramp && i === i0 && (k === k0 || k === k0 + 1)) continue;
      spots.push({ x:(i + 0.5) * CELL, y:f * LEVEL + 0.15, z:(k + 0.5) * CELL });
    }
    for(let n = spots.length - 1; n > 0; n--){ const m = (R() * (n + 1)) | 0; [spots[n], spots[m]] = [spots[m], spots[n]]; }
    const nChest = opts.chests != null ? opts.chests : (R() < 0.75 ? 1 : 2);
    spots.slice(0, nChest).forEach(s=> chestSpots.push(Object.assign({ yaw:((R() * 4) | 0) * Math.PI / 2 }, s)));
    spots.slice(nChest, nChest + 2).forEach(s=> lootSpots.push(s));
    if(spots[nChest + 2] && R() < 0.5) ammoSpots.push(spots[nChest + 2]);
    blocked.push([i0 * CELL - 2, k0 * CELL - 2, (i0 + w) * CELL + 2, (k0 + d) * CELL + 2]);
  }
  // a lookout tower: 1x2 cells of zigzag ramps, `levels` high, windows all round, loot at the top
  function tower(i0, k0, levels, mat){
    house(i0, k0, 1, 2, levels, mat, { flat:true, door:0, chests:0, windows:0.75 });
    // the top storey (beside where the last ramp comes up) gets the good chest
    const f = levels - 1;
    chestSpots.push({ x:(i0 + 0.5) * CELL, y:f * LEVEL + 0.15, z:(k0 + (f % 2 === 1 ? 1.5 : 0.5)) * CELL, yaw:0, good:true });
  }
  function lifted(levels, fn){
    const p0 = pieces.length, c0 = chestSpots.length, l0 = lootSpots.length, a0 = ammoSpots.length;
    fn();
    for(let n = p0; n < pieces.length; n++) pieces[n].j += levels;
    [[chestSpots, c0], [lootSpots, l0], [ammoSpots, a0]].forEach(([list, from])=>{ for(let n = from; n < list.length; n++) list[n].y += levels * LEVEL; });
  }
  function car(x, z, yaw, color){ if(!free(x, z, 2)) return; const y = W.height(x, z); if(y < 0) return; cars.push({ x, z, y, yaw, color }); blocked.push([x - 3, z - 3, x + 3, z + 3]); }

  // Thunder Town: houses round a square with a tall clock tower
  (function(){
    const P = POIS[0], ci = cellOf(P.x), ck = cellOf(P.z);
    tower(ci - 1, ck - 1, 5, 'brick');
    [[-5, -5, 2, 2, 2, 'wood'], [3, -5, 2, 3, 2, 'brick'], [-5, 3, 3, 2, 1, 'wood'], [3, 3, 2, 2, 2, 'wood'],
     [-1, -6, 2, 1, 1, 'brick'], [-1, 5, 2, 1, 1, 'wood'], [-6, -1, 1, 2, 1, 'brick'], [5, -1, 1, 2, 1, 'wood']].forEach(([di, dk, w, d, f, m])=> house(ci + di, ck + dk, w, d, f, m, { roof: m === 'wood' ? 'brick' : 'metal' }));
    car(P.x + 14, P.z - 2, 0.2, 0xd94040); car(P.x - 14, P.z + 4, 1.6, 0x3a7bd5); car(P.x + 3, P.z + 16, 3.0, 0xf0c419);
  })();
  // Pixel Pines: wooden cabins in a pine forest
  (function(){
    const P = POIS[1], ci = cellOf(P.x), ck = cellOf(P.z);
    [[-3, -3, 2, 2, 1], [2, -4, 1, 2, 1], [-4, 2, 2, 1, 1], [1, 1, 2, 2, 2], [-1, 5, 1, 1, 1]].forEach(([di, dk, w, d, f])=> house(ci + di, ck + dk, w, d, f, 'wood', { roof:'wood' }));
  })();
  // Brickton: two-storey brick houses on a grid of streets
  (function(){
    const P = POIS[2], ci = cellOf(P.x), ck = cellOf(P.z);
    [[-5, -5], [-1, -5], [3, -5], [-5, 1], [-1, 1], [3, 1]].forEach(([di, dk], n)=> house(ci + di, ck + dk, 2, 3, n === 4 ? 3 : 2, 'brick', { flat: n % 2 === 0, roof:'metal' }));
    for(let n = 0; n < 5; n++) car(P.x - 30 + n * 14, P.z - 8 + (n % 2) * 4, (n % 2) * Math.PI, [0x2e8b57, 0xd94040, 0xeeeeee, 0x3a7bd5, 0x222222][n]);
  })();
  // Scrap Yard: metal sheds, shipping containers and lots of cars to strip for metal
  (function(){
    const P = POIS[3], ci = cellOf(P.x), ck = cellOf(P.z);
    house(ci - 4, ck - 3, 3, 2, 1, 'metal', { flat:true, door:2, windows:0.2, chests:2 });
    house(ci + 2, ck + 2, 2, 2, 2, 'metal', { flat:true, windows:0.3 });
    // containers: 1x2 metal boxes, open at one end
    [[-3, 3], [-1, 3], [2, -4], [4, -4]].forEach(([di, dk])=>{
      const i = ci + di, k = ck + dk;
      pieces.push({ t:'wall', i, j:0, k, axis:'z', mat:'metal' }, { t:'wall', i:i + 1, j:0, k, axis:'z', mat:'metal' },
        { t:'wall', i, j:0, k:k + 1, axis:'z', mat:'metal' }, { t:'wall', i:i + 1, j:0, k:k + 1, axis:'z', mat:'metal' },
        { t:'wall', i, j:0, k:k + 2, axis:'x', mat:'metal' }, { t:'floor', i, j:1, k, mat:'metal' }, { t:'floor', i, j:1, k:k + 1, mat:'metal' });
      lootSpots.push({ x:(i + 0.5) * CELL, y:0.15, z:(k + 1.4) * CELL });
      blocked.push([i * CELL - 1, k * CELL - 1, (i + 1) * CELL + 1, (k + 2) * CELL + 1]);
    });
    const r = rng(77);
    for(let n = 0; n < 60 && cars.length < 18; n++){ const a = r() * Math.PI * 2, d = 10 + r() * 30; car(P.x + Math.cos(a) * d, P.z + Math.sin(a) * d, r() * 6.28, [0x8a8f96, 0x6b4f3a, 0x9c3b30, 0x3d5a80, 0x7a7a52][n % 5]); }
  })();
  // Sunny Shores: beach houses on stilts-free sand, flat roofs to snipe from
  (function(){
    const P = POIS[4], ci = cellOf(P.x), ck = cellOf(P.z);
    [[-5, -2, 2, 2, 1], [-1, -3, 2, 2, 2], [3, -2, 2, 2, 1], [-3, 2, 2, 1, 1], [2, 2, 1, 2, 1]].forEach(([di, dk, w, d, f])=> house(ci + di, ck + dk, w, d, f, 'wood', { flat:true, windows:0.7 }));
  })();
  // Bolt Peak: a tall metal tower on top of the hill, with the best chest on the island
  (function(){
    const P = POIS[5], ci = cellOf(P.x), ck = cellOf(P.z);
    const base = Math.round(P.y / LEVEL);   // the hilltop is flattened to a grid level
    lifted(base, ()=>{
      tower(ci, ck, 6, 'metal');
      house(ci + 2, ck - 2, 2, 2, 1, 'brick', { roof:'metal' });
      house(ci - 3, ck + 1, 2, 1, 1, 'wood', { roof:'wood' });
    });
  })();
  // Lucky Ranch: a big barn and a farmhouse
  (function(){
    const P = POIS[6], ci = cellOf(P.x), ck = cellOf(P.z);
    house(ci - 3, ck - 2, 3, 3, 2, 'wood', { roof:'brick', door:2, chests:2 });
    house(ci + 2, ck - 1, 2, 2, 1, 'brick', { roof:'wood' });
  })();
  // lone houses out in the wild
  [[60, 60], [-70, 10], [40, -60], [-60, -40], [70, -10], [-100, 120], [170, 10], [-175, -40], [20, 90], [-40, -150], [90, 150]].forEach(([x, z], n)=>{
    const h = W.height(x, z);
    if(h < 0.3) return;
    lifted(Math.max(0, Math.round(h / LEVEL)), ()=> house(cellOf(x), cellOf(z), n % 3 ? 1 : 2, 2, n % 2 ? 2 : 1, ['wood', 'brick', 'metal'][n % 3], { flat: n % 4 === 0 }));
  });
  // houses sit on the grid: the ground under each one is flattened to its floor level
  (function(){
    const box = new Map();
    pieces.forEach(p=>{ if(p.t !== 'floor' && p.t !== 'ramp') return; const key = p.i + ',' + p.k; const y = (p.j) * LEVEL; if(!box.has(key) || box.get(key) > y) box.set(key, y); });
    for(let iz = 0; iz < N; iz++) for(let ix = 0; ix < N; ix++){
      const x = -HALF + ix * STEP, z = -HALF + iz * STEP;
      let best = null, bw = 0;
      for(let di = -1; di <= 1; di++) for(let dk = -1; dk <= 1; dk++){
        const ci = cellOf(x) + di, ck = cellOf(z) + dk, y = box.get(ci + ',' + ck);
        if(y == null) continue;
        const dx = Math.max(ci * CELL - x, 0, x - (ci + 1) * CELL), dz = Math.max(ck * CELL - z, 0, z - (ck + 1) * CELL);
        const w = 1 - smooth(0, 5, Math.hypot(dx, dz));
        if(w > bw){ bw = w; best = y; }
      }
      if(best != null){ const k = iz * N + ix; H[k] = H[k] + (best - 0.05 - H[k]) * bw; }
    }
  })();

  // nature: pine forests, round trees, rocks, bushes
  (function(){
    const pines = POIS[1];
    for(let n = 0; n < 4200 && trees.length < 340; n++){
      const x = (R() * 2 - 1) * 230, z = (R() * 2 - 1) * 230;
      const h = W.height(x, z);
      if(h < 0.6 || W.normalY(x, z) < 0.86 || !free(x, z, 3)) continue;
      const poi = W.poiAt(x, z);
      const inPines = Math.hypot(x - pines.x, z - pines.z) < 70;
      if(poi && poi !== pines && Math.hypot(x - poi.x, z - poi.z) < poi.r * 0.85) continue;
      const dens = inPines ? 0.9 : 0.13 + Math.max(0, fbm(x / 40, z / 40) - 0.5) * 1.4;
      if(R() > dens) continue;
      if(trees.some(t=> Math.abs(t.x - x) < 5 && Math.abs(t.z - z) < 5)) continue;
      trees.push({ x, z, y:h, kind: inPines || R() < 0.45 ? 'pine' : 'round', s: 0.8 + R() * 0.55 });
    }
    for(let n = 0; n < 1500 && rocks.length < 90; n++){
      const x = (R() * 2 - 1) * 235, z = (R() * 2 - 1) * 235, h = W.height(x, z);
      if(h < 0 || !free(x, z, 4) || W.poiAt(x, z)) continue;
      if(trees.some(t=> Math.abs(t.x - x) < 4 && Math.abs(t.z - z) < 4)) continue;
      rocks.push({ x, z, y:h, s: 1 + R() * 1.6, rot: R() * 6.28 });
    }
    for(let n = 0; n < 2000 && bushes.length < 220; n++){
      const x = (R() * 2 - 1) * 230, z = (R() * 2 - 1) * 230, h = W.height(x, z);
      if(h < 0.4 || !free(x, z, 2)) continue;
      bushes.push({ x, z, y:h, s: 0.5 + R() * 0.45 });
    }
  })();

  // ------------------------------------------------------------------ meshes
  // ground colours: sand by the water, grass (darker in the woods), dirt roads, grey on steep slopes
  const ROADS = [[0, 1], [0, 2], [0, 3], [0, 4], [0, 6], [1, 5], [3, 4], [2, 6]];
  function roadDist(x, z){
    let best = 1e9;
    for(const [a, b] of ROADS){
      const A = POIS[a], B = POIS[b], dx = B.x - A.x, dz = B.z - A.z, L2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - A.x) * dx + (z - A.z) * dz) / L2));
      const px = A.x + dx * t + Math.sin(t * 9 + a) * 6, pz = A.z + dz * t + Math.cos(t * 7 + b) * 6;
      best = Math.min(best, Math.hypot(x - px, z - pz));
    }
    return best;
  }
  W.roadDist = roadDist;
  W.buildTerrain = function(opts){
    const real = !!(opts && opts.real);
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3);
    // (ULTIMATE: earthier, less saturated colours — the textures and the light do the rest)
    const P = real
      ? { sand: 0xcdb98a, grass: 0x58803a, grass2: 0x6f8f3e, forest: 0x3d5e2a, dirt: 0x86694a, rock: 0x7b7770, wet: 0x9c8a62, town: 0x7f8a5a }
      : { sand: 0xe8d49a, grass: 0x63b347, grass2: 0x4f9a3a, forest: 0x3f7f33, dirt: 0xa88458, rock: 0x8d8a84, wet: 0xc9b47c, town: 0x9bb06a };
    const c = new THREE.Color(), sand = new THREE.Color(P.sand), grass = new THREE.Color(P.grass), grass2 = new THREE.Color(P.grass2),
      forest = new THREE.Color(P.forest), dirt = new THREE.Color(P.dirt), rock = new THREE.Color(P.rock), wet = new THREE.Color(P.wet), town = new THREE.Color(P.town);
    const dry = new THREE.Color(0x8f8a4a);
    for(let iz = 0; iz < N; iz++) for(let ix = 0; ix < N; ix++){
      const k = iz * N + ix, x = -HALF + ix * STEP, z = -HALF + iz * STEP, h = H[k];
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      const n = fbm(x / 25, z / 25);
      c.copy(grass).lerp(grass2, n);
      if(real){ c.lerp(dry, Math.max(0, fbm(x / 60 + 40, z / 60) - 0.5) * 0.9); c.multiplyScalar(0.9 + fbm(x / 7, z / 7 + 9) * 0.2); }
      if(Math.hypot(x - POIS[1].x, z - POIS[1].z) < 75) c.lerp(forest, 0.65 * smooth(75, 40, Math.hypot(x - POIS[1].x, z - POIS[1].z)));
      const poi = W.poiAt(x, z);
      if(poi && poi.kind !== 'cabins') c.lerp(town, 0.35 * (1 - smooth(poi.r * 0.6, poi.r * 1.2, Math.hypot(x - poi.x, z - poi.z))));
      const rd = roadDist(x, z);
      if(rd < 4.5 && h > 0.3) c.lerp(dirt, 0.85 * (1 - smooth(2.5, 4.5, rd)));
      const coast = coastR(Math.atan2(z, x)) - Math.hypot(x, z);
      if(coast < 30) c.lerp(sand, smooth(30, 14, coast));
      if(h < SEA + 0.2) c.copy(wet).multiplyScalar(0.85);
      const ny = W.normalY(x, z);
      if(ny < 0.9) c.lerp(rock, smooth(0.9, 0.75, ny));
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    const idx = new Uint32Array((N - 1) * (N - 1) * 6);
    let o = 0;
    for(let iz = 0; iz < N - 1; iz++) for(let ix = 0; ix < N - 1; ix++){
      const a = iz * N + ix, b = a + 1, d = a + N, e = d + 1;
      idx[o++] = a; idx[o++] = d; idx[o++] = b;   // (ix,iz) (ix,iz+1) (ix+1,iz)
      idx[o++] = b; idx[o++] = d; idx[o++] = e;   // (ix+1,iz) (ix,iz+1) (ix+1,iz+1)
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    const uv = new Float32Array(N * N * 2), rep = real ? 5 : 9;
    for(let k = 0; k < N * N; k++){ uv[k * 2] = pos[k * 3] / rep; uv[k * 2 + 1] = pos[k * 3 + 2] / rep; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    let mat;
    if(real){
      const t = TB.Real.groundTex();
      mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: t.map, normalMap: t.normalMap, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.97, metalness: 0, envMapIntensity: 0.3 });
    } else mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: grassTexture() });
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    return m;
  };
  function grassTexture(){
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const x = cv.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, 128, 128);
    const r = rng(5);
    for(let n = 0; n < 900; n++){ const v = 200 + (r() * 55) | 0; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(r() * 128, r() * 128, 1 + r() * 2, 2 + r() * 4); }
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    return t;
  }
  W.buildSea = function(opts){
    if(opts && opts.real){
      const grp = TB.Real.sea();
      const ring = new THREE.Mesh(new THREE.RingGeometry(205, 262, 96, 1), new THREE.MeshBasicMaterial({ color: 0x7fd1d8, transparent: true, opacity: 0.12, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = SEA + 0.06; grp.add(ring);
      return grp;
    }
    const g = new THREE.PlaneGeometry(3000, 3000, 1, 1); g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshPhongMaterial({ color: 0x2ea7d8, shininess: 90, specular: 0x9fdcff, transparent: true, opacity: 0.88 }));
    m.position.y = SEA;
    // a bright band of shallow water round the beaches
    const ring = new THREE.Mesh(new THREE.RingGeometry(200, 262, 96, 1), new THREE.MeshBasicMaterial({ color: 0x8be3f0, transparent: true, opacity: 0.32, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = SEA + 0.04;
    const grp = new THREE.Group(); grp.add(m, ring);
    return grp;
  };
  W.buildSky = function(opts){
    if(opts && opts.real) return TB.Real.sky();
    const g = new THREE.SphereGeometry(1400, 32, 16);
    const col = new Float32Array(g.attributes.position.count * 3), top = new THREE.Color(0x2f86e6), mid = new THREE.Color(0x8cc8ff), hor = new THREE.Color(0xe4f3ff), c = new THREE.Color();
    for(let i = 0; i < g.attributes.position.count; i++){
      const y = g.attributes.position.getY(i) / 1400;
      if(y > 0.25) c.copy(mid).lerp(top, Math.min(1, (y - 0.25) / 0.6)); else c.copy(hor).lerp(mid, Math.max(0, y + 0.05) / 0.3);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const sky = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    const grp = new THREE.Group(); grp.add(sky);
    // soft clouds
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const x = cv.getContext('2d');
    for(let n = 0; n < 7; n++){
      const gx = 30 + n * 11 + (n % 2) * 4, gy = 64 + (n % 3 - 1) * 9, r = 22 + (n % 3) * 6;
      const gr = x.createRadialGradient(gx, gy, 0, gx, gy, r); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gr; x.beginPath(); x.arc(gx, gy, r, 0, 7); x.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    const r = rng(9);
    grp.clouds = [];
    for(let n = 0; n < 26; n++){
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
      const a = r() * 6.28, d = 150 + r() * 420;
      s.position.set(Math.cos(a) * d, 150 + r() * 70, Math.sin(a) * d);
      s.scale.set(110 + r() * 90, 55 + r() * 30, 1);
      grp.add(s); grp.clouds.push(s);
    }
    return grp;
  };
  // trees, rocks, bushes and cars: instanced (a few draw calls for hundreds of them)
  W.buildNature = function(opts){
    if(opts && opts.real) return buildNatureReal();
    const grp = new THREE.Group();
    const lam = (c)=> new THREE.MeshLambertMaterial({ color: c });
    const trunkG = new THREE.CylinderGeometry(0.32, 0.46, 3.2, 7); trunkG.translate(0, 1.6, 0);
    const pineG = (function(){ const a = new THREE.ConeGeometry(2.6, 4.2, 8); a.translate(0, 4.6, 0); const b = new THREE.ConeGeometry(2.0, 3.6, 8); b.translate(0, 6.8, 0); const c = new THREE.ConeGeometry(1.3, 2.8, 8); c.translate(0, 8.8, 0); return mergeGeoms([a, b, c]); })();
    const roundG = (function(){ const a = new THREE.IcosahedronGeometry(2.6, 1); a.translate(0, 5.2, 0); const b = new THREE.IcosahedronGeometry(1.8, 1); b.translate(1.4, 4.4, 0.6); const c = new THREE.IcosahedronGeometry(1.7, 1); c.translate(-1.2, 4.6, -0.7); return mergeGeoms([a, b, c]); })();
    const inst = (geo, mat, list, filter, scale)=>{
      const sel = list.map((t, i)=> [t, i]).filter(([t])=> !filter || filter(t));
      const m = new THREE.InstancedMesh(geo, mat, Math.max(1, sel.length));
      m.count = sel.length; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      const o = new THREE.Object3D();
      sel.forEach(([t], n)=>{ o.position.set(t.x, t.y - 0.1, t.z); o.rotation.set(0, t.rot || (t.x * 7.3 % 6.28), 0); o.scale.setScalar((scale || 1) * (t.s || 1)); o.updateMatrix(); m.setMatrixAt(n, o.matrix); t._slots = t._slots || []; t._slots.push([m, n]); });
      m.instanceMatrix.needsUpdate = true;
      grp.add(m); return m;
    };
    inst(trunkG, lam(0x7a5332), trees);
    inst(pineG, lam(0x2f7d3b), trees, (t)=> t.kind === 'pine');
    inst(roundG, lam(0x5daa3f), trees, (t)=> t.kind === 'round');
    const rockG = new THREE.DodecahedronGeometry(1.4, 0); rockG.scale(1.2, 0.8, 1); rockG.translate(0, 0.5, 0);
    inst(rockG, new THREE.MeshLambertMaterial({ color: 0x9a978f }), rocks);
    const bushG = (function(){ const a = new THREE.IcosahedronGeometry(0.9, 1); a.translate(0, 0.5, 0); const b = new THREE.IcosahedronGeometry(0.7, 1); b.translate(0.6, 0.4, 0.2); return mergeGeoms([a, b]); })();
    const bm = inst(bushG, lam(0x4f9e3c), bushes); bm.castShadow = false;
    // cars: a body and a cabin, each its own colour
    cars.forEach(c=>{
      const g = new THREE.Group();
      const paint = new THREE.MeshPhongMaterial({ color: c.color, shininess: 60 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.1, 2.1), paint); body.position.y = 0.95;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.9, 1.9), new THREE.MeshPhongMaterial({ color: 0x2a3440, shininess: 90 })); cab.position.set(-0.3, 1.9, 0);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.12, 1.86), paint); roof.position.set(-0.3, 2.38, 0);
      g.add(body, cab, roof);
      const wg = new THREE.CylinderGeometry(0.45, 0.45, 0.35, 12); wg.rotateX(Math.PI / 2);
      [[1.4, 1], [-1.4, 1], [1.4, -1], [-1.4, -1]].forEach(([wx, wz])=>{ const w = new THREE.Mesh(wg, lam(0x1b1b1b)); w.position.set(wx, 0.45, wz); g.add(w); });
      g.position.set(c.x, c.y, c.z); g.rotation.y = c.yaw;
      g.traverse(o=>{ if(o.isMesh){ o.castShadow = true; o.receiveShadow = true; } });
      grp.add(g); c.mesh = g;
    });
    return grp;
  };
  // ULTIMATE: leafy trees and pines made of leaf cards, lumpy rocks, glossy cars
  function buildNatureReal(){
    const RL = TB.Real, grp = new THREE.Group();
    const col = new THREE.Color();
    const inst = (geo, mat, list, filter, tint)=>{
      const sel = list.map((t, i)=> [t, i]).filter(([t])=> !filter || filter(t));
      const m = new THREE.InstancedMesh(geo, mat, Math.max(1, sel.length));
      m.count = sel.length; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      if(mat.userData.depth) m.customDepthMaterial = mat.userData.depth;
      const o = new THREE.Object3D();
      sel.forEach(([t], n)=>{
        o.position.set(t.x, t.y - 0.1, t.z); o.rotation.set(0, t.rot || (t.x * 7.3 % 6.28), 0); o.scale.setScalar(t.s || 1); o.updateMatrix(); m.setMatrixAt(n, o.matrix);
        if(tint){ const v = fbm(t.x / 40, t.z / 40), w = ((t.x * 13.7 + t.z * 7.1) % 1 + 1) % 1; m.setColorAt(n, col.setRGB(0.78 + v * 0.3 + w * 0.12, 0.85 + v * 0.22 + w * 0.08, 0.7 + v * 0.15)); }
        t._slots = t._slots || []; t._slots.push([m, n]);
      });
      m.instanceMatrix.needsUpdate = true; if(m.instanceColor) m.instanceColor.needsUpdate = true;
      grp.add(m); return m;
    };
    const bark = RL.barkTex();
    const barkM = new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, roughness: 0.95, metalness: 0, envMapIntensity: 0.3 });
    inst(RL.trunkGeo('round'), barkM, trees, (t)=> t.kind === 'round');
    inst(RL.trunkGeo('pine'), barkM, trees, (t)=> t.kind === 'pine');
    inst(RL.roundTreeGeo(), RL.leafMaterial(RL.leafTex()), trees, (t)=> t.kind === 'round', true);
    inst(RL.pineGeo(), RL.leafMaterial(RL.needleTex()), trees, (t)=> t.kind === 'pine', true);
    const rt = RL.rockTex();
    inst(RL.rockGeo(), new THREE.MeshStandardMaterial({ map: rt.map, normalMap: rt.normalMap, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.92, metalness: 0, envMapIntensity: 0.3 }), rocks);
    const bm = inst(RL.bushGeo(), RL.leafMaterial(RL.leafTex()), bushes, null, true); bm.castShadow = false;
    // cars: clear-coated paint, tinted glass, chrome, rubber, lights
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x0d141b, roughness: 0.05, metalness: 0.2, clearcoat: 1, envMapIntensity: 1.6 });
    const tyre = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.85 });
    const rim = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, roughness: 0.25, metalness: 1 });
    const lightM = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d6, emissiveIntensity: 0.8, roughness: 0.2 });
    const tailM = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff2020, emissiveIntensity: 0.5, roughness: 0.3 });
    const trimM = new THREE.MeshStandardMaterial({ color: 0x1e1e1e, roughness: 0.6 });
    const bodyG = (function(){
      // a rounded body: a box with bevelled edges (an extruded side profile)
      const s = new THREE.Shape();
      s.moveTo(-2.2, 0.45); s.lineTo(2.05, 0.45); s.quadraticCurveTo(2.25, 0.45, 2.25, 0.7); s.lineTo(2.2, 1.15); s.quadraticCurveTo(2.15, 1.4, 1.8, 1.45);
      s.lineTo(-2.0, 1.5); s.quadraticCurveTo(-2.25, 1.48, -2.25, 1.2); s.lineTo(-2.25, 0.7); s.quadraticCurveTo(-2.25, 0.45, -2.2, 0.45);
      const g = new THREE.ExtrudeGeometry(s, { depth: 1.9, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.08, bevelSegments: 3, curveSegments: 6 });
      g.translate(0, 0, -0.95); g.computeVertexNormals(); return g;
    })();
    const cabG = (function(){
      const s = new THREE.Shape();
      s.moveTo(-1.6, 0); s.lineTo(1.0, 0); s.quadraticCurveTo(0.7, 0.75, 0.35, 0.82); s.lineTo(-1.2, 0.82); s.quadraticCurveTo(-1.5, 0.75, -1.6, 0);
      const g = new THREE.ExtrudeGeometry(s, { depth: 1.66, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 2, curveSegments: 6 });
      g.translate(0, 1.5, -0.83); g.computeVertexNormals(); return g;
    })();
    const wheelG = new THREE.CylinderGeometry(0.46, 0.46, 0.34, 20); wheelG.rotateX(Math.PI / 2);
    const rimG = new THREE.CylinderGeometry(0.27, 0.27, 0.36, 14); rimG.rotateX(Math.PI / 2);
    cars.forEach(c=>{
      const g = new THREE.Group();
      const paint = new THREE.MeshPhysicalMaterial({ color: c.color, roughness: 0.35, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.3 });
      g.add(new THREE.Mesh(bodyG, paint));
      const cab = new THREE.Mesh(cabG, glass); g.add(cab);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 1.7), paint); roof.position.set(-0.45, 2.33, 0); g.add(roof);
      const bump = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, 2.0), trimM); bump.position.set(2.32, 0.65, 0); g.add(bump);
      const bump2 = bump.clone(); bump2.position.x = -2.32; g.add(bump2);
      [-0.68, 0.68].forEach((z)=>{
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.42), lightM); hl.position.set(2.3, 1.12, z); g.add(hl);
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.42), tailM); tl.position.set(-2.33, 1.18, z); g.add(tl);
      });
      [[1.4, 1], [-1.4, 1], [1.4, -1], [-1.4, -1]].forEach(([wx, wz])=>{ const w = new THREE.Mesh(wheelG, tyre); w.position.set(wx, 0.46, wz); g.add(w); const r = new THREE.Mesh(rimG, rim); r.position.copy(w.position); g.add(r); });
      g.position.set(c.x, c.y, c.z); g.rotation.y = c.yaw;
      g.traverse(o=>{ if(o.isMesh){ o.castShadow = true; o.receiveShadow = true; } });
      grp.add(g); c.mesh = g;
    });
    return grp;
  }
  function mergeGeoms(list){
    const geos = list.map(g=> g.index ? g.toNonIndexed() : g);
    const out = new THREE.BufferGeometry();
    ['position', 'normal', 'uv'].forEach(name=>{
      if(!geos.every(g=> g.attributes[name])) return;
      const size = geos[0].attributes[name].itemSize, total = geos.reduce((s, g)=> s + g.attributes[name].array.length, 0);
      const arr = new Float32Array(total); let o = 0;
      geos.forEach(g=>{ arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; });
      out.setAttribute(name, new THREE.BufferAttribute(arr, size));
    });
    return out;
  }
  W.mergeGeoms = mergeGeoms;

  // ------------------------------------------------------------------ the map picture (minimap + big map)
  W.mapImage = function(size){
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const x = cv.getContext('2d'), img = x.createImageData(size, size), d = img.data;
    const MAPR = 250;
    for(let py = 0; py < size; py++) for(let px = 0; px < size; px++){
      const wx = (px / size * 2 - 1) * MAPR, wz = (py / size * 2 - 1) * MAPR, h = W.height(wx, wz), o = (py * size + px) * 4;
      let r, g, b;
      if(h < SEA){ const t = Math.min(1, (SEA - h) / 5); r = 70 - t * 30; g = 170 - t * 50; b = 220 - t * 30; }
      else if(coastR(Math.atan2(wz, wx)) - Math.hypot(wx, wz) < 20){ r = 226; g = 208; b = 150; }
      else { const t = Math.min(1, Math.max(0, h / 14)); r = 98 - t * 20 + t * 60; g = 170 - t * 30; b = 80 + t * 40; if(roadDist(wx, wz) < 3) { r = 170; g = 140; b = 95; } }
      d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    const toPx = (v)=> (v / MAPR * 0.5 + 0.5) * size;
    x.fillStyle = 'rgba(40,40,48,0.75)';
    pieces.forEach(p=>{ if(p.t !== 'floor') return; x.fillRect(toPx(p.i * CELL), toPx(p.k * CELL), Math.max(1, CELL / MAPR * size * 0.5), Math.max(1, CELL / MAPR * size * 0.5)); });
    x.fillStyle = 'rgba(30,80,30,0.55)';
    trees.forEach(t=> x.fillRect(toPx(t.x) - 1, toPx(t.z) - 1, 2, 2));
    W.MAPR = MAPR;
    return cv;
  };
})();
