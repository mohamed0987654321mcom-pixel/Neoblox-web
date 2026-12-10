// Turns a downloaded car model into a game-ready one for Neoblox racing:
//  - bakes every transform, drops junk (far-away bits, ground shadow planes, lines/points)
//  - turns it so it points down +Z, centres it, puts the tyres on y=0 and scales it to its real length
//  - finds the four wheels and cuts them out into WheelFL/FR/RL/RR pivots (steer) with a Spin child (roll)
//  - merges by material, simplifies to a triangle budget, webp textures, meshopt compression
// usage: node prep.mjs <id> [--src=./src] [--out=../../public/race/cars] [--raw] [--front=1|-1] [--len=4.5] [--tris=150000]
// <id> is a key in cars.json (source file, real length, which way is the front, wheel radii,
// paint material, fixes). Put the downloaded .glb (or .obj converted with obj2gltf) in --src.
// Then add the car to CARS in public/rbx/race.js.
import { NodeIO, Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weldPrimitive, flatten, clearNodeTransform, transformPrimitive, compactPrimitive, dedup, prune, join, weld, simplify, textureCompress, meshopt, convertPrimitiveToTriangles, getBounds, palette, normals } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import fs from 'fs';

const id = process.argv[2];
const arg = (k, d)=>{ const a = process.argv.find(x=> x.startsWith('--'+k+'=')); return a ? a.slice(k.length+3) : d; };
const CFG = JSON.parse(fs.readFileSync(new URL('./cars.json', import.meta.url)))[id];
if(!CFG) throw new Error('no config for ' + id);
const front = +arg('front', CFG.front || 1);
const targetLen = +arg('len', CFG.length);
const triBudget = +arg('tris', CFG.tris || 150000);
const RAW = process.argv.includes('--raw');
const SRC = arg('src', './src'), OUT = arg('out', '../../public/race/cars');

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(), 'meshopt.encoder': MeshoptEncoder,
});
const doc = await io.read(SRC + '/' + CFG.src);
const root = doc.getRoot();
const buffer = root.listBuffers()[0];
const scene = root.getDefaultScene() || root.listScenes()[0];
for(const a of root.listAnimations()) a.dispose();
for(const s of root.listScenes()) if(s !== scene) s.dispose();

// ---- 1. bake every node transform into its mesh, flat list of mesh nodes
await doc.transform(flatten());
for(const n of root.listNodes()){
  const m = n.getMesh();
  if(m && m.listParents().filter(p=> p.propertyType === 'Node').length > 1) n.setMesh(m.clone());
}
// parents first
const depth = (n)=>{ let d = 0, p = n.getParentNode(); while(p){ d++; p = p.getParentNode(); } return d; };
for(const n of root.listNodes().sort((a, b)=> depth(a) - depth(b))) clearNodeTransform(n);
const meshNodes = root.listNodes().filter(n=> n.getMesh());
for(const n of meshNodes){ if(n.getParentNode()) n.getParentNode().removeChild(n); scene.addChild(n); }
for(const n of root.listNodes()) if(!n.getMesh() && !n.listChildren().length) n.dispose();

// every triangle primitive with its node; drop lines/points
const prims = [];
for(const n of scene.listChildren()){
  const mesh = n.getMesh(); if(!mesh) continue;
  for(const p of mesh.listPrimitives()){
    if(p.getMode() === Primitive.Mode.TRIANGLE_STRIP || p.getMode() === Primitive.Mode.TRIANGLE_FAN) convertPrimitiveToTriangles(p);
    if(p.getMode() !== Primitive.Mode.TRIANGLES){ mesh.removePrimitive(p); p.dispose(); continue; }
    if(p.listTargets().length) p.listTargets().forEach(t=> t.dispose());
    prims.push({ p, node: n, mesh });
  }
}
function positions(p){
  const a = p.getAttribute('POSITION'); const n = a.getCount(); const out = new Float32Array(n*3); const e = [0,0,0];
  for(let i=0;i<n;i++){ a.getElement(i, e); out[i*3] = e[0]; out[i*3+1] = e[1]; out[i*3+2] = e[2]; }
  return out;
}
function triCount(p){ const i = p.getIndices(); return (i ? i.getCount() : p.getAttribute('POSITION').getCount()) / 3; }
function bbox(pos){ const b = [1e9,1e9,1e9,-1e9,-1e9,-1e9]; for(let i=0;i<pos.length;i+=3){ for(let k=0;k<3;k++){ if(pos[i+k]<b[k]) b[k]=pos[i+k]; if(pos[i+k]>b[k+3]) b[k+3]=pos[i+k]; } } return b; }
let info = prims.map(o=>{ const pos = positions(o.p); return Object.assign(o, { pos, bb: bbox(pos), tris: triCount(o.p) }); });

