// rbx/lobby-avenue-gen.js — the Neoblox continent (NeoAvenueGen): 9,000 × 9,000 km of one unbroken land
// (and a new piece bigger than the UAE for every game people publish: G.grow; and whole continents across the sea,
// as big as Asia, for the few who buy one: G.raise, G.extend, G.link),
// every metre of it worked out from its coordinates. Nothing is stored: ask for any spot and the same
// coast, mountain, highway, airfield and tree come back — on the page, in the background worker
// (lobby-avenue-worker.js) and in the tests. So this file knows nothing about three.js or the page.
//
//  - Coordinates are metres, x east, z south, in 64-bit numbers. (0, 0) is the plaza on Lobby Avenue, at
//    the head of a gulf that reaches up from the south coast. The sea is at height 0.
//  - One land, no islands (a continent somebody bought is one land too, on its own or joined to this one): the coast is the edge of one simple shape, bent and roughened by noise that is
//    never steep enough to tear a piece off (test/avenue.test.js floods the map to check).
//  - Every height is "lowland" (gentle, 8 km and wider) + "relief" (hills, canyons, peaks). Relief fades to
//    nothing next to highways and airfields, so roads run through valleys and runways are flat.
//  - A country can be a biome of its own (G.setCountryBiomes): inside its border the hills, the ground and what grows there
//    become another landscape, blended in over the first few kilometres. What's level stays level: the lowland, the coast,
//    the highways, runways and capitals don't move. When the whole biome is the game, it also gets level places all over
//    it for the game to stand on (G.padAt), or a network of roads to race on (G.streetAt).
'use strict';
(function(root, make){
  const G = make();
  if(typeof module === 'object' && module.exports) module.exports = G; else root.NeoAvenueGen = G;
})(typeof self !== 'undefined' ? self : this, function(){
  const G = {}, SEED = 7331;
  const HALF = G.HALF = 4500000; G.SIZE = HALF * 2; G.SEA = 0;
  const TOP = G.TOP = 2.2;                                     // the height of Lobby Avenue (and of all the paving round it)
  const TILE = G.TILE = 64, TN = 32, GRID = G.GRID = TILE / TN;
  const imul = Math.imul, floor = Math.floor, abs = Math.abs, sqrt = Math.sqrt, min = Math.min, max = Math.max, cos = Math.cos, sin = Math.sin, PI = Math.PI;
  const clamp = G.clamp = (v, a, b)=> v < a ? a : v > b ? b : v, lerp = G.lerp = (a, b, t)=> a + (b - a) * t;
  const sm = G.sm = (a, b, v)=>{ let t = (v - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };   // (works downhill too: sm(9, 4, v))
  function hash(ix, iz, s){ let h = (imul(ix, 374761393) + imul(iz, 668265263) + imul(s ^ SEED, 1442695041)) | 0; h = imul(h ^ (h >>> 13), 1274126177); h = imul(h ^ (h >>> 15), 0x2c1b3c6d); return (h ^ (h >>> 16)) >>> 0; }
  G.hash = hash; G.rand = (a, b, s)=> hash(a, b, s) / 4294967296;
  G.rng = function(seed){ let a = seed >>> 0; return ()=>{ a = (a + 0x6D2B79F5) | 0; let t = imul(a ^ (a >>> 15), 1 | a); t = (t + imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const GX = [], GZ = []; for(let i = 0; i < 16; i++){ GX.push(cos(i * PI / 8)); GZ.push(sin(i * PI / 8)); }
  // gradient noise, about -1..1, on a grid turned a little so nothing lines up with the map
  function N(px, pz, wl, s){
    const x = (px * 0.8 - pz * 0.6) / wl, z = (px * 0.6 + pz * 0.8) / wl, ix = floor(x), iz = floor(z), fx = x - ix, fz = z - iz;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10), a = hash(ix, iz, s) & 15, b = hash(ix + 1, iz, s) & 15, c = hash(ix, iz + 1, s) & 15, d = hash(ix + 1, iz + 1, s) & 15;
    const va = GX[a] * fx + GZ[a] * fz, vb = GX[b] * (fx - 1) + GZ[b] * fz, vc = GX[c] * fx + GZ[c] * (fz - 1), vd = GX[d] * (fx - 1) + GZ[d] * (fz - 1);
    return (va + (vb - va) * u + (vc - va) * v + (va - vb - vc + vd) * u * v) * 1.6;
  }
  G.noise = N;

  // ================================================================== the coast
  // the straight shore of the metropolis: from the airport's headland to past the last place a district can be
  const C0 = -13000, C1 = 47000, MID = (C0 + C1) / 2, HW = (C1 - C0) / 2, GULF = 500000;
  G.CITY = { x0: -5400, x1: 45000, z0: -640, z1: 60 };         // the flat, built-up strip (districts can fill all of it)
  const headland = (x)=> 630 * sm(-5500, -4750, x) * (1 - sm(-640, -190, x));
  const gulfZ = (x)=>{ const q = max(0, abs(x - MID) - HW) / GULF; return q > 0 ? 4400000 * Math.pow(q, 1.55) : 0; };
  const shoreZ = G.shoreZ = (x)=> 92 + headland(x) + 9 * sin(x / 530) + 5 * sin(x / 210 + 1) + gulfZ(x);
  // bays that cut in from the open sea: where they end, which way they open, how long and how wide
  const BAYS = [[-2900000, -300000, PI, 1500000, 420000], [-1500000, -3250000, -1.9, 1200000, 330000], [3050000, -900000, -0.25, 1500000, 380000], [2050000, 3350000, 1.3, 1200000, 360000], [-3000000, 3150000, 2.5, 1500000, 300000]].map(b=> [b[0], b[1], cos(b[2]), sin(b[2]), b[3], b[4]]);
  function bays(X, Z){ let d = 1e9; for(const b of BAYS){ const x = X - b[0], z = Z - b[1], t = x * b[2] + z * b[3], l = abs(-x * b[3] + z * b[2]), h = sqrt(b[4] * b[4] + b[5] * b[5]), c = b[4] / h, n = b[5] / h, e = (t * c + l * n < 0 ? sqrt(t * t + l * l) : l * c - t * n) - 14000; if(e < d) d = e; } return d; }
  // ---- the more games there are, the more land there is: one new piece of coast for every game people publish.
  // A piece is a rough, stretched blob that hangs on to the coast that was there before it, so it's always one land. Where
  // they go is worked out further down (G.grow); here is how far inside piece q a spot is (metres; below 0: outside).
  const LANDS = G.LANDS = [], LCELL = 524288, lcells = new Map(), NOLAND = []; let lK = NaN, lL = NOLAND; G.EDGE = 4590000;   // EDGE: how far out you can go
  const landsAt = (x, z)=>{ const k = floor(x / LCELL) * 1000003 + floor(z / LCELL); if(k !== lK){ lK = k; lL = lcells.get(k) || NOLAND; } return lL; };
  function inLand(q, x, z){ const dx = x - q.x, dz = z - q.z, d = dx * dx + dz * dz; if(d > q.far * q.far) return -1e9; const a = (dx * q.ux + dz * q.uz) / q.e, b = (dz * q.ux - dx * q.uz) * q.e; return q.r - sqrt(a * a + b * b) + 58000 * N(x, z, 360000, 181) + 18000 * N(x, z, 125000, 182) + 4500 * N(x, z, 47000, 183); }
  function joined(x, z, s){ const L = landsAt(x, z); for(let n = 0; n < L.length; n++){ const v = inLand(L[n], x, z); if(v < -1e8) continue; const h = max(0, 1 - abs(s - v) / 90000); s = max(s, v) + h * h * 22500; } return s; }
  const WL = [2600000, 900000, 300000, 100000, 31000, 9400, 2700, 700];
  // ---- continents: across the sea, places where one can rise (G.raise, further down). Each lies in a circle of its own that
  // the main land never reaches, so a spot is either in one of those circles or it isn't: here is which one.
  const CONTS = G.CONTS = [], CFAR = G.CFAR = 5900000; let cL = null; const hypot_ = (a, b)=> sqrt(a * a + b * b);
  const contAt = G.contAt = (x, z)=>{ if(!CONTS.length || (abs(x) < 6000000 && abs(z) < 6000000)) return null; if(cL){ const dx = x - cL.x, dz = z - cL.z; if(dx * dx + dz * dz < CFAR * CFAR) return cL; } for(const q of CONTS){ const dx = x - q.x, dz = z - q.z; if(dx * dx + dz * dz < CFAR * CFAR) return cL = q; } return null; };
  // its outline: how far the coast is from the middle in direction a, then bent; the pieces its owner's countries brought
  // (G.extend) hang on to it; and it's roughened like every other coast
  const contR = (q, a)=> q.r * (1 + 0.13 * sin(2 * a + q.p[0]) + 0.09 * sin(3 * a + q.p[1]) + 0.05 * sin(5 * a + q.p[2]));
  const inPart = (q, x, z)=>{ const dx = x - q.x, dz = z - q.z, d = dx * dx + dz * dz; if(d > q.far * q.far) return -1e9; const a = (dx * q.ux + dz * q.uz) / q.e, b = (dz * q.ux - dx * q.uz) * q.e; return q.r - sqrt(a * a + b * b) + 90000 * N(x, z, 560000, 201) + 30000 * N(x, z, 190000, 202) + 8000 * N(x, z, 70000, 203); };
  const join = (s, v)=>{ const h = max(0, 1 - abs(s - v) / 90000); return max(s, v) + h * h * 22500; };
  const rough = (x, z, s, step)=>{ for(let i = 3; i < 8; i++){ const w = WL[i]; if(step && w < step * 2) break; if(abs(s) > w * 6 && i > 3) break; s += 0.047 * w * N(x, z, w, 41 + i); } return s; };
  function contCoast(q, x, z, step){
    const X = x - q.x + 300000 * N(x, z, 2200000, 191), Z = z - q.z + 300000 * N(x, z, 2200000, 192); let s = contR(q, Math.atan2(Z, X)) - sqrt(X * X + Z * Z) + 170000 * N(x, z, 1000000, 193) + 48000 * N(x, z, 360000, 194);
    for(const p of q.parts){ const v = inPart(p, x, z); if(v > -1e8) s = join(s, v); } return rough(x, z, min(s, CFAR - 200000 - hypot_(x - q.x, z - q.z)), step);
  }
  // ---- links: a broad bridge of land from a continent to the main land, or to the continent next to it (G.link): how far in
  // from its edge a spot is. It starts and ends well inland, wide at both ends
  const LINKS = G.LINKS = [];
  function inLink(q, x, z){ const dx = x - q.ax, dz = z - q.az, t = dx * q.ux + dz * q.uz, b = dz * q.ux - dx * q.uz; if(t < -200000 || t > q.len + 200000 || abs(b) > 2300000) return -1e9; const k = 2 * t / q.len - 1; return min(1050000 + 620000 * k * k - abs(b + 210000 * N(x, z, 1900000, 211)) + 110000 * N(x, z, 800000, 212) + 40000 * N(x, z, 260000, 213), t, q.len - t); }
  // the coast of the land a spot belongs to, without any links: what the height of capitals and airfields is worked out from,
  // so it's the same whatever is joined to what, and when
  const own = (x, z, step)=>{ const q = contAt(x, z); return q ? contCoast(q, x, z, step) : main(x, z, step); };
  // how far inland a spot is, in metres (about; below 0 it's the sea)
  G.coast = function(x, z, step){ let s = own(x, z, step); for(const q of LINKS){ const v = inLink(q, x, z); if(v > -300000) s = join(s, rough(x, z, v, step)); } return s; };
  const main = function(x, z, step){                              // (the land Lobby Avenue is on)
    const cx = max(0, abs(x - MID) - HW + 4000), cz = max(0, abs(z) - 3000), dc = sqrt(cx * cx + cz * cz); let X = x, Z = z;
    if(dc > 0){ for(let i = 0; i < 3; i++){ const w = i ? i === 1 ? 800000 : 260000 : 2400000, k = 0.10 * w * sm(0, w * 0.8, dc); if(k > 1){ X += k * N(x, z, w, 21 + i); Z += k * N(x, z, w, 31 + i); } } }
    const ax = abs(X) / 4330000, az = abs(Z) / 4330000, a2 = ax * ax, b2 = az * az, out = 4330000 * (1 - Math.pow(a2 * a2 * ax + b2 * b2 * az, 0.2)); 
    const e = 4, sh = shoreZ(X), g0 = gulfZ(X), kn = (shoreZ(X + e) - sh) / e, kf = (gulfZ(X + e) - g0) / e, k = lerp(kn, kf, sm(500, 2500, abs(sh - Z))); let g = (sh - Z) / sqrt(1 + k * k);
    if(Z < 0 && g0 > 0){ const u = abs(X - MID) - HW; g = lerp(g, sqrt(u * u + Z * Z), sm(0, 60000, -Z)); }
    let s = min(out, g, bays(X, Z)); if(dc > 0) for(let i = 0; i < 8; i++){ const w = WL[i]; if(i === 3 && LANDS.length) s = joined(x, z, s); if(step && w < step * 2){ if(i < 3 && LANDS.length) s = joined(x, z, s); break; } if(abs(s) > w * 6 && i > 3) break; s += 0.047 * w * sm(0, w * 0.8, dc) * N(X, Z, w, 41 + i); }
    return s;
  };

  // ================================================================== airfields: the big one on the headland, and eight outposts
  // a runs along the main runway (the way you take off), b across it towards the apron
  G.AIRFIELDS = [
    { key: 'intl', name: 'Neoblox International', x: -2560, z: 430, hdg: PI, len: 4000, big: true, code: 'NBX' },
    { key: 'sunspire', name: 'Sunspire Dunes', x: 1420000, z: -260000, hdg: 0.35, len: 3600, code: 'SUN' },
    { key: 'redrock', name: 'Redrock Mesa', x: 2860000, z: 820000, hdg: -0.5, len: 3600, code: 'RED' },
    { key: 'frostcrest', name: 'Frostcrest Base', x: 260000, z: -2300000, hdg: 1.9, len: 3400, code: 'FRO' },
    { key: 'glacier', name: 'Glacier Gate', x: 2150000, z: -2950000, hdg: 2.6, len: 3400, code: 'GLA' },
    { key: 'emerald', name: 'Emerald Ridge', x: -1650000, z: -760000, hdg: -0.9, len: 3400, code: 'EME' },
    { key: 'redwood', name: 'Redwood Landing', x: -3050000, z: -2050000, hdg: 0.8, len: 3400, code: 'RWD' },
    { key: 'golden', name: 'Golden Bay', x: -980000, z: 2350000, hdg: 1.2, len: 3600, code: 'GLD' },
    { key: 'aurora', name: 'Cape Aurora', x: 3500000, z: 3150000, hdg: -2.2, len: 3600, code: 'AUR' },
  ];
  const setField = (f, i)=>{ f.i = i; f.ux = cos(f.hdg); f.uz = sin(f.hdg); f.vx = -f.uz; f.vz = f.ux; f.a0 = -f.len / 2 - 260; f.a1 = f.len / 2 + 260; f.b0 = f.big ? -100 : -110; f.b1 = f.big ? 440 : 430; }; G.AIRFIELDS.forEach(setField);
  G.toWorld = (f, a, b)=> ({ x: f.x + f.ux * a + f.vx * b, z: f.z + f.uz * a + f.vz * b });
  G.toLocal = (f, x, z)=>{ const dx = x - f.x, dz = z - f.z; return { a: dx * f.ux + dz * f.uz, b: dx * f.vx + dz * f.vz }; };
  G.airfield = (k)=> G.AIRFIELDS.find(f=> f.key === k) || null;
  G.nearestAirfield = function(x, z){ let best = null, bd = Infinity; for(const f of G.AIRFIELDS){ const d = Math.hypot(f.x - x, f.z - z); if(d < bd){ bd = d; best = f; } } return { f: best, d: bd }; };

  // ================================================================== highways: 250 m pieces of long curves between the avenue and every outpost
  const RD = { x: [], z: [], s: [], r: [] }, STEP = 250, CELL = 8192, cells = new Map(); G.ROUTES = [];
  G.ROAD_W = 13;                                               // half the paved width
  const cellKey = (i, k)=> i * 1000003 + k;
  function spline(P){                                          // through the points, evenly, as [x, z] every STEP metres
    const out = []; let left = 0; for(let i = 0; i < P.length - 1; i++){ const p0 = P[max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[min(P.length - 1, i + 2)], L = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), l0 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || L, l1 = Math.hypot(p3[0] - p2[0], p3[1] - p2[1]) || L, kt = 0.5;
      const m1 = [0, 1].map(c=> kt * (p2[c] - p0[c]) * 2 * L / (L + l0)), m2 = [0, 1].map(c=> kt * (p3[c] - p1[c]) * 2 * L / (L + l1)), n = max(2, Math.ceil(L / 60)); let px = p1[0], pz = p1[1]; if(!out.length) out.push([px, pz]);
      for(let q = 1; q <= n; q++){ const t = q / n, a = 2 * t * t * t - 3 * t * t + 1, b = t * t * t - 2 * t * t + t, c = -2 * t * t * t + 3 * t * t, d = t * t * t - t * t, x = a * p1[0] + b * m1[0] + c * p2[0] + d * m2[0], z = a * p1[1] + b * m1[1] + c * p2[1] + d * m2[1]; let l = Math.hypot(x - px, z - pz); while(left + l >= STEP){ const k = (STEP - left) / l; px += (x - px) * k; pz += (z - pz) * k; out.push([px, pz]); l = Math.hypot(x - px, z - pz); left = 0; } left += l; px = x; pz = z; } }
    const e = P[P.length - 1]; out.push([e[0], e[1]]); return out;
  }
  // along the shore, about `off` metres inland
  function alongCoast(x, z, dir, n, off){ const P = []; for(let i = 0; i < n; i++){ const e = 400, gx = (G.coast(x + e, z, 9000) - G.coast(x - e, z, 9000)) / (2 * e), gz = (G.coast(x, z + e, 9000) - G.coast(x, z - e, 9000)) / (2 * e), l = Math.hypot(gx, gz) || 1; x += -gz / l * 3000 * dir * -1; z += gx / l * 3000 * dir * -1; for(let q = 0; q < 3; q++){ const c = G.coast(x, z, 9000) - off; x -= gx / l * c * 0.8; z -= gz / l * c * 0.8; } P.push([x, z]); } return P; }
  const gate = (k)=>{ const f = G.airfield(k), p = G.toWorld(f, 0, f.b1 + 60), q = G.toWorld(f, 0, f.b1 + 1200); return { p: [p.x, p.z], q: [q.x, q.z] }; };
  function route(name, pts, calm){                             // calm: how far it follows the points exactly before the bends start
    const P = spline(pts), id = G.ROUTES.length, start = RD.x.length; let len = (P.length - 1) * STEP;
    P.forEach((p, i)=>{ // long, sweeping bends (none near either end)
      const s = i * STEP, q = min(sm(calm || 9000, (calm || 9000) + 31000, s), sm(9000, 40000, len - s)), a = P[max(0, i - 1)], b = P[min(P.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, o = q * (430 * sin(s / 1700 + id) * (0.6 + 0.4 * sin(s / 23000)) + 1500 * sin(s / 5200 + id * 2.1)); RD.x.push(p[0] - dz / l * o); RD.z.push(p[1] + dx / l * o); RD.s.push(s); RD.r.push(id); });
    G.ROUTES.push({ id, name, i0: start, i1: RD.x.length - 1, len });
  }
  (function network(){
    const E = alongCoast(50000, G.shoreZ(50000) - 700, -1, 46, 700), W = alongCoast(-13500, G.shoreZ(-13500) - 700, 1, 42, 700), eE = E[E.length - 1], eW = W[W.length - 1], g = {}; G.AIRFIELDS.slice(1).forEach(f=> g[f.key] = gate(f.key));
    const leg = (a, b)=>{ const n = max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 180000)), P = []; for(let i = 1; i < n; i++){ const t = i / n, w = 26000 * sin(t * PI); P.push([lerp(a[0], b[0], t) + w * N(i * 7.3, a[0] / 1e5, 3, 71), lerp(a[1], b[1], t) + w * N(i * 5.1, b[0] / 1e5, 3, 72)]); } return P; };
    const link = (name, A, B)=> route(name, [A.p, A.q].concat(leg(A.q, B.q), [B.q, B.p]));
    route('Avenue East', [[240, 30], [2000, 30], [12000, 30], [30000, 30], [44000, 30], [47000, -10]].concat(E, leg(eE, g.sunspire.q), [g.sunspire.q, g.sunspire.p]), 215000);
    route('Avenue West', [[-262, 14], [-262, -160], [-285, -330], [-430, -440], [-900, -456], [-2600, -455], [-5200, -455], [-9500, -470], [-12800, G.shoreZ(-12800) - 640]].concat(W, leg(eW, g.golden.q), [g.golden.q, g.golden.p]), 165000);
    route('Ridgeline', [[-5200, -455], [-7600, -900], [-12000, -5200], [-30000, -30000]].concat(leg([-30000, -30000], g.emerald.q), [g.emerald.q, g.emerald.p]));
    link('Redwood Run', g.emerald, g.redwood); link('Canyon Highway', g.sunspire, g.redrock); link('Cape Road', g.redrock, g.aurora); link('Snow Line', g.emerald, g.frostcrest); link('Glacier Way', g.frostcrest, g.glacier); link('Sunrise Pass', g.sunspire, g.glacier);
    RD.x = Float64Array.from(RD.x); RD.z = Float64Array.from(RD.z);
    for(const r of G.ROUTES) for(let i = r.i0; i < r.i1; i++){ const a = floor((RD.x[i] + RD.x[i + 1]) / 2 / CELL), b = floor((RD.z[i] + RD.z[i + 1]) / 2 / CELL); for(let q = -1; q <= 1; q++) for(let w = -1; w <= 1; w++){ const k = cellKey(a + q, b + w); let c = cells.get(k); if(!c) cells.set(k, c = []); c.push(i); } }
  })();
  G.RD = RD; G.roadStep = STEP;
  const NONE = []; let lastK = NaN, lastC = NONE;
  const near = (x, z)=>{ const k = cellKey(floor(x / CELL), floor(z / CELL)); if(k !== lastK){ lastK = k; lastC = cells.get(k) || NONE; } return lastC; };
  G.roadsNear = near;
  // the nearest highway within about 8 km: [distance, x and z of the middle there, how far along, route, which side (metres), direction x, z] or null
  const rq = new Float64Array(8);
  G.road = function(x, z){
    const L = near(x, z); if(!L.length) return null; let bd = 6.7e7, bi = -1, bt = 0; for(let n = 0; n < L.length; n++){ const i = L[n], ax = RD.x[i], az = RD.z[i], dx = RD.x[i + 1] - ax, dz = RD.z[i + 1] - az, l = dx * dx + dz * dz || 1, t = clamp(((x - ax) * dx + (z - az) * dz) / l, 0, 1), ex = ax + dx * t - x, ez = az + dz * t - z, d = ex * ex + ez * ez; if(d < bd){ bd = d; bi = i; bt = t; } }
    if(bi < 0) return null; const p = G.roadAt(bi, bt); let ex = x - p[0], ez = z - p[1], al = ex * p[2] + ez * p[3]; if((bt > 0 || !end0(bi)) && (bt < 1 || !end1(bi))){ ex -= p[2] * al; ez -= p[3] * al; p[0] += p[2] * al; p[1] += p[3] * al; }
    rq[0] = sqrt(ex * ex + ez * ez); rq[1] = p[0]; rq[2] = p[1]; rq[3] = RD.s[bi] + bt * STEP + al; rq[4] = RD.r[bi]; rq[5] = ex * -p[3] + ez * p[2]; rq[6] = p[2]; rq[7] = p[3]; return rq;
  };
  const end0 = (i)=> i === 0 || RD.r[i - 1] !== RD.r[i], end1 = (i)=> i + 2 >= RD.x.length || RD.r[i + 2] !== RD.r[i];
  // the exact middle of the road between points i and i + 1 (a smooth curve): [x, z, direction x, z]
  const ra = [0, 0, 0, 0];
  G.roadAt = function(i, t){
    const a = end0(i) ? i : i - 1, b = i + 1, c = end1(i) ? i + 1 : i + 2, X = RD.x, Z = RD.z, t2 = t * t, t3 = t2 * t, h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = -2 * t3 + 3 * t2, h3 = t3 - t2, k1 = a === i ? 1 : 0.5, k2 = c === b ? 1 : 0.5;
    const mx = (X[b] - X[a]) * k1, mz = (Z[b] - Z[a]) * k1, nx = (X[c] - X[i]) * k2, nz = (Z[c] - Z[i]) * k2, d0 = 6 * t2 - 6 * t, d1 = 3 * t2 - 4 * t + 1, d2 = -d0, d3 = 3 * t2 - 2 * t, dx = d0 * X[i] + d1 * mx + d2 * X[b] + d3 * nx, dz = d0 * Z[i] + d1 * mz + d2 * Z[b] + d3 * nz, l = sqrt(dx * dx + dz * dz) || 1;
    ra[0] = h0 * X[i] + h1 * mx + h2 * X[b] + h3 * nx; ra[1] = h0 * Z[i] + h1 * mz + h2 * Z[b] + h3 * nz; ra[2] = dx / l; ra[3] = dz / l; return ra;
  };

  // ================================================================== climate: how much of each kind of country a spot is
  G.BIOMES = [
    { key: 'metro', name: 'Lobby Avenue Metropolis', icon: '🏙️' }, { key: 'desert', name: 'Sunspire Deserts', icon: '🏜️' }, { key: 'alpine', name: 'Frostcrest Alpine', icon: '🏔️' },
    { key: 'emerald', name: 'Emerald Highlands', icon: '🌲' }, { key: 'golden', name: 'Golden Coastlines', icon: '🏖️' }, { key: 'sea', name: 'Open Ocean', icon: '🌊' },
  ];
  // on a continent: mostly what its owner picked, with stretches of the two kinds that go with it, and a sunny coast all round
  const WITH = [[3, 2], [2, 3], [1, 3], [2, 0]];
  function contClimate(q, x, z, s, out){ const v = 0.72 * N(x, z, 1150000, 195) + 0.36 * N(x, z, 330000, 196) + 0.10 * N(x, z, 61000, 197), a = sm(0.26, 0.46, v), b = sm(0.26, 0.46, -v), c = sm(135000, 15000, s + 42000 * N(x, z, 90000, 198)) * (q.kind === 3 ? 0 : 1); out[0] = out[1] = out[2] = out[3] = 0; out[q.kind] = 1 - a - b; out[WITH[q.kind][0]] += a; out[WITH[q.kind][1]] += b; if(c > 0){ for(let i = 0; i < 4; i++) out[i] *= 1 - c; out[3] += c; }
    for(const p of q.parts){ const v = min(inPart(p, x, z), s), k = v < 0 ? 0 : sm(8000, 190000, v + 34000 * N(x, z, 88000, 204) + 11000 * N(x, z, 23000, 205)); if(k > 0) for(let i = 0; i < 4; i++) out[i] = lerp(out[i], i === p.kind ? 1 : 0, k); }
    // (towards the rim of its circle it turns into what the main land would be there, so a link looks the same from both sides)
    const rim = sm(CFAR - 1000000, CFAR - 60000, hypot_(x - q.x, z - q.z)); if(rim > 0){ const [e, f, g, h] = out; mainClimate(x, z, s, out); out[0] = lerp(e, out[0], rim); out[1] = lerp(f, out[1], rim); out[2] = lerp(g, out[2], rim); out[3] = lerp(h, out[3], rim); } return out; }
  // out: [desert, alpine, emerald, golden] adding up to 1 (s: how far inland)
  const natural = (x, z, s, out)=>{ const cn = contAt(x, z); return cn ? contClimate(cn, x, z, s, out) : mainClimate(x, z, s, out); };
  // (inside a biome country: more and more what its landscape is made of)
  G.climate = function(x, z, s, out){ natural(x, z, s, out); const B = BIOS.length ? bioAt(x, z) : null; if(B && B.w > 0){ const a = B.b.sty.base; for(let i = 0; i < 4; i++) out[i] = lerp(out[i], a[i], B.w); } return out; };
  function mainClimate(x, z, s, out){
    // (far beyond the main land, out where two continents may be joined: a mild coast)
    const m = max(abs(x), abs(z)); if(m > 7000000){ const k = sm(7000000, 8200000, m); if(k < 1) landClimate(x, z, s, out); else out[0] = out[1] = out[2] = out[3] = 0; for(let i = 0; i < 4; i++) out[i] = lerp(out[i], i === 3 ? 1 : 0, k); return out; } return landClimate(x, z, s, out);
  }
  function landClimate(x, z, s, out){
    const n1 = N(x, z, 820000, 81), n2 = N(x, z, 240000, 82), n3 = N(x, z, 52000, 83) * 0.35 + N(x, z, 11000, 84) * 0.12, w = n1 * 0.6 + n2 * 0.28 + n3 * 0.25;
    const belt = 1 - abs(z + 2420000 + 420000 * N(x, 0, 2300000, 85)) / 1050000 + w * 0.42, alp = sm(0.16, 0.52, belt) * sm(-2300000, -900000, x + n1 * 300000) * (1 - sm(3000000, 3900000, x)) * sm(60000, 330000, s);
    const des = sm(-0.10, 0.20, (x - 620000) / 3200000 + w * 0.30 - sm(-900000, -2200000, z) * 0.5) * (1 - alp) * sm(50000, 300000, s), emr = sm(-0.12, 0.16, -(x + 260000) / 2600000 + w * 0.30 - sm(400000, 2400000, z) * 0.45) * (1 - alp) * (1 - des) * sm(60000, 320000, s);
    out[0] = des; out[1] = alp; out[2] = emr; out[3] = max(0, 1 - des - alp - emr);
    if(LANDS.length){ const L = landsAt(x, z); for(let n = 0; n < L.length; n++){ const v = min(inLand(L[n], x, z), s), k = v < 0 ? 0 : sm(4000, 105000, v + 26000 * N(x, z, 61000, 184) + 9000 * N(x, z, 17000, 185)); if(k > 0) for(let c = 0; c < 4; c++) out[c] = lerp(out[c], c === L[n].kind ? 1 : 0, k); } } return out;
  }
  const cq = new Float64Array(4);
  G.metro = (x, z)=> sm(16000, 7000, max(0, abs(x - 12000) - 14000) + max(0, abs(z) - 1500));
  G.biome = function(x, z){ const s = G.coast(x, z); if(s < 0) return G.BIOMES[5]; if(G.metro(x, z) > 0.4) return G.BIOMES[0]; G.climate(x, z, s, cq); let b = 0; for(let i = 1; i < 4; i++) if(cq[i] > cq[b]) b = i; const o = G.BIOMES[b + 1], B = BIOS.length ? bioAt(x, z) : null; return B && B.w > 0.5 ? { key: o.key, style: B.b.style, name: B.b.sty.name, icon: B.b.sty.icon, of: B.b.parcelId } : o; };

  // ================================================================== the shape of the land
  const LL = (x, z, s)=>{ // lowland: smooth enough to drive over
    if(s < 0) return s > -60 ? s * 0.05 : max(-420, -3 - 0.022 * (-s - 60));
    let h = s < 34 ? s * TOP / 34 : TOP + 0.0042 * min(s - 34, 10000); if(s > 1500){ h += 34 * N(x, z, 9300, 91) * sm(1500, 15000, s); if(s > 5000){ h += 58 * N(x, z, 33000, 92) * sm(5000, 60000, s) + 430 * (1 - Math.exp(-s / 520000)); if(s > 40000) h += 210 * N(x, z, 900000, 93) * sm(40000, 700000, s) + 90 * N(x, z, 190000, 94) * sm(40000, 260000, s); h = max(h, TOP + 12); } } return h;
  };
  const C = G.CITY, cityD = (x, z, s)=>{ if(z > 100000) return 1e9; /* (across the gulf: another continent's land) */ const dx = max(C.x0 - x, 0, x - C.x1), dz = max(C.z0 - z, 0); return s < 0 ? 1e9 : sqrt(dx * dx + dz * dz); };
  function low(x, z, s){ let h = LL(x, z, s); if(z > -2600 && z < 900 && x > -8000 && x < 48000){ const d = cityD(x, z, s); if(d < 1600 && s > 34) h = lerp(TOP, h, sm(0, 1600, d)); } return h; }
  G.lowland = (x, z)=> low(x, z, G.coast(x, z));
  G.AIRFIELDS.forEach(f=>{ f.y = f.big ? TOP : Math.round(G.lowland(f.x, f.z) * 10) / 10; });
  // ---- countries: the parcels a game's creator can claim (countries.js on the server, lobby-countries.js here)
  // Fixed for good: [x and z in 1,024 m, which way the runway runs (64ths of a turn), kind of country]. Each is at least
  // 880 km from the next, clear of Lobby Avenue, of the highways, of every airfield and of any land games may bring later.
  // The middle of a parcel is kept flat for a capital, with its runway beside it, whether or not anyone's there yet.
  const PT = [[90, -425, 11, 3], [-243, 372, 48, 3], [563, 689, 21, 3], [-763, -560, 58, 2], [793, -925, 31, 0], [-1361, 192, 4, 2], [-349, -1326, 41, 3], [-982, 967, 14, 2], [1703, 107, 51, 0], [-1619, -637, 24, 2], [1357, 1169, 61, 0], [1644, -753, 34, 0], [678, 1749, 7, 3], [285, -1914, 44, 1], [-702, 1877, 17, 3], [-1339, -1637, 54, 2], [-634, -2137, 27, 1], [-2194, 425, 0, 2], [2157, 841, 37, 0], [-1953, 1373, 10, 2], [1105, -2181, 47, 1], [1897, -1580, 20, 0], [2493, -233, 57, 0], [-1531, 2126, 30, 2], [-2697, -273, 3, 2], [-637, 2759, 40, 3], [513, 2812, 13, 3], [-2190, -1864, 50, 2], [1927, 2182, 23, 0], [2688, -1187, 60, 0], [-2759, 1074, 33, 2], [-58, -2966, 6, 1], [2973, 545, 43, 0], [807, -2991, 16, 1], [-933, -3028, 53, 1], [1857, -2614, 26, 1], [2725, 1808, 63, 0], [-2340, 2442, 36, 2], [-1823, -2848, 9, 2], [1621, 2996, 46, 0], [-3030, -1634, 19, 2], [3517, -307, 56, 0], [2947, -2012, 29, 1], [3418, 1282, 2, 0], [-1206, 3424, 39, 3], [-3528, -905, 12, 2], [966, 3553, 49, 0], [3557, -1166, 22, 3], [-3627, 1048, 59, 2], [-2876, -2484, 32, 2], [-504, -3777, 5, 2], [-2056, 3261, 42, 2], [2694, -2834, 15, 1], [1186, -3766, 52, 3], [-487, 3911, 25, 3], [-3200, 2430, 62, 2], [-4012, 269, 35, 2], [342, -4009, 8, 3], [4060, 702, 45, 0], [2415, 3325, 18, 0], [-2444, -3449, 55, 2], [-3886, -1711, 28, 2], [3811, -1993, 1, 0], [1761, 3941, 38, 0], [3835, 2035, 11, 0], [3421, 2806, 48, 0], [2213, -3824, 21, 3], [-4140, 1759, 58, 3], [3562, -2928, 31, 0], [-3289, -3242, 4, 2], [-2008, 4170, 41, 3], [-2785, 3725, 14, 2], [3049, -3619, 51, 0], [-4052, -2754, 24, 3], [-3734, 3382, 61, 3]];
  G.CORE = 300000; G.TIERS = { 1: { r: 300000, len: 2400, cap: 262 }, 2: { r: 800000, len: 4000, cap: 410 }, 3: { r: 1500000, len: 4000, cap: 560, dual: true }, 4: { r: 6500000, len: 4000, cap: 560, dual: true }, 5: { r: 1250000, len: 4000, cap: 560, dual: true } };   // (metres: how far its border is, how long its runway, how far its capital's paving goes)
  const CAPB = G.CAPB = 1260, sites = new Map(), SCELL = 131072;      // CAPB: how far the capital's middle is from the runway's
  const KEYS = G.LAND_KINDS = ['desert', 'alpine', 'emerald', 'golden'];
  function parcel(id, n, i, k, h, b, more){
    const p = Object.assign({ id, n, x: i * 1024, z: k * 1024, radiusKm: 300, biome: KEYS[b], hdg: Math.round(h / 64 * 2 * PI * 1000) / 1000, f: null }, more), ux = cos(p.hdg), uz = sin(p.hdg);
    p.site = { x: p.x + uz * CAPB, z: p.z - ux * CAPB, ux, uz, vx: -uz, vz: ux, y: Math.round(low(p.x, p.z, own(p.x, p.z)) * 10) / 10 }; for(let a = floor((p.x - 31000) / SCELL); a <= floor((p.x + 31000) / SCELL); a++) for(let c = floor((p.z - 31000) / SCELL); c <= floor((p.z + 31000) / SCELL); c++) sites.set(a * 1000003 + c, p.site); return p;
  }
  G.PARCELS = PT.map(([i, k, h, b], n)=> parcel('P' + String(n + 1).padStart(2, '0'), n, i, k, h, b));
  G.parcel = (id)=> G.PARCELS.find(p=> p.id === id) || null;
  // somebody's country (tier 1 to 3): its runway joins the airfields. (called again when it's upgraded or renamed)
  G.setCountry = function(id, tier, name, cap){
    const p = G.parcel(id), T = G.TIERS[tier]; if(!p || !T) return null; const f = p.f || (p.f = { key: 'c' + id, country: id, code: id }), first = f.i === undefined; Object.assign(f, { name: name || id, tier, x: p.site.x, z: p.site.z, hdg: p.hdg, len: T.len, dual: !!T.dual, cap: cap || T.cap }); setField(f, 5000 + p.n); if(f.dual) f.b0 = -270; f.y = p.site.y; if(first) G.AIRFIELDS.push(f); return f;
  };
  // it moved away (its owner bought a continent): the parcel is free again
  G.dropCountry = function(id){ const p = G.parcel(id), f = p && p.f; if(!f) return null; p.f = null; const i = G.AIRFIELDS.indexOf(f); if(i >= 0) G.AIRFIELDS.splice(i, 1); return f; };
  // is a spot on country airfield f's town side: its capital, the road there or the interchange? (paved, at the airfield's height)
  G.onCapital = function(f, x, z){ const dx = x - f.x, dz = z - f.z, a = abs(dx * f.ux + dz * f.uz), b = dx * f.vx + dz * f.vz, c = f.cap || G.TIERS[f.tier].cap; return (a < c && abs(b - CAPB) < c) || (b > 428 && b < CAPB && a < 30) || (f.dual && b > 428 && b < 710 && a < 780); };
  // whose country is a spot in? C: [{ id: parcel, tier }] — the 300 km round a capital are always its own; further out, the
  // country that's nearest for its size. So borders never cross, whoever grows. Nobody's border goes over the sea to another
  // continent; and on a continent, what's nobody else's is its owner's. (Lobby Avenue and 60 km round it are nobody's)
  G.countryAt = function(C, x, z){
    const ax = x < C0X ? C0X - x : x > C1X ? x - C1X : 0; if(ax * ax + z * z < 3.6e9) return null; const on = contAt(x, z), of = on ? on.id : undefined; let b = null, bk = 1, lord = null; for(const c of C){ const p = c.p || (c.p = G.parcel(c.id || c.parcelId)); if(!p || p.cont !== of) continue; const dx = x - p.x, dz = z - p.z, d = sqrt(dx * dx + dz * dz); if(d < G.CORE) return c; if(c.tier === 4){ lord = c; continue; } const k = c.region ? G.regionK(c.rg || (c.rg = G.region(c.region)), x, z) : d / G.TIERS[c.tier].r; if(k < bk){ bk = k; b = c; } } return b || lord;
  }; const C0X = -5400, C1X = 45000;
  // metres outside the flat plate of the nearest airfield (Infinity: none near)
  const fq = { f: null, d: Infinity, a: 0, b: 0 };           // (a, b: how far past the runway's ends, and off its line)
  let sK = NaN, sV = null; const siteAt = (x, z)=>{ const k = floor(x / SCELL) * 1000003 + floor(z / SCELL); if(k !== sK){ sK = k; sV = sites.get(k) || null; } return sV; };
  function field(x, z){ fq.f = null; fq.d = Infinity; const st = siteAt(x, z);
    if(st){ const dx = x - st.x, dz = z - st.z; if(abs(dx) < 30000 && abs(dz) < 30000){ const a = abs(dx * st.ux + dz * st.uz), b = dx * st.vx + dz * st.vz, ea = max(0, a - 2260), eb = max(-270 - b, 0, b - 430), ca = max(0, a - 820), cb = max(430 - b, 0, b - CAPB - 820); fq.f = st; fq.d = sqrt(min(ea * ea + eb * eb, ca * ca + cb * cb)); fq.a = ea; fq.b = b > 0 ? max(0, b - CAPB * sm(9000, 3000, a)) : -b; return fq; } }
    const L = LANDS.length ? landsAt(x, z) : NOLAND; for(let i = 1; i < 9 + L.length; i++){ const f = i < 9 ? G.AIRFIELDS[i] : L[i - 9].f; if(!f) continue; const dx = x - f.x, dz = z - f.z; if(abs(dx) > 28000 || abs(dz) > 28000) continue; const a = dx * f.ux + dz * f.uz, b = dx * f.vx + dz * f.vz, ea = max(f.a0 - a, 0, a - f.a1), eb = max(f.b0 - b, 0, b - f.b1); fq.f = f; fq.d = sqrt(ea * ea + eb * eb); fq.a = ea; fq.b = abs(b); break; } return fq; }
  G.field = field;
  // ridges on ridges, 0..1: mountains
  function ridges(x, z, wl, n, step, s, gain){ let amp = 0.52, w = 1, sum = 0, tot = 0; for(let i = 0; i < n; i++){ if(wl < step * 2.2) break; let r = 1 - abs(N(x, z, wl, s + i)); r *= r; r *= w; w = clamp(r * 1.7, 0, 1); sum += r * amp; tot += amp; amp *= gain || 0.47; wl *= 0.43; } return tot ? sum / 0.98 : 0; }
  // the height of the land. step: how far apart the samples are (detail finer than that is left out)
  function land(x, z, step, info){ const s = G.coast(x, z, step); let h = low(x, z, s); if(info) info[0] = s; if(s <= 0){ if(info) info[1] = 0; return h; }
    let big = sm(40, 1500, s), small = sm(30, 260, s), ry = null, rb = 0; const r = near(x, z).length ? G.road(x, z) : null, city = cityD(x, z, s), fd = field(x, z);
    if(r){ big *= sm(170, 7600, r[0]); small *= sm(22, 420, r[0]); if(r[0] < 46){ rb = 1 - sm(17, 46, r[0]); ry = low(r[1], r[2], G.coast(r[1], r[2])); } }
    if(city < 9000){ big *= sm(260, 2600, city); small *= sm(0, 500, city); } if(fd.f){ big *= sm(900, 7800, fd.d); small *= sm(0, 900, fd.d); }
    if(big > 0.001 || small > 0.001){
      const B = BIOS.length ? bioAt(x, z) : null, bw = B ? B.w : 0, bp = B ? B.p : 0, bb = B && B.b; let b = 0, q = 0; if(bw < 1){ natural(x, z, s, cq); const des = cq[0], alp = cq[1], emr = cq[2], gold = cq[3];
      if(alp > 0.004){ const m = ridges(x + 2600 * N(x, z, 21000, 101), z, 46000, 9, step, 110, 0.53); const rg = 0.55 + 0.75 * sm(0.25, 0.95, 1 - abs(N(x, z, 170000, 103))); b += alp * (90 + 5600 * (1 - Math.exp(-1.15 * rg * m * m * (1.35 - 0.35 * m)))); q += alp * 14 * N(x, z, 210, 102); }
      if(des > 0.004){ // mesas in steps, canyons cut into them, dunes between
        const p = sm(-0.10, 0.34, 0.55 * N(x, z, 230000, 120) + 0.8 * N(x, z, 41000, 121) + 0.40 * N(x, z, 9100, 122) + 0.13 * N(x, z, 2100, 123)), lv = p * 5, fl = floor(lv), up = (fl + sm(0.70, 0.98, lv - fl)) / 5, can = min(abs(N(x, z, 23000, 124)) * 1.0, abs(N(x, z, 8700, 125)) * 1.7 + 0.03) + 0.018 * N(x, z, 900, 126), cut = 1 - sm(0.012, 0.075, can); const bt = (1 - p) * sm(0.36, 0.44, N(x, z, 5300, 131) + 0.10 * N(x, z, 900, 132)); b += des * (up * 470 + p * 60 - cut * up * 390 + bt * (170 + 130 * N(x, z, 21000, 133)) * (0.82 + 0.18 * sm(0.47, 0.50, N(x, z, 5300, 131) + 0.10 * N(x, z, 900, 132))));
        const du = (1 - p) * sm(-0.1, 0.3, N(x, z, 60000, 127)); if(du > 0.01 && step < 160){ const v = N(x + 90 * N(x, z, 700, 128), z * 0.32, 330, 129); q += des * du * 30 * (1 - abs(v)) * (1 - abs(v)); } if(step < 40) q += des * 2.6 * N(x, z, 120, 130); }
      if(emr > 0.004){ const m = ridges(x, z, 19000, 7, step, 140); b += emr * (720 * m * m + 170 * (0.5 + 0.5 * N(x, z, 26000, 141)) * (0.6 + 0.4 * N(x, z, 5200, 142))); q += emr * (16 * N(x, z, 1100, 143) + (step < 100 ? 6.5 * N(x, z, 330, 144) : 0)); }
      if(gold > 0.004){ const v = N(x, z, 7600, 151); b += gold * (170 * max(0, v) * max(0, v) + 46 * (0.5 + 0.5 * N(x, z, 2900, 152)) * sm(0.0, 0.5, v + 0.3)); q += gold * (step < 100 ? 6 * N(x, z, 640, 153) + 2.4 * N(x, z, 230, 154) : 0); }
      // ranges: wherever you are, there's one on the horizon — ridge on ridge up to 3 or 4 km, foothills in front of them, and
      // round every capital a ring of them, 5 to 20 km out (its airport's own valley stays open)
      { const nr = fd.f ? 0.62 * sm(3200, 9500, fd.d) * sm(29500, 17000, fd.d) : 0, mk = Math.max(nr, sm(0.06, 0.40, N(x, z, 88000, 175) + 0.42 * N(x, z, 34000, 176))) * (1 - 0.86 * alp) * sm(900, 9000, s); if(mk > 0.004){ const rd_ = ridges(x + 1700 * N(x, z, 12500, 177), z + 1700 * N(x, z, 12500, 178), 17500, 8, step, 180, 0.50), fo = 0.5 + 0.5 * N(x, z, 5200, 179), up = mk * (3300 * Math.pow(rd_, 1.55) + 210 * fo * fo), cut = des > 0.004 ? des * 0.5 : 0; b += cut ? lerp(up, floor(up / 88 + 0.5) * 88 + 88 * (sm(0.34, 0.66, up / 88 + 0.5 - floor(up / 88 + 0.5)) - 0.5), cut) : up; } }
      // river valleys: long winding cuts right through the high ground, down to the plain
      if(b > 12){ const rv = abs(N(x, z, 52000, 186) + 0.20 * N(x, z, 9000, 187)); if(rv < 0.11) b *= 1 - 0.88 * (1 - 0.6 * alp) * (1 - sm(0.010, 0.11, rv)); } }
      // a biome country's own hills. (the border itself lies in a dip, so neither side ends in a wall)
      if(bw > 0){ landscape(bb.style, x, z, step, lq); b = lerp(b, lq[0], bw); q = lerp(q, lq[1], bw); } if(bp > 0) b *= 1 - 0.62 * bp;
      // the mountains behind the city
      if(z < 0 && z > -60000 && x > -60000 && x < 110000){ const k = sm(-1200, -7000, z) * sm(-60000, -30000, z) * sm(-60000, -20000, x) * sm(110000, 60000, x); if(k > 0) b += k * (90 + 2700 * Math.pow(ridges(x, z, 9200, 8, step, 160), 1.6)); }
      if(step < 24) q += 0.9 * N(x, z, 61, 161) + (step < 6 ? 0.22 * N(x, z, 17, 162) : 0); h += b * big + q * small;
    }
    // an airfield in the mountains lies in a valley, open at both ends of the runway: that's the way in and out
    if(fd.f){ const k = sm(9500, 2900, fd.b) * sm(26000, 17500, fd.a); if(k > 0){ const cap = fd.f.y + 45 + fd.a * 0.012 + max(0, fd.b - 1500) * 0.02; if(h > cap) h = lerp(h, cap + (h - cap) * 0.05, k); } }
    h = max(h, s < 34 ? s * TOP / 34 : TOP * 0.8); if(ry !== null) h = lerp(h, ry - 0.3, rb); if(fd.f && fd.d < 900) h = lerp(fd.f.y - 0.3, h, sm(0, 900, fd.d)); if(city === 0 && s > 34) h = TOP - 0.3; if(info) info[1] = rb;
    return h;
  }
  // … and where a whole biome is a game: with the level places and the roads it needs
  G.elev = function(x, z, step, info){ step = step || 2; const h = land(x, z, step, info); return FULL && step <= 130 && h > 1.2 ? worked(x, z, step, h, info) : h; };
  // the height of the highway's surface next to a spot (r from G.road)
  G.roadY = (r)=> low(r[1], r[2], G.coast(r[1], r[2]));

  // ================================================================== biome countries: a country that's a landscape of its own, border to border
  // What its owner picks (countries.js): a capital with the game in it, a biome with the game in it, or a biome that is the game.
  // fx: how much of [glowing cracks, neon lines, snow, wet ground]; grow: [how many plants, which (−1: none), how big]
  G.WORLD_MODES = ['capital', 'biome_country', 'full_biome_game'];
  const STY = G.BIOME_STYLES = {
    volcanic: { name: 'Volcanic', icon: '🌋', base: [0, 0, 0, 1], pal: { ground: '#2e2523', cliff: '#1a171c', glow: '#ff5a1a', sky: '#ff8a5c' }, fx: [1, 0, 0, 0.1], grow: [0.10, [5, 5, 6, -1], 1] },
    cyber_neon: { name: 'Cyber Neon', icon: '🌆', base: [0, 0, 0, 1], pal: { ground: '#151824', cliff: '#1e2136', glow: '#29e7ff', sky: '#c86bff' }, fx: [0, 1, 0, 0.9], grow: [0.04, [5, -1], 1] },
    frost_crystal: { name: 'Frost Crystal', icon: '❄️', base: [0, 1, 0, 0], pal: { ground: '#e4eef7', cliff: '#8fb8d2', glow: '#7fe9ff', sky: '#a9d8ff' }, fx: [0, 0, 1, 0.2], grow: [0.55, [1, 1, 1, 5], 1.1] },
    golden_dunes: { name: 'Golden Dunes', icon: '🏜️', base: [1, 0, 0, 0], pal: { ground: '#e0ae6c', cliff: '#c4854a', glow: '#ffd27a', sky: '#ffd9a0' }, fx: [0, 0, 0, 0], grow: [0.08, [0, 4, 4, 6], 1.1] },
    emerald_wilds: { name: 'Emerald Wilds', icon: '🌳', base: [0, 0, 1, 0], pal: { ground: '#3f6b2c', cliff: '#59644e', glow: '#8dffb0', sky: '#bfe8c8' }, fx: [0, 0, 0, 0.35], grow: [2.1, [2, 2, 1, 3, 3, 6], 1.25] },
    thunder_storm: { name: 'Thunder Storm', icon: '⛈️', base: [0, 0, 0, 1], pal: { ground: '#3d4249', cliff: '#2b2f38', glow: '#8fd0ff', sky: '#8ea2c4' }, fx: [0.22, 0, 0, 0.75], grow: [0.16, [1, 5, 5, -1], 0.9] },
    sky_floating: { name: 'Sky Islands', icon: '🏝️', base: [0, 0, 1, 0], pal: { ground: '#7fae62', cliff: '#d2c4aa', glow: '#ffe9a8', sky: '#bfe0ff' }, fx: [0, 0, 0, 0], grow: [0.85, [3, 3, 3, 1, 6], 1] },
  }; const STYK = Object.keys(STY); STYK.forEach(k=> STY[k].key = k); G.BIOME_STYLE_KEYS = ['auto'].concat(STYK);
  const rgb = (h)=> [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)], mixHex = (a, b, t)=>{ const x = rgb(a), y = rgb(b); return '#' + x.map((v, i)=> Math.round(lerp(v, y[i], t)).toString(16).padStart(2, '0')).join(''); }, okHex = (h)=> typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h);
  // 'auto': worked out from the game's own light and the country's flag
  G.autoStyle = function(c){
    if(c.gameKind === 'builtin') return c.gameId === 'tb' ? 'thunder_storm' : c.gameId === 'race' ? 'cyber_neon' : 'sky_floating'; const sky = c.game && c.game.sky, [r, g, b] = rgb(okHex(c.flag && c.flag.primary) ? c.flag.primary : '#3f6b2c'), hi = max(r, g, b), lo = min(r, g, b), d = hi - lo; if(sky === 'night') return 'cyber_neon'; if(d < 26) return hi > 150 ? 'frost_crystal' : 'thunder_storm';
    const hue = (hi === r ? (g - b) / d + 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) % 6 * 60; if(sky === 'sunset') return hue < 20 || hue > 320 ? 'volcanic' : 'golden_dunes'; return hue < 18 || hue > 335 ? 'volcanic' : hue < 68 ? 'golden_dunes' : hue < 165 ? 'emerald_wilds' : hue < 215 ? 'frost_crystal' : hue < 255 ? 'sky_floating' : 'cyber_neon';
  };
  // what a country's biome looks like: { style, palette }
  G.biomeLook = function(c){
    const auto = !STY[c.biomeStyle], style = auto ? G.autoStyle(c) : c.biomeStyle, p = Object.assign({}, STY[style].pal), f = c.flag || {}, acc = okHex(c.accentColor) ? c.accentColor : okHex(f.accent) ? f.accent : p.glow; if(auto && okHex(f.primary) && okHex(f.secondary)){ p.ground = mixHex(p.ground, f.primary, 0.20); p.cliff = mixHex(p.cliff, f.secondary, 0.12); p.sky = mixHex(p.sky, f.primary, 0.22); p.glow = mixHex(p.glow, acc, 0.6); } else if(style === 'cyber_neon'){ const q = rgb(acc); if(max(...q) - min(...q) > 110) p.glow = mixHex(p.glow, acc, 0.75); }   /* (the country's own colour, if it's one that can glow) */ return { style, palette: p };
  };

  // ---- the big biomes of the continent: 1,900 to 2,200 km wide, each for one country to rule. Its capital goes on a spot inside that's free
  const regR = (q, a)=> q.r * (1 + 0.10 * sin(2 * a + q.p[0]) + 0.06 * sin(3 * a + q.p[1]) + 0.035 * sin(5 * a + q.p[2]));
  G.regionK = (q, x, z)=>{ const dx = x - q.x, dz = z - q.z; return sqrt(dx * dx + dz * dz) / regR(q, Math.atan2(dz, dx)); };
  G.REGIONS = [['B01', 'Sunspire Desert', '🏜️', 'golden_dunes', 1900, 500, 1000], ['B02', 'Frostcrest Alps', '🏔️', 'frost_crystal', 250, -2450, 1050], ['B03', 'Emerald Highlands', '🌲', 'emerald_wilds', -2900, -900, 1000], ['B04', 'Thunder Frontier', '⛈️', 'thunder_storm', 2700, -1650, 950], ['B05', 'Golden Coast', '🏖️', 'sky_floating', -1200, 3050, 950], ['B06', 'Aurora Cape', '🌋', 'volcanic', 2950, 2800, 980]].map(([id, name, icon, style, x, z, r], n)=>{ const g = G.rng(hash(n, 85, 507)), q = { id, n, name, icon, style, x: Math.round(x * 1000 / 1024) * 1024, z: Math.round(z * 1000 / 1024) * 1024, r: r * 1000, p: [g() * 6.283, g() * 6.283, g() * 6.283] }; q.parcels = G.PARCELS.filter(p=> !p.cont && G.regionK(q, p.x, p.z) < 0.86).sort((a, b)=> hypot_(a.x - q.x, a.z - q.z) - hypot_(b.x - q.x, b.z - q.z)).map(p=> p.id); return q; });
  G.region = (id)=> G.REGIONS.find(q=> q.id === id) || null; G.regionOf = (parcel)=> G.REGIONS.find(q=> q.parcels.includes(parcel)) || null;
  // where a country's border can reach: { x, z, r }
  G.extent = function(c){ const q = c.region && G.region(c.region), p = G.parcel(c.parcelId || c.id); return q ? { x: q.x, z: q.z, r: max(q.r * 1.2, hypot_(q.x - p.x, q.z - p.z) + G.CORE) } : { x: p.x, z: p.z, r: G.TIERS[c.tier].r }; };

  // ---- who's a biome now. G.biomeList(countries): what the server says about everyone → the short list everybody (this page, its workers)
  // needs to make the same land. nb: whose borders it goes round
  G.biomeList = function(L){
    const out = []; for(const c of L){ if(!c || !(c.worldMode === 'biome_country' || c.worldMode === 'full_biome_game')) continue; const p = G.parcel(c.parcelId); if(!p) continue; const k = G.biomeLook(c), e = G.extent(c), nb = []; for(const o of L){ if(o === c) continue; const q = G.parcel(o.parcelId); if(!q || q.cont !== p.cont || o.tier === 4) continue; const f = G.extent(o); if(c.tier === 4 || hypot_(e.x - f.x, e.z - f.z) < e.r + f.r + 20000) nb.push([o.parcelId, o.tier, o.region || 0]); }
      out.push({ parcelId: c.parcelId, x: e.x, z: e.z, radiusM: e.r, tier: c.tier, region: c.region || 0, worldMode: c.worldMode, biomeStyle: k.style, palette: k.palette, gameKind: c.gameKind === 'builtin' ? c.gameId : 'world', gameId: c.gameKind === 'builtin' ? c.gameId : String(c.gameId), nb: nb.sort((a, b)=> a[0] < b[0] ? -1 : 1) }); }
    return out.sort((a, b)=> a.parcelId < b.parcelId ? -1 : 1);
  };
  const BIOS = G.BIOMES_UP = [], BC = 262144, bcells = new Map(); let FULL = false, bK = NaN, bL = null, bqX = NaN, bqZ = NaN, bqN = false; const bq = { b: null, e: -1e9, w: 0, p: 0 }, lq = [0, 0], bytes = (h)=> rgb(h).map(v=>{ v /= 255; return Math.round(sqrt(v < 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)) * 255); });
  // makes the land fit `list` → the round pieces of it that aren't what they were: [{ x, z, far }] (nothing's different: none)
  G.setCountryBiomes = function(list){
    const was = new Map(BIOS.map(b=> [b.parcelId, b])), now = [], areas = []; for(const m of Array.isArray(list) ? list : []){
      const p = G.parcel(m.parcelId); if(!p || !STY[m.biomeStyle]) continue; const sig = JSON.stringify(m), old = was.get(m.parcelId); if(old && old.sig === sig){ was.delete(m.parcelId); now.push(old); continue; } const zone = (id, tier, region)=>{ const s = G.parcel(id); return s && { px: s.x, pz: s.z, q: region ? G.region(region) : null, x: s.x, z: s.z, R: region ? G.region(region).r : G.TIERS[tier].r }; }, pal = m.palette || STY[m.biomeStyle].pal, a = zone(m.parcelId, m.tier, m.region);
      now.push(Object.assign(a, { parcelId: m.parcelId, tier: m.tier, sig, style: m.biomeStyle, sty: STY[m.biomeStyle], palette: pal, map: [rgb(pal.ground), rgb(pal.cliff), rgb(pal.glow)], col: [bytes(pal.ground), bytes(pal.cliff), bytes(pal.glow)], full: m.worldMode === 'full_biome_game', kind: m.gameKind === 'tb' || m.gameKind === 'race' ? m.gameKind : 'world', gameId: m.gameId, lord: m.tier === 4 ? CONTS.find(q=> q.id === m.parcelId) || null : null, cont: p.cont, seed: hash(p.n, 86, 508), nb: (m.nb || []).map(o=> zone(o[0], o[1], o[2])).filter(Boolean), far: m.radiusM + 16000, cx: m.x, cz: m.z, pads: new Map(), net: null })); areas.push({ x: m.x, z: m.z, far: m.radiusM + 16000 }); if(old){ areas.push({ x: old.cx, z: old.cz, far: old.far }); was.delete(m.parcelId); }
    }
    for(const o of was.values()) areas.push({ x: o.cx, z: o.cz, far: o.far }); if(!areas.length) return areas; BIOS.length = 0; BIOS.push(...now); FULL = BIOS.some(b=> b.full); bcells.clear(); bK = NaN; bqX = NaN;
    for(const b of BIOS) for(let i = floor((b.cx - b.far) / BC); i <= floor((b.cx + b.far) / BC); i++) for(let k = floor((b.cz - b.far) / BC); k <= floor((b.cz + b.far) / BC); k++){ const x0 = max(i * BC - b.cx, 0, b.cx - (i + 1) * BC), z0 = max(k * BC - b.cz, 0, b.cz - (k + 1) * BC); if(hypot_(x0, z0) > b.far) continue; const key = i * 1000003 + k; if(!bcells.has(key)) bcells.set(key, []); bcells.get(key).push(b); } areas.forEach(fresh); return areas;
  };
  const kIn = (o, x, z)=> o.q ? G.regionK(o.q, x, z) : hypot_(x - o.px, z - o.pz) / o.R;
  // metres inside b's border (about; below 0: outside it). Says yes and no exactly where G.countryAt does
  function edgeOf(b, x, z){
    const cn = contAt(x, z); if((cn ? cn.id : undefined) !== b.cont) return -1e9; const core = G.CORE - hypot_(x - b.px, z - b.pz); let e; if(b.lord) e = CFAR - 200000 - hypot_(x - b.px, z - b.pz); else { const k = kIn(b, x, z); e = (1 - k) * b.R; if(e > -12000) for(const o of b.nb){ const v = (kIn(o, x, z) - k) / (1 / b.R + 1 / o.R); if(v < e) e = v; } }
    for(const o of b.nb){ const c = hypot_(x - o.px, z - o.pz) - G.CORE; if(c < e) e = c; if(b.lord){ const v = (kIn(o, x, z) - 1) * o.R; if(v < e) e = v; } } if(core > e) e = core; if(!b.cont){ const ax = x < C0X ? C0X - x : x > C1X ? x - C1X : 0; e = min(e, hypot_(ax, z) - 60000); if(LANDS.length) for(const q of landsAt(x, z)){ const v = -inLand(q, x, z); if(v < e) e = v; } } return e;
  }
  // the biome country a spot is in, or just outside: { b, e: metres inside its border, w: how much of its landscape there is (0..1), p: how near the border (0..1) } or null.
  // (always the same object: copy what you keep)
  const bioAt = G.bioAt = function(x, z){
    if(!BIOS.length) return null; if(x === bqX && z === bqZ) return bqN ? null : bq; bqX = x; bqZ = z; bqN = true; const k = floor(x / BC) * 1000003 + floor(z / BC); if(k !== bK){ bK = k; bL = bcells.get(k) || null; } if(!bL) return null; let best = null, be = -9000; for(const b of bL){ const e = edgeOf(b, x, z); if(e > be){ be = e; best = b; } } if(!best) return null;
    bqN = false; bq.b = best; bq.e = be; bq.w = be <= 0 ? 0 : sm(0, 4200, be * (1 + 0.35 * N(x, z, 5200, 221))); bq.p = 1 - sm(0, 8000, abs(be)); return bq;
  };
  G.countryBiome = (id)=> BIOS.find(b=> b.parcelId === id) || null; G.edgeOf = edgeOf;

  // ---- the seven landscapes: o[0] the big shapes, o[1] the small ones, in metres above the lowland
  // one thing in every square of side `c` (never over its edge): how far from it, its size and height by luck
  const cellq = { d: 0, a: 0, b: 0, on: false, x: 0, z: 0 };
  function cellAt(x, z, c, s, odds){ const i = floor(x / c), k = floor(z / c), h = hash(i, k, s); cellq.on = (h & 255) < odds * 256; if(!cellq.on) return cellq; cellq.a = ((h >>> 8) & 255) / 255; cellq.b = ((h >>> 16) & 255) / 255; const h2 = hash(i, k, s + 1); cellq.x = (i + 0.5 + (((h2 >>> 4) & 255) / 255 - 0.5) * 0.36) * c; cellq.z = (k + 0.5 + (((h2 >>> 12) & 255) / 255 - 0.5) * 0.36) * c; cellq.d = hypot_(x - cellq.x, z - cellq.z); return cellq; }
  // rivers of lava, and of light: how much of one a spot is (0..1). They run through valleys of their own
  const flow = (x, z)=> abs(N(x, z, 7000, 173)), river = G.glowRiver = (sty, x, z)=> sty === 'volcanic' || sty === 'cyber_neon' ? sm(sty === 'volcanic' ? 0.024 : 0.013, sty === 'volcanic' ? 0.014 : 0.009, flow(x, z)) : 0;
  function landscape(style, x, z, step, o){
    let b = 0, q = 0;
    if(style === 'volcanic'){ const m = ridges(x + 1500 * N(x, z, 12000, 231), z, 15500, 8, step, 232, 0.52); b = 50 + 1500 * Math.pow(m, 1.5); const c = cellAt(x, z, 23000, 234, 0.55); if(c.on){ const R = 4300 + c.a * 2300, r = 1 - c.d / R; if(r > 0){ b = b * (1 - 0.7 * sm(0, 0.5, r)) + (900 + 900 * c.b) * Math.pow(r, 1.45) * (1 + 0.10 * N(x, z, 900, 236)); if(c.d < R * 0.13) b -= 300 * sm(R * 0.13, R * 0.05, c.d); } } q = 9 * N(x, z, 420, 237) + (step < 60 ? 3 * abs(N(x, z, 95, 238)) : 0); }
    else if(style === 'cyber_neon'){ const p = clamp(0.5 + 0.55 * N(x, z, 15000, 241) + 0.25 * N(x, z, 4600, 242), 0, 1.2) * 7, f = floor(p); b = (f + sm(0.90, 0.985, p - f)) * 78; const c = cellAt(x, z, 5200, 243, 0.30); if(c.on) b += (110 + 240 * c.a) * (1 - sm(0.90, 1.0, max(abs(x - c.x), abs(z - c.z)) / (330 + 420 * c.b))); q = 1.5 * N(x, z, 700, 245); }
    else if(style === 'frost_crystal'){ const m = ridges(x + 1100 * N(x, z, 8000, 251), z, 17500, 9, step, 252, 0.54); b = 60 + 2500 * Math.pow(m, 1.7) + 130 * (0.5 + 0.5 * N(x, z, 9000, 253)); const c = cellAt(x, z, 2700, 254, 0.36); if(c.on){ const r = 1 - c.d / (230 + 280 * c.a); if(r > 0) b += (240 + 520 * c.b) * Math.pow(r, 1.4); } q = 6 * N(x, z, 280, 256); }
    else if(style === 'golden_dunes'){ const v = 1 - abs(N(x + 700 * N(x, z, 6100, 261), z * 0.40, 2300, 262)), h = 110 + 190 * (0.5 + 0.5 * N(x, z, 21000, 263)), bt = sm(0.40, 0.47, N(x, z, 9400, 264)); b = v * v * h * (1 - bt) + bt * (210 + 120 * N(x, z, 15000, 265)); if(step < 200){ const w = 1 - abs(N(x + 90 * N(x, z, 700, 266), z * 0.34, 340, 267)); q = 26 * w * w * (1 - bt) + (step < 40 ? 1.6 * N(x, z, 70, 268) : 0); } }
    else if(style === 'emerald_wilds'){ const m = ridges(x + 900 * N(x, z, 9000, 270), z, 13500, 8, step, 271, 0.5), h = 1300 * Math.pow(m, 1.35) + 170 * (0.5 + 0.5 * N(x, z, 19000, 272)), t = h / 135, f = floor(t); b = lerp(h, (f + sm(0.55, 0.92, t - f)) * 135, 0.72); const rv = abs(N(x, z, 21000, 273) + 0.25 * N(x, z, 4200, 274)); if(rv < 0.09) b *= 0.14 + 0.86 * sm(0.008, 0.09, rv); q = 12 * N(x, z, 1100, 275) + (step < 100 ? 5 * N(x, z, 330, 276) : 0); }
    else if(style === 'thunder_storm'){ const p = N(x, z, 3600, 281) + 0.3 * N(x, z, 900, 282), k = sm(0.02, 0.38, N(x, z, 31000, 283)); b = 30 + 80 * sm(-0.06, 0.05, p) + 60 * sm(0.30, 0.38, p) + k * 1500 * Math.pow(ridges(x + 700 * N(x, z, 5200, 284), z, 12500, 8, step, 285, 0.54), 1.7); q = 5 * N(x, z, 260, 286) + (step < 40 ? 1.8 * abs(N(x, z, 60, 287)) : 0); }
    else { const n = N(x, z, 15500, 291) + 0.2 * N(x, z, 4300, 292), pl = sm(-0.04, 0.05, n) * 0.6 + sm(0.28, 0.36, n) * 0.4; b = 40 + pl * 640; const c = cellAt(x, z, 1750, 293, 0.55); if(c.on){ const R = 95 + 175 * c.a, d = c.d * (1 + 0.10 * N(x, z, 160, 295)); b += (240 + 640 * c.b) * (1 - sm(0.84, 1.0, d / R)) + (60 + 120 * c.b) * (1 - sm(1.35, 1.52, d / R)); } q = 5 * N(x, z, 420, 296); }
    if(style === 'volcanic' || style === 'cyber_neon'){ const f = flow(x, z); b *= 0.05 + 0.95 * sm(0.02, 0.15, f); q *= sm(0.015, 0.05, f); } o[0] = b; o[1] = q; return o;
  }

  // ---- when the whole biome is the game: level places for it to stand on, one in every square of 1,024 m (block games, Thunder Battle)
  const PADC = G.PADC = 1024, PADR = G.PADR = 46, PADF = 150, clear = (x, z)=>{ if(G.coast(x, z) < 260) return false; const f = field(x, z); if(f.f && f.d < 620) return false; return !(near(x, z).length && (G.road(x, z) || [1e9])[0] < 330); };
  // → { i, k, x, z, y, r: its lucky number } or null (none there: the sea, a highway, a runway, the border)
  const padAt = G.padAt = function(b, i, k){
    const key = i * 1000003 + k; let p = b.pads.get(key); if(p !== undefined) return p; if(b.pads.size > 6000) b.pads.clear(); p = null; const cx = (i + 0.5) * PADC, cz = (k + 0.5) * PADC; if(edgeOf(b, cx, cz) > 1100){ let bs = 1e9; for(let t = 0; t < 5; t++){ const h = hash(i * 5 + t, k, 87 + (b.seed & 1023)), x = Math.round(cx + ((h & 1023) / 1023 - 0.5) * 0.44 * PADC), z = Math.round(cz + (((h >>> 10) & 1023) / 1023 - 0.5) * 0.44 * PADC); if(!clear(x, z)) continue; const y = land(x, z, 16), n = [land(x + 58, z, 16), land(x - 58, z, 16), land(x, z + 58, 16), land(x, z - 58, 16)], s = max(...n.map(v=> abs(v - y))); if(s < bs){ bs = s; p = { i, k, x, z, y: Math.round((y * 2 + n[0] + n[1] + n[2] + n[3]) / 6 * 10) / 10, r: hash(i, k, 88 + (b.seed & 1023)) }; } } }
    b.pads.set(key, p); return p;
  };
  // ---- … or roads, for a biome that's a race: a net of them, crossing about every 2 km
  const GRADE = 0.20, RC = G.STREETC = 2048, SW = G.STREET_W = 11, SN = 40, SG = 256, okNode = (b, x, z)=> edgeOf(b, x, z) > 900 && G.coast(x, z) > 260 && !(field(x, z).f && fq.d < 260);
  function nodeAt(b, i, k){ const t = b.net.nodes, key = i * 1000003 + k; let n = t.get(key); if(n !== undefined) return n; const h = hash(i, k, 89 + (b.seed & 1023)), x = Math.round((i + 0.5 + ((h & 1023) / 1023 - 0.5) * 0.46) * RC), z = Math.round((k + 0.5 + (((h >>> 10) & 1023) / 1023 - 0.5) * 0.46) * RC); n = null; if(okNode(b, x, z)){ let y = 0; for(const [a, c] of [[0, 0], [160, 0], [-160, 0], [0, 160], [0, -160], [300, 300], [-300, 300], [300, -300], [-300, -300]]) y += max(2, land(x + a, z + c, 32)) / 9; const r = near(x, z).length ? G.road(x, z) : null; if(r && r[0] < 60) y = G.roadY(r); n = { i, k, x, z, y: Math.max(2, y), r: h, e: [] }; } t.set(key, n); return n; }
  function makeStreet(b, i, k, d){
    const a = nodeAt(b, i, k), c = nodeAt(b, i + (d ? 0 : 1), k + (d ? 1 : 0)); if(!a || !c) return; if(hash(i * 2 + d, k, 90 + (b.seed & 1023)) % 100 < 9 || abs(a.y - c.y) > GRADE * 0.85 * hypot_(a.x - c.x, a.z - c.z)) return; const p = nodeAt(b, i - (d ? 0 : 1), k - (d ? 1 : 0)) || { x: 2 * a.x - c.x, z: 2 * a.z - c.z }, q = nodeAt(b, i + (d ? 0 : 2), k + (d ? 2 : 0)) || { x: 2 * c.x - a.x, z: 2 * c.z - a.z }, m1 = [(c.x - p.x) * 0.5, (c.z - p.z) * 0.5], m2 = [(q.x - a.x) * 0.5, (q.z - a.z) * 0.5], n = SN, X = new Float64Array(n + 1), Z = new Float64Array(n + 1), Y = new Float64Array(n + 1), L = new Float64Array(n + 1), dx = c.x - a.x, dz = c.z - a.z, l = hypot_(dx, dz), u = hash(i * 2 + d, k, 91 + (b.seed & 1023)), steep = abs(c.y - a.y) / l, amp = (50 + (u & 255) / 255 * 90) * ((u >> 8) & 1 ? 1 : -1) + 0, tw = steep > 0.06 ? 3 : 1 + ((u >> 9) & 1);
    for(let s = 0; s <= n; s++){ const t = s / n, t2 = t * t, t3 = t2 * t, h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = 1 - h0, h3 = t3 - t2, w = amp * sin(t * PI * 2 * tw) * sm(0, 0.22, t) * sm(1, 0.78, t); X[s] = h0 * a.x + h1 * m1[0] + h2 * c.x + h3 * m2[0] - dz / l * w; Z[s] = h0 * a.z + h1 * m1[1] + h2 * c.z + h3 * m2[1] + dx / l * w; if(s) L[s] = L[s - 1] + hypot_(X[s] - X[s - 1], Z[s] - Z[s - 1]); }
    const held = new Uint8Array(n + 1); for(let s = 1; s < n; s++){ if(G.coast(X[s], Z[s]) < 120) return; const f = field(X[s], Z[s]); if(f.f && f.d < 160) return; const r = near(X[s], Z[s]).length ? G.road(X[s], Z[s]) : null; if(r && r[0] < 60){ Y[s] = G.roadY(r); held[s] = 1; } else Y[s] = max(2, land(X[s], Z[s], 32)); } Y[0] = Y[1] = a.y; Y[n] = Y[n - 1] = c.y; held[0] = held[1] = held[n - 1] = held[n] = 1; for(let t = 0; t < 46; t++) for(let o = 1; o >= 0; o--) for(let s = 1 + o; s < n; s += 2) if(!held[s]) Y[s] = Y[s] * 0.30 + (Y[s - 1] + Y[s + 1]) * 0.35; const len = L[n], len0 = L[1], len1 = L[n - 1], gr = max(GRADE, steep * 1.1 * l / (len1 - len0)); for(let t = 0; t < 2; t++) for(let s = 1; s < n; s++){ if(held[s]) continue; Y[s] = clamp(Y[s], max(a.y - gr * (L[s] - len0), c.y - gr * (len1 - L[s])), min(a.y + gr * (L[s] - len0), c.y + gr * (len1 - L[s]))); Y[s] = clamp(Y[s], Y[s - 1] - gr * (L[s] - L[s - 1]), Y[s - 1] + gr * (L[s] - L[s - 1])); } for(let s = n - 1; s > 0; s--) if(!held[s]) Y[s] = clamp(Y[s], Y[s + 1] - gr * (L[s + 1] - L[s]), Y[s + 1] + gr * (L[s + 1] - L[s]));
    const e = { key: i + ':' + k + ':' + d, a, c, X, Z, Y, L, n, len: L[n], r: u, id: b.net.edges.length }; b.net.edges.push(e); a.e.push(e); c.e.push(e); for(let s = 0; s < n; s++){ const x = (X[s] + X[s + 1]) / 2, z = (Z[s] + Z[s + 1]) / 2; for(let g = floor((x - 310) / SG); g <= floor((x + 310) / SG); g++) for(let w = floor((z - 310) / SG); w <= floor((z + 310) / SG); w++){ const kk = g * 1000003 + w; let q_ = b.net.grid.get(kk); if(!q_) b.net.grid.set(kk, q_ = []); q_.push(e, s); } }
  }
  // the roads round a spot are there after this. (made as they're needed; a long way from here they're forgotten)
  const streets = G.streets = function(b, x, z){ if(!b.net || b.net.edges.length > 5000) b.net = { nodes: new Map(), done: new Set(), edges: [], grid: new Map(), at: NaN }; const n = b.net, i0 = floor(x / RC), k0 = floor(z / RC), at = i0 * 1000003 + k0; if(n.at === at) return n; n.at = at; for(let i = i0 - 1; i <= i0 + 1; i++) for(let k = k0 - 1; k <= k0 + 1; k++){ const key = i * 1000003 + k; if(n.done.has(key)) continue; n.done.add(key); makeStreet(b, i, k, 0); makeStreet(b, i, k, 1); } return n; };
  // how high a road is, t of the way along its piece i. (it leaves its crossings level, for a piece)
  const edgeY = G.edgeY = (e, i, t)=>{ const Y = e.Y, p1 = Y[i], p2 = Y[i + 1]; if(i === 0 || i === e.n - 1) return p1; const p0 = i === 1 ? p2 : Y[i - 1], p3 = i === e.n - 2 ? p1 : Y[i + 2]; return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0))); };
  // the height the land has to come to beside the roads (all of those near, the nearest most), and how far off the nearest is
  const mix = { y: 0, d: 1e9 }; function streetMix(b, x, z){
    const L = streets(b, x, z).grid.get(floor(x / SG) * 1000003 + floor(z / SG)); if(!L) return null; let W = 0, S = 0, near_ = 1e9, on_ = 0; for(let i = 0; i < L.length;){ const e = L[i]; let bd = 78400, bs = -1, bt = 0; for(; i < L.length && L[i] === e; i += 2){ const s = L[i + 1], ax = e.X[s], az = e.Z[s], dx = e.X[s + 1] - ax, dz = e.Z[s + 1] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1), ex = ax + dx * t - x, ez = az + dz * t - z, d = ex * ex + ez * ez; if(d < bd){ bd = d; bs = s; bt = t; } } if(bs < 0) continue; const d = sqrt(bd), y = edgeY(e, bs, bt); if(d < near_){ near_ = d; on_ = y; } const q = max(0.01, d - SW - 4), w = (1 - d / 280) * (1 - d / 280) / (q * q); W += w; S += w * y; }
    if(near_ > 279) return null; mix.d = near_; mix.y = near_ < SW + 4 ? on_ : S / W; return mix;
  }
  const stq = { e: null, s: 0, d: 1e9, side: 0, y: 0, dx: 0, dz: 0, at: 0 };
  // the nearest of them within 280 m: { e: which, s: which piece, d: how far from its middle, side, y: its height there, dx, dz: which way it runs, at: metres along } or null
  const streetAt = G.streetAt = function(b, x, z){
    const L = streets(b, x, z).grid.get(floor(x / SG) * 1000003 + floor(z / SG)); if(!L) return null; let bd = 78400, be = null, bs = 0, bt = 0; for(let i = 0; i < L.length; i += 2){ const e = L[i], s = L[i + 1], ax = e.X[s], az = e.Z[s], dx = e.X[s + 1] - ax, dz = e.Z[s + 1] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1), ex = ax + dx * t - x, ez = az + dz * t - z, d = ex * ex + ez * ez; if(d < bd){ bd = d; be = e; bs = s; bt = t; } }
    if(!be) return null; const dx = be.X[bs + 1] - be.X[bs], dz = be.Z[bs + 1] - be.Z[bs], l = hypot_(dx, dz) || 1; stq.e = be; stq.s = bs; stq.d = sqrt(bd); stq.dx = dx / l; stq.dz = dz / l; stq.side = (x - be.X[bs]) * -stq.dz + (z - be.Z[bs]) * stq.dx; stq.y = edgeY(be, bs, bt); stq.at = lerp(be.L[bs], be.L[bs + 1], bt); return stq;
  };
  // the crossing of the square a spot is in, or null. Level for 34 m round
  const crossOf = G.crossOf = function(b, x, z){ streets(b, x, z); const n = nodeAt(b, floor(x / RC), floor(z / RC)); return n && n.e.length ? n : null; };
  function worked(x, z, step, h, info){
    const B = bioAt(x, z); if(!B || !B.b.full || B.e < 600) return h; const b = B.b, dc = hypot_(x - b.px, z - b.pz); if(dc < 700){ const f = field(x, z); if(f.f) h = lerp(h, max(h, f.f.y - 0.03), 1 - sm(520, 700, dc)); return h; }   // (the middle: no paving there, so the land itself comes up to it)
    if(b.kind === 'race'){
      const h0 = h, n = crossOf(b, x, z); if(n){ const d = hypot_(x - n.x, z - n.z); if(d < 120){ h = lerp(n.y - 0.22, h, sm(34, 120, d)); if(info) info[1] = max(info[1], 1 - sm(30, 40, d)); } }
      const s = streetMix(b, x, z); if(s){ const y = s.y; if(info) info[1] = max(info[1], 1 - sm(SW + 3, 30, s.d)); h = lerp(y - 0.22, h, sm(SW + 4, 110 + min(165, abs(h - y)), s.d)); } if(near(x, z).length){ const q = G.road(x, z); if(q && q[0] < 40) h = lerp(min(h0, h), h, sm(15, 40, q[0])); } return h;   // (where one meets a highway, the ground stays under both)
    }
    const p = padAt(b, floor(x / PADC), floor(z / PADC)); if(!p) return h; const d = hypot_(x - p.x, z - p.z); if(d >= PADF) return h; if(info && d < PADR) info[1] = max(info[1], 0.55 * (1 - sm(PADR - 8, PADR, d))); return lerp(p.y, h, sm(PADR, PADF, d));
  }
  // is a spot on one of those, or within m metres of it?
  const onWorked = G.onWorked = function(x, z, m){ const B = bioAt(x, z); if(!B || !B.b.full || B.e < 600) return false; if(B.b.kind === 'race'){ const s = streetAt(B.b, x, z); if(s && s.d < SW + 3 + m) return true; const n = crossOf(B.b, x, z); return !!n && hypot_(x - n.x, z - n.z) < 32 + m; } const p = padAt(B.b, floor(x / PADC), floor(z / PADC)); return !!p && hypot_(x - p.x, z - p.z) < PADR + m; };
  // how high a road is under your wheels, or -Infinity
  G.streetY = function(x, z){ const B = FULL ? bioAt(x, z) : null; if(!B || !B.b.full || B.b.kind !== 'race' || B.e < 600) return -Infinity; const s = streetAt(B.b, x, z), y = s && s.d < SW + 0.6 ? s.y : -Infinity, n = crossOf(B.b, x, z); return n && hypot_(x - n.x, z - n.z) < 30 ? max(y, n.y + 0.03) : y; };

  // ---- landmarks: what only grows in one of the seven. One square of 512 m at a time → [x, y, z, size, turn, kind] …
  // kinds: 0 obsidian shards, 1 vent, 2 monolith, 3 neon arch, 4 ice crystals, 5 sandstone arch, 6 standing stone, 7 waterfall (size: metres it falls), 8 storm pylon
  const PROPS = { volcanic: [[0, 7], [1, 2]], cyber_neon: [[2, 6], [3, 1.2]], frost_crystal: [[4, 8]], golden_dunes: [[5, 0.7], [6, 0.8]], emerald_wilds: [[6, 3], [7, 2.2]], thunder_storm: [[8, 3.2], [0, 3]], sky_floating: [[6, 2]] }, PSQ = G.PROPSQ = 512;
  const roomFor = (x, z, m)=>{ if(G.coast(x, z) < 40) return false; const f = field(x, z); if(f.f && f.d < 90 + m) return false; if(near(x, z).length && (G.road(x, z) || [1e9])[0] < 40 + m) return false; return !(FULL && onWorked(x, z, m + 4)); };
  G.props = function(i, k, dens){
    const out = [], cx = (i + 0.5) * PSQ, cz = (k + 0.5) * PSQ, B = bioAt(cx, cz); if(!B || B.w < 0.3) return out; const b = B.b, w = B.w, r = G.rng(hash(i, k, 601 + (b.seed & 255)));
    for(const [kind, n] of PROPS[b.style]){ let m = floor(n * w * (dens || 1) + r()); while(m-- > 0){ const x = i * PSQ + r() * PSQ, z = k * PSQ + r() * PSQ, s = r(), t = r() * 6.283, size = kind === 1 || kind === 3 || kind === 5 ? 1.1 + s * 1.1 : 0.85 + s * s * 2.0;
      if(kind === 7){ const e = 14, h = G.elev(x, z, 8), gx = (G.elev(x + e, z, 8) - h) / e, gz = (G.elev(x, z + e, 8) - h) / e, g = hypot_(gx, gz); if(g < 0.75 || !roomFor(x, z, 10)) continue; const ux = -gx / g, uz = -gz / g; let top = 0; for(let q = 6; q < 90; q += 6){ const y = G.elev(x - ux * q, z - uz * q, 8); if(y - h < q * 0.45) break; top = q; } const X = x - ux * top, Z = z - uz * top, H = G.elev(X, Z, 8); let low_ = H; for(let q = 0; q < 70; q += 5) low_ = min(low_, G.elev(X + ux * q, Z + uz * q, 8)); if(H - low_ > 24) out.push(X, H, Z, H - low_, Math.atan2(ux, uz), 7); continue; }
      if(!roomFor(x, z, 14 * size)) continue; const h = G.elev(x, z, 8), e = 9 * size, lo = min(h, G.elev(x + e, z, 8), G.elev(x - e, z, 8), G.elev(x, z + e, 8), G.elev(x, z - e, 8)); if(h < 2 || h - lo > (kind === 0 || kind === 4 ? 9 : 5) * size) continue; out.push(x, lo - 0.3, z, size, t, kind); } } return out;
  };
  // ---- the sky islands you can walk on: steps of land in the air, the first with a bridge up from the ground → { isles: [{ x, y, z, r }], bridges: [[x, y, z, x, y, z]] } or null
  G.isles = function(i, k){
    const cx = (i + 0.5) * PSQ, cz = (k + 0.5) * PSQ, B = bioAt(cx, cz); if(!B || B.b.style !== 'sky_floating' || B.w < 0.8) return null; const r = G.rng(hash(i, k, 607 + (B.b.seed & 255))); if(r() > 0.42) return null; const x0 = cx + (r() - 0.5) * 140, z0 = cz + (r() - 0.5) * 140; let a = r() * 6.283; if(!roomFor(x0, z0, 30)) return null; const y0 = G.elev(x0, z0, 4), isles = [], bridges = []; if(y0 < 3) return null; let x = x0, z = z0, y = y0, R = 0, clr = y0; for(let q = 0; q < 200; q += 20) clr = max(clr, G.elev(x0 + cos(a) * q, z0 + sin(a) * q, 16)); if(clr > y0 + 9) return null; const n = 3 + floor(r() * 3);
    for(let q = 0; q < n; q++){ const rr = q === 0 ? 15 : 13 + r() * 15, gap = q === 0 ? 34 : 17 + r() * 12, d = R + gap + rr, up = q === 0 ? 11 : 3 + r() * 5, ux = cos(a), uz = sin(a), X = x + ux * d, Z = z + uz * d, Y = y + up; if(G.elev(X, Z, 8) > Y - 7) break; bridges.push([x + ux * max(0, R - 1.5), y + (q ? 0 : 0.1), z + uz * max(0, R - 1.5), X - ux * (rr - 1.5), Y, Z - uz * (rr - 1.5)]); isles.push({ x: X, y: Y, z: Z, r: rr, s: r() }); x = X; z = Z; y = Y; R = rr; a += (r() - 0.5) * 1.5; } return isles.length > 1 ? { isles, bridges } : null;
  };
  // ================================================================== the ground you walk and drive on: a 2 m grid, the same triangles you see up close
  const tiles = new Map(); G.stats = { made: 0 };
  G.putTile = function(i, k, H){ if(tiles.size > 900){ let n = 0; for(const q of tiles.keys()){ tiles.delete(q); if(++n > 300) break; } } tiles.set(cellKey(i, k), H); };
  function tile(i, k){ let H = tiles.get(cellKey(i, k)); if(!H){ G.stats.made++; H = new Float32Array((TN + 1) * (TN + 1)); let n = 0; for(let b = 0; b <= TN; b++) for(let a = 0; a <= TN; a++) H[n++] = G.elev(i * TILE + a * GRID, k * TILE + b * GRID, GRID); G.putTile(i, k, H); } return H; }
  G.height = function(x, z){
    const i = floor(x / TILE), k = floor(z / TILE), H = tile(i, k), u = (x - i * TILE) / GRID, v = (z - k * TILE) / GRID, a = min(TN - 1, floor(u)), b = min(TN - 1, floor(v)), fx = u - a, fz = v - b, o = b * (TN + 1) + a, h00 = H[o], h10 = H[o + 1], h01 = H[o + TN + 1], h11 = H[o + TN + 2];
    return fx + fz < 1 ? h00 + (h10 - h00) * fx + (h01 - h00) * fz : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  };
  // which paved plate a spot is on: the city strip, an airfield, a highway → its height, or null
  G.plate = function(x, z){
    if(x > C.x0 && x < C.x1 && z > C.z0 && z < 760){ const s = G.coast(x, z); if(s > 36) return TOP; } const f = field(x, z); if(f.f && f.d === 0) return f.f.y; const r = near(x, z).length ? G.road(x, z) : null; return r && r[0] < G.ROAD_W + 1.5 ? G.roadY(r) : null;
  };

  // ================================================================== what grows and lies about: one 128 m square at a time
  // kinds: 0 palm, 1 spruce, 2 redwood, 3 broadleaf, 4 cactus, 5 rock, 6 bush
  G.KINDS = ['palm', 'spruce', 'redwood', 'broadleaf', 'cactus', 'rock', 'bush']; const DS = G.DECOR = 128, iq = [0, 0], c4 = new Float64Array(4);
  G.decor = function(i, k, dens){
    const x0 = i * DS, z0 = k * DS, s0 = G.coast(x0 + 64, z0 + 64), out = []; if(s0 < -90) return out; const r = G.rng(hash(i, k, 301)); G.climate(x0 + 64, z0 + 64, max(0, s0), c4); const [des, alp, emr, gold] = c4, wood = N(x0 + 64, z0 + 64, 1900, 302) + 0.45 * N(x0 + 64, z0 + 64, 520, 303), H0 = G.elev(x0 + 64, z0 + 64, 16);
    const B0 = BIOS.length ? bioAt(x0 + 64, z0 + 64) : null, bw = B0 ? B0.w : 0, grow = B0 && B0.b.sty.grow, natT = (alp * 0.9 * sm(2500, 1500, H0) + emr * 1.9) * sm(-0.55, 0.20, wood) + gold * 1.05 * sm(-0.35, 0.40, wood) + des * 0.13, trees = bw > 0 ? lerp(natT, grow[0] * sm(-0.60, 0.25, wood), bw) : natT, n = Math.round((trees * 130 + 9) * (dens || 1));
    for(let q = 0; q < n; q++){
      const x = x0 + r() * DS, z = z0 + r() * DS, p = r(), sc = r(), rot = r() * 6.283; if(x > C.x0 - 30 && x < C.x1 + 30 && z > C.z0 - 24 && z < 900 && G.coast(x, z) > 0) continue; const h = G.elev(x, z, 4, iq); if(h < 1.6 || iq[1] > 0) continue; const f = field(x, z); if(f.f && f.d < 60) continue; const rd = near(x, z).length ? G.road(x, z) : null; if(rd && rd[0] < 26) continue;
      const e = 3, sl = Math.hypot(G.elev(x + e, z, 4) - h, G.elev(x, z + e, 4) - h) / e; let t = -1, s = 0.75 + sc * 0.6; if(q < 9 * (dens || 1)){ t = sl > 0.35 || p < 0.30 ? 5 : p < 0.62 && des < 0.6 && alp < 0.5 ? 6 : des > 0.5 && p < 0.75 ? 4 : 5; if(t === 5) s = 0.35 + sc * sc * 2.4; }
      else if(sl > 0.85) continue; else { const u = p * (des + alp + emr + gold); t = u < des ? (p * 97 % 1 < 0.7 ? 4 : 6) : u < des + alp ? 1 : u < des + alp + emr ? (N(x, z, 6200, 304) > 0.05 ? 2 : p * 53 % 1 < 0.55 ? 1 : 3) : (iq[0] < 1500 && p * 31 % 1 < 0.75 ? 0 : p * 71 % 1 < 0.7 ? 3 : 6); if((t === 1 || t === 2) && h > 2350 + 200 * wood) continue; if(t === 0 && h > 60) t = 3; s *= t === 0 ? 1.28 : t === 1 ? 1.22 : t === 3 ? 1.55 : t === 4 ? 1.5 : 1; }   // (full-grown: 8 to 18 m, the redwoods twice that)
      if(bw > 0 && p * 7919 % 1 < bw){ if(t < 5 || q >= 9 * (dens || 1)){ t = grow[1][floor(sc * 0.999 * grow[1].length)]; if(t < 0) continue; s = (0.85 + sc * 0.5) * [1.28, 1.22, 1, 1.55, 1.5, 1, 1][t] * grow[2]; } if(FULL && onWorked(x, z, 9)) continue; }
      out.push(x, h, z, s, rot, t);
    }
    return out;
  };

  // ================================================================== growing: G.grow(n) makes sure there are n pieces of new land
  // Each one hangs on the outermost coast in the next direction round (the golden angle, so they spread out evenly),
  // clear of the gulf, the bays and the airfields, and adds at least MIN_LAND of dry land. The n-th piece is the same on
  // every computer, whatever came after it; pieces are never moved or taken away.
  const MIN_LAND = G.MIN_LAND = 84000e6; let turn = 0;          // (square metres: a little more than the UAE)
  let ledge = 4590000;                                         // (how far out the main land goes)
  const RISEN = G.RISEN = [];                                  // every piece and every continent, in the order they came up here
  function rose(q){ RISEN.push(q); fresh(q); }
  // what was kept about the land round q isn't true any more
  function fresh(q){ bqX = NaN; for(const b of BIOS){ b.pads.clear(); b.net = null; } const T = q.far + 5000; for(const k of tiles.keys()){ const a = Math.round(k / 1000003), b = k - a * 1000003; if(abs((a + 0.5) * TILE - q.x) < T && abs((b + 0.5) * TILE - q.z) < T) tiles.delete(k); } }
  const gulfHalf = (z)=> HW + GULF * Math.pow(max(0, z) / 4400000, 1 / 1.55);
  function cellsOf(q, add){ const R = q.far; for(let a = floor((q.x - R) / LCELL); a <= floor((q.x + R) / LCELL); a++) for(let b = floor((q.z - R) / LCELL); b <= floor((q.z + R) / LCELL); b++){ const k = a * 1000003 + b, L = (lcells.get(k) || []).filter(o=> o !== q); if(add) L.push(q); if(L.length) lcells.set(k, L); else lcells.delete(k); } lK = NaN; }
  function newLand(n){
    const r = G.rng(hash(n, 77, 501)), R = 205000 + r() * 75000, e = 1 + r() * 0.42, far = R * e + 190000; let best = null;
    for(let t = 0; t < 400; t++){
      const a = 0.9 + turn++ * 2.399963229728653, ux = cos(a), uz = sin(a), k = 1 / Math.pow(Math.pow(abs(ux), 5) + Math.pow(abs(uz), 5), 0.2); let d = ledge * k + 200000; const end = 3650000 * k;
      while(d > end && main(ux * d, uz * d, 9000) <= 0) d -= 16000; if(d <= end) continue; for(let q = 16000, i = 0; i < 6; i++){ q /= 2; d += main(ux * d, uz * d, 9000) > 0 ? q : -q; } d += 0.42 * R; const lean = a + (r() < 0.5 ? 1.2 : 0.3) * (r() < 0.5 ? 1 : -1);
      const x = Math.round(ux * d / 1024) * 1024, z = Math.round(uz * d / 1024) * 1024; if(z > 0 && abs(x - MID) < gulfHalf(z) + R * e + 130000) continue;
      if(G.SLOTS.some(q=> q.ring === 1 && hypot_(q.x - x, q.z - z) < CFAR + 150000 + far)) continue;   // (the sea round a continent, risen or not, stays sea)
      if(G.AIRFIELDS.some(f=> Math.hypot(f.x - x, f.z - z) < (f.land === undefined ? f.country ? 0 : far + 60000 : 300000))) continue;
      const q = { n, x, z, r: R, e, ux: cos(lean), uz: sin(lean), far, kind: (n * 3 + 1) & 3, area: 0, f: null }, W = far - 60000, st = 30000, dry = []; for(let i = -W; i < W; i += st) for(let b = -W; b < W; b += st) if(main(x + i, z + b, 9000) <= 0) dry.push(x + i, z + b);
      LANDS.push(q); cellsOf(q, true); for(let i = 0; i < dry.length; i += 2) if(main(dry[i], dry[i + 1], 9000) > 0) q.area += st * st; if(q.area >= MIN_LAND) return q; LANDS.pop(); cellsOf(q, false); if(!best || q.area > best.area) best = q;
    }
    LANDS.push(best); cellsOf(best, true); return best;
  }
  G.grow = function(n){
    const out = []; n = min(n | 0, G.MAX_LANDS); while(LANDS.length < n){
      const i = LANDS.length, q = newLand(i), f = q.f = { key: 'land' + i, name: 'New Land ' + (i + 1), x: q.x, z: q.z, hdg: Math.round(G.rand(i, 78, 502) * 628) / 100, len: 3400, code: 'N' + String(i + 1).padStart(2, '0'), land: i };
      setField(f, G.AIRFIELDS.length); f.y = Math.round(low(f.x, f.z, main(f.x, f.z)) * 10) / 10; G.AIRFIELDS.push(f); ledge = max(ledge, max(abs(q.x), abs(q.z)) + q.far + 20000); G.EDGE = max(G.EDGE, ledge); out.push(q); rose(q);
    } return out;
  };
  G.MAX_LANDS = 400; G.BASE_AREA = 67.4e12;                    // (square metres, before any game was published)
  G.area = ()=> LANDS.reduce((a, q)=> a + q.area, G.BASE_AREA) + CONTS.reduce((a, q)=> a + q.area + q.parts.reduce((b, p)=> b + p.area, 0), 0) + LINKS.reduce((a, q)=> a + q.area, 0);

  // ================================================================== continents: G.raise(slot, kind) brings a whole new one up out of the sea
  // Somebody bought it (countries.js). Which place, and what kind of land (0 to 3, or its name), is all there is to know: the
  // rest is the same on every computer. It's as big as Asia. In its middle is the owner's capital; round it, twenty parcels
  // like the ones on the main land. The places lie on a grid round the main land: eight next to it, sixteen beyond
  // those, for when the eight are taken. (their numbers are older than the grid)
  const PITCH = 12350; G.SLOTS = [[1, 'North', 0, -1], [2, 'North-east', 1, -1], [4, 'East', 1, 0], [6, 'South-east', 1, 1], [7, 'South', 0, 1], [8, 'South-west', -1, 1], [10, 'West', -1, 0], [12, 'North-west', -1, -1], [13, 'Far north', 0, -2], [14, 'Far north, east side', 1, -2], [15, 'Far north-east', 2, -2], [3, 'Far east, north side', 2, -1], [16, 'Far east', 2, 0], [5, 'Far east, south side', 2, 1], [17, 'Far south-east', 2, 2], [18, 'Far south, east side', 1, 2], [19, 'Far south', 0, 2], [20, 'Far south, west side', -1, 2], [21, 'Far south-west', -2, 2], [9, 'Far west, south side', -2, 1], [22, 'Far west', -2, 0], [11, 'Far west, north side', -2, -1], [23, 'Far north-west', -2, -2], [24, 'Far north, west side', -1, -2]].map(([n, name, gx, gz])=>({ id: 'W' + String(n).padStart(2, '0'), slot: n - 1, name, gx, gz, ring: max(abs(gx), abs(gz)), x: Math.round(gx * PITCH * 1000 / 1024) * 1024, z: Math.round(gz * PITCH * 1000 / 1024) * 1024 }));
  G.slot = (id)=> G.SLOTS.find(q=> q.id === id) || null;
  // the places you can have now (taken(id): is there one there?)
  G.openSlots = (taken)=>{ const free = G.SLOTS.filter(q=> !taken(q.id)), near = free.filter(q=> q.ring === 1); return near.length ? near : free; };
  G.raise = function(slot, kind){
    const S = typeof slot === 'string' ? G.slot(slot) : G.SLOTS.find(q=> q.slot === slot), b = typeof kind === 'string' ? KEYS.indexOf(kind) : kind; if(!S || !(b >= 0 && b < 4)) return null; const old = CONTS.find(q=> q.slot === S.slot); if(old) return old;
    const r = G.rng(hash(S.slot, 79, 503)), q = { cont: true, id: S.id, slot: S.slot, name: S.name, x: S.x, z: S.z, far: CFAR, r: 3720000 + r() * 40000, p: [r() * 6.283, r() * 6.283, r() * 6.283], kind: b, area: 0, parcels: [], parts: [], t: 0, turn: r() * 6.283 }; CONTS.push(q); cL = null; sK = NaN;
    const st = 60000; for(let i = -CFAR; i < CFAR; i += st) for(let k = -CFAR; k < CFAR; k += st) if(contAt(q.x + i, q.z + k) === q && contCoast(q, q.x + i, q.z + k, 9000) > 0) q.area += st * st;
    const put = (id, n, x, z)=>{ const p = parcel(id, 100 + S.slot * 64 + n, Math.round(x / 1024), Math.round(z / 1024), floor(r() * 64), b, { cont: S.id }); q.parcels.push(p); return p; }; put(S.id, 0, q.x, q.z);
    for(let t = 0, n = 0; t < 900 && n < 20; t++){ const a = r() * 6.2832, d = sqrt(r()) * 4400000, x = q.x + cos(a) * d, z = q.z + sin(a) * d, gap = t < 600 ? 980000 : 890000; if(q.parcels.some(p=> hypot_(p.x - x, p.z - z) < gap) || contCoast(q, x, z, 9000) < 260000) continue; put(S.id + '-' + (++n), n, x, z); }
    for(const p of q.parcels){ natural(p.x, p.z, own(p.x, p.z), cq); let m = 0; for(let i = 1; i < 4; i++) if(cq[i] > cq[m]) m = i; p.biome = KEYS[m]; G.PARCELS.push(p); } sK = NaN;
    G.EDGE = max(G.EDGE, max(abs(q.x), abs(q.z)) + CFAR + 20000); rose(q); return q;
  };
  // ---- the more countries its owner makes on it, the bigger it gets: G.extend(id, kind) is the next piece of it, with a parcel in its middle.
  // The n-th piece is the same on every computer; it only looks at the continent and the pieces before it. It keeps clear of where a link could be
  G.MAX_PARTS = 40; const TOWARDS = (S)=> [[0, -1], [1, 0], [0, 1], [-1, 0]].filter(([a, b])=> max(abs(S.gx + a), abs(S.gz + b)) < 3).map(([a, b])=> Math.atan2(b, a)).concat(S.ring === 1 && S.gx && S.gz ? [Math.atan2(-S.gz, -S.gx)] : []);
  function spotFor(q){
    if(q.parts.length >= G.MAX_PARTS) return null; const n = q.parts.length, S = G.slot(q.id), keep = TOWARDS(S), r = G.rng(hash(q.slot * 64 + n, 83, 505)), R = 430000 + r() * 70000, e = 1 + r() * 0.25, far = R * e + 260000;
    for(let t = 0; t < 260; t++){
      const a = q.turn + (q.t + t) * 2.399963229728653, ux = cos(a), uz = sin(a); if(keep.some(k=> abs(Math.atan2(sin(a - k), cos(a - k))) < 0.30)) continue; let d = CFAR - 200000; while(d > 2000000 && contCoast(q, q.x + ux * d, q.z + uz * d, 9000) <= 0) d -= 20000; d += 0.44 * R; if(d + R * e + 150000 > CFAR - 220000) continue;
      const x = Math.round((q.x + ux * d) / 1024) * 1024, z = Math.round((q.z + uz * d) / 1024) * 1024; if(q.parcels.some(p=> hypot_(p.x - x, p.z - z) < 640000)) continue; const lean = a + (n & 1 ? 1.2 : 0.35), p = { part: true, cont: q, n, id: q.id + '-N' + (n + 1), x, z, r: R, e, ux: cos(lean), uz: sin(lean), far, kind: q.kind, area: 0, t: q.t + t + 1 };
      const st = 40000, W = far - 60000, dry = []; for(let i = -W; i < W; i += st) for(let b = -W; b < W; b += st) if(contCoast(q, x + i, z + b, 9000) <= 0) dry.push(x + i, z + b); q.parts.push(p); for(let i = 0; i < dry.length; i += 2) if(contCoast(q, dry[i], dry[i + 1], 9000) > 0) p.area += st * st; const ok = p.area > 3.6e11 && contCoast(q, x, z, 9000) > 200000; q.parts.pop(); if(ok) return p;
    } return null;
  }
  const ofCont = (id)=> CONTS.find(q=> q.id === id) || null;
  // where the next piece would come up (for the map), or null: it's as big as it can be
  G.nextPart = function(id){ const q = ofCont(id); if(!q) return null; if(!q.next || q.next.n !== q.parts.length) q.next = spotFor(q) || { n: q.parts.length, none: true }; return q.next.none ? null : q.next; };
  G.extend = function(id, kind){
    const q = ofCont(id), at = q && G.nextPart(id), b = typeof kind === 'string' ? KEYS.indexOf(kind) : kind; if(!at) return null; const p = at; p.kind = b >= 0 && b < 4 ? b : q.kind; q.t = p.t; q.next = null; q.parts.push(p);
    const c = parcel(p.id, 100 + q.slot * 64 + 21 + p.n, p.x / 1024, p.z / 1024, floor(G.rand(q.slot * 64 + p.n, 84, 506) * 64), p.kind, { cont: q.id, part: p.n + 1 }); q.parcels.push(c); G.PARCELS.push(c); sK = NaN; rose(p); return p;
  };
  // ---- links: G.link(id, to) joins a continent to the main land ('main') or to the one next to it, by a bridge of land 2,000 km wide
  const ANCHOR = { W01: [300, -3700], W02: [3450, -3400], W04: [3650, 600], W06: [3600, 2900], W07: [-2050, 3700], W08: [-3650, 2350], W10: [-3650, 1650], W12: [-3500, -3300] };
  // what a place could be joined to, and isn't yet: 'main', and the continents beside it that are there (up: which ids are)
  const joinedTo = (id, to)=> LINKS.find(q=> (q.id === id && q.to === to) || (q.id === to && q.to === id));
  G.linksFor = function(id, up){ const S = G.slot(id); if(!S) return []; return (S.ring === 1 ? ['main'] : []).concat(G.SLOTS.filter(q=> abs(q.gx - S.gx) + abs(q.gz - S.gz) === 1 && up(q.id)).map(q=> q.id)).filter(to=> !joinedTo(id, to)); };
  G.linkLine = function(id, to){ if(to !== 'main' && to < id) [id, to] = [to, id];   // (from whichever side it's asked for: the same bridge)
    const S = G.slot(id), T = to === 'main' ? null : G.slot(to); if(!S || (to === 'main' ? S.ring !== 1 : !T || abs(S.gx - T.gx) + abs(S.gz - T.gz) !== 1)) return null; const b = T ? [T.x, T.z] : ANCHOR[id].map(v=> v * 1000), l = hypot_(b[0] - S.x, b[1] - S.z), ux = (b[0] - S.x) / l, uz = (b[1] - S.z) / l, in_ = 1900000; return { ax: S.x + ux * in_, az: S.z + uz * in_, ux, uz, len: l - in_ - (T ? in_ : 0) }; };
  G.link = function(id, to){
    if(!ofCont(id) || (to !== 'main' && !ofCont(to))) return null; const old = joinedTo(id, to); if(old) return old; const L = G.linkLine(id, to); if(!L) return null; const q = Object.assign(L, { link: true, id, to, x: L.ax + L.ux * L.len / 2, z: L.az + L.uz * L.len / 2, area: 0 }); q.far = L.len / 2 * max(abs(L.ux), abs(L.uz)) + 2100000;
    const st = 60000, dry = []; for(let t = 0; t < q.len; t += st) for(let b = -2300000; b < 2300000; b += st){ const x = q.ax + q.ux * t - q.uz * b, z = q.az + q.uz * t + q.ux * b; if(G.coast(x, z, 9000) <= 0) dry.push(x, z); } LINKS.push(q); LINKS.sort((a, b)=> a.ax - b.ax || a.az - b.az || a.ux - b.ux || a.uz - b.uz);   /* (where two meet, it matters which is first) */ for(let i = 0; i < dry.length; i += 2) if(G.coast(dry[i], dry[i + 1], 9000) > 0) q.area += st * st; rose(q); return q;
  };
  // the continent a spot is on, or null (its owner's, a parcel's, or wild: any dry spot)
  G.contOf = (x, z)=>{ const q = contAt(x, z); return q && G.coast(x, z) > 0 ? q : null; };
  // the box round all the land there is: [x0, z0, x1, z1]
  G.bounds = ()=> CONTS.reduce((b, q)=> [min(b[0], q.x - 5500000), min(b[1], q.z - 5500000), max(b[2], q.x + 5500000), max(b[3], q.z + 5500000)], [-ledge, -ledge, ledge, ledge]);
  // the new piece a spot is on, or null
  G.landOf = function(x, z){ let b = null, bv = 0; if(LANDS.length) for(const q of landsAt(x, z)){ const v = inLand(q, x, z); if(v > bv){ bv = v; b = q; } } return b && G.coast(x, z) > 0 ? b : null; };
  // is a square (corner x, z; side w) near enough to piece (or continent, or link) q to have changed when it rose?
  G.touches = (q, x, z, w)=>{ const T = q.far + 5000; return x < q.x + T && x + w > q.x - T && z < q.z + T && z + w > q.z - T; };

  // ================================================================== the map
  const PAL = { desert: [206, 160, 104], alpine: [128, 134, 126], emerald: [62, 104, 58], golden: [138, 154, 88], sand: [226, 206, 156], snow: [240, 246, 250], deep: [8, 38, 72], shelf: [36, 132, 150] };
  G.mapColor = function(x, z, step, out){
    const s = G.coast(x, z, step); if(s < 0){ const t = sm(0, max(60000, step * 6), -s); for(let c = 0; c < 3; c++) out[c] = lerp(PAL.shelf[c], PAL.deep[c], Math.pow(t, 0.55)); return out; }
    G.climate(x, z, s, c4); const st = max(step * (step > 4000 ? 2.2 : 1), 24), h = G.elev(x, z, st), hx = G.elev(x + st, z, st), hz = G.elev(x, z + st, st), k = 1.5 / Math.pow(st, 0.86), sh = clamp(1 + ((h - hx) + (h - hz)) * k * 0.55, 0.45, 1.5), sn = (step > 6000 ? 0.62 * sm(-0.25, 0.35, N(x, z, step * 5, 171) + N(x, z, 170000, 103) * 0.4) : sm(1900, 2700, h)) * c4[1], m = G.metro(x, z) * (z > C.z0 && x > C.x0 && x < C.x1 ? 1 : 0);
    const B = BIOS.length ? bioAt(x, z) : null, bw = B ? B.w : 0, bb = B && B.b; let gl = 0, cl = 0, st_ = 0; if(bw > 0){ const f = bb.sty.fx; cl = sm(-0.05, 0.35, N(x, z, max(step * 7, 9000), 172) + (1 - sh) * 0.9); gl = min(1, f[0] + f[1]) * (step > 900 ? sm(0.05, 0.012, abs(N(x, z, step * 9, 173))) * 0.8 : river(bb.style, x, z)); st_ = f[2] * (1 - cl * 0.6); }
    for(let c = 0; c < 3; c++){ let v = PAL.desert[c] * c4[0] + PAL.alpine[c] * c4[1] + PAL.emerald[c] * c4[2] + PAL.golden[c] * c4[3]; v = lerp(v, PAL.snow[c], sn); if(bw > 0){ let u = lerp(bb.map[0][c], bb.map[1][c], cl); u = lerp(u, 244, st_ * 0.75); v = lerp(v, lerp(u, bb.map[2][c], gl), bw); } v = lerp(v, PAL.sand[c], sm(1.1, 0.4, s / max(45, step * 0.7))); v = lerp(v, 150, m * 0.8); out[c] = v * lerp(sh, 1, m); } return out;
  };
  return G;
});
