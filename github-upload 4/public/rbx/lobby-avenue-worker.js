// rbx/lobby-avenue-worker.js — makes the continent in the background (a Web Worker), so flying over it
// never waits for it: ground at every level of detail, trees and rocks, how deep the sea is, and the
// pictures for the map. lobby-avenue.js asks { id, k: what, … } and gets { id, … } back.
'use strict';
importScripts('lobby-avenue-gen.js' + (self.location.search || ''));
const G = self.NeoAvenueGen, floor = Math.floor, sqrt = Math.sqrt, min = Math.min, max = Math.max;
const NV = 33;                                             // corners along one side of a tile

// ---- the ground: one tile at level l (64 m × 2^l), 33 × 33 corners and a skirt that hides the seams
function node(l, i, k){
  const S = 64 * Math.pow(2, l), x0 = i * S, z0 = k * S, st = S / (NV - 1), W = NV + 2, H = new Float32Array(W * W), R = new Float32Array(W * W), info = [0, 0]; let lo = 1e9, hi = -1e9;
  for(let b = 0; b < W; b++) for(let a = 0; a < W; a++){ const h = G.elev(x0 + (a - 1) * st, z0 + (b - 1) * st, st, info), o = b * W + a; H[o] = h; R[o] = info[1]; if(h < lo) lo = h; if(h > hi) hi = h; }
  const N = NV * NV + NV * 4, pos = new Float32Array(N * 3), nrm = new Int8Array(N * 4), bio = new Uint8Array(N * 4), tile = l === 0 ? new Float32Array(NV * NV) : null, c = new Float64Array(4);
  // what kind of country: every eighth corner is plenty
  const B = new Float32Array(25 * 3); for(let q = 0; q < 25; q++){ const x = x0 + (q % 5) * S / 4, z = z0 + floor(q / 5) * S / 4; G.climate(x, z, max(0, G.coast(x, z, st)), c); B[q * 3] = c[0]; B[q * 3 + 1] = c[1]; B[q * 3 + 2] = c[2]; }
  let n = 0;
  for(let b = 0; b < NV; b++) for(let a = 0; a < NV; a++, n++){
    const o = (b + 1) * W + a + 1, h = H[o], dx = (H[o + 1] - H[o - 1]) / (2 * st), dz = (H[o + W] - H[o - W]) / (2 * st), il = 1 / sqrt(1 + dx * dx + dz * dz); if(tile) tile[n] = h;
    pos[n * 3] = a * st; pos[n * 3 + 1] = h; pos[n * 3 + 2] = b * st; nrm[n * 4] = -dx * il * 127; nrm[n * 4 + 1] = il * 127; nrm[n * 4 + 2] = -dz * il * 127;
    const u = (a & 7) / 8, v = (b & 7) / 8, q0 = (b >> 3) * 5 + (a >> 3), q1 = q0 + (a >> 3 < 4 ? 1 : 0), q2 = q0 + (b >> 3 < 4 ? 5 : 0), q3 = q2 + (q1 - q0);
    for(let w = 0; w < 3; w++) bio[n * 4 + w] = 255 * ((B[q0 * 3 + w] * (1 - u) + B[q1 * 3 + w] * u) * (1 - v) + (B[q2 * 3 + w] * (1 - u) + B[q3 * 3 + w] * u) * v); bio[n * 4 + 3] = 255 * R[o];
  }
  const drop = st * 1.3 + 1.5 + S * S * 4e-8;
  for(let e = 0; e < 4; e++) for(let a = 0; a < NV; a++, n++){
    const s = e === 0 ? a : e === 1 ? (NV - 1) * NV + a : e === 2 ? a * NV : a * NV + NV - 1; pos[n * 3] = pos[s * 3]; pos[n * 3 + 1] = pos[s * 3 + 1] - drop; pos[n * 3 + 2] = pos[s * 3 + 2]; for(let q = 0; q < 4; q++){ nrm[n * 4 + q] = nrm[s * 4 + q]; bio[n * 4 + q] = bio[s * 4 + q]; }
  }
  return { pos, nrm, bio, lo: lo - drop, hi, tile };
}
// ---- trees, rocks, bushes on one 128 m square
const decor = (i, k, d)=> ({ a: new Float32Array(G.decor(i, k, d).map((v, n)=> n % 6 === 0 ? v - i * G.DECOR : n % 6 === 2 ? v - k * G.DECOR : v)) });
// ---- the sea bed (and the beach): w × w heights, `step` metres apart, as 16-bit floats
const F = new Float32Array(1), I = new Int32Array(F.buffer);
function half(v){ F[0] = v; const x = I[0], s = x >> 16 & 0x8000, e = (x >> 23 & 255) - 112, m = x >> 13 & 0x3ff; return e <= 0 ? s : e > 30 ? s | 0x7bff : s | e << 10 | m; }
function depth(x, z, step, w){ const h = new Uint16Array(w * w); let n = 0; for(let b = 0; b < w; b++) for(let a = 0; a < w; a++) h[n++] = half(max(-300, min(60, G.elev(x + (a + 0.5) * step, z + (b + 0.5) * step, max(4, step * 0.5))))); return { h }; }
// ---- a picture for the map
function map(x, z, step, w, h){ const d = new Uint8ClampedArray(w * h * 4), o = [0, 0, 0]; let n = 0; for(let b = 0; b < h; b++) for(let a = 0; a < w; a++){ G.mapColor(x + (a + 0.5) * step, z + (b + 0.5) * step, step, o); d[n++] = o[0]; d[n++] = o[1]; d[n++] = o[2]; d[n++] = 255; } return { d }; }

self.onmessage = (e)=>{
  const m = e.data; if(m.k === 'grow'){ G.grow(m.n); return; }   // (a game was published: more land)
  if(m.k === 'raise'){ G.raise(m.s, m.b); return; }              // (somebody bought a continent, made it bigger, or joined it to another)
  if(m.k === 'extend'){ G.extend(m.s, m.b); return; } if(m.k === 'link'){ G.link(m.s, m.to); return; }
  let r; try{ r = m.k === 'node' ? node(m.l, m.i, m.j) : m.k === 'decor' ? decor(m.i, m.j, m.d) : m.k === 'depth' ? depth(m.x, m.z, m.s, m.w) : m.k === 'map' ? map(m.x, m.z, m.s, m.w, m.h) : {}; }catch(err){ r = { error: String(err && err.message) }; }
  r.id = m.id; r.g = G.RISEN.length; const t = []; for(const q in r) if(r[q] && r[q].buffer) t.push(r[q].buffer); self.postMessage(r, t);
};
self.postMessage({ ready: true });
