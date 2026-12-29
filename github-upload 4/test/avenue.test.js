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
check('the edge of the world is inside what the server allows', ()=>{ assert.ok(G.HALF <= 4600000); assert.deepEqual(Object.keys(VEHICLES), ['p1', 'nb200', 'x9', 'm2', 'm30', 'gt', 'spyder', 'suv']); });
console.log('\nALL ' + passed + ' CONTINENT CHECKS PASSED');
