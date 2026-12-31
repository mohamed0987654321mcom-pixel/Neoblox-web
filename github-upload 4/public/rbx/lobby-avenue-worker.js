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
  const y = biome(l, x0, z0, S, st, N); return Object.assign({ pos, nrm, bio, lo: lo - drop, hi, tile }, y);
}
// inside a country that's a biome of its own (or by its border): what the ground is made of there, for every corner. y0: how much of
// it there is, glowing cracks, neon lines, snow; y1: the ground's colour, wet; y2: the rock's colour; y3: what glows, a river of it
function biome(l, x0, z0, S, st, N){
  if(!G.BIOMES_UP.length) return null; let any = false; const C = [], W = new Float32Array(81), at = (k)=> Math.max(0, Math.min(8, k)); for(let q = 0; q < 81; q++){ const x = x0 + (q % 9) * S / 8, z = z0 + floor(q / 9) * S / 8, B = G.bioAt(x, z); C.push(B ? B.b : null); W[q] = B ? B.w : 0; if(B && B.w > 0) any = true; } if(!any) return null;
  // (a corner that's just outside takes its neighbour's colours, so nothing fades to black)
  const near = (a, b)=>{ let m = null, bd = 99; for(let q = 0; q < 81; q++) if(C[q] && W[q] > 0){ const d = Math.abs(q % 9 - a) + Math.abs(floor(q / 9) - b); if(d < bd){ bd = d; m = C[q]; } } return m; }, D = C.map((c, q)=> c && W[q] > 0 ? c : near(q % 9, floor(q / 9)));
  const y0 = new Uint8Array(N * 4), y1 = new Uint8Array(N * 4), y2 = new Uint8Array(N * 4), y3 = new Uint8Array(N * 4); let n = 0; const put = (o, a, b)=>{ const u = a / 4, v = b / 4, i = min(7, floor(u)), k = min(7, floor(v)), fu = u - i, fv = v - k, q = k * 9 + i, c = D[q + (fu > 0.5 ? 1 : 0) + (fv > 0.5 ? 9 : 0)], w = (W[q] * (1 - fu) + W[q + 1] * fu) * (1 - fv) + (W[q + 9] * (1 - fu) + W[q + 10] * fu) * fv, f = c.sty.fx; y0[o] = w * 255; y0[o + 1] = f[0] * 255; y0[o + 2] = f[1] * 255; y0[o + 3] = f[2] * 255; for(let e = 0; e < 3; e++){ y1[o + e] = c.col[0][e]; y2[o + e] = c.col[1][e]; y3[o + e] = c.col[2][e]; } y1[o + 3] = f[3] * 255; if(w > 0.02 && l < 8) y3[o + 3] = 255 * G.glowRiver(c.style, x0 + a * st, z0 + b * st); };
  for(let b = 0; b < NV; b++) for(let a = 0; a < NV; a++, n++) put(n * 4, a, b); for(let e = 0; e < 4; e++) for(let a = 0; a < NV; a++, n++){ const s = (e === 0 ? a : e === 1 ? (NV - 1) * NV + a : e === 2 ? a * NV : a * NV + NV - 1) * 4, o = n * 4; for(const y of [y0, y1, y2, y3]) for(let q = 0; q < 4; q++) y[o + q] = y[s + q]; } return { y0, y1, y2, y3 };
}
// ---- trees, rocks, bushes on one 128 m square
const decor = (i, k, d)=> ({ a: new Float32Array(G.decor(i, k, d).map((v, n)=> n % 6 === 0 ? v - i * G.DECOR : n % 6 === 2 ? v - k * G.DECOR : v)) });
// ---- the big things that only grow in a biome of their own: one 512 m square, and the sky islands in it
const props = (i, k, d)=> ({ a: new Float32Array(G.props(i, k, d).map((v, n)=> n % 6 === 0 ? v - i * G.PROPSQ : n % 6 === 2 ? v - k * G.PROPSQ : v)), s: G.isles(i, k) });
// ---- the sea bed (and the beach): w × w heights, `step` metres apart, as 16-bit floats
const F = new Float32Array(1), I = new Int32Array(F.buffer);
function half(v){ F[0] = v; const x = I[0], s = x >> 16 & 0x8000, e = (x >> 23 & 255) - 112, m = x >> 13 & 0x3ff; return e <= 0 ? s : e > 30 ? s | 0x7bff : s | e << 10 | m; }
function depth(x, z, step, w){ const h = new Uint16Array(w * w); let n = 0; for(let b = 0; b < w; b++) for(let a = 0; a < w; a++) h[n++] = half(max(-300, min(60, G.elev(x + (a + 0.5) * step, z + (b + 0.5) * step, max(4, step * 0.5))))); return { h }; }
// ---- a picture for the map
function map(x, z, step, w, h){ const d = new Uint8ClampedArray(w * h * 4), o = [0, 0, 0]; let n = 0; for(let b = 0; b < h; b++) for(let a = 0; a < w; a++){ G.mapColor(x + (a + 0.5) * step, z + (b + 0.5) * step, step, o); d[n++] = o[0]; d[n++] = o[1]; d[n++] = o[2]; d[n++] = 255; } return { d }; }

let biomeV = 0;
self.onmessage = (e)=>{
  const m = e.data; if(m.k === 'grow'){ G.grow(m.n); return; }   // (a game was published: more land)
  if(m.k === 'raise'){ G.raise(m.s, m.b); return; }              // (somebody bought a continent, made it bigger, or joined it to another)
  if(m.k === 'extend'){ G.extend(m.s, m.b); return; } if(m.k === 'link'){ G.link(m.s, m.to); return; }
  if(m.t === 'set_country_biomes'){ G.setCountryBiomes(m.list); biomeV = m.v || 0; return; }   // (a country became a biome, or stopped being one)
  let r; try{ r = m.k === 'node' ? node(m.l, m.i, m.j) : m.k === 'decor' ? decor(m.i, m.j, m.d) : m.k === 'depth' ? depth(m.x, m.z, m.s, m.w) : m.k === 'map' ? map(m.x, m.z, m.s, m.w, m.h) : m.k === 'props' ? props(m.i, m.j, m.d) : {}; }catch(err){ r = { error: String(err && err.message) }; }
  r.id = m.id; r.g = G.RISEN.length; r.v = biomeV; const t = []; for(const q in r) if(r[q] && r[q].buffer) t.push(r[q].buffer); self.postMessage(r, t);
};
self.postMessage({ ready: true });