// ---- 2. junk: shadow planes, far-away bits
const nameOf = (o)=> (o.node.getName() + ' ' + (o.p.getMaterial() ? o.p.getMaterial().getName() : '') + ' ' + (o.p.getMaterial() && o.p.getMaterial().getBaseColorTexture() ? o.p.getMaterial().getBaseColorTexture().getName() + ' ' + o.p.getMaterial().getBaseColorTexture().getURI() : '')).toLowerCase();
function drop(o, why){ o.mesh.removePrimitive(o.p); o.p.dispose(); o.dead = why; }
// weighted centre (median by triangles)
function wmedian(vals){ vals.sort((a, b)=> a[0]-b[0]); const tot = vals.reduce((s, v)=> s+v[1], 0); let acc = 0; for(const v of vals){ acc += v[1]; if(acc >= tot/2) return v[0]; } return 0; }
const cx0 = wmedian(info.map(o=> [(o.bb[0]+o.bb[3])/2, o.tris])), cz0 = wmedian(info.map(o=> [(o.bb[2]+o.bb[5])/2, o.tris]));
const big = info.slice().sort((a, b)=> b.tris - a.tris);
for(const o of info){
  const ccx = (o.bb[0]+o.bb[3])/2, ccz = (o.bb[2]+o.bb[5])/2;
  if(Math.hypot(ccx - cx0, ccz - cz0) > (CFG.keepRadius || 3.6)){ drop(o, 'far'); continue; }
  const sx = o.bb[3]-o.bb[0], sy = o.bb[4]-o.bb[1], sz = o.bb[5]-o.bb[2];
  if(/internal_ground|shadow|ground_ao|groundplane/.test(nameOf(o))){ drop(o, 'shadow'); continue; }
  if(sy < 0.01 * Math.max(sx, sz) && o.tris <= 16 && sx*sz > 4){ drop(o, 'plane'); continue; }
  if((CFG.drop || []).some(re=> new RegExp(re, 'i').test(nameOf(o)))){ drop(o, 'cfg'); continue; }
}
info = info.filter(o=> !o.dead);

