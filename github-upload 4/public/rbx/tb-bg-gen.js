// rbx/tb-bg-gen.js — THUNDER BATTLEGROUNDS' world (TBGen): 9,000 × 9,000 km of continuous land and sea,
// every metre of it worked out from its coordinates. Nothing is stored: ask for any spot and the same
// ground, biome, city, road, outpost and tree come back, on every screen, in the background workers
// (tb-bg-worker.js) and on the server (tbground.js), which is why this file knows nothing about
// three.js or the page.
//
//  - Coordinates are metres from the middle of the world, x east, z south, in 64-bit numbers
//    (at the far edge, 4,500,000 m out, they're still exact to a billionth of a metre).
//  - Only + − × ÷ √ and whole-number hashing are used for anything that shapes the ground, so every
//    machine gets exactly the same bits (sin and friends may differ in the last digit).
//  - G.height(x, z) is the ground you walk on: a 2 m grid, the same triangles you see up close.
'use strict';
(function(root, make){
  const G = make();
  if(typeof module === 'object' && module.exports) module.exports = G; else root.TBGen = G;
})(typeof self !== 'undefined' ? self : this, function(){
  const G = {};
  const HALF = G.HALF = 4500000, SIZE = G.SIZE = HALF * 2;   // 9,000 km across: 81,000,000 km² (Asia: 44,600,000)
  const SEA = G.SEA = -0.8, CELL = G.CELL = 6, LEVEL = G.LEVEL = 4.5;   // (the same as Thunder Battle's own)
  const GRID = G.GRID = 2, TILE = G.TILE = 64, TN = TILE / GRID;
  const SEED = 90210;
  const BIOMES = G.BIOMES = {
    sea:     { name: 'Open Ocean',      icon: '🌊' },
    forest:  { name: 'Pine Coast',      icon: '🌲' },
    desert:  { name: 'Red Canyons',     icon: '🏜️' },
    alpine:  { name: 'Alpine Peaks',    icon: '🏔️' },
    thunder: { name: 'Thunder Plains',  icon: '⚡' },
    city:    { name: 'Megacity',        icon: '🏙️' },
  };

  // ------------------------------------------------------------------ numbers from coordinates
  const imul = Math.imul, floor = Math.floor, abs = Math.abs, sqrt = Math.sqrt, min = Math.min, max = Math.max;
  function hash(ix, iz, s){ let h = (imul(ix, 374761393) + imul(iz, 668265263) + imul(s ^ SEED, 1442695041)) | 0; h = imul(h ^ (h >>> 13), 1274126177); h = imul(h ^ (h >>> 15), 0x2c1b3c6d); return (h ^ (h >>> 16)) >>> 0; }
  const rand = (ix, iz, s)=> hash(ix, iz, s) / 4294967296;
  G.hash = hash; G.rand = rand;
  G.rng = function(seed){ let a = seed >>> 0; return ()=>{ a = (a + 0x6D2B79F5) | 0; let t = imul(a ^ (a >>> 15), 1 | a); t = (t + imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v;
  const sm = (a, b, v)=>{ const t = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t)=> a + (b - a) * t;
  const GX = [1, 0.9238795, 0.7071068, 0.3826834, 0, -0.3826834, -0.7071068, -0.9238795, -1, -0.9238795, -0.7071068, -0.3826834, 0, 0.3826834, 0.7071068, 0.9238795];
  const GZ = [0, 0.3826834, 0.7071068, 0.9238795, 1, 0.9238795, 0.7071068, 0.3826834, 0, -0.3826834, -0.7071068, -0.9238795, -1, -0.9238795, -0.7071068, -0.3826834];
  // gradient noise, about -1..1
  function n2(x, z, s){
    const ix = floor(x), iz = floor(z), fx = x - ix, fz = z - iz;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const a = hash(ix, iz, s) & 15, b = hash(ix + 1, iz, s) & 15, c = hash(ix, iz + 1, s) & 15, d = hash(ix + 1, iz + 1, s) & 15;
    const va = GX[a] * fx + GZ[a] * fz, vb = GX[b] * (fx - 1) + GZ[b] * fz, vc = GX[c] * fx + GZ[c] * (fz - 1), vd = GX[d] * (fx - 1) + GZ[d] * (fz - 1);
    return (va + (vb - va) * u + (vc - va) * v + (va - vb - vc + vd) * u * v) * 1.6;
  }
  // (turned a little, so nothing lines up with the grid)
  const N = (x, z, wl, s)=> n2((x * 0.8 - z * 0.6) / wl, (x * 0.6 + z * 0.8) / wl, s);
  G.noise = N;

  // ------------------------------------------------------------------ the big picture: land and sea, climate, mountains
  // out: [land (> 0) or sea, alpine, desert, thunder, base height]
  function macroRaw(x, z, out){
    let c = 0.335 + 0.52 * N(x, z, 2700000, 1) + 0.30 * N(x, z, 1150000, 2) + 0.17 * N(x, z, 430000, 3) + 0.085 * N(x, z, 165000, 4) + 0.042 * N(x, z, 62000, 5) + 0.018 * N(x, z, 23000, 6) + 0.006 * N(x, z, 7000, 7) + 0.0022 * N(x, z, 2300, 8);
    // the edge of the world is open ocean
    let e = min(HALF - abs(x), HALF - abs(z)); if(e < 1300000){ const w = min(1, e / 260000); e += (N(x, z, 820000, 19) * 420000 + N(x, z, 260000, 119) * 120000 - 120000) * w; c -= 1.6 * (1 - sm(0, 640000, e)); }
    const lat = z / HALF, w1 = N(x, z, 46000, 9), w2 = N(x, z, 9000, 10);
    const T = lat * 0.55 + 0.6 * N(x, z, 1000000, 11) + 0.28 * N(x, z, 270000, 12) + w1 * 0.05 + w2 * 0.014;
    const Mo = 0.75 * N(x, z, 760000, 13) + 0.32 * N(x, z, 200000, 14);
    const belt = 1 - abs(N(x, z, 1250000, 15)) * 2.3 + 0.35 * N(x, z, 240000, 16) - T * 0.35 + w1 * 0.06 + w2 * 0.015;
    const th = 0.8 * N(x, z, 640000, 17) + 0.3 * N(x, z, 180000, 18) + w1 * 0.05 + w2 * 0.014;
    const inland = sm(0.02, 0.10, c);
    const alp = sm(0.50, 0.82, belt) * inland, des = sm(0.10, 0.30, T - Mo * 0.7) * (1 - alp), thu = sm(0.10, 0.26, th) * (1 - alp) * (1 - des);
    out[0] = c; out[1] = alp; out[2] = des; out[3] = thu;
    out[4] = c > 0 ? 1200 * c / (1 + 3.1 * c) : max(-260, c * 2600);
    return out;
  }
  G.macroRaw = macroRaw;
  // the same, from a 256 m grid that's remembered (the big picture barely changes in 256 m)
  const MG = 256, macroCache = new Map(), m4 = [new Float64Array(5), new Float64Array(5), new Float64Array(5), new Float64Array(5)];
  function macroNode(i, k){
    const key = (i + 40000) * 100000 + (k + 40000); let v = macroCache.get(key);
    if(!v){ if(macroCache.size > 24000) macroCache.clear(); v = macroRaw(i * MG, k * MG, new Float64Array(5)); macroCache.set(key, v); }
    return v;
  }
  function macro(x, z, out){
    const i = floor(x / MG), k = floor(z / MG), u = x / MG - i, v = z / MG - k;
    const a = macroNode(i, k), b = macroNode(i + 1, k), c = macroNode(i, k + 1), d = macroNode(i + 1, k + 1);
    for(let n = 0; n < 5; n++) out[n] = (a[n] * (1 - u) + b[n] * u) * (1 - v) + (c[n] * (1 - u) + d[n] * u) * v;
    return out;
  }

  // ------------------------------------------------------------------ the shape of the land (before people came)
  // step: how far apart the samples are — detail finer than that is left out (it would only shimmer)
  function shape(x, z, m, step){
    const c = m[0], alp = m[1], des = m[2], thu = m[3];
    let h = m[4];
    if(c <= 0){ return h + (step < 400 ? N(x, z, 900, 40) * min(6, -h * 0.3) : 0); }
    const inl = sm(0, 0.02, c), fo = 1 - alp - des - thu;
    let add = 0;
    if(fo > 0.002){
      let f = N(x, z, 7400, 20) * 62 + 30;
      if(step < 1200) f += N(x, z, 2500, 21) * 30;
      if(step < 500) f += N(x, z, 960, 22) * 13;
      if(step < 180) f += N(x, z, 340, 23) * 4.5;
      add += f * fo;
    }
    if(thu > 0.002){
      let f = 20 + N(x, z, 6400, 24) * 20;
      if(step < 800) f += N(x, z, 1500, 25) * 7;
      if(step < 160){
        // old craters, one in every other 420 m square
        const ci = floor(x / 420), ck = floor(z / 420), q = hash(ci, ck, 26);
        if(q & 1){ const r = 26 + (q >>> 8 & 63), px = (ci + 0.5) * 420 + ((q >>> 14 & 127) - 64) * 1.4, pz = (ck + 0.5) * 420 + ((q >>> 21 & 127) - 64) * 1.4, d = sqrt((x - px) * (x - px) + (z - pz) * (z - pz)) / r;
          if(d < 1.7) f += d < 1 ? -r * 0.15 * (1 - d * d) + r * 0.05 * d * d : r * 0.05 * (1 - (d - 1) / 0.7) * (1 - (d - 1) / 0.7); }
      }
      add += f * thu;
    }
    if(des > 0.002){
      // tablelands cut by canyons, in steps of hard and soft rock
      const wx = x + N(x, z, 3100, 27) * 620, wz = z + N(x, z, 3100, 28) * 620;
      let f = 150 + N(x, z, 11500, 29) * 95 + N(x, z, 2600, 30) * 26;
      const r = abs(N(wx, wz, 7600, 31)); f -= (1 - sm(0.02, 0.17, r)) * 165;
      const r2 = abs(N(wx, wz, 2700, 32)); f -= (1 - sm(0.015, 0.12, r2)) * 48 * sm(0.05, 0.2, r);
      const t = f / 26, q = floor(t), u = t - q; f = 26 * (q + sm(0.30, 0.74, u) * 0.86 + u * 0.14);
      if(step < 90) f += N(x, z, 150, 33) * 2.2;
      add += f * des;
    }
    if(alp > 0.002){
      // ridges on ridges
      let a = 0, amp = 1, w = 1; const wx = x + N(x, z, 9000, 34) * 1500, wz = z + N(x, z, 9000, 35) * 1500;
      let wl = 27000;
      for(let o = 0; o < 8; o++){ if(wl < step * 2.2) break; let r = 1 - abs(N(wx, wz, wl, 36 + o)); r *= r; a += r * amp * w; w = min(1, r * 1.7); amp *= 0.47; wl *= 0.43; }
      add += (a * 2350 - 700) * alp * (0.35 + 0.65 * alp);
    }
    h += add * inl;
    // underfoot
    if(step < 40) h += (N(x, z, 74, 50) * 1.0 + (step < 12 ? N(x, z, 25, 51) * 0.32 : 0)) * (1 + alp * 2.2) * inl;
    return h;
  }

  // ------------------------------------------------------------------ cities: one in most 90 km squares, and the highways between them
  const CC = G.CITY_CELL = 90000, BLOCK = G.BLOCK = 128, STREET = G.STREET = 18;
  const cityCache = new Map(), tmpM = new Float64Array(5);
  const NAMES = { city: ['Voltage', 'Stormhaven', 'Ironvale', 'Kaskade', 'Neon Reach', 'Halcyon', 'Meridian', 'Port Ember', 'Skyline', 'Arcadia', 'Granite', 'Novaport', 'Tempest', 'Cinder', 'Aurora', 'Vanguard', 'Solace', 'Monarch', 'Obsidian', 'Fairwind'],
    cityB: ['City', 'Heights', 'Metro', 'Bay', 'Junction', 'Point'] };
  G.city = function(ci, ck){
    const key = ci * 1000 + ck; let c = cityCache.get(key); if(c !== undefined) return c;
    c = null; const q = hash(ci, ck, 60);
    if(abs(ci * CC) < HALF && abs(ck * CC) < HALF && q % 100 < 78){
      for(let t = 0; t < 4 && !c; t++){
        const x = floor((ci * CC + 14000 + rand(ci, ck, 61 + t * 3) * 62000) / BLOCK) * BLOCK, z = floor((ck * CC + 14000 + rand(ci, ck, 62 + t * 3) * 62000) / BLOCK) * BLOCK;
        macroRaw(x, z, tmpM);
        if(tmpM[0] < 0.018 || tmpM[1] > 0.3) continue;
        const R = 3200 + rand(ci, ck, 63) * 5600;
        const h = max(9, G._low(x, z)); c = { x, z, R, y: Math.round(h / LEVEL) * LEVEL, id: key, seed: hash(ci, ck, 64), name: NAMES.city[q % NAMES.city.length] + ' ' + NAMES.cityB[(q >>> 9) % NAMES.cityB.length] };
      }
    }
    cityCache.set(key, c); return c;
  };
  // the land with only its big shapes (what roads and city floors follow)
  G._low = function(x, z){ const m = macroRaw(x, z, new Float64Array(5)); return shape(x, z, m, 1600); };
  const cityAt = (x, z)=> G.city(floor(x / CC), floor(z / CC));
  G.cityNear = cityAt;
  // 1 inside the city, 0 out of it (its edge is ragged)
  function cityMask(x, z){
    const c = cityAt(x, z); if(!c) return 0;
    const dx = x - c.x, dz = z - c.z, d2 = dx * dx + dz * dz, far = c.R * 1.35; if(d2 > far * far) return 0;
    return 1 - sm(c.R * 0.95, c.R * 1.22, sqrt(d2) + N(x, z, 2600, 65) * 420);
  }
  G.cityMask = cityMask;
  const linkCache = new Map();
  function link(ci, ck, dir){
    const key = (ci * 1000 + ck) * 2 + dir; let L = linkCache.get(key); if(L !== undefined) return L;
    L = null; const a = G.city(ci, ck), b = dir ? G.city(ci, ck + 1) : G.city(ci + 1, ck);
    if(a && b){
      const dx = b.x - a.x, dz = b.z - a.z, len = sqrt(dx * dx + dz * dz); let sea = 0, high = 0;
      for(let n = 1; n < 24; n++){ macroRaw(a.x + dx * n / 24, a.z + dz * n / 24, tmpM); if(tmpM[0] < 0.002) sea++; if(tmpM[1] > 0.55) high++; }
      if(sea <= 5 && high <= 1) L = { a, b, x: a.x, z: a.z, ux: dx / len, uz: dz / len, len, key, knots: new Map() };
    }
    linkCache.set(key, L); return L;
  }
  const KN = 700;
  function knot(L, n){ let h = L.knots.get(n); if(h === undefined){ const s = clamp(n * KN, 0, L.len), o = wiggle(L, s); h = max(2.4, G._low(L.x + L.ux * s - L.uz * o, L.z + L.uz * s + L.ux * o)); if(L.knots.size > 400) L.knots.clear(); L.knots.set(n, h); } return h; }
  function wiggle(L, s){ const e = min(s, L.len - s); return n2(s / 9000, L.key * 0.37, 66) * 1500 * sm(0, 9000, e) + n2(s / 2600, L.key * 0.71, 67) * 260 * sm(0, 4000, e); }
  // the nearest highway: out = [how far to the side (signed), its height] or null
  const roadOut = new Float64Array(3);
  function road(x, z){
    const ci = floor(x / CC), ck = floor(z / CC); let best = 1e9, bh = 0, bs = 0;
    for(let n = 0; n < 4; n++){
      const L = n === 0 ? link(ci, ck, 0) : n === 1 ? link(ci - 1, ck, 0) : n === 2 ? link(ci, ck, 1) : link(ci, ck - 1, 1); if(!L) continue;
      const px = x - L.x, pz = z - L.z, s = px * L.ux + pz * L.uz; if(s < 0 || s > L.len) continue;
      const o = -px * L.uz + pz * L.ux; if(abs(o) > 1900) continue;
      const d = o - wiggle(L, s); if(abs(d) >= abs(best) || abs(d) > 220) continue;
      const k = s / KN, i = floor(k), u = k - i, a = knot(L, i), b = knot(L, i + 1), p = knot(L, i - 1), q = knot(L, i + 2);
      best = d; bs = s; bh = b * u + a * (1 - u) + 0.5 * u * (1 - u) * ((1 - u) * (2 * a - b - p) * 0.6 + u * (2 * b - a - q) * 0.6);
    }
    if(best === 1e9) return null; roadOut[0] = best; roadOut[1] = bh; roadOut[2] = bs; return roadOut;
  }
  G.road = road;

  // ------------------------------------------------------------------ places: an outpost, village, fort or station in most 800 m squares
  const PC = G.POI_CELL = 832, poiCache = new Map();
  const PNAMES = { thunder: ['Voltage', 'Relay', 'Ironclad', 'Tempest', 'Anvil', 'Blackout', 'Dynamo', 'Fuse', 'Static', 'Breaker', 'Conduit', 'Surge'], forest: ['Birchwood', 'Mill', 'Hollow', 'Cedar', 'Fern', 'Otter', 'Lakeside', 'Timber', 'Moss', 'Foxden', 'Harbor', 'Willow'],
    desert: ['Redstone', 'Mirage', 'Dune', 'Scorpion', 'Copper', 'Mesa', 'Sundown', 'Dustbowl', 'Rattler', 'Canyon', 'Sandglass', 'Ochre'], alpine: ['Summit', 'Glacier', 'Avalanche', 'Whiteout', 'Icefall', 'Ridge', 'Snowcap', 'Frost', 'Pinnacle', 'Crevasse', 'Polar', 'Eagle'],
    city: ['Central', 'Union', 'Market', 'Station', 'Liberty', 'Harbor', 'Tower', 'Grand', 'Foundry', 'Museum', 'Garden', 'Court'] };
  const PSUF = { thunder: ['Outpost', 'Depot', 'Substation', 'Firebase'], forest: ['Village', 'Lodge', 'Camp', 'Crossing'], desert: ['Fort', 'Camp', 'Quarry', 'Pass'], alpine: ['Station', 'Radar', 'Bunker', 'Refuge'], city: ['Plaza', 'Square', 'Block', 'Yard'] };
  G.poi = function(pi, pk){
    const key = (pi + 8000) * 20000 + (pk + 8000); let p = poiCache.get(key); if(p !== undefined) return p;
    p = null; const q = hash(pi, pk, 70);
    if(q % 100 < 88 && abs(pi * PC) < HALF - 3000 && abs(pk * PC) < HALF - 3000){
      let x = (pi + 0.5) * PC + (rand(pi, pk, 71) - 0.5) * 420, z = (pk + 0.5) * PC + (rand(pi, pk, 72) - 0.5) * 420, kind, y, R;
      const cm = cityMask(x, z);
      if(cm > 0.9){
        // in the city: a square of its own
        x = (floor(x / BLOCK) + 0.5) * BLOCK; z = (floor(z / BLOCK) + 0.5) * BLOCK; kind = 'city'; R = 54; y = cityAt(x, z).y;
        if(cityMask(x, z) < 0.9) kind = null;
      } else if(cm === 0){
        x = Math.round(x / CELL) * CELL; z = Math.round(z / CELL) * CELL;
        const m = macro(x, z, tmpM), rd = road(x, z);
        if(m[0] > 0.0045 && !(rd && abs(rd[0]) < 150)){
          kind = m[1] > 0.5 ? 'alpine' : m[2] > 0.5 ? 'desert' : m[3] > 0.5 ? 'thunder' : 'forest';
          const h = shape(x, z, m, 60); R = 62 + (q >>> 8) % 34; y = Math.round(h / LEVEL) * LEVEL; if(y < LEVEL) kind = null;
          // (not on a mountainside: a camp needs somewhere flat)
          if(kind){ let hi = -1e9, lo = 1e9; for(let a = 0; a < 6; a++){ const s = shape(x + GX[a * 2 + 1] * 90, z + GZ[a * 2 + 1] * 90, m, 60); hi = max(hi, s); lo = min(lo, s); } if(hi - lo > 62) kind = null; }
        }
      }
      if(kind) p = { x, z, y, R, kind, key, seed: hash(pi, pk, 73), name: PNAMES[kind][(q >>> 12) % 12] + ' ' + PSUF[kind][(q >>> 18) % 4] };
    }
    if(poiCache.size > 30000) poiCache.clear();
    poiCache.set(key, p); return p;
  };
  G.poiAt = (x, z)=> G.poi(floor(x / PC), floor(z / PC));
  G.poisNear = function(x, z, r){
    const out = []; for(let i = floor((x - r) / PC); i <= floor((x + r) / PC); i++) for(let k = floor((z - r) / PC); k <= floor((z + r) / PC); k++){ const p = G.poi(i, k); if(p && (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z) < r * r) out.push(p); }
    return out.sort((a, b)=> (a.x - x) * (a.x - x) + (a.z - z) * (a.z - z) - (b.x - x) * (b.x - x) - (b.z - z) * (b.z - z));
  };

  // ------------------------------------------------------------------ the finished ground at a point
  const mA = new Float64Array(5);
  function elev(x, z, step, m){
    m = m || (step < 200 ? macro(x, z, mA) : macroRaw(x, z, mA));
    let h = shape(x, z, m, step);
    if(step < 220){
      const r = road(x, z); if(r){ const d = abs(r[0]), w = 1 - sm(15, 15 + min(90, 26 + abs(h - r[1]) * 0.8), d); if(w > 0) h = lerp(h, r[1], w); }
    }
    const cm = cityMask(x, z); if(cm > 0){ const c = cityAt(x, z); h = lerp(h, c.y, cm); }
    if(step < 80 && cm < 1){ const p = G.poiAt(x, z); if(p){ const d = sqrt((x - p.x) * (x - p.x) + (z - p.z) * (z - p.z)); if(d < p.R + 74) h = lerp(p.y, h, sm(p.R, p.R + 74, d)); } }
    return h;
  }
  G.elev = elev;
  // the ground you walk on: heights every 2 m, kept a tile at a time, and flat triangles between them
  const tiles = new Map();
  function tile(ti, tk){
    const key = (ti + 100000) * 262144 + (tk + 100000); let t = tiles.get(key); if(t) return t;
    t = new Float32Array((TN + 1) * (TN + 1)); const x0 = ti * TILE, z0 = tk * TILE;
    for(let k = 0, n = 0; k <= TN; k++) for(let i = 0; i <= TN; i++) t[n++] = elev(x0 + i * GRID, z0 + k * GRID, GRID);
    G.putTile(ti, tk, t); return t;
  }
  G.tile = tile;
  G.putTile = function(ti, tk, t){ if(tiles.size > (G.TILE_CACHE || 1500)){ let n = 300; for(const k of tiles.keys()){ tiles.delete(k); if(!--n) break; } } tiles.set((ti + 100000) * 262144 + (tk + 100000), t); };
  let lt = null, li = NaN, lk = NaN;   // (the tile asked for last: usually the one asked for next)
  G.height = function(x, z){
    const ti = floor(x / TILE), tk = floor(z / TILE); if(ti !== li || tk !== lk){ lt = tile(ti, tk); li = ti; lk = tk; }
    const u = (x - ti * TILE) / GRID, v = (z - tk * TILE) / GRID, i = min(TN - 1, floor(u)), k = min(TN - 1, floor(v)), fu = u - i, fv = v - k, n = k * (TN + 1) + i;
    const a = lt[n], b = lt[n + 1], c = lt[n + TN + 1], d = lt[n + TN + 2];
    return fu + fv <= 1 ? a + (b - a) * fu + (c - a) * fv : d + (c - d) * (1 - fu) + (b - d) * (1 - fv);
  };
  // the same without making a tile for it: one point worked out exactly (for looking far away)
  G.heightQ = function(x, z){ const ti = floor(x / TILE), tk = floor(z / TILE); if((ti === li && tk === lk) || tiles.has((ti + 100000) * 262144 + (tk + 100000))) return G.height(x, z); return elev(x, z, GRID); };
  G.normalY = function(x, z){ const a = G.height(x + 1.5, z) - G.height(x - 1.5, z), b = G.height(x, z + 1.5) - G.height(x, z - 1.5); return 3 / sqrt(9 + a * a + b * b); };

  // what the ground is made of: 8 weights that add up to 1 — grass, forest floor, rock, sand, snow, scorched earth, city, gravel/road
  const LAYERS = G.LAYERS = ['grass', 'litter', 'rock', 'sand', 'snow', 'scorch', 'city', 'gravel'];
  function ground(x, z, h, ny, step, out, m){
    m = m || (step < 200 ? macro(x, z, mA) : macroRaw(x, z, mA));
    const alp = m[1], des = m[2], thu = m[3], fo = max(0, 1 - alp - des - thu);
    const p1 = N(x, z, 210, 80) * 0.5 + 0.5, p2 = step < 30 ? N(x, z, 38, 81) * 0.5 + 0.5 : 0.5, p3 = N(x, z, 1900, 82) * 0.5 + 0.5;
    const steep = 1 - ny, snowLine = 1050 + N(x, z, 2600, 83) * 260 - alp * 250;
    let g = fo * (0.75 + 0.45 * p1) + thu * 0.42 * p3 + alp * (1 - sm(700, 1100, h)) * 0.8, l = fo * (0.75 - 0.45 * p1) * (0.6 + 0.8 * p2), ro = 0.02 + alp * 0.4, sa = des * (0.8 + 0.4 * p1), sn = 0, sc = thu * (0.75 + 0.5 * p1), gr = 0.04 + des * 0.2 * p2 + thu * 0.25 * p2;
    // bare rock where it's steep
    const rk = sm(0.13, 0.30, steep + (p2 - 0.5) * 0.10); ro += rk * 4; g *= 1 - rk * 0.9; l *= 1 - rk; sa *= 1 - rk * 0.9; sc *= 1 - rk * 0.7;
    // snow up high (it slides off cliffs), beaches down low
    const s0 = sm(snowLine - 170, snowLine + 170, h + (p1 - 0.5) * 220) * (1 - sm(0.28, 0.5, steep)); sn = s0 * 6; g *= 1 - s0; l *= 1 - s0;
    const b0 = (1 - sm(1.4, 4.2, h + p1 * 1.4)) * (1 - rk); if(b0 > 0){ sa += b0 * 5; g *= 1 - b0; l *= 1 - b0; sc *= 1 - b0; }
    const cm = cityMask(x, z), ci = sm(0.35, 0.8, cm); let road_ = 0;
    if(step < 60 && ci < 1){ const r = road(x, z); if(r) road_ = 1 - sm(13, 19, abs(r[0])); }
    if(step < 60 && cm < 1){ const p = G.poiAt(x, z); if(p){ const d = sqrt((x - p.x) * (x - p.x) + (z - p.z) * (z - p.z)), w = 1 - sm(p.R * 0.72, p.R + 26, d + (p1 - 0.5) * 34); gr += w * (p.kind === 'forest' ? 0.8 : 2.2); g *= 1 - w * 0.6; l *= 1 - w * 0.4; sn *= 1 - w * 0.55; } }
    let t = g + l + ro + sa + sn + sc + gr; const k = (1 - ci) * (1 - road_) / t;
    out[0] = g * k; out[1] = l * k; out[2] = ro * k; out[3] = sa * k; out[4] = sn * k; out[5] = sc * k; out[6] = ci; out[7] = gr * k + road_ * (1 - ci);
    return road_;
  }
  G.ground = ground;

  // ------------------------------------------------------------------ what biome is this
  const mB = new Float64Array(5);
  G.biome = function(x, z){
    if(cityMask(x, z) > 0.5) return 'city';
    const m = macroRaw(x, z, mB); if(m[0] <= 0) return 'sea';
    return m[1] > 0.5 ? 'alpine' : m[2] > 0.5 ? 'desert' : m[3] > 0.5 ? 'thunder' : 'forest';
  };
  G.onLand = (x, z)=> abs(x) < HALF - 2000 && abs(z) < HALF - 2000 && G.height(x, z) > SEA + 0.6;
  // the closest dry land to a spot (null if there's none within 60 km)
  G.landNear = function(x, z){
    x = clamp(x, -HALF + 5000, HALF - 5000); z = clamp(z, -HALF + 5000, HALF - 5000);
    for(let r = 0, a = 0; r < 60000; a++){ const px = x + GX[a % 16] * r, pz = z + GZ[a % 16] * r; if(elev(px, pz, 60) > 1.5) return { x: px, z: pz }; if(a % 16 === 15 || r === 0) r = r < 40 ? 40 : r * 1.35; }
    return null;
  };

  // ------------------------------------------------------------------ buildings: what stands on a city block
  // [{ x, z, w, d, h, y, s: style, c: colour seed }] — solid, flat roofs you can fight on
  const blockCache = new Map();
  G.block = function(bi, bk){
    const key = (bi + 40000) * 100000 + (bk + 40000); let B = blockCache.get(key); if(B) return B;
    const cx = (bi + 0.5) * BLOCK, cz = (bk + 0.5) * BLOCK, cm = cityMask(cx, cz), c = cityAt(cx, cz); B = { b: [], park: false, y: c ? c.y : 0 };
    const poi = G.poiAt(cx, cz);
    if(c && cm > 0.93 && !(poi && poi.kind === 'city' && poi.x === cx && poi.z === cz)){
      const r = G.rng(hash(bi, bk, 90)), d = sqrt((cx - c.x) * (cx - c.x) + (cz - c.z) * (cz - c.z)) / c.R, IN = BLOCK - STREET - 10, q = r();
      const tall = (1 - sm(0.05, 0.75, d)) * (0.75 + 0.5 * r());
      const put = (x, z, w, dd, h, s)=>{ h = Math.round(h / 4) * 4 + 1; B.b.push({ x: cx + x, z: cz + z, w, d: dd, h, y: c.y, s, c: r() }); };
      if(q < 0.07) B.park = true;
      else if(tall > 0.62 && q < 0.62){ // a skyscraper on a wide base
        const pw = IN - r() * 16, pd = IN - r() * 16; put(0, 0, pw, pd, 9 + r() * 10, 1); const w = 36 + r() * 16, w2 = 36 + r() * 16, h = 90 + tall * (90 + r() * 170); put((r() - 0.5) * 20, (r() - 0.5) * 20, w, w2, h, r() < 0.65 ? 0 : 2); if(r() < 0.5) put(B.b[1].x - cx, B.b[1].z - cz, w * 0.62, w2 * 0.62, h + 18 + r() * 40, 0);
      } else if(tall > 0.25){ // four to a block
        for(const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) if(r() < 0.92) put(sx * 26, sz * 26, 34 + r() * 11, 34 + r() * 11, 14 + tall * (30 + r() * 95), r() < 0.35 ? 0 : r() < 0.5 ? 1 : 2);
      } else for(let i = -1; i <= 1; i++) for(let k = -1; k <= 1; k++) if(r() < 0.8 && (i || k || r() < 0.4)) put(i * 34, k * 34, 19 + r() * 9, 19 + r() * 9, 6 + r() * 13, r() < 0.7 ? 1 : 2);
    }
    if(blockCache.size > 30000) blockCache.clear();
    blockCache.set(key, B); return B;
  };

  // ------------------------------------------------------------------ what's inside a place: houses you can go in (build pieces), cover, tanks, masts
  // { pieces: [{ t, i, j, k, axis, dir, mat }], props: [{ k: kind, x, y, z, w, h, d, c }], tanks: [{ x, y, z, r, h }] }
  function house(out, i0, k0, w, d, floors, mat, r, j0){
    const door = (r() * 4) | 0, holes = [];
    for(let f = 0; f < floors; f++){
      const j = j0 + f, side = f % 2;
      const ramp = f < floors - 1 || r() < 0.6 ? (side ? { i: i0 + w - 1, k: k0 + d - 1, dir: 2 } : { i: i0, k: k0, dir: 0 }) : null;
      for(let i = 0; i < w; i++) for(let k = 0; k < d; k++) if(!holes.some(h=> h.j === j && h.i === i0 + i && h.k === k0 + k)) out.push({ t: 'floor', i: i0 + i, j, k: k0 + k, mat });
      if(ramp){ out.push({ t: 'ramp', i: ramp.i, j, k: ramp.k, dir: ramp.dir, mat }); holes.push({ i: ramp.i, k: ramp.k, j: j + 1 }); }
      const wall = (axis, i, k, n, len, s)=>{ const mid = n === (len >> 1), t = f === 0 && (s === door || s === (door + 2) % 4) && mid ? 'door' : r() < 0.55 ? 'window' : 'wall'; out.push({ t, axis, i, j, k, mat }); };
      for(let i = 0; i < w; i++){ wall('x', i0 + i, k0, i, w, 0); wall('x', i0 + i, k0 + d, i, w, 2); }
      for(let k = 0; k < d; k++){ wall('z', i0, k0 + k, k, d, 1); wall('z', i0 + w, k0 + k, k, d, 3); }
    }
    for(let i = 0; i < w; i++) for(let k = 0; k < d; k++) if(!holes.some(h=> h.j === j0 + floors && h.i === i0 + i && h.k === k0 + k)) out.push({ t: 'floor', i: i0 + i, j: j0 + floors, k: k0 + k, mat });
  }
  function tower(out, i, k, floors, mat, j0){
    for(let f = 0; f <= floors; f++){ const j = j0 + f; if(f) for(let a = 0; a < 2; a++) for(let b = 0; b < 2; b++) if(!(a === (f - 1) % 2 && b === ((f - 1) % 2))) out.push({ t: 'floor', i: i + a, j, k: k + b, mat });
      if(f < floors) out.push(f % 2 ? { t: 'ramp', i: i + 1, j, k: k + 1, dir: 2, mat } : { t: 'ramp', i, j, k, dir: 0, mat }); }
  }
  const layoutCache = new Map();
  G.layout = function(p){
    let L = layoutCache.get(p.key); if(L) return L;
    L = { pieces: [], props: [], tanks: [], homes: [] }; const r = G.rng(p.seed), j0 = Math.round(p.y / LEVEL), ci = Math.round(p.x / CELL), ck = Math.round(p.z / CELL), taken = [];
    const room = (x, z, a)=>{ for(const t of taken) if(abs(t[0] - x) < t[2] + a && abs(t[1] - z) < t[2] + a) return false; taken.push([x, z, a]); return true; };
    const RR = p.kind === 'city' ? 40 : p.R * 0.82;
    const homes = p.kind === 'city' ? 2 : p.kind === 'forest' ? 4 + (r() * 3 | 0) : 3 + (r() * 2 | 0);
    for(let n = 0, tries = 0; n < homes && tries < 60; tries++){
      const w = 2 + (r() * 2 | 0), d = 2 + (r() * 3 | 0), a = r() * 16 | 0, q = n === 0 ? 0.12 : 0.35 + r() * 0.65, i = ci + Math.round((GX[a] * RR * q - w * 3) / CELL), k = ck + Math.round((GZ[a] * RR * q - d * 3) / CELL);
      if(!room((i + w / 2) * CELL, (k + d / 2) * CELL, max(w, d) * 3 + 4)) continue;
      const fl = 1 + (r() < 0.6 ? 1 : 0) + (r() < 0.2 ? 1 : 0), mat = p.kind === 'forest' ? (r() < 0.75 ? 'wood' : 'brick') : p.kind === 'desert' ? 'brick' : p.kind === 'city' ? 'brick' : 'metal';
      house(L.pieces, i, k, w, d, fl, mat, r, j0); L.homes.push({ x: (i + w / 2) * CELL, z: (k + d / 2) * CELL, w: w * CELL, d: d * CELL, h: fl * LEVEL, y: p.y, mat }); n++;
    }
    if(p.kind !== 'forest' || r() < 0.4) for(let tr = 0; tr < 20; tr++){ const a = r() * 16 | 0, i = ci + Math.round(GX[a] * RR * 0.8 / CELL), k = ck + Math.round(GZ[a] * RR * 0.8 / CELL); if(room((i + 1) * CELL, (k + 1) * CELL, 9)){ tower(L.pieces, i, k, 3 + (r() * 2 | 0), p.kind === 'forest' ? 'wood' : p.kind === 'desert' ? 'brick' : 'metal', j0); break; } }
    const prop = (k, x, z, w, h, d, c, y)=> L.props.push({ k, x, z, y: p.y + (y || 0), w, h, d, c: c == null ? r() : c });
    const n1 = p.kind === 'thunder' ? 9 : p.kind === 'city' ? 5 : p.kind === 'forest' ? 1 : 5;
    for(let n = 0; n < n1; n++) for(let t = 0; t < 8; t++){ const a = r() * 16 | 0, q = 0.25 + r() * 0.75, x = p.x + GX[a] * RR * q, z = p.z + GZ[a] * RR * q, turn = r() < 0.5; if(!room(x, z, 4.6)) continue; prop('container', x, z, turn ? 6.1 : 2.44, 2.6, turn ? 2.44 : 6.1); if(r() < 0.35) prop('container', x, z, turn ? 6.1 : 2.44, 2.6, turn ? 2.44 : 6.1, null, 2.6); break; }
    const n2_ = p.kind === 'forest' ? 7 : 16;
    for(let n = 0; n < n2_; n++) for(let t = 0; t < 6; t++){ const a = r() * 16 | 0, q = 0.2 + r() * 0.95, x = p.x + GX[a] * RR * q + (r() - 0.5) * 12, z = p.z + GZ[a] * RR * q + (r() - 0.5) * 12, turn = r() < 0.5; if(!room(x, z, 2.4)) continue; if(p.kind === 'forest') prop('crate', x, z, 1.5, 1.4, 1.5); else if(p.kind === 'desert' || r() < 0.4) prop('hesco', x, z, turn ? 4.2 : 1.3, 1.5, turn ? 1.3 : 4.2); else prop('barrier', x, z, turn ? 3.6 : 0.7, 1.15, turn ? 0.7 : 3.6); break; }
    for(let n = 0; n < 5; n++){ const a = r() * 16 | 0, x = p.x + GX[a] * RR * (0.3 + r() * 0.6), z = p.z + GZ[a] * RR * (0.3 + r() * 0.6); if(room(x, z, 1.6)){ prop('crate', x, z, 1.4, 1.4, 1.4); if(r() < 0.4) prop('crate', x + 1.5, z + 0.2, 1.2, 1.2, 1.2); } }
    if(p.kind === 'thunder' || p.kind === 'alpine') for(let n = 0; n < 3; n++) for(let t = 0; t < 8; t++){ const a = r() * 16 | 0, x = p.x + GX[a] * RR * 0.75, z = p.z + GZ[a] * RR * 0.75; if(!room(x, z, 5)) continue; L.tanks.push({ x, z, y: p.y, r: 2.6 + r() * 1.6, h: 4 + r() * 4 }); break; }
    if(p.kind === 'thunder' || p.kind === 'alpine' || r() < 0.3){ const a = r() * 16 | 0, x = p.x + GX[a] * RR * 0.55, z = p.z + GZ[a] * RR * 0.55; if(room(x, z, 2)) prop('mast', x, z, 1.1, 26 + r() * 16, 1.1); }
    if(layoutCache.size > 3000) layoutCache.clear();
    layoutCache.set(p.key, L); return L;
  };

  // ------------------------------------------------------------------ trees, rocks, wrecks: 128 m at a time
  // { trees: [[x, y, z, scale, turn, kind]], rocks: [[x, y, z, scale, turn]], cars: [[x, y, z, yaw, colour]] }
  // kind 0 pine · 1 snowy pine · 2 broadleaf · 3 dead · 4 cactus
  const DT = G.DECOR = 128, decorCache = new Map();
  G.decor = function(di, dk){
    const key = (di + 40000) * 100000 + (dk + 40000); let D = decorCache.get(key); if(D) return D;
    D = { trees: [], rocks: [], cars: [], key }; const x0 = di * DT, z0 = dk * DT, m = macro(x0 + 64, z0 + 64, new Float64Array(5)), cm = cityMask(x0 + 64, z0 + 64), r = G.rng(hash(di, dk, 95));
    const clear = (x, z, pad)=>{ const p = G.poiAt(x, z); if(p && (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z) < (p.R + pad) * (p.R + pad)) return false; const q = road(x, z); return !(q && abs(q[0]) < 19); };
    if(m[0] > 0.0005 && cm < 0.35){
      const [, alp, des, thu] = m, fo = max(0, 1 - alp - des - thu), wood = N(x0, z0, 640, 96) * 0.5 + 0.5;
      const n = Math.round(fo * (55 + 270 * wood * wood) + alp * 60 * (m[4] < 600 ? 1 : 0.5) + thu * 7 + des * 6);
      for(let a = 0; a < n; a++){
        const x = x0 + r() * DT, z = z0 + r() * DT, s = r(), t = r() * 6.28, u = r(); if(!clear(x, z, 6)) continue;
        const y = G.height(x, z); if(y < 1.6 || y > 1750) continue; const ny = G.normalY(x, z); if(ny < 0.78) continue;
        const kind = des > 0.5 ? 4 : thu > 0.5 ? 3 : y > 720 ? 1 : fo > 0.5 && u < 0.24 ? 2 : u > 0.97 ? 3 : 0;
        D.trees.push([x, y, z, (kind === 4 ? 0.7 : 0.75) + s * s * 0.75, t, kind]);
      }
      const nr = Math.round(3 + alp * 16 + des * 12 + thu * 7);
      for(let a = 0; a < nr; a++){ const x = x0 + r() * DT, z = z0 + r() * DT, s = r(), t = r() * 6.28; if(!clear(x, z, 3)) continue; const y = G.height(x, z); if(y < 0.4) continue; D.rocks.push([x, y, z, 0.5 + s * s * s * 2.6, t]); }
    }
    if(cm > 0.9){
      // wrecks and parked cars along the streets
      for(let a = 0; a < 5; a++){ const side = r() < 0.5 ? -1 : 1, al = 14 + r() * 100, lane = side * (STREET / 2 - 2.2), ew = r() < 0.5, x = ew ? x0 + al : x0 + lane, z = ew ? z0 + lane : z0 + al; if(r() < 0.75) D.cars.push([x, cityAt(x0, z0).y, z, ew ? 0 : Math.PI / 2, r()]); }
      const B = G.block(di, dk); if(B.park) for(let a = 0; a < 46; a++){ const x = x0 + 16 + r() * 96, z = z0 + 16 + r() * 96; D.trees.push([x, B.y, z, 0.7 + r() * 0.5, r() * 6.28, 2]); }
    } else if(cm < 0.35 && r() < 0.35){ const q = road(x0 + 64, z0 + 64); if(q && abs(q[0]) < 90){ for(let a = 0; a < 40; a++){ const x = x0 + r() * DT, z = z0 + r() * DT, w = road(x, z); if(w && abs(w[0]) < 9){ D.cars.push([x, G.height(x, z), z, r() * 6.28, r()]); if(D.cars.length > 1) break; } } } }
    if(decorCache.size > 1200) decorCache.clear();
    decorCache.set(key, D); return D;
  };
  G.putDecor = function(D){ if(!decorCache.has(D.key)){ if(decorCache.size > 1200) decorCache.clear(); decorCache.set(D.key, D); } };

  // ------------------------------------------------------------------ what you bump into, stand on and hide behind (shared by the game and the server)
  // For each 32 m square: boxes [x0, y0, z0, x1, y1, z1, kind] and posts [x, z, r, y0, y1, crown r, crown y1, ref]
  const SQ = 32, T = 0.3, squares = new Map();
  const DOOR = [[0, 0, 2.2, LEVEL], [3.8, 0, CELL, LEVEL], [2.2, 3.2, 3.8, LEVEL]], WINDOW = [[0, 0, CELL, 1.5], [0, 3.1, CELL, LEVEL], [0, 1.5, 1.7, 3.1], [4.3, 1.5, CELL, 3.1]];
  G.pieceBoxes = function(p){
    const y0 = p.j * LEVEL; if(p.t === 'floor') return [[p.i * CELL, y0 - T / 2, p.k * CELL, (p.i + 1) * CELL, y0 + T / 2, (p.k + 1) * CELL]];
    if(p.t === 'ramp' || p.t === 'cone') return [];
    return (p.t === 'door' ? DOOR : p.t === 'window' ? WINDOW : [[0, 0, CELL, LEVEL]]).map(([a, b, c, d])=> p.axis === 'x' ? [p.i * CELL + a, y0 + b, p.k * CELL - T / 2, p.i * CELL + c, y0 + d, p.k * CELL + T / 2] : [p.i * CELL - T / 2, y0 + b, p.k * CELL + a, p.i * CELL + T / 2, y0 + d, p.k * CELL + c]);
  };
  // pieces: also the houses' walls (the game keeps those in its own building system, the server asks for them here)
  G.square = function(si, sk, pieces){
    const key = ((si + 160000) * 400000 + (sk + 160000)) * 2 + (pieces ? 1 : 0); let S = squares.get(key); if(S) return S;
    S = { boxes: [], posts: [] }; const x0 = si * SQ, z0 = sk * SQ, x1 = x0 + SQ, z1 = z0 + SQ;
    const add = (b)=>{ if(b[0] < x1 && b[3] > x0 && b[2] < z1 && b[5] > z0) S.boxes.push(b); };
    const cm = cityMask(x0 + 16, z0 + 16);
    if(cm > 0.5) for(let bi = floor(x0 / BLOCK); bi <= floor((x1 - 0.01) / BLOCK); bi++) for(let bk = floor(z0 / BLOCK); bk <= floor((z1 - 0.01) / BLOCK); bk++) for(const b of G.block(bi, bk).b) add([b.x - b.w / 2, b.y - 3, b.z - b.d / 2, b.x + b.w / 2, b.y + b.h, b.z + b.d / 2, 'brick']);
    const p = G.poiAt(x0 + 16, z0 + 16);
    if(p && abs(p.x - x0 - 16) < p.R + 40 && abs(p.z - z0 - 16) < p.R + 40){
      const L = G.layout(p); for(const q of L.props) add([q.x - q.w / 2, q.y, q.z - q.d / 2, q.x + q.w / 2, q.y + q.h, q.z + q.d / 2, q.k === 'crate' ? 'wood' : q.k === 'container' || q.k === 'mast' ? 'metal' : 'brick']);
      for(const t of L.tanks) if(t.x + t.r > x0 && t.x - t.r < x1 && t.z + t.r > z0 && t.z - t.r < z1) S.posts.push([t.x, t.z, t.r, t.y, t.y + t.h, 0, 0, null]);
      if(pieces) for(const q of L.pieces) for(const b of G.pieceBoxes(q)) add(b);
    }
    for(let di = floor((x0 - 4) / DT); di <= floor((x1 + 4) / DT); di++) for(let dk = floor((z0 - 4) / DT); dk <= floor((z1 + 4) / DT); dk++){
      const D = G.decor(di, dk), inn = (x, z, r)=> x + r > x0 && x - r < x1 && z + r > z0 && z - r < z1;
      for(const t of D.trees){ const c = t[5] === 4 || t[5] === 3 ? 0 : 1.9 * t[3]; if(inn(t[0], t[2], max(c, 0.6))) S.posts.push([t[0], t[2], (t[5] === 4 ? 0.42 : 0.38) * t[3], t[1] - 0.5, t[1] + (t[5] === 4 ? 4.2 : 3.4) * t[3], c, t[1] + 9.6 * t[3], t]); }
      for(const t of D.rocks) if(inn(t[0], t[2], 1.55 * t[3])) S.posts.push([t[0], t[2], 1.45 * t[3], t[1] - 1, t[1] + 1.25 * t[3], 0, 0, t]);
      for(const t of D.cars) if(inn(t[0], t[2], 2.6)){ const w = abs(t[3]) < 0.1 ? 2.2 : t[3] > 1.4 && t[3] < 1.7 ? 0.95 : 1.4, d = abs(t[3]) < 0.1 ? 0.95 : t[3] > 1.4 && t[3] < 1.7 ? 2.2 : 1.4; add([t[0] - w, t[1], t[2] - d, t[0] + w, t[1] + 1.45, t[2] + d, 'metal', t]); }
    }
    if(squares.size > (G.SQ_CACHE || 6000)){ let n = 1500; for(const k of squares.keys()){ squares.delete(k); if(!--n) break; } }
    squares.set(key, S); return S;
  };
  // out of walls, trees and rocks: a circle in x/z, from its feet up (pos is moved)
  G.pushOut = function(pos, rad, feet, head, pieces, gone){
    const i0 = floor((pos.x - rad) / SQ), i1 = floor((pos.x + rad) / SQ), k0 = floor((pos.z - rad) / SQ), k1 = floor((pos.z + rad) / SQ); let hit = false;
    for(let i = i0; i <= i1; i++) for(let k = k0; k <= k1; k++){
      const S = G.square(i, k, pieces);
      for(const b of S.boxes){
        if(head <= b[1] + 0.05 || feet + 0.45 >= b[4] || (gone && b[7] && gone.has(b[7]))) continue;
        const cx = max(b[0], min(pos.x, b[3])), cz = max(b[2], min(pos.z, b[5])), dx = pos.x - cx, dz = pos.z - cz, d2 = dx * dx + dz * dz; if(d2 >= rad * rad) continue; hit = true;
        if(d2 > 1e-8){ const d = sqrt(d2), q = (rad - d) / d; pos.x += dx * q; pos.z += dz * q; }
        else { const a = pos.x - b[0], c = b[3] - pos.x, e = pos.z - b[2], f = b[5] - pos.z, m = min(a, c, e, f); if(m === a) pos.x = b[0] - rad; else if(m === c) pos.x = b[3] + rad; else if(m === e) pos.z = b[2] - rad; else pos.z = b[5] + rad; }
      }
      for(const p of S.posts){ if(feet >= p[4] - 0.05 || head < p[3] || (gone && p[7] && gone.has(p[7]))) continue; const dx = pos.x - p[0], dz = pos.z - p[1], d = sqrt(dx * dx + dz * dz), m = p[2] + rad; if(d < m && d > 1e-6){ pos.x = p[0] + dx / d * m; pos.z = p[1] + dz / d * m; hit = true; } }
    }
    return hit;
  };
  // the highest roof, crate or rock under you, no higher than a step up
  G.standAt = function(x, z, feet, step, rad, pieces, gone){
    const S = G.square(floor(x / SQ), floor(z / SQ), pieces); let best = -Infinity; const r = rad * 0.6;
    for(const b of S.boxes) if(x > b[0] - r && x < b[3] + r && z > b[2] - r && z < b[5] + r && b[4] <= feet + step && b[4] > best && !(gone && b[7] && gone.has(b[7]))) best = b[4];
    for(const p of S.posts) if(!p[5] && p[4] <= feet + step && p[4] > best && (x - p[0]) * (x - p[0]) + (z - p[1]) * (z - p[1]) < (p[2] + rad * 0.3) * (p[2] + rad * 0.3) && !(gone && p[7] && gone.has(p[7]))) best = p[4];
    return best;
  };
  // how far a ray gets before it hits something solid (not the ground); hit = { d, box | post }
  const hitOut = { d: 0, box: null, post: null };
  G.ray = function(ox, oy, oz, dx, dy, dz, far, pieces, gone){
    let best = far, box = null, post = null, i = floor(ox / SQ), k = floor(oz / SQ), t0 = 0;
    const si = dx > 0 ? 1 : -1, sk = dz > 0 ? 1 : -1, tdi = abs(dx) > 1e-9 ? SQ / abs(dx) : Infinity, tdk = abs(dz) > 1e-9 ? SQ / abs(dz) : Infinity;
    let ti = abs(dx) > 1e-9 ? (dx > 0 ? (i + 1) * SQ - ox : ox - i * SQ) / abs(dx) : Infinity, tk = abs(dz) > 1e-9 ? (dz > 0 ? (k + 1) * SQ - oz : oz - k * SQ) / abs(dz) : Infinity;
    for(let g = 0; g < 200 && t0 <= best; g++){
      const S = G.square(i, k, pieces);
      for(const b of S.boxes){
        let a = 0, c = best, u, v;
        if(abs(dx) < 1e-9){ if(ox < b[0] || ox > b[3]) continue; } else { u = (b[0] - ox) / dx; v = (b[3] - ox) / dx; if(u > v){ const q = u; u = v; v = q; } if(u > a) a = u; if(v < c) c = v; if(a > c) continue; }
        if(abs(dy) < 1e-9){ if(oy < b[1] || oy > b[4]) continue; } else { u = (b[1] - oy) / dy; v = (b[4] - oy) / dy; if(u > v){ const q = u; u = v; v = q; } if(u > a) a = u; if(v < c) c = v; if(a > c) continue; }
        if(abs(dz) < 1e-9){ if(oz < b[2] || oz > b[5]) continue; } else { u = (b[2] - oz) / dz; v = (b[5] - oz) / dz; if(u > v){ const q = u; u = v; v = q; } if(u > a) a = u; if(v < c) c = v; if(a > c) continue; }
        if(a < best && !(gone && b[7] && gone.has(b[7]))){ best = a; box = b; post = null; }
      }
      for(const p of S.posts){
        const px = ox - p[0], pz = oz - p[1], A = dx * dx + dz * dz; if(A < 1e-9) continue;
        for(let q = 0; q < 2; q++){ const R = q ? p[5] : p[2]; if(!R) continue; const B = 2 * (px * dx + pz * dz), C = px * px + pz * pz - R * R, D = B * B - 4 * A * C; if(D < 0) continue; const s = sqrt(D); let t = (-B - s) / (2 * A); if(t < 0) t = (-B + s) / (2 * A); if(t < 0 || t >= best) continue; const y = oy + dy * t; if(y < (q ? p[4] : p[3]) || y > (q ? p[6] : p[4])) continue; if(gone && p[7] && gone.has(p[7])) continue; best = t; post = p; box = null; }
      }
      t0 = min(ti, tk); if(ti < tk){ i += si; ti += tdi; } else { k += sk; tk += tdk; }
    }
    if(!box && !post) return null; hitOut.d = best; hitOut.box = box; hitOut.post = post; return hitOut;
  };
  // can (a) see (b)? the ground, buildings, walls and trunks are in the way (leaves aren't, for this)
  G.sees = function(ax, ay, az, bx, by, bz){
    const dx = bx - ax, dy = by - ay, dz = bz - az, d = sqrt(dx * dx + dy * dy + dz * dz); if(d < 0.5) return true;
    const st = max(2, d / 60); for(let t = st; t < d; t += st){ const k = t / d; if(G.height(ax + dx * k, az + dz * k) > ay + dy * k) return false; }
    const h = G.ray(ax, ay, az, dx / d, dy / d, dz / d, d - 0.6, true); return !h || (h.post && h.post[5] > 0 && ay + dy / d * h.d > h.post[4]);
  };

  // ------------------------------------------------------------------ thunderstorms: big moving cells, the same for everyone (they only depend on the clock)
  // every 34 km square has one that drifts round it; the Thunder Plains have the most. t: seconds
  const SC = G.STORM_CELL = 34000;
  G.storm = function(si, sk, t){
    const q = hash(si, sk, 110), life = 1500 + (q >>> 6 & 1023), ph = t / life + (q >>> 16) / 65536, n = floor(ph), u = ph - n, h = hash(si * 3 + n, sk * 5 - n, 111);
    const cx = (si + 0.5) * SC, cz = (sk + 0.5) * SC, m = macroRaw(cx, cz, new Float64Array(5)), chance = 24 + m[3] * 70 - m[2] * 16;
    if(h % 100 >= chance) return null;
    const a = h >>> 8 & 15, sp = 7 + (h >>> 12 & 7), x = cx + ((h >>> 16 & 255) / 255 - 0.5) * SC * 0.5 + GX[a] * sp * (u - 0.5) * life, z = cz + ((h >>> 24 & 255) / 255 - 0.5) * SC * 0.5 + GZ[a] * sp * (u - 0.5) * life;
    return { x, z, r: 3200 + (h >>> 4 & 2047) * 1.6, k: sm(0, 0.12, u) * (1 - sm(0.86, 1, u)), id: (h ^ n) >>> 0, vx: GX[a] * sp, vz: GZ[a] * sp, si, sk };
  };
  G.stormsNear = function(x, z, r, t){
    const out = []; for(let i = floor((x - r - SC / 2) / SC); i <= floor((x + r + SC / 2) / SC); i++) for(let k = floor((z - r - SC / 2) / SC); k <= floor((z + r + SC / 2) / SC); k++){ const s = G.storm(i, k, t); if(!s) continue; s.d = sqrt((s.x - x) * (s.x - x) + (s.z - z) * (s.z - z)); if(s.d < r + s.r) out.push(s); }
    return out.sort((a, b)=> a.d - a.r - b.d + b.r);
  };
  // the lightning of one storm in one second of the clock (everyone sees the same bolt): null, or where and when
  G.strike = function(s, sec){
    const h = hash(sec, s.id | 0, 112); if(h % 100 >= 42 * s.k) return null;
    const a = h >>> 8 & 15, d = sqrt((h >>> 12 & 1023) / 1023) * s.r * 0.95; return { x: s.x + GX[a] * d + ((h >>> 22 & 31) - 16) * 20, z: s.z + GZ[a] * d + ((h >>> 27) - 16) * 20, at: (h >>> 5 & 255) / 256, seed: h, ground: (h >>> 3 & 3) > 0 };
  };
  // the time of day, 0..1 (0.25 sunrise, 0.5 noon, 0.75 sunset): a day lasts 48 minutes
  G.DAY = 2880;
  // 0..1, sunrise at 0.25, sunset at 0.75. The nights are the short part: about ten minutes in forty-eight
  G.dayTime = (t)=>{ let u = t / G.DAY + 0.18; u -= floor(u); const d = u < 0.79 ? 0.235 + u / 0.79 * 0.53 : 0.765 + (u - 0.79) / 0.21 * 0.47; return d - floor(d); };

  // ------------------------------------------------------------------ colours for the maps
  const mC = new Float64Array(5);
  G.mapColor = function(x, z, step, out){
    if(abs(x) > HALF || abs(z) > HALF){ out[0] = 6; out[1] = 12; out[2] = 26; return out; }
    const m = macroRaw(x, z, mC), c = m[0];
    if(c <= 0){ const d = clamp(-c * 5, 0, 1); out[0] = lerp(46, 9, d); out[1] = lerp(112, 32, d); out[2] = lerp(148, 74, d); return out; }
    const h = shape(x, z, m, step), e = max(step * 0.7, 30), dx = shape(x + e, z, m, step) - h, dz = shape(x, z + e, m, step) - h, l0 = clamp(1 + (dx * 0.8 + dz * 0.6) / e * (step > 3000 ? 1.0 : 1.5), 0.5, 1.4);
    let l = l0; const alp = m[1], des = m[2], thu = m[3], fo = max(0, 1 - alp - des - thu), sn = sm(850, 1500, h) * alp;
    let r = fo * 58 + des * 190 + thu * 84 + alp * 108, g = fo * 92 + des * 122 + thu * 82 + alp * 110, b = fo * 52 + des * 78 + thu * 96 + alp * 108;
    r = lerp(r, 238, sn); g = lerp(g, 243, sn); b = lerp(b, 250, sn);
    const cm = cityMask(x, z); let road_ = 0; if(step < 900){ const q = road(x, z); if(q) road_ = 1 - sm(step * 0.4 + 8, step * 0.9 + 14, abs(q[0])); }
    if(cm > 0){ const sx = ((x % BLOCK) + BLOCK + 9) % BLOCK, sz = ((z % BLOCK) + BLOCK + 9) % BLOCK, st = step < 40 && (sx < STREET || sz < STREET); l = lerp(l, 1, cm); r = lerp(r, st ? 88 : 158, cm); g = lerp(g, st ? 92 : 160, cm); b = lerp(b, st ? 104 : 170, cm); }
    if(road_ > 0 && cm < 0.5){ r = lerp(r, 222, road_ * 0.8); g = lerp(g, 198, road_ * 0.8); b = lerp(b, 120, road_ * 0.8); }
    out[0] = r * l; out[1] = g * l; out[2] = b * l; return out;
  };
  return G;
});
