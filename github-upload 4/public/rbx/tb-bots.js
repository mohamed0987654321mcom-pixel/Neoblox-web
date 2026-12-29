// rbx/tb-bots.js — Thunder Battle's bots (NeoTB.Bots): they pick a place to land, jump off the
// bus when they're over it, skydive and glide in, open chests and grab better weapons, fight
// whoever they see (you or each other) with aim that depends on how good each one is, throw up
// a wall when they get shot, heal when it's quiet, harvest when they're low on materials, and
// keep moving with the storm.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {};
  const W = TB.World, I = TB.Items;
  const Bots = TB.Bots = {};
  const V3 = THREE.Vector3;
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v;
  const lerp = (a, b, t)=> a + (b - a) * t;
  const angDiff = (a, b)=>{ let d = a - b; while(d > Math.PI) d -= 2 * Math.PI; while(d < -Math.PI) d += 2 * Math.PI; return d; };
  const WPREF = { ar: 5, pump: 4.5, smg: 4, sniper: 3, pistol: 2, rocket: 3.5, burst: 4.8, lmg: 4.6, minigun: 4.4, tac: 4.4, hunting: 3.1, dmr: 3.6, revolver: 2.8, grenade: 3.2 };
  const score = (it)=> it && it.kind === 'weapon' ? WPREF[it.w] + it.r * 0.8 : -1;

  // how tough the bots are (picked in the lobby): how good they are, how well they aim, how fast
  // they react, how far away they start a fight, how often they build when shot. And what's fair to a
  // real player (bots don't get any of this from each other):
  //   grace   seconds after you land before anyone picks a fight with you (over as soon as you hurt someone)
  //   crowd   how many of them may be after you at the same time
  //   settle  how wild the first shots are: it takes a bot a second or two to get its aim in
  const LEVELS = Bots.LEVELS = {
    easy:   { name:'Easy',   skill:[0.0, 0.3],   aim:1.8,  react:1.7,  range:0.7,  build:0.35, grace:20, crowd:1,  settle:0.12 },
    normal: { name:'Normal', skill:[0.2, 0.75],  aim:1.12, react:1.15, range:0.95, build:1,    grace:12, crowd:2,  settle:0.075 },
    hard:   { name:'Hard',   skill:[0.55, 0.95], aim:0.62, react:0.65, range:1.2,  build:1.4,  grace:4,  crowd:3,  settle:0.025 },
    insane: { name:'Insane', skill:[0.88, 1.0],  aim:0.36, react:0.4,  range:1.35, build:1.9,  grace:0,  crowd:99, settle:0 },
  };
  // your first few matches (M.rookie): Normal goes easier on you still. Easy already does; Hard and Insane are what you asked for
  const ROOKIE = Object.assign({}, LEVELS.normal, { aim:1.45, react:1.45, grace:18, crowd:1, settle:0.10 });
  const levelFor = Bots.levelFor = (M)=> M.rookie && M.botLevel === 'normal' ? ROOKIE : LEVELS[M.botLevel] || LEVELS.normal;
  // may this bot go after that player?
  function fair(b, o, M){
    if(o.isBot) return true;
    if(o._gT === undefined && o.state === 'ground') o._gT = M.t;
    const L = b.bot.lv; if(b.bot.enemy === o) return true;
    if(M.t - (o._gT === undefined ? M.t : o._gT) < L.grace && !(o.dmgDealt > 0) && M.t - b.bot.alert > 3) return false;
    let n = 0; for(const q of M.chars) if(q !== b && q.isBot && q.alive && q.bot && q.bot.enemy === o && M.t - q.bot.seen < 2) n++;
    return n < L.crowd;
  }
  Bots.init = function(b, M, r){
    const LV = levelFor(M);
    // where to land: somewhere with loot, sometimes a quiet house, sometimes a hot drop
    const spots = W.chestSpots;
    const sp = spots[(r() * spots.length) | 0];
    let target = { x: sp.x + (r() - 0.5) * 8, z: sp.z + (r() - 0.5) * 8 };
    if(r() < 0.45){ const sp = W.randomLand(r); target = { x: sp.x, z: sp.z }; }
    // jump when the bus is about level with it
    const bus = M.bus, d = bus.to.clone().sub(bus.from);
    const f = clamp(((target.x - bus.from.x) * d.x + (target.z - bus.from.z) * d.z) / d.lengthSq(), 0.05, 0.9);
    b.bot = {
      skill: LV.skill[0] + r() * (LV.skill[1] - LV.skill[0]), lv: LV, target, dropAt: clamp(f - 0.1 + (r() - 0.5) * 0.08, 0.04, 0.9),
      think: r() * 0.3, look: r() * 0.4, enemy: null, seen: -9, alert: -9, react: 0, burst: 0, rest: 0,
      strafe: r() < 0.5 ? -1 : 1, strafeT: 0, stuck: 0, last: new V3(), detour: 0, detourDir: 0,
      buildCd: 0, goal: null, lootT: 0, open: null, openT: 0, harvest: null, r,
    };
    b.yaw = r() * 6.28;
  };
  Bots.onHit = function(b, by, M){
    const B = b.bot; if(!B || !by || by === b) return;
    B.enemy = by; B.alert = M.t; B.seen = M.t;
    // throw up a wall (and sometimes a ramp) between you and them
    if(b.state === 'ground' && B.buildCd <= 0 && B.r() < Math.min(0.95, (0.25 + B.skill * 0.45) * B.lv.build)){
      const mat = b.mats.wood >= 10 ? 'wood' : b.mats.brick >= 10 ? 'brick' : b.mats.metal >= 10 ? 'metal' : null;
      if(mat){
        const yaw = Math.atan2(by.pos.x - b.pos.x, by.pos.z - b.pos.z);
        const api = M.api;
        api.placePiece(b, api.buildSpec(b, 'wall', yaw, 0, mat));
        if(B.r() < 0.35 && b.mats[mat] >= 10) api.placePiece(b, api.buildSpec(b, 'ramp', yaw, 0, mat));
        B.buildCd = 2.5 + B.r() * 2;
      }
    }
  };
  const eye = (ch)=> ch.pos.clone().add(new V3(0, 1.6, 0));
  function bestWeapon(b, dist){
    let best = -1, bs = -9;
    b.slots.forEach((it, n)=>{
      if(!it || it.kind !== 'weapon') return;
      const def = I.WEAPONS[it.w];
      if(it.mag <= 0 && b.ammo[def.ammo] <= 0) return;
      let s = score(it);
      // shotguns up close, scoped and hunting rifles far away, sprayers in between, explosives not too near
      if(def.pellets) s += dist < 12 ? 4 : -3;
      if(def.scope || it.w === 'hunting') s += dist > 45 ? 3 : -2.5;
      if(it.w === 'smg' || it.w === 'minigun') s += dist < 18 ? 1 : -1;
      if(def.projectile) s += dist > 10 && dist < 60 ? 1 : -4;
      if(s > bs){ bs = s; best = n; }
    });
    return best;
  }
  function anyWeapon(b){ return b.slots.some(it=> it && it.kind === 'weapon'); }

  Bots.update = function(b, M, dt, api){
    const B = b.bot;
    if(b.state === 'bus'){ if(M.bus.t * (M.bus.speed || 16) / M.bus.len >= B.dropAt) api.jumpOut(b); return; }
    if(b.state === 'wait') return;
    // ULTIMATE: steer the meteor toward where they want to land, falling faster when it's far
    if(b.state === 'meteor'){
      const dx = B.target.x - b.pos.x, dz = B.target.z - b.pos.z, d = Math.hypot(dx, dz), k = d > 4 ? 1 : d / 4;
      b.yaw = Math.atan2(dx, dz);
      api.moveMeteor(b, dt, d > 0.1 ? dx / d * k : 0, d > 0.1 ? dz / d * k : 0, d < 25);
      return;
    }
    if(b.state === 'sky' || b.state === 'glide'){
      const dx = B.target.x - b.pos.x, dz = B.target.z - b.pos.z, d = Math.hypot(dx, dz);
      const k = d > 2 ? 1 : d / 2;
      b.yaw = Math.atan2(dx, dz);
      api.moveSky(b, dt, d > 0.1 ? dx / d * k : 0, d > 0.1 ? dz / d * k : 0, d > 40, false);
      return;
    }
    if(b.state !== 'ground') return;
    B.buildCd -= dt; B.think -= dt; B.look -= dt;
    const st = M.storm;
    // ---- who to fight
    if(B.look <= 0){
      B.look = 0.3 + B.r() * 0.15;
      let best = null, bd = 1e9;
      for(const o of M.chars){ if(o === b || !o.alive || o.state === 'bus' || o.state === 'wait' || o.state === 'meteor') continue; const d = o.pos.distanceTo(b.pos); if(d < bd && fair(b, o, M)){ bd = d; best = o; } }
      // no gun: only fight back if someone's hitting you
      // (early on, everyone's busy looting: they only pick fights close by)
      const range = anyWeapon(b) ? (M.t < 110 ? 32 : 62) * B.lv.range : M.t - B.alert < 3 ? 6 : 0;
      if(best && bd < range){
        const e = eye(b), tgt = best.pos.clone().add(new V3(0, 1.3, 0)), dir = tgt.clone().sub(e).normalize();
        const h = api.trace(e, dir, bd + 2, b);
        if(h && h.ch === best){ if(!B.enemy || B.enemy !== best){ B.react = (lerp(0.9, 0.28, B.skill) + B.r() * 0.3) * B.lv.react; B.aimT = 0; } B.enemy = best; B.seen = M.t; }
      }
      if(B.enemy && (!B.enemy.alive || M.t - B.seen > 4)) B.enemy = null;
    }
    const en = B.enemy && B.enemy.alive ? B.enemy : null;
    const dist = en ? en.pos.distanceTo(b.pos) : 1e9;
    const visible = en && M.t - B.seen < 0.7;
    // ---- what to hold
    if(B.think <= 0){
      B.think = 0.25 + B.r() * 0.2;
      if(!b.using && !b.reload){
        const w = bestWeapon(b, en ? dist : 30);
        if(w >= 0 && b.sel !== w + 1 && (en || !b.using)) api.select(b, w + 1);
        if(w < 0 && b.sel !== 0 && !B.healing) api.select(b, 0);
      }
      // heal when it's quiet
      B.healing = false;
      if(!en && M.t - B.alert > 3.5 && !b.reload){
        const need = (n)=> n.kind === 'cons' && ((I.CONS[n.c].sh && b.sh < I.CONS[n.c].shMax - 10) || (I.CONS[n.c].hp && b.hp < I.CONS[n.c].hpMax - 10));
        const k = b.slots.findIndex(n=> n && need(n));
        if(k >= 0){ B.healing = true; if(b.sel !== k + 1) api.select(b, k + 1); else if(!b.using) api.useItem(b); }
      }
      // reload when nothing's going on
      const it = api.curWeapon(b);
      if(it && !en && it.mag < I.WEAPONS[it.w].mag * 0.5) api.startReload(b);
      // ---- where to go
      B.goal = null;
      const next = st.next;
      const stormGoal = (api.inStorm(b.pos) || (next && Math.hypot(b.pos.x - next.cx, b.pos.z - next.cz) > next.r * 0.85 && M.t > 100)) ? (next ? { x: next.cx, z: next.cz } : { x: st.cx, z: st.cz }) : null;
      if(stormGoal && (!en || api.inStorm(b.pos))) B.goal = stormGoal;
      else if(!en){
        // loot: a chest or a better weapon nearby
        let lt = null, ld = 1e9;
        const wantWeapon = b.slots.filter(n=> n && n.kind === 'weapon').length < 2 || !anyWeapon(b);
        for(const c of M.chests){ if(c.open || c.sealed) continue; const d = c.pos.distanceTo(b.pos); if(d < 50 && d < ld && Math.abs(c.pos.y - b.pos.y) < 6){ ld = d; lt = { kind: 'chest', obj: c, pos: c.pos }; } }
        for(const p of M.pickups){
          if(p.vel || p.ignore) continue;
          const it2 = p.it, d = p.pos.distanceTo(b.pos);
          if(d > 32 || Math.abs(p.pos.y - b.pos.y) > 6) continue;
          const better = it2.kind === 'weapon' ? (wantWeapon || score(it2) > Math.min(...b.slots.map(n=> n && n.kind === 'weapon' ? score(n) : 99))) : it2.kind === 'cons' ? b.slots.indexOf(null) >= 0 : true;
          if(better && d * (it2.kind === 'weapon' ? 0.7 : 1) < ld){ ld = d; lt = { kind: 'item', obj: p, pos: p.pos }; }
        }
        if(lt){ B.goal = { x: lt.pos.x, z: lt.pos.z, loot: lt }; }
        else if(b.mats.wood + b.mats.brick < 60){
          // harvest the nearest tree
          let tr = null, td = 1e9;
          for(const o of M.objs.near(b.pos.x, b.pos.z)){ if(o.gone || o.kind !== 'tree') continue; const d = Math.hypot(o.x - b.pos.x, o.z - b.pos.z); if(d < td){ td = d; tr = o; } }
          if(tr && td < 24) B.goal = { x: tr.x, z: tr.z, tree: tr };
        }
        if(!B.goal){
          if(!B.wander || Math.hypot(B.wander.x - b.pos.x, B.wander.z - b.pos.z) < 4 || M.t > B.wander.until){
            const c = next || st; const a = B.r() * 6.28, rr = B.r() * Math.max(10, (c.r || 60) * 0.7);
            B.wander = { x: c.cx + Math.cos(a) * rr, z: c.cz + Math.sin(a) * rr, until: M.t + 20 };
          }
          B.goal = B.wander;
        }
      }
    }
    // ---- move + act
    let wx = 0, wz = 0, jump = false, speed = api.RUN;
    if(en){
      const it = api.curWeapon(b), def = it && I.WEAPONS[it.w];
      const want = def ? (it.w === 'pump' ? 4 : it.w === 'smg' ? 12 : it.w === 'sniper' ? 50 : 22) : 2;
      const tx = en.pos.x - b.pos.x, tz = en.pos.z - b.pos.z, td = Math.hypot(tx, tz) || 1;
      const ax = tx / td, az = tz / td;
      // face them (turn speed depends on skill)
      const yawT = Math.atan2(tx, tz), turn = (2.5 + B.skill * 5) * dt;
      b.yaw += clamp(angDiff(yawT, b.yaw), -turn, turn);
      const toward = td > want + 4 ? 1 : td < want - 4 ? -0.6 : 0;
      B.strafeT -= dt; if(B.strafeT <= 0){ B.strafeT = 0.6 + B.r() * 1.2; B.strafe = B.r() < 0.5 ? -1 : 1; if(B.r() < 0.18 + B.skill * 0.2) jump = true; }
      wx = ax * toward + az * B.strafe * 0.8; wz = az * toward - ax * B.strafe * 0.8;
      if(B.goal && api.inStorm(b.pos)){ const gx = B.goal.x - b.pos.x, gz = B.goal.z - b.pos.z, gd = Math.hypot(gx, gz) || 1; wx = gx / gd; wz = gz / gd; }
      // shoot
      B.react -= dt;
      if(visible && B.react <= 0 && def && !b.using){
        const e = eye(b), aimAt = en.pos.clone().add(new V3(0, B.r() < 0.12 + B.skill * 0.15 ? 1.85 : 1.25, 0));
        // aim error: worse when far, when they move, when it's a bad bot
        const err = (lerp(0.1, 0.03, B.skill) + (en.speed > 2 ? 0.025 : 0) + (td > 40 ? 0.02 : 0) + (M.t < 110 ? 0.03 : 0)) * B.lv.aim + (en.isBot ? 0 : B.lv.settle * Math.exp(-(B.aimT = (B.aimT || 0) + dt) / 1.1));
        const dir = aimAt.sub(e).normalize();
        b.pitch = Math.asin(clamp(dir.y, -1, 1));
        const facing = Math.abs(angDiff(yawT, b.yaw)) < 0.25;
        if(B.rest > 0) B.rest -= dt;
        else if(facing && td < def.range){
          const shot = api.spreadDir(dir, err, B.r);
          const fired = api.fire(b, e, shot);
          if(fired && def.auto){ B.burst += 1 / def.rate; if(B.burst > 0.4 + B.r() * 0.8){ B.burst = 0; B.rest = 0.3 + B.r() * 0.6 + (1 - B.skill) * 0.4; } }
          else if(fired) B.rest = 0.15 + (1 - B.skill) * 0.35;
          if(it.mag <= 0) api.startReload(b);
        }
      }
      if(!def && td < 3) api.swingPickaxe(b, eye(b), en.pos.clone().add(new V3(0, 1.2, 0)).sub(eye(b)).normalize());
    } else if(B.goal){
      const gx = B.goal.x - b.pos.x, gz = B.goal.z - b.pos.z, gd = Math.hypot(gx, gz);
      if(gd > 0.8){ wx = gx / gd; wz = gz / gd; }
      b.yaw += clamp(angDiff(Math.atan2(wx || 0.0001, wz || 0.0001), b.yaw), -6 * dt, 6 * dt);
      b.pitch = 0;
      // arrived at loot: open / pick up
      const lt = B.goal.loot;
      if(lt && gd < 1.8){
        wx = wz = 0;
        if(lt.kind === 'chest'){ B.openT += dt; if(B.openT > 0.5){ api.openChest(b, lt.obj); B.openT = 0; B.think = 0; } }
        else { const it = lt.obj.it; const full = b.slots.indexOf(null) < 0; if(full && it.kind === 'weapon'){ const w = b.slots.findIndex(n=> n && n.kind === 'weapon' && score(n) < score(it)); if(w >= 0){ api.select(b, w + 1); api.tryPickup(b, lt.obj, true); } else lt.obj.ignore = true; } else api.tryPickup(b, lt.obj, false); B.think = 0; }
      } else B.openT = 0;
      // harvesting a tree
      const tr = B.goal.tree;
      if(tr && gd < tr.r + 1.6){
        wx = wz = 0;
        if(b.sel !== 0) api.select(b, 0);
        const e = eye(b), dir = new V3(tr.x - b.pos.x, 0.2, tr.z - b.pos.z).normalize();
        b.yaw = Math.atan2(dir.x, dir.z);
        api.swingPickaxe(b, e, dir);
        if(tr.gone) B.think = 0;
      }
    }
    // ---- stuck? jump, then dig through or go round
    if(B.detour > 0){ B.detour -= dt; const a = B.detourDir; wx = Math.sin(a); wz = Math.cos(a); }
    const moving = Math.hypot(wx, wz) > 0.2;
    B.stuckClock = (B.stuckClock || 0) + dt;
    if(B.stuckClock > 0.8){
      const moved = Math.hypot(b.pos.x - B.last.x, b.pos.z - B.last.z);
      if(moving && moved < 0.8 * B.stuckClock){
        B.stuck++;
        jump = true;
        if(B.stuck >= 2){
          // something solid in the way: pickaxe it if it's a build, otherwise walk round it
          const e = eye(b), dir = new V3(Math.sin(b.yaw), -0.1, Math.cos(b.yaw)).normalize();
          const h = api.trace(e, dir, 3, b);
          if(h && h.piece && !en){ if(b.sel !== 0) api.select(b, 0); api.swingPickaxe(b, e, dir); }
          else { B.detour = 1 + B.r(); B.detourDir = b.yaw + (B.r() < 0.5 ? 1.6 : -1.6); }
        }
      } else B.stuck = 0;
      B.last.copy(b.pos); B.stuckClock = 0;
    }
    if(b.using) speed = 3;
    api.moveGround(b, dt, wx, wz, speed, jump);
  };
})();
