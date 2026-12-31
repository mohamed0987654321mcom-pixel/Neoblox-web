// vehicles.js — the planes and cars of Lobby Avenue, as the server sees them: which ones exist, how
// fast each can go, and where on the continent they can be. What a player's game says about its own
// vehicle goes through cleanVehicle before anyone else hears about it.
'use strict';
const MACH = 340.3;                       // metres a second at Mach 1 (sea level; the HUD uses the same)
const Y_LO = -50, Y_HI = 65000;
let HALF = 4600000;                       // how far out the world goes (it grows with the continent: setEdge)
function setEdge(m){ if(Number.isFinite(m)) HALF = Math.max(HALF, m); }
const VEHICLES = {
  // planes: how many Mach
  p1:     { k: 'plane', mach: 0.35 },     // NeoCruiser P-1
  nb200:  { k: 'plane', mach: 0.95 },     // SkyLiner NB-200
  x9:     { k: 'plane', mach: 2.0 },      // AeroPulse X-9
  m2:     { k: 'plane', mach: 2.6 },      // ApexDart M-2
  m30:    { k: 'plane', mach: 30.5 },     // HyperNova M-30
  rift:   { k: 'plane', mach: 4.5 },      // RiftStrider V-8 (through a rift it's quicker: cleanRift)
  // cars: metres a second
  gt:     { k: 'car', spd: 115 },         // VoltApex GT
  spyder: { k: 'car', spd: 75 },          // SolCoast Spyder
  suv:    { k: 'car', spd: 65 },          // TerraRidge 4x4
  // NeoNitro's race cars, on its circuit on the continent
  'nn-lexus': { k: 'car', spd: 105 }, 'nn-gt4': { k: 'car', spd: 118 }, 'nn-f40': { k: 'car', spd: 115 }, 'nn-svj': { k: 'car', spd: 124 }, 'nn-mclaren': { k: 'car', spd: 130 },
};
const clamp = (v, a, b)=> v < a ? a : v > b ? b : v;
const round = (v, k)=> Math.round(v * k) / k;
const angle = (v)=> round(Math.atan2(Math.sin(v), Math.cos(v)), 10000);

// → a clean { k, id, x, y, z, rx, ry, rz, spd, mach, ab, smk, lt }, or null when it isn't one of ours
function cleanVehicle(v){
  if(!v || typeof v !== 'object' || Array.isArray(v) || typeof v.id !== 'string' || !Object.prototype.hasOwnProperty.call(VEHICLES, v.id)) return null;
  const V = VEHICLES[v.id]; if(v.k !== V.k) return null;
  for(const q of ['x', 'y', 'z', 'rx', 'ry', 'rz']) if(typeof v[q] !== 'number' || !Number.isFinite(v[q])) return null;
  const n = (q)=> typeof v[q] === 'number' && Number.isFinite(v[q]) ? v[q] : 0, plane = V.k === 'plane', top = plane ? V.mach * MACH : V.spd;
  // (a car can back up; a plane only goes forwards. The Mach number can't say more than the speed does)
  const spd = clamp(n('spd'), plane ? 0 : -25, top), mach = plane ? clamp(n('mach'), 0, V.mach) : 0;
  return {
    k: V.k, id: v.id, x: round(clamp(v.x, -HALF, HALF), 100), y: round(clamp(v.y, Y_LO, Y_HI), 100), z: round(clamp(v.z, -HALF, HALF), 100),
    rx: angle(v.rx), ry: angle(v.ry), rz: angle(v.rz), spd: round(spd, 100), mach: round(mach, 100),
    ab: round(clamp(typeof v.ab === 'boolean' ? +v.ab : n('ab'), 0, 1), 100), smk: v.smk ? 1 : 0, lt: v.lt ? 1 : 0,
  };
}
// A rift a RiftStrider tears open ('open', in front of it as it takes off) or comes out of ('arrive', in the sky over
// where it's going), for everyone else in the lobby to see. veh: what the server knows about the player's own vehicle.
// → { phase, x, y, z, ry }, or null: only somebody in a RiftStrider can, and only near it.
const RIFT_NEAR = 6000, RIFT_TOP = 12000;
function cleanRift(m, veh){
  if(!m || (m.phase !== 'open' && m.phase !== 'arrive') || !veh || veh.id !== 'rift') return null;
  for(const q of ['x', 'y', 'z']) if(typeof m[q] !== 'number' || !Number.isFinite(m[q])) return null;
  const x = round(clamp(m.x, -HALF, HALF), 10), y = round(clamp(m.y, 0, RIFT_TOP), 10), z = round(clamp(m.z, -HALF, HALF), 10);
  if(Math.hypot(x - veh.x, z - veh.z) > RIFT_NEAR) return null;
  return { phase: m.phase, x, y, z, ry: veh.ry };
}
module.exports = { cleanVehicle, cleanRift, setEdge, VEHICLES, MACH };
