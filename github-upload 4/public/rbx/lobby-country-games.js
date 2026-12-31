// rbx/lobby-country-games.js — the games ARE in their countries (NeoCountryGames). Nothing opens, nothing loads: a game's
// own blocks stand in the middle of its capital, and the moment you walk in you're playing it, on the continent.
//
//   'voxel'  every game made of blocks (and Sky Rush) — this file
//   'race'   NeoNitro's circuit, round its capital       — lobby-country-race.js
//   'war'    Thunder Battle's arena                      — lobby-country-war.js
//
// When a country's whole biome is its game (worldMode 'full_biome_game'), its zone is everything inside its border: the game starts
// where you cross it, on foot, and what it's made of out there is made round you as you go (lobby-country-wild.js for block
// games; the race and the war do it in their own files). zone.full says so.
//
// How a block game plays here: it's the real thing, not a copy. While you're inside its edges you and the camera are moved
// into the game's own numbers (its spawn near 0, 0, 0) for exactly as long as one step takes, and Neoblox's own play engine
// does the step: walking, columns, kill bricks, jump pads, checkpoints, falling apart, scripts, on-screen buttons. Then you're
// put back in the world, where everyone else in the lobby sees you. (NeoCountryGames.step, called by the main loop.)
//
// What you see is a few instanced meshes, one per kind of block; a block a script moves or paints gets a mesh of its own.
// Everything here is made when you come near and given back when you leave (or when the lobby closes).
'use strict';
(function(){
  const CG = window.NeoCountryGames = {}, AV = window.NeoAvenue, FX = window.NeoAvenueFX; if(!AV || !FX || !AV.mods) return;
  const V3 = THREE.Vector3, { clamp, lerp } = FX, hyp = Math.hypot, floor = Math.floor;
  const $ = (q, r)=> (r || document).querySelector(q), touch = AV.touch;
  const esc = CG.esc = (t)=> String(t == null ? '' : t).replace(/[&<>"']/g, c=>({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let S = null;                                                    // the lobby's state while it's open
  CG.S = ()=> S;

  // ================================================================== which game, and how much room it needs
  const BUILTIN = { sky: 'voxel', race: 'race', tb: 'war' };
  CG.modes = {};                                                   // kind → { cap, spot, tower, site(x), open(zone) }: filled in here and by the two files after this one
  CG.kindOf = (c)=>{ const k = c && (c.gameKind === 'builtin' ? BUILTIN[c.gameId] : 'voxel'); return CG.modes[k] ? k : 'voxel'; };
  CG.modeOf = (c)=> CG.modes[CG.kindOf(c)];
  CG.capOf = (c, cap)=>{ const m = CG.modeOf(c); return m && m.cap ? m.cap(cap, c.tier) : cap; };
  CG.spotOf = (c)=>{ const m = CG.modeOf(c); return m && m.spot ? m.spot(c) : { x: 0, z: 66, yaw: Math.PI, pitch: -0.05 }; };

  // ================================================================== what's near: one zone per country you're close to
  const isFull = CG.isFull = (c)=> !!c && c.worldMode === 'full_biome_game', edge = CG.edge = (id, x, z)=>{ const b = AV.G.countryBiome(id); return b ? AV.G.edgeOf(b, x, z) : -1e9; };   // (metres inside a biome country's border)
  const NEAR = 2600, FAR = 4200, zones = new Map(); CG.zones = zones; let tickN = 0;
  function stream(){
    const NC = window.NeoCountries, c = S.cam; if(!NC || !NC.frame) return; let made = 0;
    for(const [id, z] of zones){ const now = NC.get(id); if(now) z.c = now; const busy = L === z || (z.busy && z.busy()); /* (a new flag or name: made again, but never under somebody's feet) */ if(!now || CG.sig(now) !== z.sig || (!busy && (z.full || NC.built(id)) && NC.matsOf(now) !== z.M) || (z.full ? edge(id, c.x, c.z) < -5200 : hyp(z.F.p.x - c.x, z.F.p.z - c.z, Math.max(0, c.y - z.F.y) * 0.8) > FAR)) close(z); }
    for(const k of NC.list()){ const full = isFull(k); if(zones.has(k.parcelId) || made || !(full || NC.built(k.parcelId))) continue; const F = NC.frame(k.parcelId); if(!F || (full ? edge(k.parcelId, c.x, c.z) < -2600 : hyp(F.p.x - c.x, F.p.z - c.z, Math.max(0, c.y - F.y) * 0.8) > NEAR)) continue; made++; open(k, F); }
  }
  // (a country whose name or flag changed keeps its game; another game, or an upgrade, makes it again)
  CG.sig = (c)=> [c.gameKind, c.gameId, c.tier, c.game && c.game.playable ? 1 : 0, isFull(c) ? c.worldMode + c.biomeStyle + (c.region || '') : ''].join('|');
  function open(c, F){
    const kind = CG.kindOf(c), z = { id: c.parcelId, c, F, kind, full: isFull(c), sig: CG.sig(c), g: new THREE.Group(), own: 'g' + c.parcelId, mode: CG.modes[kind], M: window.NeoCountries.matsOf(c), off: [], dead: false };
    z.toL = (X, Z)=>{ const dx = X - F.p.x, dz = Z - F.p.z; return { x: dx * F.c - dz * F.n, z: dx * F.n + dz * F.c }; }; zones.set(z.id, z); S.scene.add(z.g);
    try{ z.mode.open(z); }catch(e){ console.warn('[Neoblox] game in ' + c.countryName + ':', e); } return z;
  }
  function close(z){
    if(z.dead) return; if(z.leave) try{ z.leave(true); }catch(e){ console.warn(e); } z.dead = true; zones.delete(z.id); try{ if(z.close) z.close(); }catch(e){ console.warn(e); } z.off.forEach(f=>{ try{ f(); }catch(e){} });
    const K = AV.kit; if(S){ S.scene.remove(z.g); K.unsolid(z.own); K.undeck(z.own); } wipe(z.g);
  }
  // everything in a group that isn't shared (userData.keep) goes back
  const wipe = CG.wipe = function(o){ o.traverse(n=>{ if(n.isInstancedMesh && n.dispose) n.dispose(); if(n.geometry && !n.geometry.userData.keep && S && S.own.indexOf(n.geometry) < 0) AV.free(n.geometry); if(n.material) (Array.isArray(n.material) ? n.material : [n.material]).forEach(m=>{ if(m.userData && m.userData.cg){ if(m.userData.tex) m.userData.tex.dispose(); m.dispose(); } }); }); if(o.parent) o.parent.remove(o); };
  // a material that belongs to one zone (given back with it, not at the end of the lobby)
  CG.mine = (m, tex)=>{ m.userData.cg = true; if(tex) m.userData.tex = tex; const i = S.own ? S.own.indexOf(m) : -1; if(i >= 0) S.own.splice(i, 1); return m; };
  const me = CG.me = ()=> App.player && !AV.focus ? App.player.pos : null;

  // ================================================================== the block games
  // the blocks everyone's games are made of, drawn many at a time
  let shared = null; function shapes(){
    if(shared) return shared; const keep = (g)=>{ g.userData.keep = true; return g; }, box = new THREE.BoxGeometry(1, 1, 1), I = box.index.array, out = []; for(const [a, b] of [[0, 12], [24, 36], [12, 18], [18, 24]]) for(let i = a; i < b; i++) out.push(I[i]); box.setIndex(out); box.clearGroups(); box.addGroup(0, 24, 0); box.addGroup(24, 6, 1); box.addGroup(30, 6, 2);
    const plain = new THREE.BoxGeometry(1, 1, 1); plain.clearGroups(); const cube = new THREE.BoxGeometry(1, 1, 1); cube.translate(0, 0.5, 0); return shared = { box3: keep(box), box1: keep(plain), cube: keep(cube), plane: keep(new THREE.PlaneGeometry(1, 1)), ring: keep(new THREE.CylinderGeometry(1, 1, 1, 28, 1, true).translate(0, 0.5, 0)) };
  }
  CG.shapes = shapes;
  // the blocks that do something, with a look of their own: lava that flows, pads that pulse, checkpoints with a lit edge
  const VG = { vpars: 'varying vec3 vG;', vert: `
      #ifdef USE_INSTANCING
        vG = (instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        vG = transformed;
      #endif
      `, fpars: 'varying vec3 vG;' };
  CG.special = special; function special(beh, hex){
    const col = new THREE.Color(hex).getHex(); if(beh === 'kill') return FX.mat(Object.assign({ color: col, glowC: col, always: 1.5, glow: 0.8, rough: 0.9, key: 'cgkill', frag: 'float lv = texture2D(uNoise, vG.xz * 0.13 + vG.y * 0.21 + vec2(uTime * 0.021, -uTime * 0.013)).r * 0.6 + texture2D(uNoise, vG.zx * 0.31 + vG.y * 0.4 - uTime * 0.03).g * 0.4, lk = smoothstep(0.40, 0.62, lv); diffuseColor.rgb = mix(vec3(0.035, 0.008, 0.005), diffuseColor.rgb, lk);', emis: 'totalEmissiveRadiance = totalEmissiveRadiance * (0.10 + 1.5 * lk) + vec3(1.0, 0.45, 0.08) * smoothstep(0.62, 0.78, lv) * 1.6;' }, VG));
    if(beh === 'bounce') return FX.mat(Object.assign({ color: col, glowC: col, always: 0.35, glow: 0.5, rough: 0.4, key: 'cgbounce', frag: 'vec2 bq = fract(vG.xz) - 0.5; float bw = smoothstep(0.55, 1.0, sin(length(bq) * 26.0 - uTime * 9.0)) * step(length(bq), 0.46);', emis: 'totalEmissiveRadiance += diffuseColor.rgb * bw * 1.7;' }, VG));
    return FX.mat(Object.assign({ color: col, glowC: col, always: 0.10, glow: 0.3, rough: 0.5, key: 'cgcheck', frag: 'vec2 cq = abs(fract(vG.xz) - 0.5); float ce = smoothstep(0.39, 0.46, max(cq.x, cq.y));', emis: 'totalEmissiveRadiance += diffuseColor.rgb * ce * (1.3 + 0.4 * sin(uTime * 2.4));' }, VG));
  }

  const PAD = 3;                                                   // how far outside the blocks (and the pool's rim) the game begins
  const voxel = CG.modes.voxel = {
    spot: ()=>({ x: 0, z: 64, yaw: Math.PI, pitch: -0.07 }), tower: { x: 0, z: -172, y: 470 },
    // what stands round the game in the middle of the capital (lobby-countries.js builds the town round this, and calls it with its tools)
    site(X){
      const { T, PV, L, M, quad, lane, bar, solid, flag, tree, lamp, sign, screen, c, dry, r } = X, mh = [0, 26, 34, 46, 58][T];
      if(X.full){ // (the whole biome is the game: its own blocks stand right on the land. A gate, flags, and room for your jet)
        const { w, P, y, K } = X; for(const s of [-1, 1]){ bar(s < 0 ? L.pri : L.sec, s * 17, 0, 57, 4.4, 34, 4.4, s * 0.10); bar(L.acc, s * 17, 0.4, 59.3, 0.5, 32, 0.4, s * 0.10); solid(s * 17, 57, 2.3, 2.3, 34); } bar(L.dark, 0, 24.4, 57, 31, 7.4, 1.3); for(const s of [1, -1]) sign(0, 57 + s * 0.68, s > 0 ? 0 : Math.PI, 29, 6.4, 28.1, [[c.game.title.toUpperCase(), 0.40, 0.50, '#ffffff', c.accentColor], [s > 0 ? 'THE MAIN COURSE' : 'The game goes on, all the way to the border', 0.80, 0.19, c.accentColor]]); for(let q = 0; q < 12; q++){ const a = q / 12 * 6.283 + 0.26; if(Math.cos(a) > 0.9) continue; flag(Math.sin(a) * 58, Math.cos(a) * 58, 20 + (q % 3) * 6, 6, a); } for(const s of [-1, 1]) screen(s * 50, 30, s * -1.05, 18); for(let q = 0; q < 22; q++){ const a = r() * 6.283, d = 66 + r() * 60; if(Math.abs(Math.sin(a) * d) < 26 && Math.cos(a) > 0 || (Math.sin(a) * d > 50 && Math.cos(a) * d > 30)) continue; tree(Math.sin(a) * d, Math.cos(a) * d, 1.1); }
        quad(PV.taxiway, 34, 82, 21, 9, 0.034); quad(PV.apron, 82, 82, 28, 22, 0.032); jets(X, 82, 110); return { free: ()=> true, end: 62 }; }
      quad(PV.plaza, 0, -3, 74, 57, 0.03); quad(PV.promenade, 0, -4, 38, 38, 0.045); for(const s of [-1, 1]){ quad(PV.lawn, s * 92, -28, 17, 80, 0, dry); quad(PV.walk, 0, s < 0 ? -86 : 0, 74, s < 0 ? 25 : 0.01, 0.0); }
      // two monoliths in the flag's colours and the game's name between them: you walk through, and you're playing
      for(const s of [-1, 1]){ bar(s < 0 ? L.pri : L.sec, s * 17, 0, 51, 4.4, mh, 4.4, s * 0.10); bar(L.acc, s * 17, 0.4, 53.3, 0.5, mh - 1.4, 0.4, s * 0.10); bar(L.acc, s * 17, mh, 51, 4.9, 0.5, 4.9, s * 0.10); solid(s * 17, 51, 2.3, 2.3, mh); } bar(L.dark, 0, mh - 9.6, 51, 31, 7.4, 1.3); bar(L.acc, 0, mh - 10, 51, 31, 0.35, 1.6); bar(L.acc, 0, mh - 2.3, 51, 31, 0.35, 1.6);
      for(const s of [1, -1]) sign(0, 51 + s * 0.68, s > 0 ? 0 : Math.PI, 29, 6.4, mh - 5.9, [[c.game.title.toUpperCase(), 0.40, 0.50, '#ffffff', c.accentColor], [s > 0 ? (c.game.author ? 'by ' + c.game.author + ' · ' : '') + 'walk in and play' : 'Capital of ' + c.countryName, 0.80, 0.19, c.accentColor]]);
      // the game's picture, floating by the plaza; flags all round it, and one or two you can't miss
      for(const [x, z, t] of [[-58, 26, 1.05], [58, 26, -1.05], [-58, -40, 0.75], [58, -40, -0.75], [-66, -8, 1.45], [66, -8, -1.45]].slice(0, T * 2)) screen(x, z, t, 18); for(let q = -2; q <= 2; q++) if(q) flag(q * 19, -56, 15, 4.6, 0); for(const s of [-1, 1]) for(const z of [-30, -4, 22]) flag(s * 46, z, 14, 4.2, s < 0 ? Math.PI : 0); const bh = [0, 44, 60, 84][T]; flag(-70, -52, bh, bh * 0.34, 0.4); if(T > 1) flag(70, -52, bh, bh * 0.34, Math.PI - 0.4);
      for(const x of [-70, 70]) for(const z of [-24, 14, 48]) lamp(x, z, x > 0 ? -Math.PI / 2 : Math.PI / 2, 1.3); for(let q = 0; q < 26; q++){ const s = q & 1 ? 1 : -1; tree(s * (80 + r() * 25), -100 + r() * 140, 1.05); } for(let q = 0; q < 12; q++) tree(-60 + q * 11, -72 - r() * 26, 1.05);
      // leave your jet right outside: a taxiway off the boulevard, room to park, a hangar, and a pad that calls a plane or a car
      quad(PV.taxiway, 34, 76, 21, 9, 0.034); quad(PV.apron, 82, 76, 28, 22, 0.032); quad(PV.lawn, -82, 82, 28, 28, 0, dry); jets(X, 82, 104); for(let q = 0; q < 14; q++) tree(-108 + r() * 52, 56 + r() * 52, 1.05); sign(52, 58, Math.PI * 0.02, 10, 2.6, 2.4, [['✈ JET PARKING', 0.52, 0.52, '#ffffff', '#4de3ff']], '#4de3ff', true); for(const s of [-1, 1]) bar(L.grey, 52 + s * 4.6, 0, 58, 0.25, 2.6, 0.25);
      return { free: (x, z, h)=> Math.abs(x) < 74 + h && z > -74 - h && z < 74 + h, end: 57, tower: voxel.tower, reach: 95 };
    },
    open(z){
      const c = z.c; if(!c.game.playable) return; const ready = (w, id)=>{ if(z.dead || !S) return; try{ build(z, w, id); }catch(e){ console.warn('[Neoblox] blocks of ' + c.game.title + ':', e); } };
      if(c.gameKind === 'builtin') ready(SKYRUSH_WORLD, null); else apiFetch('/api/worlds/' + encodeURIComponent(c.gameId)).then(w=> ready(w, c.gameId)).catch(()=>{ z.state = 'gone'; });
      z.near = (p)=> z.state === 'ready' && within(z, p, 0); z.enter = ()=> begin(z); z.leave = ()=> end(z); z.tick = (dt)=> idle(z, dt); z.close = ()=>{ if(z.full && CG.wild) CG.wild.close(z); const i = AV.surfaces.indexOf(z.surf); if(i >= 0) AV.surfaces.splice(i, 1); };
    }
  };
  // room for planes: a hangar with its doors open, and the pads (also used by the race and the arena)
  const jets = CG.jets = function(X, x, z, back){
    const { L, bar, solid, w, y, S, P, PV, f, th, own } = X, t = back ? Math.PI : 0, d = back ? -1 : 1; for(let q = -4; q <= 4; q++){ const a = q / 4 * 1.12, h = 11.5 * Math.cos(a) - 1.2; bar(L.grey, x + Math.sin(a) * 18, 0, z + d * 2, 4.9, Math.max(3, h), 13.5, 0); } bar(L.dark, x, 0, z - d * 4.9, 30, 7.4, 0.5); bar(L.acc, x, 7.7, z - d * 5.0, 31, 0.3, 0.5); bar(L.pri, x, 8.1, z - d * 4.9, 31, 2.2, 0.5); solid(x, z + d * 2, 18, 6.8, 11, t);
    const o = w(x, z - d * 28); P.disc(PV.planes, o.x, o.z, 9, y + 0.05); S.pads.push({ kind: 'plane', x: o.x, z: o.z, y, yaw: th, r: 9, f, own }); const q = w(x - 21, z - d * 42); P.disc(PV.cars, q.x, q.z, 4.2, y + 0.05); S.pads.push({ kind: 'car', x: q.x, z: q.z, y, yaw: th + Math.PI, r: 5, f, own });
  };
  // out in a biome that's a game: a spot to call a car, and one to call a plane that starts in the air. r: { own, g, bx, bz }, p: a level place (G.padAt), a: which side of it
  CG.padsAt = function(r, p, a){
    const K = AV.kit, P = K.Paver(r.bx, r.bz), at = (q, d)=> [p.x + Math.sin(q) * d, p.z + Math.cos(q) * d], c = at(a, 38), f = at(a + 0.34, 37.5); P.disc(K.PV.cars, c[0], c[1], 4.2, p.y + 0.05); P.disc(K.PV.planes, f[0], f[1], 6.4, p.y + 0.05); const m = P.mesh(); m.position.sub(r.g.position); r.g.add(m); S.pads.push({ kind: 'car', x: c[0], z: c[1], y: p.y, yaw: a, r: 5, own: r.own }, { kind: 'plane', x: f[0], z: f[1], y: p.y, yaw: a, r: 6, own: r.own, f: { sky: true, x: f[0], z: f[1], y: p.y, yaw: a } });
  };
  const solidShape = (v)=> !v.props || !v.props.nc, dull = (v)=> !v.props || (!v.props.s && !v.props.t && !v.props.nc);
  function build(z, w, id){
    const K = AV.kit, F = z.F, B = z.blocks = deserializeBlocks(w.blocks), bb = [1e9, 1e9, -1e9, -1e9, 0], grow = (x, y, zz)=>{ bb[0] = Math.min(bb[0], x); bb[1] = Math.min(bb[1], zz); bb[2] = Math.max(bb[2], x + 1); bb[3] = Math.max(bb[3], zz + 1); bb[4] = Math.max(bb[4], y + 1); }; const cells = [];
    B.forEach((v, k)=>{ const [x, y, q] = k.split(',').map(Number); cells.push([x, y, q, v, k]); grow(x, y, q); }); const sp = w.spawn || { x: 0, y: 1, z: 0 }; grow(sp.x, sp.y, sp.z); if(w.goal) grow(w.goal.x, w.goal.y, w.goal.z); if(w.baseplate){ grow(-WORLD_BOUND - 2, 0, -WORLD_BOUND - 2); grow(WORLD_BOUND + 1, 0, WORLD_BOUND + 1); }
    // the game's own corner of the plaza: its middle goes in the middle, turned like the town
    const ox = -Math.round((bb[0] + bb[2]) / 2), oz = -4 - Math.round((bb[1] + bb[3]) / 2), o = F.w(ox, oz), g = z.space = new THREE.Group(); g.position.set(o.x, F.y + 0.06, o.z); g.rotation.y = F.th; z.g.add(g); Object.assign(z, { world: w, worldId: id, bb, sp, plate: !!w.baseplate, ox, oz, cells, y0: F.y + 0.06, title: z.c.game.title });
    z.lx = (X, Z)=>{ const q = z.toL(X, Z); return { x: q.x - ox, z: q.z - oz }; }; z.wx = (x, zz)=> F.w(x + ox, zz + oz); const M = NeoCountries.matsOf(z.c);
    // how high every column is, for wheels, for other people's feet and for the way in
    z.col = new Map(); for(const [x, y, q, v] of cells) if(solidShape(v)){ const k = x + ',' + q; z.col.set(k, Math.max(z.col.get(k) || 0, y + 1)); }
    // ---- the blocks
    const L = new Map(), scripted = !!(w.scripts && w.scripts.length) || cells.some(q=> q[3].script), full = new Set(); if(!scripted) for(const [x, y, q, v] of cells){ const t = BLOCK_TYPE_BY_ID[v.type]; if(dull(v) && t.mat !== 'glass' && t.mat !== 'ice') full.add(x + ',' + y + ',' + q); }
    const hid = (x, y, q)=> full.has((x + 1) + ',' + y + ',' + q) && full.has((x - 1) + ',' + y + ',' + q) && full.has(x + ',' + (y + 1) + ',' + q) && full.has(x + ',' + (y - 1) + ',' + q) && full.has(x + ',' + y + ',' + (q + 1)) && full.has(x + ',' + y + ',' + (q - 1));
    z.inst = new Map(); for(const e of cells){ const [x, y, q, v, k] = e; if(full.size && hid(x, y, q)) continue; const t = BLOCK_TYPE_BY_ID[v.type], p = v.props || {}, hex = numToHex(hexToNum(p.c) === null ? t.color : hexToNum(p.c)), beh = t.behavior, own = beh || t.mat === 'neon', key = [v.type, p.s || 'block', p.t || 0, own ? hex : ''].join('|'); let l = L.get(key); if(!l) L.set(key, l = { t, s: p.s || 'block', a: p.t || 0, hex, own, beh, L: [] }); l.L.push([x, y, q, p.r || 0, hex, k]); }
    const H = shapes(), O = new THREE.Object3D(), col = new THREE.Color(); L.forEach(l=>{
      const box = l.s === 'block'; let geo, mat; if(l.beh && box && !l.a){ geo = H.box1; mat = special(l.beh, l.hex); CG.mine(mat); } else { const m = partMaterials(l.t.id, l.own ? l.hex : '#ffffff', l.a), same = m.box[0] === m.box[2] && m.box[0] === m.box[3]; geo = box ? (same ? H.box1 : H.box3) : partGeometry(l.s); mat = box ? (same ? m.single : [m.box[0], m.box[2], m.box[3]]) : l.s === 'wedge' ? m.box : m.single; }
      const I = new THREE.InstancedMesh(geo, mat, l.L.length); l.L.forEach(([x, y, q, r, hex, k], i)=>{ O.position.set(x + 0.5, y + 0.5, q + 0.5); O.rotation.set(0, r * Math.PI / 2, 0); O.scale.set(1, 1, 1); O.updateMatrix(); I.setMatrixAt(i, O.matrix); if(!l.own) I.setColorAt(i, col.set(hex).convertSRGBToLinear()); z.inst.set(k, { I, i }); }); I.frustumCulled = false; I.castShadow = l.a < 0.6 && l.t.mat !== 'glass'; I.receiveShadow = true; FX.dress(I); I.userData.blocks = true; g.add(I);
    });
    for(const [x, y, q, v] of cells){ const p = v.props; if(!p || !p.im) continue; const h = new THREE.Group(); addDecal(h, p.im, p.imf || 'front'); h.position.set(x + 0.5, y + 0.5, q + 0.5); h.rotation.y = (p.r || 0) * Math.PI / 2; g.add(FX.dress(h)); }
    if(!w.noSpawnPad){ const s = makeSpawnPad(); s.position.set(sp.x + 0.5, sp.y, sp.z + 0.5); g.add(FX.dress(s)); }
    if(w.goal){ const f = z.goal = makeGoalMarker(); f.position.set(w.goal.x + 0.5, w.goal.y, w.goal.z + 0.5); g.add(FX.dress(f)); const b = new THREE.Mesh(H.ring, CG.mine(FX.glow('float u = vUv.y; a = pow(1.0 - u, 1.6) * (0.55 + 0.45 * vN2) * (0.8 + 0.2 * sin(u * 60.0 - uTime * 5.0)); c = vec3(1.0, 0.74, 0.20) * a * 0.9;', {}))); b.scale.set(0.75, 38, 0.75); b.position.copy(f.position); b.renderOrder = 7; g.add(b); }
    // ---- what's under it: its own green plate — or, for a game made to fall out of, a pool of night sky you don't want to step in
    const e = 2; z.rim = null; if(z.full) z.plate = false; const strip = (m, x, y, q, a, h, b)=>{ const s = new THREE.Mesh(H.cube, m); s.position.set(x, y, q); s.scale.set(a, h, b); s.castShadow = s.receiveShadow = true; g.add(s); return s; };
    if(z.plate){ const pl = makeBaseplate(WORLD_BOUND + 2); pl.receiveShadow = true; g.add(FX.dress(pl)); const R = WORLD_BOUND + 2.15; for(const s of [-1, 1]){ strip(M.acc, 0, -0.05, s * R, R * 2 + 0.3, 0.13, 0.3); strip(M.acc, s * R, -0.05, 0, 0.3, 0.13, R * 2 + 0.3); } }
    else if(!z.full){ const [x0, z0, x1, z1] = [bb[0] - e, bb[1] - e, bb[2] + e, bb[3] + e], W = x1 - x0, D = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; z.rim = { x0, z0, x1, z1, w: 1.2, h: 0.45 };
      const pool = new THREE.Mesh(H.plane, CG.mine(FX.glow('vec2 q = vW.xz; float n = texture2D(uNoise, q * 0.021 + uTime * 0.004).r, m = texture2D(uNoise, q.yx * 0.047 - uTime * 0.006).g, st = step(0.93, texture2D(uNoise, floor(q * 5.0) * 0.137).b) * (0.5 + 0.5 * sin(uTime * 3.0 + n * 40.0)); vec2 ed = min(vUv, 1.0 - vUv) * uSz; float rm = exp(-min(ed.x, ed.y) * 0.9); c = mix(vec3(0.004, 0.006, 0.030), uC * 0.16, smoothstep(0.42, 0.72, n * 0.6 + m * 0.4)) + vec3(0.7, 0.8, 1.0) * st * 0.9 + uC * rm * 0.8; a = 1.0;', { normal: true, pars: 'uniform vec2 uSz;', uniforms: { uSz: { value: new THREE.Vector2(W, D) }, uC: { value: new THREE.Color(z.c.accentColor).convertSRGBToLinear() } } }))); pool.rotation.x = -Math.PI / 2; pool.scale.set(W, D, 1); pool.position.set(cx, 0.12, cz); g.add(pool); const rw = z.rim.w;
      for(const s of [-1, 1]){ strip(s < 0 ? M.pri : M.sec, cx, -0.1, s < 0 ? z0 - rw / 2 : z1 + rw / 2, W + rw * 2, 0.55, rw); strip(s < 0 ? M.pri : M.sec, s < 0 ? x0 - rw / 2 : x1 + rw / 2, -0.1, cz, rw, 0.55, D); strip(M.acc, cx, 0.40, s < 0 ? z0 - 0.08 : z1 + 0.08, W + 0.3, 0.09, 0.16); strip(M.acc, s < 0 ? x0 - 0.08 : x1 + 0.08, 0.40, cz, 0.16, 0.09, D + 0.3); } }
    way(z, strip, M); const m = z.rim ? z.rim.w + PAD : PAD, q = z.rim || { x0: bb[0], z0: bb[1], x1: bb[2], z1: bb[3] }; z.edge = { x0: q.x0 - m, z0: q.z0 - m, x1: q.x1 + m, z1: q.z1 + m }; for(const t of z.steps.values()) if(t.cell){ z.edge.x0 = Math.min(z.edge.x0, t.cell[0] - 1); z.edge.x1 = Math.max(z.edge.x1, t.cell[0] + 2); z.edge.z0 = Math.min(z.edge.z0, t.cell[1] - 1); z.edge.z1 = Math.max(z.edge.z1, t.cell[1] + 2); }
    // ---- something to bump into, for cars and planes (you, on foot, get the game's own rules)
    const runs = new Map(); for(const [x, y, qz, v] of cells) if(solidShape(v)){ const k = x + ',' + qz; (runs.get(k) || runs.set(k, []).get(k)).push(y); } runs.forEach((ys, k)=>{ ys.sort((a, b)=> a - b); const [x, qz] = k.split(',').map(Number), P = z.wx(x + 0.5, qz + 0.5); let a = ys[0], b = a; const put = ()=> K.solid(P.x, P.z, 0.5, 0.5, F.th, z.y0 + a, z.y0 + b + 0.95, z.own); for(let i = 1; i < ys.length; i++){ if(ys[i] === b + 1) b = ys[i]; else { put(); a = b = ys[i]; } } put(); });
    z.surf = (X, Z, y)=>{ if(Math.abs(X - F.p.x) > 70 || Math.abs(Z - F.p.z) > 70) return -Infinity; const l = z.lx(X, Z); if(l.x < z.edge.x0 || l.x > z.edge.x1 || l.z < z.edge.z0 || l.z > z.edge.z1) return -Infinity; const c = z.col.get(floor(l.x) + ',' + floor(l.z)), f = under(z, l.x, l.z); let h = f === null ? -Infinity : f; if(c !== undefined && z.y0 + c <= y + 1.15) h = Math.max(h, c); return z.y0 + h; }; AV.surfaces.push(z.surf); if(z.full && CG.wild) CG.wild.open(z); z.state = 'ready';
  }
  // the floor where there's no block: the plaza, the rim, a step of the way in (null: the pool)
  function under(z, x, q){ const s = z.steps.get(floor(x) + ',' + floor(q)); if(s) return s.y; const r = z.rim; if(!r) return 0; if(x >= r.x0 && x <= r.x1 && q >= r.z0 && q <= r.z1) return null; return x >= r.x0 - r.w && x <= r.x1 + r.w && q >= r.z0 - r.w && q <= r.z1 + r.w ? r.h : 0; }
  // can you walk to the spawn from the plaza? If not: a stair, straight out of it, on the side with the most room. If there's no room either: a pad that puts you there
  function way(z, strip, M){
    z.steps = new Map(); z.lift = null; const sp = z.sp, r = z.rim, bb = z.bb, top = (x, q)=>{ const c = z.col.get(x + ',' + q); return c === undefined ? under(z, x + 0.5, q + 0.5) : c; }, x0 = bb[0] - 5, x1 = bb[2] + 5, z0 = bb[1] - 5, z1 = bb[3] + 5, seen = new Set(), Q = [[x0, z0, 0]]; seen.add(x0 + ',' + z0); let ok = false;
    while(Q.length){ const [x, q, h] = Q.pop(); if(x === sp.x && q === sp.z && Math.abs(h - sp.y) < 1.2){ ok = true; break; } for(const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]){ const X = x + a, Y = q + b, k = X + ',' + Y; if(X < x0 || X > x1 || Y < z0 || Y > z1 || seen.has(k)) continue; const t = top(X, Y); if(t === null || t - h > 1.15) continue; seen.add(k); Q.push([X, Y, t]); } }
    if(ok) return; let best = null; for(const [a, b] of [[0, 1], [1, 0], [-1, 0], [0, -1]]){ const T = []; let x = sp.x, q = sp.z, h = sp.y, good = false; for(let n = 0; n < 46; n++){ x += a; q += b; const c = z.col.get(x + ',' + q), u = under(z, x + 0.5, q + 0.5); if(c !== undefined){ if(Math.abs(c - h) <= 1.1){ h = c; continue; } if(c > h) break; } if(u !== null && h - u <= 1.05){ good = true; break; } h = Math.max(h - 0.5, r ? r.h : 0.2); T.push([x, q, h]); } if(good && (!best || T.length < best.T.length - (best.b === 1 ? 6 : 0))) best = { T, a, b }; }
    if(best){ const wide = best.a ? [0, 1] : [1, 0]; for(const [x, q, h] of best.T) for(const s of [0, 1, -1]){ const X = x + wide[0] * s, Y = q + wide[1] * s, k = X + ',' + Y, c = z.col.get(k); if(c !== undefined && c > h - 0.05) continue; z.steps.set(k, { y: h, cell: [X, Y] }); strip(M.pri, X + 0.5, h - 0.34, Y + 0.5, 1, 0.34, 1); if(s) strip(M.acc, X + 0.5 + wide[0] * s * 0.46, h, Y + 0.5 + wide[1] * s * 0.46, wide[0] ? 0.07 : 1, 0.05, wide[1] ? 0.07 : 1); } return; }
    const L = z.lift = { x: (bb[0] + bb[2]) / 2, z: (r ? r.z1 + r.w : bb[3]) + 1.6 }, p = new THREE.Mesh(shapes().ring, M.acc); p.scale.set(1.3, 0.12, 1.3); p.position.set(L.x, 0, L.z); z.space.add(p); const b = p.clone(); b.scale.set(1.0, 0.18, 1.0); z.space.add(b);
  }
  const within = (z, p, m)=>{ if(z.full) return edge(z.id, p.x, p.z) > -m * 4; if(p.y < z.y0 - 3 || p.y > z.y0 + Math.max(WORLD_MAXY, z.bb[4]) + 26) return false; const l = z.lx(p.x, p.z), e = z.edge; return l.x > e.x0 - m && l.x < e.x1 + m && l.z > e.z0 - m && l.z < e.z1 + m; };
  function idle(z, dt){ if(z.goal && z.goal.userData.trophy){ const t = z.goal.userData.trophy; t.rotation.y += dt * 1.6; t.position.y = 1 + Math.sin(App.clockT * 2) * 0.08; } if(z.space){ const d = hyp(S.cam.x - z.F.p.x, S.cam.z - z.F.p.z, S.cam.y - z.F.y); z.space.visible = d < 2400 || L === z; }   /* (you're in there too while you play, wherever that is) */ if(z.full && z.state === 'ready' && CG.wild && (tickN & 3) === 2) CG.wild.stream(z); }

  // ================================================================== playing one: into the game's own numbers, one step of the play engine, and back
  let L = null, inn = 0; CG.live = ()=> !!L; CG.inside = ()=> inn > 0; CG.zone = ()=> L; const q0 = new THREE.Quaternion(), UP = new V3(0, 1, 0);
  function inside(fn){
    const z = L, p0 = App.player, was = { mode: App.mode, scene: App.scene, sun: App.sunLight, dome: App.skyDome }; const l = z.lx(p0.pos.x, p0.pos.z); p0.pos.set(l.x, p0.pos.y - z.y0, l.z); App.yaw -= z.F.th; App.mode = 'play'; App.scene = z.space; App.sunLight = null; App.skyDome = null; inn++;
    try{ return fn(p0); } finally { inn--; App.mode = was.mode; App.scene = was.scene; App.sunLight = was.sun; App.skyDome = was.dome; App.yaw += z.F.th; const p = App.player, w = z.wx(p.pos.x, p.pos.z); p.pos.set(w.x, p.pos.y + z.y0, w.z); }
  }
  function begin(z){
    if(L || !App.player || App.mode !== 'lobby') return; L = z; z.keep = { ui: App.worldUi, id: App.currentWorldId, data: App.currentWorldData, meshes: App.worldMeshes, group: App.blockGroup, marks: App.markers, ground: App.groundMesh };
    const gh = z.ghosts = new THREE.Group(), map = new Map(); z.twins = new Map(); z.all = []; for(const [x, y, q, v, k] of z.cells){ const m = makeBlockMesh(v.type, v.props); m.position.set(x + 0.5, y + 0.5, q + 0.5); Object.assign(m.userData, { gx: x, gy: y, gz: q, script: v.script || null, _k: k, _m: m.material, _g: m.geometry }); m.updateMatrixWorld(true); gh.add(m); map.set(k, m); z.all.push(m); }
    App.worldMeshes = map; App.blockGroup = gh; App.currentWorldData = z.world; App.currentWorldId = z.worldId; App.markers = {}; App.groundMesh = null; App.worldUi = deserializeUi(z.world.ui); goalReached = false; App.playStart = App.clockT; z.space.add(App.player.rig.group); z.t0 = App.clockT; z.stage = 1; z.won = null; z.scripted = !!(z.world.scripts && z.world.scripts.length) || z.cells.some(q=> q[3].script);
    inside((p)=>{ p.rig.group.position.copy(p.pos); if(App.emote) App.emote = null; const ry = App.player.rig.group.rotation.y - z.F.th; startExperienceState(); App.player.rig.group.rotation.y = ry; renderWorldUi(); if(window.NeoScript && z.scripted) NeoScript.start('play', z.world); });
    if(z.full && CG.wild) CG.wild.begin(z); hud(z); seen(z.c); document.body.classList.add('cg-in');
  }
  function end(z){
    if(L !== z) return; const p = App.player; try{ inside(()=>{ if(window.NeoScript) NeoScript.stop(); clearDebris(); }); }catch(e){ console.warn(e); } const out = z.dead_ = null, dead = App.hum && App.hum.dead;
    if(p && p.rig && App.scene){ if(dead){ if(p.rig.group.parent) p.rig.group.parent.remove(p.rig.group); const y = App.yaw; spawnLocalAvatar(App.scene, { x: p.pos.x, y: p.pos.y, z: p.pos.z }); App.yaw = y; } else { p.rig.group.rotation.y += z.F.th; App.scene.add(p.rig.group); p.rig.group.position.copy(p.pos); p.rig.group.visible = true; } }
    const k = z.keep; Object.assign(App, { worldUi: [], currentWorldId: null, currentWorldData: k.data || null, worldMeshes: k.meshes || null, blockGroup: k.group || null, markers: k.marks || {}, groundMesh: k.ground || null, hum: null, checkpoint: null, leaderstats: null }); renderWorldUi(); goalReached = false; L = null;
    // the blocks as they were
    z.twins.forEach(t=> dropTwin(t)); z.twins.clear(); (z.hidden || []).forEach(([I, i, m])=>{ I.setMatrixAt(i, m); I.instanceMatrix.needsUpdate = true; }); z.hidden = []; z.ghosts = null; z.all = null; if(typeof Net !== 'undefined' && Net.connected) netSend({ t: 'pstate', dead: false, stats: {} }); hud(null); document.body.classList.remove('cg-in');
  }
  // one frame of it (instead of the lobby's own walking) → true when it's done
  CG.step = function(dt){
    if(!S || App.mode !== 'lobby' || !App.player) return false; if(window.NeoBiomes && NeoBiomes.diving() && NeoBiomes.fall(dt)){ if(L) end(L); return true; } const p = App.player.pos, war = CG.modes.war; if(war && war.step && war.step(dt)) return true; if(S.veil) return false; if(L && (L.dead || AV.focus || !within(L, p, 1.5))) end(L); if(typeof vrOn === 'function' && vrOn()){ if(L) end(L); return false; }
    if(!L){ if(AV.focus) return false; for(const z of zones.values()) if(z.near && z.near(p) && !(z.wait > performance.now())){ z.enter(); break; } if(!L) return false; }
    const z = L; if(!uiBlocking()) inside((q)=>{
      if(window.NeoScript && z.scripted) NeoScript.step(dt); if(L !== z) return; updateAvatarController(dt); const me = App.player, h = App.hum; if(z.lift && h && !h.dead && hyp(q.pos.x - z.lift.x, q.pos.z - z.lift.z) < 1.3 && q.pos.y < 1){ q.pos.set(z.sp.x + 0.5, z.sp.y + 0.6, z.sp.z + 0.5); q.vel.set(0, 2, 0); try{ SFX.portal(); }catch(e){} }
      // into the pool: that's falling out of the world
      if(h && !h.dead && !z.full && me.pos.y < 0.2 && under(z, me.pos.x, me.pos.z) === null) humDie('void');
    }); else inside(()=> updateAvatarController(dt));
    if(L === z && z.full && CG.wild) CG.wild.step(z, dt, inside); if(L !== z) return true; const c = App.camera, w = z.wx(c.position.x, c.position.z); c.position.set(w.x, c.position.y + z.y0, w.z); c.quaternion.premultiply(q0.setFromAxisAngle(UP, z.F.th)); if(z.scripted) mirror(z); score(z); sendPresence(); return true;
  };
  // (asked by the play engine in index.html, in the game's numbers) the floor where there's no block — and the way there
  CG.floor = (x, q, go)=>{ if(L.full && CG.wild){ const s = L.steps.get(floor(x) + ',' + floor(q)), h = CG.wild.floor(L, x, q, go); return s ? Math.max(h, s.y) : h; } const h = under(L, x, q); return h === null ? 0.12 : h; };
  CG.voidY = ()=> L && L.full ? -1e9 : -20;                          // (how far down is out of the world: nowhere, when the world is a biome with valleys in it)
  // where you are, for other people (they're in the lobby, not in the game's numbers)
  CG.turn = ()=> L ? L.F.th : 0;
  // a mouse ray, or somebody else's place, in the game's numbers
  CG.rayIn = function(r){ if(!L || inn) return r; const z = L, l = z.lx(r.origin.x, r.origin.z); r.origin.set(l.x, r.origin.y - z.y0, l.z); r.direction.applyAxisAngle(UP, -z.F.th); return r; };
  CG.posIn = function(v){ if(!L) return v; const l = L.lx(v.x, v.z); return new V3(l.x, v.y - L.y0, l.z); };
  // a script sent you out: you're outside, and it leaves you alone for a while
  CG.kick = function(text){ const z = L; if(!z) return; end(z); z.wait = performance.now() + 8000; const w = z.F.w(0, 60); App.player.pos.set(w.x, z.F.y + 0.05, w.z); AV.toast(text); };

  // ---- what scripts change: a block that's been moved, painted, hidden or taken away stops being one of the many and gets a mesh of its own
  function hide(z, k){ const e = z.inst.get(k); if(!e) return; const m = new THREE.Matrix4(); e.I.getMatrixAt(e.i, m); (z.hidden || (z.hidden = [])).push([e.I, e.i, m]); e.I.setMatrixAt(e.i, ZERO); e.I.instanceMatrix.needsUpdate = true; } const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), tm = new THREE.Mesh();
  function coat(src){ tm.material = src; FX.dress(tm); const m = tm.material.clone(); m.userData = { nav: true }; return m; }
  function dropTwin(t){ if(t.m.parent) t.m.parent.remove(t.m); t.mats.forEach(m=> m.dispose()); }
  function twin(z, g){ const t = { m: new THREE.Mesh(g.geometry, null), src: null, mats: [], kids: 0 }; t.m.castShadow = t.m.receiveShadow = true; z.space.add(t.m); z.twins.set(g, t); return t; }
  function mirror(z){
    for(let i = z.all.length - 1; i >= 0; i--){ const g = z.all[i], u = g.userData; if(g.parent === z.ghosts && g.material === u._m && g.geometry === u._g && g.visible && !u.free) continue; hide(z, u._k); z.all.splice(i, 1); u._woke = true; }
    for(const g of z.ghosts.children){ if(g.userData._k && !g.userData._woke) continue; let t = z.twins.get(g) || twin(z, g); const m = t.m; if(t.src !== g.material){ t.mats.forEach(q=> q.dispose()); t.src = g.material; t.mats = (Array.isArray(g.material) ? g.material : [g.material]).map(coat); m.material = Array.isArray(g.material) ? t.mats : t.mats[0]; } m.geometry = g.geometry; g.updateMatrixWorld(true); m.position.copy(g.position); m.quaternion.copy(g.quaternion); m.scale.copy(g.scale); m.visible = g.visible; m.castShadow = g.castShadow; (Array.isArray(g.material) ? g.material : [g.material]).forEach((s, i)=>{ const d = t.mats[i]; d.color.copy(s.color).convertSRGBToLinear(); if(s.emissive && d.emissive) d.emissive.copy(s.emissive).convertSRGBToLinear(); d.opacity = s.opacity; if(d.transparent !== s.transparent){ d.transparent = s.transparent; d.needsUpdate = true; } d.depthWrite = s.depthWrite; });
      if(t.kids !== g.children.length){ t.kids = g.children.length; m.children.slice().forEach(q=> m.remove(q)); g.children.forEach(q=>{ if(q.isMesh) m.add(FX.dress(q.clone())); else if(q.isLight && window.NeoTB && NeoTB.Items){ const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: NeoTB.Items.glowTex(), color: q.color, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending })); s.scale.setScalar(Math.min(9, (q.distance || 8) * 0.55)); m.add(s); } }); } }
    z.twins.forEach((t, g)=>{ if(g.parent !== z.ghosts){ dropTwin(t); z.twins.delete(g); } });
  }

  // ================================================================== on the screen while you play
  let ui = null, uiAt = 0, uiSig = ''; const BEST = 'nb_cg_best', best = (k, v)=>{ let o = {}; try{ o = JSON.parse(localStorage.getItem(BEST)) || {}; }catch(e){} if(v !== undefined){ o[k] = v; try{ localStorage.setItem(BEST, JSON.stringify(o)); }catch(e){} } return o[k]; };
  function hud(z){
    if(!z){ if(ui) ui.hidden = true; const w = $('#cgWin'); if(w) w.remove(); return; } if(!ui){ ui = document.createElement('div'); ui.id = 'cgHud'; document.body.appendChild(ui); ui.addEventListener('click', (e)=>{ const b = e.target.closest('[data-a]'); if(b && L) act(b.dataset.a); }); }
    ui.hidden = false; uiSig = ''; ui.style.setProperty('--c', z.c.accentColor); ui.innerHTML = `<div class="cg-card"><span class="fl"></span><span class="tx"><b>${esc(z.title)}</b><small id="cgSub"></small></span><span class="hp"><i id="cgHp"></i><em id="cgHpT">100</em></span><button data-a="back" title="Back to your last checkpoint">↩ <span>Checkpoint</span></button>${z.full ? '<button data-a="walk" title="Get off the course and walk">🚶 <span>Walk</span></button><button data-a="core" title="Go to the main course">⚡ <span>Main course</span></button>' : '<button data-a="again" title="Start again">⟲ <span>Start again</span></button>'}</div>`; ui.querySelector('.fl').replaceWith(NeoCountries.flagEl(z.c.flag, 42)); flash('▶ ' + z.title, z.full ? 'All of ' + z.c.countryName + ' is the game: follow the lights!' : z.c.game.author ? 'by ' + z.c.game.author + ' — you\'re playing!' : 'You\'re playing!');
  }
  function act(a){ const w = $('#cgWin'); if(w) w.remove(); if(a === 'stay') return; if(a === 'walk'){ CG.wild.walk(L); return; } if(a === 'core'){ NeoCountries.goTo(L.id); return; } if(a === 'again'){ App.checkpoint = null; if(App.leaderstats && App.leaderstats.Stage) App.leaderstats.Stage = 1; goalReached = false; App.playStart = App.clockT; L.stage = 1; L.won = null; } inside(()=> humRespawn()); }
  const flash = CG.flash = function(t, sub){ let el = $('#cgFlash'); if(!el){ el = document.createElement('div'); el.id = 'cgFlash'; el.setAttribute('role', 'status'); document.body.appendChild(el); } el.innerHTML = `<b>${esc(t)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); clearTimeout(flash.t); flash.t = setTimeout(()=> el.classList.remove('on'), 2600); };
  function score(z){
    const h = App.hum, st = App.leaderstats && App.leaderstats.Stage || 1; if(st > z.stage){ z.stage = st; flash('✅ Checkpoint', 'Stage ' + st); } if(h && h.dead && !z.was){ z.was = true; flash('💥 Oof!', 'Back in a moment…'); } else if(h && !h.dead) z.was = false;
    const now = performance.now(); if(!ui || now - uiAt < 90) return; uiAt = now; const s = Object.entries(App.leaderstats || {}).slice(0, 3).map(([k, v])=> k + ' ' + v).join(' · '), t = z.won ? z.won : App.clockT - App.playStart, sig = z.full && CG.wild && !z.coreIn ? CG.wild.line(z) : (z.world.goal ? '⏱ ' + (+t).toFixed(1) + 's' : '🎮 Playing') + (s ? ' · ' + s : ''); if(sig !== uiSig){ uiSig = sig; $('#cgSub', ui).textContent = sig; } if(h){ const k = clamp(h.health / h.maxHealth, 0, 1); $('#cgHp', ui).style.width = k * 100 + '%'; $('#cgHp', ui).style.background = k > 0.5 ? '#3ddc6b' : k > 0.25 ? '#f5b82e' : '#ff4d3d'; $('#cgHpT', ui).textContent = Math.ceil(h.health); }
  }
  // you got to the finish (index.html: checkGoal). Nobody's sent anywhere
  CG.onGoal = function(secs){
    const z = L; if(!z) return; const t = parseFloat(secs), k = String(z.worldId || 'sky'), b = best(k), rec = b === undefined || t < b; if(rec) best(k, t); z.won = t; fanfare(); if(window.RbxHud) try{ RbxHud.onWin(secs); }catch(e){}
    const old = $('#cgWin'); if(old) old.remove(); const w = document.createElement('div'); w.id = 'cgWin'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'You finished'); w.style.setProperty('--c', z.c.accentColor); w.innerHTML = `<span class="fl"></span><small>${esc(z.c.countryName)}</small><b>🏆 You beat ${esc(z.title)}!</b><p>${t.toFixed(1)}s${rec ? ' · <u>new best!</u>' : ' · best ' + (+b).toFixed(1) + 's'}</p><div><button data-a="again">⟲ Again from the start</button>${App.checkpoint ? '<button data-a="back">↩ Last checkpoint</button>' : ''}<button data-a="stay" class="go">Keep exploring</button></div>`; w.querySelector('.fl').replaceWith(NeoCountries.flagEl(z.c.flag, 84)); w.addEventListener('click', (e)=>{ const q = e.target.closest('[data-a]'); if(q && L) act(q.dataset.a); }); document.body.appendChild(w); try{ if(document.pointerLockElement) document.exitPointerLock(); }catch(e){}
    if(typeof Net !== 'undefined' && window.NeoCountries && apiFetch) apiFetch('/api/countries/' + encodeURIComponent(z.id) + '/visit', { method: 'POST', body: JSON.stringify({ finished: true }) }).then(r=>{ if(r && r.finishes !== undefined) z.c.finishes = r.finishes; }).catch(()=>{});
  };
  const fanfare = CG.fanfare = function(){ try{ const c = FX.ac(); if(!c || c.state !== 'running') return; const v = 0.09 * FX.vol(), t = c.currentTime; if(v <= 0) return; [[523.25, 0, 0.16], [659.25, 0.14, 0.16], [783.99, 0.28, 0.16], [1046.5, 0.42, 0.75], [783.99, 0.42, 0.7], [659.25, 0.42, 0.7], [1318.5, 0.62, 0.8]].forEach(([f, at, len])=>{ const o = c.createOscillator(), g = c.createGain(), b = c.createBiquadFilter(); o.type = 'sawtooth'; b.type = 'lowpass'; b.frequency.value = 2600; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(v, t + at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + at + len); o.connect(b); b.connect(g); g.connect(c.destination); o.start(t + at); o.stop(t + at + len + 0.05); }); }catch(e){} };
  // the country's visitor counter (the server decides what counts)
  const seenAt = new Map(), seen = CG.visit = function(c){ const now = Date.now(); if(now - (seenAt.get(c.parcelId) || 0) < 60000) return; seenAt.set(c.parcelId, now); apiFetch('/api/countries/' + encodeURIComponent(c.parcelId) + '/visit', { method: 'POST', body: '{}' }).then(r=>{ if(r && r.visits !== undefined) c.visits = r.visits; }).catch(()=>{}); };

  // ================================================================== part of the lobby
  AV.mods.push({ kind: 'cgames', start(s){ S = s; Object.values(CG.modes).forEach(m=> m.start && m.start(s)); },
    tick(dt){ if(!S) return; if(++tickN % 8 === 1) stream(); for(const z of zones.values()) if(z.tick) z.tick(dt); },
    stop(){ if(L) end(L); [...zones.values()].forEach(close); Object.values(CG.modes).forEach(m=> m.stop && m.stop()); if(CG.wild) CG.wild.stop(); AV.surfaces.length = 0; hud(null); const f = $('#cgFlash'); if(f) f.classList.remove('on'); S = null; },
    leave(){ if(L) end(L); Object.values(CG.modes).forEach(m=> m.leave && m.leave()); },
    here(p){ let b = null; for(const z of zones.values()) if(z.here){ const h = z.here(p); if(h && (!b || h.d < b.d)) b = h; } return b; }, gate(){ for(const z of zones.values()) if(z.gate){ const h = z.gate(); if(h) return h; } return null; } });
  CG.busy = ()=> !!L || Object.values(CG.modes).some(m=> m.on && m.on());
  CG._ = { zones, build, begin, end, under, within, inside, best };                                                                                       // (for the tests)
})();
