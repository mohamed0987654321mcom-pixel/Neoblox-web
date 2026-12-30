// The Neoblox continent (public/rbx/lobby-avenue-gen.js): is it really one land, bigger than Asia, that
// you can walk, drive and land on everywhere it says you can? Run: npm test
const assert = require('node:assert/strict');
const path = require('path');
const { VEHICLES } = require('../vehicles');
const FILE = path.join(__dirname, '..', 'public', 'rbx', 'lobby-avenue-gen.js'), G = require(FILE);
let passed = 0; const check = (name, fn)=>{ const said = fn(); passed++; console.log('  ✓', name + (said ? ' — ' + said : '')); };

check('9,000 × 9,000 km, one unbroken land bigger than Asia', ()=>{
  assert.equal(G.SIZE, 9000000); const st = 9000, n = 1020, L = new Uint8Array(n * n); let land = 0;
  for(let j = 0; j < n; j++) for(let i = 0; i < n; i++) if(G.coast((i - n / 2 + 0.5) * st, (j - n / 2 + 0.5) * st) > 0){ L[j * n + i] = 1; land++; }
  for(let i = 0; i < n; i++) assert.ok(!L[i] && !L[(n - 1) * n + i] && !L[i * n] && !L[i * n + n - 1], 'sea all round, before the edge of the world (4,590 km out)');
  // pour paint on Lobby Avenue: it has to reach every dry square on the map
  const at = (x, z)=> Math.floor(z / st + n / 2) * n + Math.floor(x / st + n / 2), q = [at(5000, -9000)]; assert.equal(L[q[0]], 1); L[q[0]] = 2; let got = 0;
  while(q.length){ const p = q.pop(), i = p % n, j = (p / n) | 0; got++; if(i && L[p - 1] === 1){ L[p - 1] = 2; q.push(p - 1); } if(i < n - 1 && L[p + 1] === 1){ L[p + 1] = 2; q.push(p + 1); } if(j && L[p - n] === 1){ L[p - n] = 2; q.push(p - n); } if(j < n - 1 && L[p + n] === 1){ L[p + n] = 2; q.push(p + n); } }
  assert.equal(got, land, 'islands'); const km2 = land * st * st / 1e6; assert.ok(km2 > 44600000, 'only ' + km2); return (km2 / 1e6).toFixed(1) + ' million km² (Asia: 44.6)';
});
check('the same place is the same every time, on any computer', ()=>{
  const pts = [[0, 0], [1234567.5, -2345678.25], [-3050000, -2050000], [2860000, 820000], [-980000, 2350000]], a = pts.map(p=> [G.elev(p[0], p[1], 2), G.coast(p[0], p[1]), G.biome(p[0], p[1]).name]);
  delete require.cache[FILE]; const H = require(FILE); assert.notEqual(H, G); for(let i = 0; i < 3000; i++) H.height(i * 911, i * -733);   // (whatever was looked at before)
  assert.deepEqual(pts.map(p=> [H.elev(p[0], p[1], 2), H.coast(p[0], p[1]), H.biome(p[0], p[1]).name]), a);
});
check('five kinds of country, and mountains of more than 4,500 m', ()=>{
  const seen = {}; let hi = 0; const r = G.rng(5); for(let i = 0; i < 40000; i++){ const x = (r() - 0.5) * 8.6e6, z = (r() - 0.5) * 8.6e6; if(G.coast(x, z) < 0) continue; if(i < 8000) seen[G.biome(x, z).name] = 1; const h = G.elev(x, z, 30); assert.ok(Number.isFinite(h)); if(h > hi) hi = h; }
  seen[G.biome(12000, 0).name] = 1; assert.ok(Object.keys(seen).length >= 5, Object.keys(seen).join()); assert.ok(hi > 4500 && hi < 9000, 'highest ' + hi); return Object.keys(seen).join(', ') + '; highest seen ' + Math.round(hi) + ' m';
});
check('Lobby Avenue is flat and dry for as many games as there will ever be', ()=>{
  const C = G.CITY; for(let x = C.x0 + 50; x < C.x1; x += 97) for(const z of [-600, -300, -64, 0, 20, 55]){ assert.ok(G.coast(x, z) > 20, x + ',' + z + ' is wet'); assert.ok(Math.abs(G.height(x, z) - G.TOP) < 0.6, x + ',' + z + ': ' + G.height(x, z)); }
});
check('nine airfields: level runways, long enough, on dry land', ()=>{
  assert.equal(G.AIRFIELDS.length, 9); assert.equal(G.AIRFIELDS.filter(f=> f.big).length, 1); assert.equal(new Set(G.AIRFIELDS.map(f=> f.code)).size, 9);
  for(const f of G.AIRFIELDS){ assert.ok(f.len >= 3000); for(let a = -f.len / 2; a <= f.len / 2; a += 25) for(const b of [-25, 0, 25]){ const p = G.toWorld(f, a, b), h = G.height(p.x, p.z); assert.ok(G.coast(p.x, p.z) > 20, f.name + ' is in the sea'); assert.ok(Math.abs(h - f.y) < 0.4, f.name + ' at ' + a + ': ' + h + ' vs ' + f.y); }
    const q = G.toLocal(f, G.toWorld(f, 321, -45).x, G.toWorld(f, 321, -45).z); assert.ok(Math.abs(q.a - 321) < 1e-6 && Math.abs(q.b + 45) < 1e-6); assert.equal(G.nearestAirfield(f.x + 900, f.z).f, f); }
});
check('highways reach every airfield without getting wet or steep', ()=>{
  const R = G.RD, near = new Map(); let worst = 0; for(let i = 0; i < R.x.length; i++){ assert.ok(G.coast(R.x[i], R.z[i]) > 30, 'a road in the sea at ' + R.x[i] + ',' + R.z[i]); G.AIRFIELDS.forEach(f=>{ const d = Math.hypot(R.x[i] - f.x, R.z[i] - f.z); if(d < (near.get(f.key) || 1e9)) near.set(f.key, d); });
    if(i && R.r[i] === R.r[i - 1]){ const d = Math.hypot(R.x[i] - R.x[i - 1], R.z[i] - R.z[i - 1]); worst = Math.max(worst, Math.abs(G.lowland(R.x[i], R.z[i]) - G.lowland(R.x[i - 1], R.z[i - 1])) / d); } }
  assert.ok(worst < 0.08, 'grade ' + worst); G.AIRFIELDS.forEach(f=> assert.ok(near.get(f.key) < 3500, f.name + ': nearest road ' + near.get(f.key))); return Math.round(G.ROUTES.reduce((s, r)=> s + r.len, 0) / 1000).toLocaleString('en') + ' km of them, at most ' + (worst * 100).toFixed(1) + '% steep';
});
check('the ground has no holes or cliffs between its squares', ()=>{
  const r = G.rng(9); for(let i = 0; i < 400; i++){ const x = (r() - 0.5) * 7e6, z = (r() - 0.5) * 7e6, X = Math.floor(x / G.TILE) * G.TILE; if(G.coast(x, z) < 200) continue; const a = G.height(X - 0.001, z), b = G.height(X + 0.001, z); assert.ok(Math.abs(a - b) < 0.05, 'a step of ' + (a - b)); }
});
check('the edge of the world is inside what the server allows', ()=>{ assert.ok(G.HALF <= 4600000 && G.EDGE <= 4600000); assert.deepEqual(Object.keys(VEHICLES), ['p1', 'nb200', 'x9', 'm2', 'm30', 'gt', 'spyder', 'suv', 'nn-lexus', 'nn-gt4', 'nn-f40', 'nn-svj', 'nn-mclaren']); });
// ---- the ground as it's drawn: made by the very code the browser runs
const fs = require('fs'), vm = require('vm'), PUB = path.join(__dirname, '..', 'public'), src = (f)=> fs.readFileSync(path.join(PUB, f), 'utf8');
check('every piece of ground faces up, at every level of detail, wherever the floating origin is', ()=>{
  const self = { NeoAvenueGen: G, location: {}, postMessage(){} }, ctx = vm.createContext({ self, importScripts(){}, Math, Float32Array, Float64Array, Int8Array, Uint8Array, Uint16Array, Int32Array, Uint8ClampedArray, NODE: null }); vm.runInContext(src('rbx/lobby-avenue-worker.js') + '\nNODE = node;', ctx);
  const av = src('rbx/lobby-avenue.js'), at = av.indexOf('function tileIndex(){'), body = av.slice(at, av.indexOf('\n', at)); const IDX = vm.runInNewContext('const NV = 33; let IDX = null; ' + body + ' tileIndex();'); const inner = 32 * 32 * 6; let n = 0, flat = 0;
  const spots = [[90 * 1024 + 9000, -425 * 1024 + 7000], [-1361 * 1024 + 6000, 192 * 1024], [-700000, 300000], [12000, -8000], [-763 * 1024, -560 * 1024 + 12000], [2100000, -400000]];
  for(let l = 0; l <= 14; l++) for(const [X, Z] of spots){ const S = 64 * Math.pow(2, l), i = Math.floor(X / S), k = Math.floor(Z / S), t = ctx.NODE(l, i, k), ox = Math.round(X / 1024) * 1024, oz = Math.round(Z / 1024) * 1024, P = (q)=> [Math.fround(i * S - ox + t.pos[q * 3]), t.pos[q * 3 + 1], Math.fround(k * S - oz + t.pos[q * 3 + 2])];
    for(let q = 0; q < inner; q += 3){ const a = P(IDX[q]), b = P(IDX[q + 1]), c = P(IDX[q + 2]), ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]); assert.ok(ny > 0, 'a triangle of level ' + l + ' faces down'); n++; } for(let q = 0; q < 33 * 33; q++) if(t.nrm[q * 4 + 1] <= 0) flat++; } assert.equal(flat, 0, 'a corner whose light comes from below'); return n.toLocaleString('en') + ' triangles, levels 0 to 14';
});
check('nowhere is a flat green plain to the horizon: ranges of 800 to 4,000 m stand on it', ()=>{
  const r = G.rng(21); let seen = 0, all = 0, top = 0; while(all < 120){ const x = (r() - 0.5) * 7e6, z = (r() - 0.5) * 7e6; if(G.coast(x, z) < 60000) continue; all++; const h = G.elev(x, z, 60); let m = 0; for(let a = 0; a < 40; a++) for(let d = 6000; d <= 54000; d += 3000){ const X = x + Math.cos(a / 40 * 6.283) * d, Z = z + Math.sin(a / 40 * 6.283) * d; if(G.coast(X, Z) > 0) m = Math.max(m, G.elev(X, Z, 120) - h); } if(m > 700) seen++; top = Math.max(top, m); } assert.ok(seen > all * 0.9, 'a range in sight from only ' + seen + ' of ' + all + ' spots'); assert.ok(top < 6500);
  let lo = 1e9, hi = 0; for(const p of G.PARCELS){ let m = 0; for(let a = 0; a < 60; a++) for(let d = 4000; d <= 21000; d += 1000){ const X = p.x + Math.cos(a / 60 * 6.283) * d, Z = p.z + Math.sin(a / 60 * 6.283) * d; m = Math.max(m, G.elev(X, Z, 60) - p.site.y); } lo = Math.min(lo, m); hi = Math.max(hi, m); } assert.ok(lo > 750, 'a capital whose hills are only ' + Math.round(lo) + ' m'); return seen + ' of ' + all + ' spots see one; round the capitals they\'re ' + Math.round(lo) + ' to ' + Math.round(hi) + ' m high';
});
check('trees are full-grown: 8 to 18 m (redwoods more), and there are plenty of them', ()=>{
  const H = [9.3, 12.2, 30, 8.4], n = [0, 0, 0, 0], sum = [0, 0, 0, 0]; let small = 0, big = 0; const r = G.rng(5); for(let q = 0; q < 700; q++){ const x = (r() - 0.5) * 6e6, z = (r() - 0.5) * 6e6; if(G.coast(x, z) < 200) continue; const D = G.decor(Math.floor(x / G.DECOR), Math.floor(z / G.DECOR), 1); for(let i = 0; i < D.length; i += 6){ const k = D[i + 5]; if(k > 3) continue; const h = H[k] * D[i + 3]; n[k]++; sum[k] += h; if(h < 7.5) small++; if(k !== 2 && h > 21) big++; } } assert.equal(small, 0, small + ' little ones'); assert.equal(big, 0); return ['palms', 'spruces', 'redwoods', 'broadleaves'].map((t, k)=> n[k] + ' ' + t + ' of ' + (sum[k] / Math.max(1, n[k])).toFixed(0) + ' m').join(', ');
});
check('every file of the countries\' games is in the page and in the offline copy', ()=>{
  const page = src('index.html'), sw = src('sw.js'), shell = /const SHELL_ASSETS = \[([^\]]*)\]/.exec(sw)[1]; let last = 0; for(const f of ['rbx/lobby-countries.js', 'rbx/lobby-country-games.js', 'rbx/lobby-country-race.js', 'rbx/lobby-country-war.js']){ const i = page.indexOf('<script src="' + f + '">'); assert.ok(i > last, f + ' is missing from the page, or in the wrong order'); last = i; assert.ok(shell.includes("'/" + f + "'"), f + ' is missing from sw.js'); assert.ok(fs.existsSync(path.join(PUB, f))); } assert.ok(page.includes('href="rbx/lobby-country-games.css"') && shell.includes("'/rbx/lobby-country-games.css'")); assert.match(sw, /neoblox-v(49|[5-9]\d|\d{3})/);
  for(const f of ['games', 'race', 'war']){ const t = src('rbx/lobby-country-' + f + '.js'); assert.ok(!/outputColorSpace|^\s*(import|export)\s|https?:\/\//m.test(t), f + ' uses something this project doesn\'t'); } const c = src('rbx/lobby-countries.js'); assert.ok(!/KeyP|enterPortalNow|NeoRace\.open|NeoTB\.open/.test(c), 'a country still opens its game somewhere else');
});
// ---- the more games there are, the bigger it gets
check('every published game brings land bigger than the UAE, and what was there stays as it was', ()=>{
  const spots = []; const r = G.rng(11); while(spots.length < 400){ const x = (r() - 0.5) * 6e6, z = (r() - 0.5) * 6e6; spots.push([x, z, G.elev(x, z, 30)]); } const city = [[0, 0], [5000, 20], [-2560, 430]].map(p=> G.height(p[0], p[1])), a0 = G.area();
  const L = G.grow(1).concat(G.grow(6), G.grow(40)); assert.equal(L.length, 40); assert.equal(G.LANDS.length, 40); assert.equal(G.grow(12).length, 0, 'it never shrinks'); assert.equal(G.AIRFIELDS.length, 49);
  L.forEach((q, i)=>{ assert.equal(q.n, i); assert.ok(q.area > 83600e6, 'game ' + (i + 1) + ' only brought ' + q.area / 1e6 + ' km²'); }); assert.ok(G.area() > a0 + 40 * 83600e6);
  const same = spots.filter(p=> G.elev(p[0], p[1], 30) === p[2]).length; assert.ok(same > 396, 'inland, only ' + same + ' of 400 spots are as they were'); assert.deepEqual([[0, 0], [5000, 20], [-2560, 430]].map(p=> G.height(p[0], p[1])), city);
  return (a0 / 1e12).toFixed(1) + ' → ' + (G.area() / 1e12).toFixed(1) + ' million km² with 40 games';
});
check('it\'s the same new land on every computer, whenever they joined', ()=>{
  delete require.cache[FILE]; const H = require(FILE); H.grow(40); const s = (g)=> g.LANDS.map(q=> [q.x, q.z, q.r, q.kind, q.area, q.f.y, q.f.hdg]); assert.deepEqual(s(H), s(G)); assert.equal(H.EDGE, G.EDGE); for(const q of G.LANDS) assert.equal(H.elev(q.x + 90000, q.z - 30000, 8), G.elev(q.x + 90000, q.z - 30000, 8));
});
check('still one land, however many games: 40, 120 and 300', ()=>{
  const said = []; for(const n of [40, 120, 300]){ G.grow(n); const st = 12000, w = Math.ceil(G.EDGE * 2 / st) + 4, L = new Uint8Array(w * w); let land = 0; for(let j = 0; j < w; j++) for(let i = 0; i < w; i++) if(G.coast((i - w / 2 + 0.5) * st, (j - w / 2 + 0.5) * st) > 0){ L[j * w + i] = 1; land++; }
    for(let i = 0; i < w; i++) assert.ok(!L[i] && !L[(w - 1) * w + i] && !L[i * w] && !L[i * w + w - 1], 'sea all round'); const q = [Math.floor(-9000 / st + w / 2) * w + Math.floor(5000 / st + w / 2)]; assert.equal(L[q[0]], 1); L[q[0]] = 2; let got = 0; while(q.length){ const p = q.pop(); got++; for(const d of [1, -1, w, -w]) if(L[p + d] === 1){ L[p + d] = 2; q.push(p + d); } }
    assert.ok(land - got <= 2, n + ' games: ' + (land - got) + ' squares of islands'); said.push(n + ' games: ' + (land * st * st / 1e12).toFixed(0)); } return said.join(', ') + ' million km²';
});
check('every new airfield is level, dry and inside the world; the roads and the gulf are as they were', ()=>{
  for(const q of G.LANDS){ const f = q.f; for(let a = -f.len / 2; a <= f.len / 2; a += 170) for(const b of [-25, 0, 25]){ const p = G.toWorld(f, a, b); assert.ok(G.coast(p.x, p.z) > 5000, f.name + ' is by the sea'); assert.ok(Math.abs(G.height(p.x, p.z) - f.y) < 0.6, f.name + ': ' + G.height(p.x, p.z) + ' / ' + f.y); } assert.ok(Math.max(Math.abs(q.x), Math.abs(q.z)) + 200000 < G.EDGE); assert.equal(G.nearestAirfield(q.x + 500, q.z).f, f); assert.equal(G.landOf(q.x, q.z), q); }
  const R = G.RD; for(let i = 0; i < R.x.length; i++) assert.ok(G.coast(R.x[i], R.z[i]) > 30, 'a road in the sea'); for(let z = 200000; z < 4300000; z += 100000) assert.ok(G.coast(17000, z) < 0, 'the gulf is blocked at ' + z);
});
// ---- countries
check('country parcels: 75 of them, level, dry, clear of each other and of everything else', ()=>{
  assert.ok(G.PARCELS.length >= 40); const n = {}; G.PARCELS.forEach((p, i)=>{ n[p.biome] = (n[p.biome] || 0) + 1; assert.equal(G.parcel(p.id), p); G.PARCELS.slice(0, i).forEach(q=> assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 880000)); const ax = Math.max(-5400 - p.x, 0, p.x - 45000); assert.ok(Math.hypot(ax, p.z) > 360000, p.id + ' is by Lobby Avenue'); G.AIRFIELDS.forEach(f=> assert.ok(f.country || Math.hypot(f.x - p.x, f.z - p.z) > 100000, p.id + ' and ' + f.name));
    const s = p.site; for(let a = -2200; a <= 2200; a += 220) for(const b of [-250, 0, 200, 420]){ const x = s.x + s.ux * a + s.vx * b, z = s.z + s.uz * a + s.vz * b; assert.ok(G.coast(x, z) > 25000 && Math.abs(G.height(x, z) - s.y) < 0.6, p.id + ' runway'); } for(let a = -540; a <= 540; a += 180) for(let b = -540; b <= 540; b += 180) assert.ok(Math.abs(G.height(p.x + s.ux * a + s.vx * b, p.z + s.uz * a + s.vz * b) - s.y) < 0.6, p.id + ' capital'); });
  assert.deepEqual(Object.keys(n).sort(), ['alpine', 'desert', 'emerald', 'golden']); return JSON.stringify(n);   // (300 games' land has come up by now: none of it touched a parcel)
});
check('borders: 300 km round a capital are always its own, nobody\'s overlap, and Lobby Avenue is free', ()=>{
  const P = G.PARCELS, C = [{ id: P[0].id, tier: 3 }, { id: P[1].id, tier: 1 }, { id: P[5].id, tier: 2 }, { id: P[12].id, tier: 3 }, { id: P[30].id, tier: 1 }]; for(const c of C){ const p = G.parcel(c.id); for(let a = 0; a < 6.28; a += 0.2) assert.equal(G.countryAt(C, p.x + Math.cos(a) * 299000, p.z + Math.sin(a) * 299000), c); }
  const lone = [{ id: P[40].id, tier: 2 }], q = G.parcel(P[40].id); assert.equal(G.countryAt(lone, q.x + 799000, q.z), lone[0]); assert.equal(G.countryAt(lone, q.x + 801000, q.z), null); for(let x = -5000; x < 45000; x += 5000) assert.equal(G.countryAt(C, x, 0), null); assert.equal(G.countryAt([], 1e6, 1e6), null);
});
check('claiming a country never moves the land games brought', ()=>{
  delete require.cache[FILE]; const H = require(FILE); H.PARCELS.slice(0, 20).forEach((p, i)=> H.setCountry(p.id, i % 3 + 1, 'X')); H.grow(120); G.LANDS.slice(0, 120).forEach((q, i)=> assert.deepEqual([H.LANDS[i].x, H.LANDS[i].z, H.LANDS[i].f.y], [q.x, q.z, q.f.y])); const f = H.airfield('c' + H.PARCELS[2].id); assert.ok(f.dual && f.len === 4000); H.setCountry(H.PARCELS[0].id, 2, 'Y'); assert.equal(H.AIRFIELDS.filter(f=> f.country === H.PARCELS[0].id).length, 1); assert.equal(H.airfield('c' + H.PARCELS[0].id).name, 'Y');
});
// ---- continents somebody bought
check('continents: twelve places in the sea; each one land about the size of Australia, mostly what was picked', ()=>{
  delete require.cache[FILE]; const H = require(FILE), said = []; assert.equal(H.SLOTS.length, 12); H.grow(30); for(const q of H.SLOTS) assert.ok(H.coast(q.x, q.z) < -1e6, q.id + ' isn\'t sea yet'); const spots = []; const r = H.rng(5); while(spots.length < 300){ const x = (r() - 0.5) * 9.4e6, z = (r() - 0.5) * 9.4e6; spots.push([x, z, H.elev(x, z, 30)]); }
  H.SLOTS.forEach((s, i)=>{ const q = H.raise(i, i % 4); assert.equal(H.raise(s.id, 2), q, 'it stays what it is'); const st = 14000, n = Math.ceil(H.CFAR * 2 / st), L = new Uint8Array(n * n), c = [0, 0, 0, 0], o = [0, 0, 0, 0]; let land = 0, first = -1; for(let k = 0; k < n; k++) for(let a = 0; a < n; a++){ const x = q.x - H.CFAR + (a + 0.5) * st, z = q.z - H.CFAR + (k + 0.5) * st, e = H.contAt(x, z) === q ? H.coast(x, z) : -1; if(e <= 0) continue; L[k * n + a] = 1; land++; if(first < 0) first = k * n + a; assert.ok(Math.hypot(x - q.x, z - q.z) < H.CFAR - 40000, 'it reaches its circle'); if((a + k) % 5 === 0){ H.climate(x, z, e, o); for(let w = 0; w < 4; w++) c[w] += o[w]; } }
    let seen = 0; const todo = [first]; L[first] = 0; while(todo.length){ const b = todo.pop(); seen++; for(const d of [b - 1, b + 1, b - n, b + n]) if(L[d]){ L[d] = 0; todo.push(d); } } assert.ok(seen / land > 0.9995, s.id + ': ' + (land - seen) + ' squares broke off'); const km = land * st * st / 1e12; assert.ok(km > 6 && km < 8.2, s.id + ' is ' + km); assert.ok(Math.abs(q.area / 1e12 - km) < 0.15); const T = c.reduce((a, b)=> a + b); assert.ok(c[q.kind] / T > 0.55, s.id + ' is only ' + c[q.kind] / T + ' of its kind'); said.push(km.toFixed(1)); });
  for(const [x, z, h] of spots) assert.equal(H.elev(x, z, 30), h, 'the main land didn\'t move'); assert.ok(H.EDGE < 11e6); assert.deepEqual(H.LANDS.map(q=> [q.x, q.z]), G.LANDS.slice(0, 30).map(q=> [q.x, q.z])); return said.join(' ') + ' million km²';
});
check('continents: a flat capital in the middle, six level spots round it, and the same whenever it came up', ()=>{
  delete require.cache[FILE]; const A = require(FILE); delete require.cache[FILE]; const B = require(FILE); A.raise(3, 'alpine'); A.raise('W08', 0); A.grow(300); B.grow(300); B.raise(7, 0); B.raise(3, 1); assert.deepEqual(A.LANDS.map(q=> [q.x, q.z, q.f.y]), B.LANDS.map(q=> [q.x, q.z, q.f.y])); for(const q of A.LANDS) for(const c of A.SLOTS) assert.ok(Math.hypot(q.x - c.x, q.z - c.z) > q.far + A.CFAR + 100000, 'New Land ' + q.n + ' by ' + c.id);
  for(const id of ['W04', 'W08']){ const L = A.PARCELS.filter(p=> p.cont === id); assert.equal(L.length, 7); L.forEach((p, i)=>{ const o = B.parcel(p.id); assert.deepEqual([o.x, o.z, o.hdg, o.biome, o.site.y], [p.x, p.z, p.hdg, p.biome, p.site.y]); L.slice(0, i).forEach(q=> assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 610000, p.id + ' and ' + q.id)); const s = p.site; for(let a = -2200; a <= 2200; a += 220) for(const b of [-250, 0, 200, 420]){ const x = s.x + s.ux * a + s.vx * b, z = s.z + s.uz * a + s.vz * b; assert.ok(A.coast(x, z) > 25000 && Math.abs(A.height(x, z) - s.y) < 0.6, p.id + ' runway'); } for(let a = -540; a <= 540; a += 180) for(let b = -540; b <= 540; b += 180) assert.ok(Math.abs(A.height(p.x + s.ux * a + s.vx * b, p.z + s.uz * a + s.vz * b) - s.y) < 0.6, p.id + ' capital'); assert.equal(A.elev(p.x + 7e4, p.z - 9e4, 8), B.elev(p.x + 7e4, p.z - 9e4, 8)); }); }
  // whose is it? The owner's, but for the countries on it; and nobody's border goes over the sea
  const C = [{ id: 'W04', tier: 4 }, { id: 'W04-1', tier: 1 }, { id: 'W04-4', tier: 3 }, { id: 'P42', tier: 3 }], w = A.parcel('W04'); for(const c of C.slice(0, 3)){ const p = A.parcel(c.id); for(let a = 0; a < 6.28; a += 0.2) assert.equal(A.countryAt(C, p.x + Math.cos(a) * 299000, p.z + Math.sin(a) * 299000), c); } let mine = 0, n = 0; const r = A.rng(3); while(n < 3000){ const x = w.x + (r() - 0.5) * 4e6, z = w.z + (r() - 0.5) * 4e6; if(A.contOf(x, z) === null) continue; n++; const c = A.countryAt(C, x, z); assert.ok(c && c.id !== 'P42'); if(c.tier === 4) mine++; } assert.ok(mine / n > 0.4, 'its owner only has ' + mine / n);
  // a country that moved away leaves nothing behind
  A.setCountry('P05', 3, 'Old'); assert.ok(A.airfield('cP05')); A.dropCountry('P05'); assert.equal(A.airfield('cP05'), null); assert.equal(A.parcel('P05').f, null); A.setCountry('P05', 1, 'New'); assert.equal(A.AIRFIELDS.filter(f=> f.country === 'P05').length, 1); return Math.round(mine / n * 100) + '% stays the owner\'s with an Empire and a Territory on it';
});
console.log('\nALL ' + passed + ' CONTINENT CHECKS PASSED');