// ---- 3. turn it: principal horizontal axis -> Z
let sxx = 0, szz = 0, sxz = 0, mx = 0, mz = 0, cnt = 0;
const axisSet = CFG.axis ? info.filter(o=> new RegExp(CFG.axis, 'i').test(nameOf(o))) : info;
for(const o of axisSet){ for(let i=0;i<o.pos.length;i+=9){ mx += o.pos[i]; mz += o.pos[i+2]; cnt++; } }
mx /= cnt; mz /= cnt;
for(const o of axisSet){ for(let i=0;i<o.pos.length;i+=9){ const x = o.pos[i]-mx, z = o.pos[i+2]-mz; sxx += x*x; szz += z*z; sxz += x*z; } }
let ang = 0.5 * Math.atan2(2*sxz, sxx - szz); // angle of the main axis from +X
if(CFG.axisRect){
  // smallest footprint rectangle (more robust than PCA for a car body)
  const pts2 = []; for(const o of axisSet){ for(let i=0;i<o.pos.length;i+=9) pts2.push([o.pos[i], o.pos[i+2]]); }
  let bestA = 0, bestArea = 1e18;
  for(let a = 0; a < Math.PI; a += Math.PI/720){
    const ca = Math.cos(a), sa = Math.sin(a); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for(const [x, z] of pts2){ const u = x*ca + z*sa, v = -x*sa + z*ca; if(u<u0) u0=u; if(u>u1) u1=u; if(v<v0) v0=v; if(v>v1) v1=v; }
    const area = (u1-u0)*(v1-v0); if(area < bestArea){ bestArea = area; bestA = (u1-u0) > (v1-v0) ? a : a + Math.PI/2; }
  }
  ang = bestA;
}
let yaw = ang - Math.PI/2;                        // turn it onto +Z (the smaller of the two ways)
while(yaw > Math.PI/2) yaw -= Math.PI;
while(yaw <= -Math.PI/2) yaw += Math.PI;
if(CFG.yaw != null) yaw = CFG.yaw * Math.PI/180;
if(front < 0) yaw += Math.PI;
const c = Math.cos(yaw), s = Math.sin(yaw);
function applyAll(f){ for(const o of info){ for(let i=0;i<o.pos.length;i+=3){ const r = f(o.pos[i], o.pos[i+1], o.pos[i+2]); o.pos[i] = r[0]; o.pos[i+1] = r[1]; o.pos[i+2] = r[2]; } o.bb = bbox(o.pos); } }
// rotation about Y around (mx, mz): x' = c*x + s*z, z' = -s*x + c*z  (three's rotation.y = yaw)
applyAll((x, y, z)=>{ x -= mx; z -= mz; return [c*x + s*z, y, -s*x + c*z]; });
let B = [1e9,1e9,1e9,-1e9,-1e9,-1e9]; for(const o of info) for(let k=0;k<3;k++){ B[k] = Math.min(B[k], o.bb[k]); B[k+3] = Math.max(B[k+3], o.bb[k+3]); }
const cxB = (B[0]+B[3])/2, czB = (B[2]+B[5])/2;
const scl = targetLen / (B[5]-B[2]);
applyAll((x, y, z)=> [(x-cxB)*scl, (y-B[1])*scl, (z-czB)*scl]);
B = [1e9,1e9,1e9,-1e9,-1e9,-1e9]; for(const o of info) for(let k=0;k<3;k++){ B[k] = Math.min(B[k], o.bb[k]); B[k+3] = Math.max(B[k+3], o.bb[k+3]); }
if(process.argv.includes('--debug')){
  for(const o of info){ if(Math.abs(o.bb[0]) > 1.15*scl/scl || Math.abs(o.bb[3]) > 1.15 || o.bb[4] - B[1] > 1.4) console.log('  outside', JSON.stringify(nameOf(o)).slice(0, 90), o.tris, o.bb.map(v=>v.toFixed(2)).join(',')); }
}
const L = B[5]-B[2], Wd = B[3]-B[0], H = B[4]-B[1];
console.log(id, 'normalised', 'L', L.toFixed(2), 'W', Wd.toFixed(2), 'H', H.toFixed(2), 'scale', scl.toFixed(3), 'yaw', (yaw*180/Math.PI).toFixed(1), 'dropped', prims.length - info.length);

