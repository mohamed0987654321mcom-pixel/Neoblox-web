// rbx/tb-bg-worker.js — makes THUNDER BATTLEGROUNDS' world in the background (a Web Worker), so the
// game never waits for it: ground meshes at every level of detail, trees, rocks, grass, buildings,
// map pictures, and the ground's textures. Asked by tb-bg-terrain.js: { id, k: what, … } → { id, … }.
'use strict';
importScripts('tb-bg-gen.js' + (self.location.search || ''));
const G = self.TBGen, floor = Math.floor, sqrt = Math.sqrt, max = Math.max, min = Math.min, abs = Math.abs;
const NV = 33;                                           // corners along one side of a ground tile

// ------------------------------------------------------------------ the ground: one tile at level l (64 m × 2^l), 33 × 33 corners + a skirt that hides the seams
function node(l, i, k){
  const S = 64 * Math.pow(2, l), x0 = i * S, z0 = k * S, st = S / (NV - 1), W = NV + 2, H = new Float32Array(W * W);
  const tile = l === 0 ? new Float32Array(NV * NV) : null; let lo = 1e9, hi = -1e9;
  for(let b = 0; b < W; b++) for(let a = 0; a < W; a++){ const h = G.elev(x0 + (a - 1) * st, z0 + (b - 1) * st, st); H[b * W + a] = h; if(h < lo) lo = h; if(h > hi) hi = h; }
  const N = NV * NV + NV * 4, pos = new Float32Array(N * 3), nrm = new Int8Array(N * 4), w0 = new Uint8Array(N * 4), w1 = new Uint8Array(N * 4), rd = new Float32Array(N * 3), mm = new Float64Array(5), w = new Float64Array(8);
  // (how much of a desert it is: its rock is red. Every eighth corner is plenty)
  const dz_ = new Float32Array(25); for(let q = 0; q < 25; q++){ G.macroRaw(x0 + (q % 5) * S / 4, z0 + floor(q / 5) * S / 4, mm); dz_[q] = mm[2]; }
  let sBase = null, n = 0;
  for(let b = 0; b < NV; b++) for(let a = 0; a < NV; a++, n++){
    const c = (b + 1) * W + a + 1, h = H[c], dx = (H[c + 1] - H[c - 1]) / (2 * st), dz = (H[c + W] - H[c - W]) / (2 * st), il = 1 / sqrt(1 + dx * dx + dz * dz), x = x0 + a * st, z = z0 + b * st;
    if(tile) tile[n] = h;
    pos[n * 3] = a * st; pos[n * 3 + 1] = h; pos[n * 3 + 2] = b * st;
    nrm[n * 4] = -dx * il * 127; nrm[n * 4 + 1] = il * 127; nrm[n * 4 + 2] = -dz * il * 127;
    G.ground(x, z, h, il, st, w);
    for(let q = 0; q < 4; q++){ w0[n * 4 + q] = w[q] * 255 + 0.5; w1[n * 4 + q] = w[q + 4] * 255 + 0.5; }
    rd[n * 3] = 900; if(st <= 32){ const r = G.road(x, z); if(r){ rd[n * 3] = r[0]; if(sBase === null) sBase = floor(r[2] / 1024) * 1024; rd[n * 3 + 1] = r[2] - sBase; } } rd[n * 3 + 2] = dz_[(b >> 3) * 5 + (a >> 3)] * (1 - (a & 7) / 8) * (1 - (b & 7) / 8) + dz_[(b >> 3) * 5 + min(4, (a >> 3) + 1)] * (a & 7) / 8 * (1 - (b & 7) / 8) + dz_[min(4, (b >> 3) + 1) * 5 + (a >> 3)] * (1 - (a & 7) / 8) * (b & 7) / 8 + dz_[min(4, (b >> 3) + 1) * 5 + min(4, (a >> 3) + 1)] * (a & 7) / 8 * (b & 7) / 8;
  }
  // the skirt: the border again, lower down
  const drop = st * 1.2 + 1.5;
  for(let e = 0; e < 4; e++) for(let a = 0; a < NV; a++, n++){
    const s = e === 0 ? a : e === 1 ? (NV - 1) * NV + a : e === 2 ? a * NV : a * NV + NV - 1;
    pos[n * 3] = pos[s * 3]; pos[n * 3 + 1] = pos[s * 3 + 1] - drop; pos[n * 3 + 2] = pos[s * 3 + 2];
    for(let q = 0; q < 4; q++){ nrm[n * 4 + q] = nrm[s * 4 + q]; w0[n * 4 + q] = w0[s * 4 + q]; w1[n * 4 + q] = w1[s * 4 + q]; } for(let q = 0; q < 3; q++) rd[n * 3 + q] = rd[s * 3 + q];
  }
  return { pos, nrm, w0, w1, rd, lo: lo - drop, hi, tile };
}
// ------------------------------------------------------------------ grass: tufts on one 32 m square (x, y, z from its corner; size, turn, shade)
function grass(i, k, dens){
  const S = 32, x0 = i * S, z0 = k * S, r = G.rng(G.hash(i, k, 200)), w = new Float64Array(8), n = Math.round(S * S * dens), out = new Float32Array(n * 6); let c = 0;
  if(G.cityMask(x0 + 16, z0 + 16) < 0.2) for(let a = 0; a < n; a++){
    const u = r() * S, v = r() * S, s = r(), t = r(), sh = r(), p = r(), x = x0 + u, z = z0 + v, h = G.height(x, z); if(h < 1.4) continue;
    const ny = G.normalY(x, z); if(ny < 0.8) continue; G.ground(x, z, h, ny, 2, w);
    if(p > (w[0] * 1.25 + w[1] * 0.55 - w[4] * 2 - w[7] * 1.5) * (0.6 + 0.6 * (G.noise(x, z, 17, 201) * 0.5 + 0.5))) continue;
    out[c++] = u; out[c++] = h - 0.05; out[c++] = v; out[c++] = 0.55 + s * 0.75; out[c++] = t * 6.283; out[c++] = sh;
  }
  return { a: out.slice(0, c), n: c / 6 };
}
// ------------------------------------------------------------------ buildings on one 1,024 m square of city: x, y, z, w, h, d, style, seed
function buildings(i, k){
  const S = 1024, out = [], x0 = i * S, z0 = k * S; let hi = 0;
  for(let a = 0; a < 8; a++) for(let b = 0; b < 8; b++) for(const q of G.block(i * 8 + a, k * 8 + b).b){ out.push(q.x - x0, q.y - 2, q.z - z0, q.w, q.h + 2, q.d, q.s, q.c); hi = max(hi, q.y + q.h); }
  return { a: new Float32Array(out), n: out.length / 8, hi };
}
// ------------------------------------------------------------------ a picture for the maps: w × w pixels, `step` metres each, from (x, z)
function map(x, z, step, w){
  const d = new Uint8ClampedArray(w * w * 4), o = [0, 0, 0]; let n = 0;
  for(let b = 0; b < w; b++) for(let a = 0; a < w; a++){ G.mapColor(x + (a + 0.5) * step, z + (b + 0.5) * step, step, o); d[n++] = o[0]; d[n++] = o[1]; d[n++] = o[2]; d[n++] = 255; }
  return { d };
}

