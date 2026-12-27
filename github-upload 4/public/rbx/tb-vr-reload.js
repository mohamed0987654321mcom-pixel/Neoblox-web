// rbx/tb-vr-reload.js — reloading by hand in Thunder Battle VR (tb-vr.js), the way each gun is really loaded.
// Your ammo is in a pouch on your hip, on the side of your free hand; squeeze that hand's grip to take some.
//
//   magazine (rifles, SMG, pistol, LMG, minigun): drop the old one (X, or pull an empty one out), push a
//     new one in, and if it had run dry, pull the slide / handle back and let go
//   shells (shotguns, grenade launcher): push them in from below, a handful at a time; a shotgun that had
//     run dry is pumped: back and forward with your hand on the fore-end
//   one round (sniper, hunting rifle: then work the bolt; rocket launcher: into the front)
//   revolver: open it (X), speedloader in, flick it shut
//
// The ammo counts are the normal ones (a magazine you drop early isn't lost, and a round stays in the
// chamber). Online it's never quicker than that gun's normal reload, so it's fair to everyone.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {}, V3 = THREE.Vector3, Q4 = THREE.Quaternion;
  // where things are on each gun (its own space: +z ahead, +y up; `part`: which piece of the model it is)
  const GUNS = {
    ar:       { k: 'mag', part: 3, at: [0, -0.15, 0.27], rack: [0, 0.1, -0.08] },
    smg:      { k: 'mag', part: 3, at: [0, -0.18, 0.18], rack: [0, 0.095, -0.03] },
    burst:    { k: 'mag', part: 3, at: [0, -0.18, 0.22], rack: [0, 0.095, -0.08] },
    dmr:      { k: 'mag', part: 3, at: [0, -0.15, 0.18], rack: [0, 0.09, -0.14] },
    lmg:      { k: 'mag', part: 2, at: [0, -0.16, 0.16], rack: [0, 0.105, -0.08] },
    pistol:   { k: 'mag', at: [0, -0.2, 0], size: [0.055, 0.16, 0.065], rack: [0, 0.075, 0.02], slide: 2, lock: 0.09 },
    minigun:  { k: 'mag', at: [0, -0.2, -0.22], size: [0.16, 0.18, 0.2], shown: true },
    pump:     { k: 'shell', at: [0, -0.1, 0.06], rack: [0, -0.06, 0.38], slide: 2, pump: true },
    tac:      { k: 'shell', at: [0, -0.1, 0.02], rack: [0, -0.06, 0.36], slide: 2, pump: true },
    grenade:  { k: 'shell', at: [0, -0.1, 0.02], big: true },
    sniper:   { k: 'round', at: [0, 0.1, -0.12], rack: [0.09, 0.05, -0.06], bolt: true },
    hunting:  { k: 'round', at: [0, 0.09, 0.02], rack: [0.09, 0.05, -0.04], bolt: true },
    rocket:   { k: 'round', at: [0, 0.08, 0.86], rocket: true },
    revolver: { k: 'cyl', part: 1, at: [0, 0.01, 0.04] },
  };
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v;

  // K: what tb-vr.js shares (its rig, hands, aim…)
  TB.VRReload = function(K){
    const RL = {}, G = ()=> K.G(), I = TB.Items;
    let state = new WeakMap();                      // each gun: { out: magazine out, cock: to be racked, open: cylinder open, … }
    const st = (it)=>{ let s = state.get(it); if(!s) state.set(it, s = { out: false, cock: false, open: false, t0: null, cd: 0, at: 0, got: false, till: 0 }); return s; };
    const parts = {}, mats = {}, mat = (k, c, e)=> mats[k] || (mats[k] = new THREE.MeshLambertMaterial({ color: c, emissive: e || 0 }));
    const steel = ()=> mat('steel', 0x8d95a3, 0x15171c), brass = ()=> mat('brass', 0xd6a23a, 0x3a2600), red = ()=> mat('red', 0xc8362e, 0x300600), dark = ()=> mat('dark', 0x23262d), olive = ()=> mat('olive', 0x5d6b3c, 0x10140a), hide = ()=> mat('hide', 0x3b2f26, 0x0c0906);
    const box = (w, h, d, m)=> new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m), rod = (r, l, m, z)=>{ const g = new THREE.CylinderGeometry(r, r, l, 10); g.rotateX(Math.PI / 2); const o = new THREE.Mesh(g, m); o.position.z = z || 0; return o; };
    let hold = null, pull = null, pouch = null, mark = null, falling = [], waist = null, prevQ = null, spin = 0, done = 0, used = false, ask = 0;
    try{ done = +localStorage.getItem('tb_vr_rl') || 0; }catch(e){}

    RL.on = ()=> K.set.reload !== 'easy';
    // your free hand is reloading (so its grip isn't "aim steady" — until you let go and squeeze again)
    RL.busy = ()=> used;
    // …or it's by the gun, or halfway through: nothing should be in the way of seeing it
    RL.close = (it, o)=>{ if(!RL.on() || !it) return false; const d = GUNS[it.w], p = o.mesh.position; return used || RL.working(it) || p.distanceTo(onGun(d.at, _p)) < 0.2 || !!(d.rack && p.distanceTo(onGun(d.rack, _p)) < 0.2); };
    // others see you reloading
    RL.working = (it)=> RL.on() && !!it && (!!hold || !!pull || st(it).out || st(it).open);
    RL.forget = ()=>{ letGo(); pull = null; state = new WeakMap(); };
    // may it fire? (not with the slide back, or the cylinder open)
    RL.ready = (it)=>{ if(!RL.on()) return true; const s = st(it), ok = !(s.cock && it.mag > 0) && !s.open; if(!ok && K.hit(K.main(), 0)) G().audio.empty(); return ok; };

    // where the ammo goes in (a revolver's: beside it, once it's open)
    const port = (it)=>{ const d = GUNS[it.w]; return d.k === 'cyl' && st(it).open ? [0.11, d.at[1], d.at[2]] : d.at; };

    // ---- places, in your play space (metres)
    const _p = new V3(), _q = new Q4(), _f = new V3(), _u = new V3(), BACK = new Q4().setFromAxisAngle(new V3(0, 1, 0), Math.PI);
    const gunQ = (out)=> out.copy(K.aim.lq).multiply(BACK);
    function onGun(a, out){ const m = K.main(), left = K.set.hand === 'left' ? -1 : 1; out.set(a[0] * left * K.GUN, a[1] * K.GUN, a[2] * K.GUN).applyQuaternion(BACK).add(_u.set(0, 0.1, -0.04)).applyQuaternion(K.aim.lq); return m ? out.add(m.mesh.position) : out; }
    function placePouch(dt){
      const h = K.head, off = Math.atan2(Math.sin(h.local - (waist == null ? h.local : waist)), Math.cos(h.local - (waist == null ? h.local : waist)));
      waist = waist == null || Math.abs(off) > 2 ? h.local : waist + off * (1 - Math.exp(-dt * (Math.abs(off) > 0.6 ? 5 : 0.8)));
      const s = Math.sin(waist), c = Math.cos(waist), side = K.set.hand === 'left' ? -1 : 1;   // (your left is (cos, -sin) of the way you face)
      pouch.position.set(h.p.x + s * 0.1 + c * 0.2 * side, K.floor() ? Math.max(0.32, h.p.y * 0.6) : h.p.y - 0.66, h.p.z + c * 0.1 - s * 0.2 * side); pouch.rotation.y = waist;
    }
    // your hand is at the pouch — or just down by your side, near enough in a fight
    function atPouch(o){
      const p = o.mesh.position, h = K.head.p; if(p.distanceTo(pouch.position) < 0.24) return true;
      return p.y < h.y - 0.5 && Math.hypot(p.x - h.x, p.z - h.z) < 0.42 && p.distanceTo(pouch.position) < 0.45;
    }

    // ---- what you take out of the pouch
    function ammoMesh(it, n){
      const d = GUNS[it.w], g = new THREE.Group(), s = K.GUN;
      if(d.k === 'mag'){
        const src = d.part != null && (parts[it.w + it.r] || (parts[it.w + it.r] = I.weaponMesh(it.w, it.r).children[d.part]));
        if(src){ const m = new THREE.Mesh(src.geometry.clone(), src.material); m.scale.setScalar(s); g.add(m); const b = rod(0.012, 0.045, brass()); b.position.y = (src.geometry.parameters.height / 2) * s + 0.004; g.add(b); }
        else { g.add(box(d.size[0] * s, d.size[1] * s, d.size[2] * s, steel())); const b = rod(0.009, 0.03, brass()); b.position.y = d.size[1] / 2 * s + 0.004; g.add(b); }
      } else if(d.rocket){ const b = rod(0.055, 0.3, olive()), c = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.12, 12), red()); c.rotation.x = Math.PI / 2; c.position.z = 0.21; g.add(b, c); [0, 1, 2, 3].forEach(k=>{ const f = box(0.004, 0.09, 0.07, dark()); f.rotation.z = k * Math.PI / 2; f.position.set(Math.cos(k * Math.PI / 2) * 0.05, Math.sin(k * Math.PI / 2) * 0.05, -0.13); g.add(f); }); }
      else if(d.k === 'cyl') for(let k = 0; k < 6; k++){ const a = k / 6 * Math.PI * 2, b = rod(0.009, 0.05, brass()); b.position.set(Math.cos(a) * 0.024, Math.sin(a) * 0.024, 0); g.add(b); if(!k) g.add(rod(0.03, 0.012, dark(), -0.03)); }
      else for(let k = 0; k < n; k++){ const c = new THREE.Group(); if(d.big) c.add(rod(0.026, 0.075, olive()), rod(0.027, 0.02, brass(), -0.035)); else if(d.k === 'shell') c.add(rod(0.014, 0.055, red()), rod(0.0145, 0.014, brass(), -0.03)); else { const tip = new THREE.Mesh(new THREE.ConeGeometry(0.009, 0.03, 8), mat('lead', 0xb87340)); tip.rotation.x = Math.PI / 2; tip.position.z = 0.05; c.add(rod(0.01, 0.07, brass()), tip); } c.position.set((k - (n - 1) / 2) * 0.034, 0, 0); g.add(c); }
      return g;
    }
    function letFall(mesh){   // (from your hand or the gun, down to the ground)
      const S = G().S(), sc = S && S.scene; if(!sc) return;
      mesh.updateMatrixWorld(true); const p = new V3(), q = new Q4(), s = new V3(); mesh.matrixWorld.decompose(p, q, s); if(mesh.parent) mesh.parent.remove(mesh);
      mesh.position.copy(p); mesh.quaternion.copy(q); mesh.scale.copy(s); sc.add(mesh); falling.push({ m: mesh, v: (S.M.me.vel || new V3()).clone().multiplyScalar(0.6), t: 0, y: S.M.me.pos.y + 0.04 });
    }
    function fall(dt){ falling = falling.filter(f=>{ f.t += dt; if(f.t > 2.5 || !f.m.parent){ if(f.m.parent) f.m.parent.remove(f.m); f.m.traverse(o=>{ if(o.geometry) o.geometry.dispose(); }); return false; } if(f.m.position.y > f.y){ f.v.y -= 9.8 * dt; f.m.position.addScaledVector(f.v, dt); f.m.rotation.x += dt * 3; } else f.m.position.y = f.y; return true; }); }
    function letGo(drop){ if(!hold) return; if(drop) letFall(hold.mesh); else { K.rig.remove(hold.mesh); hold.mesh.traverse(o=>{ if(o.geometry) o.geometry.dispose(); }); } hold = null; }
    const click = (k, h, s, ms)=>{ G().audio.gun(k); K.buzz(h, s || 0.6, ms || 35); };

    // ---- the steps
    const left = (me, def)=> me.ammo[def.ammo] || 0;
    function begin(it){ const s = st(it); if(s.t0 == null) s.t0 = G().S().M.t; return s; }
    function finish(me, it, def){   // loaded: online, not before a normal reload would have been
      const S = G().S(), s = st(it); if(S.M.net && s.t0 != null && GUNS[it.w].k !== 'shell'){ const w = def.reload[it.r] - (S.M.t - s.t0); if(w > me.fireCd){ me.fireCd = w; s.till = S.M.t + w; } } s.t0 = null;
      done++; try{ localStorage.setItem('tb_vr_rl', done); }catch(e){} G().dirty();
    }
    // X: the magazine drops out · the revolver opens or shuts
    RL.release = function(me){
      const it = G().curWeapon(me); if(!it) return;
      const d = GUNS[it.w], def = I.WEAPONS[it.w], s = st(it), m = K.main();
      if(d.k === 'cyl'){
        if(s.open){ if(it.mag > 0 || !left(me, def)) shut(me, it, def); return; }
        if(it.mag >= def.mag) return; if(!left(me, def)){ G().audio.empty(); return; }
        s.open = true; s.at = G().S().M.t; s.got = false; begin(it); click('out', m);
        for(let k = it.mag; k < def.mag; k++){ const c = rod(0.012, 0.05, brass()); c.position.copy(onGun(d.at, _p)).add(_f.set((Math.random() - 0.5) * 0.04, 0, (Math.random() - 0.5) * 0.04)); K.rig.add(c); letFall(c); }
        return;
      }
      if(it.mag >= def.mag || s.out) return;
      if(d.k !== 'mag'){ ask = 4; return; }   // (nothing to drop: it says what to do)
      if(!left(me, def)){ G().audio.empty(); return; }
      eject(me, it, d, def); letFall(oldMag(it, d));
    };
    function oldMag(it, d){ const g = ammoMesh(it, 1); if(it.mag === 0 && g.children[1]) g.children[1].visible = false; g.position.copy(onGun(d.at, _p)); g.quaternion.copy(gunQ(_q)); K.rig.add(g); return g; }
    function eject(me, it, d, def){ const s = begin(it), keep = d.rack && it.mag > 0 ? 1 : 0; me.ammo[def.ammo] += it.mag - keep; it.mag = keep; s.out = true; click('out', K.main()); G().dirty(); }
    function shut(me, it, def){ const s = st(it); s.open = false; click('in', K.main(), 0.9, 50); if(s.got) finish(me, it, def); }

    function insert(me, it, d, def, o, dt){
      const s = st(it), a = onGun(port(it), _p), near = hold.mesh.position.distanceTo(a), M = G().S().M;
      if(hold.old) return;
      if(!left(me, def)){ letGo(true); return; }
      if(d.k === 'mag'){
        if(!s.out || near > 0.11) return;
        const n = Math.min(def.mag - it.mag, left(me, def)); if(it.mag === 0) s.cock = !!d.rack;
        it.mag += n; me.ammo[def.ammo] -= n; s.out = false; letGo(); click('in', o, 0.9, 50); K.buzz(K.main(), 0.7, 40); if(s.cock) G().dirty(); else finish(me, it, def);
      } else if(d.k === 'shell'){
        s.cd -= dt; if(near > 0.13 || s.cd > 0) return;
        if(it.mag === 0) s.cock = !!d.rack;
        it.mag++; me.ammo[def.ammo]--; hold.n--; s.cd = def.perShell ? def.reload[it.r] : def.reload[it.r] / def.mag; G().audio.shell(); K.buzz(o, 0.5, 30); K.buzz(K.main(), 0.35, 25); G().dirty();
        if(!hold.n || it.mag >= def.mag || !left(me, def)){ letGo(); if(!s.cock) finish(me, it, def); } else { hold.mesh.children.forEach((c, k)=>{ c.visible = k < hold.n; }); }
      } else if(d.k === 'round'){
        if(near > (d.rocket ? 0.2 : 0.12)) return;
        it.mag = 1; me.ammo[def.ammo]--; s.cock = !!d.rack; letGo(); click('in', o, 0.8, 45); K.buzz(K.main(), 0.6, 40); if(s.cock) G().dirty(); else finish(me, it, def);
      } else {
        if(!s.open || near > 0.12) return;
        const n = Math.min(def.mag - it.mag, left(me, def)); it.mag += n; me.ammo[def.ammo] -= n; s.got = true; letGo(); click('in', o, 0.8, 45); G().dirty();
      }
    }
    // the slide, the handle, the bolt: back, and let it go (a pump: back and forward)
    function racking(me, it, d, def, o){
      const s = st(it), at = onGun(d.rack, _p), f = _f.set(0, 0, -1).applyQuaternion(K.aim.lq), p = o.mesh.position;
      if(!pull){
        if(!s.cock || it.mag <= 0 || hold) return;
        if(d.pump ? K.down(o, 1) && p.distanceTo(at) < 0.2 : K.hit(o, 1) && p.distanceTo(at) < 0.14){ pull = { it, s0: 0, x: 0, back: false, pump: !!d.pump }; pull.s0 = _u.copy(p).sub(K.main().mesh.position).dot(f); click('touch', o, 0.3, 20); }
        return;
      }
      const along = _u.copy(p).sub(K.main().mesh.position).dot(f); if(!pull.back) pull.s0 = Math.max(pull.s0, along);
      pull.x = clamp(pull.s0 - along, 0, 0.075);
      if(!pull.back && pull.x > (d.lock ? 0.025 : 0.05)){ pull.back = true; click('back', o, 0.8, 45); K.buzz(K.main(), 0.5, 35); }
      const free = !K.down(o, 1);
      if(pull.back && (free || pull.x < (d.lock ? 0.01 : 0.02))){ s.cock = false; pull = null; click('rack', K.main(), 0.9, 55); K.buzz(o, 0.6, 40); finish(me, it, def); }
      else if(free) pull = null;
    }

    // what to do next: { t: a few words, l: in full, at: where } (null: nothing to do)
    function step(me){
      const it = G().curWeapon(me); if(!it || !RL.on()) return null;
      const d = GUNS[it.w], def = I.WEAPONS[it.w], s = st(it), n = left(me, def), R1 = K.set.hand === 'right', X = R1 ? 'X' : 'A', g = R1 ? 'left' : 'right';
      const what = d.k === 'mag' ? 'a magazine' : d.rocket ? 'a rocket' : d.big ? 'grenades' : d.k === 'shell' ? 'shells' : d.k === 'cyl' ? 'a speedloader' : 'a bullet';
      if(hold && !hold.old){
        if(d.k === 'mag' && !s.out) return { t: 'DROP THE OLD ONE: ' + X, l: `Press ${X} to drop the old magazine`, at: d.at };
        if(d.k === 'cyl' && !s.open) return { t: 'OPEN IT: ' + X, l: `Press ${X} to open the revolver`, at: d.at };
        return { t: 'PUSH IT IN', l: d.rocket ? 'Push the rocket into the front of the tube' : d.k === 'shell' ? 'Push the shells in, from under the gun' : d.k === 'mag' ? 'Push the magazine up into the gun' : d.k === 'cyl' ? 'Push the bullets into the cylinder' : 'Put the bullet in the top of the gun', at: port(it) };
      }
      const take = { t: 'GRAB ' + what.toUpperCase(), l: `Reach down to the pouch on your ${g} hip and hold the ${g} grip to take ${what}`, at: 'pouch' };
      if(s.cock && it.mag > 0) return { t: d.pump ? 'PUMP IT' : d.bolt ? 'WORK THE BOLT' : d.slide != null ? 'PULL THE SLIDE' : 'PULL IT BACK', l: d.pump ? `Hold the ${g} grip on the fore-end and pump it: back, then forward` : `Grab the ${d.bolt ? 'bolt' : d.slide != null ? 'slide' : 'handle on top'} with the ${g} grip, pull it back, and let go`, at: d.rack };
      if(d.k === 'mag' && s.out) return n ? take : it.mag ? null : { t: 'NO AMMO', l: '', at: null };
      if(d.k === 'cyl' && s.open) return it.mag < def.mag && n ? take : { t: 'FLICK IT SHUT', l: `Flick your wrist to shut it (or press ${X})`, at: port(it) };
      if(s.till - G().S().M.t > 0.3) return { t: 'ALMOST READY', l: '', at: null };   // (online: you were quicker than that gun's reload)
      if(it.mag > 0) return ask > 0 && n && it.mag < def.mag ? take : null;
      if(!n) return { t: 'NO AMMO', l: '', at: null };
      if(d.k === 'mag') return { t: 'DROP THE MAG: ' + X, l: `Empty! Press ${X} to drop the magazine`, at: d.at };
      if(d.k === 'cyl') return { t: 'OPEN IT: ' + X, l: `Empty! Press ${X} to open the revolver`, at: d.at };
      return take;
    }
    let now = null;
    RL.step = ()=> now;
    RL.lesson = ()=> now && now.l && done < 12 ? now.l : '';

    // every frame, before the game moves on (m, o: your gun hand and your free hand)
    RL.tick = function(dt, S, me, m, o){
      fall(dt); if(!pouch) make(); ask -= dt; if(!K.down(o, 1)) used = false;
      const it = me.state === 'ground' && !me.swim && !S.build.on && RL.on() ? G().curWeapon(me) : null;
      pouch.visible = !!(it && o); mark.visible = false; now = null;
      if(!it || !m || !o){ letGo(true); pull = null; prevQ = null; return; }
      if(pull && pull.it !== it) pull = null;
      const d = GUNS[it.w], def = I.WEAPONS[it.w], s = st(it), grip = K.hit(o, 1);
      placePouch(dt); if(pouch.w !== it.w + it.r) fillPouch(it);
      if(it.mag === 0 && d.k !== 'mag') begin(it); if(it.mag === 0 && d.rack && d.k !== 'round') s.cock = true;
      if(hold && (hold.w !== it.w || !K.down(o, 1))) letGo(true);
      if(grip && !hold && !pull){
        const want = d.k === 'mag' ? it.mag < def.mag || s.out : it.mag < def.mag;
        if(atPouch(o) && want && left(me, def)){
          const n = d.k === 'shell' ? Math.min(d.big ? 2 : 3, def.mag - it.mag, left(me, def)) : 1; begin(it);
          hold = { w: it.w, n, mesh: ammoMesh(it, n) }; K.rig.add(hold.mesh); click('grab', o, 0.4, 25);
        } else if(d.k === 'mag' && !s.out && it.mag === 0 && left(me, def) && o.mesh.position.distanceTo(onGun(d.at, _p)) < 0.13){   // (an empty magazine comes out by hand, too)
          eject(me, it, d, def); hold = { w: it.w, n: 0, old: true, mesh: oldMag(it, d) };
        }
      }
      if(d.rack) racking(me, it, d, def, o);
      if(hold || (pull && !pull.pump)) used = true;
      if(hold){
        // in your hand — and lined up with the gun as it gets there
        const h = hold.mesh, a = onGun(port(it), _p), k = clamp((0.42 - o.mesh.position.distanceTo(a)) / 0.2, 0, 1);
        h.quaternion.copy(o.mesh.quaternion).multiply(BACK).slerp(gunQ(_q), k);
        h.position.copy(o.mesh.position).add(_u.set(0, 0.07, -0.02).applyQuaternion(o.mesh.quaternion));
        insert(me, it, d, def, o, dt);
      }
      // the revolver: a flick of the wrist shuts it
      const w = prevQ && dt > 0 ? prevQ.angleTo(m.ray.quaternion) / dt : 0; (prevQ = prevQ || new Q4()).copy(m.ray.quaternion);
      if(s.open && it.mag > 0 && !hold && S.M.t - s.at > 0.5 && w > 7 && w < 60) shut(me, it, def);
      // a light on the spot your hand goes next
      now = step(me); spin += dt;
      if(now && now.at){ mark.visible = true; if(now.at === 'pouch') mark.position.copy(pouch.position).add(_u.set(0, 0.06, 0)); else mark.position.copy(onGun(now.at, _p)); mark.scale.setScalar((now.at === 'pouch' ? 2 : 0.75) * (1 + Math.sin(spin * 7) * 0.18)); mark.quaternion.copy(K.head.q); }
    };
    // (paused, down, or watching)
    RL.rest = function(){ letGo(true); pull = null; prevQ = null; now = null; used = false; if(pouch) pouch.visible = mark.visible = false; };
    // the gun itself: no magazine while it's out, the slide back, the pump under your hand
    RL.dress = function(g, it){
      const d = GUNS[it.w], s = st(it), u = g.userData.rl || (g.userData.rl = outfit(g, it, d)), on = RL.on();
      const back = on && d.lock && (it.mag === 0 || s.cock) ? d.lock : 0, x = pull && pull.it === it ? Math.max(back, pull.x / K.GUN) : back;   // (a pistol run dry: the slide stays back)
      if(u.mag) u.mag.visible = !(on && s.out);
      if(u.slide) u.slide.position.z = u.z - x;
      if(u.handle){ u.handle.visible = on; u.handle.position.z = d.rack[2] - x; u.handle.scale.x = K.set.hand === 'left' ? -1 : 1; u.handle.position.x = d.rack[0] * u.handle.scale.x; }
      if(u.tip) u.tip.visible = on && it.mag > 0;
      if(u.cyl) u.cyl.position.x = on && s.open ? 0.11 * (K.set.hand === 'left' ? -1 : 1) : 0;
    };
    function outfit(g, it, d){
      const u = {}; if(d.k === 'mag' && d.part != null) u.mag = g.children[d.part]; if(d.k === 'cyl') u.cyl = g.children[d.part];
      if(d.slide != null){ u.slide = g.children[d.slide]; u.z = u.slide.position.z; }
      if(d.shown){ u.mag = box(d.size[0], d.size[1], d.size[2], steel()); u.mag.position.set(d.at[0], d.at[1], d.at[2]); u.added = [u.mag]; g.add(u.mag); }
      if(d.rocket){ u.tip = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.18, 12), red()); u.tip.rotation.x = Math.PI / 2; u.tip.position.set(0, 0.08, 0.9); u.added = [u.tip]; g.add(u.tip); }
      if(d.rack && d.slide == null){ const h = u.handle = new THREE.Group(); if(d.bolt){ const r = rod(0.012, 0.09, steel()); r.rotation.y = Math.PI / 2; const b = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), steel()); b.position.x = 0.05; h.add(r, b); } else h.add(box(0.09, 0.03, 0.05, steel())); h.position.set(d.rack[0], d.rack[1], d.rack[2]); u.added = [h]; g.add(h); }
      return u;
    }
    // out of VR: the gun as the rest of the game knows it
    RL.stop = function(g){
      RL.forget(); prevQ = null; waist = null; used = false; ask = 0; now = null; falling.forEach(f=>{ if(f.m.parent) f.m.parent.remove(f.m); }); falling = [];
      if(pouch) pouch.visible = mark.visible = false;
      const u = g && g.userData.rl; if(!u) return;
      if(u.mag) u.mag.visible = true; if(u.slide) u.slide.position.z = u.z; if(u.cyl) u.cyl.position.x = 0; (u.added || []).forEach(o=> g.remove(o)); delete g.userData.rl;
    };
    function make(){
      pouch = new THREE.Group(); pouch.add(box(0.15, 0.1, 0.09, hide()), box(0.36, 0.035, 0.012, dark())); pouch.children[1].position.set(0, 0.03, -0.05); pouch.inside = new THREE.Group(); pouch.add(pouch.inside); pouch.visible = false;
      mark = new THREE.Mesh(new THREE.RingGeometry(0.036, 0.047, 28), new THREE.MeshBasicMaterial({ color: 0x4de3ff, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false })); mark.renderOrder = 46; mark.visible = false;
      K.rig.add(pouch, mark);
    }
    function fillPouch(it){
      pouch.w = it.w + it.r; const c = pouch.inside; while(c.children.length){ const o = c.children[0]; c.remove(o); o.traverse(x=>{ if(x.geometry) x.geometry.dispose(); }); }
      const d = GUNS[it.w], one = d.k === 'mag' || d.k === 'cyl' || d.rocket;
      for(let k = 0; k < (d.rocket || d.shown ? 1 : one ? 2 : 3); k++){ const m = ammoMesh(it, 1); m.position.set(((k - 0.5) * (one ? 1 : 0.8)) * 0.07 * (d.rocket || d.shown ? 0 : 1), 0.06, 0); if(d.k !== 'mag') m.rotation.x = -Math.PI / 2; c.add(m); }
    }
    RL._state = (it)=>({ s: it && Object.assign({}, st(it)), hold: hold && { n: hold.n, old: !!hold.old, at: hold.mesh.position.toArray() }, pull: pull && { x: pull.x, back: pull.back }, step: now && now.t, pouch: pouch && pouch.visible ? pouch.position.toArray() : null, falling: falling.length, at: it && K.main() ? onGun(GUNS[it.w].at, new V3()).toArray() : null, rack: it && GUNS[it.w].rack && K.main() ? onGun(GUNS[it.w].rack, new V3()).toArray() : null, done });
    return RL;
  };
  TB.VRReload.GUNS = GUNS;
})();