// ---- 4. find the wheels: per corner, where the tyres touch the ground
const wheels = [];
const wheelG0 = {};
for(const [sx, sz, nm] of [[1,1,'FL'],[-1,1,'FR'],[1,-1,'RL'],[-1,-1,'RR']]){
  // (+X is the car's left when it faces +Z)
  let pts = [];
  for(const o of info){ for(let i=0;i<o.pos.length;i+=3){ const x = o.pos[i], y = o.pos[i+1], z = o.pos[i+2]; if(x*sx > 0.25*Wd/2 && z*sz > 0.12*L/2 && z*sz < 0.49*L && y < 0.035*H + B[1]) pts.push([x, y, z]); } }
  const man = CFG.wheels && CFG.wheels[nm];
  let zc, xo, xi, R;
  if(man){ [xo, xi] = [man.x + sx*man.w/2, man.x - sx*man.w/2]; zc = man.z; R = man.r; }
  else {
    // densest z
    const bins = new Map(); for(const p of pts){ const k = Math.round(p[2]/0.05); bins.set(k, (bins.get(k)||0) + 1); }
    let best = null, bv = -1; for(const [k, v] of bins){ const vv = v + (bins.get(k-1)||0) + (bins.get(k+1)||0); if(vv > bv){ bv = vv; best = k; } }
    const near = pts.filter(p=> Math.abs(p[2] - best*0.05) < 0.16);
    zc = near.reduce((a, p)=> a + p[2], 0) / Math.max(1, near.length);
    const xs = near.map(p=> p[0]*sx).sort((a, b)=> a-b);
    xi = sx * xs[Math.floor(xs.length*0.03)]; xo = sx * xs[Math.floor(xs.length*0.985)];
    // radius: the tyre column at zc runs from the ground up to 2R, then there's a gap
    const xlo = Math.min(xi, xo), xhi = Math.max(xi, xo);
        // the tyre's outline is a circle touching the ground (centre height == radius): score radii by
    // vertices on that circle in its lower half, minus vertices just outside it (tread we'd miss)
    let g0 = 1e9;
    for(const o of info){ for(let i=0;i<o.pos.length;i+=3){ const x = o.pos[i], z = o.pos[i+2]; if(x >= xlo && x <= xhi && Math.abs(z - zc) < 0.08 && o.pos[i+1] < g0) g0 = o.pos[i+1]; } }
    const band = [];
    for(const o of info){ for(let i=0;i<o.pos.length;i+=3){ const x = o.pos[i], y = o.pos[i+1] - g0, z = o.pos[i+2]; if(x >= xlo - 0.01 && x <= xhi + 0.01 && Math.abs(z - zc) < 0.62 && y < 0.6) band.push([y, z - zc]); } }
    let bestR = 0.34, bestS = -1e9;
    for(let r = 0.25; r <= 0.47; r += 0.002){
      let on = 0, out = 0;
      for(const [y, dz] of band){
        if(y > r + 0.03) continue;
        const d = Math.hypot(y - r, dz) - r;
        if(Math.abs(d) < 0.01) on += 1 - Math.abs(d)/0.01;
        else if(d > 0.012 && d < 0.12) out++;
      }
      const sc = on - 0.7*out;
      if(sc > bestS){ bestS = sc; bestR = r; }
    }
    wheelG0[nm] = g0;
    R = bestR;
    zc = zc;
  }
  if(CFG.radius) R = CFG.radius[sz > 0 ? 0 : 1] / (CFG.length / targetLen);
  wheels.push({ nm, sx, sz, z: zc, x: (xo + xi)/2, w: Math.abs(xo - xi), r: R, y: (wheelG0[nm] ?? B[1]) + R });
}
// make left/right and front/rear consistent
for(const [a, b] of [['FL','FR'],['RL','RR']]){
  const A = wheels.find(w=> w.nm===a), Bw = wheels.find(w=> w.nm===b);
  const z = (A.z + Bw.z)/2, x = (Math.abs(A.x) + Math.abs(Bw.x))/2, r = Math.max(A.r, Bw.r), w = Math.max(A.w, Bw.w);
  A.z = Bw.z = z; A.x = x; Bw.x = -x; A.r = Bw.r = r; A.w = Bw.w = w; A.y = Bw.y = Math.min(A.y - A.r, Bw.y - Bw.r) + r;
}
if(CFG.wheelScale){ for(const w of wheels){ const g = w.y - w.r; w.r *= CFG.wheelScale; w.y = g + w.r; } }
console.log('wheels', wheels.map(w=> `${w.nm} x${w.x.toFixed(3)} z${w.z.toFixed(3)} r${w.r.toFixed(3)} w${w.w.toFixed(3)}`).join(' | '));
// ground at the tyres
const gy = Math.min(...wheels.map(w=> w.y - w.r));
applyAll((x, y, z)=> [x, y - gy, z]); for(const w of wheels) w.y -= gy;

// write positions back
for(const o of info){
  const a = o.p.getAttribute('POSITION');
  const na = doc.createAccessor().setType('VEC3').setArray(new Float32Array(o.pos)).setBuffer(buffer);
  // normals/tangents: rotate them too
  for(const sem of ['NORMAL', 'TANGENT']){
    const at = o.p.getAttribute(sem); if(!at) continue;
    const n = at.getCount(), k = sem === 'TANGENT' ? 4 : 3, arr = new Float32Array(n*k), e = [0,0,0,0];
    for(let i=0;i<n;i++){ at.getElement(i, e); const x = e[0], z = e[2]; arr[i*k] = c*x + s*z; arr[i*k+1] = e[1]; arr[i*k+2] = -s*x + c*z; if(k===4) arr[i*k+3] = e[3]; }
    o.p.setAttribute(sem, doc.createAccessor().setType(sem === 'TANGENT' ? 'VEC4' : 'VEC3').setArray(arr).setBuffer(buffer));
  }
  o.p.setAttribute('POSITION', na);
}

