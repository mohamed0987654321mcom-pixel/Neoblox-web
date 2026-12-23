// rbx/tb-items.js — Thunder Battle's loot (NeoTB.Items): weapons in six rarities (Mythic is the
// rare top one — Thunder+ makes it common in what you open) plus ULTIMATE, the seventh, found only
// in the Ultimate Vaults an Ultimate's arrival opens (the same for everyone), ammo, heals
// and shields, what chests / floor loot / ammo boxes give, and the 3D models and HUD icons for
// all of it.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {};
  const I = TB.Items = {};

  const RAR = I.RAR = [
    { name:'Common',    color:'#b6bdc4', hex:0xb6bdc4, bg:['#6b747d', '#3d444b'] },
    { name:'Uncommon',  color:'#5bd94a', hex:0x5bd94a, bg:['#36a02f', '#1d5e19'] },
    { name:'Rare',      color:'#3aa6ff', hex:0x3aa6ff, bg:['#2a7fdc', '#163f7a'] },
    { name:'Epic',      color:'#cd6bff', hex:0xcd6bff, bg:['#9645dd', '#4f1d86'] },
    { name:'Legendary', color:'#ffb52e', hex:0xffb52e, bg:['#ec9420', '#8f4b0b'] },
    { name:'Mythic',    color:'#ffe45c', hex:0xffe45c, bg:['#ffd21f', '#a8460a'] },
    { name:'Ultimate',  color:'#ff5ce1', hex:0xff5ce1, bg:['#ff3fd0', '#3b0f8a'] },
  ];
  I.MYTHIC = 5; I.ULT = 6;
  // dmg/reload per rarity; spread in radians; struct = damage to builds
  const WEAPONS = I.WEAPONS = {
    ar:     { name:'Assault Rifle',   ammo:'medium',  dmg:[30, 31, 33, 35, 36, 39], rate:5.5,  mag:30, reload:[2.6, 2.5, 2.4, 2.3, 2.2, 2.0],  hip:0.035, ads:0.01,  bloom:0.007, maxBloom:0.05, range:200, head:1.5, struct:30,  auto:true,  rar:[0, 1, 2, 3, 4, 5], zoom:1.4, kick:0.012 },
    smg:    { name:'SMG',             ammo:'light',   dmg:[16, 17, 18, 19, 20, 22], rate:11,   mag:30, reload:[2.3, 2.2, 2.1, 2.0, 1.9, 1.7],  hip:0.05,  ads:0.032, bloom:0.004, maxBloom:0.07, range:90,  head:1.75, struct:17, auto:true,  rar:[0, 1, 2, 3, 5], zoom:1.15, kick:0.007 },
    pistol: { name:'Pistol',          ammo:'light',   dmg:[24, 25, 26, 27, 28, 31], rate:6.5,  mag:16, reload:[1.5, 1.45, 1.4, 1.35, 1.3, 1.2], hip:0.03, ads:0.012, bloom:0.012, maxBloom:0.06, range:110, head:2,   struct:24,  auto:false, rar:[0, 1, 2, 5],    zoom:1.2, kick:0.015 },
    pump:   { name:'Pump Shotgun',    ammo:'shells',  dmg:[80, 85, 90, 95, 100, 110], rate:0.7, mag:5, reload:[0.6, 0.57, 0.55, 0.52, 0.5, 0.45], perShell:true, pellets:10, hip:0.085, ads:0.07, range:40, falloff:[7, 32], head:2, headCap:220, struct:50, auto:false, rar:[1, 2, 3, 4, 5], zoom:1.1, kick:0.05 },
    sniper: { name:'Sniper Rifle',    ammo:'heavy',   dmg:[100, 105, 110, 116, 120, 132], rate:0.35, mag:1, reload:[2.8, 2.7, 2.6, 2.5, 2.4, 2.2],  hip:0.09,  ads:0,     range:600, head:2.5, struct:100, auto:false, rar:[2, 3, 4, 5],    zoom:4.5, scope:true, kick:0.06 },
    rocket: { name:'Rocket Launcher', ammo:'rockets', dmg:[110, 116, 121, 126, 132, 145], rate:0.75, mag:1, reload:[3.2, 3.1, 3.0, 2.9, 2.8, 2.6],  hip:0.02,  ads:0,     range:300, head:1,   struct:420, auto:false, rar:[3, 4, 5],       zoom:1.3, projectile:48, splash:5.5, kick:0.05 },
    // ---- more guns
    burst:    { name:'Burst Rifle',       ammo:'medium',  dmg:[27, 28, 30, 32, 33, 36], rate:2.6, burst:3, burstGap:0.075, mag:24, reload:[2.7, 2.6, 2.5, 2.4, 2.3, 2.1], hip:0.03, ads:0.008, bloom:0.006, maxBloom:0.04, range:220, head:1.5, struct:28, auto:false, rar:[0, 1, 2, 3, 4, 5], zoom:1.5, kick:0.01 },
    lmg:      { name:'Light Machine Gun', ammo:'medium',  dmg:[22, 23, 24, 25, 26, 28], rate:8, mag:100, reload:[5.0, 4.8, 4.6, 4.4, 4.2, 3.9], hip:0.05, ads:0.025, bloom:0.005, maxBloom:0.08, range:180, head:1.5, struct:35, auto:true, rar:[2, 3, 4, 5], zoom:1.25, kick:0.008 },
    minigun:  { name:'Minigun',           ammo:'light',   dmg:[18, 19, 20, 21, 22, 24], rate:16, spin:true, mag:200, reload:[6.0, 5.8, 5.6, 5.4, 5.2, 4.8], hip:0.06, ads:0.04, bloom:0.003, maxBloom:0.07, range:120, head:1.5, struct:30, auto:true, rar:[3, 4, 5], zoom:1.1, kick:0.004 },
    tac:      { name:'Tactical Shotgun',  ammo:'shells',  dmg:[62, 66, 70, 74, 78, 85], rate:1.5, mag:8, reload:[0.5, 0.48, 0.46, 0.44, 0.42, 0.38], perShell:true, pellets:9, hip:0.07, ads:0.06, range:34, falloff:[6, 26], head:1.8, headCap:160, struct:40, auto:false, rar:[0, 1, 2, 3, 4, 5], zoom:1.1, kick:0.035 },
    hunting:  { name:'Hunting Rifle',     ammo:'heavy',   dmg:[84, 88, 92, 97, 102, 112], rate:0.8, mag:1, reload:[1.6, 1.55, 1.5, 1.45, 1.4, 1.3], hip:0.06, ads:0, range:400, head:2.4, struct:80, auto:false, rar:[0, 1, 2, 3, 4, 5], zoom:2.2, kick:0.05 },
    dmr:      { name:'Marksman Rifle',    ammo:'heavy',   dmg:[40, 42, 44, 46, 48, 53], rate:2.2, mag:10, reload:[2.7, 2.6, 2.5, 2.4, 2.3, 2.1], hip:0.045, ads:0.003, bloom:0.012, maxBloom:0.05, range:420, head:2.0, struct:40, auto:false, scope:true, rar:[2, 3, 4, 5], zoom:3.2, kick:0.03 },
    revolver: { name:'Revolver',          ammo:'medium',  dmg:[48, 51, 54, 57, 60, 66], rate:1.4, mag:6, reload:[2.4, 2.3, 2.2, 2.1, 2.0, 1.8], hip:0.028, ads:0.006, bloom:0.02, maxBloom:0.06, range:150, head:2.0, struct:45, auto:false, rar:[0, 1, 2, 3, 4, 5], zoom:1.25, kick:0.06 },
    grenade:  { name:'Grenade Launcher',  ammo:'rockets', dmg:[90, 95, 100, 105, 110, 120], rate:1.2, mag:6, reload:[3.2, 3.1, 3.0, 2.9, 2.8, 2.6], hip:0.02, ads:0, range:250, head:1, struct:260, auto:false, rar:[2, 3, 4, 5], zoom:1.25, projectile:40, gravity:22, fuse:1.6, bounce:0.45, splash:5, kick:0.04 },
  };
  // ULTIMATE: a step above Mythic (harder hitting, quicker to reload) — vaults only, never rolled
  Object.keys(WEAPONS).forEach(k=>{ const d = WEAPONS[k]; d.dmg[6] = Math.round(d.dmg[5] * 1.12); d.reload[6] = Math.round(d.reload[5] * 88) / 100; });
  const AMMO = I.AMMO = {
    light:   { name:'Light Bullets',  drop:30, max:999, hex:0x8fd2ff },
    medium:  { name:'Medium Bullets', drop:20, max:999, hex:0x4fd67a },
    heavy:   { name:'Heavy Bullets',  drop:4,  max:999, hex:0xe05050 },
    shells:  { name:'Shells',         drop:6,  max:999, hex:0xe6b23e },
    rockets: { name:'Rockets',        drop:2,  max:999, hex:0xd85aa0 },
  };
  const CONS = I.CONS = {
    bandage: { name:'Bandages',     stack:15, use:3.2, hp:15,  hpMax:75,  rar:0, n:5 },
    medkit:  { name:'Med Kit',      stack:3,  use:8,   hp:100, hpMax:100, rar:1, n:1 },
    small:   { name:'Small Shield', stack:6,  use:2,   sh:25,  shMax:50,  rar:1, n:3 },
    big:     { name:'Big Shield',   stack:3,  use:4.5, sh:50,  shMax:100, rar:2, n:1 },
  };
  I.itemName = (it)=> it.kind === 'weapon' ? RAR[it.r].name + ' ' + WEAPONS[it.w].name : it.kind === 'cons' ? CONS[it.c].name : it.kind === 'ammo' ? AMMO[it.a].name : it.m[0].toUpperCase() + it.m.slice(1);
  I.itemRar = (it)=> it.kind === 'weapon' ? it.r : it.kind === 'cons' ? CONS[it.c].rar : 0;
  I.dmg = (it)=> WEAPONS[it.w].dmg[it.r];

  // ------------------------------------------------------------------ loot rolls
  const pick = (r, table)=>{ let s = table.reduce((a, e)=> a + e[1], 0) * r(); for(const e of table){ if((s -= e[1]) <= 0) return e[0]; } return table[0][0]; };
  // on the ground (no Thunder+): 2% Legendary, 1% Mythic — exactly (out of 100)
  const FLOOR_RAR = [[0, 42], [1, 30], [2, 18], [3, 7], [4, 2], [5, 1]];
  const CHEST_RAR = [[0, 16], [1, 33], [2, 31], [3, 15], [4, 5], [5, 1]];
  const GOOD_RAR = [[2, 30], [3, 45], [4, 22], [5, 3]];
  // Thunder+: way better odds, lots of Mythic
  const PLUS_FLOOR = [[1, 18], [2, 30], [3, 26], [4, 16], [5, 10]];
  const PLUS_CHEST = [[2, 10], [3, 24], [4, 31], [5, 35]];
  const PLUS_GOOD = [[3, 10], [4, 35], [5, 55]];
  const WTYPE = I.WTYPE = [['ar', 22], ['pump', 15], ['smg', 13], ['pistol', 9], ['sniper', 7], ['rocket', 3],
    ['burst', 9], ['tac', 9], ['revolver', 6], ['hunting', 6], ['lmg', 5], ['dmr', 5], ['grenade', 3], ['minigun', 2]];
  I.weapon = function(r, rarTable, type){
    // the rarity first, so the odds in the tables are the real odds
    let rr = pick(r, rarTable || FLOOR_RAR);
    // a Legendary or Mythic roll picks a weapon that comes in it
    const w = type || pick(r, rr >= 4 ? WTYPE.filter(([k])=> WEAPONS[k].rar.indexOf(rr) >= 0) : WTYPE), def = WEAPONS[w];
    // any other weapon that doesn't come in the rarity rolled gets the closest one it does —
    // but never moves up into Legendary or Mythic (that would make them commoner than the odds say)
    if(def.rar.indexOf(rr) < 0){
      const ok = def.rar.filter(x=> x < 4 || x <= rr);
      rr = ok.reduce((b, x)=> Math.abs(x - rr) < Math.abs(b - rr) ? x : b, ok[0]);
    }
    return { kind:'weapon', w, r: rr, mag: def.mag };
  };
  I.ammoFor = (w)=> ({ kind:'ammo', a: WEAPONS[w].ammo, n: AMMO[WEAPONS[w].ammo].drop * (WEAPONS[w].mag > 5 ? 1 : 1) });
  I.cons = function(r){ const c = pick(r, [['bandage', 34], ['small', 30], ['medkit', 14], ['big', 22]]); return { kind:'cons', c, n: CONS[c].n }; };
  I.chest = function(r, good, plus){
    const out = [];
    const wp = I.weapon(r, plus ? (good ? PLUS_GOOD : PLUS_CHEST) : good ? GOOD_RAR : CHEST_RAR); out.push(wp, I.ammoFor(wp.w));
    if(r() < 0.65) out.push(I.cons(r));
    out.push({ kind:'mats', m: ['wood', 'wood', 'brick', 'metal'][(r() * 4) | 0], n: 30 });
    return out;
  };
  I.floor = function(r, plus){
    if(r() < 0.66){ const wp = I.weapon(r, plus ? PLUS_FLOOR : FLOOR_RAR); return [wp, I.ammoFor(wp.w)]; }
    return [I.cons(r)];
  };
  // an ULTIMATE VAULT (opened when an Ultimate crashes into the match): an Ultimate weapon, a
  // Mythic one at higher Ultimate levels, shields and materials — the same for whoever opens it
  const VAULT_W = ['ar', 'pump', 'smg', 'burst', 'tac', 'sniper', 'dmr', 'revolver', 'lmg', 'rocket'];
  I.ultWeapon = (r, w)=>{ w = w || VAULT_W[(r() * VAULT_W.length) | 0]; return { kind:'weapon', w, r: 6, mag: WEAPONS[w].mag }; };
  I.vault = function(r, lv){
    const a = I.ultWeapon(r), out = [a, I.ammoFor(a.w), I.ammoFor(a.w)];
    if(lv >= 3){ const b = I.weapon(r, [[4, 40], [5, 60]]); out.push(b, I.ammoFor(b.w)); }
    out.push({ kind:'cons', c:'big', n: 2 }, { kind:'mats', m: 'metal', n: 60 });
    return out;
  };
  I.ammoBox = function(r){ const keys = Object.keys(AMMO).filter(k=> k !== 'rockets' || r() < 0.3); const a = keys[(r() * keys.length) | 0], b = keys[(r() * keys.length) | 0]; return [{ kind:'ammo', a, n: AMMO[a].drop }, { kind:'ammo', a: b, n: AMMO[b].drop }]; };

  // ------------------------------------------------------------------ 3D models (barrel along +z)
  const M = {};
  const mat = (key, make)=> M[key] || (M[key] = make());
  const dark = ()=> mat('dark', ()=> new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.6, roughness: 0.45 }));
  const grip = ()=> mat('grip', ()=> new THREE.MeshStandardMaterial({ color: 0x15171b, metalness: 0.1, roughness: 0.8 }));
  const wood = ()=> mat('wood', ()=> new THREE.MeshStandardMaterial({ color: 0x8a5a32, metalness: 0, roughness: 0.7 }));
  const accent = (r)=> mat('acc' + r, ()=> new THREE.MeshStandardMaterial({ color: RAR[r].hex, emissive: RAR[r].hex, emissiveIntensity: 0.35, metalness: 0.3, roughness: 0.4 }));
  const box = (w, h, d, m, x, y, z)=>{ const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x || 0, y || 0, z || 0); return o; };
  const cyl = (r, l, m, x, y, z)=>{ const g = new THREE.CylinderGeometry(r, r, l, 10); g.rotateX(Math.PI / 2); const o = new THREE.Mesh(g, m); o.position.set(x || 0, y || 0, z || 0); return o; };
  // Mythic weapons are polished gold with a bright glow
  const mythic = ()=> mat('mythic', ()=> new THREE.MeshStandardMaterial({ color: 0xd9a520, emissive: 0x5a3a00, emissiveIntensity: 0.4, metalness: 1, roughness: 0.22 }));
  // Ultimate weapons: deep violet metal with hot-pink glowing parts
  const ultM = ()=> mat('ultM', ()=> new THREE.MeshStandardMaterial({ color: 0x3a1670, emissive: 0x2a0a5a, emissiveIntensity: 0.6, metalness: 1, roughness: 0.2 }));
  I.weaponMesh = function(w, r){
    const g = new THREE.Group(), a = r === 6 ? mat('accU', ()=> new THREE.MeshStandardMaterial({ color: 0xff9af0, emissive: 0xff3fd0, emissiveIntensity: 1.6, metalness: 0.3, roughness: 0.25 })) : r === 5 ? mat('accM', ()=> new THREE.MeshStandardMaterial({ color: 0xfff1a0, emissive: 0xffd23f, emissiveIntensity: 1.2, metalness: 0.3, roughness: 0.3 })) : accent(r), d = r === 6 ? ultM() : r === 5 ? mythic() : dark();
    if(w === 'ar'){ g.add(box(0.13, 0.17, 0.62, d, 0, 0, 0.15), cyl(0.035, 0.42, d, 0, 0.03, 0.66), box(0.1, 0.22, 0.09, grip(), 0, -0.17, 0.06), box(0.08, 0.2, 0.1, a, 0, -0.15, 0.27), box(0.11, 0.15, 0.28, grip(), 0, -0.01, -0.25), box(0.14, 0.05, 0.4, a, 0, 0.1, 0.15), box(0.06, 0.07, 0.14, d, 0, 0.15, 0.1)); }
    else if(w === 'smg'){ g.add(box(0.12, 0.16, 0.42, d, 0, 0, 0.1), cyl(0.03, 0.16, d, 0, 0.02, 0.38), box(0.08, 0.2, 0.08, grip(), 0, -0.15, 0.02), box(0.07, 0.26, 0.08, a, 0, -0.18, 0.18), box(0.13, 0.04, 0.3, a, 0, 0.1, 0.1)); }
    else if(w === 'pistol'){ g.add(box(0.09, 0.12, 0.3, d, 0, 0, 0.1), box(0.08, 0.2, 0.09, grip(), 0, -0.13, 0.0), box(0.1, 0.03, 0.26, a, 0, 0.075, 0.1)); }
    else if(w === 'pump'){ g.add(cyl(0.05, 0.75, d, 0, 0.04, 0.38), cyl(0.045, 0.6, d, 0, -0.06, 0.32), box(0.1, 0.12, 0.26, wood(), 0, -0.06, 0.38), box(0.11, 0.16, 0.24, d, 0, 0, 0.0), box(0.1, 0.18, 0.32, wood(), 0, -0.06, -0.24), box(0.12, 0.04, 0.24, a, 0, 0.1, 0.02)); }
    else if(w === 'sniper'){ g.add(box(0.11, 0.15, 0.6, d, 0, 0, 0.12), cyl(0.032, 0.7, d, 0, 0.03, 0.75), cyl(0.06, 0.42, grip(), 0, 0.16, 0.1), box(0.1, 0.2, 0.36, wood(), 0, -0.04, -0.3), box(0.08, 0.18, 0.08, grip(), 0, -0.15, 0.0), box(0.12, 0.04, 0.5, a, 0, 0.085, 0.14)); }
    else if(w === 'burst'){ g.add(box(0.12, 0.16, 0.5, d, 0, 0, 0.12), cyl(0.032, 0.34, d, 0, 0.03, 0.52), box(0.1, 0.2, 0.08, grip(), 0, -0.16, 0.02), box(0.09, 0.24, 0.12, a, 0, -0.18, 0.22), box(0.1, 0.13, 0.22, grip(), 0, 0, -0.24), box(0.05, 0.05, 0.36, a, 0, 0.11, 0.12), box(0.07, 0.08, 0.1, d, 0, 0.16, 0.0)); }
    else if(w === 'lmg'){ g.add(box(0.15, 0.18, 0.7, d, 0, 0, 0.15), cyl(0.04, 0.55, d, 0, 0.03, 0.75), box(0.2, 0.16, 0.2, a, 0, -0.16, 0.16), box(0.1, 0.2, 0.08, grip(), 0, -0.16, -0.05), box(0.12, 0.16, 0.3, grip(), 0, -0.01, -0.33), box(0.16, 0.05, 0.4, a, 0, 0.11, 0.2), cyl(0.012, 0.3, d, 0.08, -0.14, 0.85), cyl(0.012, 0.3, d, -0.08, -0.14, 0.85)); }
    else if(w === 'minigun'){ for(let n = 0; n < 6; n++){ const an = n / 6 * Math.PI * 2; g.add(cyl(0.025, 0.85, d, Math.cos(an) * 0.07, 0.03 + Math.sin(an) * 0.07, 0.6)); } g.add(cyl(0.12, 0.12, a, 0, 0.03, 0.22), cyl(0.12, 0.08, a, 0, 0.03, 0.95), box(0.2, 0.22, 0.4, d, 0, 0, -0.1), box(0.08, 0.24, 0.1, grip(), 0, -0.18, -0.02), box(0.06, 0.06, 0.3, grip(), 0, 0.2, -0.05)); }
    else if(w === 'tac'){ g.add(cyl(0.045, 0.62, d, 0, 0.04, 0.38), cyl(0.04, 0.5, d, 0, -0.05, 0.32), box(0.1, 0.12, 0.22, a, 0, -0.06, 0.36), box(0.11, 0.16, 0.26, d, 0, 0, 0.0), box(0.08, 0.2, 0.08, grip(), 0, -0.16, -0.05), box(0.09, 0.14, 0.26, grip(), 0, -0.02, -0.24)); }
    else if(w === 'hunting'){ g.add(cyl(0.03, 0.8, d, 0, 0.04, 0.6), box(0.1, 0.12, 0.42, d, 0, 0, 0.1), box(0.1, 0.16, 0.7, wood(), 0, -0.05, 0.05), box(0.1, 0.2, 0.3, wood(), 0, -0.08, -0.38), box(0.11, 0.03, 0.2, a, 0, 0.07, 0.08)); }
    else if(w === 'dmr'){ g.add(box(0.11, 0.15, 0.62, d, 0, 0, 0.12), cyl(0.03, 0.55, d, 0, 0.03, 0.7), cyl(0.055, 0.34, grip(), 0, 0.15, 0.1), box(0.08, 0.18, 0.1, a, 0, -0.15, 0.18), box(0.08, 0.18, 0.08, grip(), 0, -0.15, -0.02), box(0.1, 0.17, 0.3, grip(), 0, -0.02, -0.32), box(0.12, 0.04, 0.4, a, 0, 0.085, 0.14)); }
    else if(w === 'revolver'){ g.add(cyl(0.03, 0.32, d, 0, 0.04, 0.24), cyl(0.07, 0.12, a, 0, 0.01, 0.04), box(0.07, 0.1, 0.16, d, 0, 0.02, -0.04), box(0.07, 0.2, 0.09, wood(), 0, -0.12, -0.08)); }
    else if(w === 'grenade'){ g.add(cyl(0.08, 0.6, d, 0, 0.05, 0.3), cyl(0.13, 0.2, a, 0, -0.02, 0.0), box(0.08, 0.2, 0.08, grip(), 0, -0.16, -0.1), box(0.09, 0.14, 0.28, grip(), 0, -0.02, -0.3), box(0.04, 0.08, 0.1, d, 0, 0.15, 0.1)); }
    else if(w === 'rocket'){ g.add(cyl(0.13, 1.15, d, 0, 0.08, 0.18), cyl(0.15, 0.18, a, 0, 0.08, 0.74), cyl(0.15, 0.16, a, 0, 0.08, -0.38), box(0.08, 0.22, 0.09, grip(), 0, -0.13, 0.1), box(0.06, 0.12, 0.16, d, -0.12, 0.2, 0.25)); }
    g.traverse(o=>{ if(o.isMesh) o.castShadow = true; });
    return g;
  };
  I.pickaxeMesh = function(){
    const g = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.0, 8), wood()); handle.position.y = 0.3;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.78), mat('pick', ()=> new THREE.MeshStandardMaterial({ color: 0xc9d3dc, metalness: 0.8, roughness: 0.3 }))); head.position.y = 0.78;
    const tip1 = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.18, 6), head.material); tip1.rotation.x = Math.PI / 2; tip1.position.set(0, 0.78, 0.47);
    const glow = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.16), accent(2)); glow.position.y = 0.78;
    g.add(handle, head, tip1, glow);
    g.traverse(o=>{ if(o.isMesh) o.castShadow = true; });
    return g;
  };
  I.consMesh = function(c){
    const g = new THREE.Group();
    const white = mat('white', ()=> new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 }));
    const blue = mat('shield', ()=> new THREE.MeshStandardMaterial({ color: 0x47b5ff, emissive: 0x1f7fd6, emissiveIntensity: 0.6, roughness: 0.2, transparent: true, opacity: 0.9 }));
    if(c === 'bandage'){ const r = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.2, 14), white); r.rotation.z = Math.PI / 2; g.add(r); }
    else if(c === 'medkit'){ g.add(box(0.5, 0.32, 0.34, white), box(0.06, 0.2, 0.36, mat('red', ()=> new THREE.MeshStandardMaterial({ color: 0xe23b3b })), 0, 0, 0), box(0.06, 0.06, 0.36, mat('red'), 0, 0, 0)); g.children[2].scale.set(3, 1, 1); }
    else if(c === 'small'){ const b = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), blue); const n = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.14, 8), white); n.position.y = 0.17; g.add(b, n); }
    else { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.48, 14), blue); const n = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.14, 8), white); n.position.y = 0.3; g.add(b, n); }
    return g;
  };
  I.ammoMesh = function(a){ const g = new THREE.Group(); g.add(box(0.36, 0.22, 0.26, mat('am' + a, ()=> new THREE.MeshStandardMaterial({ color: AMMO[a].hex, roughness: 0.5 })))); return g; };
  I.matsMesh = function(m){
    const c = m === 'wood' ? 0xa8713c : m === 'brick' ? 0xb8573d : 0x8ea3b6, g = new THREE.Group(), mm = mat('mat' + m, ()=> new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 }));
    for(let n = 0; n < 3; n++) g.add(box(0.5, 0.1, 0.22, mm, 0, n * 0.11, (n % 2) * 0.04));
    return g;
  };
  I.itemMesh = (it)=> it.kind === 'weapon' ? I.weaponMesh(it.w, it.r) : it.kind === 'cons' ? I.consMesh(it.c) : it.kind === 'ammo' ? I.ammoMesh(it.a) : I.matsMesh(it.m);
  // a dropped item: the thing itself, floating and turning, in a beam of its rarity's colour
  const beamTex = (function(){ let t = null; return ()=>{ if(t) return t; const cv = document.createElement('canvas'); cv.width = 4; cv.height = 64; const x = cv.getContext('2d'); const gr = x.createLinearGradient(0, 64, 0, 0); gr.addColorStop(0, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 4, 64); t = new THREE.CanvasTexture(cv); return t; }; })();
  I.pickupMesh = function(it){
    const g = new THREE.Group(), r = I.itemRar(it);
    const m = I.itemMesh(it); m.position.y = 0.55; m.rotation.y = Math.random() * 6; g.add(m); g.userData.spin = m;
    if(it.kind === 'weapon' || it.kind === 'cons'){
      const my = r >= 5, bh = r === 6 ? 6.5 : my ? 4.4 : 2.6;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(my ? 0.3 : 0.22, my ? 0.3 : 0.22, bh, 10, 1, true), new THREE.MeshBasicMaterial({ color: RAR[r].hex, map: beamTex(), transparent: true, opacity: my ? 0.8 : 0.55, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.y = bh / 2; g.add(beam);
      if(my) g.userData.mythic = beam;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.55, 20), new THREE.MeshBasicMaterial({ color: RAR[r].hex, transparent: true, opacity: 0.45, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; g.add(ring);
    }
    return g;
  };
  I.chestMesh = function(){
    const g = new THREE.Group();
    const gold = mat('gold', ()=> new THREE.MeshStandardMaterial({ color: 0xf0b43c, emissive: 0x8a5a10, emissiveIntensity: 0.55, metalness: 0.7, roughness: 0.3 }));
    const wd = mat('chestwood', ()=> new THREE.MeshStandardMaterial({ color: 0x8a5a2c, roughness: 0.7 }));
    g.add(box(1.2, 0.62, 0.78, wd, 0, 0.31, 0), box(1.26, 0.1, 0.84, gold, 0, 0.05, 0), box(1.26, 0.1, 0.84, gold, 0, 0.58, 0), box(0.16, 0.22, 0.06, gold, 0, 0.45, 0.41));
    const lid = new THREE.Group(); lid.position.set(0, 0.62, -0.39);
    const lidM = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 1.2, 12, 1, false, 0, Math.PI), wd); lidM.rotation.z = Math.PI / 2; lidM.position.set(0, 0, 0.39);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.12, 12, 1, false, 0, Math.PI), gold); band.rotation.z = Math.PI / 2; band.position.set(0, 0, 0.39);
    lid.add(lidM, band); g.add(lid); g.userData.lid = lid;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xffcf5a, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.set(2.6, 2.0, 1); glow.position.y = 0.6; g.add(glow); g.userData.glow = glow;
    g.traverse(o=>{ if(o.isMesh){ o.castShadow = true; } });
    return g;
  };
  // an ULTIMATE VAULT: a big violet chest with pink bands; sealed (a glowing lock) until an
  // Ultimate crashes into the match. The Anchor Vault is gold-trimmed.
  I.vaultMesh = function(anchor){
    const g = new THREE.Group();
    const body = mat('vaultB', ()=> new THREE.MeshStandardMaterial({ color: 0x2c1458, emissive: 0x16072e, emissiveIntensity: 0.5, metalness: 0.85, roughness: 0.28 }));
    const band = anchor ? mat('gold', ()=> new THREE.MeshStandardMaterial({ color: 0xf0b43c, emissive: 0x8a5a10, emissiveIntensity: 0.55, metalness: 0.7, roughness: 0.3 }))
      : mat('vaultP', ()=> new THREE.MeshStandardMaterial({ color: 0xff7ae6, emissive: 0xff3fd0, emissiveIntensity: 1.1, metalness: 0.4, roughness: 0.3 }));
    g.add(box(1.9, 0.95, 1.2, body, 0, 0.475, 0), box(2.0, 0.14, 1.3, band, 0, 0.07, 0), box(2.0, 0.14, 1.3, band, 0, 0.88, 0), box(0.12, 0.95, 1.3, band, -0.7, 0.475, 0), box(0.12, 0.95, 1.3, band, 0.7, 0.475, 0));
    const lid = new THREE.Group(); lid.position.set(0, 0.95, -0.6);
    const lidM = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 1.9, 14, 1, false, 0, Math.PI), body); lidM.rotation.z = Math.PI / 2; lidM.position.set(0, 0, 0.6);
    const lb = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.16, 14, 1, false, 0, Math.PI), band); lb.rotation.z = Math.PI / 2; lb.position.set(0, 0, 0.6);
    lid.add(lidM, lb); g.add(lid); g.userData.lid = lid;
    // the seal: a glowing lock on the front
    const lock = new THREE.Group();
    lock.add(box(0.36, 0.3, 0.1, band, 0, 0, 0), new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.035, 8, 16, Math.PI), band));
    lock.children[1].position.y = 0.15; lock.position.set(0, 0.62, 0.66); g.add(lock); g.userData.lock = lock;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: anchor ? 0xffd25a : 0xff5ce1, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.set(4.2, 3.0, 1); glow.position.y = 0.9; g.add(glow); g.userData.glow = glow;
    g.traverse(o=>{ if(o.isMesh){ o.castShadow = true; } });
    return g;
  };
  // the tall beam over an open vault, seen from across the island
  I.vaultBeam = function(anchor){
    const g = new THREE.Group();
    [[0.35, 0xffffff, 0.75], [1.1, anchor ? 0xffd25a : 0xff5ce1, 0.35], [2.4, 0x7fd8ff, 0.12]].forEach(([r, col, op])=>{
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 220, 16, 1, true), new THREE.MeshBasicMaterial({ color: col, map: beamTex(), transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.position.y = 110; m.userData.op = op; g.add(m);
    });
    return g;
  };
  I.ammoBoxMesh = function(){
    const g = new THREE.Group(), gr = mat('abox', ()=> new THREE.MeshStandardMaterial({ color: 0x4f7a3a, roughness: 0.7 })), y = mat('aboxy', ()=> new THREE.MeshStandardMaterial({ color: 0xf2c94c, roughness: 0.5 }));
    g.add(box(0.9, 0.48, 0.5, gr, 0, 0.24, 0), box(0.92, 0.06, 0.52, y, 0, 0.36, 0));
    g.traverse(o=>{ if(o.isMesh) o.castShadow = true; });
    return g;
  };
  let _glow = null;
  function glowTex(){
    if(_glow) return _glow;
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return (_glow = new THREE.CanvasTexture(cv));
  }
  I.glowTex = glowTex;

  // ------------------------------------------------------------------ HUD icons (little silhouettes)
  const ICONS = {};
  I.icon = function(key){
    if(ICONS[key]) return ICONS[key];
    const cv = document.createElement('canvas'); cv.width = cv.height = 96; const x = cv.getContext('2d');
    x.fillStyle = '#fff'; x.strokeStyle = '#fff'; x.lineJoin = 'round'; x.lineCap = 'round';
    const R = (a, b, c, d)=> x.fillRect(a, b, c, d);
    x.save(); x.translate(48, 48);
    if(key === 'ar'){ R(-38, -8, 52, 12); R(14, -5, 24, 5); R(-14, 4, 8, 16); R(-2, 4, 8, 20); R(-44, -6, 10, 16); R(-20, -14, 12, 6); }
    else if(key === 'smg'){ R(-26, -8, 40, 12); R(14, -5, 12, 5); R(-16, 4, 8, 14); R(2, 4, 7, 20); R(-24, -12, 30, 3); }
    else if(key === 'pistol'){ R(-18, -12, 34, 11); R(-14, -1, 10, 20); }
    else if(key === 'pump'){ R(-40, -6, 24, 11); R(-16, -8, 22, 12); R(6, -8, 34, 6); R(6, -1, 26, 6); R(14, -2, 14, 8); }
    else if(key === 'sniper'){ R(-44, -4, 26, 10); R(-18, -6, 36, 10); R(18, -4, 28, 4); R(-14, -16, 24, 7); R(-10, 4, 7, 14); }
    else if(key === 'rocket'){ x.beginPath(); x.roundRect ? x.roundRect(-40, -11, 78, 18, 6) : x.rect(-40, -11, 78, 18); x.fill(); R(-6, 7, 8, 14); R(28, -14, 10, 24); }
    else if(key === 'burst'){ R(-34, -8, 44, 12); R(10, -5, 22, 5); R(-12, 4, 8, 15); R(0, 4, 9, 20); R(-40, -6, 8, 14); R(-18, -14, 22, 4); }
    else if(key === 'lmg'){ R(-44, -8, 62, 13); R(18, -5, 26, 5); R(-8, 5, 16, 14); R(-20, 5, 7, 15); R(-48, -6, 8, 15); R(26, 0, 3, 18); R(34, 0, 3, 18); }
    else if(key === 'minigun'){ R(-34, -14, 26, 28); for(let n = 0; n < 3; n++) R(-8, -12 + n * 8, 50, 4); R(-24, 14, 8, 14); R(-30, -20, 18, 5); }
    else if(key === 'tac'){ R(-36, -6, 20, 11); R(-16, -8, 22, 13); R(6, -8, 32, 5); R(6, -1, 24, 5); R(10, -2, 16, 8); R(-12, 5, 7, 14); }
    else if(key === 'hunting'){ R(-46, -2, 28, 10); R(-18, -6, 26, 9); R(8, -5, 38, 4); R(-14, 3, 6, 12); }
    else if(key === 'dmr'){ R(-44, -4, 24, 10); R(-20, -7, 34, 11); R(14, -4, 30, 4); R(-14, -17, 22, 7); R(-6, 4, 7, 15); R(4, 4, 8, 13); }
    else if(key === 'revolver'){ R(-10, -10, 34, 7); x.beginPath(); x.arc(-8, -6, 9, 0, 7); x.fill(); R(-22, -4, 10, 22); }
    else if(key === 'grenade'){ R(-30, -10, 60, 14); x.beginPath(); x.arc(-8, 0, 13, 0, 7); x.fill(); R(-24, 6, 8, 16); R(-40, -6, 12, 12); }
    else if(key === 'pickaxe'){ x.lineWidth = 7; x.beginPath(); x.moveTo(-22, 30); x.lineTo(16, -14); x.stroke(); x.lineWidth = 9; x.beginPath(); x.moveTo(-6, -34); x.quadraticCurveTo(22, -26, 34, 2); x.stroke(); }
    else if(key === 'bandage'){ x.beginPath(); x.arc(0, 0, 22, 0, 7); x.fill(); x.fillStyle = '#c9c9c9'; x.beginPath(); x.arc(0, 0, 8, 0, 7); x.fill(); }
    else if(key === 'medkit'){ R(-26, -18, 52, 38); x.fillStyle = '#e33'; R(-5, -12, 10, 26); R(-13, -4, 26, 10); }
    else if(key === 'small'){ x.fillStyle = '#7fd0ff'; x.beginPath(); x.arc(0, 6, 18, 0, 7); x.fill(); x.fillStyle = '#fff'; R(-5, -24, 10, 14); }
    else if(key === 'big'){ x.fillStyle = '#7fd0ff'; R(-18, -16, 36, 40); x.fillStyle = '#fff'; R(-7, -28, 14, 12); }
    else if(key === 'wood' || key === 'brick' || key === 'metal'){ x.fillStyle = key === 'wood' ? '#c98a4b' : key === 'brick' ? '#c9654a' : '#a9bccd'; for(let n = 0; n < 3; n++) R(-24, 8 - n * 12, 48, 9); }
    x.restore();
    return (ICONS[key] = cv.toDataURL());
  };
})();
