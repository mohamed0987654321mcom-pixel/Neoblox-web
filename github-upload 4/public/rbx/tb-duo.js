// rbx/tb-duo.js — THE iPHONE DUO EVENT (NeoTB.Duo): Thunder Battle on a giant iPhone Duo in space.
//  - The match: a 240 m iPhone Duo lies open in space, screen up, the Earth far below. Its home screen
//    is the island: giant app icons for cover (you can climb, build and smash them), chests and loot
//    on the glass, the storm closing on the phone. Walk off the edge and you're lost in space.
//    While it's on, Thunder Battle swaps the World for this arena (D.use) and swaps it back after.
//  - The model: rbx/models/iphone-duo.glb (meshopt-compressed, animated: open ⇄ closed). Each use
//    parses its own copy (D.instance) so every one can fold on its own.
//  - Playing AS an iPhone Duo (D.skin): the winner gets sucked into its screen and plays the next
//    match as a walking, hopping, folding phone.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {};
  const D = TB.Duo = {};
  const V3 = THREE.Vector3;
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v;
  const TAU = Math.PI * 2;
  D.NAME = 'iPhone Duo';
  D.URL = 'rbx/models/iphone-duo.glb';

  // ------------------------------------------------------------------ the arena's size (the model is a real phone: 16.6 × 11.7 cm open)
  const S = D.SCALE = 1450;                         // model metres → world metres
  const AX = D.AX = 0.083 * S, AZ = D.AZ = 0.059 * S, CR = 0.0125 * S;   // half width, half depth, corner radius
  const TOP = 0.003;                                 // the glass, in model units above the phone's middle plane
  D.R0 = 150;                                        // the first storm circle takes in the whole phone
  // the storm, faster and tighter than on the island (24 people on one phone)
  D.PHASES = [
    { show: 30,  start: 60,  dur: 45, r: 95, dmg: 2 },
    { show: 120, start: 150, dur: 35, r: 62, dmg: 2 },
    { show: 200, start: 225, dur: 30, r: 36, dmg: 3 },
    { show: 270, start: 290, dur: 25, r: 18, dmg: 5 },
    { show: 330, start: 345, dur: 20, r: 7,  dmg: 8 },
    { show: 380, start: 390, dur: 20, r: 0,  dmg: 11 },
  ];
  // signed distance into the phone (rounded rectangle): > 0 on it, < 0 off the edge
  function inside(x, z){
    const qx = Math.abs(x) - (AX - CR), qz = Math.abs(z) - (AZ - CR);
    const out = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - CR;
    return -out;
  }
  D.inside = inside;
  const VOID = -5000;
  function height(x, z){ return inside(x, z) >= 0 ? 0 : VOID; }

  // ------------------------------------------------------------------ the home screen: app icons, chests, loot (the same on every screen)
  const ICON = 10, ICON_H = 5.4;   // (a rock to the game: a cylinder you can't walk through, can stand on and smash)
  const GLYPHS = ['star', 'bolt', 'heart', 'note', 'cloud', 'pad', 'chat', 'cam', 'map', 'gem', 'sun', 'leaf'];
  const COLORS = [['#ff5f6d', '#ffc371'], ['#36d1dc', '#5b86e5'], ['#a8e063', '#56ab2f'], ['#f953c6', '#b91d73'], ['#fceabb', '#f8b500'], ['#8e2de2', '#4a00e0'],
    ['#00c6ff', '#0072ff'], ['#ff9966', '#ff5e62'], ['#43e97b', '#38f9d7'], ['#fa709a', '#fee140'], ['#30cfd0', '#330867'], ['#f7971e', '#ffd200']];
  let LAYOUT = null;
  function layout(){
    if(LAYOUT) return LAYOUT;
    const rng = TB.World.rng(0xd0e1);
    const icons = [];
    // a grid on each half of the screen (a clear lane down the hinge in the middle)
    const cols = [-80, -52, -24, 24, 52, 80], rows = [-50, -20, 10, 38];
    rows.forEach((z, ri)=> cols.forEach((x, ci)=>{
      if(ri === 0 && ci < 2) return;                 // (the clock's corner, top left: open ground)
      if((ri + ci) % 5 === 3) return;                // (a few gaps)
      icons.push({ x, z, k: icons.length });
    }));
    // the dock
    [-48, -16, 16, 48].forEach((x)=> icons.push({ x, z: 66, k: icons.length, dock: true }));
    const nearIcon = (x, z, d)=> icons.some(ic=> Math.abs(ic.x - x) < ICON / 2 + d && Math.abs(ic.z - z) < ICON / 2 + d);
    const chests = [], loot = [], ammo = [];
    icons.forEach((ic, n)=>{ if(n % 2 === 0 || ic.dock) chests.push({ x: ic.x, y: 0.05, z: ic.z + ICON / 2 + 2.2, yaw: Math.PI, good: !!ic.dock }); });
    // the hinge: a line of chests down the middle
    [-58, -20, 20, 54].forEach((z)=> chests.push({ x: 0, y: 0.05, z, yaw: Math.PI / 2, good: false }));
    // and a few out in the open, between the icons
    [[-38, -35], [38, -35], [-66, 24], [66, 24], [-10, 52], [10, -40], [-100, -10], [100, -10]].forEach(([x, z])=> chests.push({ x, y: 0.05, z, yaw: 0, good: false }));
    const free = (x, z, m)=> inside(x, z) > m && !nearIcon(x, z, 2.5) && !chests.some(c=> Math.hypot(c.x - x, c.z - z) < 3);
    for(let n = 0; n < 3000 && loot.length < 70; n++){ const x = (rng() * 2 - 1) * (AX - 6), z = (rng() * 2 - 1) * (AZ - 6); if(free(x, z, 5) && !loot.some(l=> Math.hypot(l.x - x, l.z - z) < 7)) loot.push({ x, y: 0.05, z }); }
    for(let n = 0; n < 3000 && ammo.length < 22; n++){ const x = (rng() * 2 - 1) * (AX - 8), z = (rng() * 2 - 1) * (AZ - 8); if(free(x, z, 6) && !loot.some(l=> Math.hypot(l.x - x, l.z - z) < 3) && !ammo.some(l=> Math.hypot(l.x - x, l.z - z) < 12)) ammo.push({ x, y: 0.05, z }); }
    return (LAYOUT = { icons, chests, loot, ammo });
  }
  D.layout = layout;

  // ------------------------------------------------------------------ swapping the World for the arena (and back)
  const KEYS = ['height', 'onLand', 'randomLand', 'inside', 'countryAt', 'roadDist', 'poiAt', 'normalY', 'SEA', 'WORLD_R', 'MAPR', 'COUNTRIES', 'POIS',
    'chestSpots', 'lootSpots', 'ammoSpots', 'cars', 'pieces', 'trees', 'rocks', 'mapImage', 'buildTerrain', 'buildSea', 'buildSky', 'buildNature', 'UPDATE'];
  let saved = null;
  const COUNTRY = { id: 'home', name: 'iPhone Duo', flag: '📱', cx: 0, cz: 0, R: 100, pal: {}, coast: ()=> 100 };
  D.use = function(on){
    const W = TB.World;
    if(on && !saved){
      saved = {}; KEYS.forEach(k=> saved[k] = W[k]);
      const L = layout();
      Object.assign(W, {
        height, onLand: (x, z)=> inside(x, z) > 0.5, inside,
        randomLand: (r)=>{ for(let n = 0; n < 200; n++){ const x = (r() * 2 - 1) * (AX - 8), z = (r() * 2 - 1) * (AZ - 8); if(inside(x, z) > 8) return { x, z }; } return { x: 0, z: 0 }; },
        countryAt: (x, z)=> inside(x, z) > -30 ? COUNTRY : null, roadDist: ()=> 99, poiAt: ()=> null, normalY: ()=> 1,
        SEA: -1000, WORLD_R: 4000, MAPR: 140, COUNTRIES: [COUNTRY],
        POIS: [{ name: 'Dock', x: 0, z: 66 }, { name: 'The Hinge', x: 0, z: -4 }, { name: '9:41', x: -78, z: -52 }],
        chestSpots: L.chests, lootSpots: L.loot, ammoSpots: L.ammo, cars: [], pieces: [], trees: [],
        // (the app icons: rocks to the game — you can't walk through them, can stand on them, and can smash them for bricks)
        rocks: L.icons.map(ic=> ({ x: ic.x, y: 0, z: ic.z, s: 3.6, rot: 0, icon: ic })),
        mapImage: mapImage, buildTerrain: ()=> new THREE.Group(), buildSea: ()=> new THREE.Group(), buildSky: spaceSky, buildNature: iconsGroup,
        UPDATE: 'iPhone Duo Event',
      });
    } else if(!on && saved){ Object.assign(W, saved); saved = null; }
  };
  D.active = ()=> !!saved;

  // ------------------------------------------------------------------ space: a dark sky full of stars, the Earth far below, the sun
  let _tex = {};
  function canvasTex(w, h, draw){ const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h); const t = new THREE.CanvasTexture(cv); return t; }
  function glowTex(){ return _tex.glow || (_tex.glow = canvasTex(64, 64, (x)=>{ const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,0.4)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); })); }
  function earthTex(){
    return _tex.earth || (_tex.earth = canvasTex(1024, 512, (x, w, h)=>{
      const rng = TB.World.rng(31337);
      const sea = x.createLinearGradient(0, 0, 0, h); sea.addColorStop(0, '#0b2f5e'); sea.addColorStop(0.5, '#082650'); sea.addColorStop(1, '#0b2f5e'); x.fillStyle = sea; x.fillRect(0, 0, w, h);
      // land: lumpy blobs, green to sand
      for(let n = 0; n < 26; n++){
        const cx = rng() * w, cy = h * (0.18 + rng() * 0.64), r = 30 + rng() * 90;
        x.fillStyle = ['#2f5a33', '#3d6638', '#6b5f3e', '#8f7d55', '#365f3c'][n % 5];
        x.beginPath(); for(let a = 0; a <= TAU + 0.01; a += 0.3){ const rr = r * (0.6 + rng() * 0.5); x.lineTo(cx + Math.cos(a) * rr * 1.4, cy + Math.sin(a) * rr * 0.8); } x.fill();
      }
      x.fillStyle = 'rgba(240,248,255,0.95)'; x.fillRect(0, 0, w, 26); x.fillRect(0, h - 22, w, 22);
      // clouds
      for(let n = 0; n < 160; n++){ const cx = rng() * w, cy = rng() * h, r = 8 + rng() * 34; const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(cx - r * 2, cy - r, r * 4, r * 2); }
    }));
  }
  function spaceSky(){
    const grp = new THREE.Group();
    // (children[0] follows the camera: the dome, with the stars on it)
    const g = new THREE.SphereGeometry(1400, 32, 16), col = new Float32Array(g.attributes.position.count * 3), c = new THREE.Color(), a = new THREE.Color(0x0a0f2e), b = new THREE.Color(0x01020a), n0 = new THREE.Color(0x2a1458);
    for(let i = 0; i < g.attributes.position.count; i++){
      const y = g.attributes.position.getY(i) / 1400, xx = g.attributes.position.getX(i) / 1400;
      c.copy(a).lerp(b, clamp(y * 0.8 + 0.4, 0, 1)).lerp(n0, Math.max(0, 1 - Math.hypot(xx + 0.5, y - 0.3) * 1.8) * 0.6);
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const dome = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    dome.renderOrder = -10;
    const sg = new THREE.BufferGeometry(), sp = new Float32Array(2600 * 3), sc = new Float32Array(2600 * 3), rng = TB.World.rng(77);
    for(let i = 0; i < 2600; i++){
      const v = new V3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize().multiplyScalar(1300); sp.set([v.x, v.y, v.z], i * 3);
      const k = 0.55 + rng() * 0.45, tint = rng(); sc.set([k * (tint < 0.2 ? 0.8 : 1), k * (tint > 0.8 ? 0.85 : 1), k], i * 3);
    }
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('color', new THREE.BufferAttribute(sc, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false, transparent: true }));
    dome.add(stars);
    // a nebula and the sun
    [[0xb04dff, -700, 420, -900, 900], [0x3f7bff, 800, 300, -700, 700], [0xff4fa8, -300, 650, 900, 620]].forEach(([cl, x, y, z, s])=>{ const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: cl, transparent: true, opacity: 0.22, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })); m.position.set(x, y, z); m.scale.set(s, s, 1); dome.add(m); });
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xfff4d6, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })); sun.position.set(560, 1000, 380); sun.scale.set(260, 260, 1); dome.add(sun);
    grp.add(dome);
    // the Earth, far below (it stays put; you're the one in orbit)
    const earth = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), new THREE.MeshStandardMaterial({ map: earthTex(), color: 0x8e8e8e, roughness: 0.9, metalness: 0, fog: false, emissive: 0x050d1c, emissiveIntensity: 0.4 }));
    earth.position.set(700, -1400, -900); earth.rotation.set(0.35, 0, 0.2); grp.add(earth);
    const atm = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0x6fb8ff, transparent: true, opacity: 0.5, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })); atm.position.copy(earth.position); atm.scale.set(2200, 2200, 1); atm.material.opacity = 0.35; grp.add(atm);
    grp.userData.earth = earth;
    return grp;
  }
  D.spaceSky = spaceSky;

  // ------------------------------------------------------------------ the app icons (big rounded blocks with a glyph on top)
  function glyph(x, kind, s){
    x.save(); x.translate(s / 2, s / 2); x.fillStyle = '#fff'; x.strokeStyle = '#fff'; x.lineWidth = s * 0.07; x.lineCap = 'round'; x.lineJoin = 'round';
    const r = s * 0.26;
    x.beginPath();
    if(kind === 'star'){ for(let i = 0; i < 10; i++){ const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } x.closePath(); x.fill(); }
    else if(kind === 'bolt'){ x.moveTo(r * 0.2, -r); x.lineTo(-r * 0.55, r * 0.15); x.lineTo(0, r * 0.15); x.lineTo(-r * 0.2, r); x.lineTo(r * 0.55, -r * 0.15); x.lineTo(0, -r * 0.15); x.closePath(); x.fill(); }
    else if(kind === 'heart'){ x.moveTo(0, r * 0.8); x.bezierCurveTo(-r * 1.3, -r * 0.1, -r * 0.6, -r * 1.1, 0, -r * 0.4); x.bezierCurveTo(r * 0.6, -r * 1.1, r * 1.3, -r * 0.1, 0, r * 0.8); x.fill(); }
    else if(kind === 'note'){ x.arc(-r * 0.35, r * 0.55, r * 0.3, 0, TAU); x.fill(); x.beginPath(); x.moveTo(-r * 0.08, r * 0.55); x.lineTo(-r * 0.08, -r * 0.8); x.lineTo(r * 0.6, -r * 0.55); x.stroke(); }
    else if(kind === 'cloud'){ x.arc(-r * 0.4, r * 0.15, r * 0.42, 0, TAU); x.arc(r * 0.1, -r * 0.15, r * 0.55, 0, TAU); x.arc(r * 0.55, r * 0.2, r * 0.38, 0, TAU); x.fill(); x.fillRect(-r * 0.8, r * 0.1, r * 1.5, r * 0.47); }
    else if(kind === 'pad'){ x.roundRect ? x.roundRect(-r, -r * 0.45, r * 2, r * 0.9, r * 0.4) : x.rect(-r, -r * 0.45, r * 2, r * 0.9); x.fill(); x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(-r * 0.7, -r * 0.08, r * 0.45, r * 0.16); x.fillRect(-r * 0.55, -r * 0.23, r * 0.16, r * 0.46); x.beginPath(); x.arc(r * 0.5, 0, r * 0.12, 0, TAU); x.fill(); }
    else if(kind === 'chat'){ x.ellipse(0, -r * 0.1, r, r * 0.75, 0, 0, TAU); x.fill(); x.beginPath(); x.moveTo(-r * 0.4, r * 0.45); x.lineTo(-r * 0.7, r * 0.95); x.lineTo(0, r * 0.55); x.fill(); }
    else if(kind === 'cam'){ x.lineWidth = s * 0.06; x.arc(0, 0, r * 0.75, 0, TAU); x.stroke(); x.beginPath(); x.arc(0, 0, r * 0.32, 0, TAU); x.fill(); }
    else if(kind === 'map'){ x.moveTo(0, r); x.bezierCurveTo(-r * 1.1, -r * 0.1, -r * 0.6, -r * 1.05, 0, -r * 1.05); x.bezierCurveTo(r * 0.6, -r * 1.05, r * 1.1, -r * 0.1, 0, r); x.fill(); x.fillStyle = 'rgba(0,0,0,0.3)'; x.beginPath(); x.arc(0, -r * 0.4, r * 0.28, 0, TAU); x.fill(); }
    else if(kind === 'gem'){ x.moveTo(-r, -r * 0.3); x.lineTo(-r * 0.5, -r * 0.85); x.lineTo(r * 0.5, -r * 0.85); x.lineTo(r, -r * 0.3); x.lineTo(0, r); x.closePath(); x.fill(); }
    else if(kind === 'sun'){ x.arc(0, 0, r * 0.45, 0, TAU); x.fill(); for(let i = 0; i < 8; i++){ const a = i * Math.PI / 4; x.beginPath(); x.moveTo(Math.cos(a) * r * 0.65, Math.sin(a) * r * 0.65); x.lineTo(Math.cos(a) * r, Math.sin(a) * r); x.stroke(); } }
    else if(kind === 'leaf'){ x.moveTo(0, r); x.bezierCurveTo(-r * 1.2, 0, -r * 0.4, -r, r * 0.8, -r * 0.9); x.bezierCurveTo(r * 0.7, 0, r * 0.4, r * 0.7, 0, r); x.fill(); }
    x.restore();
  }
  function iconTex(k){
    _tex.icons = _tex.icons || [];
    return _tex.icons[k % 12] || (_tex.icons[k % 12] = canvasTex(256, 256, (x, w)=>{
      const [a, b] = COLORS[k % 12], g = x.createLinearGradient(0, 0, w, w); g.addColorStop(0, a); g.addColorStop(1, b);
      x.fillStyle = g; x.fillRect(0, 0, w, w);
      const sh = x.createLinearGradient(0, 0, 0, w); sh.addColorStop(0, 'rgba(255,255,255,0.28)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); x.fillStyle = sh; x.fillRect(0, 0, w, w);
      glyph(x, GLYPHS[k % 12], w);
    }));
  }
  let _iconGeo = null;
  function iconGeo(){
    if(_iconGeo) return _iconGeo;
    const s = ICON, r = s * 0.24, sh = new THREE.Shape(), h = s / 2;
    sh.moveTo(-h + r, -h); sh.lineTo(h - r, -h); sh.quadraticCurveTo(h, -h, h, -h + r); sh.lineTo(h, h - r); sh.quadraticCurveTo(h, h, h - r, h); sh.lineTo(-h + r, h); sh.quadraticCurveTo(-h, h, -h, h - r); sh.lineTo(-h, -h + r); sh.quadraticCurveTo(-h, -h, -h + r, -h);
    const g = new THREE.ExtrudeGeometry(sh, { depth: ICON_H - 0.8, bevelEnabled: true, bevelThickness: 0.4, bevelSize: 0.4, bevelSegments: 2, curveSegments: 8 });
    g.rotateX(-Math.PI / 2); g.translate(0, 0.4, 0);
    // the top face's UVs: 0..1 across the icon
    const p = g.attributes.position, uv = g.attributes.uv;
    for(let i = 0; i < p.count; i++){ uv.setXY(i, (p.getX(i) + h) / s, (-p.getZ(i) + h) / s); }
    return (_iconGeo = g);
  }
  function iconsGroup(){
    const grp = new THREE.Group(), L = layout();
    L.icons.forEach((ic)=>{
      const m = new THREE.Mesh(iconGeo(), new THREE.MeshStandardMaterial({ map: iconTex(ic.k), color: 0xc4c4c4, roughness: 0.5, metalness: 0.02, emissive: 0xffffff, emissiveMap: iconTex(ic.k), emissiveIntensity: 0.26, envMapIntensity: 0.35 }));
      m.position.set(ic.x, 0, ic.z); m.castShadow = true; m.receiveShadow = true;
      grp.add(m); ic.mesh = m;
    });
    // (the rocks the game made from the icons hide these when they're smashed)
    const W = TB.World; (W.rocks || []).forEach(r=>{ if(r.icon && r.icon.mesh) r.mesh = r.icon.mesh; });
    // the dock: a frosted glass strip under the bottom row
    const dock = new THREE.Mesh(new THREE.BoxGeometry(128, 0.3, 18), new THREE.MeshStandardMaterial({ color: 0xbfd2ff, transparent: true, opacity: 0.22, roughness: 0.2, metalness: 0.1 }));
    dock.position.set(0, 0.15, 66); grp.add(dock);
    return grp;
  }

  // ------------------------------------------------------------------ the map picture (top view of the phone)
  function mapImage(size){
    size = size || 1024;
    const cv = document.createElement('canvas'); cv.width = cv.height = size; const x = cv.getContext('2d'), MAPR = 140;
    const px = (v)=> (v / MAPR * 0.5 + 0.5) * size, sc = size / (2 * MAPR);
    x.fillStyle = '#050816'; x.fillRect(0, 0, size, size);
    const rr = (x0, z0, x1, z1, r)=>{ x.beginPath(); x.moveTo(px(x0) + r, px(z0)); x.arcTo(px(x1), px(z0), px(x1), px(z1), r); x.arcTo(px(x1), px(z1), px(x0), px(z1), r); x.arcTo(px(x0), px(z1), px(x0), px(z0), r); x.arcTo(px(x0), px(z0), px(x1), px(z0), r); x.closePath(); };
    rr(-AX, -AZ, AX, AZ, CR * sc); x.fillStyle = '#2b3550'; x.fill();
    rr(-AX + 4, -AZ + 4, AX - 4, AZ - 4, (CR - 4) * sc);
    const g = x.createLinearGradient(0, px(-AZ), 0, px(AZ)); g.addColorStop(0, '#5b7fd6'); g.addColorStop(0.5, '#a07cd0'); g.addColorStop(1, '#d98f8a'); x.fillStyle = g; x.fill();
    x.strokeStyle = 'rgba(255,255,255,0.18)'; x.lineWidth = Math.max(1, sc * 1.2); x.beginPath(); x.moveTo(px(0), px(-AZ + 4)); x.lineTo(px(0), px(AZ - 4)); x.stroke();
    layout().icons.forEach(ic=>{ const [a] = COLORS[ic.k % 12]; x.fillStyle = a; const s = ICON * sc; x.fillRect(px(ic.x) - s / 2, px(ic.z) - s / 2, s, s); });
    x.fillStyle = 'rgba(255,255,255,0.75)'; x.font = `800 ${Math.round(size * 0.05)}px sans-serif`; x.textAlign = 'center'; x.fillText('9:41', px(-78), px(-58));
    return cv;
  }
  D.mapImage = mapImage;

  // ------------------------------------------------------------------ the model
  let bufP = null;
  function decoder(){
    if(window.MeshoptDecoder) return MeshoptDecoder.ready || Promise.resolve();
    return new Promise((res, rej)=>{
      const s = document.createElement('script'); s.src = 'vendor/meshopt_decoder.js';
      s.onload = ()=> (window.MeshoptDecoder ? (MeshoptDecoder.ready || Promise.resolve()) : Promise.reject(new Error('no decoder'))).then(res, rej);
      s.onerror = ()=> rej(new Error('decoder failed')); document.head.appendChild(s);
    });
  }
  D.load = function(){
    if(!bufP) bufP = Promise.all([decoder(), fetch(D.URL).then(r=>{ if(!r.ok) throw new Error('model ' + r.status); return r.arrayBuffer(); })]).then(([, b])=> b);
    bufP.catch(()=>{ bufP = null; });
    return bufP;
  };
  // a copy of its own: { scene, setFold(k) (0 open · 1 closed), screens: [materials] }
  D.instance = function(){
    return D.load().then((buf)=> new Promise((res, rej)=>{
      const l = new THREE.GLTFLoader(); l.setMeshoptDecoder(window.MeshoptDecoder);
      l.parse(buf.slice(0), '', (g)=>{
        const root = g.scene, screens = [];
        root.traverse(o=>{
          if(!o.isMesh) return;
          o.frustumCulled = false;
          const m = o.material;
          // (the screens: their picture is their glow — keep it, and let it shine)
          if(m && /Screen/.test(m.name || '')){ if(m.emissiveMap || m.map){ m.emissive = new THREE.Color(0xffffff); if(!m.emissiveMap) m.emissiveMap = m.map; } m.emissiveIntensity = 1; m.userData.glow0 = 1; screens.push(m); }
          if(m && 'envMapIntensity' in m) m.envMapIntensity = 1.2;
        });
        const mixer = new THREE.AnimationMixer(root), act = g.animations[0] ? mixer.clipAction(g.animations[0]) : null;
        if(act){ act.play(); act.paused = true; }
        let fold = -1;
        const inst = { scene: root, screens, setFold(k){ k = clamp(k, 0, 1); if(!act || Math.abs(k - fold) < 1e-4) return; fold = k; act.time = k; mixer.update(0); }, fold: ()=> fold };
        inst.setFold(0);
        res(inst);
      }, rej);
    }));
  };

  // the wallpaper you fight on: bright, so bots, loot and shadows stand out against it (the phone's own
  // picture is nearly black). A soft grid shows how far away things are; darker bands mark the edge.
  function wallpaper(small){
    const k = small ? 'wallS' : 'wall';
    return _tex[k] || (_tex[k] = canvasTex(small ? 1024 : 2048, small ? 728 : 1456, (x, w, h)=>{
      const X = (v)=> (v / AX * 0.5 + 0.5) * w, Z = (v)=> (v / AZ * 0.5 + 0.5) * h, u = w / (2 * AX);
      let g = x.createLinearGradient(0, 0, w, h); [[0, '#3f86f5'], [0.32, '#8a74f0'], [0.6, '#ea78b0'], [0.82, '#ff9d6b'], [1, '#3fcfd0']].forEach(([a, c])=> g.addColorStop(a, c)); x.fillStyle = g; x.fillRect(0, 0, w, h);
      // slow waves of light
      [['rgba(255,255,255,0.10)', 0.30, 0.16, 0.9], ['rgba(90,210,255,0.22)', 0.52, 0.12, 2.1], ['rgba(255,196,110,0.22)', 0.74, 0.14, 3.4]].forEach(([c, y, a, p])=>{ x.fillStyle = c; x.beginPath(); x.moveTo(0, h); for(let i = 0; i <= 64; i++) x.lineTo(i / 64 * w, h * (y + a * Math.sin(i / 64 * 5.2 + p))); x.lineTo(w, h); x.closePath(); x.fill(); });
      // the grid: every 10 m, and a stronger line every 50
      for(let v = -120; v <= 120; v += 10){ x.strokeStyle = v % 50 ? 'rgba(20,24,70,0.13)' : 'rgba(20,24,70,0.24)'; x.lineWidth = u * (v % 50 ? 0.12 : 0.22); x.beginPath(); x.moveTo(X(v), 0); x.lineTo(X(v), h); if(Math.abs(v) < AZ){ x.moveTo(0, Z(v)); x.lineTo(w, Z(v)); } x.stroke(); }
      // the hinge, the clock
      g = x.createLinearGradient(X(-3.5), 0, X(3.5), 0); g.addColorStop(0, 'rgba(20,20,60,0)'); g.addColorStop(0.5, 'rgba(20,20,60,0.32)'); g.addColorStop(1, 'rgba(20,20,60,0)'); x.fillStyle = g; x.fillRect(X(-3.5), 0, 7 * u, h);
      x.fillStyle = 'rgba(255,255,255,0.92)'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `800 ${Math.round(21 * u)}px "Nunito Sans", system-ui, sans-serif`; x.fillText('9:41', X(-78), Z(-52));
      // the last few metres before the edge: a warning stripe
      x.strokeStyle = 'rgba(255,72,72,0.55)'; x.lineWidth = u * 1.1; const e = 5.2, r = CR - e; x.beginPath(); x.moveTo(X(-AX + e + r), Z(-AZ + e)); x.arcTo(X(AX - e), Z(-AZ + e), X(AX - e), Z(AZ - e), r * u); x.arcTo(X(AX - e), Z(AZ - e), X(-AX + e), Z(AZ - e), r * u); x.arcTo(X(-AX + e), Z(AZ - e), X(-AX + e), Z(-AZ + e), r * u); x.arcTo(X(-AX + e), Z(-AZ + e), X(AX - e), Z(-AZ + e), r * u); x.closePath(); x.stroke();
    }));
  }
  D.floor = function(small){
    const e = 2.6, ax = AX - e, az = AZ - e, r = CR - e, sh = new THREE.Shape();
    sh.moveTo(-ax + r, -az); sh.lineTo(ax - r, -az); sh.quadraticCurveTo(ax, -az, ax, -az + r); sh.lineTo(ax, az - r); sh.quadraticCurveTo(ax, az, ax - r, az); sh.lineTo(-ax + r, az); sh.quadraticCurveTo(-ax, az, -ax, az - r); sh.lineTo(-ax, -az + r); sh.quadraticCurveTo(-ax, -az, -ax + r, -az);
    const g = new THREE.ShapeGeometry(sh, 10), p = g.attributes.position, uv = g.attributes.uv; for(let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / AX * 0.5 + 0.5, p.getY(i) / AZ * 0.5 + 0.5); g.rotateX(-Math.PI / 2);
    const t = wallpaper(small); t.anisotropy = small ? 2 : 8;
    // (half its own light, half the light on it: it shines, and still shows everyone's shadow)
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.14, color: 0x757575, roughness: 0.9, metalness: 0, envMapIntensity: 0.12, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }));
    m.position.y = 0.012; m.receiveShadow = true; m.name = 'duoFloor'; return m;
  };

  // the phone as the arena: open, screen up, its glass at y = 0, centred on the origin
  D.arenaPhone = function(inst){
    const holder = new THREE.Group();
    inst.scene.rotation.x = -Math.PI / 2;
    inst.scene.scale.setScalar(S);
    inst.scene.position.set(0, -TOP * S, 0.059 * S);
    holder.add(inst.scene);
    // (you're looking across it from a metre or two up: tone down the mirror-like coat, or the glass
    // just shows the sky)
    inst.scene.traverse(o=>{ if(!o.isMesh) return; o.receiveShadow = true; o.castShadow = false; const m = o.material; if(m){ if(m.clearcoat) m.clearcoat = Math.min(m.clearcoat, 0.06); if('envMapIntensity' in m) m.envMapIntensity = 0.45; } });
    inst.screens.forEach(m=>{ m.visible = false; });   // (the arena has a wallpaper of its own: D.floor)
    return holder;
  };
  // (until the model has loaded: a plain dark slab with a glowing screen, so the match can start)
  D.placeholder = function(){
    const sh = new THREE.Shape(), r = CR;
    sh.moveTo(-AX + r, -AZ); sh.lineTo(AX - r, -AZ); sh.quadraticCurveTo(AX, -AZ, AX, -AZ + r); sh.lineTo(AX, AZ - r); sh.quadraticCurveTo(AX, AZ, AX - r, AZ); sh.lineTo(-AX + r, AZ); sh.quadraticCurveTo(-AX, AZ, -AX, AZ - r); sh.lineTo(-AX, -AZ + r); sh.quadraticCurveTo(-AX, -AZ, -AX + r, -AZ);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 12, bevelEnabled: false, curveSegments: 10 }); g.rotateX(Math.PI / 2);
    const m = new THREE.Mesh(g, [new THREE.MeshStandardMaterial({ color: 0x2a2f55, emissive: 0x1a1240, emissiveIntensity: 0.6, roughness: 0.15, metalness: 0.3 }), new THREE.MeshStandardMaterial({ color: 0x3a4a6a, roughness: 0.3, metalness: 0.9 })]);
    m.receiveShadow = true; return m;
  };

  // ------------------------------------------------------------------ playing AS an iPhone Duo: the phone (closed) walks, hops and flaps open as you go
  D.SKIN_H = 2.3;
  D.skin = function(rig, inst){
    const body = [];
    const hideBody = ()=> rig.group.traverse(o=>{ if(o.isMesh && !o.userData.duoKeep && o.visible){ o.visible = false; body.push(o); } });
    const keep = (o)=> o.traverse(n=> n.userData.duoKeep = true);
    const holder = new THREE.Group(), pivot = new THREE.Group();
    const k = D.SKIN_H / 0.118;
    inst.scene.scale.setScalar(k); inst.scene.position.set(0, 0, 0);
    // (stood up, screen to the front; closed, the outer screen faces out)
    pivot.add(inst.scene); holder.add(pivot); keep(holder);
    inst.scene.traverse(o=>{ if(o.isMesh){ o.castShadow = true; } });
    (rig.group.children || []).forEach(c=>{ if(c.userData && c.userData.glider) keep(c); });
    rig.group.add(holder);
    hideBody();
    inst.setFold(1);
    let t = 0, hide = 0;
    const sk = {
      holder, inst,
      update(dt, ch){
        t += dt; hide -= dt; if(hide <= 0){ hide = 0.5; hideBody(); }
        const sp = ch ? Math.min(1, (ch.speed || 0) / 6) : 0, air = ch && !ch.onGround && ch.state === 'ground';
        // a hop as you walk, a lean into it, and it flaps open a little with each step
        const hop = Math.abs(Math.sin(t * 9)) * 0.35 * sp;
        pivot.position.set(0.04 * k * (inst.fold() >= 0.99 ? 1 : 1), hop, 0);
        pivot.rotation.set(-0.12 * sp + (air ? -0.25 : 0), 0, Math.sin(t * 9) * 0.06 * sp);
        inst.setFold(1 - (sp > 0.05 ? (0.08 + Math.abs(Math.sin(t * 4.5)) * 0.22) * sp : 0) - (air ? 0.25 : 0));
        inst.screens.forEach(m=> m.emissiveIntensity = 1.25 + Math.sin(t * 3) * 0.2);
      },
      dispose(){ body.forEach(o=> o.visible = true); rig.group.remove(holder); },
    };
    rig.duoSkin = sk;
    return sk;
  };

  // ------------------------------------------------------------------ in the lobby: the phone up in the sky (it opens and closes, slowly turning)
  D.lobbyPhone = function(sc){
    const g = new THREE.Group(); g.position.set(-6.5, 8.6, -32); sc.add(g);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0x9fd0ff, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending })); glow.scale.set(14, 10, 1); g.add(glow);
    const lp = { group: g, inst: null, t: 0, dispose(){ sc.remove(g); } };
    D.instance().then((inst)=>{ if(!g.parent) return; inst.scene.scale.setScalar(55); inst.scene.position.set(0, -3.25, 0); g.add(inst.scene); lp.inst = inst; }).catch(()=>{});
    lp.update = (dt)=>{
      lp.t += dt; g.rotation.y = 0.45 + Math.sin(lp.t * 0.25) * 0.35; g.position.y = 8.6 + Math.sin(lp.t * 0.7) * 0.3;
      if(lp.inst) lp.inst.setFold(0.5 - Math.cos(lp.t * 0.5) * 0.5);
    };
    return lp;
  };
})();