// ------------------------------------------------------------------ the ground's materials: 8 layers, each colour + height, and bumps + roughness + shade
// All worked out here from noise that wraps round, so they repeat without a seam — nothing to download.
function hsh(x, y, s){ let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function tn(x, y, p, s){ const ix = floor(x), iy = floor(y), fx = x - ix, fy = y - iy, w = (v)=> ((v % p) + p) % p, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), a = hsh(w(ix), w(iy), s), b = hsh(w(ix + 1), w(iy), s), c = hsh(w(ix), w(iy + 1), s), d = hsh(w(ix + 1), w(iy + 1), s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
function fb(x, y, p, s, o){ let t = 0, a = 0.5, n = 0; for(let q = 0; q < o; q++){ t += tn(x, y, p, s + q) * a; n += a; a *= 0.52; x *= 2; y *= 2; p *= 2; } return t / n; }
// cells (stones, cracks): the distance to the nearest and second nearest point, and which cell
const wo = [0, 0, 0];
function cells(x, y, p, s){ const ix = floor(x), iy = floor(y); let a = 9, b = 9, id = 0; for(let j = -1; j <= 1; j++) for(let i = -1; i <= 1; i++){ const cx = ix + i, cy = iy + j, wx = ((cx % p) + p) % p, wy = ((cy % p) + p) % p, dx = cx + hsh(wx, wy, s) - x, dy = cy + hsh(wx, wy, s + 1) - y, d = dx * dx + dy * dy; if(d < a){ b = a; a = d; id = hsh(wx, wy, s + 2); } else if(d < b) b = d; } wo[0] = sqrt(a); wo[1] = sqrt(b); wo[2] = id; return wo; }
const mix = (a, b, t)=> a + (b - a) * t, sat = (v)=> v < 0 ? 0 : v > 1 ? 1 : v, sst = (a, b, v)=>{ const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };
function textures(S){
  const L = 8, alb = new Uint8Array(S * S * 4 * L), nr = new Uint8Array(S * S * 4 * L), h = new Float32Array(S * S), c = new Float32Array(S * S * 3), ro = new Float32Array(S * S);
  // blades of grass: short strokes, drawn once into a height picture that wraps
  const strokes = (n, len, seed, bend)=>{ const H = new Float32Array(S * S); for(let q = 0; q < n; q++){ let x = hsh(q, 1, seed) * S, y = hsh(q, 2, seed) * S; const a = (hsh(q, 3, seed) - 0.5) * 6.28, v = 0.35 + hsh(q, 4, seed) * 0.65; let dx = Math.cos(a), dy = Math.sin(a); const m = len * (0.5 + hsh(q, 5, seed)) * S / 512, cu = (hsh(q, 6, seed) - 0.5) * bend; for(let t = 0; t < m; t++){ const k = v * (0.45 + 0.55 * t / m), X = ((x | 0) % S + S) % S, Y = ((y | 0) % S + S) % S, o = Y * S + X; if(k > H[o]) H[o] = k; const o2 = Y * S + (X + 1) % S; if(k * 0.8 > H[o2]) H[o2] = k * 0.8; x += dx; y += dy; const nx = dx - dy * cu; dy += dx * cu; dx = nx; } } return H; };
  const bl = strokes(S * S / 42, 26, 7, 0.05), nd = strokes(S * S / 60, 15, 9, 0.01);
  for(let l = 0; l < L; l++){
    let bump = 1;
    for(let j = 0, o = 0; j < S; j++) for(let i = 0; i < S; i++, o++){
      const u = i / S, v = j / S; let H = 0, r = 0, g = 0, b = 0, R = 0.9;
      if(l === 0){ // grass
        const n = fb(u * 6, v * 6, 6, 11, 5), q = bl[o]; H = q * 0.75 + n * 0.25; const k = 0.35 + q * 0.75, y = sst(0.55, 0.9, fb(u * 3, v * 3, 3, 15, 4)); r = mix(0.17, 0.31, y) * k; g = mix(0.29, 0.345, y) * k; b = mix(0.085, 0.125, y) * k; R = 0.86; bump = 3.2;
      } else if(l === 1){ // forest floor: needles, twigs, moss
        const n = fb(u * 8, v * 8, 8, 21, 5), q = nd[o], mo = sst(0.40, 0.60, fb(u * 4, v * 4, 4, 25, 5)); H = q * 0.55 + n * 0.45; const k = 0.42 + q * 0.62; r = mix(0.29, 0.155, mo) * k; g = mix(0.225, 0.265, mo) * k; b = mix(0.13, 0.08, mo) * k; R = 0.92; bump = 2.8;
      } else if(l === 2){ // rock: layers and cracks
        const wx = fb(u * 3, v * 3, 3, 31, 5) - 0.5, wy = fb(u * 3, v * 3, 3, 36, 5) - 0.5, n = fb(u * 6 + wx * 2, v * 6 + wy * 2, 6, 32, 6), a = 1 - abs(tn(u * 4 + wx * 3, v * 4 + wy * 3, 4, 44) * 2 - 1), b9 = 1 - abs(tn(u * 9 + wy * 4, v * 9 + wx * 4, 9, 45) * 2 - 1), cr = 1 - max(sst(0.90, 1, a), sst(0.93, 1, b9) * 0.75), st = 0.5 + 0.5 * Math.sin((v * 7 + wy * 3.4 + wx * 1.2) * 6.283), ch = cells(u * 5 + wx * 2, v * 5 + wy * 2, 5, 33); H = n * 0.52 + cr * 0.24 + st * 0.16 + (0.5 - abs(ch[2] - 0.5)) * 0.16; const k = (0.40 + n * 0.66) * (0.60 + cr * 0.40) * (0.90 + st * 0.12) * (0.95 + ch[2] * 0.1); r = 0.47 * k; g = 0.445 * k; b = 0.41 * k; R = 0.80 - n * 0.12; bump = 5;
      } else if(l === 3){ // sand: ripples
        const n = fb(u * 4, v * 4, 4, 41, 4), rp = 0.5 + 0.5 * Math.sin((v * 14 + n * 3.2) * 6.283), gr = tn(u * S / 2, v * S / 2, S / 2, 43); H = rp * 0.55 + n * 0.35 + gr * 0.10; const k = 0.80 + n * 0.2 + rp * 0.07 + (gr - 0.5) * 0.10; r = 0.74 * k; g = 0.53 * k; b = 0.335 * k; R = 0.88; bump = 1.6;
      } else if(l === 4){ // snow: soft drifts, a glitter
        const n = fb(u * 3, v * 3, 3, 51, 5), gr = hsh(i, j, 53); H = n * 0.92 + gr * 0.08; const k = 0.90 + n * 0.12; r = 0.90 * k; g = 0.93 * k; b = 0.985 * k; R = gr > 0.985 ? 0.18 : 0.58; bump = 1.5;
      } else if(l === 5){ // scorched, cracked earth
        const n = fb(u * 5, v * 5, 5, 61, 5), w = cells(u * 7 + n * 0.5, v * 7 - n * 0.5, 7, 62), cr = sst(0.015, 0.11, w[1] - w[0]), as = sst(0.5, 0.75, fb(u * 3, v * 3, 3, 65, 4)); H = cr * 0.62 + n * 0.38; const k = (0.38 + cr * 0.42 + n * 0.34) * (0.92 + w[2] * 0.16); r = mix(0.37, 0.215, as) * k; g = mix(0.315, 0.205, as) * k; b = mix(0.275, 0.215, as) * k; R = 0.88; bump = 4.2;
      } else if(l === 6){ // concrete and tar (tinted where it's used)
        const n = fb(u * 6, v * 6, 6, 71, 5), gr = hsh(i, j, 72), w = cells(u * 90, v * 90, 90, 73), cr = sst(0.0, 0.012, abs(fb(u * 3, v * 3, 3, 76, 6) - 0.62)); H = (1 - w[0]) * 0.40 + n * 0.3 + cr * 0.30; const k = (0.62 + n * 0.36 + (gr - 0.5) * 0.16 + (w[2] - 0.5) * 0.18) * (0.80 + 0.20 * cr); r = g = b = 0.60 * k; b *= 1.02; R = 0.82 - n * 0.1; bump = 1.7;
      } else { // dirt with pebbles pressed into it, and here and there a bigger stone
        const n = fb(u * 6, v * 6, 6, 84, 6), f = fb(u * 24, v * 24, 24, 85, 4), gr = hsh(i, j, 86); let w = cells(u * 58 + n, v * 58 - n, 58, 81); const p1 = w[2] > 0.52 ? sat((0.40 - w[0]) * 5) * sst(0.40, 0.66, n + (w[2] - 0.7) * 0.5) : 0, i1 = w[2]; w = cells(u * 17 + n * 2, v * 17 - n * 2, 17, 87); const p2 = w[2] > 0.84 ? sat((0.34 - w[0]) * 5) : 0, i2 = (w[2] - 0.84) * 6, p = max(p1 * 0.7, p2), id = p2 > p1 ? i2 : (i1 - 0.52) * 2;
        H = n * 0.42 + f * 0.16 + p * 0.42; const k = 0.62 + n * 0.42 + (f - 0.5) * 0.30 + (gr - 0.5) * 0.10, st = 0.72 + id * 0.45; r = mix(0.400 * k, 0.47 * st, p); g = mix(0.340 * k, 0.45 * st, p); b = mix(0.265 * k, 0.415 * st, p); R = 0.90 - p * 0.14; bump = 3.0;
      }
      h[o] = H; c[o * 3] = r; c[o * 3 + 1] = g; c[o * 3 + 2] = b; ro[o] = R;
    }
    const base = l * S * S * 4;
    for(let j = 0, o = 0; j < S; j++) for(let i = 0; i < S; i++, o++){
      const xl = h[j * S + (i + S - 1) % S], xr = h[j * S + (i + 1) % S], yu = h[((j + S - 1) % S) * S + i], yd = h[((j + 1) % S) * S + i], k = bump * S / 512, dx = (xl - xr) * k, dy = (yu - yd) * k, il = 1 / sqrt(dx * dx + dy * dy + 1), q = base + o * 4;
      // (a little shade in the dips)
      const av = (h[j * S + (i + S - 5) % S] + h[j * S + (i + 5) % S] + h[((j + S - 5) % S) * S + i] + h[((j + 5) % S) * S + i]) * 0.25, ao = sat(1 - max(0, av - h[o]) * 1.5);
      alb[q] = sat(c[o * 3]) * 255; alb[q + 1] = sat(c[o * 3 + 1]) * 255; alb[q + 2] = sat(c[o * 3 + 2]) * 255; alb[q + 3] = sat(h[o]) * 255;
      nr[q] = (dx * il * 0.5 + 0.5) * 255; nr[q + 1] = (dy * il * 0.5 + 0.5) * 255; nr[q + 2] = ro[o] * 255; nr[q + 3] = ao * 255;
    }
  }
  // soft noise for clouds, puddles, and breaking up the repeats (4 kinds in one picture)
  const M = 256, noise = new Uint8Array(M * M * 4);
  for(let j = 0, o = 0; j < M; j++) for(let i = 0; i < M; i++, o += 4){ const u = i / M, v = j / M; noise[o] = sat((fb(u * 4, v * 4, 4, 91, 7) - 0.5) * 1.7 + 0.5) * 255; noise[o + 1] = sat((fb(u * 8, v * 8, 8, 95, 6) - 0.5) * 1.8 + 0.5) * 255; noise[o + 2] = sat(cells(u * 8, v * 8, 8, 97)[0]) * 255; noise[o + 3] = sat((fb(u * 16, v * 16, 16, 99, 5) - 0.5) * 1.9 + 0.5) * 255; }
  return { alb, nr, noise, S, M };
}

const JOBS = { node: (m)=> node(m.l, m.i, m.j), decor: (m)=>{ const D = G.decor(m.i, m.j); return { D }; }, grass: (m)=> grass(m.i, m.j, m.d), bld: (m)=> buildings(m.i, m.j), map: (m)=> map(m.x, m.z, m.s, m.w), tex: (m)=> textures(m.S) };
self.onmessage = function(e){
  const m = e.data; let r; try{ r = JOBS[m.k](m); }catch(err){ self.postMessage({ id: m.id, err: String(err && err.message || err) }); return; }
  r.id = m.id; const T = []; for(const k in r) if(r[k] && r[k].buffer && T.indexOf(r[k].buffer) < 0) T.push(r[k].buffer);
  self.postMessage(r, T);
};
