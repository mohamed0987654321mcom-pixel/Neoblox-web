// rbx/tb-world.js — Thunder Battle's world (NeoTB.World): Thunder Isle in the middle and, all round
// it, whole COUNTRIES — each one its own island with its own land, towns, landmarks, plants and
// colours — joined to Thunder Isle by long bridges (or swim across). Every World Update can add
// more: a country is one entry in COUNTRIES below (where it is, how big, what its land looks like,
// its places to land, what's built there, what grows there). The houses, towers and bridges are
// made of the same build pieces players place (so they can be shot through, harvested and climbed
// the same way). Also: the terrain the game walks on, the sea, the sky, and the map picture.
// The world is made the first time Thunder Battle opens (W.init), the same every time.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {};
  const W = TB.World = {};
  const CELL = W.CELL = 6;        // build grid: 6 wide …
  const LEVEL = W.LEVEL = 4.5;    // … 4.5 tall (an avatar is 2.06)
  const SEA = W.SEA = -0.8;
  const HALF = W.HALF = 960;      // the heightfield covers -HALF..HALF
  const STEP = W.STEP = 3;        // terrain grid spacing
  const N = W.N = Math.round(HALF * 2 / STEP) + 1;
  W.WORLD_R = 900;                // everything happens inside this (the storm starts just outside it)
  W.UPDATE = 2;                   // the World Update number shown in the lobby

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
  const ridge = (x, z)=> 1 - Math.abs(fbm(x, z) * 2 - 1);
  // a wavy coastline round a centre: radius R plus a few bays and headlands
  const coastOf = (R, a1, p1, a2, p2, a3, p3, f1, f2, f3)=> (a)=> R + a1 * Math.sin((f1 || 3) * a + p1) + a2 * Math.sin((f2 || 7) * a + p2) + a3 * Math.sin((f3 || 13) * a + p3);

  // ------------------------------------------------------------------ the countries
  // (positions: Thunder Isle at 0,0 — +x is east, -z is north)
  const COUNTRIES = W.COUNTRIES = [
    {
      id: 'home', name: 'Thunder Isle', flag: '⚡', cx: 0, cz: 0, R: 218,
      coast: coastOf(218, 22, 1.1, 11, 0.4, 6, 2.0),
      pal: { grass: 0x63b347, grass2: 0x4f9a3a, forest: 0x3f7f33, sand: 0xe8d49a, rock: 0x8d8a84, dirt: 0xa88458, town: 0x9bb06a },
      real: { grass: 0x58803a, grass2: 0x6f8f3e, forest: 0x3d5e2a, sand: 0xcdb98a, rock: 0x7b7770, dirt: 0x86694a, town: 0x7f8a5a },
      land(x, z, inside){
        let h = (fbm(x / 70, z / 70) - 0.42) * 9 * smooth(24, 90, inside);                 // rolling hills
        h += Math.max(0, fbm(x / 34 + 40, z / 34 - 20) - 0.55) * 14 * smooth(40, 110, inside); // a few bumps
        const bd = Math.hypot(x + 150, z - 56); h += 10.5 * Math.exp(-(bd * bd) / (2 * 34 * 34)); // Bolt Peak's hill
        return h;
      },
      forest: [{ x: -120, z: -104, r: 75 }],
      pois: [
        { id:'town',   name:'Thunder Town', dx:0,    dz:0,    r:44, y:0, kind:'town' },
        { id:'pines',  name:'Pixel Pines',  dx:-120, dz:-104, r:36, y:0, kind:'cabins' },
        { id:'brick',  name:'Brickton',     dx:116,  dz:-110, r:40, y:0, kind:'brick' },
        { id:'scrap',  name:'Scrap Yard',   dx:126,  dz:100,  r:38, y:0, kind:'scrap' },
        { id:'shores', name:'Sunny Shores', dx:-18,  dz:162,  r:34, y:0, kind:'beach' },
        { id:'bolt',   name:'Bolt Peak',    dx:-150, dz:56,   r:26, y:9, kind:'tower' },
        { id:'ranch',  name:'Lucky Ranch',  dx:42,   dz:-176, r:28, y:0, kind:'ranch' },
      ],
      roads: [[0, 1], [0, 2], [0, 3], [0, 4], [0, 6], [1, 5], [3, 4], [2, 6]],
      nature: { trees: 340, rocks: 90, bushes: 220, kind: (x, z, h, r, c)=> inForest(c, x, z) || r() < 0.45 ? 'pine' : 'round', dens: (x, z, h, c)=> inForest(c, x, z) ? 0.9 : 0.13 + Math.max(0, fbm(x / 40, z / 40) - 0.5) * 1.4 },
      build: buildHome,
    },
    {
      id: 'uae', name: 'Emirates', flag: '🇦🇪', cx: 650, cz: 0, R: 232,
      coast: coastOf(232, 18, 0.3, 14, 2.2, 7, 1.0, 2, 6, 11),
      pal: { grass: 0xdcc088, grass2: 0xe8cf98, forest: 0x7aa04a, sand: 0xf2e0b0, rock: 0xb48d5e, dirt: 0x4f5359, town: 0xd6ccb8 },
      // desert: long dunes, a few rocky ridges
      land(x, z, inside){
        const d = Math.pow(0.5 + 0.5 * Math.sin((x * 0.8 + z * 0.6) / 13 + fbm(x / 60, z / 60) * 6), 2);
        return d * 3.6 * smooth(30, 90, inside) + (fbm(x / 80 + 9, z / 80) - 0.45) * 6 * smooth(30, 100, inside);
      },
      pois: [
        { id:'spire',  name:'Sky Spire',    dx:0,    dz:-20,  r:50, y:0, kind:'city' },
        { id:'palm',   name:'Palm Bay',     dx:-10,  dz:150,  r:36, y:0, kind:'beach' },
        { id:'fort',   name:'Desert Fort',  dx:120,  dz:-95,  r:34, y:0, kind:'fort' },
        { id:'oasis',  name:'Oasis',        dx:115,  dz:90,   r:20, y:-2.4, kind:'oasis' },
        { id:'souk',   name:'Gold Souk',    dx:-110, dz:-115, r:32, y:0, kind:'market' },
        { id:'marina', name:'Marina',       dx:-150, dz:45,   r:30, y:0, kind:'marina' },
      ],
      roads: [[0, 1], [0, 2], [0, 4], [0, 5], [2, 3], [3, 1]],
      nature: { trees: 150, rocks: 30, bushes: 40, kind: ()=> 'palm',
        dens: (x, z, h, c)=>{ const p = nearPoi(c, x, z, ['palm', 'oasis', 'spire', 'marina'], 2.2); return p ? 0.75 : 0.03; } },
      build: buildUAE,
    },
    {
      id: 'japan', name: 'Japan', flag: '🇯🇵', cx: 0, cz: -650, R: 238,
      coast: coastOf(238, 20, 2.0, 12, 0.8, 8, 3.0, 4, 9, 15),
      pal: { grass: 0x6dbb4f, grass2: 0x58a845, forest: 0x3d7a3a, sand: 0xe8d9a8, rock: 0x7d7a78, dirt: 0x9a8264, town: 0xa8a89a, snow: 0xf4f8ff, snowLine: 44 },
      // green hills and a great snow-capped volcano
      land(x, z, inside, c){
        let h = (fbm(x / 60, z / 60) - 0.4) * 12 * smooth(24, 90, inside);
        const fd = Math.hypot(x - (c.cx + 70), z - (c.cz - 75));
        h += 74 * Math.pow(Math.max(0, 1 - fd / 150), 1.6);
        if(fd < 14) h -= (14 - fd) * 0.9;     // the crater
        return h;
      },
      forest: [{ dx: 70, dz: -75, r: 150, min: 6 }],
      pois: [
        { id:'sakura', name:'Sakura Village', dx:-95, dz:55,   r:40, y:0, kind:'village' },
        { id:'temple', name:'Pagoda Temple',  dx:-120, dz:-75, r:30, y:0, kind:'temple' },
        { id:'neon',   name:'Neon City',      dx:80,  dz:95,   r:44, y:0, kind:'city' },
        { id:'fuji',   name:'Mt. Fuji',       dx:70,  dz:-75,  r:20, y:0, kind:'peak', flat:false },
        { id:'onsen',  name:'Onsen Springs',  dx:165, dz:15,   r:22, y:-2.2, kind:'oasis' },
        { id:'harbor', name:'Harbor',         dx:-10, dz:175,  r:30, y:0, kind:'harbor' },
      ],
      roads: [[0, 1], [0, 2], [0, 5], [2, 5], [2, 4]],
      nature: { trees: 360, rocks: 70, bushes: 160,
        kind: (x, z, h, r, c)=> nearPoi(c, x, z, ['sakura', 'temple'], 2.4) ? (r() < 0.75 ? 'sakura' : 'round') : h > 14 ? 'pine' : r() < 0.25 ? 'sakura' : r() < 0.5 ? 'pine' : 'round',
        dens: (x, z, h, c)=> nearPoi(c, x, z, ['sakura', 'temple'], 2.4) ? 0.6 : h > 40 ? 0 : 0.22 + Math.max(0, fbm(x / 40, z / 40) - 0.45) * 1.2 },
      build: buildJapan,
    },
    {
      id: 'egypt', name: 'Egypt', flag: '🇪🇬', cx: -650, cz: 0, R: 230,
      coast: coastOf(230, 16, 1.7, 13, 0.1, 6, 2.6, 3, 8, 12),
      pal: { grass: 0xdcbc82, grass2: 0xd0ad6e, forest: 0x6c9a3c, sand: 0xecd8a2, rock: 0xc49a62, dirt: 0xa98256, town: 0xccb48e },
      // desert with low dunes, cut in two by the Nile; the pyramids rise out of the sand at Giza
      land(x, z, inside){
        return (fbm(x / 50, z / 50) - 0.4) * 4 * smooth(30, 90, inside) + Math.pow(0.5 + 0.5 * Math.sin((x - z * 0.4) / 18), 3) * 1.6 * smooth(40, 90, inside);
      },
      after(x, z, h, c){
        // the Nile: a river right through the island (you can swim it or take a bridge)
        const rd = Math.abs(x - nileX(c, z));
        if(rd < 16) h = SEA - 2 + (h - (SEA - 2)) * smooth(7, 16, rd);
        // the pyramids
        for(const p of PYRAMIDS){ const m = Math.max(Math.abs(x - (c.cx + p.dx)), Math.abs(z - (c.cz + p.dz))); if(m < p.half) h = Math.max(h, p.peak * (1 - m / p.half)); }
        return h;
      },
      tint(x, z, h, col, P, c){
        const rd = Math.abs(x - nileX(c, z));
        if(rd < 45 && h > SEA + 0.1) col.lerp(P.forestC, 0.75 * (1 - smooth(14, 45, rd)));
        for(const p of PYRAMIDS){ const m = Math.max(Math.abs(x - (c.cx + p.dx)), Math.abs(z - (c.cz + p.dz))); if(m < p.half){ col.setHex(0xd9b779); if(((h * 1.3) | 0) % 2) col.multiplyScalar(0.93); } }
      },
      pois: [
        { id:'giza',   name:'Giza Pyramids',   dx:-75, dz:-55,  r:70, y:0, kind:'pyramids' },
        { id:'temple', name:'Sun Temple',      dx:70,  dz:-130, r:32, y:0, kind:'ruins' },
        { id:'market', name:'Cairo Market',    dx:110, dz:45,   r:40, y:0, kind:'market' },
        { id:'nile',   name:'The Nile',        dx:0,   dz:30,   r:12, y:0, kind:'river', flat:false },
        { id:'kings',  name:'Valley of Kings', dx:-110, dz:120, r:30, y:0, kind:'ruins' },
        { id:'port',   name:'Port Said',       dx:-60, dz:170,  r:26, y:0, kind:'village' },
      ],
      roads: [[0, 4], [2, 1], [4, 5]],
      nature: { trees: 150, rocks: 40, bushes: 60, kind: ()=> 'palm',
        dens: (x, z, h, c)=>{ const rd = Math.abs(x - nileX(c, z)); return rd < 40 ? 0.7 : 0.025; } },
      build: buildEgypt,
    },
    {
      id: 'norway', name: 'Norway', flag: '🇳🇴', cx: 0, cz: 650, R: 232,
      coast: coastOf(232, 30, 0.6, 22, 1.9, 12, 0.2, 5, 9, 17),
      pal: { grass: 0x5d8c4a, grass2: 0x4c7a3e, forest: 0x2f5a34, sand: 0xcfc6a8, rock: 0x6f7378, dirt: 0x8a7a66, town: 0x8f9a86, snow: 0xf2f6fb, snowLine: 15 },
      // mountains with snow on top, deep inlets on the coast
      land(x, z, inside){
        return Math.pow(ridge(x / 90, z / 90), 2.2) * 40 * smooth(40, 120, inside) + (fbm(x / 40, z / 40) - 0.4) * 6 * smooth(20, 70, inside);
      },
      pois: [
        { id:'viking', name:'Viking Village',   dx:-80, dz:-40, r:38, y:0, kind:'village' },
        { id:'fjord',  name:'Fjord Harbor',     dx:115, dz:55,  r:32, y:0, kind:'harbor' },
        { id:'lodge',  name:'Ski Lodge',        dx:35,  dz:105, r:28, y:18, kind:'lodge' },
        { id:'light',  name:'Lighthouse Point', dx:-160, dz:115, r:22, y:0, kind:'lighthouse' },
        { id:'gate',   name:'Bridge Gate',      dx:0,   dz:-165, r:26, y:0, kind:'village' },
      ],
      roads: [[0, 4], [0, 3], [4, 1], [1, 2]],
      nature: { trees: 420, rocks: 110, bushes: 120, kind: (x, z, h, r)=> r() < 0.85 ? 'snowpine' : 'round',
        dens: (x, z, h)=> h > 26 ? 0.05 : 0.35 + Math.max(0, fbm(x / 40, z / 40) - 0.45) * 1.3 },
      build: buildNorway,
    },
  ];
  const PYRAMIDS = [{ dx: -75, dz: -55, half: 46, peak: 44 }, { dx: -20, dz: -95, half: 30, peak: 29 }, { dx: -118, dz: -15, half: 22, peak: 21 }];
  const nileX = (c, z)=> c.cx + 4 + 28 * Math.sin((z - c.cz) / 80);
  const byId = (c, id)=> c.pois.find(p=> p.id === id);
  function nearPoi(c, x, z, ids, k){ for(const id of ids){ const p = byId(c, id); if(p && Math.hypot(x - p.x, z - p.z) < p.r * (k || 1.5)) return p; } return null; }
  function inForest(c, x, z){ return (c.forest || []).some(f=> Math.hypot(x - (c.cx + (f.dx != null ? f.dx : f.x - c.cx)), z - (c.cz + (f.dz != null ? f.dz : f.z - c.cz))) < f.r * 0.93); }

  // ------------------------------------------------------------------ the ground
  const POIS = W.POIS = [];
  // the country a point belongs to (or is nearest the coast of), and how far inside its coast it is
  function islandAt(x, z){
    let best = null, bi = -1e9;
    for(const c of COUNTRIES){
      const dx = x - c.cx, dz = z - c.cz, d = Math.hypot(dx, dz);
      if(d > c.R + 150) continue;
      const ins = c.coast(Math.atan2(dz, dx)) - d;
      if(ins > bi){ bi = ins; best = c; }
    }
    return best ? { c: best, inside: bi } : null;
  }
  W.countryAt = (x, z)=>{ const r = islandAt(x, z); return r && r.inside > -40 ? r.c : null; };
  W.inside = (x, z)=>{ const r = islandAt(x, z); return r ? r.inside : -1e9; };
  W.coastR = (a)=> COUNTRIES[0].coast(a);   // (Thunder Isle's coast — older code asks for it)
  function rawHeight(x, z){
    const r = islandAt(x, z);
    if(!r) return -7;
    const c = r.c, inside = r.inside;
    let h;
    if(inside < 0) h = Math.max(-7, -1.2 + inside * 0.09);
    else {
      h = -1.2 + smooth(0, 34, inside) * 2.2 + c.land(x, z, inside, c);
      for(const p of c.pois){
        if(p.flat === false) continue;
        const d = Math.hypot(x - p.x, z - p.z), w = 1 - smooth(p.r * 0.8, p.r * 1.35, d);
        if(w > 0) h = h + (p.y - h) * w;
      }
    }
    if(c.after && inside > -20) h = c.after(x, z, h, c);
    return h;
  }
  let H = null;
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
  // a random spot on land anywhere in the world (or in one country)
  W.randomLand = function(r, c){
    for(let n = 0; n < 200; n++){
      const cc = c || COUNTRIES[(r() * COUNTRIES.length) | 0];
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * cc.R * 0.92, x = cc.cx + Math.cos(a) * d, z = cc.cz + Math.sin(a) * d;
      if(W.height(x, z) > SEA + 0.6) return { x, z, c: cc };
    }
    return { x: 0, z: 0, c: COUNTRIES[0] };
  };

  // ------------------------------------------------------------------ what's on the islands (seeded, same every match)
  let R = null;
  const pieces = W.pieces = [];      // houses, towers, bridges: { t, i, j, k, axis|dir, mat }
  const chestSpots = W.chestSpots = [];
  const lootSpots = W.lootSpots = [];
  const ammoSpots = W.ammoSpots = [];
  const trees = W.trees = [];        // { x, z, y, kind, s, cid }
  const rocks = W.rocks = [];        // { x, z, y, s, cid }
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
  const P_ = (c, id)=> byId(c, id);
  // a walled yard: walls all round (a gate in the middle of one side), `levels` high
  function yard(i0, k0, w, d, levels, mat, gate){
    gate = gate == null ? 2 : gate;
    for(let f = 0; f < levels; f++){
      for(let i = i0; i < i0 + w; i++){
        const mid = i === i0 + ((w - 1) >> 1);
        pieces.push({ t: f === 0 && mid && gate === 0 ? 'door' : 'window', i, j: f, k: k0, axis: 'x', mat });
        pieces.push({ t: f === 0 && mid && gate === 2 ? 'door' : 'wall', i, j: f, k: k0 + d, axis: 'x', mat });
      }
      for(let k = k0; k < k0 + d; k++){
        const mid = k === k0 + ((d - 1) >> 1);
        pieces.push({ t: f === 0 && mid && gate === 3 ? 'door' : 'wall', i: i0, j: f, k, axis: 'z', mat });
        pieces.push({ t: f === 0 && mid && gate === 1 ? 'door' : 'window', i: i0 + w, j: f, k, axis: 'z', mat });
      }
    }
  }
  // a pagoda: a tall core you climb inside, with wide eaves sticking out at every storey
  function pagoda(i0, k0, levels, mat, eave){
    tower(i0, k0, levels, mat);
    for(let f = 1; f <= levels; f++) for(let i = i0 - 1; i <= i0 + 1; i++) for(let k = k0 - 1; k <= k0 + 2; k++){
      if(i === i0 && (k === k0 || k === k0 + 1)) continue;
      pieces.push({ t: f === levels ? 'cone' : 'floor', i, j: f, k, mat: eave });
    }
  }
  // shipping containers: 1x2 metal boxes, open at one end, a bit of loot inside
  function containers(ci, ck, list){
    list.forEach(([di, dk])=>{
      const i = ci + di, k = ck + dk;
      pieces.push({ t:'wall', i, j:0, k, axis:'z', mat:'metal' }, { t:'wall', i:i + 1, j:0, k, axis:'z', mat:'metal' },
        { t:'wall', i, j:0, k:k + 1, axis:'z', mat:'metal' }, { t:'wall', i:i + 1, j:0, k:k + 1, axis:'z', mat:'metal' },
        { t:'wall', i, j:0, k:k + 2, axis:'x', mat:'metal' }, { t:'floor', i, j:1, k, mat:'metal' }, { t:'floor', i, j:1, k:k + 1, mat:'metal' });
      lootSpots.push({ x:(i + 0.5) * CELL, y:0.15, z:(k + 1.4) * CELL });
      blocked.push([i * CELL - 1, k * CELL - 1, (i + 1) * CELL + 1, (k + 2) * CELL + 1]);
    });
  }
  // lone houses out in the wild, on whatever level the ground is
  function scatter(c, list){
    list.forEach(([dx, dz], n)=>{
      const x = c.cx + dx, z = c.cz + dz, h = W.height(x, z);
      if(h < 0.3 || h > 30) return;
      lifted(Math.max(0, Math.round(h / LEVEL)), ()=> house(cellOf(x), cellOf(z), n % 3 ? 1 : 2, 2, n % 2 ? 2 : 1, ['wood', 'brick', 'metal'][n % 3], { flat: n % 4 === 0 }));
    });
  }
  const cars2 = (P, n, colors, spread)=>{ const r = rng(Math.round(P.x * 7 + P.z * 13)); for(let k = 0; k < 40 && n > 0; k++){ const a = r() * Math.PI * 2, d = (spread || 16) + r() * 22; const before = cars.length; car(P.x + Math.cos(a) * d, P.z + Math.sin(a) * d, r() * 6.28, colors[k % colors.length]); if(cars.length > before) n--; } };

  // ---------------------------------------------------------------- ⚡ Thunder Isle
  function buildHome(c){
    // Thunder Town: houses round a square with a tall clock tower
    (function(){
      const P = P_(c, 'town'), ci = cellOf(P.x), ck = cellOf(P.z);
      tower(ci - 1, ck - 1, 5, 'brick');
      [[-5, -5, 2, 2, 2, 'wood'], [3, -5, 2, 3, 2, 'brick'], [-5, 3, 3, 2, 1, 'wood'], [3, 3, 2, 2, 2, 'wood'],
       [-1, -6, 2, 1, 1, 'brick'], [-1, 5, 2, 1, 1, 'wood'], [-6, -1, 1, 2, 1, 'brick'], [5, -1, 1, 2, 1, 'wood']].forEach(([di, dk, w, d, f, m])=> house(ci + di, ck + dk, w, d, f, m, { roof: m === 'wood' ? 'brick' : 'metal' }));
      car(P.x + 14, P.z - 2, 0.2, 0xd94040); car(P.x - 14, P.z + 4, 1.6, 0x3a7bd5); car(P.x + 3, P.z + 16, 3.0, 0xf0c419);
    })();
    // Pixel Pines: wooden cabins in a pine forest
    (function(){
      const P = P_(c, 'pines'), ci = cellOf(P.x), ck = cellOf(P.z);
      [[-3, -3, 2, 2, 1], [2, -4, 1, 2, 1], [-4, 2, 2, 1, 1], [1, 1, 2, 2, 2], [-1, 5, 1, 1, 1]].forEach(([di, dk, w, d, f])=> house(ci + di, ck + dk, w, d, f, 'wood', { roof:'wood' }));
    })();
    // Brickton: two-storey brick houses on a grid of streets
    (function(){
      const P = P_(c, 'brick'), ci = cellOf(P.x), ck = cellOf(P.z);
      [[-5, -5], [-1, -5], [3, -5], [-5, 1], [-1, 1], [3, 1]].forEach(([di, dk], n)=> house(ci + di, ck + dk, 2, 3, n === 4 ? 3 : 2, 'brick', { flat: n % 2 === 0, roof:'metal' }));
      for(let n = 0; n < 5; n++) car(P.x - 30 + n * 14, P.z - 8 + (n % 2) * 4, (n % 2) * Math.PI, [0x2e8b57, 0xd94040, 0xeeeeee, 0x3a7bd5, 0x222222][n]);
    })();
    // Scrap Yard: metal sheds, shipping containers and lots of cars to strip for metal
    (function(){
      const P = P_(c, 'scrap'), ci = cellOf(P.x), ck = cellOf(P.z);
      house(ci - 4, ck - 3, 3, 2, 1, 'metal', { flat:true, door:2, windows:0.2, chests:2 });
      house(ci + 2, ck + 2, 2, 2, 2, 'metal', { flat:true, windows:0.3 });
      containers(ci, ck, [[-3, 3], [-1, 3], [2, -4], [4, -4]]);
      const r = rng(77);
      for(let n = 0; n < 60 && cars.length < 18; n++){ const a = r() * Math.PI * 2, d = 10 + r() * 30; car(P.x + Math.cos(a) * d, P.z + Math.sin(a) * d, r() * 6.28, [0x8a8f96, 0x6b4f3a, 0x9c3b30, 0x3d5a80, 0x7a7a52][n % 5]); }
    })();
    // Sunny Shores: beach houses, flat roofs to snipe from
    (function(){
      const P = P_(c, 'shores'), ci = cellOf(P.x), ck = cellOf(P.z);
      [[-5, -2, 2, 2, 1], [-1, -3, 2, 2, 2], [3, -2, 2, 2, 1], [-3, 2, 2, 1, 1], [2, 2, 1, 2, 1]].forEach(([di, dk, w, d, f])=> house(ci + di, ck + dk, w, d, f, 'wood', { flat:true, windows:0.7 }));
    })();
    // Bolt Peak: a tall metal tower on top of the hill, with the best chest on the island
    (function(){
      const P = P_(c, 'bolt'), ci = cellOf(P.x), ck = cellOf(P.z);
      lifted(Math.round(P.y / LEVEL), ()=>{
        tower(ci, ck, 6, 'metal');
        house(ci + 2, ck - 2, 2, 2, 1, 'brick', { roof:'metal' });
        house(ci - 3, ck + 1, 2, 1, 1, 'wood', { roof:'wood' });
      });
    })();
    // Lucky Ranch: a big barn and a farmhouse
    (function(){
      const P = P_(c, 'ranch'), ci = cellOf(P.x), ck = cellOf(P.z);
      house(ci - 3, ck - 2, 3, 3, 2, 'wood', { roof:'brick', door:2, chests:2 });
      house(ci + 2, ck - 1, 2, 2, 1, 'brick', { roof:'wood' });
    })();
    scatter(c, [[60, 60], [-70, 10], [40, -60], [-60, -40], [70, -10], [-100, 120], [170, 10], [-175, -40], [20, 90], [-40, -150], [90, 150]]);
  }

  // ---------------------------------------------------------------- 🇦🇪 Emirates
  function buildUAE(c){
    const luxe = [0xf4f4f4, 0x111111, 0xc9a227, 0x9aa4ad, 0x7b1e2b];
    // Sky Spire: the tallest tower in the world — climb it inside, the best chest is at the very top
    (function(){
      const P = P_(c, 'spire'), ci = cellOf(P.x), ck = cellOf(P.z);
      house(ci - 1, ck - 1, 2, 2, 18, 'metal', { flat:true, windows:0.92, door:2, chests:2 });
      lifted(18, ()=> tower(ci - 1, ck - 1, 8, 'metal'));
      [[-8, -7, 2, 2, 8, 'metal'], [4, -7, 2, 2, 11, 'brick'], [-8, 4, 2, 2, 6, 'brick'], [4, 4, 2, 2, 9, 'metal'], [-2, 6, 2, 1, 3, 'brick'], [-3, -9, 2, 1, 4, 'metal']]
        .forEach(([di, dk, w, d, f, m])=> house(ci + di, ck + dk, w, d, f, m, { flat:true, windows:0.85 }));
      cars2(P, 7, luxe, 14);
    })();
    // Palm Bay: white beach villas with roof terraces
    (function(){
      const P = P_(c, 'palm'), ci = cellOf(P.x), ck = cellOf(P.z);
      [[-5, -2, 2, 2, 2], [-1, -3, 2, 2, 1], [3, -2, 2, 2, 2], [-3, 2, 2, 1, 1], [2, 2, 2, 1, 1]].forEach(([di, dk, w, d, f])=> house(ci + di, ck + dk, w, d, f, 'brick', { flat:true, windows:0.8 }));
      cars2(P, 3, luxe, 18);
    })();
    // Desert Fort: thick walls with a gate, watch towers on two corners, the keep in the middle
    (function(){
      const P = P_(c, 'fort'), ci = cellOf(P.x) - 3, ck = cellOf(P.z) - 3;
      yard(ci, ck, 6, 6, 2, 'brick', 2);
      tower(ci - 1, ck - 2, 4, 'brick'); tower(ci + 6, ck + 6, 4, 'brick');
      house(ci + 2, ck + 2, 2, 2, 2, 'brick', { flat:true, chests:2, windows:0.3 });
      blocked.push([ci * CELL - 2, ck * CELL - 2, (ci + 6) * CELL + 2, (ck + 6) * CELL + 2]);
    })();
    // Gold Souk: a tight little market of shops
    (function(){
      const P = P_(c, 'souk'), ci = cellOf(P.x), ck = cellOf(P.z);
      [[-4, -4, 2, 1], [-1, -4, 1, 1], [1, -4, 2, 1], [-4, -2, 1, 2], [3, -2, 1, 2], [-4, 1, 2, 1], [-1, 1, 2, 1], [2, 1, 1, 1], [-2, 3, 3, 1]]
        .forEach(([di, dk, w, d], n)=> house(ci + di, ck + dk, w, d, n % 3 === 0 ? 2 : 1, 'brick', { flat:true, windows:0.3, chests: n % 3 === 0 ? 1 : 0 }));
    })();
    // Marina: harbour offices and containers, right where the bridge from Thunder Isle comes in
    (function(){
      const P = P_(c, 'marina'), ci = cellOf(P.x), ck = cellOf(P.z);
      house(ci - 2, ck - 4, 2, 2, 3, 'metal', { flat:true, windows:0.8 });
      containers(ci, ck, [[1, 1], [3, 1], [-3, 2]]);
      cars2(P, 3, luxe, 12);
    })();
    scatter(c, [[60, 60], [-60, 60], [70, -40], [-40, -60], [170, 10], [-20, -170], [60, 160]]);
  }

  // ---------------------------------------------------------------- 🇯🇵 Japan
  function buildJapan(c){
    // Sakura Village: wooden houses with tiled (brick) roofs among the cherry trees
    (function(){
      const P = P_(c, 'sakura'), ci = cellOf(P.x), ck = cellOf(P.z);
      [[-4, -4, 2, 2, 1], [0, -5, 2, 1, 1], [3, -3, 1, 2, 2], [-5, 1, 2, 2, 2], [-1, 1, 2, 2, 1], [3, 2, 2, 1, 1]].forEach(([di, dk, w, d, f])=> house(ci + di, ck + dk, w, d, f, 'wood', { roof:'brick', windows:0.6 }));
    })();
    // Pagoda Temple: a five-storey pagoda in a walled garden
    (function(){
      const P = P_(c, 'temple'), ci = cellOf(P.x), ck = cellOf(P.z);
      pagoda(ci, ck - 1, 5, 'wood', 'brick');
      yard(ci - 4, ck - 4, 9, 8, 1, 'wood', 2);
      house(ci + 2, ck + 1, 2, 1, 1, 'wood', { roof:'brick' });
    })();
    // Neon City: tall towers and busy streets
    (function(){
      const P = P_(c, 'neon'), ci = cellOf(P.x), ck = cellOf(P.z);
      [[-6, -6, 2, 2, 10, 'metal'], [-2, -6, 2, 2, 7, 'brick'], [3, -6, 2, 2, 12, 'metal'], [-6, -1, 2, 2, 5, 'brick'], [3, -1, 2, 3, 8, 'metal'], [-6, 4, 2, 2, 9, 'metal'], [-2, 4, 3, 2, 4, 'brick'], [3, 5, 2, 2, 6, 'brick']]
        .forEach(([di, dk, w, d, f, m])=> house(ci + di, ck + dk, w, d, f, m, { flat:true, windows:0.85 }));
      cars2(P, 6, [0xffffff, 0xe03c3c, 0x2b2b2b, 0x3a7bd5, 0xf0c419], 12);
    })();
    // the Harbor: fish market sheds and containers
    (function(){
      const P = P_(c, 'harbor'), ci = cellOf(P.x), ck = cellOf(P.z);
      house(ci - 3, ck - 2, 3, 2, 1, 'metal', { flat:true, door:0, chests:2, windows:0.3 });
      containers(ci, ck, [[2, -3], [4, -3], [1, 1]]);
    })();
    // a lookout on the slopes of Mt. Fuji
    (function(){
      const x = c.cx + 10, z = c.cz - 20, h = W.height(x, z);
      lifted(Math.max(0, Math.round(h / LEVEL)), ()=> tower(cellOf(x), cellOf(z), 3, 'wood'));
    })();
    scatter(c, [[-40, 150], [140, -60], [-170, 0], [20, 40], [-60, -150], [160, 100]]);
  }

  // ---------------------------------------------------------------- 🇪🇬 Egypt
  function buildEgypt(c){
    // the best chests in Egypt sit on top of the pyramids
    PYRAMIDS.forEach((p, n)=>{ const x = c.cx + p.dx, z = c.cz + p.dz; chestSpots.push({ x, y: W.height(x, z) + 0.15, z, yaw: n, good: n === 0 }); blocked.push([x - p.half, z - p.half, x + p.half, z + p.half]); });
    // Sun Temple: a courtyard of colonnades (window walls), shrines inside
    (function(){
      const P = P_(c, 'temple'), ci = cellOf(P.x) - 3, ck = cellOf(P.z) - 2;
      for(let f = 0; f < 2; f++){
        for(let i = ci; i < ci + 7; i++){ pieces.push({ t:'window', i, j:f, k:ck, axis:'x', mat:'brick' }, { t: f === 0 && i === ci + 3 ? 'door' : 'window', i, j:f, k:ck + 5, axis:'x', mat:'brick' }); }
        for(let k = ck; k < ck + 5; k++){ pieces.push({ t:'window', i:ci, j:f, k, axis:'z', mat:'brick' }, { t:'window', i:ci + 7, j:f, k, axis:'z', mat:'brick' }); }
      }
      house(ci + 2, ck + 1, 3, 2, 1, 'brick', { flat:true, chests:2, windows:0.2 });
      blocked.push([ci * CELL - 2, ck * CELL - 2, (ci + 7) * CELL + 2, (ck + 5) * CELL + 2]);
    })();
    // Cairo Market: flat-roofed houses packed together
    (function(){
      const P = P_(c, 'market'), ci = cellOf(P.x), ck = cellOf(P.z);
      [[-5, -5, 2, 2, 2], [-2, -5, 2, 1, 1], [1, -5, 2, 2, 3], [-5, -2, 1, 2, 1], [3, -2, 2, 2, 2], [-5, 1, 2, 2, 2], [-2, 1, 2, 2, 1], [1, 2, 1, 1, 1], [3, 1, 2, 2, 2], [-1, -2, 2, 2, 1]]
        .forEach(([di, dk, w, d, f], n)=> house(ci + di, ck + dk, w, d, f, 'brick', { flat:true, windows:0.4, chests: n % 4 === 0 ? 1 : 0 }));
      cars2(P, 4, [0xe8e2d0, 0x3a6ea5, 0xb33a2e, 0x666666], 18);
    })();
    // Valley of Kings: little stone tombs
    (function(){
      const P = P_(c, 'kings'), ci = cellOf(P.x), ck = cellOf(P.z);
      [[-3, -2], [1, -3], [-2, 2], [2, 1]].forEach(([di, dk], n)=> house(ci + di, ck + dk, 1, 1, 1, 'brick', { flat:true, windows:0, chests:1, door: n % 4 }));
    })();
    // Port Said: a fishing village
    (function(){
      const P = P_(c, 'port'), ci = cellOf(P.x), ck = cellOf(P.z);
      [[-3, -2, 2, 2, 1], [0, -3, 2, 1, 2], [2, 0, 1, 2, 1], [-3, 2, 2, 1, 1]].forEach(([di, dk, w, d, f])=> house(ci + di, ck + dk, w, d, f, 'wood', { flat:true, windows:0.6 }));
    })();
    // two bridges over the Nile (low wooden ones)
    [-40, 95].forEach((dz)=>{
      const z = c.cz + dz, xr = nileX(c, z), k = cellOf(z);
      for(let i = cellOf(xr - 15); i <= cellOf(xr + 15); i++) pieces.push({ t:'floor', i, j:0, k, mat:'wood', noFlat:true });
    });
    scatter(c, [[150, -40], [-170, 40], [120, 140], [-20, -170], [170, 90]]);
  }

  // ---------------------------------------------------------------- 🇳🇴 Norway
  function buildNorway(c){
    // Viking Village: long wooden halls
    (function(){
      const P = P_(c, 'viking'), ci = cellOf(P.x), ck = cellOf(P.z);
      [[-5, -3, 3, 2, 1], [0, -5, 2, 3, 1], [3, 0, 3, 2, 2], [-5, 2, 2, 3, 1], [-1, 3, 3, 2, 1]].forEach(([di, dk, w, d, f])=> house(ci + di, ck + dk, w, d, f, 'wood', { roof:'wood', windows:0.25, chests: 1 }));
    })();
    // Fjord Harbor: boat sheds and containers
    (function(){
      const P = P_(c, 'fjord'), ci = cellOf(P.x), ck = cellOf(P.z);
      house(ci - 3, ck - 3, 3, 2, 1, 'wood', { flat:true, door:2, chests:2 });
      house(ci + 2, ck - 2, 2, 2, 2, 'metal', { flat:true });
      containers(ci, ck, [[-2, 2], [0, 2], [3, 2]]);
    })();
    // Ski Lodge: up on the mountain
    (function(){
      const P = P_(c, 'lodge'), ci = cellOf(P.x), ck = cellOf(P.z);
      lifted(Math.round(P.y / LEVEL), ()=>{
        house(ci - 2, ck - 2, 3, 3, 2, 'wood', { roof:'metal', chests:2 });
        tower(ci + 2, ck - 1, 3, 'wood');
      });
    })();
    // Lighthouse Point: a tall brick lighthouse
    (function(){
      const P = P_(c, 'light'), ci = cellOf(P.x), ck = cellOf(P.z);
      tower(ci, ck, 7, 'brick');
      house(ci + 2, ck, 2, 1, 1, 'wood', { roof:'brick' });
    })();
    // Bridge Gate: a few houses where the bridge from Thunder Isle lands
    (function(){
      const P = P_(c, 'gate'), ci = cellOf(P.x), ck = cellOf(P.z);
      [[-4, -1, 2, 2, 1], [2, -1, 2, 2, 2], [-1, 2, 2, 1, 1]].forEach(([di, dk, w, d, f])=> house(ci + di, ck + dk, w, d, f, 'wood', { roof:'wood' }));
      cars2(P, 2, [0xb33a2e, 0x2b4a6f], 14);
    })();
    scatter(c, [[150, -60], [-150, -90], [90, -130], [-60, 170], [170, 150]]);
  }

  // ---------------------------------------------------------------- bridges from Thunder Isle to each country
  function bridges(){
    const home = COUNTRIES[0];
    COUNTRIES.slice(1).forEach((c)=>{
      const dx = c.cx - home.cx, dz = c.cz - home.cz, alongX = Math.abs(dx) > Math.abs(dz), s = Math.sign(alongX ? dx : dz);
      // walk out from Thunder Isle: where its coast ends (open water from there on), then where the country's begins
      const L = Math.hypot(dx, dz), hAt = (t)=> alongX ? W.height(home.cx + s * t, home.cz) : W.height(home.cx, home.cz + s * t);
      const wet = (t, len)=>{ for(let u = 0; u <= len; u += 1.5) if(hAt(t + u) > SEA + 0.2) return false; return true; };
      const dry = (t, len)=>{ for(let u = 0; u <= len; u += 1.5) if(hAt(t + u) < SEA + 0.6) return false; return true; };
      let a = null, b = null;
      for(let t = 60; t < L - 60; t += 1.5){ if(wet(t, 18)){ a = t - 4; break; } }
      if(a != null) for(let t = a + 10; t < L; t += 1.5){ if(dry(t, 12)){ b = t + 4; break; } }
      if(a == null || b == null) return;
      const c0 = Math.floor(a / CELL) * s, c1 = Math.ceil(b / CELL) * s, lo = Math.min(c0, c1), hi = Math.max(c0, c1);
      const up = alongX ? (s > 0 ? 1 : 3) : (s > 0 ? 0 : 2), down = (up + 2) % 4;
      for(let n = lo; n <= hi; n++) for(const w of [-1, 0]){
        const first = s > 0 ? n === lo : n === hi, last = s > 0 ? n === hi : n === lo;
        const at = alongX ? { i: n, k: w } : { i: w, k: n };
        if(first) pieces.push(Object.assign({ t:'ramp', j:0, dir: up, mat:'metal', noFlat:true }, at));
        else if(last) pieces.push(Object.assign({ t:'ramp', j:0, dir: down, mat:'metal', noFlat:true }, at));
        else pieces.push(Object.assign({ t:'floor', j:1, mat:'metal', noFlat:true }, at));
        // pillars down into the sea every few cells
        if(!first && !last && n % 4 === 0) [-1, 0].forEach((j)=> pieces.push(alongX ? { t:'wall', i: n, j, k: w, axis:'x', mat:'metal', noFlat:true } : { t:'wall', i: w, j, k: n, axis:'z', mat:'metal', noFlat:true }));
      }
      c.bridge = { from: a, to: b };
    });
  }

  // ---------------------------------------------------------------- making the world (once)
  W.init = function(){
    if(H) return;
    COUNTRIES.forEach((c, n)=>{ c.index = n; c.pois.forEach(p=>{ p.x = c.cx + p.dx; p.z = c.cz + p.dz; p.cid = c.id; p.country = c.name; POIS.push(p); }); });
    H = W.H = new Float32Array(N * N);
    for(let iz = 0; iz < N; iz++) for(let ix = 0; ix < N; ix++) H[iz * N + ix] = rawHeight(-HALF + ix * STEP, -HALF + iz * STEP);
    R = rng(20261210);
    COUNTRIES.forEach((c)=> c.build(c));
    bridges();
    flattenUnderHouses();
    COUNTRIES.forEach(plant);
  };
  // houses sit on the grid: the ground under each one is flattened to its floor level
  function flattenUnderHouses(){
    const box = new Map();
    pieces.forEach(p=>{ if(p.noFlat || (p.t !== 'floor' && p.t !== 'ramp')) return; const key = p.i + ',' + p.k; const y = p.j * LEVEL; if(!box.has(key) || box.get(key) > y) box.set(key, y); });
    const bw = new Float32Array(N * N), by = new Float32Array(N * N);
    box.forEach((y, key)=>{
      const [ci, ck] = key.split(',').map(Number);
      const x0 = ci * CELL - 5, x1 = (ci + 1) * CELL + 5, z0 = ck * CELL - 5, z1 = (ck + 1) * CELL + 5;
      for(let iz = Math.max(0, Math.ceil((z0 + HALF) / STEP)); iz <= Math.min(N - 1, Math.floor((z1 + HALF) / STEP)); iz++)
        for(let ix = Math.max(0, Math.ceil((x0 + HALF) / STEP)); ix <= Math.min(N - 1, Math.floor((x1 + HALF) / STEP)); ix++){
          const x = -HALF + ix * STEP, z = -HALF + iz * STEP;
          const dx = Math.max(ci * CELL - x, 0, x - (ci + 1) * CELL), dz = Math.max(ck * CELL - z, 0, z - (ck + 1) * CELL);
          const w = 1 - smooth(0, 5, Math.hypot(dx, dz)), k = iz * N + ix;
          if(w > bw[k] || (w === bw[k] && w > 0 && y < by[k])){ bw[k] = w; by[k] = y; }
        }
    });
    for(let k = 0; k < N * N; k++) if(bw[k] > 0) H[k] = H[k] + (by[k] - 0.05 - H[k]) * bw[k];
  }
  // trees, rocks and bushes for one country
  function plant(c){
    const N_ = c.nature, R2 = c.R * 0.95, t0 = trees.length;
    for(let n = 0; n < N_.trees * 14 && trees.length - t0 < N_.trees; n++){
      const x = c.cx + (R() * 2 - 1) * R2, z = c.cz + (R() * 2 - 1) * R2;
      const h = W.height(x, z);
      if(h < 0.6 || W.normalY(x, z) < 0.86 || !free(x, z, 3)) continue;
      const poi = W.poiAt(x, z);
      if(poi && poi.flat !== false && poi.kind !== 'cabins' && Math.hypot(x - poi.x, z - poi.z) < poi.r * 0.85) continue;
      if(R() > N_.dens(x, z, h, c)) continue;
      if(trees.some(t=> Math.abs(t.x - x) < 5 && Math.abs(t.z - z) < 5)) continue;
      const kind = N_.kind(x, z, h, R, c);
      trees.push({ x, z, y:h, kind, s: (kind === 'palm' ? 0.85 : 0.8) + R() * 0.55, cid: c.id });
    }
    const r0 = rocks.length;
    for(let n = 0; n < N_.rocks * 18 && rocks.length - r0 < N_.rocks; n++){
      const x = c.cx + (R() * 2 - 1) * R2, z = c.cz + (R() * 2 - 1) * R2, h = W.height(x, z);
      if(h < 0 || !free(x, z, 4) || W.poiAt(x, z)) continue;
      if(trees.some(t=> Math.abs(t.x - x) < 4 && Math.abs(t.z - z) < 4)) continue;
      rocks.push({ x, z, y:h, s: 1 + R() * 1.6, rot: R() * 6.28, cid: c.id });
    }
    const b0 = bushes.length;
    for(let n = 0; n < N_.bushes * 9 && bushes.length - b0 < N_.bushes; n++){
      const x = c.cx + (R() * 2 - 1) * R2, z = c.cz + (R() * 2 - 1) * R2, h = W.height(x, z);
      if(h < 0.4 || !free(x, z, 2) || (c.pal.snowLine && h > c.pal.snowLine)) continue;
      bushes.push({ x, z, y:h, s: 0.5 + R() * 0.45, cid: c.id });
    }
  }

  // ------------------------------------------------------------------ roads (dirt tracks, or tarmac in the city)
  function roadDist(x, z){
    const r = islandAt(x, z); if(!r) return 1e9;
    const c = r.c, P = c.pois;
    let best = 1e9;
    for(const [a, b] of c.roads || []){
      const A = P[a], B = P[b], dx = B.x - A.x, dz = B.z - A.z, L2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - A.x) * dx + (z - A.z) * dz) / L2));
      const px = A.x + dx * t + Math.sin(t * 9 + a) * 6, pz = A.z + dz * t + Math.cos(t * 7 + b) * 6;
      best = Math.min(best, Math.hypot(x - px, z - pz));
    }
    return best;
  }
  W.roadDist = roadDist;

  // ------------------------------------------------------------------ the colour of the ground everywhere
  const toReal = (hex)=>{ const c = new THREE.Color(hex), hsl = {}; c.getHSL(hsl); c.setHSL(hsl.h, hsl.s * 0.72, hsl.l * 0.86); return c.getHex(); };
  function palette(c, real){
    const key = real ? '_palR' : '_palC';
    if(c[key]) return c[key];
    const src = real && c.real ? c.real : c.pal, P = {};
    ['grass', 'grass2', 'forest', 'sand', 'rock', 'dirt', 'town'].forEach(k=>{ P[k + 'C'] = new THREE.Color(real && !c.real ? toReal(src[k]) : src[k]); });
    if(c.pal.snow){ P.snowC = new THREE.Color(c.pal.snow); P.snowLine = c.pal.snowLine; }
    return (c[key] = P);
  }
  const _wet = new THREE.Color(0xc9b47c), _wetR = new THREE.Color(0x9c8a62), _dry = new THREE.Color(0x8f8a4a), _deep = new THREE.Color(0x0d3550);
  function colorAt(x, z, h, real, out){
    const r = islandAt(x, z);
    if(!r) return out.copy(_deep);
    const c = r.c, inside = r.inside, P = palette(c, real);
    out.copy(P.grassC).lerp(P.grass2C, fbm(x / 25, z / 25));
    if(real){ out.lerp(_dry, Math.max(0, fbm(x / 60 + 40, z / 60) - 0.5) * (c.id === 'home' ? 0.9 : 0.4)); out.multiplyScalar(0.9 + fbm(x / 7, z / 7 + 9) * 0.2); }
    (c.forest || []).forEach(f=>{ const fx = f.dx != null ? c.cx + f.dx : f.x, fz = f.dz != null ? c.cz + f.dz : f.z, d = Math.hypot(x - fx, z - fz); if(d < f.r && (!f.min || h > f.min)) out.lerp(P.forestC, 0.65 * smooth(f.r, f.r * 0.55, d)); });
    for(const p of c.pois){ if(p.flat === false || p.kind === 'cabins' || p.y < -1) continue; const d = Math.hypot(x - p.x, z - p.z); if(d < p.r * 1.2) out.lerp(P.townC, 0.35 * (1 - smooth(p.r * 0.6, p.r * 1.2, d))); }
    const rd = roadDist(x, z);
    if(rd < 4.5 && h > 0.3) out.lerp(P.dirtC, 0.85 * (1 - smooth(2.5, 4.5, rd)));
    if(inside < 30) out.lerp(P.sandC, smooth(30, 14, inside));
    if(P.snowC && h > P.snowLine - 4) out.lerp(P.snowC, smooth(P.snowLine - 4, P.snowLine + 3, h + (fbm(x / 9, z / 9) - 0.5) * 6));
    const ny = W.normalY(x, z);
    if(ny < 0.9) out.lerp(P.rockC, smooth(0.9, 0.75, ny) * (P.snowC && h > P.snowLine ? 0.5 : 1));
    if(c.tint) c.tint(x, z, h, out, P, c);
    if(h < SEA + 0.2){ out.copy(real ? _wetR : _wet).multiplyScalar(0.85); if(h < SEA - 1.5) out.lerp(_deep, smooth(SEA - 1.5, -6.5, h)); }
    return out;
  }

  // ------------------------------------------------------------------ meshes
  // the terrain: tiles (so the parts behind you aren't drawn), only where there's land or shallows
  const TILE = 64, tileCache = {};
  function terrainTiles(real){
    const key = real ? 'r' : 'c';
    if(tileCache[key]) return tileCache[key];
    const out = [], c = new THREE.Color(), rep = real ? 5 : 9;
    for(let tz = 0; tz < N - 1; tz += TILE) for(let tx = 0; tx < N - 1; tx += TILE){
      const nx = Math.min(TILE, N - 1 - tx), nz = Math.min(TILE, N - 1 - tz);
      let any = false;
      for(let iz = tz; iz <= tz + nz && !any; iz++) for(let ix = tx; ix <= tx + nx; ix++) if(H[iz * N + ix] > -6.9){ any = true; break; }
      if(!any) continue;
      const vn = (nx + 1) * (nz + 1), pos = new Float32Array(vn * 3), col = new Float32Array(vn * 3), nrm = new Float32Array(vn * 3), uv = new Float32Array(vn * 2);
      for(let j = 0; j <= nz; j++) for(let i = 0; i <= nx; i++){
        const ix = tx + i, iz = tz + j, v = j * (nx + 1) + i, x = -HALF + ix * STEP, z = -HALF + iz * STEP, h = H[iz * N + ix];
        pos[v * 3] = x; pos[v * 3 + 1] = h; pos[v * 3 + 2] = z;
        // normals from the whole heightfield, so the tiles meet without a seam
        const hl = H[iz * N + Math.max(0, ix - 1)], hr = H[iz * N + Math.min(N - 1, ix + 1)], hd = H[Math.max(0, iz - 1) * N + ix], hu = H[Math.min(N - 1, iz + 1) * N + ix];
        const ex = hl - hr, ez = hd - hu, l = Math.hypot(ex, 2 * STEP, ez);
        nrm[v * 3] = ex / l; nrm[v * 3 + 1] = 2 * STEP / l; nrm[v * 3 + 2] = ez / l;
        if(h > -6.95) colorAt(x, z, h, real, c); else c.copy(_deep);
        col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b;
        uv[v * 2] = x / rep; uv[v * 2 + 1] = z / rep;
      }
      const idx = [];
      for(let j = 0; j < nz; j++) for(let i = 0; i < nx; i++){
        const a = j * (nx + 1) + i, b = a + 1, d = a + nx + 1, e = d + 1;
        if(Math.max(pos[a * 3 + 1], pos[b * 3 + 1], pos[d * 3 + 1], pos[e * 3 + 1]) < -6.9) continue;   // deep sea: not drawn
        idx.push(a, d, b, b, d, e);
      }
      if(idx.length) out.push({ pos, col, nrm, uv, idx: vn > 65535 ? new Uint32Array(idx) : new Uint16Array(idx) });
    }
    return (tileCache[key] = out);
  }
  W.buildTerrain = function(opts){
    const real = !!(opts && opts.real);
    let mat;
    if(real){
      const t = TB.Real.groundTex();
      mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: t.map, normalMap: t.normalMap, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.97, metalness: 0, envMapIntensity: 0.3 });
    } else mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: grassTexture() });
    const grp = new THREE.Group();
    terrainTiles(real).forEach((t)=>{
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(t.pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(t.nrm, 3));
      g.setAttribute('color', new THREE.BufferAttribute(t.col, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(t.uv, 2));
      g.setIndex(new THREE.BufferAttribute(t.idx, 1));
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true;
      grp.add(m);
    });
    return grp;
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
    if(opts && opts.real) return TB.Real.sea();
    const g = new THREE.PlaneGeometry(6000, 6000, 1, 1); g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshPhongMaterial({ color: 0x2ea7d8, shininess: 160, specular: 0x24404c, transparent: true, opacity: 0.84 }));
    m.position.y = SEA;
    const grp = new THREE.Group(); grp.add(m);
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
    // soft clouds, over the whole world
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
    for(let n = 0; n < 60; n++){
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
      const a = r() * 6.28, d = 100 + r() * 1100;
      s.position.set(Math.cos(a) * d, 160 + r() * 80, Math.sin(a) * d);
      s.scale.set(110 + r() * 90, 55 + r() * 30, 1);
      grp.add(s); grp.clouds.push(s);
    }
    return grp;
  };

  // ------------------------------------------------------------------ trees, rocks, bushes and cars
  // drawn instanced, one batch per kind per country (a country out of view isn't drawn)
  function instancer(grp){
    const col = new THREE.Color();
    return (geo, mat, list, filter, opt)=>{
      opt = opt || {};
      const groups = new Map();
      list.forEach((t)=>{ if(filter && !filter(t)) return; const k = t.cid || 'home'; if(!groups.has(k)) groups.set(k, []); groups.get(k).push(t); });
      groups.forEach((items, cid)=>{
        const c = COUNTRIES.find(q=> q.id === cid) || COUNTRIES[0];
        const g = geo.clone(); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 8, 0), c.R + 40);
        const m = new THREE.InstancedMesh(g, mat, items.length);
        m.position.set(c.cx, 0, c.cz); m.updateMatrix();
        m.castShadow = opt.shadow !== false; m.receiveShadow = true;
        if(mat.userData.depth) m.customDepthMaterial = mat.userData.depth;
        const o = new THREE.Object3D();
        items.forEach((t, n)=>{
          o.position.set(t.x - c.cx, t.y - 0.1, t.z - c.cz); o.rotation.set(0, t.rot || (t.x * 7.3 % 6.28), 0); o.scale.setScalar((opt.scale || 1) * (t.s || 1)); o.updateMatrix(); m.setMatrixAt(n, o.matrix);
          if(opt.tint){ const v = fbm(t.x / 40, t.z / 40), w = ((t.x * 13.7 + t.z * 7.1) % 1 + 1) % 1; m.setColorAt(n, col.setRGB(0.78 + v * 0.3 + w * 0.12, 0.85 + v * 0.22 + w * 0.08, 0.7 + v * 0.15)); }
          t._slots.push([m, n]);
        });
        m.instanceMatrix.needsUpdate = true; if(m.instanceColor) m.instanceColor.needsUpdate = true;
        grp.add(m);
      });
    };
  }
  const isPalm = (t)=> t.kind === 'palm';
  function palmTrunk(h, r0, r1){
    const g = new THREE.CylinderGeometry(r1, r0, h, 8, 8); g.translate(0, h / 2, 0);
    const p = g.attributes.position; for(let n = 0; n < p.count; n++){ const y = p.getY(n) / h; p.setX(n, p.getX(n) + y * y * 1.3); }
    g.computeVertexNormals(); return g;
  }
  function palmFronds(){
    const list = [];
    for(let n = 0; n < 8; n++){
      const f = new THREE.BoxGeometry(0.75, 0.06, 3.4); f.translate(0, 0, 1.7);
      const p = f.attributes.position; for(let k = 0; k < p.count; k++){ const zz = p.getZ(k); p.setY(k, p.getY(k) - zz * zz * 0.09); }
      f.rotateY(n / 8 * Math.PI * 2 + 0.2); f.translate(1.3, 7.0, 0); list.push(f);
    }
    const nut = new THREE.SphereGeometry(0.22, 6, 5); nut.translate(1.2, 6.75, 0.25); list.push(nut);
    const g = mergeGeoms(list); g.computeVertexNormals(); return g;
  }
  function resetSlots(){ [trees, rocks, bushes].forEach(l=> l.forEach(t=> t._slots = [])); }
  W.buildNature = function(opts){
    resetSlots();
    if(opts && opts.real) return buildNatureReal();
    const grp = new THREE.Group(), inst = instancer(grp);
    const lam = (c)=> new THREE.MeshLambertMaterial({ color: c });
    const trunkG = new THREE.CylinderGeometry(0.32, 0.46, 3.2, 7); trunkG.translate(0, 1.6, 0);
    const pineG = (function(){ const a = new THREE.ConeGeometry(2.6, 4.2, 8); a.translate(0, 4.6, 0); const b = new THREE.ConeGeometry(2.0, 3.6, 8); b.translate(0, 6.8, 0); const c = new THREE.ConeGeometry(1.3, 2.8, 8); c.translate(0, 8.8, 0); return mergeGeoms([a, b, c]); })();
    const roundG = (function(){ const a = new THREE.IcosahedronGeometry(2.6, 1); a.translate(0, 5.2, 0); const b = new THREE.IcosahedronGeometry(1.8, 1); b.translate(1.4, 4.4, 0.6); const c = new THREE.IcosahedronGeometry(1.7, 1); c.translate(-1.2, 4.6, -0.7); return mergeGeoms([a, b, c]); })();
    inst(trunkG, lam(0x7a5332), trees, (t)=> !isPalm(t));
    inst(pineG, lam(0x2f7d3b), trees, (t)=> t.kind === 'pine');
    inst(pineG, lam(0xcfe3e0), trees, (t)=> t.kind === 'snowpine');
    inst(roundG, lam(0x5daa3f), trees, (t)=> t.kind === 'round');
    inst(roundG, lam(0xf4a9c9), trees, (t)=> t.kind === 'sakura');
    inst(palmTrunk(7.2, 0.32, 0.2), lam(0x8a6a45), trees, isPalm);
    inst(palmFronds(), lam(0x4f9a3a), trees, isPalm);
    const rockG = new THREE.DodecahedronGeometry(1.4, 0); rockG.scale(1.2, 0.8, 1); rockG.translate(0, 0.5, 0);
    inst(rockG, new THREE.MeshLambertMaterial({ color: 0x9a978f }), rocks);
    const bushG = (function(){ const a = new THREE.IcosahedronGeometry(0.9, 1); a.translate(0, 0.5, 0); const b = new THREE.IcosahedronGeometry(0.7, 1); b.translate(0.6, 0.4, 0.2); return mergeGeoms([a, b]); })();
    inst(bushG, lam(0x4f9e3c), bushes, null, { shadow: false });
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
    const inst = instancer(grp);
    const bark = RL.barkTex();
    const barkM = new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, roughness: 0.95, metalness: 0, envMapIntensity: 0.3 });
    inst(RL.trunkGeo('round'), barkM, trees, (t)=> t.kind === 'round' || t.kind === 'sakura');
    inst(RL.trunkGeo('pine'), barkM, trees, (t)=> t.kind === 'pine' || t.kind === 'snowpine');
    inst(RL.roundTreeGeo(), RL.leafMaterial(RL.leafTex()), trees, (t)=> t.kind === 'round', { tint: true });
    inst(RL.roundTreeGeo(), RL.leafMaterial(RL.leafTex('pink')), trees, (t)=> t.kind === 'sakura', { tint: true });
    inst(RL.pineGeo(), RL.leafMaterial(RL.needleTex()), trees, (t)=> t.kind === 'pine', { tint: true });
    inst(RL.pineGeo(), RL.leafMaterial(RL.needleTex('snow')), trees, (t)=> t.kind === 'snowpine');
    inst(RL.palmTrunkGeo(), barkM, trees, isPalm);
    inst(RL.palmFrondGeo(), RL.leafMaterial(RL.frondTex()), trees, isPalm, { tint: true });
    const rt = RL.rockTex();
    inst(RL.rockGeo(), new THREE.MeshStandardMaterial({ map: rt.map, normalMap: rt.normalMap, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.92, metalness: 0, envMapIntensity: 0.3 }), rocks);
    inst(RL.bushGeo(), RL.leafMaterial(RL.leafTex()), bushes, null, { tint: true, shadow: false });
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
  // (for the Ultimate Royale event: the ground's colour anywhere)
  W.colorAt = (x, z, h, real, out)=> colorAt(x, z, h, !!real, out);


  // ------------------------------------------------------------------ the map picture (minimap + big map)
  const MAPR = W.MAPR = 940, mapCache = {};
  W.mapImage = function(size){
    if(mapCache[size]) return mapCache[size];
    // the ground's colours at the terrain grid's own spacing (with a bit of hill shading), scaled up
    const n = Math.ceil(MAPR * 2 / STEP), cv0 = document.createElement('canvas'); cv0.width = cv0.height = n;
    const x0 = cv0.getContext('2d'), img = x0.createImageData(n, n), d = img.data, c = new THREE.Color();
    for(let py = 0; py < n; py++) for(let px = 0; px < n; px++){
      const wx = -MAPR + px * STEP, wz = -MAPR + py * STEP, h = W.height(wx, wz), o = (py * n + px) * 4;
      if(h < SEA){ const t = Math.min(1, (SEA - h) / 5); d[o] = 70 - t * 30; d[o + 1] = 170 - t * 50; d[o + 2] = 220 - t * 30; }
      else {
        colorAt(wx, wz, h, false, c);
        const sh = Math.max(0.72, Math.min(1.18, 1 + (W.height(wx - STEP, wz - STEP) - h) * 0.06));
        d[o] = Math.min(255, c.r * 255 * sh); d[o + 1] = Math.min(255, c.g * 255 * sh); d[o + 2] = Math.min(255, c.b * 255 * sh);
      }
      d[o + 3] = 255;
    }
    x0.putImageData(img, 0, 0);
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const x = cv.getContext('2d');
    x.imageSmoothingEnabled = true; x.drawImage(cv0, 0, 0, size, size);
    const toPx = (v)=> (v / MAPR * 0.5 + 0.5) * size, cs = Math.max(1, CELL / MAPR * size * 0.5);
    x.fillStyle = 'rgba(40,40,48,0.75)';
    pieces.forEach(p=>{ if(p.t !== 'floor' && p.t !== 'ramp') return; x.fillRect(toPx(p.i * CELL), toPx(p.k * CELL), cs, cs); });
    x.fillStyle = 'rgba(30,80,30,0.55)';
    trees.forEach(t=> x.fillRect(toPx(t.x) - 1, toPx(t.z) - 1, 2, 2));
    return (mapCache[size] = cv);
  };
})();
