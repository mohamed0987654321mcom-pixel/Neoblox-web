// rbx/tb-lobby.js — the Thunder Battle lobby (NeoTB.Lobby) and your progress (NeoTB.Progress).
//  - Lobby: a stone plaza on a headland at dusk. You stand on a glowing pad; three more pads are for
//    your party (party members stand on them). Woods on both sides; behind you the meadow runs down
//    to the sea, and out across it is the island (small and far away — before Ultimate Royale's
//    start, the one old island; after it, the new world), with a storm orb crackling with lightning
//    in the sky above it (Ultimate: a purple night and the meteor). Clouds, fireflies. Each frame it
//    says where things are on screen, so the menu can put the name tag, the + buttons and the clock
//    right on them. The Ultimate Royale live event plays here too (L.royale → tb-event.js).
//  - Progress: XP and levels, four daily quests (new ones every midnight, the same for everyone),
//    and career stats. Kept on this device: it's just for show and never changes a match.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {};
  const V3 = THREE.Vector3;
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v;
  const lerp = (a, b, t)=> a + (b - a) * t;
  function rng(seed){ let s = seed >>> 0; return ()=>{ s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function cv(w, h, draw){ const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; }

  // ================================================================== PROGRESS
  const P = TB.Progress = {};
  const KEY = 'tb_prog', XP_LV = 1000;
  const QUESTS = P.QUESTS = [
    { id: 'kills3', kind: 'kills', n: 3, xp: 400, t: 'Eliminate 3 opponents' },
    { id: 'kills6', kind: 'kills', n: 6, xp: 700, t: 'Eliminate 6 opponents' },
    { id: 'play2', kind: 'matches', n: 2, xp: 300, t: 'Play 2 matches' },
    { id: 'play4', kind: 'matches', n: 4, xp: 500, t: 'Play 4 matches' },
    { id: 'top10', kind: 'top10', n: 1, xp: 400, t: 'Finish in the top 10' },
    { id: 'top5', kind: 'top5', n: 2, xp: 600, t: 'Finish in the top 5 twice' },
    { id: 'win', kind: 'wins', n: 1, xp: 900, t: 'Win a match' },
    { id: 'chests4', kind: 'chests', n: 4, xp: 350, t: 'Open 4 chests' },
    { id: 'chests8', kind: 'chests', n: 8, xp: 550, t: 'Open 8 chests' },
    { id: 'dmg500', kind: 'dmg', n: 500, xp: 350, t: 'Deal 500 damage to opponents' },
    { id: 'dmg1500', kind: 'dmg', n: 1500, xp: 650, t: 'Deal 1,500 damage to opponents' },
    { id: 'build15', kind: 'builds', n: 15, xp: 300, t: 'Build 15 pieces' },
    { id: 'build40', kind: 'builds', n: 40, xp: 550, t: 'Build 40 pieces' },
    { id: 'heal3', kind: 'heals', n: 3, xp: 300, t: 'Use 3 healing or shield items' },
    { id: 'ult1', kind: 'ult', n: 1, xp: 450, t: 'Play a match of Thunder Battle Ultimate' },
    { id: 'online1', kind: 'online', n: 1, xp: 450, t: 'Play an online match' },
    { id: 'surv6', kind: 'survive', n: 360, xp: 450, t: 'Survive 6 minutes in one match', time: true },
  ];
  const QBY = {}; QUESTS.forEach(q=> QBY[q.id] = q);
  const dayKey = (d)=>{ d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  function todays(day){
    // the same four for everyone on a day, each a different kind of thing to do
    let h = 2166136261; for(const ch of day) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    const r = rng(h), pool = QUESTS.slice(), out = [], kinds = new Set();
    while(out.length < 4 && pool.length){ const q = pool.splice((r() * pool.length) | 0, 1)[0]; if(kinds.has(q.kind)) continue; kinds.add(q.kind); out.push({ id: q.id, p: 0, done: false }); }
    return out;
  }
  let st = null;
  function load(){
    if(!st){
      try{ st = JSON.parse(localStorage.getItem(KEY) || 'null'); }catch(e){ st = null; }
      if(!st || typeof st !== 'object') st = {};
      st.xp = Math.max(0, +st.xp || 0);
      st.stats = Object.assign({ matches: 0, top10: 0, dmg: 0, chests: 0, builds: 0, heals: 0, time: 0 }, st.stats || {});
      if(!Array.isArray(st.quests)) st.quests = [];
    }
    const d = dayKey();
    if(st.day !== d || !st.quests.every(q=> QBY[q.id])){ st.day = d; st.quests = todays(d); save(); }
    return st;
  }
  function save(){ try{ localStorage.setItem(KEY, JSON.stringify(st)); }catch(e){} }
  P.level = (xp)=>{ xp = xp == null ? load().xp : xp; const lv = Math.min(999, 1 + Math.floor(xp / XP_LV)); return { lv, into: lv >= 999 ? XP_LV : xp % XP_LV, need: XP_LV, xp }; };
  P.stats = ()=> load().stats;
  P.quests = ()=> load().quests.map(q=> Object.assign({}, QBY[q.id], { p: q.p, done: q.done }));
  P.resetIn = ()=>{ const n = new Date(), m = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1); return m - n; };
  // a match is over (or you left it): what you did → stats, quest progress, XP
  //   r: { kills, place, won, dmg, chests, builds, heals, alive (s), ult, online, left, noXp }
  P.match = function(r){
    const s = load(), lv0 = P.level(s.xp).lv, done = [];
    const finished = !r.left;
    const add = { kills: r.kills | 0, dmg: Math.round(r.dmg || 0), chests: r.chests | 0, builds: r.builds | 0, heals: r.heals | 0,
      matches: finished ? 1 : 0, top10: finished && r.place <= 10 ? 1 : 0, top5: finished && r.place <= 5 ? 1 : 0, wins: finished && r.won ? 1 : 0,
      ult: finished && r.ult ? 1 : 0, online: finished && r.online ? 1 : 0 };
    s.stats.matches += add.matches; s.stats.top10 += add.top10; s.stats.dmg += add.dmg; s.stats.chests += add.chests;
    s.stats.builds += add.builds; s.stats.heals += add.heals; s.stats.time += Math.round(r.alive || 0);
    s.stats.ended = (s.stats.ended || 0) + (r.ended | 0);
    let xp = 0;
    if(!r.noXp){
      xp += add.kills * 40 + Math.min(150, Math.floor(add.dmg / 20));
      if(finished){ xp += 80; if(r.place <= 10) xp += (11 - r.place) * 15; if(r.won) xp += 300; }
      // ending an Ultimate's run (more for a higher level)
      xp += Math.max(0, Math.min(3000, r.endedXp | 0));
      s.quests.forEach(q=>{
        if(q.done) return;
        const def = QBY[q.id];
        q.p = def.kind === 'survive' ? Math.max(q.p, Math.round(r.alive || 0)) : q.p + (add[def.kind] || 0);
        if(q.p >= def.n){ q.p = def.n; q.done = true; xp += def.xp; done.push(def); }
      });
    }
    const matchXp = xp - done.reduce((a, q)=> a + q.xp, 0);
    s.xp += xp; save();
    return { xp, matchXp, quests: done, lv0, lv: P.level(s.xp).lv };
  };
  P._reset = ()=>{ st = null; try{ localStorage.removeItem(KEY); }catch(e){} };

  // ================================================================== THE LOBBY SCENE
  // api: { myRig(), remoteRig(member), animate(rig, t, opts), shadows() }
  TB.Lobby = function(api){
    const sc = new THREE.Scene(), texs = [], tex = (c, rep)=>{ const t = new THREE.CanvasTexture(c); if(rep){ t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); } texs.push(t); return t; };
    const cam = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 4000);
    const L = { scene: sc, camera: cam, t: 0, ult: null, party: [], royaleState: 'idle', anchors: { me: null, pads: [], heads: [], orb: null } };
    const r = rng(7);
    const lam = (c, o)=> new THREE.MeshLambertMaterial(Object.assign({ color: c }, o || {}));

    // ---- sky: a gradient dome, clouds, stars (Ultimate)
    const skyC = (ult)=> cv(8, 512, (x, w, h)=>{
      const g = x.createLinearGradient(0, 0, 0, h);   // (top of the canvas = top of the sky; the middle = the horizon)
      if(ult){ [[0, '#04020f'], [0.22, '#140734'], [0.4, '#3d1172'], [0.48, '#9a3fd0'], [0.5, '#d28af0'], [0.53, '#2c0f4e'], [1, '#0d0520']].forEach(s=> g.addColorStop(s[0], s[1])); }
      else { [[0, '#22186a'], [0.2, '#4630a6'], [0.36, '#8a64d8'], [0.46, '#d9a3e6'], [0.5, '#ffc6d9'], [0.53, '#7d6ab8'], [1, '#2a2050']].forEach(s=> g.addColorStop(s[0], s[1])); }
      x.fillStyle = g; x.fillRect(0, 0, w, h);
    });
    const skyN = tex(skyC(false)), skyU = tex(skyC(true));
    const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 16), new THREE.MeshBasicMaterial({ map: skyN, side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.renderOrder = -10; sc.add(sky);
    const cloudT = tex(cv(256, 128, (x)=>{
      for(let n = 0; n < 16; n++){ const px = 40 + r() * 176, py = 50 + r() * 40, rr = 22 + r() * 34; const g = x.createRadialGradient(px, py, 0, px, py, rr); g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 128); }
    }));
    const clouds = [];
    for(let n = 0; n < 9; n++){
      const col = n % 3 ? 0xffd2ec : 0xd9c4ff, m = new THREE.SpriteMaterial({ map: cloudT, color: col, transparent: true, opacity: 0.75, fog: false, depthWrite: false });
      const s = new THREE.Sprite(m); const a = -1.3 + n * 0.33 + r() * 0.2, d = 210 + r() * 50;
      s.position.set(Math.sin(a) * d, 22 + r() * 40, -Math.cos(a) * d); s.scale.set(90 + r() * 70, 30 + r() * 20, 1); s.renderOrder = -9;
      s.userData.v = 0.4 + r() * 0.6; s.userData.c = col; sc.add(s); clouds.push(s);
    }
    const starG = new THREE.BufferGeometry(), sp = new Float32Array(600 * 3);
    for(let n = 0; n < 600; n++){ const a = r() * Math.PI * 2, e = 0.08 + r() * 1.3, d = 280; sp[n * 3] = Math.cos(a) * Math.cos(e) * d; sp[n * 3 + 1] = Math.sin(e) * d; sp[n * 3 + 2] = Math.sin(a) * Math.cos(e) * d; }
    starG.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    const stars = new THREE.Points(starG, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85, depthWrite: false }));
    stars.renderOrder = -8; sc.add(stars);
    sc.fog = new THREE.Fog(0xb791d8, 60, 1500);

    // ---- light
    const hemi = new THREE.HemisphereLight(0xd8c8ff, 0x3a2a4a, 0.8); sc.add(hemi);
    const sun = new THREE.DirectionalLight(0xffdcc0, 1.0); sun.position.set(6, 10, 8);
    sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 30 }); sun.shadow.bias = -0.0015;
    sc.add(sun, sun.target);
    const rim = new THREE.DirectionalLight(0xb36bff, 0.9); rim.position.set(-6, 5, -6); sc.add(rim);
    const padLight = new THREE.PointLight(0x5cf0ff, 0.9, 5, 2); padLight.position.set(0, 0.6, 0.9); sc.add(padLight);

    // ---- ground: grass, a stone plaza, the pads
    const grassT = tex(cv(128, 128, (x)=>{ x.fillStyle = '#4c8a3c'; x.fillRect(0, 0, 128, 128); for(let n = 0; n < 900; n++){ x.fillStyle = r() < 0.5 ? 'rgba(30,70,30,0.35)' : 'rgba(140,200,90,0.25)'; x.fillRect(r() * 128, r() * 128, 2, 2 + r() * 3); } }), 60);
    const LAND = 112;
    const grass = new THREE.Mesh(new THREE.CircleGeometry(LAND, 64), lam(0xffffff, { map: grassT })); grass.rotation.x = -Math.PI / 2; grass.position.y = -0.32; grass.receiveShadow = true; sc.add(grass);
    const beach = new THREE.Mesh(new THREE.RingGeometry(LAND - 0.5, LAND + 16, 64), lam(0xcdb79a)); beach.rotation.x = -Math.PI / 2; beach.position.y = -0.55; sc.add(beach);
    const seaM = new THREE.MeshPhongMaterial({ color: 0x2c3570, specular: 0xffc0e6, shininess: 70 });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000).rotateX(-Math.PI / 2), seaM); sea.position.y = -0.8; sc.add(sea);
    const stoneT = tex(cv(256, 256, (x)=>{
      x.fillStyle = '#c3c0cc'; x.fillRect(0, 0, 256, 256);
      for(let i = 0; i < 4; i++) for(let j = 0; j < 4; j++){ const v = 180 + r() * 30 | 0; x.fillStyle = `rgb(${v},${v - 3},${v + 8})`; x.fillRect(i * 64 + 2, j * 64 + 2, 60, 60); }
      for(let n = 0; n < 500; n++){ x.fillStyle = 'rgba(70,60,90,0.08)'; x.fillRect(r() * 256, r() * 256, 2, 2); }
    }), 5);
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(8.5, 64), new THREE.MeshStandardMaterial({ map: stoneT, color: 0x737a90, roughness: 0.85, metalness: 0.05 }));
    plaza.rotation.x = -Math.PI / 2; plaza.position.y = -0.27; plaza.receiveShadow = true; sc.add(plaza);
    const edge = new THREE.Mesh(new THREE.RingGeometry(8.5, 9.1, 64), new THREE.MeshStandardMaterial({ color: 0x8a86a0, roughness: 0.9 })); edge.rotation.x = -Math.PI / 2; edge.position.y = -0.26; sc.add(edge);
    const padT = tex(cv(256, 256, (x)=>{ const g = x.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(0.6, 'rgba(120,240,255,0.6)'); g.addColorStop(0.9, 'rgba(90,230,255,1)'); g.addColorStop(1, 'rgba(90,230,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); }));
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.36, 0.26, 48), new THREE.MeshStandardMaterial({ color: 0x3a3f5c, roughness: 0.35, metalness: 0.6 })); pad.position.y = -0.13; pad.receiveShadow = true; sc.add(pad);
    const padGlow = new THREE.Mesh(new THREE.CircleGeometry(1.22, 48), new THREE.MeshBasicMaterial({ map: padT, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    padGlow.rotation.x = -Math.PI / 2; padGlow.position.y = 0.006; sc.add(padGlow);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.27, 0.035, 8, 64), new THREE.MeshBasicMaterial({ color: 0x7ff3ff })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.01; sc.add(ring);
    // your party's pads: one on the left, two on the right
    const PADS = [new V3(-2.15, 0, -1.8), new V3(1.95, 0, -1.6), new V3(3.6, 0, -2.9)];
    const sideM = new THREE.MeshStandardMaterial({ color: 0xd9dce8, roughness: 0.3, metalness: 0.5, emissive: 0x2a2a3a }), sideRim = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 });
    PADS.forEach(p=>{
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.02, 0.16, 40), sideM); m.position.set(p.x, -0.19, p.z); m.receiveShadow = true; sc.add(m);
      const rr = new THREE.Mesh(new THREE.TorusGeometry(0.97, 0.022, 6, 48), sideRim); rr.rotation.x = Math.PI / 2; rr.position.set(p.x, -0.11, p.z); sc.add(rr);
    });

    // ---- the clearing: trees, rocks, hills, houses
    const mg = TB.World && TB.World.mergeGeoms;
    const pineG = (function(){ const a = new THREE.ConeGeometry(2.6, 4.2, 8); a.translate(0, 4.6, 0); const b = new THREE.ConeGeometry(2.0, 3.6, 8); b.translate(0, 6.8, 0); const c = new THREE.ConeGeometry(1.3, 2.8, 8); c.translate(0, 8.8, 0); return mg([a, b, c]); })();
    const roundG = (function(){ const a = new THREE.IcosahedronGeometry(2.6, 1); a.translate(0, 5.2, 0); const b = new THREE.IcosahedronGeometry(1.8, 1); b.translate(1.4, 4.4, 0.6); const c = new THREE.IcosahedronGeometry(1.7, 1); c.translate(-1.2, 4.6, -0.7); return mg([a, b, c]); })();
    const trunkG = new THREE.CylinderGeometry(0.32, 0.46, 3.2, 7); trunkG.translate(0, 1.6, 0);
    const spots = [];
    const spot = (x, z, sMin, sMax)=>{ if(spots.some(s=> Math.hypot(s.x - x, s.z - z) < 5.5)) return; spots.push({ x, z, s: sMin + r() * (sMax - sMin), a: r() * 6.3, pine: r() < 0.55 }); };
    // woods on both sides (behind you, the meadow runs down to the sea)…
    for(let tries = 0; spots.length < 90 && tries < 4000; tries++){
      const side = r() < 0.5 ? -1 : 1, a = side * (0.62 + r() * 1.0), d = 30 + r() * 72, x = Math.sin(a) * d, z = -Math.cos(a) * d - 2;
      if(x > 38 && x < 76 && z < -36 && z > -78) continue;      // (the houses)
      spot(x, z, 0.85, 1.35);
    }
    // … and a few nearer, out to the sides (framing you)
    for(let tries = 0, n = 0; n < 14 && tries < 400; tries++){ const x = (r() < 0.5 ? -1 : 1) * (18 + r() * 12), z = -8 - r() * 14; const k = spots.length; spot(x, z, 0.7, 1.05); if(spots.length > k) n++; }
    const inst = (geo, mat, list)=>{
      const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length)), o = new THREE.Object3D();
      list.forEach((s, i)=>{ o.position.set(s.x, -0.3, s.z); o.rotation.set(0, s.a, 0); o.scale.setScalar(s.s); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
      m.count = list.length; sc.add(m); return m;
    };
    inst(trunkG, lam(0x6e4a30), spots);
    inst(pineG, lam(0x2c6b3c), spots.filter(s=> s.pine));
    inst(roundG, lam(0x4f9440), spots.filter(s=> !s.pine));
    const rockG = new THREE.DodecahedronGeometry(1.4, 0); rockG.scale(1.2, 0.8, 1);
    const rockM = new THREE.MeshStandardMaterial({ color: 0x6c6878, roughness: 0.95, flatShading: true });
    [[-10.5, -15, 3.4, 0.4], [-13.5, -19, 2.2, 1.2], [15.5, -19, 1.6, 2], [-5.5, -20, 1, 0.5], [17, -15, 0.9, 1]].forEach(([x, z, s, a])=>{ const m = new THREE.Mesh(rockG, rockM); m.position.set(x, s * 0.5 - 0.3, z); m.scale.setScalar(s); m.rotation.y = a; m.castShadow = true; sc.add(m); });
    const hillM = lam(0x3f6d48);
    [[-420, -330, 120, 26, 70], [-300, -520, 90, 18, 60], [560, -380, 130, 30, 70], [420, -260, 70, 16, 50], [-620, -120, 110, 22, 80]].forEach(([x, z, sx, sy, sz])=>{ const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), hillM); m.position.set(x, -2, z); m.scale.set(sx, sy, sz); sc.add(m); });
    const wallM = lam(0xeadfcd), roofM = lam(0xa54c3c), winM = new THREE.MeshBasicMaterial({ color: 0xffd98a }), doorM = lam(0x6b4a33);
    [[52, -46, 0.4], [63, -57, -0.3], [46, -67, 0.9]].forEach(([x, z, a])=>{
      const g = new THREE.Group();
      const w = new THREE.Mesh(new THREE.BoxGeometry(5, 3.4, 5), wallM); w.position.y = 1.4; g.add(w);
      const rf = new THREE.Mesh(new THREE.ConeGeometry(4.3, 2.4, 4), roofM); rf.position.y = 4.3; rf.rotation.y = Math.PI / 4; g.add(rf);
      [[-1.2, 1.8], [1.2, 1.8]].forEach(([wx, wy])=>{ const wi = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.8), winM); wi.position.set(wx, wy, 2.51); g.add(wi); });
      const d = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.6), doorM); d.position.set(0, 0.5, 2.52); g.add(d);
      g.position.set(x, -0.3, z); g.rotation.y = a; sc.add(g);
    });

    // ---- the storm orb in the sky (Ultimate: the meteor)
    const glowT = TB.Items && TB.Items.glowTex ? TB.Items.glowTex() : null;
    const orb = new THREE.Group(); orb.position.set(11.5, 8.2, -34); sc.add(orb);
    const crackT = tex(cv(512, 256, (x)=>{
      x.fillStyle = '#000'; x.fillRect(0, 0, 512, 256); x.lineCap = 'round';
      for(let n = 0; n < 34; n++){ let px = r() * 512, py = r() * 256; x.strokeStyle = n % 4 ? '#b77cff' : '#ffe0ff'; x.lineWidth = 1 + r() * 3; x.beginPath(); x.moveTo(px, py); for(let k = 0; k < 7; k++){ px += (r() - 0.5) * 70; py += (r() - 0.5) * 50; x.lineTo(px, py); } x.stroke(); }
    }));
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(4.2, 3), new THREE.MeshStandardMaterial({ color: 0x231040, roughness: 0.35, metalness: 0.55, emissive: 0xffffff, emissiveMap: crackT, emissiveIntensity: 1.1, fog: false }));
    orb.add(ball);
    const halo = glowT ? new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: 0x9d4dff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })) : new THREE.Object3D();
    halo.scale.set(26, 26, 1); orb.add(halo);
    const rings = [0, 1].map(i=>{ const m = new THREE.Mesh(new THREE.TorusGeometry(6.2 + i * 1.3, 0.07, 6, 96), new THREE.MeshBasicMaterial({ color: i ? 0xff8ae2 : 0xc08bff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); m.rotation.set(1.2 + i * 0.5, 0.3, i * 0.8); orb.add(m); return m; });
    const bolts = [0, 1, 2].map(()=>{ const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3)); const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xf0dcff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); l.visible = false; l.userData.t = 0; sc.add(l); return l; });
    function zap(l){
      const a = l.geometry.attributes.position, p = new V3().copy(orb.position), dir = new V3((Math.random() - 0.5) * 1.6, -1, (Math.random() - 0.5) * 0.6).normalize();
      p.addScaledVector(dir, 4);
      const end = p.clone().addScaledVector(dir, 10 + Math.random() * 8);
      for(let n = 0; n < 14; n++){ const k = n / 13, q = p.clone().lerp(end, k); if(n && n < 13){ q.x += (Math.random() - 0.5) * 1.8; q.y += (Math.random() - 0.5) * 1.2; q.z += (Math.random() - 0.5) * 1.2; } a.setXYZ(n, q.x, q.y, q.z); }
      a.needsUpdate = true; l.visible = true; l.userData.t = 0.07 + Math.random() * 0.12;
    }
    let met = null;

    // ---- the island, far out across the sea (under the orb); Ultimate Royale's start splits it
    L.world = TB.Event && TB.World.colorAt && !window.__noMini ? TB.Event.miniWorld(0.3, 3.6) : null;
    if(L.world){ L.world.group.position.set(130, -0.85, -520); L.world.group.rotation.y = Math.PI / 4; sc.add(L.world.group); }
    // ---- where the meteor hits the lobby (it stays there after, glowing)
    L.hitSpot = new V3(-3.8, -0.3, -10.5);
    L.crater = new THREE.Group(); L.crater.position.copy(L.hitSpot); L.crater.visible = false; sc.add(L.crater);
    L.craterParent = sc;
    {
      const crT = tex(cv(256, 256, (x)=>{ const g = x.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, 'rgba(255,215,255,1)'); g.addColorStop(0.18, 'rgba(180,80,255,0.95)'); g.addColorStop(0.36, 'rgba(36,14,46,0.95)'); g.addColorStop(0.72, 'rgba(40,28,36,0.5)'); g.addColorStop(1, 'rgba(40,28,36,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); }));
      const dec = new THREE.Mesh(new THREE.PlaneGeometry(7, 7).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: crT, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
      dec.position.y = 0.04; L.crater.add(dec);
      // the meteor, stuck in the ground and still glowing (its own simple rock: a lumpy ball with glowing cracks)
      const rg = new THREE.IcosahedronGeometry(0.85, 1), rp = rg.attributes.position;
      for(let n = 0; n < rp.count; n++){ const k = 0.8 + ((n * 7919) % 97) / 97 * 0.4; rp.setXYZ(n, rp.getX(n) * k, rp.getY(n) * k, rp.getZ(n) * k); }
      rg.computeVertexNormals();
      const rock = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ color: 0x2b1d38, roughness: 0.85, metalness: 0.1, emissive: 0xffffff, emissiveMap: crackT, emissiveIntensity: 1.6, flatShading: true }));
      rock.position.y = 0.36; rock.rotation.set(0.5, 0.8, 0.3); L.crater.add(rock);
      const rglow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TB.Items && TB.Items.glowTex ? TB.Items.glowTex() : null, color: 0xb04dff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      rglow.scale.set(4.5, 4.5, 1); rglow.position.y = 0.6; L.crater.add(rglow);
      L.craterRock = { rock, glow: rglow };
    }
    L.orb = orb;
    L.orbFury = 0;
    let show = null;
    // state: 'idle' (no event yet) · 'countdown' · 'live' (T = seconds since it started) · 'done'
    L.royale = function(state, T, dt, cb){
      L.royaleState = state;
      if(state === 'live' && TB.Event && L.world){
        if(!show) show = TB.Event.lobbyShow(L, cb || {});
        show.frame(T, dt);
      } else {
        if(show){ show.dispose(); show = null; }
        const done = state === 'done';
        L.orbFury = 0;
        orb.visible = !done && !L.ult;
        if(L.world) L.world.setSplit(done ? 1 : 0);
        L.crater.visible = done;
      }
      if(L.craterRock && L.crater.visible){ const u = L.craterRock; u.rock.rotation.y += dt * 0.2; u.glow.material.opacity = 0.7 + Math.sin(L.t * 3) * 0.15; u.rock.material.emissiveIntensity = 1.4 + Math.sin(L.t * 2.2) * 0.3; }
    };
    L.show = ()=> show;

    // ---- fireflies
    const ffG = new THREE.BufferGeometry(), ffP = new Float32Array(90 * 3);
    for(let n = 0; n < 90; n++){ ffP[n * 3] = (r() - 0.5) * 22; ffP[n * 3 + 1] = r() * 5; ffP[n * 3 + 2] = -14 + r() * 15; }
    ffG.setAttribute('position', new THREE.BufferAttribute(ffP, 3));
    const flies = new THREE.Points(ffG, new THREE.PointsMaterial({ color: 0xfff0a0, size: 0.09, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    sc.add(flies);

    // ---- you, and your party
    let me = null;
    const shadowsOn = (rig)=> rig.group.traverse(o=>{ if(o.isMesh){ o.castShadow = true; } });
    L.rebuildMe = function(){
      if(me){ sc.remove(me.group); disposeRig(me); }
      me = api.myRig(); shadowsOn(me); sc.add(me.group); L.rig = me;
    };
    function disposeRig(rig){ rig.group.traverse(n=>{ if(n.geometry) n.geometry.dispose(); }); }
    L.rebuildMe();
    // party: up to three others, by id — only rebuilt when someone new turns up
    const mates = new Map();
    L.setParty = function(list){
      list = (list || []).slice(0, PADS.length);
      const ids = new Set(list.map(m=> m.id));
      for(const [id, m] of mates) if(!ids.has(id)){ sc.remove(m.rig.group); disposeRig(m.rig); mates.delete(id); }
      list.forEach((m, i)=>{
        let e = mates.get(m.id);
        if(!e){ e = { rig: api.remoteRig(m), t0: Math.random() * 10 }; shadowsOn(e.rig); sc.add(e.rig.group); mates.set(m.id, e); }
        e.i = i; e.m = m;
        e.rig.group.position.set(PADS[i].x, -0.11, PADS[i].z);
      });
      L.party = list;
    };

    // ---- Ultimate or not
    L.setUlt = function(on){
      on = !!on; if(L.ult === on) return; L.ult = on;
      sky.material.map = on ? skyU : skyN; sky.material.needsUpdate = true;
      stars.visible = on;
      sc.fog.color.set(on ? 0x3a1560 : 0xb791d8);
      hemi.color.set(on ? 0xa98bff : 0xd8c8ff); hemi.intensity = on ? 0.62 : 0.8;
      sun.color.set(on ? 0xc9b8ff : 0xffdcc0); sun.intensity = on ? 0.75 : 1.0;
      rim.intensity = on ? 1.3 : 0.9;
      padLight.color.set(on ? 0xd27dff : 0x5cf0ff);
      ring.material.color.set(on ? 0xd99bff : 0x7ff3ff); padGlow.material.color.set(on ? 0xe2a0ff : 0xffffff);
      grass.material.color.set(on ? 0x8a7aa8 : 0xa9a4c4);
      seaM.color.set(on ? 0x1a1040 : 0x2c3570); seaM.specular.set(on ? 0xd090ff : 0xffc0e6);
      clouds.forEach(c=> c.material.color.set(on ? 0x8d5fd0 : c.userData.c));
      orb.visible = !on && L.royaleState !== 'done' && !(L.royaleState === 'live' && !(show && show.last < TB.Event.LOBBY.burst));
      if(on && !met && TB.Real && TB.Real.meteor){ met = TB.Real.meteor(); met.scale.setScalar(1.9); met.position.copy(orb.position); sc.add(met); }
      if(met) met.visible = on;
    };
    L.setUlt(false);

    // ---- each frame: camera, idle animation, the sky; where things are on screen
    const _w = new V3(), camPos = new V3(0, 1.25, 5.8), camLook = new V3(0, 1.32, 0), _p = new V3(), _q = new V3();
    let spin = 0, spinV = 0;
    L.spin = (dx)=>{ spinV += dx * 0.012; };
    function screen(v, w, h){ _q.copy(v).project(cam); return { x: (_q.x + 1) / 2 * w, y: (1 - _q.y) / 2 * h, on: _q.z < 1 && _q.x > -1.15 && _q.x < 1.15 && _q.y > -1.2 && _q.y < 1.2 }; }
    L.frame = function(dt, o){
      o = o || {}; L.t += dt; const t = L.t, w = o.w || innerWidth, h = o.h || innerHeight, asp = w / h;
      // where the camera wants to be: you in the middle (Locker: you on the right, the list on the left)
      // (a low camera looking a touch up: you stand tall against the sky)
      const d = clamp(2.9 / (0.287 * asp), 5.8, 11);
      const tp = o.view === 'locker' ? _p.set(-1.5, 1.3, 5.2) : _p.set(0, 1.25 + (d - 5.8) * 0.1, d);
      const tl = _w.set(o.view === 'locker' ? -1.5 : 0, 1.32, 0);
      // watching the island split (Ultimate Royale's start): up over the sea, looking down at it
      const wk = o.watch ? o.watch * o.watch * (3 - 2 * o.watch) : 0;
      if(wk > 0 && L.world){
        // (up first, then out over the sea; far enough back to see all five lands once they've split)
        const C = L.world.group.position, up = Math.min(1, wk * 1.6), out = wk * wk;
        tp.set(lerp(tp.x, C.x - 110, out), lerp(tp.y, C.y + 330, up), lerp(tp.z, C.z + 640, out));
        tl.lerp(_q.set(C.x, C.y, C.z - 40), Math.min(1, wk * 4));
      }
      sc.fog.far = 1500 + wk * 1800;
      const k = 1 - Math.exp(-dt * (wk > 0 ? 3 : 6));
      camPos.lerp(tp, o.snap ? 1 : k); camLook.lerp(tl, o.snap ? 1 : k);
      cam.position.copy(camPos); cam.lookAt(camLook);
      const shk = show ? show.F.shake * 0.12 : 0; if(shk) cam.position.add(_q.set((Math.random() - 0.5) * shk, (Math.random() - 0.5) * shk, 0));
      sun.castShadow = !!(api.shadows && api.shadows());
      // you: a gentle sway (or an emote); drag to turn yourself round
      spin += spinV; spinV *= Math.pow(0.02, dt); if(Math.abs(spinV) < 1e-4) spinV = 0;
      if(!spinV && !o.emote) spin *= Math.pow(0.35, dt);
      const baseY = Math.sin(t * 0.45) * 0.22 + 0.12 + spin;
      me.group.position.set(0, 0, 0);
      me.group.rotation.y = baseY; me.group.userData.baseY = baseY;
      api.animate(me, t, { speedFactor: 0, emote: o.emote || null });
      for(const e of mates.values()){ const by = -0.35 * Math.sign(PADS[e.i].x) + Math.sin(t * 0.4 + e.t0) * 0.15; e.rig.group.rotation.y = by; e.rig.group.userData.baseY = by; api.animate(e.rig, t + e.t0, { speedFactor: 0, emote: e.m.emote || null }); }
      // the sky
      clouds.forEach(c=>{ c.position.x += c.userData.v * dt; if(c.position.x > 260) c.position.x = -260; });
      if(orb.visible){
        ball.rotation.y += dt * 0.15; ball.rotation.x = Math.sin(t * 0.2) * 0.2;
        orb.position.set(11.5, 8.2 + Math.sin(t * 0.6) * 0.35, -34);
        ball.material.emissiveIntensity = 1 + Math.sin(t * 3.1) * 0.15 + (Math.random() < 0.04 ? 0.8 : 0);
        rings[0].rotation.z += dt * 0.25; rings[1].rotation.z -= dt * 0.18;
        bolts.forEach(b=>{ if(b.visible){ b.userData.t -= dt; if(b.userData.t <= 0) b.visible = false; } else if(Math.random() < dt * (0.7 + L.orbFury * 12)) zap(b); });
        if(L.orbFury){ ball.material.emissiveIntensity += L.orbFury * 1.6; halo.scale.setScalar(26 + L.orbFury * 14); rings[0].rotation.z += dt * L.orbFury * 3; }
      } else bolts.forEach(b=> b.visible = false);
      if(met && met.visible){
        const u = met.userData; met.position.set(orb.position.x + Math.sin(t * 0.5) * 0.6, 8.2 + Math.sin(t * 0.9) * 0.5, orb.position.z);
        u.rock.rotation.x += dt * 0.5; u.rock.rotation.y += dt * 0.8;
        u.trail.quaternion.setFromUnitVectors(_p.set(0, 1, 0), _q.set(0.55, 0.8, 0.2).normalize());
        u.glow.material.opacity = 0.8 + Math.sin(t * 9) * 0.1;
      }
      const fa = ffG.attributes.position;
      for(let n = 0; n < 90; n++){ let y = fa.getY(n) + dt * (0.12 + (n % 5) * 0.04); if(y > 5) y = 0; fa.setY(n, y); fa.setX(n, fa.getX(n) + Math.sin(t * 0.8 + n) * dt * 0.15); }
      fa.needsUpdate = true;
      flies.material.opacity = 0.65 + Math.sin(t * 2.3) * 0.25;
      // where things are on screen (for the menu)
      cam.updateMatrixWorld();
      const A = L.anchors;
      A.me = screen(_p.set(0, 2.16, 0), w, h);
      A.feet = screen(_p.set(0, 0, 1.3), w, h);
      A.pads = PADS.map(p=> screen(_p.set(p.x, 0.95, p.z), w, h));
      A.heads = PADS.map(p=> screen(_p.set(p.x, 2.2, p.z), w, h));
      A.orb = screen(met && met.visible ? met.position : orb.position, w, h);
    };
    L.dispose = function(){
      if(show){ show.dispose(); show = null; }
      if(L.world) L.world.dispose();
      sc.traverse(n=>{ if(n.geometry) n.geometry.dispose(); if(n.material) (Array.isArray(n.material) ? n.material : [n.material]).forEach(m=> m.dispose()); });
      texs.forEach(t=> t.dispose());
    };
    return L;
  };
})();
