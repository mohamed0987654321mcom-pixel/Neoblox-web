// rbx/animpacks.js — animation packs (like Roblox's): each one changes how your avatar idles,
// walks, jumps and falls. Bought in the Avatar Shop (kind 'anim', see accounts.js) and worn from
// the Avatar page; everyone else sees the pack you wear (the server checks you own it).
// animateAvatar() in index.html calls NeoAnimPacks.pose() when rig.animPack is set; the pose
// goes onto the box rig, and syncSkinPose() copies it onto skins, uploads and UGC bodies.
//
// Conventions on the rig: rig.leftArm / rig.leftLeg sit on the rig's -X side. rotation.x < 0
// swings a limb forward/up, > 0 back. "out" lifts an arm/leg sideways away from the body.
'use strict';
(function(){
  const AP = window.NeoAnimPacks = {};
  const S = Math.sin, abs = Math.abs, min = Math.min;
  const step = (v, n)=> Math.round(v * n) / n; // the robot's jerky moves

  // a little helper the packs pose through, one per frame
  function poser(rig){
    return {
      b: 0, l: 0,
      h(x, y, z){ rig.headPivot.rotation.set(x || 0, y || 0, z || 0); },
      la(x, out, y){ rig.leftArm.rotation.set(x || 0, y || 0, -(out || 0)); },
      ra(x, out, y){ rig.rightArm.rotation.set(x || 0, -(y || 0), out || 0); },
      ll(x, out){ rig.leftLeg.rotation.set(x || 0, 0, -(out || 0)); },
      rl(x, out){ rig.rightLeg.rotation.set(x || 0, 0, out || 0); },
      bob(v){ this.b = v; },     // torso up/down
      lift(v){ this.l = v; },    // the whole body off the ground (levitation)
    };
  }

  const PACKS = {
    anim_toy: { name:'Toy', emoji:'🧸',
      idle(p, t){ const b = S(t*2.2); p.la(0, 0.35 + b*0.05); p.ra(0, 0.35 - b*0.05); p.h(0, 0, b*0.08); p.bob(abs(b)*0.02); },
      walk(p, t, s){ const w = t*10; p.la(S(w)*0.35*s, 0.45); p.ra(-S(w)*0.35*s, 0.45); p.ll(0, 0.1 + S(w)*0.18*s); p.rl(0, 0.1 - S(w)*0.18*s); p.h(0, 0, S(w)*0.18); p.bob(abs(S(w))*0.09*s); },
      jump(p){ p.la(-0.3, 1.0); p.ra(-0.3, 1.0); p.ll(0, 0.45); p.rl(0, 0.45); p.h(-0.1); },
    },
    anim_zombie: { name:'Zombie', emoji:'🧟',
      idle(p, t){ p.la(-1.45 + S(t*1.3)*0.06, 0.05); p.ra(-1.5 + S(t*1.3 + 1)*0.06, -0.02); p.h(0.2, S(t*0.7)*0.15, 0.25); p.bob(-0.03); },
      walk(p, t, s){ const w = t*4.5; p.la(-1.45 + S(w)*0.12, 0.05); p.ra(-1.5 - S(w)*0.12, 0); p.ll(-S(w)*0.45*s, 0.05); p.rl(S(w)*0.45*s, 0.05); p.h(0.2, 0, 0.25 + S(w)*0.12); p.bob(abs(S(w))*0.04*s - 0.03); },
      jump(p){ p.la(-2.2, 0.2); p.ra(-2.2, 0.2); p.ll(-0.4); p.rl(0.2); p.h(-0.1, 0, 0.25); },
    },
    anim_cartoony: { name:'Cartoony', emoji:'🤪',
      idle(p, t){ const b = S(t*2.6); p.la(b*0.15, 0.2 + abs(b)*0.15); p.ra(-b*0.15, 0.2 + abs(b)*0.15); p.h(b*0.06, 0, -b*0.06); p.bob(abs(b)*0.04); },
      walk(p, t, s){ const w = t*11*min(1, 0.5 + s); p.la(S(w)*1.35*s, 0.2); p.ra(-S(w)*1.35*s, 0.2); p.ll(-S(w)*1.2*s); p.rl(S(w)*1.2*s); p.h(0.05, 0, S(w)*0.1); p.bob(abs(S(w))*0.12*s); },
      jump(p){ p.la(-2.9, 0.5); p.ra(-2.9, 0.5); p.ll(-1.1); p.rl(0.6); p.h(-0.2); },
      fall(p, t){ const f = S(t*18)*0.4; p.la(-2.6 + f, 0.8); p.ra(-2.6 - f, 0.8); p.ll(-0.4 + f); p.rl(-0.4 - f); },  // flailing
    },
    anim_robot: { name:'Robot', emoji:'🤖',
      idle(p, t){ p.la(0, 0.05); p.ra(0, 0.05); p.h(0, step(S(t*0.8), 2)*0.5); },  // head turns in steps
      walk(p, t, s){ const v = step(S(t*8), 2); p.la(-0.35 + v*0.55*s, 0.08); p.ra(-0.35 - v*0.55*s, 0.08); p.ll(-v*0.6*s); p.rl(v*0.6*s); p.bob(abs(v)*0.03*s); },
      jump(p){ p.la(-1.57, 0); p.ra(-1.57, 0); },
      fall(p){ p.la(0, 1.57); p.ra(0, 1.57); },  // arms straight out
    },
    anim_stylish: { name:'Stylish', emoji:'😎',
      idle(p, t){ const b = S(t*1.4); p.la(0.1, 0.55); p.ra(-0.05 + b*0.04, 0.1); p.ll(0, 0.06); p.rl(0, -0.04); p.h(-0.05, 0.25, 0.12); p.bob(b*0.012); },  // hand on hip
      walk(p, t, s){ const w = t*8.5*min(1, 0.5 + s); p.la(S(w)*0.55*s, 0.12 + abs(S(w))*0.08); p.ra(-S(w)*0.55*s, 0.12 + abs(S(w))*0.08); p.ll(-S(w)*0.7*s); p.rl(S(w)*0.7*s); p.h(-0.05, S(w)*0.1, S(w)*0.08); p.bob(abs(S(w))*0.05*s); },
      jump(p){ p.la(-2.6, 0.3); p.ra(0.3, 0.7); p.ll(-0.7); p.rl(0.15); p.h(-0.2); },
    },
    anim_ninja: { name:'Ninja', emoji:'🥷',
      idle(p, t){ const b = S(t*1.6); p.la(-0.55, 0.25); p.ra(0.35, 0.35); p.ll(-0.25, 0.12); p.rl(0.2, 0.12); p.h(0.15 + b*0.03); p.bob(-0.06 + b*0.012); },
      walk(p, t, s){ const w = t*13*min(1, 0.5 + s); p.la(1.3 + S(w)*0.2, 0.18); p.ra(1.3 - S(w)*0.2, 0.18); p.ll(-S(w)*1.15*s); p.rl(S(w)*1.15*s); p.h(0.2); p.bob(abs(S(w))*0.07*s - 0.04); },  // arms swept back
      jump(p){ p.la(1.4, 0.35); p.ra(1.4, 0.35); p.ll(-1.3); p.rl(-0.4); p.h(0.2); },
      fall(p){ p.la(-0.3, 1.2); p.ra(-0.3, 1.2); p.ll(-0.6, 0.15); p.rl(0.35, 0.15); p.h(0.1); },
    },
    anim_superhero: { name:'Superhero', emoji:'🦸',
      idle(p, t){ const b = S(t*1.2); p.la(0.15, 0.55); p.ra(0.15, 0.55); p.ll(0, 0.12); p.rl(0, 0.12); p.h(-0.12 + b*0.02); p.bob(b*0.01); },  // fists on hips, chin up
      walk(p, t, s){ const w = t*9*min(1, 0.5 + s); p.la(S(w)*1.0*s, 0.1); p.ra(-S(w)*1.0*s, 0.1); p.ll(-S(w)*1.0*s); p.rl(S(w)*1.0*s); p.h(-0.1); p.bob(abs(S(w))*0.05*s); },
      jump(p){ p.la(-3.05, 0.05); p.ra(0.1, 0.3); p.rl(0.35); p.h(-0.25); },  // one fist up — flying
      fall(p){ p.la(-0.5, 1.3); p.ra(-0.5, 1.3); p.ll(-0.2, 0.25); p.rl(0.2, 0.25); },
    },
    anim_levitation: { name:'Levitation', emoji:'🧘',
      idle(p, t){ const b = S(t*1.8); p.la(0.15, 0.45 + b*0.05); p.ra(0.15, 0.45 + b*0.05); p.ll(0.15, 0.03); p.rl(0.25, 0.03); p.h(0.05); p.lift(0.35 + b*0.07); },
      walk(p, t, s){ const b = S(t*2.2); p.la(0.5, 0.35); p.ra(0.5, 0.35); p.ll(0.45*s + 0.1); p.rl(0.55*s + 0.1); p.h(-0.05); p.lift(0.38 + b*0.05); },
      jump(p){ p.la(-0.6, 0.9); p.ra(-0.6, 0.9); p.ll(0.2); p.rl(0.3); p.lift(0.3); },
    },
  };
  AP.packs = PACKS;
  AP.has = (id)=> !!PACKS[id];
  AP.info = (id)=> PACKS[id] ? { id, name: PACKS[id].name, emoji: PACKS[id].emoji } : null;

  // Raise the limbs and head with the torso (levitation); 0 puts them back.
  const LIFTED = ['leftLeg', 'rightLeg', 'leftArm', 'rightArm', 'headPivot'];
  AP.lift = function(rig, l){
    if(!rig._liftBase){
      if(!l) return;
      rig._liftBase = {}; LIFTED.forEach(k=>{ if(rig[k]) rig._liftBase[k] = rig[k].position.y; });
    }
    LIFTED.forEach(k=>{ if(rig[k] && rig._liftBase[k] !== undefined) rig[k].position.y = rig._liftBase[k] + (l || 0); });
  };

  // Pose rig for this frame with its pack; false when it has no (known) pack.
  AP.pose = function(rig, t, speed, jumping, falling){
    const pk = PACKS[rig && rig.animPack];
    if(!pk || !rig.torso || !rig.leftArm) return false;
    ['headPivot', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'].forEach(k=>{ if(rig[k]) rig[k].rotation.set(0, 0, 0); });
    const p = poser(rig);
    if(jumping) ((falling && pk.fall) || pk.jump)(p, t);
    else if(speed > 0.02) pk.walk(p, t, min(1, speed));
    else pk.idle(p, t);
    AP.lift(rig, p.l);
    const R = typeof RIG !== 'undefined' ? RIG : { legH: 0.8, torsoH: 0.8 };
    rig.torso.position.y = R.legH + R.torsoH/2 + p.b + p.l;
    return true;
  };
})();