// ---- 5. cut out the wheels
const steerOnly = new RegExp(CFG.steerOnly || 'caliper|calliper|brembo', 'i');
const wheelBuckets = wheels.map(()=> ({ spin: [], hub: [] }));
const body = [];
function subset(p, tris){
  const idx = p.getIndices(), src = idx ? idx.getArray() : null;
  const out = new Uint32Array(tris.length * 3);
  for(let k=0;k<tris.length;k++){ const t = tris[k]; for(let j=0;j<3;j++) out[k*3+j] = src ? src[t*3+j] : t*3+j; }
  const np = doc.createPrimitive().setMaterial(p.getMaterial()).setMode(p.getMode());
  for(const sem of p.listSemantics()) np.setAttribute(sem, p.getAttribute(sem));
  np.setIndices(doc.createAccessor().setType('SCALAR').setArray(out).setBuffer(buffer));
  compactPrimitive(np);
  return np;
}
let wheelTris = 0;
for(const o of info){
  const p = o.p, pos = o.pos, idx = p.getIndices(), src = idx ? idx.getArray() : null;
  const nt = triCount(p);
  const keep = [], per = wheels.map(()=> []);
  for(let t=0;t<nt;t++){
    const a = src ? src[t*3] : t*3, b = src ? src[t*3+1] : t*3+1, cc = src ? src[t*3+2] : t*3+2;
    let hit = -1;
    for(let wi=0; wi<wheels.length; wi++){ const w = wheels[wi]; if(insideW(w, a) && insideW(w, b) && insideW(w, cc)){ hit = wi; break; } }
    if(hit >= 0) per[hit].push(t); else keep.push(t);
  }
  function insideW(w, vi){ const x = pos[vi*3], y = pos[vi*3+1], z = pos[vi*3+2]; return Math.abs(x - w.x) <= w.w/2 + 0.03 && Math.hypot(y - w.y, z - w.z) <= w.r + (CFG.cutMargin ?? 0.015); }
  const hub = steerOnly.test(nameOf(o));
  per.forEach((list, wi)=>{ if(list.length){ wheelTris += list.length; wheelBuckets[wi][hub ? 'hub' : 'spin'].push(list.length === nt ? p : subset(p, list)); } });
  if(keep.length === nt) body.push(p);
  else if(keep.length) body.push(subset(p, keep));
}
console.log('wheel triangles', wheelTris);

// ---- 6. new scene: Body + 4 wheels
for(const n of scene.listChildren()){ scene.removeChild(n); }
const car = doc.createNode(id).setExtras({ length: L*1, width: Wd, height: H, wheelbase: Math.abs(wheels[0].z - wheels[2].z), track: Math.abs(wheels[0].x*2) });
scene.addChild(car);
const bodyMesh = doc.createMesh('Body'); body.forEach(p=> bodyMesh.addPrimitive(p));
car.addChild(doc.createNode('Body').setMesh(bodyMesh));
wheels.forEach((w, wi)=>{
  const piv = doc.createNode('Wheel' + w.nm).setTranslation([w.x, w.y, w.z]).setExtras({ radius: w.r, width: w.w, front: w.sz > 0, left: w.sx > 0 });
  const spin = doc.createNode('Spin'); piv.addChild(spin);
  const toLocal = [1,0,0,0, 0,1,0,0, 0,0,1,0, -w.x, -w.y, -w.z, 1];
  const bk = wheelBuckets[wi];
  if(bk.spin.length){ const m = doc.createMesh('Wheel' + w.nm + 'Spin'); bk.spin.forEach(p=>{ transformPrimitive(p, toLocal); m.addPrimitive(p); }); spin.setMesh(m); }
  if(bk.hub.length){ const m = doc.createMesh('Wheel' + w.nm + 'Hub'); bk.hub.forEach(p=>{ transformPrimitive(p, toLocal); m.addPrimitive(p); }); piv.setMesh(m); }
  car.addChild(piv);
});
for(const n of root.listNodes()) if(n !== car && !n.getParentNode() && !scene.listChildren().includes(n)) n.dispose();
for(const m of root.listMeshes()) if(!m.listParents().some(p=> p.propertyType === 'Node')) m.dispose();

