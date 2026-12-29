// rbx/tb-bg-war.js — THUNDER BATTLEGROUNDS' endless war (TBWar). It never starts and never ends: no
// timer, no rounds, no last one standing. Players drop in, fight, and leave; the war goes on.
// The server runs it (tbground.js, in its own thread or in several); if there's no server to reach,
// the same code runs in the page, so you can always fight.
//
// How it holds any number of players:
//  - The world is cut into REGIONS of 65,536 m. A region only knows what's in it, and talks to the outside
//    only in messages (this.post / region.on) — so any region can run in any thread, or on another machine.
//  - Walk over a border and your player is packed up and handed to the next region (handoff). Near a border,
//    regions tell each other what's there (ghosts), so nobody can see where the seams are.
//  - AREA OF INTEREST: you're only told about what's within VIEW metres of you — the closest things 15 times a
//    second, the furthest 3 times. Each soldier's record is made once a tick and copied to whoever can see it.
//    Battles far away are only blips on the Warfront Map (a list of busy squares, once a second).
//  - Nothing here counts players to turn anyone away.
// The HUB (one of it) knows which region everybody is in, and runs the big picture: the WARFRONT DIRECTOR keeps
// battles going all over the world, and moves the front on when one is won. The regions' own part of the
// Director puts a fight, soldiers and supply drops near anybody who has wandered off alone.
//
// The server decides everything that matters: health, damage, who's hit, who owns what (hits are checked
// for range, rate, weapon, and whether there's a wall or a hill in between).
'use strict';
(function(root, make){ if(typeof module === 'object' && module.exports) module.exports = make(); else root.TBWar = make(); })(typeof self !== 'undefined' ? self : this, function(){
  const T = {};
  const REGION = T.REGION = 65536, CELL = 256, VIEW = T.VIEW = 620, KEEP = 720, TICK = T.TICK = 1000 / 15, MAXREC = 96, REC = T.REC = 41, MAGIC = T.MAGIC = 0xB6;
  const ST = T.ST = ['pod', 'sky', 'glide', 'ground', 'dead'], POD = 0, SKY = 1, GLIDE = 2, GROUND = 3, DEAD = 4;
  T.FACTIONS = [{ id: 0, name: 'Volt', color: '#4dc3ff', hex: 0x4dc3ff }, { id: 1, name: 'Ember', color: '#ff7a3c', hex: 0xff7a3c }];
  // what you drop in with (Rare; better guns come from supply drops and from whoever had them)
  T.KITS = {
    assault: { name: 'Assault', icon: 'ar', slots: [['w', 'ar', 2], ['w', 'tac', 1], ['c', 'big', 2], ['c', 'medkit', 1]], ammo: { medium: 240, shells: 32 }, mats: 60 },
    breacher: { name: 'Breacher', icon: 'pump', slots: [['w', 'pump', 2], ['w', 'smg', 2], ['c', 'big', 2], ['c', 'medkit', 1]], ammo: { light: 240, shells: 40 }, mats: 90 },
    marksman: { name: 'Marksman', icon: 'sniper', slots: [['w', 'sniper', 2], ['w', 'pistol', 2], ['w', 'dmr', 2], ['c', 'medkit', 1]], ammo: { heavy: 90, light: 96 }, mats: 60 },
    heavy: { name: 'Heavy', icon: 'lmg', slots: [['w', 'lmg', 2], ['w', 'grenade', 2], ['c', 'big', 2]], ammo: { medium: 400, rockets: 10 }, mats: 60 },
    scout: { name: 'Scout', icon: 'burst', slots: [['w', 'burst', 2], ['w', 'revolver', 2], ['c', 'small', 4], ['c', 'bandage', 5]], ammo: { medium: 260 }, mats: 120 },
  };
  const POD_H = T.POD_H = 820;                     // you leave the dropship this high above the ground
  const SKILL = 0.23, NAMES = ['Reyes', 'Novak', 'Okafor', 'Haddad', 'Lindqvist', 'Tanaka', 'Moreau', 'Singh', 'Castro', 'Petrov', 'Adeyemi', 'Khalil', 'Walsh', 'Ito', 'Mendes', 'Farah', 'Kowalski', 'Bauer', 'Santos', 'Nakamura', 'Osei', 'Larsen', 'Rahman', 'Dubois', 'Volkov', 'Amari', 'Costa', 'Yilmaz', 'Hassan', 'Park'];
  const RANK = ['Pvt.', 'Pvt.', 'Cpl.', 'Cpl.', 'Sgt.', 'Lt.'], BOTGUN = ['ar', 'ar', 'smg', 'burst', 'lmg', 'dmr', 'pump', 'smg'];
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v, r2 = (v)=> Math.round(v * 100) / 100, hyp = Math.hypot;
  const num = (v)=> typeof v === 'number' && isFinite(v), int = Number.isInteger;
  T.regionKey = (x, z)=> Math.floor(x / REGION) + ':' + Math.floor(z / REGION);
  function bucket(o, rate, burst, cost, now){ if(o.t === undefined){ o.t = burst; o.at = now; } o.t = Math.min(burst, o.t + (now - o.at) / 1000 * rate); o.at = now; if(o.t < cost) return false; o.t -= cost; return true; }

  // ================================================================== A REGION
  T.Region = function(key, env, post){
    const G = env.gen, WP = env.items.WEAPONS, CONS = env.items.CONS, AMMO = env.items.AMMO, WK = Object.keys(WP), CK = Object.keys(CONS);
    const [RX, RZ] = key.split(':').map(Number), X0 = RX * REGION, Z0 = RZ * REGION, rnd = Math.random;
    const R = { key, ents: new Map(), players: new Map(), ghosts: new Map(), fronts: new Map(), pickups: new Map(), crates: new Map(), pieces: new Map(), broken: new Map(), idle: 0, tick: 0, ms: 0 };
    const grid = new Map(), cellOf = (x, z)=> (Math.floor(x / CELL) + 40000) * 100000 + Math.floor(z / CELL) + 40000;
    let now = 0, seq = (((RX * 73856093) ^ (RZ * 19349663)) >>> 0) % 8191 * 262144, nid = 0, pid = 0;
    const newId = ()=> 0x80000000 + (seq + (++nid & 262143)) % 0x7fffffff;
    const put = (E)=>{ const c = cellOf(E.x, E.z); if(E.cell === c) return; if(E.cell !== undefined){ const o = grid.get(E.cell); if(o){ o.delete(E); if(!o.size) grid.delete(E.cell); } } E.cell = c; let s = grid.get(c); if(!s) grid.set(c, s = new Set()); s.add(E); };
    const lift = (E)=>{ if(E.cell === undefined) return; const o = grid.get(E.cell); if(o){ o.delete(E); if(!o.size) grid.delete(E.cell); } E.cell = undefined; };
    function* near(x, z, r){ const i0 = Math.floor((x - r) / CELL), i1 = Math.floor((x + r) / CELL), k0 = Math.floor((z - r) / CELL), k1 = Math.floor((z + r) / CELL); for(let i = i0; i <= i1; i++) for(let k = k0; k <= k1; k++){ const s = grid.get((i + 40000) * 100000 + k + 40000); if(s) for(const E of s) if((E.x - x) * (E.x - x) + (E.z - z) * (E.z - z) < r * r) yield E; } }
    // tell everybody within r metres of (x, z) something: written out once, however many hear it
    function say(x, z, r, ev, except, fwd){
      const s = typeof ev === 'string' ? ev : JSON.stringify(ev); for(const E of near(x, z, r)) if(E.P && E.id !== except) E.P.out.push(s);
      if(!fwd) border(x, z, r, (to)=> post({ k: 'ev', to, x, z, r, s }));
    }
    const tell = (E, ev)=>{ if(E.P) E.P.out.push(JSON.stringify(ev)); };
    // the neighbours whose land is within r of a spot
    function border(x, z, r, fn){ const l = x - X0 < r, ri = X0 + REGION - x < r, u = z - Z0 < r, d = Z0 + REGION - z < r; if(!(l || ri || u || d)) return; for(let a = -1; a <= 1; a++) for(let b = -1; b <= 1; b++){ if((!a && !b) || (a < 0 && !l) || (a > 0 && !ri) || (b < 0 && !u) || (b > 0 && !d)) continue; fn((RX + a) + ':' + (RZ + b)); } }
    function record(E){
      if(E.recT === R.tick) return E.rec; if(!E.rec){ E.rec = new Uint8Array(REC); E.dv = new DataView(E.rec.buffer); } E.recT = R.tick; const d = E.dv;
      d.setUint32(0, E.id, true); d.setUint8(4, E.f | (E.bot ? 2 : 0)); d.setFloat64(5, E.x, true); d.setFloat32(13, E.y, true); d.setFloat64(17, E.z, true); d.setInt16(25, clamp(E.vx * 100, -32000, 32000), true); d.setInt16(27, clamp(E.vy * 100, -32000, 32000), true); d.setInt16(29, clamp(E.vz * 100, -32000, 32000), true);
      d.setUint16(31, ((E.yaw % 6.2831853 + 6.2831853) % 6.2831853) * 10430, true); d.setInt16(33, clamp(E.pitch, -1.6, 1.6) * 20000, true); d.setUint8(35, E.st); d.setUint8(36, E.fl); d.setUint8(37, E.w); d.setUint8(38, E.r); d.setUint8(39, Math.ceil(clamp(E.hp, 0, 255))); d.setUint8(40, Math.ceil(clamp(E.sh, 0, 255))); return E.rec;
    }
    const card = (E)=> ['in', E.id, E.name, E.f, E.bot ? 1 : 0, E.av || null, E.sq || 0];

    // ---------------------------------------------------------------- damage
    function hurt(E, dmg, by, how, head){
      if(!E || E.st === DEAD || E.hp <= 0) return; if(E.safeT > now) return;
      if(E.ghost){ post({ k: 'hurt', to: E.ghost, id: E.id, dmg, by: by && { id: by.id, name: by.name, f: by.f, x: by.x, z: by.z }, how, head }); return; }
      const s = Math.min(E.sh, dmg); E.sh -= s; E.hp -= dmg - s; E.hurtAt = now; if(by){ E.lastBy = by; E.lastByAt = now; if(E.bot && !E.tgt) E.tgt = by.id; }
      if(E.P) tell(E, ['hurt', Math.round(dmg), s > 0 ? 1 : 0, by ? by.id : 0, by ? r2(by.x) : 0, by ? r2(by.z) : 0]);
      if(E.hp <= 0) die(E, by, how, head);
    }
    function die(E, by, how, head){
      E.hp = 0; const k = by || (E.lastBy && now - E.lastByAt < 12000 ? E.lastBy : null);
      const fr = frontAt(E.x, E.z); if(fr && !fr.f.quiet) fr.f.str[E.f] = Math.max(0, fr.f.str[E.f] - (E.bot ? 1 : 2));
      say(E.x, E.z, VIEW, ['die', E.id, k ? k.id : 0, k ? k.name : '', E.name, how || '', head ? 1 : 0, E.f]);
      if(k && !k.bot && k !== E) k.score += (E.bot ? 40 : 100) + (head ? 20 : 0);
      loot(E); E.st = DEAD; E.deadAt = now;
      // (their screen hears it straight away: after this the hub takes them out of the region)
      if(E.bot) drop(E); else { E.P.out.push(JSON.stringify(['dead', k ? k.name : '', how || '', k ? Math.round(hyp(k.x - E.x, k.z - E.z)) : 0])); post({ k: 'send', id: E.id, s: '{"t":"tb_bg","e":[' + E.P.out.join(',') + ']}' }); E.P.out = []; lift(E); }
      post({ k: 'kill', by: k ? k.id : 0, f: E.f, bot: !!E.bot, who: E.id, x: E.x, z: E.z });
    }
    function drop(E){ lift(E); R.ents.delete(E.id); if(E.fr) E.fr.men.delete(E); }

    // ---------------------------------------------------------------- things on the ground
    function pickup(it, x, y, z, vx, vy, vz, ttl){
      if(R.pickups.size > 700){ const o = R.pickups.keys().next().value; gonePick(o); }
      const p = { id: key + '.' + (++pid), it, x, y, z, vx: vx || 0, vy: vy || 0, vz: vz || 0, till: now + (ttl || 75000), at: now }; R.pickups.set(p.id, p); say(x, z, VIEW, ['pk', p.id, it, r2(x), r2(y), r2(z), r2(p.vx), r2(p.vy), r2(p.vz)]); return p;
    }
    function gonePick(id, by){ const p = R.pickups.get(id); if(!p) return; R.pickups.delete(id); say(p.x, p.z, KEEP + 200, ['px', id, by || 0]); }
    function scatter(items, x, y, z){ items.forEach((it, n)=>{ const a = n / items.length * 6.283 + rnd(), s = 1.4 + rnd(); pickup(it, x, y + 0.6, z, Math.cos(a) * s, 5.2, Math.sin(a) * s); }); }
    function loot(E){
      const o = []; if(E.bot){ if(rnd() < 0.34) o.push({ kind: 'weapon', w: WK[E.w - 1], r: E.r, mag: WP[WK[E.w - 1]].mag }); const a = WP[WK[E.w - 1]].ammo; o.push({ kind: 'ammo', a, n: AMMO[a].drop * 2 }); if(rnd() < 0.22) o.push({ kind: 'cons', c: rnd() < 0.5 ? 'small' : 'bandage', n: 2 }); if(rnd() < 0.3) o.push({ kind: 'mats', m: 'metal', n: 30 }); }
      else { let best = null; for(const k of E.own.keys()){ const [w, r] = k.split(':'); if(!best || +r > best.r) best = { kind: 'weapon', w, r: +r, mag: WP[w].mag }; } if(best){ o.push(best); o.push({ kind: 'ammo', a: WP[best.w].ammo, n: AMMO[WP[best.w].ammo].drop * 3 }); } o.push({ kind: 'cons', c: 'big', n: 1 }); }
      scatter(o, E.x, E.y, E.z);
    }
    function supply(x, z, fr){
      const y = Math.max(G.SEA, G.height(x, z)), c = { id: key + '+' + (++pid), x, z, y, land: now + 17000, till: now + 240000, open: false, f: fr ? fr.f.id : 0 }; R.crates.set(c.id, c); say(x, z, KEEP, ['sup', c.id, r2(x), r2(y), r2(z), 17]);
      post({ k: 'supply', id: c.id, x, z, till: c.till }); return c;
    }

    // ---------------------------------------------------------------- the fronts here: sectors to take, soldiers to fight
    // F: { f: the front as the hub knows it, men: Set, … }
    function frontAt(x, z){ let b = null, bd = 1e9; for(const F of R.fronts.values()){ const d = hyp(F.f.x - x, F.f.z - z); if(d < F.f.r + 500 && d < bd){ bd = d; b = F; } } return b; }
    function addFront(f){ let F = R.fronts.get(f.id); if(F){ return F; } F = { f, men: new Set(), nextMan: now, nextSup: now + 26000 + rnd() * 20000, seenAt: now, hot: false }; R.fronts.set(f.id, F); return F; }
    // people close enough for it to be fought for real
    function crowd(F){ let a = 0, b = 0; for(const E of R.players.values()) if(E.st !== DEAD && hyp(E.x - F.f.x, E.z - F.f.z) < F.f.r + 900) E.f ? b++ : a++; for(const E of R.ghosts.values()) if(!E.bot && hyp(E.x - F.f.x, E.z - F.f.z) < F.f.r + 700) E.f ? b++ : a++; return [a, b]; }
    function recruit(F, f, start){
      const S = F.f.sectors; if(!S.length) return null;
      // near a sector they hold (or the edge of the fight), not on top of anybody
      // (most of them where the players are: that's where the fight is)
      let foc = null; if(rnd() < 0.68){ let bd = 1e9; const L = [...R.players.values()].filter(E=> E.st !== DEAD); const E = L[rnd() * L.length | 0]; if(E) for(const s of S){ const d = hyp(s.x - E.x, s.z - E.z); if(d < bd){ bd = d; foc = s; } } }
      const own = S.filter(s=> s.own === f), base = foc || (own.length && rnd() < 0.7 ? own[rnd() * own.length | 0] : S[rnd() * S.length | 0]); let x, z;
      for(let t = 0; t < 9; t++){ const a = rnd() * 6.283, d = (start ? 12 : 70) + rnd() * (start ? 55 : 90); x = base.x + Math.cos(a) * d; z = base.z + Math.sin(a) * d; if(G.heightQ(x, z) < 0.6) continue; let ok = true; for(const E of near(x, z, start ? 26 : 62)) if(!E.bot || E.f !== f){ ok = false; break; } if(ok && G.standAt(x, z, 1e6, 0, 0.4, true) < G.heightQ(x, z) + 9) break; }
      const g = BOTGUN[rnd() * BOTGUN.length | 0], y = Math.max(G.SEA, G.height(x, z)), E = { id: newId(), bot: true, name: RANK[rnd() * RANK.length | 0] + ' ' + NAMES[rnd() * NAMES.length | 0], f, x, z, y: start ? y : y + 62 + rnd() * 20, vx: 0, vy: 0, vz: 0, yaw: rnd() * 6.283, pitch: 0, st: start ? GROUND : GLIDE, fl: 1, w: WK.indexOf(g) + 1, r: rnd() < 0.7 ? 0 : 1, hp: 100, sh: rnd() < 0.4 ? 50 : 0, fr: F, goal: null, think: now + rnd() * 500, fireAt: 0, mag: WP[g].mag, skill: 0.7 + rnd() * 0.6, side: rnd() < 0.5 ? 1 : -1 };
      F.men.add(E); R.ents.set(E.id, E); put(E); return E;
    }
    function runFront(F, dt){
      const f = F.f, c = crowd(F), here = c[0] + c[1];
      if(here){ F.seenAt = now; if(!F.hot){ F.hot = true; for(let n = 0; n < 11; n++){ recruit(F, 0, true); recruit(F, 1, true); } } }
      else if(F.hot && now - F.seenAt > 25000){ F.hot = false; for(const E of [...F.men]) drop(E); }
      if(!F.hot) return;
      // more soldiers for the side with fewer players, and more of them the more players there are
      const n = [0, 0]; for(const E of F.men) n[E.f]++; if(now > F.nextMan){ F.nextMan = now + 900; for(let s = 0; s < 2; s++){ const want = Math.min(46, 10 + c[1 - s] * 3 - Math.min(5, c[s])); if(n[s] < want && f.str[s] > 0) recruit(F, s, false); } }
      if(now > F.nextSup){ F.nextSup = now + 38000 + rnd() * 26000; const L = []; for(const E of R.players.values()) if(E.st === GROUND && hyp(E.x - f.x, E.z - f.z) < f.r + 500) L.push(E);
        // near somebody who's fighting here (where they are, there's usually a crowd), else by a sector
        const s = L.length ? L[rnd() * L.length | 0] : f.sectors[rnd() * f.sectors.length | 0]; for(let t = 0; t < 6; t++){ const a = rnd() * 6.283, d = 50 + rnd() * 75, x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d; if(G.height(x, z) > 0.4 && G.normalY(x, z) > 0.8 && G.standAt(x, z, 1e5, 1, 0.5, false) < G.height(x, z) + 0.6){ supply(x, z, F); break; } } }
      // sectors: whoever has more people in the ring takes it
      F.capT = (F.capT || 0) + dt; if(F.capT < 0.5) return; const cd = F.capT; F.capT = 0;
      for(const s of f.sectors){
        const w = [0, 0], who = []; for(const E of near(s.x, s.z, s.R)) if(E.st === GROUND && Math.abs(E.y - s.y) < 22){ w[E.f] += E.bot ? 1 : 2.5; if(E.P) who.push(E); }
        s.hot = w[0] > 0 && w[1] > 0 ? 1 : 0; const d = w[1] - w[0]; if(Math.abs(d) < 0.5) continue; const o = s.prog; s.prog = clamp(s.prog + Math.sign(d) * Math.min(3, Math.abs(d)) * 0.055 * cd, -1, 1); const side = s.prog >= 1 ? 1 : s.prog <= -1 ? 0 : -1;
        if(side >= 0 && side !== s.own && o !== s.prog){ const was = s.own; s.own = side; say(s.x, s.z, 1500, ['cap', s.n, side, f.name]); who.forEach(E=>{ if(E.f === side){ E.score += 100; tell(E, ['pts', 100, was < 0 ? 'SECTOR SECURED' : 'SECTOR CAPTURED']); } }); post({ k: 'cap', f: side, front: f.id }); }
        else if(side < 0 && s.own >= 0 && (s.own ? s.prog < 0 : s.prog > 0)){ s.own = -1; say(s.x, s.z, 1500, ['cap', s.n, -1, f.name]); }
      }
      // one side has everything (or the other has nobody left): that front is won, and the war moves on
      const win = f.sectors.every(s=> s.own === 0) || f.str[1] <= 0 ? 0 : f.sectors.every(s=> s.own === 1) || f.str[0] <= 0 ? 1 : -1;
      if(win >= 0 && !f.won){ F.wonT = (F.wonT || 0) + cd; if(F.wonT > 12){ f.won = win + 1; say(f.x, f.z, f.r + 1200, ['won', f.name, win]); for(const E of R.players.values()) if(E.f === win && E.st !== DEAD && hyp(E.x - f.x, E.z - f.z) < f.r + 300){ E.score += 250; tell(E, ['pts', 250, 'FRONT WON']); } post({ k: 'won', id: f.id, f: win }); } } else F.wonT = 0;
    }

    // ---------------------------------------------------------------- soldiers: go for a sector, fight whoever they can see
    const pos = { x: 0, z: 0 };
    function eyes(E){ return E.y + 1.55; }
    function soldier(E, dt){
      if(E.st === GLIDE){ E.vy = -8.5; E.y += E.vy * dt; const g = G.height(E.x, E.z); if(E.y <= g){ E.y = g; E.st = GROUND; E.vy = 0; } return; }
      if(now > E.think){
        E.think = now + 380 + rnd() * 320; let t = null, bd = 1e9; const cand = [];
        for(const Q of near(E.x, E.z, 135)){ if(Q.f === E.f || Q.st === DEAD || Q.st === POD || Q.safeT > now) continue; const d = hyp(Q.x - E.x, Q.z - E.z) * (Q.id === E.tgt ? 0.75 : 1); cand.push([d, Q]); }
        cand.sort((a, b)=> a[0] - b[0]); for(let n = 0; n < Math.min(3, cand.length); n++){ const Q = cand[n][1]; if(G.sees(E.x, eyes(E), E.z, Q.x, Q.y + 1.2, Q.z)){ t = Q; bd = hyp(Q.x - E.x, Q.z - E.z); break; } }
        E.see = t; E.tgt = t ? t.id : null; if(t && !E.sawAt) E.sawAt = now; if(!t) E.sawAt = 0;
        // where to: the nearest sector that isn't safely theirs
        const S = E.fr.f.sectors; if(!E.goal || now > E.goalT){ E.goalT = now + 7000 + rnd() * 9000; const need = S.filter(s=> s.own !== E.f || s.hot); const L = need.length ? need : S; let b = null, bb = 1e9; for(const s of L){ const d = hyp(s.x - E.x, s.z - E.z) * (0.6 + rnd()); if(d < bb){ bb = d; b = s; } } const a = rnd() * 6.283, d = rnd() * b.R * 0.8; E.goal = { x: b.x + Math.cos(a) * d, z: b.z + Math.sin(a) * d }; }
        let gx = E.goal.x - E.x, gz = E.goal.z - E.z; const gd = hyp(gx, gz); let sp = gd < 4 ? 0 : 5.4;
        if(t){ const dx = t.x - E.x, dz = t.z - E.z, close = bd < 26 ? -0.5 : bd > 70 ? 0.8 : 0.1; if(rnd() < 0.25) E.side = -E.side; gx = -dz / bd * E.side + dx / bd * close; gz = dx / bd * E.side + dz / bd * close; sp = rnd() < 0.22 ? 0 : 4.4; }
        if(E.stuck > 2){ E.stuck = 0; E.side = -E.side; const a = rnd() * 6.283; gx = Math.cos(a); gz = Math.sin(a); E.goalT = 0; E.think = now + 1200; }
        const l = hyp(gx, gz) || 1; E.vx = gx / l * sp; E.vz = gz / l * sp; if(!t && sp) E.yaw = Math.atan2(E.vx, E.vz);
      }
      // feet
      const ox = E.x, oz = E.z; if(E.vx || E.vz){
        pos.x = E.x + E.vx * dt; pos.z = E.z + E.vz * dt; G.pushOut(pos, 0.42, E.y, E.y + 2, true, R.broken); const g = G.height(pos.x, pos.z); if(g < G.SEA - 0.5){ E.goalT = 0; E.stuck = 3; }
        else { E.x = pos.x; E.z = pos.z; const s = G.standAt(E.x, E.z, E.y, 0.7, 0.42, true, R.broken), y = Math.max(g, s); E.y = y < E.y - 0.6 ? Math.max(y, E.y - 9 * dt) : y; }
        if(hyp(E.x - ox, E.z - oz) < hyp(E.vx, E.vz) * dt * 0.35) E.stuck = (E.stuck || 0) + dt; else E.stuck = Math.max(0, (E.stuck || 0) - dt * 0.5); put(E);
      }
      // hands
      const t = E.see; if(!t || t.st === DEAD || t.hp <= 0){ return; } const dx = t.x - E.x, dz = t.z - E.z, dy = t.y + 1.1 - eyes(E), d = hyp(dx, dz, dy); E.yaw = Math.atan2(dx, dz); E.pitch = Math.asin(clamp(dy / d, -1, 1));
      if(now < E.fireAt || now - E.sawAt < 650) return; const g = WK[E.w - 1], def = WP[g];
      if(E.mag <= 0){ E.mag = def.mag; E.fl |= 2; E.fireAt = now + def.reload[E.r] * 1000 * (def.perShell ? def.mag * 0.7 : 1); return; } E.fl &= ~2; E.mag--;
      E.burst = (E.burst || 0) + 1; E.fireAt = now + 1000 / def.rate * (0.95 + rnd() * 0.3) + (E.burst % (def.auto ? 5 : 2) === 0 ? 420 + rnd() * 700 : 0);
      const run = hyp(t.vx, t.vz), p = clamp(SKILL * E.skill * (1.25 - d / (def.pellets ? 45 : 150)) * (run > 5 ? 0.62 : 1) * (t.bot ? 1.35 : 0.85), 0, 0.62), hit = rnd() < p, m = hit ? 0.12 : 0.5 + d * 0.022, k = d + (hit ? 0 : 14), ex = E.x + dx / d * k + (rnd() - 0.5) * m * 2, ey = eyes(E) + dy / d * k + (rnd() - 0.3) * m, ez = E.z + dz / d * k + (rnd() - 0.5) * m * 2;
      say(E.x, E.z, d > 60 ? 420 : 360, ['sh', E.id, g, E.r, r2(E.x + dx / d * 0.9), r2(E.y + 1.4), r2(E.z + dz / d * 0.9), [r2(ex), r2(ey), r2(ez)]]);
      if(hit) hurt(t, Math.max(3, Math.round(def.dmg[E.r] * (def.pellets ? 0.38 : 0.52) * (t.bot ? 1.25 : 1))), E, def.name, false);
    }

    // ---------------------------------------------------------------- players
    R.addPlayer = function(p){   // (a new drop, or handed over from next door)
      const E = Object.assign({ vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, st: POD, fl: 0, w: 0, r: 0, hp: 100, sh: 50, score: 0, safeT: 0, bad: 0 }, p); E.own = new Map((p.own || []).map(k=> Array.isArray(k) ? k : [k, 1])); E.items = Object.assign({}, p.items); E.moveB = { }; E.dmgB = {}; E.aliveT = now; E.lastT = now; E.P = { known: new Map((p.known || []).map(id=> [id, R.tick])), out: [], seenPk: true };
      const g = R.ghosts.get(E.id); if(g){ lift(g); R.ghosts.delete(E.id); } R.ents.set(E.id, E); R.players.set(E.id, E); put(E); R.idle = 0; welcome(E); return E;
    };
    // everything lying about, standing, and broken near somebody who has just come
    function welcome(E){ const o = []; for(const p of R.pickups.values()) if(hyp(p.x - E.x, p.z - E.z) < KEEP) o.push(['pk', p.id, p.it, r2(p.x), r2(p.y), r2(p.z), 0, 0, 0]); for(const c of R.crates.values()) if(!c.open && hyp(c.x - E.x, c.z - E.z) < KEEP + 200) o.push(['sup', c.id, r2(c.x), r2(c.y), r2(c.z), Math.max(0, (c.land - now) / 1000)]); for(const p of R.pieces.values()) if(hyp(p.s.i * 6 - E.x, p.s.k * 6 - E.z) < KEEP) o.push(['bd', p.s, p.by, 1]); for(const [k, b] of R.broken) if(typeof k === 'string' && hyp(b.x - E.x, b.z - E.z) < KEEP) o.push(['bk', k]); o.forEach(e=> E.P.out.push(JSON.stringify(e))); E.wx = E.x; E.wz = E.z; }
    const pack = (E)=>({ id: E.id, name: E.name, f: E.f, av: E.av, sq: E.sq, x: E.x, y: E.y, z: E.z, vx: E.vx, vy: E.vy, vz: E.vz, yaw: E.yaw, pitch: E.pitch, st: E.st, fl: E.fl, w: E.w, r: E.r, hp: E.hp, sh: E.sh, score: E.score, safeT: E.safeT, own: [...E.own], items: E.items, known: [...E.P.known.keys()], pend: E.P.out });
    R.removePlayer = function(id, quiet){ const E = R.players.get(id); if(!E) return; R.players.delete(id); R.ents.delete(id); lift(E); if(!quiet) say(E.x, E.z, KEEP + 200, ['out', id]); };
    function cheat(E, what, d){ E.bad++; post({ k: 'cheat', id: E.id, what, d }); }
    // where a player says they are: believed only as far as somebody can really have got
    R.state = function(id, b){
      const E = R.players.get(id); if(!E || E.st === DEAD || b.byteLength < 38) return; const d = new DataView(b.buffer, b.byteOffset, b.byteLength), x = d.getFloat64(2, true), y = d.getFloat32(10, true), z = d.getFloat64(14, true), st = d.getUint8(32); if(!num(x) || !num(y) || !num(z) || st > GROUND) return;
      const dx = x - E.x, dz = z - E.z, h = hyp(dx, dz), up = y - E.y, lim = st === GROUND ? 12.5 : st === POD ? 60 : 34;
      if(st < E.st && !(E.st === GROUND && false)){ if(E.st === GROUND){ cheat(E, 'took_off'); fix(E); return; } }
      // (a budget of metres: lag spikes are fine, teleporting isn't)
      if(!bucket(E.moveB, lim, lim * 2.2, h, now) || up > 14 || Math.abs(x) > G.HALF || Math.abs(z) > G.HALF){ E.miss = (E.miss || 0) + 1; if(E.miss > 2){ cheat(E, 'moved_too_far', Math.round(h)); } fix(E); return; }
      const g = G.heightQ(x, z); if(y < Math.min(g, G.SEA - 1.4) - 2.5){ fix(E); return; }
      E.miss = 0; if(E.st !== GROUND && st === GROUND){ if(y > g + 30 && G.standAt(x, z, y, 1.5, 0.5, true) < y - 6 && !nearPiece(x, y, z)){ fix(E); return; } E.safeT = now + 2500; E.landAt = now; }
      E.x = x; E.y = y; E.z = z; E.vx = d.getInt16(22, true) / 100; E.vy = d.getInt16(24, true) / 100; E.vz = d.getInt16(26, true) / 100; E.yaw = d.getUint16(28, true) / 10430; E.pitch = d.getInt16(30, true) / 20000; E.st = st; E.fl = d.getUint8(33); E.w = d.getUint8(34); E.r = Math.min(6, d.getUint8(35)); if(E.w > 60 || (E.w > 14 && E.w <= 20)) E.w = 0; E.lastT = now; put(E);
      // over the border: off to the next region (a little way in, so walking along it doesn't bounce you)
      if(x < X0 - 24 || x > X0 + REGION + 24 || z < Z0 - 24 || z > Z0 + REGION + 24){ const to = T.regionKey(x, z), p = pack(E); R.removePlayer(id, true); post({ k: 'handoff', to, p }); return; }
      if(hyp(x - E.wx, z - E.wz) > 260) welcome2(E);
    };
    const fix = (E)=>{ if(now - (E.fixAt || 0) < 300) return; E.fixAt = now; tell(E, ['fix', E.x, r2(E.y), E.z]); };
    const nearPiece = (x, y, z)=>{ for(const p of R.pieces.values()) if(Math.abs((p.s.i + 0.5) * 6 - x) < 8 && Math.abs((p.s.k + 0.5) * 6 - z) < 8 && Math.abs(p.s.j * 4.5 - y) < 6) return true; return false; };
    // walked on: what's on the ground ahead that you couldn't see before
    function welcome2(E){ const ox = E.wx, oz = E.wz; const seen = (x, z)=> hyp(x - ox, z - oz) < KEEP; E.wx = E.x; E.wz = E.z; const nearE = (x, z)=> hyp(x - E.x, z - E.z) < KEEP && !seen(x, z); for(const p of R.pickups.values()) if(nearE(p.x, p.z)) tell(E, ['pk', p.id, p.it, r2(p.x), r2(p.y), r2(p.z), 0, 0, 0]); for(const p of R.pieces.values()) if(nearE(p.s.i * 6, p.s.k * 6)) tell(E, ['bd', p.s, p.by, 1]); for(const c of R.crates.values()) if(!c.open && nearE(c.x, c.z)) tell(E, ['sup', c.id, r2(c.x), r2(c.y), r2(c.z), Math.max(0, (c.land - now) / 1000)]); }
    const holds = (E, w, r)=> E.own.get(w + ':' + r) > 0;
    R.act = function(id, list){
      const E = R.players.get(id); if(!E || !Array.isArray(list)) return;
      for(const e of list.slice(0, 80)){
        if(!Array.isArray(e)) continue; if(E.st === DEAD) return;
        switch(e[0]){
          case 'sh': { const w = e[1], r = e[2], def = WP[w]; if(!def || !holds(E, w, r) || !Array.isArray(e[6]) || e[6].length > 9 || !e.slice(3, 6).concat(e[6]).every(num) || !bucket(E.shB = E.shB || {}, 24, 30, 1, now)) break; if(hyp(e[3] - E.x, e[5] - E.z) > 9) break; E.safeT = 0; say(E.x, E.z, 520, ['sh', id, w, r, r2(e[3]), r2(e[4]), r2(e[5]), e[6].map(r2)], id); break; }
          case 'rk': { const w = e[8], r = e[1], def = WP[w]; if(!def || !def.projectile || !holds(E, w, r) || !e.slice(2, 8).every(num) || !bucket(E.rkB = E.rkB || {}, 2, 4, 1, now)) break; E.safeT = 0; say(E.x, E.z, 520, ['rk', id, r].concat(e.slice(2, 9)), id); break; }
          case 'hit': {
            const Q = R.ents.get(e[1]) || R.ghosts.get(e[1]), dmg = e[2], w = WK[E.w - 1], head = !!e[3]; if(!Q || Q.f === E.f || Q.st === DEAD || !num(dmg) || dmg <= 0) break;
            const pick = e[4] === 'Pickaxe', def = pick ? null : WP[e[5]] && holds(E, e[5], e[6]) ? WP[e[5]] : null; if(!pick && !def){ cheat(E, 'weapon_not_owned', e[5]); break; }
            const d = hyp(Q.x - E.x, Q.y - E.y, Q.z - E.z), one = pick ? 20 : def.projectile ? def.dmg[e[6]] : Math.min(def.headCap || 999, def.dmg[e[6]] * (head ? def.head : 1)); if(d > (pick ? 8 : def.range * 1.05 + 14)){ cheat(E, 'hit_too_far', Math.round(d)); break; } if(dmg > one * 1.02 + 1){ cheat(E, 'impossible_damage', dmg); break; }
            // no faster than the gun can fire (with a little room for lag)
            const top = pick ? 45 : one * (def.burst ? def.rate * def.burst : def.rate); if(!bucket(E.dmgB[pick ? 'p' : e[5]] = E.dmgB[pick ? 'p' : e[5]] || {}, top * 1.25 + 8, Math.max(one * 2.4, top * 0.7), dmg, now)){ cheat(E, 'damage_too_fast', e[5]); break; }
            if(!pick && !def.projectile && d > 9 && !G.sees(E.x, E.y + 1.8, E.z, Q.x, Q.y + 1.9, Q.z) && !G.sees(E.x, E.y + 1.8, E.z, Q.x, Q.y + 1.0, Q.z)){ E.blind = (E.blind || 0) + 1; if(E.blind > 6 && E.blind % 5 === 0) cheat(E, 'shot_through_walls'); break; }
            E.safeT = 0; E.dealt = (E.dealt || 0) + dmg; hurt(Q, dmg, E, pick ? 'Pickaxe' : def.name, head); break;
          }
          case 'fall': if(num(e[1]) && e[1] > 0) hurt(E, Math.min(400, e[1]), null, 'fall'); break;
          case 'heal': { const c = CONS[e[1]]; if(!c || !(E.items[e[1]] > 0) || now - (E.healAt || 0) < c.use * 900) break; E.healAt = now; E.items[e[1]]--; if(c.hp) E.hp = Math.max(E.hp, Math.min(c.hpMax, E.hp + c.hp)); if(c.sh) E.sh = Math.max(E.sh, Math.min(c.shMax, E.sh + c.sh)); break; }
          case 'pick': { const p = R.pickups.get(e[1]); if(!p || hyp(p.x - E.x, p.z - E.z) > 14){ tell(E, ['no', e[1]]); break; } gonePick(p.id, id); own(E, p.it); tell(E, ['got', p.id, e[2] ? 1 : 0]); break; }
          case 'put': { const it = e[1]; if(!it || !bucket(E.putB = E.putB || {}, 3, 8, 1, now)) break; if(it.kind === 'weapon' ? !holds(E, it.w, it.r) : it.kind === 'cons' ? !(E.items[it.c] >= it.n && it.n > 0) : !(it.kind === 'ammo' && AMMO[it.a] && int(it.n) && it.n > 0 && it.n <= 200) && !(it.kind === 'mats' && int(it.n) && it.n > 0 && it.n <= 200)) break; if(it.kind === 'weapon'){ const k = it.w + ':' + it.r, n = E.own.get(k) - 1; if(n > 0) E.own.set(k, n); else E.own.delete(k); } if(it.kind === 'cons') E.items[it.c] -= it.n; pickup(it.kind === 'weapon' ? { kind: 'weapon', w: it.w, r: it.r, mag: clamp(it.mag | 0, 0, WP[it.w].mag) } : it, E.x, E.y + 0.6, E.z, (rnd() - 0.5) * 2, 3, (rnd() - 0.5) * 2); break; }
          case 'open': { const c = R.crates.get(e[1]); if(!c || c.open || now < c.land - 1500 || hyp(c.x - E.x, c.z - E.z) > 9) break; c.open = true; c.till = now + 5000; say(c.x, c.z, KEEP, ['opn', c.id, id]); post({ k: 'unsupply', id: c.id }); const gun = ()=>{ const q = rnd(), r = q < 0.62 ? 3 : q < 0.94 ? 4 : 5, L = WK.filter(w=> WP[w].rar.indexOf(r) >= 0), w = L[rnd() * L.length | 0]; return { kind: 'weapon', w, r, mag: WP[w].mag }; }, a = gun(), b = gun(); scatter([a, { kind: 'ammo', a: WP[a.w].ammo, n: AMMO[WP[a.w].ammo].drop * 4 }, b, { kind: 'ammo', a: WP[b.w].ammo, n: AMMO[WP[b.w].ammo].drop * 4 }, { kind: 'cons', c: 'big', n: 2 }, { kind: 'cons', c: 'medkit', n: 1 }, { kind: 'mats', m: 'metal', n: 90 }], c.x, c.y + 0.6, c.z); E.score += 50; tell(E, ['pts', 50, 'SUPPLY DROP']); break; }
          case 'bd': { const s = e[1]; if(!s || !/^(wall|floor|ramp|cone)$/.test(s.t) || !/^(wood|brick|metal)$/.test(s.mat) || ![s.i, s.j, s.k].every(int) || hyp((s.i + 0.5) * 6 - E.x, (s.k + 0.5) * 6 - E.z) > 22 || Math.abs(s.j * 4.5 - E.y) > 16 || !bucket(E.bdB = E.bdB || {}, 9, 22, 1, now)) break; const k = T.pieceKey(s); if(R.pieces.has(k)) break;
            const p = { s: { t: s.t, i: s.i, j: s.j, k: s.k, mat: s.mat }, by: id, till: now + 420000, hp: { wood: 150, brick: 300, metal: 500 }[s.mat] }; if(s.axis === 'x' || s.axis === 'z') p.s.axis = s.axis; if(int(s.dir)) p.s.dir = s.dir & 3; R.pieces.set(k, p); E.blt = (E.blt || []).filter(q=> R.pieces.has(q)); E.blt.push(k); if(E.blt.length > 140) unbuild(E.blt.shift()); say(s.i * 6, s.k * 6, VIEW, ['bd', p.s, id], id); break; }
          case 'pd': { const k = e[1], a = e[2]; if(typeof k !== 'string' || k.length > 40 || !num(a) || a <= 0 || a > 460 || !bucket(E.pdB = E.pdB || {}, 900, 1500, a, now)) break; const p = R.pieces.get(k); if(p){ p.hp -= a; say(p.s.i * 6, p.s.k * 6, VIEW, ['pd', k, Math.round(a)], id); if(p.hp <= 0) R.pieces.delete(k); } else { const b = R.broken.get(k) || { x: E.x, z: E.z, d: 0 }; const m = /^[fwrc]/.test(k) && k.split(':')[1]; if(!m) break; const q = m.split(',').map(Number); if(!q.every(int) || hyp(q[0] * 6 - E.x, q[2] * 6 - E.z) > 420) break; b.x = q[0] * 6; b.z = q[2] * 6; b.d += a; say(b.x, b.z, VIEW, ['pd', k, Math.round(a)], id); if(e[3]){ b.till = now + 600000; R.broken.set(k, b); } } break; }
        }
      }
    };
    function own(E, it){ if(it.kind === 'weapon'){ const k = it.w + ':' + it.r; E.own.set(k, (E.own.get(k) || 0) + 1); } else if(it.kind === 'cons') E.items[it.c] = (E.items[it.c] || 0) + it.n; }
    function unbuild(k){ const p = R.pieces.get(k); if(!p) return; R.pieces.delete(k); say(p.s.i * 6, p.s.k * 6, KEEP, ['pd', k, 9999]); }

    // ---------------------------------------------------------------- the Director's local half: nobody walks an empty world
    function direct(){
      for(const E of R.players.values()){
        if(E.st !== GROUND || now - (E.landAt || E.aliveT) < 3000 || now < (E.dirT || 0)) continue; E.dirT = now + 4000; let foe = 0; for(const Q of near(E.x, E.z, 330)) if(Q.f !== E.f && Q.st !== DEAD && ++foe > 2) break; if(foe > 2){ E.lone = 0; continue; }
        const F = frontAt(E.x, E.z); if(F && hyp(F.f.x - E.x, F.f.z - E.z) < F.f.r + 330){ if(F.hot && F.f.str[1 - E.f] < 12) F.f.str[1 - E.f] += 14; E.lone = 0; continue; }
        if(++E.lone < 2) continue; E.lone = 0;
        // a fight ahead of them: at the nearest place, or right there in the open
        const f = T.frontNear(G, E.x, E.z, E.yaw, 's' + key + '/' + (++pid)); if(f){ addFront(f); post({ k: 'front', f }); tell(E, ['new', f.name, Math.round(hyp(f.x - E.x, f.z - E.z))]); }
      }
      for(const [id, F] of R.fronts) if(F.f.quick && !F.hot && now - F.seenAt > 40000){ R.fronts.delete(id); post({ k: 'unfront', id }); }
    }

    // ---------------------------------------------------------------- one tick
    R.step = function(t, dt){
      now = t; R.tick++; const t0 = env.clock ? env.clock() : 0;
      for(const F of R.fronts.values()) runFront(F, dt);
      for(const E of R.ents.values()) if(E.bot) soldier(E, dt); else if(E.st === DEAD) continue;
      else { if(now - E.hurtAt > 7000 && E.hp < 100 && E.hp > 0) E.hp = Math.min(100, E.hp + 6 * dt); if(E.st === GROUND && (R.tick + E.id) % 15 === 0 && E.y < G.heightQ(E.x, E.z) - 6) fix(E); }
      if(R.tick % 15 === 0){
        direct(); for(const p of R.pickups.values()) if(now > p.till) gonePick(p.id); for(const c of R.crates.values()) if(now > c.till){ R.crates.delete(c.id); if(!c.open){ say(c.x, c.z, KEEP, ['opn', c.id, 0]); post({ k: 'unsupply', id: c.id }); } } for(const [k, p] of R.pieces) if(now > p.till) unbuild(k); for(const [k, b] of R.broken) if(now > b.till){ R.broken.delete(k); if(typeof k === 'string') say(b.x, b.z, KEEP, ['mend', k]); }
        for(const [id, g] of R.ghosts) if(now - g.at > 900){ lift(g); R.ghosts.delete(id); }
        stat();
      }
      // what's near a border: tell next door (only what they could see)
      if(R.near && R.near.size) for(const E of R.ents.values()) if(E.st !== DEAD) border(E.x, E.z, KEEP, (to)=>{ if(!R.near.has(to)) return; let L = R.gh && R.gh.get(to); if(!L){ R.gh = R.gh || new Map(); R.gh.set(to, L = []); } L.push([E.id, E.name, E.f, E.bot ? 1 : 0, E.x, E.y, E.z, E.vx, E.vy, E.vz, E.yaw, E.pitch, E.st, E.fl, E.w, E.r, E.hp, E.sh, E.av || null, E.sq || 0]); });
      if(R.gh && R.gh.size){ for(const [to, L] of R.gh) post({ k: 'ghosts', to, L }); R.gh.clear(); }
      for(const E of R.players.values()) feed(E);
      R.idle = R.players.size ? 0 : R.idle + dt; if(env.clock) R.ms = R.ms * 0.95 + (env.clock() - t0) * 0.05;
    };
    // what one player is told this tick
    const cand = []; let cn = 0; const hist = new Uint16Array(64);
    function feed(E){
      const P = E.P, x = E.x, z = E.z; cn = 0; let far = VIEW, ring = 1e9;
      if(E.st !== DEAD){
        const i0 = Math.floor((x - KEEP) / CELL), i1 = Math.floor((x + KEEP) / CELL), k0 = Math.floor((z - KEEP) / CELL), k1 = Math.floor((z + KEEP) / CELL); hist.fill(0); let n = 0;
        for(let i = i0; i <= i1; i++) for(let k = k0; k <= k1; k++){ const s = grid.get((i + 40000) * 100000 + k + 40000); if(!s) continue; for(const Q of s){ if(Q === E) continue; const d2 = (Q.x - x) * (Q.x - x) + (Q.z - z) * (Q.z - z); if(d2 > KEEP * KEEP) continue; const d = Math.sqrt(d2); if(d > VIEW && !P.known.has(Q.id)) continue; let c = cand[cn]; if(!c) cand[cn] = c = { Q: null, d: 0 }; c.Q = Q; c.d = d; cn++; hist[Math.min(63, d / 11.25 | 0)]++; n++; } }
        // a huge crowd: the closest ones (the rest are on the map)
        if(n > MAXREC * 2){ let a = 0, q = 0; while(q < 63 && a + hist[q] <= MAXREC * 2) a += hist[q++]; far = Math.max(40, q * 11.25); }
        // a crowd: the closest two dozen in every picture, everybody else takes turns (they move on by their speed in between)
        if(n > 56){ let a = 0, q = 0; while(q < 63 && a < 24) a += hist[q++]; ring = q * 11.25; }
      }
      let c2 = 0; for(let n = 0; n < cn; n++){ const c = cand[n]; if(c.d > far) continue; const Q = c.Q, kn = P.known.get(Q.id); if(kn === undefined){ P.out.push(Q.cardS || (Q.cardS = JSON.stringify(card(Q)))); }
        const every = c.d > ring ? (c.d < 260 ? 4 : 6) : c.d < 90 ? 1 : c.d < 260 ? 2 : 5; P.known.set(Q.id, R.tick); if(kn === undefined || (R.tick + Q.id) % every === 0) cand[c2++].Q2 = Q; }
      if(R.tick % 8 === 0) for(const [id, t] of P.known) if(R.tick - t > 12){ P.known.delete(id); P.out.push('["out",' + id + ']'); }
      const n = Math.min(c2, 250), b = new Uint8Array(17 + n * REC), d = new DataView(b.buffer); b[0] = MAGIC; b[1] = 1; d.setFloat64(2, now, true); b[10] = Math.ceil(clamp(E.hp, 0, 255)); b[11] = Math.ceil(clamp(E.sh, 0, 255)); b[12] = E.st; d.setUint16(13, n, true); d.setUint16(15, Math.min(65535, cn), true);
      for(let q = 0; q < n; q++) b.set(record(cand[q].Q2), 17 + q * REC);
      if(E.st !== DEAD || R.tick % 5 === 0) post({ k: 'send', id: E.id, b });
      if(P.out.length){ post({ k: 'send', id: E.id, s: '{"t":"tb_bg","e":[' + P.out.join(',') + ']}' }); P.out = []; }
    }
    function stat(){
      const h = new Map(), nr = new Set(); for(const E of R.ents.values()){ if(E.st === DEAD) continue; const k = Math.floor(E.x / 2048) + ',' + Math.floor(E.z / 2048); let c = h.get(k); if(!c) h.set(k, c = [Math.floor(E.x / 2048), Math.floor(E.z / 2048), 0, 0, 0]); c[E.bot ? 4 : 2 + E.f]++; }
      for(const E of R.players.values()) border(E.x, E.z, 2600, (to)=> nr.add(to)); 
      post({ k: 'stat', heat: [...h.values()], who: [...R.players.values()].map(E=> [E.id, r2(E.x), r2(E.z), E.st, E.score]), fronts: [...R.fronts.values()].filter(F=> F.hot).map(F=> F.f), n: R.players.size, men: R.ents.size - R.players.size, ms: R.ms, near: [...nr] });
    }
    // ---------------------------------------------------------------- messages from outside
    R.on = function(m){
      switch(m.k){
        case 'spawn': R.addPlayer(m.p); break;
        case 'join': { const E = R.addPlayer(m.p); (m.p.pend || []).forEach(s=> E.P.out.push(s)); break; }
        case 'state': if(R.players.has(m.id)) R.state(m.id, m.b); else post({ k: 'lost', id: m.id }); break;
        case 'act': if(R.players.has(m.id)) R.act(m.id, m.e); break;
        case 'leave': R.removePlayer(m.id); break;
        case 'front': addFront(m.f); break;
        case 'unfront': { const F = R.fronts.get(m.id); if(F){ for(const E of [...F.men]) { E.fr = null; drop(E); say(E.x, E.z, KEEP, ['out', E.id]); } R.fronts.delete(m.id); } break; }
        case 'near': R.near = new Set(m.L); break;
        case 'ghosts': for(const a of m.L){ if(R.ents.has(a[0])) continue; let g = R.ghosts.get(a[0]); if(!g){ g = { id: a[0], name: a[1], f: a[2], bot: !!a[3], av: a[18], sq: a[19], ghost: m.from, safeT: 0 }; R.ghosts.set(g.id, g); } g.ghost = m.from; g.x = a[4]; g.y = a[5]; g.z = a[6]; g.vx = a[7]; g.vy = a[8]; g.vz = a[9]; g.yaw = a[10]; g.pitch = a[11]; g.st = a[12]; g.fl = a[13]; g.w = a[14]; g.r = a[15]; g.hp = a[16]; g.sh = a[17]; g.at = now; put(g); } break;
        case 'ev': say(m.x, m.z, m.r, m.s, null, true); break;
        case 'hurt': hurt(R.ents.get(m.id), m.dmg, m.by, m.how, m.head); break;
        case 'say': for(const E of R.players.values()) E.P.out.push(m.s); break;
      }
    };
    return R;
  };
  T.pieceKey = (p)=> p.t === 'floor' ? 'f:' + p.i + ',' + p.j + ',' + p.k : p.t === 'ramp' || p.t === 'cone' ? 'rc:' + p.i + ',' + p.j + ',' + p.k : 'w' + p.axis + ':' + p.i + ',' + p.j + ',' + p.k;

  // ------------------------------------------------------------------ a front: a few places close together, worth fighting over
  // a fight for somebody on their own: ahead of them if there's ground there, else wherever there is some
  T.frontNear = function(G, x, z, yaw, id){
    for(const d of [260, 190, 330, 120]) for(const a of [0, 0.7, -0.7, 1.6, -1.6, 2.5, -2.5, 3.14]){ const X = x + Math.sin(yaw + a) * d, Z = z + Math.cos(yaw + a) * d; if(G.heightQ(X, Z) < 1.2) continue; const f = T.makeFront(G, X, Z, { r: 420, quick: true, id, from: { x, z } }); if(f && f.sectors.some(s=> Math.hypot(s.x - x, s.z - z) < 400)) return f; }
    const y = G.height(x, z); return y > 0.6 ? { id, name: G.BIOMES[G.biome(x, z)].name + ' skirmish', biome: G.biome(x, z), x, z, r: 420, sectors: [{ n: 'A', x, z, y, R: 34, name: 'Open ground', own: -1, prog: 0, hot: 0 }], str: [40, 40], quick: true, home: null, won: 0 } : null;
  };
  T.makeFront = function(G, x, z, o){
    o = o || {}; const land = G.landNear(x, z); if(!land) return null; const P = G.poisNear(land.x, land.z, o.quick ? 700 : 1500), c = P[0], n = o.quick ? 2 : 4; let sectors = [], L = 'ABCDE';
    if(c) for(const p of G.poisNear(c.x, c.z, o.quick ? 460 : 1400).slice(0, n)) sectors.push({ n: L[sectors.length], x: p.x, z: p.z, y: p.y, R: Math.min(42, p.R * 0.62), name: p.name, own: -1, prog: 0, hot: 0 });
    if(!sectors.length || (o.quick && Math.hypot(c.x - (o.from || land).x, c.z - (o.from || land).z) > 380)){ const y = G.height(land.x, land.z); if(y < 1) return null; sectors = [{ n: 'A', x: land.x, z: land.z, y, R: 34, name: 'Open ground', own: -1, prog: 0, hot: 0 }]; }
    const cx = sectors.reduce((a, s)=> a + s.x, 0) / sectors.length, cz = sectors.reduce((a, s)=> a + s.z, 0) / sectors.length, r = Math.max(...sectors.map(s=> Math.hypot(s.x - cx, s.z - cz))) + 60;
    // both sides already hold something
    sectors.forEach((s, i)=>{ if(sectors.length > 1){ s.own = i % 2; s.prog = i % 2 ? 1 : -1; } }); const b = G.biome(cx, cz);
    return { id: o.id, name: o.name || (c && sectors[0].name !== 'Open ground' ? sectors[0].name : G.BIOMES[b].name + ' skirmish'), biome: b, x: cx, z: cz, r, sectors, str: [o.quick ? 40 : 160, o.quick ? 40 : 160], quick: !!o.quick, home: o.home || null, won: 0 };
  };

  // ================================================================== THE HUB
  // o: { gen, items, send(id, data), shards: [{ post(m) }] or none (then it all runs here), onCheat, saved }
  T.Hub = function(o){
    const G = o.gen, H = { players: new Map(), regions: new Map(), fronts: new Map(), supplies: new Map(), stats: { score: [0, 0], kills: 0, caps: 0, wins: [0, 0], since: 0, joined: 0 }, t: 0 };
    let ids = 1 + (Math.random() * 1e6 | 0), sq = 0, lastDir = 0, lastMap = 0, now = 0; const rnd = Math.random;
    if(o.saved && o.saved.stats) Object.assign(H.stats, o.saved.stats);
    // ---- where regions run: here, or in other threads (o.shards)
    const local = new Map(), env = { gen: G, items: o.items, clock: o.clock };
    const shards = o.shards && o.shards.length ? o.shards : [{ post: (m)=>{ if(m.k === 'open'){ if(!local.has(m.key)) local.set(m.key, T.Region(m.key, env, (q)=> H.from(m.key, q))); } else if(m.k === 'close') local.delete(m.key); else if(m.k === 'tick'){ for(const R of local.values()) R.step(m.now, m.dt); } else { const R = local.get(m.to); if(R) R.on(m); } }, load: 0 }];
    H.shards = shards; H.local = local; H.addShard = (s)=>{ s.load = s.load || 0; shards.push(s); };
    function region(key){ let r = H.regions.get(key); if(!r){ const s = shards.reduce((a, b)=> (b.load || 0) < (a.load || 0) ? b : a); s.load = (s.load || 0) + 1; H.regions.set(key, r = { key, s, n: 0, heat: [], idle: now, near: '' }); s.post({ k: 'open', key, now }); for(const f of H.fronts.values()) if(T.regionKey(f.x, f.z) === key) s.post({ k: 'front', to: key, f }); } return r; }
    const toRegion = (key, m, must)=>{ const r = must ? region(key) : H.regions.get(key); if(!r) return; m.to = key; r.s.post(m); };

    // ---- messages up from the regions
    H.from = function(key, m){
      const r = H.regions.get(key);
      switch(m.k){
        case 'send': o.send(m.id, m.b || m.s); break;
        case 'handoff': { const p = H.players.get(m.p.id); H.handoffs = (H.handoffs || 0) + 1; if(!p) break; p.region = m.to; toRegion(m.to, { k: 'join', p: m.p }, true); break; }
        case 'ghosts': toRegion(m.to, { k: 'ghosts', from: key, L: m.L }); break;
        case 'ev': toRegion(m.to, { k: 'ev', x: m.x, z: m.z, r: m.r, s: m.s }); break;
        case 'hurt': toRegion(m.to, m); break;
        case 'lost': { const p = H.players.get(m.id); if(p && p.region === key) p.region = null; break; }
        case 'stat': if(!r) break; r.n = m.n; r.men = m.men; r.heat = m.heat; r.ms = m.ms; if(m.n) r.idle = now; for(const a of m.who){ const p = H.players.get(a[0]); if(p){ p.x = a[1]; p.z = a[2]; p.st = a[3]; p.score = a[4]; } } for(const f of m.fronts){ const g = H.fronts.get(f.id); if(g){ g.live = now; if(g !== f){ g.str = f.str; g.sectors = f.sectors; } } }
          // (next door only sends what's near a border while somebody's close enough to see it)
          for(const k of m.near){ const q = H.regions.get(k); if(!q) continue; q.want = q.want || new Map(); q.want.set(key, now); } break;
        case 'kill': H.stats.kills++; { const p = H.players.get(m.by); if(p){ p.kills++; p.streak = (p.streak || 0) + 1; H.stats.score[p.f] += m.bot ? 1 : 3; } const v = H.players.get(m.who); if(v){ v.deaths++; v.region = null; v.deadAt = now; v.st = DEAD; v.x = m.x; v.z = m.z; toRegion(key, { k: 'leave', id: v.id }); } } break;
        case 'cap': H.stats.caps++; H.stats.score[m.f] += 25; break;
        case 'won': won(H.fronts.get(m.id), m.f); break;
        case 'front': H.fronts.set(m.f.id, m.f); m.f.live = now; break; case 'unfront': H.fronts.delete(m.id); break;
        case 'supply': H.supplies.set(m.id, m); break; case 'unsupply': H.supplies.delete(m.id); break;
        case 'cheat': if(o.onCheat){ const p = H.players.get(m.id); if(p) o.onCheat(p, m.what, m.d); } break;
      }
    };

    // ---- THE WARFRONT DIRECTOR
    // one great front in every kind of country, always, and a few that come and go; when one is won it moves on
    const HOMES = [['city', 101], ['thunder', 102], ['desert', 103], ['forest', 104], ['alpine', 105], ['thunder', 106], ['forest', 107], ['desert', 108], ['city', 109], ['alpine', 110], ['forest', 111], ['thunder', 112]];
    function home(b, seed, reach){
      const r = G.rng(seed); for(let n = 0; n < 6000; n++){ let x, z; if(b === 'city'){ const c = G.city(Math.floor((r() * 2 - 1) * reach / G.CITY_CELL), Math.floor((r() * 2 - 1) * reach / G.CITY_CELL)); if(!c) continue; x = c.x + (r() - 0.5) * c.R; z = c.z + (r() - 0.5) * c.R; } else { x = (r() * 2 - 1) * reach; z = (r() * 2 - 1) * reach; if(G.biome(x, z) !== b) continue; }
        const u = ((x % REGION) + REGION) % REGION, v = ((z % REGION) + REGION) % REGION; if(u < 9000 || v < 9000 || u > REGION - 9000 || v > REGION - 9000) continue; if(G.poisNear(x, z, 1000).length >= 3) return { x, z }; } return null;
    }
    H.homes = []; HOMES.forEach(([b, s], n)=>{ const p = home(b, s, n < 6 ? 2600000 : 4000000); if(p) H.homes.push(Object.assign(p, { n, b })); });
    function open(h, dx, dz){ const id = 'w' + h.n, f = T.makeFront(G, h.x + (dx || 0), h.z + (dz || 0), { id, home: h.n }); if(!f) return; f.str = [150 + rnd() * 60 | 0, 150 + rnd() * 60 | 0]; f.born = now; H.fronts.set(id, f); const k = T.regionKey(f.x, f.z); if(H.regions.has(k)) toRegion(k, { k: 'front', f }); return f; }
    function won(f, side){ if(!f || f.done) return; f.done = true; H.stats.wins[side]++; H.stats.score[side] += 100; const k = T.regionKey(f.x, f.z); if(f.home == null) return; const h = H.homes.find(q=> q.n === f.home), a = rnd() * 6.283; setTimer(28000, ()=>{ if(H.fronts.get(f.id) !== f) return; toRegion(k, { k: 'unfront', id: f.id }); H.fronts.delete(f.id); let dx = f.x - h.x + Math.cos(a) * 1500, dz = f.z - h.z + Math.sin(a) * 1500; if(Math.hypot(dx, dz) > 7000){ dx = 0; dz = 0; } const g = open(h, dx, dz) || open(h, 0, 0); if(g) toRegion(k, { k: 'say', s: JSON.stringify(['move', g.name, r2(g.x), r2(g.z)]) }); }); }
    const timers = []; const setTimer = (ms, fn)=> timers.push([now + ms, fn]);
    // far from everybody the war goes on in numbers: sectors change hands, and soldiers fall
    function direct(dt){
      for(const h of H.homes) if(!H.fronts.has('w' + h.n)) open(h);
      for(const f of H.fronts.values()){ if(f.live && now - f.live < 5000) continue; const s = f.sectors[rnd() * f.sectors.length | 0], edge = (f.str[1] - f.str[0]) / 300 + (rnd() - 0.5) * 0.9; s.prog = clamp(s.prog + edge * dt * 0.10, -1, 1); s.hot = rnd() < 0.5 ? 1 : 0; const o_ = s.own; s.own = s.prog >= 0.98 ? 1 : s.prog <= -0.98 ? 0 : Math.abs(s.prog) < 0.15 ? -1 : s.own; if(s.own !== o_ && s.own >= 0) H.stats.score[s.own] += 5; f.str[0] = clamp(f.str[0] - rnd() * 1.3 * dt + (f.str[0] < 80 ? dt * 2 : 0.6 * dt), 20, 260); f.str[1] = clamp(f.str[1] - rnd() * 1.3 * dt + (f.str[1] < 80 ? dt * 2 : 0.6 * dt), 20, 260); }
    }
    // where the fight is: with people in it, and close to even
    H.hottest = function(p){ let b = null, bs = -1e9; const mates = squad(p).filter(q=> q !== p && q.st === GROUND); for(const f of H.fronts.values()){ if(f.done || f.quick) continue; let n = 0, m = 0; for(const q of H.players.values()) if(q !== p && q.region && Math.hypot(q.x - f.x, q.z - f.z) < 2500){ n++; if(mates.includes(q)) m++; } const s = n * 3 + m * 40 + f.sectors.reduce((a, q)=> a + q.hot, 0) + (f.sectors.some(q=> q.own === 1 - p.f) ? 1 : 0) - Math.abs(f.str[0] - f.str[1]) / 90 + (f.home < 6 ? 1.2 : 0) + rnd() * 1.4 - (p.lastFront === f.id && now - p.deadAt > 60000 ? 1 : 0) + (p.lastFront === f.id ? 6 : 0); if(s > bs){ bs = s; b = f; } } return b; };
    // a spot to come down on: near a sector being fought over, on your own side's side of it
    function spotIn(f, p){ const S = f.sectors, hot = S.filter(s=> s.hot), mine = S.filter(s=> s.own === p.f), s = hot.length ? hot[rnd() * hot.length | 0] : S.find(q=> q.own !== p.f) || S[0]; let ux = s.x - f.x, uz = s.z - f.z; if(mine.length){ const m = mine.reduce((a, q)=> Math.hypot(q.x - s.x, q.z - s.z) < Math.hypot(a.x - s.x, a.z - s.z) ? q : a); if(m !== s){ ux = m.x - s.x; uz = m.z - s.z; } } const l = Math.hypot(ux, uz) || 1, a = Math.atan2(uz / l, ux / l) + (rnd() - 0.5) * 1.6, d = 48 + rnd() * 50; return { x: s.x + Math.cos(a) * d, z: s.z + Math.sin(a) * d }; }

    // ---- people
    function squad(p){ const out = []; for(const q of H.players.values()) if(q.sq === p.sq) out.push(q); return out; }
    // info: { name, avatar, party }; returns their number in the war
    H.join = function(info, ready){
      const n = [0, 0], by = new Map(); let f = -1, s = 0; for(const q of H.players.values()){ n[q.f]++; by.set(q.sq, (by.get(q.sq) || 0) + 1); if(info.party && q.party === info.party){ f = q.f; s = q.sq; } }
      if(f < 0) f = n[0] < n[1] ? 0 : n[1] < n[0] ? 1 : rnd() * 2 | 0;
      if(!s) for(const q of H.players.values()) if(q.f === f && !info.party && !q.party && by.get(q.sq) < 4){ s = q.sq; break; } if(!s) s = ++sq;
      const p = { id: ++ids, name: String(info.name || 'Player').slice(0, 24), av: info.avatar || null, party: info.party || null, f, sq: s, region: null, x: 0, z: 0, st: DEAD, kills: 0, deaths: 0, score: 0, deadAt: 0, at: now, info };
      H.players.set(p.id, p); H.stats.joined++; if(ready) ready(p.id); o.send(p.id, JSON.stringify({ t: 'tb_bgw', id: p.id, f, sq: s, now, kits: Object.keys(T.KITS), map: mapOf(p) })); return p.id;
    };
    H.leave = function(id){ const p = H.players.get(id); if(!p) return; if(p.region) toRegion(p.region, { k: 'leave', id }); H.players.delete(id); };
    // m: { x, z } or { front } or { mate }, or nothing: wherever it's hottest; kit
    H.deploy = function(id, m){
      const p = H.players.get(id); if(!p || p.region || now - p.deadAt < 2500 || now - (p.depAt || -1e9) < 1500) return; p.depAt = now; m = m || {}; const K = T.KITS[m.kit] ? m.kit : 'assault', kit = T.KITS[K]; let t = null, f = null;
      if(num(m.x) && num(m.z)) t = G.landNear(m.x, m.z); else if(m.mate){ const q = H.players.get(m.mate); if(q && q.sq === p.sq && q.region) t = { x: q.x + (rnd() - 0.5) * 60, z: q.z + (rnd() - 0.5) * 60 }; }
      if(!t){ f = H.fronts.get(m.front); if(!f || f.done) f = H.hottest(p); if(f) t = spotIn(f, p); } if(!t){ o.send(id, JSON.stringify({ t: 'tb_bg', e: [['nodrop']] })); return; }
      if(G.height(t.x, t.z) < 0.5) t = G.landNear(t.x, t.z) || t; if(f) p.lastFront = f.id;
      const g = Math.max(G.SEA, G.height(t.x, t.z)), key = T.regionKey(t.x, t.z), own = kit.slots.filter(s=> s[0] === 'w').map(s=> s[1] + ':' + s[2]), items = {}; kit.slots.forEach(s=>{ if(s[0] === 'c') items[s[1]] = s[2]; });
      p.region = key; p.x = t.x; p.z = t.z; p.st = POD; region(key); toRegion(key, { k: 'spawn', p: { id, name: p.name, f: p.f, av: p.av, sq: p.sq, x: t.x, y: g + POD_H, z: t.z, st: POD, hp: 100, sh: 50, own, items, score: p.score, safeT: now + 60000 } }, true);
      o.send(id, JSON.stringify({ t: 'tb_bg', e: [['drop', t.x, r2(g + POD_H), t.z, K, f ? f.name : '']] }));
    };
    H.look = (id, on)=>{ const p = H.players.get(id); if(p) p.look = !!on; };
    H.state = (id, b)=>{ const p = H.players.get(id); if(p && p.region) toRegion(p.region, { k: 'state', id, b }); };
    H.act = (id, e)=>{ const p = H.players.get(id); if(p && p.region) toRegion(p.region, { k: 'act', id, e }); };

    // ---- the Warfront Map: the whole war in one small message, once a second
    let shared = '';
    function drawMap(){
      const fronts = [...H.fronts.values()].filter(f=> !f.done || f.live).map(f=> [f.id, f.name, f.biome, Math.round(f.x), Math.round(f.z), Math.round(f.r), Math.round(f.str[0]), Math.round(f.str[1]), f.sectors.map(s=> [s.n, Math.round(s.x), Math.round(s.z), Math.round(s.R), s.own, r2(s.prog), s.hot, s.name, r2(s.y)]), f.quick ? 1 : 0, f.live && now - f.live < 5000 ? 1 : 0]);
      let heat = []; for(const r of H.regions.values()) heat = heat.concat(r.heat || []); if(heat.length > 400) heat = heat.sort((a, b)=> b[2] + b[3] - a[2] - a[3] || b[4] - a[4]).slice(0, 400);
      const n = [0, 0]; let up = 0; for(const p of H.players.values()){ n[p.f]++; if(p.region) up++; }
      const top = [...H.players.values()].sort((a, b)=> b.score + b.kills * 20 - a.score - a.kills * 20).slice(0, 5).map(p=> [p.name, p.f, p.kills, p.score]);
      return (shared = JSON.stringify({ fronts, heat, sup: [...H.supplies.values()].slice(0, 80).map(s=> [Math.round(s.x), Math.round(s.z)]), n, up, score: H.stats.score.map(Math.round), kills: H.stats.kills, caps: H.stats.caps, wins: H.stats.wins, since: H.stats.since, regions: H.regions.size, top }));
    }
    const mapOf = (p)=>({ shared: JSON.parse(shared || drawMap()), squad: squad(p).map(q=> [q.id, q.name, Math.round(q.x), Math.round(q.z), q.region ? q.st : DEAD, q.kills]) });

    // ---- the clock (15 times a second)
    H.tick = function(t){
      const dt = clamp((t - (now || t - TICK)) / 1000, 0.001, 0.25); now = t; H.t = t; if(!H.stats.since) H.stats.since = t;
      for(let n = timers.length - 1; n >= 0; n--) if(now >= timers[n][0]){ const f = timers[n][1]; timers.splice(n, 1); f(); }
      if(H.regions.size) for(const s of shards) s.post({ k: 'tick', now, dt });
      if(now - lastDir > 1000){
        const d = lastDir ? (now - lastDir) / 1000 : 1; lastDir = now; direct(Math.min(5, d));
        for(const r of [...H.regions.values()]){ if(r.want){ for(const [k, at] of r.want) if(now - at > 4000) r.want.delete(k); const s = [...r.want.keys()].join(); if(s !== r.near){ r.near = s; toRegion(r.key, { k: 'near', L: [...r.want.keys()] }); } } let used = false; if(now - r.idle > 45000){ for(const p of H.players.values()) if(p.region === r.key) used = true; if(!used){ r.s.load--; r.s.post({ k: 'close', key: r.key }); H.regions.delete(r.key); for(const f of [...H.fronts.values()]) if(f.quick && T.regionKey(f.x, f.z) === r.key) H.fronts.delete(f.id); for(const s of [...H.supplies.values()]) if(T.regionKey(s.x, s.z) === r.key) H.supplies.delete(s.id); } } }
      }
      if(now - lastMap > 1000){ lastMap = now; if(H.players.size){ drawMap(); H.mapN = (H.mapN || 0) + 1; for(const p of H.players.values()){ if(p.region && !p.look && (H.mapN + p.id) % 5) continue; const sqd = JSON.stringify(squadCache(p)); o.send(p.id, '{"t":"tb_bgm","now":' + now + ',"m":' + shared + ',"squad":' + sqd + ',"me":[' + p.kills + ',' + p.deaths + ',' + Math.round(p.score) + ']}'); } sqMemo.clear(); } }
    };
    const sqMemo = new Map(); let sqAll = null;
    function squadCache(p){ if(!sqMemo.size){ sqAll = new Map(); for(const q of H.players.values()){ let a = sqAll.get(q.sq); if(!a) sqAll.set(q.sq, a = []); if(a.length < 60) a.push([q.id, q.name, Math.round(q.x), Math.round(q.z), q.region ? q.st : DEAD, q.kills]); } sqMemo.set(0, 1); } return sqAll.get(p.sq) || []; }
    H.export = ()=>({ v: 1, stats: H.stats });
    H.info = ()=>({ players: H.players.size, regions: [...H.regions.values()].map(r=>({ key: r.key, n: r.n, men: r.men, ms: r.ms })), fronts: H.fronts.size, handoffs: H.handoffs || 0 });
    return H;
  };
  return T;
});