// paint: name the car paint material so the game can recolour it
if(CFG.paint){ for(const m of root.listMaterials()) if(new RegExp(CFG.paint, 'i').test(m.getName())) m.setName('PAINT_' + m.getName()); }
if(CFG.fixMaterials) for(const [re, f] of Object.entries(CFG.fixMaterials)){
  for(const m of root.listMaterials()) if(new RegExp(re, 'i').test(m.getName())){
    if(f.color) m.setBaseColorFactor(f.color);
    if(f.metal != null) m.setMetallicFactor(f.metal);
    if(f.rough != null) m.setRoughnessFactor(f.rough);
    if(f.emissive) m.setEmissiveFactor(f.emissive);
    if(f.alpha){ m.setAlphaMode(f.alpha); }
    if(f.noTex) m.setBaseColorTexture(null);
  }
}

await doc.transform(prune(), dedup());
if(RAW){ await io.write(OUT + '/' + id + '-raw.glb', doc); console.log('wrote raw'); process.exit(0); }

// ---- 7. optimise
if(CFG.smoothNormals){
  for(const m of root.listMeshes()) for(const p of m.listPrimitives()){
    const mat = p.getMaterial(); if(!mat || !new RegExp(CFG.smoothNormals, 'i').test(mat.getName())) continue;
    p.setAttribute('NORMAL', null); p.setAttribute('TANGENT', null);
    for(const sem of p.listSemantics()) if(sem !== 'POSITION') p.setAttribute(sem, null);
    weldPrimitive(p, { tolerance: 0.0005 });
  }
  await doc.transform(normals({ overwrite: false }));
}
// some parts (honeycomb grille meshes, tyre treads) are hundreds of thousands of tiny unwelded
// triangles the normal simplifier can't touch: cluster them down ("sloppy") instead
if(CFG.sloppy){
  await MeshoptSimplifier.ready;
  for(const m of root.listMeshes()) for(const p of m.listPrimitives()){
    const mat = p.getMaterial(); const nm = mat ? mat.getName() : '';
    for(const [re, ratio] of Object.entries(CFG.sloppy)){
      if(!new RegExp(re, 'i').test(nm)) continue;
      const pos = p.getAttribute('POSITION'); const n = pos.getCount(); const e = [0,0,0]; const arr = new Float32Array(n*3);
      for(let i=0;i<n;i++){ pos.getElement(i, e); arr[i*3]=e[0]; arr[i*3+1]=e[1]; arr[i*3+2]=e[2]; }
      const idx = p.getIndices(); const src = idx ? Uint32Array.from(idx.getArray()) : Uint32Array.from({ length:n }, (_, i)=> i);
      const target = Math.max(3, Math.floor(src.length/3 * ratio) * 3);
      const [out] = MeshoptSimplifier.simplifySloppy(src, arr, 3, null, target, 0.01);
      if(out && out.length){ p.setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from(out)).setBuffer(buffer)); compactPrimitive(p); console.log('  sloppy', nm, src.length/3, '->', out.length/3); }
      break;
    }
  }
}
await doc.transform(join({ keepMeshes: true, keepNamed: true }), weld({}));
let tris = 0; for(const m of root.listMeshes()) for(const p of m.listPrimitives()) tris += triCount(p);
const ratio = Math.min(1, triBudget / tris);
await MeshoptSimplifier.ready;
if(ratio < 0.98) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: CFG.simplifyError || 0.0012, lockBorder: false }));
let tris2 = 0; for(const m of root.listMeshes()) for(const p of m.listPrimitives()) tris2 += triCount(p);
await doc.transform(
  prune(), dedup(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [CFG.texSize || 1024, CFG.texSize || 1024], quality: 82 }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
);
const prims2 = root.listMeshes().reduce((a, m)=> a + m.listPrimitives().length, 0);
await io.write(OUT + '/' + id + '.glb', doc);
console.log(id, 'tris', Math.round(tris), '->', Math.round(tris2), 'primitives', prims2, 'materials', root.listMaterials().length, 'MB', (fs.statSync(OUT + '/' + id + '.glb').size/1e6).toFixed(2));
