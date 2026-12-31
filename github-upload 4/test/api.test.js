// Server checks for Neoblox: accounts + quests, Avatar Shop, game stats (visits / votes / playing),
// world ownership, only-owned cosmetics, in-experience state relay, animation packs, UGC and
// the Storm lobby event, and NeoConnect (direct messages + calls).
// Run: npm test   (starts its own server on a spare port with a throwaway data folder)
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const WebSocket = require('ws');

const PORT = 18000 + Math.floor(Math.random()*1000);
const BASE = 'http://localhost:' + PORT;
const ROOT = path.join(__dirname, '..');
// run a copy of the app in a temp folder so the real ./data is never touched
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'neoblox-test-'));
// (every server module: server.js requires them all)
for(const f of fs.readdirSync(ROOT).filter(f=> f.endsWith('.js') || f === 'package.json')) fs.copyFileSync(path.join(ROOT, f), path.join(TMP, f));
fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(TMP, 'node_modules'), 'dir');
fs.mkdirSync(path.join(TMP, 'public', 'rbx'), { recursive: true }); fs.copyFileSync(path.join(ROOT, 'public', 'rbx', 'lobby-avenue-gen.js'), path.join(TMP, 'public', 'rbx', 'lobby-avenue-gen.js'));   // (the server works out the continent's edge with it)

let passed = 0;
async function check(name, fn){ await fn(); passed++; console.log('  ✓', name); }
async function api(method, p, body, token){
  const headers = { 'content-type':'application/json' };
  if(token) headers.authorization = 'Bearer ' + token;
  const r = await fetch(BASE + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(()=>null) };
}
function wsClient(){
  return new Promise((resolve)=>{
    const ws = new WebSocket('ws://localhost:' + PORT + '/ws');
    const inbox = [];
    ws.on('message', (raw)=>{ try{ inbox.push(JSON.parse(raw)); }catch(e){} });
    ws.on('open', ()=> resolve({ ws, inbox, send:(m)=>ws.send(JSON.stringify(m)) }));
  });
}
const wait = (ms)=> new Promise(r=>setTimeout(r, ms));
// a tiny real .glb (one triangle); opts.uri makes its buffer point at an outside file
function makeGlb(opts){
  opts = opts || {};
  const bin = Buffer.alloc(36); [0,0,0, 1,0,0, 0,1,0].forEach((v, i)=> bin.writeFloatLE(v, i*4));
  const json = { asset:{ version:'2.0' }, scene:0, scenes:[{ nodes:[0] }], nodes:[{ mesh:0, name:'Thing' }],
    meshes:[{ primitives:[{ attributes:{ POSITION:0 } }] }],
    accessors:[{ bufferView:0, componentType:5126, count:3, type:'VEC3', min:[0,0,0], max:[1,1,0] }],
    bufferViews:[{ buffer:0, byteOffset:0, byteLength:36 }], buffers:[Object.assign({ byteLength:36 }, opts.uri ? { uri: opts.uri } : {})] };
  let js = Buffer.from(JSON.stringify(json)); if(js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - js.length % 4, 0x20)]);
  const total = 12 + 8 + js.length + (opts.uri ? 0 : 8 + bin.length);
  const head = Buffer.alloc(12); head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4E4F534A, 4);
  const parts = [head, jh, js];
  if(!opts.uri){ const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004E4942, 4); parts.push(bh, bin); }
  return Buffer.concat(parts);
}
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
async function ugcUpload(token, fields, glb, png){
  const fd = new FormData();
  for(const [k, v] of Object.entries(fields || {})) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  if(glb) fd.append('model', new Blob([glb], { type:'model/gltf-binary' }), 'item.glb');
  if(png !== null) fd.append('thumb', new Blob([png || PNG], { type:'image/png' }), 'thumb.png');
  const r = await fetch(BASE + '/api/ugc', { method:'POST', headers: token ? { authorization:'Bearer ' + token } : {}, body: fd });
  return { status: r.status, data: await r.json().catch(()=>null) };
}

(async ()=>{
  const startServer = async ()=>{
    const child = spawn(process.execPath, ['server.js'], { cwd: TMP, env: Object.assign({}, process.env, { PORT: String(PORT), ADMIN_PASSWORD: 'test-admin-secret-42', UNLIMITED_TOKENS: 'RichKid1, someoneelse' }), stdio: 'ignore' });
    for(let i=0;i<60;i++){ try{ if((await fetch(BASE + '/healthz')).ok) break; }catch(e){} await wait(100); }
    return child;
  };
  const stopServer = (child, sig)=> new Promise(done=>{ child.once('exit', (code)=> done(code)); child.kill(sig); });
  let srv = await startServer();
  try{

    const reg = await api('POST', '/api/auth/register', { username:'shopper1', password:'secret123' });
    const token = reg.data.token;
    await check('sign up gives a session and an empty inventory', async ()=>{
      assert.equal(reg.status, 200);
      assert.deepEqual(reg.data.user.inventory, []);
      assert.equal(reg.data.user.tokens, 0);
    });
    await check('the shop lists items with prices', async ()=>{
      const r = await api('GET', '/api/shop');
      assert.ok(r.data.length >= 10);
      assert.ok(r.data.every(i => i.id && i.name && i.price > 0));
    });
    await check('buying without enough tokens is refused', async ()=>{
      const r = await api('POST', '/api/shop/buy/cap_red', null, token);
      assert.equal(r.status, 400);
      assert.match(r.data.error, /Not enough tokens/);
    });
    await check('the welcome gift quest pays 50 tokens (once)', async ()=>{
      const r = await api('POST', '/api/quests/welcome/claim', null, token);
      assert.equal(r.data.user.tokens, 50);
      const again = await api('POST', '/api/quests/welcome/claim', null, token);
      assert.equal(again.status, 400);
    });
    await check('buying an item takes tokens and adds it to the inventory', async ()=>{
      const r = await api('POST', '/api/shop/buy/cap_red', null, token);
      assert.equal(r.status, 200);
      assert.equal(r.data.user.tokens, 10);
      assert.deepEqual(r.data.user.inventory, ['cap_red']);
      const dup = await api('POST', '/api/shop/buy/cap_red', null, token);
      assert.equal(dup.status, 400);
      const guest = await api('POST', '/api/shop/buy/cap_red');
      assert.equal(guest.status, 401);
    });
    await check('others only see cosmetics you own', async ()=>{
      const a = await wsClient(), b = await wsClient();
      a.send({ t:'hello', name:'x', session: token, avatar:{ accessories:['cap_red','royal_crown'], face:'face_wink' } });
      b.send({ t:'hello', name:'guest', avatar:{ accessories:['cap_red'], face:'face_grin' } });
      await wait(300);
      const joinA = b.inbox.find(m => m.t==='player_join' && m.name==='shopper1');
      assert.ok(joinA, 'b hears a join');
      assert.deepEqual(joinA.avatar.accessories, ['cap_red']); // the crown isn't owned
      assert.equal(joinA.avatar.face, null);
      const joinB = a.inbox.find(m => m.t==='player_join' && m.name==='guest');
      assert.deepEqual(joinB.avatar.accessories, []);       // guests own nothing
      a.ws.close(); b.ws.close();
    });
    await check('joining a game counts a visit and shows as playing', async ()=>{
      const a = await wsClient();
      a.send({ t:'hello', name:'visitor' });
      a.send({ t:'presence', x:0, y:1, z:0, ry:0, world:'play:sky' });
      await wait(300);
      const r = await api('GET', '/api/games');
      const sky = r.data.find(g => g.key==='sky');
      assert.equal(sky.visits, 1);
      assert.equal(sky.playing, 1);
      a.ws.close();
      await wait(200);
      const after = (await api('GET', '/api/games')).data.find(g => g.key==='sky');
      assert.equal(after.playing, 0);
    });
    await check('thumbs up/down need an account and count once per account', async ()=>{
      assert.equal((await api('POST', '/api/games/sky/vote', { v:1 })).status, 401);
      let r = await api('POST', '/api/games/sky/vote', { v:1 }, token);
      assert.equal(r.data.up, 1); assert.equal(r.data.myVote, 1);
      r = await api('POST', '/api/games/sky/vote', { v:-1 }, token);
      assert.equal(r.data.up, 0); assert.equal(r.data.down, 1);
      assert.equal((await api('POST', '/api/games/nope/vote', { v:1 }, token)).status, 404);
    });
    await check('a world published from an account can only be changed by that account', async ()=>{
      const pub = await api('POST', '/api/worlds', { name:'Mine', blocks:[[0,0,0,'plastic']], ownerUserId:'hacker', visits:999 }, token);
      const id = pub.data.id;
      const list = (await api('GET', '/api/worlds')).data;
      const w = list.find(x => x.id===id);
      assert.equal(w.visits, undefined); // clients can't set server fields
      assert.notEqual(w.ownerUserId, 'hacker');
      assert.equal((await api('PUT', '/api/worlds/' + id, { name:'Stolen' })).status, 403);
      const other = await api('POST', '/api/auth/register', { username:'someoneelse', password:'secret123' });
      assert.equal((await api('PUT', '/api/worlds/' + id, { name:'Stolen' }, other.data.token)).status, 403);
      assert.equal((await api('PUT', '/api/worlds/' + id, { name:'Mine v2' }, token)).status, 200);
      const me = await api('GET', '/api/me', null, token);
      assert.ok(me.data.user.quests.find(q => q.id==='world_builder').canClaim);
    });
    await check('world scripts are stored, capped in number and size', async ()=>{
      const many = Array.from({ length: 50 }, (_, i) => ({ id:'s'+i, name:'Script<'+i+'>', code: i === 0 ? 'x'.repeat(25000) : 'print(' + i + ')' }));
      const r = await api('POST', '/api/worlds', { name:'Scripted', blocks:[[0,0,0,'plastic','js','print(1)']], scripts: many });
      const w = (await api('GET', '/api/worlds')).data.find(x => x.id === r.data.id);
      assert.equal(w.scripts.length, 40);
      assert.equal(w.scripts[0].code.length, 20000);
      assert.equal(w.scripts[1].name, 'Script1');
      assert.equal(w.blocks[0][4], 'js');
      const r2 = await api('POST', '/api/worlds', { name:'Bad', scripts: 'nope' });
      assert.equal((await api('GET', '/api/worlds')).data.find(x => x.id === r2.data.id).scripts, undefined);
    });
    await check('pictures: upload, serve safely, list, cover, delete', async ()=>{
      // a real 1×1 PNG
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
      const up = (body, tok, type)=> fetch(BASE + '/api/images', { method:'POST', headers: Object.assign({ 'content-type': type || 'image/png', 'x-image-name': encodeURIComponent('My <b>Logo</b>.png') }, tok ? { authorization:'Bearer ' + tok } : {}), body });
      assert.equal((await up(png)).status, 401);                                   // needs an account
      const html = await up(Buffer.from('<html><script>alert(1)</script></html>'), token, 'image/png');
      assert.equal(html.status, 400);                                                 // not really a picture
      const r = await up(png, token);
      assert.equal(r.status, 200);
      const img = await r.json();
      assert.match(img.id, /^[a-z0-9]{12,32}$/);
      assert.equal(img.name, 'My bLogo/b');                                           // tags stripped
      const got = await fetch(BASE + img.url);
      assert.equal(got.status, 200);
      assert.equal(got.headers.get('content-type'), 'image/png');
      assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
      assert.match(got.headers.get('content-security-policy'), /sandbox/);
      assert.equal(Buffer.from(await got.arrayBuffer()).length, png.length);
      assert.equal((await fetch(BASE + '/img/../server.js')).status, 404);
      assert.equal((await fetch(BASE + '/img/notarealpictureid0')).status, 404);
      const mine = await api('GET', '/api/images/mine', null, token);
      assert.equal(mine.data.length, 1);
      // a world can use it as its cover; junk covers are dropped
      const w1 = await api('POST', '/api/worlds', { name:'Cover', blocks:[], cover: img.id });
      const w2 = await api('POST', '/api/worlds', { name:'Bad cover', blocks:[], cover: 'javascript:alert(1)' });
      const list = (await api('GET', '/api/worlds')).data;
      assert.equal(list.find(x => x.id === w1.data.id).cover, img.id);
      assert.equal(list.find(x => x.id === w2.data.id).cover, undefined);
      // only the uploader (or an admin) can delete it
      const other = await api('POST', '/api/auth/register', { username:'painter2', password:'secret123' });
      assert.equal((await api('DELETE', '/api/images/' + img.id, null, other.data.token)).status, 403);
      assert.equal((await api('DELETE', '/api/images/' + img.id, null, token)).status, 200);
      assert.equal((await fetch(BASE + img.url)).status, 404);
    });
    await check('admin needs the server\'s own password — the old built-in one no longer works', async ()=>{
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
      const img = await (await fetch(BASE + '/api/images', { method:'POST', headers:{ 'content-type':'image/png', authorization:'Bearer ' + token }, body: png })).json();
      const del = (pass)=> fetch(BASE + '/api/images/' + img.id, { method:'DELETE', headers:{ 'x-admin-password': pass } });
      assert.equal((await del('ThunderKing2026')).status, 403);
      assert.equal((await del('')).status, 403);
      assert.equal((await del('test-admin-secret-42')).status, 200);
      const c = await wsClient();
      c.send({ t:'hello', name:'Guesser' });
      for(let i = 0; i < 6; i++) c.send({ t:'admin_auth', pass: i < 5 ? 'wrong' + i : 'test-admin-secret-42' });
      await wait(250);
      assert.equal(c.inbox.filter(m => m.t==='admin_fail').length, 6);   // the right one is refused after 5 misses
      assert.ok(!c.inbox.some(m => m.t==='admin_ok'));
      c.ws.close();
      const d = await wsClient();
      d.send({ t:'hello', name:'Owner' }); d.send({ t:'admin_auth', pass:'test-admin-secret-42' });
      await wait(200);
      assert.ok(d.inbox.some(m => m.t==='admin_ok'));
      d.ws.close();
    });
    await check('UNLIMITED_TOKENS accounts buy anything for free; others still pay', async ()=>{
      const rich = await api('POST', '/api/auth/register', { username:'richkid1', password:'secret123' });
      assert.equal(rich.data.user.unlimited, true);
      assert.ok(rich.data.user.tokens > 1000000);
      const shopList = (await api('GET', '/api/shop')).data;
      const priciest = shopList.slice().sort((a, b) => b.price - a.price)[0];
      const bought = await api('POST', '/api/shop/buy/' + priciest.id, null, rich.data.token);
      assert.equal(bought.status, 200);
      assert.ok(bought.data.user.inventory.includes(priciest.id));
      const poor = await api('POST', '/api/auth/register', { username:'poorkid1', password:'secret123' });
      assert.equal(poor.data.user.unlimited, false);
      assert.equal((await api('POST', '/api/shop/buy/' + priciest.id, null, poor.data.token)).status, 400);
    });
    await check('knocked-out state and leaderstats reach others in the same world', async ()=>{
      const a = await wsClient(), b = await wsClient();
      a.send({ t:'hello', name:'A' }); b.send({ t:'hello', name:'B' });
      a.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'play:sky' });
      b.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'play:sky' });
      await wait(200);
      a.send({ t:'pstate', dead:true, stats:{ Stage:3, 'bad<key>':5, Long:'x'.repeat(40) } });
      await wait(200);
      const m = b.inbox.find(x => x.t==='pstate');
      assert.ok(m, 'b gets pstate');
      assert.equal(m.dead, true);
      assert.equal(m.stats.Stage, 3);
      assert.equal(m.stats.badkey, 5);           // sanitized key
      assert.equal(m.stats.Long.length, 16);     // trimmed value
      a.ws.close(); b.ws.close();
    });
    await check('Lobby Avenue: planes and cars reach everyone in the lobby, each held to its own limits', async ()=>{
      const a = await wsClient(), b = await wsClient(), far = await wsClient();
      a.send({ t:'hello', name:'Pilot' }); b.send({ t:'hello', name:'Watcher' }); far.send({ t:'hello', name:'Elsewhere' });
      a.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'lobby' }); b.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'lobby' }); far.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'play:sky' });
      await wait(200);
      const drive = async (veh)=>{ b.inbox.length = 0; a.send({ t:'pstate', veh }); await wait(90); const m = b.inbox.filter(x => x.t==='pstate').pop(); return m === undefined ? undefined : m.veh; };
      const base = (o)=> Object.assign({ k:'plane', id:'m30', x:1234567.891, y:42000, z:-2345678.912, rx:0.1, ry:1, rz:-0.2, spd:0, mach:0, ab:0, smk:0, lt:0 }, o);
      // the HyperNova really may do Mach 30, a couple of thousand km from Lobby Avenue
      let v = await drive(base({ mach:30, spd:30 * 340.3, ab:1, smk:true, lt:1 }));
      assert.deepEqual(v, { k:'plane', id:'m30', x:1234567.89, y:42000, z:-2345678.91, rx:0.1, ry:1, rz:-0.2, spd:10209, mach:30, ab:1, smk:1, lt:1 });
      v = await drive(base({ mach:99, spd:1e9 })); assert.equal(v.mach, 30.5); assert.equal(v.spd, Math.round(30.5 * 340.3 * 100) / 100);
      // the others can't, whatever they say
      for(const [id, top] of [['p1', 0.35], ['nb200', 0.95], ['x9', 2], ['m2', 2.6], ['rift', 4.5]]){ v = await drive(base({ id, mach:30, spd:10209 })); assert.equal(v.mach, top, id); assert.ok(Math.abs(v.spd - top * 340.3) < 0.02, id); }
      for(const [id, top] of [['gt', 115], ['spyder', 75], ['suv', 65]]){ v = await drive(base({ k:'car', id, y:7, mach:30, spd:10209 })); assert.equal(v.spd, top, id); assert.equal(v.mach, 0, id); }
      // the edge of the world, up and down
      v = await drive(base({ x:9e9, y:9e9, z:-9e9, ry:100 })); { const G = require('../public/rbx/lobby-avenue-gen.js'); G.grow((await api('GET', '/api/lands')).data.count); const e = Math.max(4600000, Math.round((G.EDGE + 10000) * 100) / 100); assert.deepEqual([v.x, v.y, v.z], [e, 65000, -e]); } assert.ok(Math.abs(v.ry) <= Math.PI + 1e-3);
      v = await drive(base({ y:-9e9 })); assert.equal(v.y, -50);
      // made-up vehicles are dropped without a word
      for(const bad of [base({ id:'ufo' }), base({ id:'constructor' }), base({ id:'gt' }), base({ k:'car' }), base({ k:'boat' }), base({ x:'12' }), base({ y:null }), base({ rx:'NaN' }), 'm30', 7, [], {}]) assert.equal(await drive(bad), undefined, JSON.stringify(bad));
      // nothing extra gets through with a good one
      v = await drive(base({ name:'<img>', owner:{ admin:true } })); assert.deepEqual(Object.keys(v).sort(), ['ab','id','k','lt','mach','rx','ry','rz','smk','spd','x','y','z']);
      // knocked-out state and stats still travel beside it
      b.inbox.length = 0; a.send({ t:'pstate', dead:false, stats:{ Stage:2 } }); await wait(100);
      let m = b.inbox.find(x => x.t==='pstate'); assert.equal(m.stats.Stage, 2); assert.equal(m.veh.id, 'm30');
      // someone who arrives later sees the plane that's already up there; other games hear nothing
      const late = await wsClient(); late.send({ t:'hello', name:'Late' }); late.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'lobby' }); await wait(200);
      assert.ok(late.inbox.some(x => x.t==='pstate' && x.veh && x.veh.id==='m30'));
      assert.ok(!far.inbox.some(x => x.t==='pstate'));
      // 20 a second is plenty
      await wait(1600); b.inbox.length = 0; for(let i = 0; i < 200; i++) a.send({ t:'pstate', veh: base({ x:i }) }); await wait(250);
      const n = b.inbox.filter(x => x.t==='pstate').length; assert.ok(n >= 25 && n <= 45, 'flood: ' + n + ' got through');
      // getting out
      await wait(300); assert.equal(await drive(null), null); assert.equal(await drive(null), undefined);
      // and there's nothing to fly outside the lobby
      assert.ok(await drive(base({}))); a.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'play:sky' }); await wait(150);
      const j = far.inbox.filter(x => x.t==='player_join_world' && x.name==='Pilot').pop(); assert.ok(j && !(j.pstate && j.pstate.veh));
      far.inbox.length = 0; a.send({ t:'pstate', veh: base({}) }); await wait(150); assert.ok(!far.inbox.some(x => x.t==='pstate'));
      [a, b, far, late].forEach(c => c.ws.close()); await wait(100);
    });
    await check('Lobby Avenue: a RiftStrider\'s rifts reach everyone in the lobby, only near its own plane, and not too many', async ()=>{
      const { cleanRift } = require('../vehicles'), veh = { id:'rift', x:1000, y:12, z:-2000, ry:0.5 }, fx = (o, v)=> cleanRift(Object.assign({ phase:'open', x:1010.04, y:20, z:-1990 }, o), v === undefined ? veh : v);
      assert.deepEqual(fx({}), { phase:'open', x:1010, y:20, z:-1990, ry:0.5 }); assert.equal(fx({ phase:'arrive', y:9e9 }).y, 12000); assert.equal(fx({ y:-50 }).y, 0);
      for(const [o, v] of [[{ phase:'boom' }], [{ phase:undefined }], [{ x:'5' }], [{ y:NaN }], [{ z:Infinity }], [{ x:9000 }], [{}, null], [{}, { id:'x9', x:1000, y:0, z:-2000, ry:0 }]]) assert.equal(fx(o, v), null, JSON.stringify(o));
      assert.equal(cleanRift(null, veh), null); { const edge = { id:'rift', x:1e8, y:0, z:0, ry:0 }; assert.equal(cleanRift({ phase:'open', x:1e8, y:5, z:0 }, edge), null); }   // (held to the edge of the world, that's a long way from there)
      const a = await wsClient(), b = await wsClient(), far = await wsClient(); a.send({ t:'hello', name:'Rifter' }); b.send({ t:'hello', name:'Watcher2' }); far.send({ t:'hello', name:'Elsewhere2' });
      a.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'lobby' }); b.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'lobby' }); far.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'play:sky' }); await wait(200);
      const got = (c)=> c.inbox.filter(x => x.t==='lobby_rift_fx'), rift = (o)=> a.send(Object.assign({ t:'lobby_rift_fx', phase:'open', x:-700, y:15, z:430 }, o)), plane = (x, y, z, id)=> a.send({ t:'pstate', veh:{ k:'plane', id: id || 'rift', x, y, z, rx:0, ry:1.25, rz:0, spd:80, mach:0.2, ab:1, smk:0, lt:0 } });
      rift({}); await wait(120); assert.equal(got(b).length, 0, 'on foot');
      plane(-650, 4, 430, 'x9'); await wait(60); rift({}); await wait(120); assert.equal(got(b).length, 0, 'in another plane');
      plane(-650, 4, 430); await wait(60); rift({ evil:'<img>', ry:99 }); await wait(120); const m = got(b).pop(); assert.ok(m); assert.deepEqual(Object.keys(m).sort(), ['id','phase','ry','t','x','y','z']); assert.deepEqual([m.phase, m.x, m.y, m.z, m.ry], ['open', -700, 15, 430, 1.25]); assert.equal(got(a).length, 0); assert.equal(got(far).length, 0);
      // out of the other side, a thousand km away: where the plane is now, and nowhere else
      plane(1400000, 34000, -260000); await wait(60); rift({ phase:'arrive' }); rift({ phase:'arrive', x:1400100, y:2300, z:-260050 }); await wait(150); const n = got(b).slice(1); assert.equal(n.length, 1); assert.deepEqual([n[0].phase, n[0].x, n[0].y, n[0].z], ['arrive', 1400100, 2300, -260050]);
      b.inbox.length = 0; for(let i = 0; i < 60; i++) rift({ phase:'arrive', x:1400000 + i, y:2000, z:-260000 }); await wait(250); assert.ok(got(b).length >= 1 && got(b).length <= 4, 'flood: ' + got(b).length + ' got through');
      [a, b, far].forEach(c => c.ws.close()); await wait(100);
    });
    await check('every game is in the catalogue: NeoNitro too, with its players and votes', async ()=>{
      const list = (await api('GET', '/api/games')).data;
      assert.deepEqual(list.slice(0, 4).map(g => g.key), ['lobby', 'sky', 'battle', 'race']);
      const u = await api('POST', '/api/auth/register', { username:'racer1', password:'secret123' });
      assert.equal((await api('POST', '/api/games/race/vote', { v:1 }, u.data.token)).data.up, 1);
      const get = async (k)=> (await api('GET', '/api/games')).data.find(g => g.key===k), r0 = await get('race'), t0 = await get('battle');
      const a = await wsClient(); a.send({ t:'hello', name:'x', session:u.data.token });
      a.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'race' }); await wait(150);
      let r = await get('race'); assert.equal(r.playing, r0.playing + 1); assert.equal(r.visits, r0.visits + 1);
      // Thunder Battle announces itself as "tb": it counts there, and for the quest
      a.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'tb' }); await wait(150);
      r = await get('battle'); assert.equal(r.playing, t0.playing + 1); assert.equal(r.visits, t0.visits + 1); assert.equal((await get('race')).playing, r0.playing);
      const me = (await api('GET', '/api/me', null, u.data.token)).data.user; assert.ok(me.quests.find(q => q.id==='thunder_rookie').canClaim);
      a.ws.close(); await wait(100);
    });
    await check('script animations reach others in the same game, checked and capped', async ()=>{
      const a = await wsClient(), b = await wsClient(), far = await wsClient();
      a.send({ t:'hello', name:'Dancer' }); b.send({ t:'hello', name:'Watcher' }); far.send({ t:'hello', name:'Elsewhere' });
      a.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'play:anim1' });
      b.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'play:anim1' });
      far.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'play:other' });
      await wait(200);
      const good = { id:3, d:{ len:1, k:[ { t:0, e:5, j:{ ra:[0,0,0] } }, { t:1, e:5, j:{ ra:[165,0,9999] }, l:50 } ] }, loop:true, speed:99, w:0.5, prio:3, pos:0.2 };
      a.send({ t:'anim', tracks:[ good,
        { id:4, d:{ len:1, k:[ { t:0, j:{ evil:[1,2,3] } } ] } },          // not a joint
        { id:5, d:{ len:1, k:[ { t:1 }, { t:0 } ] } },                    // out of order
        { id:'x', d:good.d }, ...Array(10).fill(good) ] });
      await wait(200);
      const m = b.inbox.find(x => x.t === 'anim');
      assert.ok(m, 'watcher gets it');
      assert.equal(m.tracks.length, 5);                                  // only the first 8 are looked at; 3 of those were bad
      assert.equal(m.tracks[0].id, 3);
      assert.deepEqual(m.tracks[0].d.k[1].j.ra, [165, 0, 1440]);          // angles capped
      assert.equal(m.tracks[0].d.k[1].l, 10);                             // lift capped
      assert.equal(m.tracks[0].speed, 10);                                // speed capped
      assert.ok(!m.tracks.some(t => t.id === 4 || t.id === 5));          // bad ones dropped
      assert.ok(!far.inbox.some(x => x.t === 'anim'), 'other games don\'t get it');
      // someone joining later sees it too
      const late = await wsClient();
      late.send({ t:'hello', name:'Late' }); late.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'play:anim1' });
      await wait(200);
      assert.ok(late.inbox.some(x => x.t === 'anim' && x.tracks.length && x.tracks[0].id === 3), 'late joiner gets the current animation');
      // too big, or too often: dropped
      b.inbox.length = 0;
      a.send({ t:'anim', tracks:[ { id:9, d:{ len:1, k: Array(200).fill(0).map((_, i) => ({ t: i / 200, j:{ h:[123.45,123.45,123.45], t:[123.45,123.45,123.45], b:[123.45,123.45,123.45], la:[123.45,123.45,123.45], ra:[123.45,123.45,123.45], ll:[123.45,123.45,123.45], rl:[123.45,123.45,123.45] } })) } } ] });
      for(let i = 0; i < 30; i++) a.send({ t:'anim', tracks:[] });
      await wait(250);
      assert.ok(!b.inbox.some(x => x.t === 'anim' && x.tracks.some(t => t.id === 9)), 'oversized message dropped');
      assert.ok(b.inbox.filter(x => x.t === 'anim').length <= 11, 'flood is rate limited');
      // leaving for another game clears it
      a.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'play:other' });
      await wait(150);
      const later = await wsClient();
      later.send({ t:'hello', name:'Later' }); later.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'play:other' });
      await wait(200);
      assert.ok(!later.inbox.some(x => x.t === 'anim' && x.tracks.length), 'a new game starts with no animation');
      [a, b, far, late, later].forEach(c => c.ws.close());
    });
    await check('game saves: each account keeps its own progress per game, with limits', async ()=>{
      const game = (await api('POST', '/api/worlds', { name:'Coins', blocks:[] }, token)).data.id;
      const game2 = (await api('POST', '/api/worlds', { name:'Other', blocks:[] })).data.id;
      const other = (await api('POST', '/api/auth/register', { username:'saver2', password:'secret123' })).data.token;
      // needs an account, and a real game
      assert.equal((await api('GET', '/api/saves/' + game)).status, 401);
      assert.equal((await api('GET', '/api/saves/99999', null, token)).status, 404);
      assert.equal((await api('GET', '/api/saves/..%2F..%2Fusers', null, token)).status, 404);
      // nothing saved yet
      let r = await api('GET', '/api/saves/' + game, null, token);
      assert.equal(r.status, 200); assert.equal(r.data.data, null);
      // save, then load it back
      const data = { PlayerData: { 'Player_{me}': { Coins: 42, Items: ['sword'] } } };
      r = await api('PUT', '/api/saves/' + game, { data }, token);
      assert.equal(r.status, 200); assert.ok(r.data.updatedAt > 0);
      r = await api('GET', '/api/saves/' + game, null, token);
      assert.deepEqual(r.data.data, data);
      // another account and another game don't see it
      assert.equal((await api('GET', '/api/saves/' + game, null, other)).data.data, null);
      assert.equal((await api('GET', '/api/saves/' + game2, null, token)).data.data, null);
      // bad shapes and too much data are refused (and don't replace the good save)
      assert.equal((await api('PUT', '/api/saves/' + game, { data:[1,2] }, token)).status, 400);
      assert.equal((await api('PUT', '/api/saves/' + game, { data:'hi' }, token)).status, 400);
      assert.equal((await api('PUT', '/api/saves/' + game, { data:{ big:'x'.repeat(60000) } }, token)).status, 413);
      assert.deepEqual((await api('GET', '/api/saves/' + game, null, token)).data.data, data);
      // a burst of numbered writes from one play session: whatever order they arrive in, the newest wins
      const puts = []; for(let i = 1; i <= 8; i++) puts.push(api('PUT', '/api/saves/' + game, { data:{ n: i }, sid:'burst1', rev: i }, other));
      await Promise.all(puts);
      assert.deepEqual((await api('GET', '/api/saves/' + game, null, other)).data.data, { n: 8 });
      // within one play session, an older write that arrives late doesn't replace a newer one
      assert.equal((await api('PUT', '/api/saves/' + game2, { data:{ v:'new' }, sid:'abc123', rev:5 }, token)).status, 200);
      r = await api('PUT', '/api/saves/' + game2, { data:{ v:'old' }, sid:'abc123', rev:4 }, token);
      assert.equal(r.status, 200); assert.equal(r.data.stale, true);
      assert.deepEqual((await api('GET', '/api/saves/' + game2, null, token)).data.data, { v:'new' });
      assert.equal((await api('PUT', '/api/saves/' + game2, { data:{ v:'next visit' }, sid:'zzz999', rev:1 }, token)).status, 200);
      assert.deepEqual((await api('GET', '/api/saves/' + game2, null, token)).data.data, { v:'next visit' });
      // saving too often is slowed down
      let limited = false;
      for(let i = 0; i < 40 && !limited; i++) limited = (await api('PUT', '/api/saves/' + game, { data:{ i } }, other)).status === 429;
      assert.ok(limited, 'rate limited');
      // on disk: one file per account per game, inside data/saves
      const f = path.join(TMP, 'data', 'saves', 'u' + reg.data.user.id, game + '.json');
      assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')).data, data);
    });
    await check('paid items: creators sell passes + products for tokens and earn 70%', async ()=>{
      const reg2 = async (name)=> (await api('POST', '/api/auth/register', { username:name, password:'secret123' })).data;
      const me = async (tok)=> (await api('GET', '/api/me', null, tok)).data.user || (await api('GET', '/api/me', null, tok)).data;
      const creator = await reg2('maker1'), buyer = await reg2('buyer1'), other = await reg2('nosy1');
      await api('POST', '/api/quests/welcome/claim', null, buyer.token);   // buyer: 50 tokens
      const game = (await api('POST', '/api/worlds', { name:'Shop Game', blocks:[] }, creator.token)).data.id;
      const anon = (await api('POST', '/api/worlds', { name:'No Owner', blocks:[] })).data.id;
      const P = (p)=> '/api/market' + p;
      // only the creator adds items; a game published without an account can't sell
      assert.equal((await api('POST', P('/games/' + game + '/items'), { kind:'pass', name:'VIP', price:30 }, other.token)).status, 403);
      assert.equal((await api('POST', P('/games/' + game + '/items'), { kind:'pass', name:'VIP', price:30 })).status, 401);
      assert.equal((await api('POST', P('/games/' + anon + '/items'), { kind:'pass', name:'VIP', price:30 }, creator.token)).status, 403);
      // checks on what an item can be
      assert.equal((await api('POST', P('/games/' + game + '/items'), { kind:'hat', name:'X', price:5 }, creator.token)).status, 400);
      assert.equal((await api('POST', P('/games/' + game + '/items'), { kind:'pass', name:'  ', price:5 }, creator.token)).status, 400);
      assert.equal((await api('POST', P('/games/' + game + '/items'), { kind:'pass', name:'X', price:0 }, creator.token)).status, 400);
      assert.equal((await api('POST', P('/games/' + game + '/items'), { kind:'pass', name:'X', price:2.5 }, creator.token)).status, 400);
      assert.equal((await api('POST', P('/games/' + game + '/items'), { kind:'pass', name:'X', price:5, image:'notapicture1234' }, creator.token)).status, 400);
      const vip = (await api('POST', P('/games/' + game + '/items'), { kind:'pass', name:'<b>VIP</b>', desc:'Run faster', price:30 }, creator.token)).data;
      const coins = (await api('POST', P('/games/' + game + '/items'), { kind:'product', name:'100 Coins', price:10 }, creator.token)).data;
      assert.match(vip.id, /^\d+$/); assert.equal(vip.name, 'bVIP/b'); assert.equal(vip.onSale, true);
      // anyone sees the list; only the creator sees sales
      let list = (await api('GET', P('/games/' + game))).data;
      assert.equal(list.items.length, 2); assert.equal(list.items[0].sales, undefined); assert.equal(list.creator, false);
      assert.equal((await api('GET', P('/games/' + game), null, creator.token)).data.items[0].sales, 0);
      // buying: price shown must match, tokens move 30 → creator gets 21 (70%)
      const before = (await me(creator.token)).tokens;
      assert.equal((await api('POST', P('/items/' + vip.id + '/buy'), { price:25 }, buyer.token)).status, 409);
      let r = await api('POST', P('/items/' + vip.id + '/buy'), { price:30 }, buyer.token);
      assert.equal(r.status, 200); assert.equal(r.data.charged, 30); assert.equal(r.data.user.tokens, 20);
      assert.equal((await me(creator.token)).tokens, before + 21);
      assert.equal((await api('POST', P('/items/' + vip.id + '/buy'), { price:30 }, buyer.token)).status, 400);   // already own it
      let mine = (await api('GET', P('/games/' + game + '/mine'), null, buyer.token)).data;
      assert.deepEqual(mine.passes, [vip.id]);
      // not enough tokens
      const pricey = (await api('POST', P('/games/' + game + '/items'), { kind:'pass', name:'Mega', price:500 }, creator.token)).data;
      r = await api('POST', P('/items/' + pricey.id + '/buy'), { price:500 }, buyer.token);
      assert.equal(r.status, 400); assert.match(r.data.error, /Not enough tokens — you need 480 more/);
      // products: bought again and again, each one a receipt the game hands out
      r = await api('POST', P('/items/' + coins.id + '/buy'), { price:10 }, buyer.token);
      assert.equal(r.status, 200); assert.ok(r.data.receipt.id);
      const rid = r.data.receipt.id;
      assert.equal((await api('POST', P('/items/' + coins.id + '/buy'), { price:10 }, buyer.token)).status, 200);
      mine = (await api('GET', P('/games/' + game + '/mine'), null, buyer.token)).data;
      assert.equal(mine.receipts.length, 2);
      assert.equal((await api('POST', P('/receipts/' + rid + '/granted'), null, other.token)).status, 404);   // not theirs
      assert.equal((await api('POST', P('/receipts/' + rid + '/granted'), null, buyer.token)).status, 200);
      mine = (await api('GET', P('/games/' + game + '/mine'), null, buyer.token)).data;
      assert.equal(mine.receipts.length, 1);
      assert.equal((await me(buyer.token)).tokens, 0);
      // too many purchases the game hasn't handed out yet: no more for now
      const rich = (await api('POST', '/api/auth/login', { username:'richkid1', password:'secret123' })).data;
      for(let i = 0; i < 5; i++) await api('POST', P('/items/' + coins.id + '/buy'), { price:10 }, rich.token);
      r = await api('POST', P('/items/' + coins.id + '/buy'), { price:10 }, rich.token);
      assert.equal(r.status, 400); assert.match(r.data.error, /hasn't handed out your last purchases/);
      // unlimited-token accounts and the creator buying their own: free, and nobody earns from it
      const c1 = (await me(creator.token)).tokens;
      assert.equal((await api('POST', P('/items/' + pricey.id + '/buy'), { price:500 }, rich.token)).data.charged, 0);
      assert.equal((await api('POST', P('/items/' + pricey.id + '/buy'), { price:500 }, creator.token)).data.charged, 0);
      assert.equal((await me(creator.token)).tokens, c1);
      // the creator's sales: 1 VIP (21) + 2 coins (7 each) — free buys aren't counted
      list = (await api('GET', P('/games/' + game), null, creator.token)).data;
      const byName = Object.fromEntries(list.items.map(i => [i.name, i]));
      assert.equal(byName['bVIP/b'].sales, 1); assert.equal(byName['bVIP/b'].earned, 21);
      assert.equal(byName['100 Coins'].sales, 2); assert.equal(byName['100 Coins'].earned, 14);
      assert.equal(byName.Mega.sales, 0);
      // editing: price changes, off sale; only the creator
      assert.equal((await api('PUT', P('/items/' + vip.id), { price:40 }, other.token)).status, 403);
      assert.equal((await api('PUT', P('/items/' + vip.id), { price:40, onSale:false }, creator.token)).data.price, 40);
      assert.equal((await api('POST', P('/items/' + vip.id + '/buy'), { price:40 }, other.token)).status, 400);    // off sale
      assert.deepEqual((await api('GET', P('/games/' + game + '/mine'), null, buyer.token)).data.passes, [vip.id]); // buyers keep it
      // delete: only items nobody bought
      assert.equal((await api('DELETE', P('/items/' + vip.id), null, creator.token)).status, 400);
      const unsold = (await api('POST', P('/games/' + game + '/items'), { kind:'pass', name:'Unsold', price:5 }, creator.token)).data;
      assert.equal((await api('DELETE', P('/items/' + unsold.id), null, other.token)).status, 403);
      assert.equal((await api('DELETE', P('/items/' + unsold.id), null, creator.token)).status, 200);
      assert.equal((await api('GET', P('/games/' + game))).data.items.length, 3);
      // unknown game / item
      assert.equal((await api('GET', P('/games/99999'))).status, 404);
      assert.equal((await api('POST', P('/items/99999/buy'), {}, buyer.token)).status, 404);
      // kept on disk
      const disk = JSON.parse(fs.readFileSync(path.join(TMP, 'data', 'market.json'), 'utf8'));
      assert.ok(disk.items.length === 3 && disk.owned[buyer.user.id].includes(vip.id));
    });
    await check('animation packs: sold in the shop, shown on you only when you own them', async ()=>{
      const packs = (await api('GET', '/api/shop')).data.filter(i => i.kind === 'anim');
      assert.ok(packs.length >= 8 && packs.every(p => /^anim_/.test(p.id) && p.price > 0));
      const rich = (await api('POST', '/api/auth/login', { username:'richkid1', password:'secret123' })).data;
      assert.equal((await api('POST', '/api/shop/buy/anim_ninja', null, rich.token)).status, 200);
      const a = await wsClient(), b = await wsClient();
      a.send({ t:'hello', session: rich.token, avatar:{ animPack:'anim_ninja', accessories:['anim_ninja'] } });
      b.send({ t:'hello', session: token, avatar:{ animPack:'anim_robot' } }); // shopper1 doesn't own it
      await wait(300);
      const joinA = b.inbox.find(m => m.t==='player_join' && m.name==='richkid1');
      assert.equal(joinA.avatar.animPack, 'anim_ninja');
      assert.deepEqual(joinA.avatar.accessories, []);       // a pack isn't something you wear on your head
      const joinB = a.inbox.find(m => m.t==='player_join' && m.name==='shopper1');
      assert.equal(joinB.avatar.animPack, null);
      a.ws.close(); b.ws.close();
    });
    await check('only real, self-contained .glb files and safe avatar fields get through', async ()=>{
      const maker = (await api('POST', '/api/auth/register', { username:'ugcmaker', password:'secret123' })).data;
      const bad = async (fields, glb, png, re)=>{ const r = await ugcUpload(maker.token, fields, glb, png); assert.equal(r.status, 400, JSON.stringify(r.data)); assert.match(r.data.error, re); };
      await bad({ kind:'hat', name:'X', price:'5' }, Buffer.from('not a glb at all, just text here!!'), undefined, /isn't a \.glb/);
      await bad({ kind:'hat', name:'X', price:'5' }, makeGlb({ uri:'https://evil.example/x.bin' }), undefined, /outside files/);
      await bad({ kind:'hat', name:'X', price:'5' }, makeGlb(), Buffer.from('nope'), /picture/);
      await bad({ kind:'sword', name:'X', price:'5' }, makeGlb(), undefined, /Pick what it is/);
      await bad({ kind:'hat', name:'  ', price:'5' }, makeGlb(), undefined, /name/);
      await bad({ kind:'hat', name:'X', price:'-3' }, makeGlb(), undefined, /Prices/);
      assert.equal((await ugcUpload(null, { kind:'hat', name:'X', price:'5' }, makeGlb())).status, 401);
      // your own avatar upload gets the same .glb check
      const fd = new FormData(); fd.append('model', new Blob([makeGlb({ uri:'http://x/y.bin' })]), 'a.glb');
      const r = await fetch(BASE + '/api/avatar', { method:'POST', headers:{ authorization:'Bearer ' + maker.token }, body: fd });
      assert.equal(r.status, 400);
      // a guest can't point other players at any model they like
      const a = await wsClient(), b = await wsClient();
      a.send({ t:'hello', name:'sneaky', avatar:{ customSkin:'uploaded', uploadedAvatarUrl:'https://evil.example/x.glb', junk:'x'.repeat(5000) } });
      b.send({ t:'hello', name:'watcher' });
      await wait(300);
      const join = b.inbox.find(m => m.t==='player_join' && m.name==='sneaky');
      assert.equal(join.avatar.uploadedAvatarUrl, null);
      assert.equal(join.avatar.junk, undefined);
      a.ws.close(); b.ws.close();
    });
    await check('UGC: upload, shop, buy (creator earns 70%), free items, wearing, off sale, delete', async ()=>{
      const maker = (await api('POST', '/api/auth/login', { username:'ugcmaker', password:'secret123' })).data;
      const fit = { s:0.6, x:0, y:0.4, z:0, ry:0.5, extra:'dropped' };
      const hat = await ugcUpload(maker.token, { kind:'hat', name:'Cool <b>Hat</b>', price:'30', fit }, makeGlb());
      assert.equal(hat.status, 200, JSON.stringify(hat.data));
      assert.equal(hat.data.item.name, 'Cool bHat/b');
      assert.deepEqual(hat.data.item.fit, { s:0.6, x:0, y:0.4, z:0, ry:0.5 });
      assert.ok(hat.data.user.inventory.includes(hat.data.item.id));   // the creator owns it
      const body = (await ugcUpload(maker.token, { kind:'body', name:'Robo Body', price:'0' }, makeGlb())).data.item;
      assert.equal(body.fit, null);
      const list = (await api('GET', '/api/ugc')).data;
      assert.deepEqual(list.map(i => i.name), ['Cool bHat/b', 'Robo Body']);
      const glb = await fetch(BASE + list[0].model);
      assert.equal(glb.status, 200); assert.equal(glb.headers.get('content-type'), 'model/gltf-binary');
      assert.equal((await fetch(BASE + list[0].thumb)).headers.get('content-type'), 'image/png');
      assert.equal((await fetch(BASE + '/api/ugc/file/ugc_999.glb')).status, 404);
      assert.equal((await fetch(BASE + '/api/ugc/file/..%2Fusers.json')).status, 404);
      // a buyer with 50 tokens (welcome gift)
      const buyer = (await api('POST', '/api/auth/register', { username:'buyer9', password:'secret123' })).data;
      await api('POST', '/api/quests/welcome/claim', null, buyer.token);
      const bought = await api('POST', '/api/ugc/' + hat.data.item.id + '/buy', null, buyer.token);
      assert.equal(bought.status, 200);
      assert.equal(bought.data.user.tokens, 20);
      assert.equal((await api('POST', '/api/ugc/' + hat.data.item.id + '/buy', null, buyer.token)).status, 400); // already own it
      const got = await api('POST', '/api/ugc/' + body.id + '/buy', null, buyer.token);  // free
      assert.equal(got.data.user.tokens, 20);
      const mine = (await api('GET', '/api/ugc/mine', null, maker.token)).data;
      const h = mine.find(i => i.id === hat.data.item.id);
      assert.equal(h.sales, 1); assert.equal(h.earned, 21);
      assert.equal((await api('GET', '/api/me', null, maker.token)).data.user.tokens, 21);
      // wearing: owned UGC accessories show; a UGC body becomes the model others load
      const a = await wsClient(), b = await wsClient();
      a.send({ t:'hello', session: buyer.token, avatar:{ customSkin: body.id, accessories:[hat.data.item.id, 'ugc_999'] } });
      b.send({ t:'hello', session: token, avatar:{ customSkin: body.id, accessories:[hat.data.item.id] } }); // shopper1 owns neither
      await wait(300);
      const ja = b.inbox.find(m => m.t==='player_join' && m.name==='buyer9');
      assert.deepEqual(ja.avatar.accessories, [hat.data.item.id]);
      assert.equal(ja.avatar.customSkin, body.id);
      assert.equal(ja.avatar.uploadedAvatarUrl, '/api/ugc/file/' + body.id + '.glb');
      const jb = a.inbox.find(m => m.t==='player_join' && m.name==='shopper1');
      assert.deepEqual(jb.avatar.accessories, []); assert.equal(jb.avatar.customSkin, null);
      a.ws.close(); b.ws.close();
      // creator controls: only the creator; off sale stops buying, owners keep it
      assert.equal((await api('PUT', '/api/ugc/' + hat.data.item.id, { price:5 }, buyer.token)).status, 403);
      assert.equal((await api('PUT', '/api/ugc/' + hat.data.item.id, { onSale:false, price:45 }, maker.token)).data.item.price, 45);
      const third = (await api('POST', '/api/auth/register', { username:'third9', password:'secret123' })).data;
      assert.match((await api('POST', '/api/ugc/' + hat.data.item.id + '/buy', null, third.token)).data.error, /off sale/);
      // delete: not once people own it (unless an admin takes it down)
      assert.equal((await api('DELETE', '/api/ugc/' + hat.data.item.id, null, maker.token)).status, 400);
      const solo = (await ugcUpload(maker.token, { kind:'back', name:'Wings', price:'10', fit:{ s:0.8 } }, makeGlb())).data.item;
      assert.equal((await api('DELETE', '/api/ugc/' + solo.id, null, buyer.token)).status, 403);
      assert.equal((await api('DELETE', '/api/ugc/' + solo.id, null, maker.token)).status, 200);
      const td = await fetch(BASE + '/api/ugc/' + hat.data.item.id, { method:'DELETE', headers:{ 'x-admin-password':'test-admin-secret-42' } });
      assert.equal(td.status, 200);
      assert.equal((await fetch(BASE + '/api/ugc/file/' + hat.data.item.id + '.glb')).status, 404);
      assert.deepEqual((await api('GET', '/api/ugc')).data.map(i => i.id), [body.id]);
      const c = await wsClient(), d = await wsClient();
      c.send({ t:'hello', session: buyer.token, avatar:{ accessories:[hat.data.item.id] } });
      d.send({ t:'hello', name:'w2' });
      await wait(300);
      assert.deepEqual(d.inbox.find(m => m.t==='player_join' && m.name==='buyer9').avatar.accessories, []); // taken down: gone for everyone
      c.ws.close(); d.ws.close();
      // kept on disk
      const disk = JSON.parse(fs.readFileSync(path.join(TMP, 'data', 'ugc.json'), 'utf8'));
      assert.deepEqual(disk.items.map(i => i.id), [body.id]);
    });
    await check('the Storm lobby event: only admins run it, everyone hears, it sticks', async ()=>{
      assert.deepEqual(Object.assign({}, (await api('GET', '/api/lobby-event')).data, { now: 0 }), { phase:'idle', at:0, now:0 });
      const a = await wsClient(), b = await wsClient();
      await wait(150);
      const welcome = b.inbox.find(m => m.t === 'welcome');
      assert.equal(welcome.lobbyEvent.phase, 'idle'); assert.equal(typeof welcome.lobbyEvent.now, 'number');
      a.send({ t:'hello', name:'boss' }); b.send({ t:'hello', name:'fan' });
      b.send({ t:'lobby_event_admin', action:'schedule', seconds: 60 });       // not an admin: ignored
      await wait(200);
      assert.equal((await api('GET', '/api/lobby-event')).data.phase, 'idle');
      a.send({ t:'admin_auth', pass:'test-admin-secret-42' });
      await wait(150);
      a.send({ t:'lobby_event_admin', action:'schedule', seconds: 2 });         // too soon: ignored
      a.send({ t:'lobby_event_admin', action:'schedule', seconds: 600 });
      await wait(250);
      const ev = b.inbox.filter(m => m.t === 'lobby_event').pop();
      assert.equal(ev.phase, 'scheduled'); assert.ok(Math.abs(ev.at - (Date.now() + 600000)) < 5000);
      assert.ok(b.inbox.some(m => m.t === 'chat' && /THE STORM/.test(m.text) && /10 minutes/.test(m.text)));
      a.send({ t:'lobby_event_admin', action:'skip' });
      await wait(200);
      assert.equal(b.inbox.filter(m => m.t === 'lobby_event').pop().phase, 'done');
      assert.equal(JSON.parse(fs.readFileSync(path.join(TMP, 'data', 'lobby_event.json'), 'utf8')).phase, 'done');
      // presence anims (swim / boat / plane) pass through, but only real-looking names
      a.send({ t:'presence', x:1, y:1, z:1, ry:0, anim:'boat'.repeat(20), world:'lobby' });
      b.send({ t:'presence', x:2, y:1, z:2, ry:0, anim:'idle', world:'lobby' });
      await wait(200);
      a.send({ t:'presence', x:1, y:1, z:1, ry:0, anim:'boat'.repeat(20), world:'lobby' });
      await wait(200);
      const pr = b.inbox.filter(m => m.t === 'presence').pop();
      assert.equal(pr.anim, 'idle');   // (too long to be a real animation name: dropped)
      a.send({ t:'lobby_event_admin', action:'reset' });
      await wait(200);
      assert.equal((await api('GET', '/api/lobby-event')).data.phase, 'idle');
      a.ws.close(); b.ws.close();
    });

    // ---------------------------------------------------------------- NeoConnect
    const nc1 = (await api('POST', '/api/auth/register', { username:'caller_one', password:'secret123' })).data.token;
    const nc2 = (await api('POST', '/api/auth/register', { username:'callee_two', password:'secret123' })).data.token;
    const nc3 = (await api('POST', '/api/auth/register', { username:'third_wheel', password:'secret123' })).data.token;
    const ncHello = async (token, name)=>{ const c = await wsClient(); c.send({ t:'hello', name: name || 'x', session: token || null, avatar:{ shirt:'#ff0000' } }); await wait(200); c.me = c.inbox.find(m => m.t==='nc_inbox').me; return c; };
    const last = (c, t)=> c.inbox.filter(m => m.t===t).pop();
    let K1, K2;
    await check('NeoConnect: everyone gets a contact key, and players see each other\'s', async ()=>{
      const a = await ncHello(nc1), g = await ncHello(null, 'GuestGuy');
      K1 = a.me;
      assert.match(a.me, /^u:\d+$/);
      assert.match(g.me, /^g:p\d+_/);
      const j = g.inbox.find(m => m.t==='welcome').players.find(p => p.name==='caller_one');
      assert.equal(j.ck, a.me);
      const j2 = a.inbox.find(m => m.t==='player_join' && m.name==='GuestGuy');
      assert.equal(j2.ck, g.me);
      a.ws.close(); g.ws.close(); await wait(100);
    });
    await check('NeoConnect: find someone by username and message them live', async ()=>{
      const a = await ncHello(nc1), b = await ncHello(nc2);
      K2 = b.me;
      a.send({ t:'nc_lookup', name:'CALLEE_TWO' });
      a.send({ t:'nc_lookup', name:'nobody_here' });
      await wait(150);
      const looks = a.inbox.filter(m => m.t==='nc_lookup');
      assert.equal(looks[0].contact.key, K2); assert.equal(looks[0].contact.online, true); assert.equal(looks[0].contact.name, 'callee_two');
      assert.equal(looks[1].contact, null);
      a.send({ t:'nc_send', to:K2, text:'  hey there!\u0007  ', ref:'r1' });
      await wait(150);
      const got = last(b, 'nc_msg'), echo = last(a, 'nc_msg');
      assert.equal(got.with, K1); assert.equal(got.msg.text, 'hey there!'); assert.equal(got.contact.name, 'caller_one');
      assert.equal(echo.ref, 'r1'); assert.equal(echo.with, K2); assert.equal(echo.msg.id, got.msg.id);
      // reading it tells the sender
      b.send({ t:'nc_open', with:K1 });
      await wait(150);
      const h = last(b, 'nc_history');
      assert.equal(h.msgs.length, 1); assert.equal(h.contact.key, K1);
      assert.ok(last(a, 'nc_seen').ts >= got.msg.ts);
      // typing dots
      b.send({ t:'nc_typing', to:K1 });
      await wait(100);
      assert.equal(last(a, 'nc_typing').from, K2);
      // empty / too long / to nobody
      a.send({ t:'nc_send', to:K2, text:'   ' });
      a.send({ t:'nc_send', to:'u:99999', text:'hello?', ref:'r2' });
      a.send({ t:'nc_send', to:K2, text:'x'.repeat(5000) });
      await wait(150);
      assert.equal(last(a, 'nc_error').reason, 'not_found');
      assert.equal(last(b, 'nc_msg').msg.text.length, 1000);
      a.ws.close(); b.ws.close(); await wait(100);
    });
    await check('NeoConnect: messages wait for you while you\'re offline', async ()=>{
      const a = await ncHello(nc1);
      a.send({ t:'nc_send', to:K2, text:'you there?' });
      a.send({ t:'nc_send', to:K2, text:'call me 📞' });
      await wait(150);
      const b = await ncHello(nc2);
      const inbox = b.inbox.find(m => m.t==='nc_inbox');
      const row = inbox.list.find(r => r.key===K1);
      assert.equal(row.unread, 3); assert.equal(row.last.text, 'call me 📞'); // (+ the long one from before) assert.equal(row.online, true);
      assert.equal(row.face.shirt, '#ff0000');
      a.send({ t:'nc_inbox' });
      await wait(100);
      assert.equal(last(a, 'nc_inbox').list.find(r => r.key===K2).unread, 0);
      a.ws.close(); b.ws.close(); await wait(100);
    });
    await check('NeoConnect: too many messages too fast get slowed down', async ()=>{
      const a = await ncHello(nc1);
      for(let i=0;i<14;i++) a.send({ t:'nc_send', to:K2, text:'spam ' + i, ref:'s'+i });
      await wait(250);
      assert.equal(a.inbox.filter(m => m.t==='nc_msg').length, 12);
      assert.equal(last(a, 'nc_error').reason, 'slow');
      a.ws.close(); await wait(100);
    });
    await check('NeoConnect: a call rings, connects, relays WebRTC and logs its length', async ()=>{
      const a = await ncHello(nc1), b = await ncHello(nc2), b2 = await ncHello(nc2), c = await ncHello(nc3);
      a.send({ t:'nc_call', to:K2, video:true, ref:'c1' });
      await wait(150);
      const calling = last(a, 'nc_calling');
      assert.equal(calling.ref, 'c1'); assert.equal(calling.video, true);
      const ring = last(b, 'nc_ring'), ring2 = last(b2, 'nc_ring');
      assert.equal(ring.id, calling.id); assert.equal(ring2.id, calling.id); assert.equal(ring.with, K1); assert.equal(ring.contact.name, 'caller_one');
      // someone else can't call them now, or slip into the call
      c.send({ t:'nc_call', to:K2, ref:'c2' });
      c.send({ t:'nc_answer', id: calling.id });
      await wait(150);
      assert.ok(c.inbox.some(m => m.t==='nc_call_end' && m.reason==='busy'));
      assert.ok(c.inbox.some(m => m.t==='nc_call_end' && m.reason==='gone'));
      b.send({ t:'nc_answer', id: calling.id });
      await wait(150);
      assert.equal(last(a, 'nc_answered').id, calling.id);
      assert.equal(last(b2, 'nc_call_end').reason, 'elsewhere'); // the other tab stops ringing
      a.send({ t:'nc_sig', id: calling.id, data:{ sdp:{ type:'offer', sdp:'v=0 fake' } } });
      b.send({ t:'nc_sig', id: calling.id, data:{ candidate:{ candidate:'c', sdpMid:'0' } } });
      c.send({ t:'nc_sig', id: calling.id, data:{ sdp:{ type:'offer', sdp:'evil' } } });
      b2.send({ t:'nc_sig', id: calling.id, data:{ sdp:{ type:'offer', sdp:'evil' } } });
      await wait(150);
      assert.deepEqual(b.inbox.filter(m => m.t==='nc_sig').map(m => m.data.sdp.sdp), ['v=0 fake']);
      assert.equal(a.inbox.filter(m => m.t==='nc_sig').length, 1);
      assert.equal(b2.inbox.filter(m => m.t==='nc_sig').length, 0);
      await wait(1100);
      a.send({ t:'nc_hangup', id: calling.id });
      await wait(150);
      assert.equal(last(b, 'nc_call_end').reason, 'ended');
      const log = last(b, 'nc_msg').msg;
      assert.equal(log.kind, 'call'); assert.equal(log.video, true); assert.ok(log.dur >= 1); assert.equal(log.from, K1);
      [a, b, b2, c].forEach(x => x.ws.close()); await wait(100);
    });
    await check('NeoConnect: declined, missed and dropped calls', async ()=>{
      const a = await ncHello(nc1), b = await ncHello(nc2);
      a.send({ t:'nc_call', to:K2 });
      await wait(120);
      b.send({ t:'nc_decline', id: last(b, 'nc_ring').id });
      await wait(120);
      assert.equal(last(a, 'nc_call_end').reason, 'declined');
      assert.equal(last(a, 'nc_msg').msg.missed, true);
      // the caller gives up
      a.send({ t:'nc_call', to:K2 });
      await wait(120);
      a.send({ t:'nc_hangup', id: last(a, 'nc_calling').id });
      await wait(120);
      assert.equal(last(b, 'nc_call_end').reason, 'cancelled');
      // a live call where one side's connection drops
      a.send({ t:'nc_call', to:K2 });
      await wait(120);
      b.send({ t:'nc_answer', id: last(b, 'nc_ring').id });
      await wait(120);
      b.ws.close();
      await wait(150);
      assert.equal(last(a, 'nc_call_end').reason, 'dropped');
      // nobody to call
      a.send({ t:'nc_call', to:K2 });
      await wait(120);
      assert.equal(last(a, 'nc_call_end').reason, 'offline');
      a.ws.close(); await wait(100);
    });
    await check('NeoConnect: blocking stops messages and calls', async ()=>{
      const a = await ncHello(nc1), b = await ncHello(nc2);
      b.send({ t:'nc_block', with:K1, on:true });
      await wait(120);
      assert.equal(last(b, 'nc_blocked').on, true);
      a.send({ t:'nc_send', to:K2, text:'hello??', ref:'b1' });
      a.send({ t:'nc_call', to:K2 });
      await wait(150);
      assert.equal(last(a, 'nc_error').reason, 'blocked');
      assert.equal(last(a, 'nc_call_end').reason, 'blocked');
      assert.ok(!b.inbox.some(m => m.t==='nc_msg' || m.t==='nc_ring'));
      b.send({ t:'nc_block', with:K1, on:false });
      await wait(120);
      a.send({ t:'nc_send', to:K2, text:'unblocked!' });
      await wait(150);
      assert.equal(last(b, 'nc_msg').msg.text, 'unblocked!');
      a.ws.close(); b.ws.close(); await wait(100);
    });
    await check('NeoConnect: guests can chat while online; their chats end when they leave', async ()=>{
      const a = await ncHello(nc1), g = await ncHello(null, 'Visitor');
      g.send({ t:'nc_send', to:K1, text:'hi from a guest' });
      await wait(150);
      assert.equal(last(a, 'nc_msg').contact.guest, true);
      assert.equal(last(a, 'nc_msg').contact.name, 'Visitor');
      g.ws.close(); await wait(150);
      a.send({ t:'nc_send', to:g.me, text:'still there?', ref:'g1' });
      a.send({ t:'nc_inbox' });
      await wait(150);
      assert.equal(last(a, 'nc_error').reason, 'not_found');
      assert.ok(!last(a, 'nc_inbox').list.some(r => r.key===g.me));
      a.ws.close(); await wait(100);
    });
    await check('NeoConnect: chats between accounts are saved to disk', async ()=>{
      await wait(10500);
      const d = JSON.parse(fs.readFileSync(path.join(TMP, 'data', 'neoconnect.json'), 'utf8'));
      const conv = d.convs.find(c => [c.a, c.b].sort().join() === [K1, K2].sort().join());
      assert.ok(conv.msgs.some(m => m.text==='unblocked!'));
      assert.ok(!d.convs.some(c => c.a.startsWith('g:') || c.b.startsWith('g:')));
      assert.equal(d.faces[K1].shirt, '#ff0000');
    });
    await check('ICE servers for calls', async ()=>{
      const r = await api('GET', '/api/ice');
      assert.ok(r.data.iceServers[0].urls.some(u => u.startsWith('stun:')));
    });
    await check('one party: someone who disconnects is really gone, and somebody real leads it', async ()=>{
      const mk = async (name)=>{ const c = await wsClient(); c.send({ t:'hello', name }); await wait(80); c.id = c.inbox.find(m => m.t==='welcome').id; c.last = (t)=> c.inbox.filter(m => m.t===t).pop(); return c; };
      const a = await mk('Lead'), b = await mk('Two'), c = await mk('Three');
      a.send({ t:'party_create' }); await wait(80); const code = a.last('party_update').code, key = a.last('party_update').key; assert.match(key, /^[0-9a-f]{18}$/);
      for(const p of [b, c]) p.send({ t:'party_join', code: code.toLowerCase() }); await wait(120);
      assert.deepEqual(b.last('party_update').members.map(m => m.name), ['Lead', 'Two', 'Three']); assert.equal(b.last('party_update').leader, a.id);
      assert.notEqual(b.last('party_update').key, key);                                             // (each has a key of their own)
      a.ws.terminate(); await wait(250);
      let u = b.last('party_update'); assert.equal(u.members.length, 2); assert.ok(u.members.some(m => m.id === u.leader), 'the leader is someone who is here');
      // the leader is back within a minute: their place, and the crown
      const a2 = await mk('Lead'); a2.send({ t:'party_join', code, key }); await wait(150);
      u = b.last('party_update'); assert.equal(u.members.length, 3); assert.equal(u.leader, a2.id);
      a2.send({ t:'party_join', code, key }); await wait(80); assert.equal(b.last('party_update').members.length, 3);
      // where everyone is, and who's ready
      b.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'tb' }); b.send({ t:'party_ready', on:true }); await wait(150);
      const m = a2.last('party_update').members.find(x => x.id === b.id); assert.equal(m.world, 'tb'); assert.equal(m.ready, true); assert.equal(m.tb, null);
      // alone, dropped, back: the code still works; left on purpose: it's over, and whoever was invited is told
      b.send({ t:'party_leave' }); c.send({ t:'party_leave' }); await wait(80); const k2 = a2.last('party_update').key; a2.ws.terminate(); await wait(150);
      const a3 = await mk('Lead'); a3.send({ t:'party_join', code, key: k2 }); await wait(120); assert.equal(a3.last('party_update').leader, a3.id);
      a3.send({ t:'party_invite', targetId: b.id }); await wait(100); const inv = b.last('party_invited'); assert.equal(inv.code, code); assert.equal(inv.name, 'Lead'); assert.equal(inv.world, null); assert.equal(a3.last('party_invite_sent').name, 'Two');
      b.send({ t:'party_decline', code, from: a3.id }); await wait(100); assert.equal(a3.last('party_declined').name, 'Two');
      a3.send({ t:'party_invite', targetId: c.id }); await wait(100); a3.send({ t:'party_leave' }); await wait(100); assert.equal(c.last('party_invite_gone').code, code); c.send({ t:'party_join', code }); await wait(80); assert.equal(c.last('party_error').reason, 'not_found');
      // eight at most
      b.send({ t:'party_create' }); await wait(80); const c8 = b.last('party_update').code, more = []; for(let i = 0; i < 8; i++){ const q = await mk('M' + i); q.send({ t:'party_join', code: c8 }); more.push(q); } await wait(150); assert.equal(b.last('party_update').members.length, 8); assert.equal(more[7].last('party_error').reason, 'full');
      [a3, b, c, ...more].forEach(q => q.ws.close()); await wait(100);
    });
    await check('Thunder Battle: a party lands in the same match, and you get the mode you picked', async ()=>{
      const mk = async (name)=>{ const c = await wsClient(); c.send({ t:'hello', name }); await wait(60); c.id = c.inbox.find(m => m.t==='welcome').id; c.last = (t)=> c.inbox.filter(m => m.t===t).pop(); return c; };
      const x = await mk('Stranger'), a = await mk('Lead'), b = await mk('Mate'), c = await mk('Slow');
      // someone's waiting for a Classic match with Hard bots: Ultimate and iPhone Duo players don't end up there
      x.send({ t:'tb_queue', mode:'classic', bots:'hard' }); await wait(60); const rx = x.last('tb_room').id;
      a.send({ t:'party_create' }); await wait(60); const code = a.last('party_update').code; b.send({ t:'party_join', code }); c.send({ t:'party_join', code }); await wait(100);
      a.send({ t:'tb_queue', mode:'duo', bots:'easy' }); await wait(100);
      let r = a.last('tb_room'); assert.notEqual(r.id, rx); assert.equal(r.settings.mode, 'duo'); assert.deepEqual(r.coming.map(q => q.name).sort(), ['Mate', 'Slow']);
      for(const p of [b, c]){ const g = p.last('tb_party_go'); assert.equal(g.mode, 'duo'); assert.equal(g.bots, 'easy'); assert.equal(g.by, 'Lead'); assert.ok(g.startsIn >= 14000); }
      // START NOW waits for who's coming; one arrives, the other isn't coming this time
      a.send({ t:'tb_start' }); await wait(80); assert.ok(!a.last('tb_go')); b.send({ t:'tb_queue', mode:'duo', bots:'easy' }); await wait(80); assert.equal(b.last('tb_room').id, r.id); assert.ok(!a.last('tb_go'));
      assert.equal(a.last('party_update').members.find(m => m.id === b.id).tb, 'queue');
      c.send({ t:'tb_pass' }); await wait(120); assert.equal(a.last('tb_go').seed, b.last('tb_go').seed); assert.equal(a.last('tb_go').roster.length, 2); assert.ok(!c.last('tb_go'));
      assert.equal(c.last('party_update').members.find(m => m.id === a.id).tb, 'match');
      // still in the last match's results: called for the next one all the same
      a.send({ t:'tb_leave' }); await wait(3100); b.inbox.length = 0; a.send({ t:'tb_queue', mode:'ult', bots:'normal' }); await wait(100); assert.equal(b.last('tb_party_go').mode, 'ult');
      // joining the party while it's waiting: called in straight away
      const d = await mk('Late'); d.send({ t:'party_join', code }); await wait(120); assert.equal(d.last('tb_party_go').mode, 'ult');
      // the same mode, other bots: together, with the easier ones
      const y = await mk('Rookie'); y.send({ t:'tb_queue', mode:'classic', bots:'easy' }); await wait(80); assert.equal(y.last('tb_room').id, rx); assert.equal(x.last('tb_room').settings.bots, 'easy');
      [x, a, b, c, d, y].forEach(q => q.ws.close()); await wait(150);
    });
    await check('saving is all or nothing: the old file or the new one, never half', async ()=>{
      const { writeJsonAtomic, readJson, sweepTemp } = require(path.join(TMP, 'store.js')), dir = path.join(TMP, 'store-test'), f = path.join(dir, 'deep', 'a.json');
      writeJsonAtomic(f, { n:1 }); assert.deepEqual(readJson(f, null), { n:1 });                 // (makes its folder)
      writeJsonAtomic(f, { n:2, big:'x'.repeat(300000) }); assert.equal(readJson(f, null).n, 2);
      const loop = {}; loop.me = loop; assert.throws(()=> writeJsonAtomic(f, loop)); assert.throws(()=> writeJsonAtomic(f, undefined)); assert.equal(readJson(f, null).n, 2);
      // the disk refuses the swap: the old one stays, and nothing is left lying around
      const real = fs.renameSync; fs.renameSync = ()=>{ throw new Error('disk says no'); };
      try{ assert.throws(()=> writeJsonAtomic(f, { n:3 }), /disk says no/); }finally{ fs.renameSync = real; }
      assert.equal(readJson(f, null).n, 2); assert.deepEqual(fs.readdirSync(path.dirname(f)), ['a.json']);
      // whoever reads while it's being saved over and over always gets a whole one
      const w = spawn(process.execPath, ['-e', 'const { writeJsonAtomic } = require(process.argv[1]); for(let i = 0; i < 150; i++) writeJsonAtomic(process.argv[2], { n:i, big:String(i).repeat(40000) });', path.join(TMP, 'store.js'), f], { stdio:'ignore' });
      let done = false, reads = 0; w.once('exit', ()=> done = true); while(!done){ const d = JSON.parse(fs.readFileSync(f, 'utf8')); assert.ok(typeof d.n === 'number' && d.big.length); reads++; await wait(1); } assert.ok(reads > 5, 'reads: ' + reads);
      // one that got damaged some other way is kept aside, not saved over
      const err = console.error; console.error = ()=>{}; fs.writeFileSync(f, '{"n":'); try{ assert.deepEqual(readJson(f, { fresh:true }), { fresh:true }); }finally{ console.error = err; }
      const kept = fs.readdirSync(path.dirname(f)).find(x => x.startsWith('a.json.broken-')); assert.equal(fs.readFileSync(path.join(path.dirname(f), kept), 'utf8'), '{"n":');
      fs.writeFileSync(path.join(path.dirname(f), 'a.json.tmp.123.0a1b2c3d'), 'half'); sweepTemp(path.dirname(f)); assert.ok(!fs.readdirSync(path.dirname(f)).some(x => x.includes('.tmp.')));
    });
    await check('the more games, the bigger the continent: every game gets its own land, everyone is told, and it stays', async ()=>{
      const a = await wsClient(), b = await wsClient(); a.send({ t:'hello', name:'Ann' }); b.send({ t:'hello', name:'Bob' }); await wait(250);
      const l0 = (await api('GET', '/api/lands')).data; assert.equal(l0.count, (await api('GET', '/api/worlds')).data.length); assert.deepEqual(l0.lands.map(l => l[0]).sort((x, y) => x - y), l0.lands.map((l, i) => i));
      const pub = await api('POST', '/api/worlds', { name:'Cat <b>Kingdom', authorName:'Lulu', blocks:[[0,0,0,'plastic']], land: 9999 }); assert.equal(pub.status, 200); await wait(200);
      for(const c of [a, b]){ const m = c.inbox.filter(m => m.t === 'land_new'); assert.equal(m.length, 1); assert.equal(m[0].land, l0.count); assert.equal(m[0].id, pub.data.id); assert.ok(!/[<>]/.test(m[0].name) && /Kingdom/.test(m[0].name)); }
      // changing the game brings no more land, and can't move it
      const upd = await fetch(BASE + '/api/worlds/' + pub.data.id, { method:'PUT', headers:{ 'Content-Type':'application/json', 'X-Edit-Key': pub.data.editKey }, body: JSON.stringify({ name:'Cat Kingdom 2', land: 3 }) }); assert.equal(upd.status, 200); await wait(150);
      const l1 = (await api('GET', '/api/lands')).data; assert.equal(l1.count, l0.count + 1); assert.deepEqual(l1.lands.find(l => l[1] === pub.data.id).slice(0, 3), [l0.count, pub.data.id, 'Cat Kingdom 2']); assert.equal(a.inbox.filter(m => m.t === 'land_new').length, 1);
      // and you can stand on it, however far out it is — but not beyond the edge of the world
      const G = require('../public/rbx/lobby-avenue-gen.js'); G.grow(l1.count); const edge = G.EDGE; a.send({ t:'presence', x: edge - 5000, y: 3, z: 0, ry: 0, world:'lobby' }); b.send({ t:'presence', x: 9e9, y: 3, z: 0, ry: 0, world:'lobby' }); await wait(300);
      const c = await wsClient(); c.send({ t:'hello', name:'Cy' }); await wait(200); const who = (n) => c.inbox.filter(m => m.players).pop().players.find(q => q.name === n); assert.equal(who('Ann').x, edge - 5000); assert.ok(Math.abs(who('Bob').x - (edge + 10000)) < 1); c.ws.close();
      a.ws.close(); b.ws.close();
    });
    // ---- countries (countries.js)
    const FLAG = { primary:'#0B7A75', secondary:'#FFFFFF', accent:'#ffd23f', pattern:'sun' }, dataFile = (n)=> path.join(TMP, 'data', n), onDisk = (n)=> JSON.parse(fs.readFileSync(dataFile(n), 'utf8'));
    const people = {}; for(const n of ['landlord_a', 'landlord_b', 'landlord_c']){ const r = await api('POST', '/api/auth/register', { username:n, password:'secret123' }); assert.equal(r.status, 200, JSON.stringify(r.data)); people[n] = r.data; }
    const setTokens = async (t)=>{ await stopServer(srv, 'SIGTERM'); const u = onDisk('users.json'); for(const n in t) u.find(x => x.username === n).tokens = t[n]; fs.writeFileSync(dataFile('users.json'), JSON.stringify(u)); srv = await startServer(); };
    const [la, lb, lc] = ['landlord_a', 'landlord_b', 'landlord_c'].map(n => people[n].token), idOf = (n)=> people[n].user.id, purse = async (t)=> (await api('GET', '/api/me', null, t)).data.user.tokens;
    await setTokens({ landlord_a: 21500, landlord_b: 4999, landlord_c: 60000 });
    const gameA = (await api('POST', '/api/worlds', { name:'Cat Kingdom', blocks:[[0,0,0,'plastic']], authorId: idOf('landlord_b'), lighting:{ sky:'sunset' } }, la)).data.id, gameB = (await api('POST', '/api/worlds', { name:'Dog Park', blocks:[[0,0,0,'plastic']] }, lb)).data.id, gameC = (await api('POST', '/api/worlds', { name:'Third', blocks:[[0,0,0,'plastic']] }, lc)).data.id, guest = (await api('POST', '/api/worlds', { name:'Nobody\'s', authorId:'p_guest', blocks:[[0,0,0,'plastic']] })).data.id;
    const ask = (over)=> Object.assign({ gameKind:'world', gameId:gameA, parcelId:'P05', tier:1, countryName:'Catopia', capitalName:'Purrlin', motto:'Nine lives, one nation', flag:FLAG }, over);
    await check('countries: 40+ free parcels that never overlap, three sizes with their prices', async ()=>{
      const d = (await api('GET', '/api/countries')).data; assert.deepEqual(d.countries, []); assert.ok(d.parcels.length >= 40); assert.deepEqual([1, 2, 3].map(t => [d.tiers[t].price, d.tiers[t].radiusKm]), [[5000, 300], [20000, 800], [50000, 1500]]);
      for(const k of ['parcelId', 'x', 'z', 'radiusKm', 'biome', 'defaultRunwayHeading']) assert.ok(d.parcels[0][k] !== undefined, k); assert.equal(new Set(d.parcels.map(p => p.biome)).size, 4);
      d.parcels.forEach((p, i) => { assert.ok(Math.hypot(p.x, p.z) > 360000); d.parcels.slice(0, i).forEach(q => assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > (p.radiusKm + q.radiusKm) * 1000, p.parcelId + ' and ' + q.parcelId)); });
    });
    await check('countries: a claim is refused without a login, the tokens, the game or a free spot — and costs nothing', async ()=>{
      const before = [await purse(la), await purse(lb), await purse(lc)], bad = async (body, tok, status, re)=>{ const r = await api('POST', '/api/countries/claim', body, tok); assert.equal(r.status, status, JSON.stringify([body, r.data])); assert.match(r.data.error, re); };
      await bad(ask(), null, 401, /Not logged in/); await bad(ask({ gameId:gameB }), lb, 402, /Not enough tokens — you need 1 more/);                      // 4,999 of 5,000
      await bad(ask(), lc, 403, /Only the creator/); await bad(ask(), lb, 403, /Only the creator/);                                                       // (authorId says it's b's: that's only something a browser said)
      await bad(ask({ gameId:guest }), lc, 403, /Only the creator/); await bad(ask({ gameId:'999999' }), la, 404, /doesn't exist/); await bad(ask({ gameKind:'builtin', gameId:'tb' }), la, 403, /Only admins/); await bad(ask({ gameKind:'builtin', gameId:'constructor' }), la, 404, /doesn't exist/); await bad(ask({ gameKind:'x' }), la, 400, /Pick a game/);
      await bad(ask({ parcelId:'P999' }), la, 404, /no such piece/); await bad(ask({ tier:6 }), la, 400, /five sizes/); await bad(ask({ tier:'__proto__' }), la, 400, /five sizes/); await bad(ask({ tier:5 }), la, 404, /big biomes/); await bad(ask({ parcelId:'B01' }), la, 404, /no such piece/); await bad(ask({ parcelId:'W04' }), la, 404, /no such piece/); await bad(ask({ parcelId:'W04-1' }), la, 404, /no such piece/); await bad(ask({ tier:4 }), la, 404, /place in the sea/); await bad(ask({ tier:4, parcelId:'W04' }), la, 400, /kind of land/); await bad(ask({ tier:4, parcelId:'W04', kind:'lava' }), la, 400, /kind of land/); await bad(ask({ tier:4, parcelId:'W04', kind:'alpine' }), la, 402, /978,500 more/); await bad(ask({ countryName:'ab' }), la, 400, /3 to 28/); await bad(ask({ countryName:'<<<>>>' }), la, 400, /3 to 28/); await bad(ask({ countryName:'x'.repeat(29) }), la, 400, /3 to 28/); await bad(ask({ capitalName:'' }), la, 400, /2 to 24/); await bad(ask({ motto:'m'.repeat(61) }), la, 400, /up to 60/);
      await bad(ask({ flag:Object.assign({}, FLAG, { pattern:'skull' }) }), la, 400, /flag/); await bad(ask({ flag:Object.assign({}, FLAG, { primary:'red;}' }) }), la, 400, /flag/); await bad(ask({ flag:null }), la, 400, /flag/); await bad(ask({ tier:2, expect:5000 }), la, 409, /The price is 20,000/);
      assert.deepEqual([await purse(la), await purse(lb), await purse(lc)], before); assert.deepEqual((await api('GET', '/api/countries')).data.countries, []); assert.ok(!fs.existsSync(dataFile('countries.json')) || !onDisk('countries.json').length);
    });
    await check('countries: a claim takes exactly its price, is saved, and everyone in the lobby hears', async ()=>{
      const inside = await wsClient(), away = await wsClient(); inside.send({ t:'hello', name:'In' }); away.send({ t:'hello', name:'Out' }); inside.send({ t:'presence', x:0, y:1, z:0, ry:0, world:'lobby' }); away.send({ t:'presence', x:0, y:1, z:0, ry:0, world:'play:sky' }); await wait(200);
      const r = await api('POST', '/api/countries/claim', ask({ price:1, radiusKm:9000, x:0, z:0, visits:777, ownerUserId:'1', countryName:'  Cat<b>opia\u202e ', expect:5000 }), la); assert.equal(r.status, 200, JSON.stringify(r.data));
      assert.equal(r.data.charged, 5000); assert.equal(r.data.user.tokens, 16500); assert.equal(await purse(la), 16500); const c = r.data.country, p = require('../public/rbx/lobby-avenue-gen.js').parcel('P05');
      assert.equal(c.countryName, 'Catbopia'); assert.equal(c.radiusKm, 300); assert.deepEqual([c.x, c.z, c.biome, c.defaultRunwayHeading], [p.x, p.z, p.biome, p.hdg]); assert.equal(c.visits, 0); assert.equal(c.ownerUserId, idOf('landlord_a')); assert.equal(c.flag.primary, '#0b7a75'); assert.equal(c.accentColor, '#ffd23f'); assert.deepEqual([c.game.title, c.game.author, c.game.sky, c.game.key], ['Cat Kingdom', 'landlord_a', 'sunset', gameA]);
      assert.equal(onDisk('users.json').find(u => u.username === 'landlord_a').tokens, 16500); assert.equal(onDisk('users.json').find(u => u.username === 'landlord_a').countryReceipts, undefined); assert.equal(onDisk('countries.json')[0].parcelId, 'P05'); await wait(150);
      const m = inside.inbox.filter(x => x.t === 'country_update'); assert.equal(m.length, 1); assert.equal(m[0].countries[0].countryName, 'Catbopia'); assert.deepEqual(m[0].change, { type:'claimed', parcelId:'P05' }); assert.equal(away.inbox.filter(x => x.t === 'country_update').length, 0); inside.ws.close(); away.ws.close();
      const d = (await api('GET', '/api/countries')).data; assert.equal(d.countries.length, 1); assert.ok(!d.parcels.some(q => q.parcelId === 'P05'));
      assert.match((await api('POST', '/api/countries/claim', ask({ gameId:gameC }), lc)).data.error, /already has a country there/); const twice = await api('POST', '/api/countries/claim', ask({ parcelId:'P06' }), la); assert.equal(twice.status, 409); assert.match(twice.data.error, /This game already/); assert.equal(await purse(lc), 60000); assert.equal(await purse(la), 16500);
    });
    await check('countries: an upgrade costs only the difference; changing the flag is free once a day', async ()=>{
      const up = (b, t)=> api('POST', '/api/countries/P05/update', b, t); assert.equal((await up({ motto:'Mine now' }, lb)).status, 403); assert.equal((await up({ motto:'x' })).status, 401); assert.equal((await api('POST', '/api/countries/P06/update', { motto:'x' }, la)).status, 404);
      let r = await up({ countryName:'Catopia', flag:Object.assign({}, FLAG, { pattern:'bolt' }) }, la); assert.equal(r.status, 200); assert.equal(r.data.charged, 0); assert.equal(r.data.country.countryName, 'Catopia'); assert.equal(r.data.country.flag.pattern, 'bolt'); assert.equal(r.data.country.motto, 'Nine lives, one nation'); assert.ok(r.data.country.editFreeAt > Date.now());
      assert.equal((await up({ countryName:'Catopia' }, la)).status, 400); assert.equal((await up({ countryName:'Cats', expect:0 }, la)).status, 409); assert.equal(await purse(la), 16500); r = await up({ countryName:'Cats', expect:1000 }, la); assert.equal(r.data.charged, 1000); assert.equal(await purse(la), 15500);
      r = await up({ tier:2 }, la); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.charged, 15000); assert.equal(await purse(la), 500); assert.deepEqual([r.data.country.tier, r.data.country.radiusKm, r.data.country.tierName, r.data.country.countryName], [2, 800, 'Sovereign Nation', 'Cats']); assert.equal(onDisk('countries.json')[0].tier, 2); assert.equal(onDisk('countries.json')[0].radiusKm, 800);
      r = await up({ tier:3 }, la); assert.equal(r.status, 402); assert.match(r.data.error, /29,500 more/); assert.equal((await up({ tier:1 }, la)).status, 400); assert.equal(await purse(la), 500); assert.equal((await api('GET', '/api/countries')).data.countries[0].tier, 2);
    });
    await check('countries: visits are counted, once a minute for each person', async ()=>{
      const v = (t)=> api('POST', '/api/countries/P05/visit', {}, t); assert.equal((await v(lb)).data.visits, 1); assert.equal((await v(lb)).data.visits, 1); assert.equal((await v(lc)).data.visits, 2); assert.equal((await v()).data.visits, 3); assert.equal((await v()).data.visits, 3); assert.equal((await api('POST', '/api/countries/P06/visit', {})).status, 404); /* getting to the end of its game counts too, once a minute, and never as a visit */ const fin = (t)=> api('POST', '/api/countries/P05/visit', { finished: true }, t); { const q = (await fin(lb)).data; assert.deepEqual([q.visits, q.finishes], [3, 1]); assert.equal((await fin(lb)).data.finishes, 1); assert.equal((await fin(lc)).data.finishes, 2); assert.equal((await fin()).data.visits, 3); } assert.equal((await api('GET', '/api/countries')).data.countries[0].visits, 3);
      const w = await api('GET', '/api/worlds/' + gameA); assert.equal(w.data.name, 'Cat Kingdom'); assert.equal(w.data.editKeyHash, undefined); assert.equal((await api('GET', '/api/worlds/nope')).status, 404);
    });
    await check('countries: admins can give Neoblox\'s own games a country, or a creator\'s game one (which is the creator\'s)', async ()=>{
      const rich = (await api('POST', '/api/auth/login', { username:'richkid1', password:'secret123' })).data.token; assert.ok(rich); let r = await api('POST', '/api/countries/claim', ask({ gameKind:'builtin', gameId:'tb', parcelId:'P20', tier:3, countryName:'Thunder Republic', capitalName:'Storm City', waive:true }), rich); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.charged, 0); assert.equal(r.data.country.radiusKm, 1500); assert.deepEqual([r.data.country.game.title, r.data.country.game.key], ['Thunder Battle', 'battle']);
      r = await api('POST', '/api/countries/claim', ask({ gameId:gameB, parcelId:'P07', countryName:'Dogland', capitalName:'Bark' }), rich); assert.equal(r.data.country.ownerName, 'landlord_b'); assert.equal((await api('POST', '/api/countries/P07/update', { motto:'Good boys' }, lb)).data.country.motto, 'Good boys'); assert.equal((await api('POST', '/api/countries/P05/update', { motto:'Checked by an admin' }, rich)).data.charged, 0);
      r = await api('POST', '/api/countries/claim', ask({ gameId:gameC, parcelId:'P08', waive:true }), lc); assert.equal(r.data.charged, 5000); assert.equal(await purse(lc), 55000);   // (only an admin can waive the price)
    });
    await check('countries: when it can\'t be saved nothing is charged; a payment cut off half-way comes back', async ()=>{
      const extra = (await api('POST', '/api/worlds', { name:'Fourth', blocks:[[0,0,0,'plastic']] }, lc)).data.id, f = dataFile('countries.json'), text = fs.readFileSync(f, 'utf8'); fs.unlinkSync(f); fs.mkdirSync(path.join(f, 'x'), { recursive:true });
      let r = await api('POST', '/api/countries/claim', ask({ gameId:extra, parcelId:'P09' }), lc); assert.equal(r.status, 503); assert.match(r.data.error, /nothing was charged/); assert.equal(await purse(lc), 55000); r = await api('POST', '/api/countries/P08/update', { tier:2 }, lc); assert.equal(r.status, 503); assert.equal(await purse(lc), 55000); const d = (await api('GET', '/api/countries')).data; assert.equal(d.countries.find(c => c.parcelId === 'P08').tier, 1); assert.ok(d.parcels.some(p => p.parcelId === 'P09'));
      fs.rmSync(f, { recursive:true, force:true }); fs.writeFileSync(f, text); await stopServer(srv, 'SIGKILL');
      const u = onDisk('users.json'), c = u.find(x => x.username === 'landlord_c'), rec = onDisk('countries.json').find(x => x.parcelId === 'P08'); c.tokens = 50000; c.countryReceipts = [{ id:'cut-off', parcelId:'P09', at:1, charged:5000 }, { id:rec.receipt, parcelId:'P08', at:1, charged:5000 }]; fs.writeFileSync(dataFile('users.json'), JSON.stringify(u)); srv = await startServer();
      assert.equal(await purse(lc), 55000); assert.equal(onDisk('users.json').find(x => x.username === 'landlord_c').countryReceipts, undefined); const now = (await api('GET', '/api/countries')).data.countries; assert.deepEqual(now.map(c => c.parcelId).sort(), ['P05', 'P07', 'P08', 'P20']); assert.equal(now.find(c => c.parcelId === 'P05').visits, 3);
    });
    // ---- a continent of your own
    await check('continents: a million tokens, one for each player, and it comes up for everybody', async ()=>{
      await setTokens({ landlord_a: 1980000, landlord_b: 5000, landlord_c: 2100000 }); const d0 = (await api('GET', '/api/countries')).data; assert.equal(d0.tiers[4].price, 1000000); assert.deepEqual(d0.slots.map(q => q.parcelId), ['W01', 'W02', 'W04', 'W06', 'W07', 'W08', 'W10', 'W12']); assert.equal((await api('POST', '/api/countries/claim', ask({ gameId:gameC, tier:4, parcelId:'W13', kind:'alpine' }), lc)).status, 409); const g4 = (await api('POST', '/api/worlds', { name:'Big One', blocks:[[0,0,0,'plastic']] }, lc)).data.id, g5 = (await api('POST', '/api/worlds', { name:'Bigger', blocks:[[0,0,0,'plastic']] }, lc)).data.id;
      const inside = await wsClient(); inside.send({ t:'hello', name:'In' }); inside.send({ t:'presence', x:0, y:1, z:0, ry:0, world:'lobby' }); await wait(200); const body = (o)=> ask(Object.assign({ gameId:g4, tier:4, parcelId:'W04', kind:'alpine', countryName:'Snowland', capitalName:'Peak' }, o));
      assert.equal((await api('POST', '/api/countries/claim', body({ expect:50000 }), lc)).status, 409); const r = await api('POST', '/api/countries/claim', body({ expect:1000000 }), lc); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.charged, 1000000); assert.equal(await purse(lc), 1100000); assert.deepEqual([r.data.country.tierName, r.data.country.kind, r.data.country.parcelId, r.data.country.x > 8e6], ['Continent', 'alpine', 'W04', true]); await wait(150);
      const m = inside.inbox.filter(x => x.t === 'country_update').pop(); assert.deepEqual(m.change, { type:'continent', parcelId:'W04' }); const d = (await api('GET', '/api/countries')).data; assert.equal(d.slots.length, 7); assert.deepEqual(d.parcels.filter(p => /^W/.test(p.parcelId)).map(p => p.parcelId), Array.from({ length:20 }, (_, n) => 'W04-' + (n + 1)));
      // you can stand on it (before, that was beyond the edge of the world)
      inside.send({ t:'presence', x: r.data.country.x, y: 900, z: r.data.country.z, ry: 0, world:'lobby' }); await wait(200); const see = await wsClient(); see.send({ t:'hello', name:'See' }); await wait(200); assert.equal(see.inbox.filter(m => m.players).pop().players.find(q => q.name === 'In').x, r.data.country.x); see.ws.close(); inside.ws.close();
      // a second one? No. Somebody else, in the same place? No. And nobody pays for a no
      let no = await api('POST', '/api/countries/claim', body({ gameId:g5, parcelId:'W06' }), lc); assert.equal(no.status, 409); assert.match(no.data.error, /one for each player/); no = await api('POST', '/api/countries/claim', body({ gameId:gameA, from:'P05' }), la); assert.equal(no.status, 409); assert.match(no.data.error, /already there/); assert.equal((await api('POST', '/api/countries/W04/update', { tier:3 }, lc)).status, 400); assert.equal(await purse(lc), 1100000); assert.equal(await purse(la), 1980000);
      // other people's countries stand on it, like anywhere
      const g6 = (await api('POST', '/api/worlds', { name:'Guest house', blocks:[[0,0,0,'plastic']] }, lb)).data.id, on = await api('POST', '/api/countries/claim', ask({ gameId:g6, parcelId:'W04-2', countryName:'Igloo', capitalName:'Ice' }), lb); assert.equal(on.status, 200, JSON.stringify(on.data)); assert.equal(on.data.country.on, 'W04'); assert.equal(await purse(lb), 0);
    });
    await check('continents: a country can move to one, for the difference, and its old land is free again', async ()=>{
      const mv = (o, t)=> api('POST', '/api/countries/claim', ask(Object.assign({ gameId:gameA, tier:4, parcelId:'W10', kind:'desert', from:'P05', countryName:undefined, capitalName:undefined, motto:undefined, flag:undefined }, o)), t || la), was = (await api('GET', '/api/countries')).data.countries.find(c => c.parcelId === 'P05'); assert.equal(was.tier, 2);
      assert.equal((await api('POST', '/api/countries/P05/update', { tier:4 }, la)).status, 400); assert.match((await mv({ from:undefined })).data.error, /already has a country/); assert.match((await mv({ from:'P07' })).data.error, /already has a country/); assert.equal((await mv({}, lb)).status, 403);
      // it can't be saved: everything's where it was
      const f = dataFile('countries.json'), text = fs.readFileSync(f, 'utf8'); fs.unlinkSync(f); fs.mkdirSync(path.join(f, 'x'), { recursive:true }); assert.equal((await mv({})).status, 503); assert.equal(await purse(la), 1980000); assert.equal((await api('GET', '/api/countries')).data.countries.find(c => c.parcelId === 'P05').tier, 2); fs.rmSync(f, { recursive:true, force:true }); fs.writeFileSync(f, text);
      const r = await mv({ expect:980000 }); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.charged, 980000); assert.equal(await purse(la), 1000000); const c = r.data.country; assert.deepEqual([c.parcelId, c.tier, c.countryName, c.motto, c.visits, c.finishes, c.claimedAt, c.gameId], ['W10', 4, was.countryName, was.motto, was.visits, was.finishes, was.claimedAt, gameA]); const d = (await api('GET', '/api/countries')).data; assert.ok(d.parcels.some(p => p.parcelId === 'P05')); assert.ok(!d.countries.some(c => c.parcelId === 'P05'));
      // and after a restart the continents are there, with everyone on them
      srv = (await stopServer(srv, 'SIGTERM'), await startServer()); const n = (await api('GET', '/api/countries')).data; assert.deepEqual(n.countries.map(c => c.parcelId).filter(id => id[0] === 'W').sort(), ['W04', 'W04-2', 'W10']); assert.equal(n.countries.find(c => c.parcelId === 'W04').kind, 'alpine'); assert.equal(n.slots.length, 6); assert.equal(n.parcels.filter(p => p.parcelId[0] === 'W').length, 39); assert.equal(await purse(la), 1000000);
    });
    await check('continents: on your own your countries are free, any size, and it grows; nobody else gets that', async ()=>{
      const inside = await wsClient(); inside.send({ t:'hello', name:'In' }); inside.send({ t:'presence', x:0, y:1, z:0, ry:0, world:'lobby' }); await wait(200); const heard = () => inside.inbox.filter(x => x.t === 'country_update').pop().change, now = async () => (await api('GET', '/api/countries')).data;
      const mk = async (n, t) => (await api('POST', '/api/worlds', { name:n, blocks:[[0,0,0,'plastic']] }, t)).data.id, put = (o, t) => api('POST', '/api/countries/claim', ask(Object.assign({ tier:3, kind:'golden', parcelId:'W04-N' }, o)), t), c0 = await purse(lc), a0 = await purse(la), g1 = await mk('One', lc), g2 = await mk('Two', lc), g3 = await mk('Three', lc), ga = await mk('Mine', la);
      let r = await put({ gameId:g1, kind:undefined, countryName:'First' }, lc); assert.equal(r.status, 400); assert.match(r.data.error, /kind of land/); r = await put({ gameId:g1, countryName:'First', expect:0 }, lc); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.deepEqual([r.data.charged, r.data.country.parcelId, r.data.country.tier, r.data.country.on, r.data.country.kind], [0, 'W04-N1', 3, 'W04', 'golden']); await wait(150); assert.deepEqual(heard(), { type:'grown', parcelId:'W04-N1' });
      r = await put({ gameId:g2, kind:'desert', countryName:'Second' }, lc); assert.equal(r.data.country.parcelId, 'W04-N2'); r = await put({ gameId:g3, parcelId:'W04-9', tier:1, countryName:'Third' }, lc); assert.deepEqual([r.data.charged, r.data.country.parcelId], [0, 'W04-9']); r = await api('POST', '/api/countries/W04-9/update', { tier:3, expect:0 }, lc); assert.equal(r.data.charged, 0, JSON.stringify(r.data)); assert.equal(await purse(lc), c0);
      // somebody else: no new land there, and the free spots cost what they cost
      r = await put({ gameId:ga }, la); assert.equal(r.status, 403); assert.match(r.data.error, /Only a continent's owner/); r = await put({ gameId:ga, parcelId:'W04-7', tier:1, expect:0 }, la); assert.equal(r.status, 409); r = await put({ gameId:ga, parcelId:'W04-7', tier:1, expect:5000 }, la); assert.equal(r.data.charged, 5000); assert.equal(await purse(la), a0 - 5000); assert.equal((await put({ gameId:g1, parcelId:'W04-N1' }, lc)).status, 409); assert.equal((await put({ gameId:await mk('X', lc), parcelId:'W99-N' }, lc)).status, 403);
      // a country they already have somewhere else can move there. (landlord_c's Third is on P08; landlord_a's Mine is on somebody else's continent)
      const old = (await now()).countries.find(c => c.parcelId === 'P08'); assert.equal(old.ownerName, 'landlord_c'); assert.equal((await put({ gameId:old.gameId, from:'P08', tier:0 }, lc)).status, 400); r = await put({ gameId:old.gameId, from:'P08', tier:2, countryName:undefined, capitalName:undefined, motto:undefined, flag:undefined }, lc); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.deepEqual([r.data.charged, r.data.country.parcelId, r.data.country.countryName, r.data.country.visits], [0, 'W04-N3', old.countryName, old.visits]); assert.ok((await now()).parcels.some(p => p.parcelId === 'P08')); assert.equal((await put({ gameId:old.gameId, from:'W04-N3', tier:2 }, lc)).status, 409, 'not round and round');
      r = await put({ gameId:ga, from:'W04-7', parcelId:'W10-N', tier:1 }, la); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.country.on, 'W10'); assert.equal(await purse(la), a0 - 5000);
      // joined: once, by its owner, to what's next to it
      const join = (id, to, t) => api('POST', '/api/countries/' + id + '/update', { link:to }, t); assert.equal((await join('W04', 'main', la)).status, 403); assert.equal((await join('W04', 'W10', lc)).status, 400); assert.equal((await join('W04-N1', 'main', lc)).status, 400); r = await join('W04', 'main', lc); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.deepEqual([r.data.country.link, r.data.charged], ['main', 0]); await wait(150); assert.deepEqual(heard(), { type:'linked', parcelId:'W04' }); assert.equal((await join('W04', 'main', lc)).status, 409); assert.equal((await now()).countries.find(c => c.parcelId === 'W10').link, null); inside.ws.close();
      const ids = (d) => d.countries.map(c => [c.parcelId, c.tier, c.kind, c.link]).sort(), before = ids(await now()); srv = (await stopServer(srv, 'SIGTERM'), await startServer()); assert.deepEqual(ids(await now()), before, 'and it\'s all there after a restart'); assert.ok(before.some(q => q[0] === 'W04-N3'));
    });
    await check('continents: one from before they were this big stays its owner\'s, with everyone on it', async ()=>{
      const n0 = (await api('GET', '/api/countries')).data.countries.length; await stopServer(srv, 'SIGTERM'); const f = dataFile('countries.json'), text = fs.readFileSync(f, 'utf8'), d = JSON.parse(text), was = d.find(c => c.parcelId === 'W10'); d.forEach(c => { if(c.tier === 4) delete c.v; }); for(const c of d) if(c.parcelId.startsWith('W10')) c.parcelId = 'W09' + c.parcelId.slice(3); fs.writeFileSync(f, JSON.stringify(d)); srv = await startServer();
      const now = (await api('GET', '/api/countries')).data.countries, c = now.find(c => c.tier === 4 && c.ownerUserId === was.ownerUserId); assert.equal(now.length, n0); assert.equal(c.parcelId, 'W08'); assert.ok(now.some(c => c.parcelId === 'W08-N1')); assert.ok(!now.some(c => c.parcelId.startsWith('W09'))); await stopServer(srv, 'SIGTERM'); fs.writeFileSync(f, text); srv = await startServer();
    });
    // ---- a country that is a biome, or a biome that is the game
    const GEN = require('../public/rbx/lobby-avenue-gen.js');
    await check('biome countries: the three modes and eight landscapes; anything else is refused and costs nothing', async ()=>{
      for(const n of ['biome_a', 'biome_b']) people[n] = (await api('POST', '/api/auth/register', { username:n, password:'secret123' })).data; await setTokens({ biome_a: 100000, biome_b: 79999 }); const ba = people.biome_a.token, d = (await api('GET', '/api/countries')).data;
      assert.deepEqual(d.modes, ['capital', 'biome_country', 'full_biome_game']); assert.deepEqual(d.styles, ['auto', 'volcanic', 'cyber_neon', 'frost_crystal', 'golden_dunes', 'emerald_wilds', 'thunder_storm', 'sky_floating']); assert.deepEqual(d.styles, GEN.BIOME_STYLE_KEYS); assert.ok(d.countries.every(c => c.worldMode === 'capital' && c.biomeStyle === 'auto'), 'the ones from before are what they were');
      const game = (await api('POST', '/api/worlds', { name:'Lava Leap', blocks:[[0,0,0,'plastic']] }, ba)).data.id, free = d.parcels.find(p => p.biome === 'desert').parcelId, put = (o) => api('POST', '/api/countries/claim', ask(Object.assign({ gameId:game, parcelId:free, countryName:'Lavaland', capitalName:'Ember' }, o)), ba);
      for(const [o, re] of [[{ worldMode:'whole_world' }, /capital, a biome/], [{ worldMode:7 }, /capital, a biome/], [{ worldMode:['capital'] }, /capital, a biome/], [{ worldMode:'__proto__' }, /capital, a biome/], [{ worldMode:'full_biome_game', biomeStyle:'candy' }, /no such kind/], [{ biomeStyle:null }, /no such kind/], [{ biomeStyle:{ a:1 } }, /no such kind/]]){ const r = await put(o); assert.equal(r.status, 400, JSON.stringify([o, r.data])); assert.match(r.data.error, re); } assert.equal(await purse(ba), 100000);
      const inside = await wsClient(); inside.send({ t:'hello', name:'In' }); inside.send({ t:'presence', x:0, y:1, z:0, ry:0, world:'lobby' }); await wait(200); const heard = async () => { await wait(150); return inside.inbox.filter(m => m.t === 'country_update').pop(); };
      let r = await put({ worldMode:'full_biome_game', biomeStyle:'volcanic' }); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.charged, 5000); assert.equal(await purse(ba), 95000); assert.deepEqual([r.data.country.worldMode, r.data.country.biomeStyle], ['full_biome_game', 'volcanic']); let m = await heard(); assert.deepEqual([m.countries.find(c => c.parcelId === free).worldMode, m.countries.find(c => c.parcelId === free).biomeStyle], ['full_biome_game', 'volcanic']); assert.equal(onDisk('countries.json').find(c => c.parcelId === free).worldMode, 'full_biome_game');
      // changing it is free, but only the owner can, and not over and over
      const up = (o, t) => api('POST', '/api/countries/' + free + '/update', o, t); assert.equal((await up({ worldMode:'capital' }, people.biome_b.token)).status, 403); assert.equal((await up({ worldMode:'capital' })).status, 401); assert.equal((await up({ worldMode:'moon' }, ba)).status, 400); assert.equal((await up({ biomeStyle:'moon' }, ba)).status, 400); assert.equal((await up({ worldMode:'full_biome_game' }, ba)).status, 400);
      r = await up({ biomeStyle:'sky_floating' }, ba); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.charged, 0); assert.equal(await purse(ba), 95000); m = await heard(); assert.deepEqual(m.change, { type:'reshaped', parcelId:free }); assert.equal(m.countries.find(c => c.parcelId === free).biomeStyle, 'sky_floating'); r = await up({ worldMode:'biome_country' }, ba); assert.equal(r.status, 429); assert.match(r.data.error, /still moving/); inside.ws.close();
      srv = (await stopServer(srv, 'SIGTERM'), await startServer()); const now = (await api('GET', '/api/countries')).data.countries.find(c => c.parcelId === free); assert.deepEqual([now.worldMode, now.biomeStyle], ['full_biome_game', 'sky_floating'], 'and it\'s all there after a restart');
    });
    await check('big biomes: 75,000 tokens for all of one, only the difference for a country in it, one ruler each, free for admins', async ()=>{
      const ba = people.biome_a.token, bb = people.biome_b.token, rich = (await api('POST', '/api/auth/login', { username:'richkid1', password:'secret123' })).data.token, d = (await api('GET', '/api/countries')).data; assert.deepEqual([d.tiers[5].price, d.tiers[5].name, d.tiers[5].key], [75000, 'Biome Sovereign', 'biome_sovereign']); assert.ok(d.regions.length >= 4 && d.regions.length <= 6); for(const q of d.regions) assert.ok(q.radiusKm * 2 >= 1500 && q.radiusKm * 2 <= 2500, q.id + ' ' + q.radiusKm);
      const open = d.regions.filter(q => q.open), [A, B, C] = open, gb = (await api('POST', '/api/worlds', { name:'Dune Dash', blocks:[[0,0,0,'plastic']] }, bb)).data.id, gb2 = (await api('POST', '/api/worlds', { name:'Dune Dash 2', blocks:[[0,0,0,'plastic']] }, bb)).data.id, put = (o, t) => api('POST', '/api/countries/claim', ask(Object.assign({ tier:'biome_sovereign', countryName:'Duneland', capitalName:'Sand', worldMode:'full_biome_game', biomeStyle:'golden_dunes' }, o)), t); assert.ok(open.length >= 3);
      let r = await put({ gameId:gb, parcelId:'B99' }, bb); assert.equal(r.status, 404); r = await put({ gameId:gb, parcelId:A.id, expect:50000 }, bb); assert.equal(r.status, 409); assert.equal(await purse(bb), 79999); r = await put({ gameId:gb, parcelId:A.id, expect:75000, waive:true }, bb); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.charged, 75000); assert.equal(await purse(bb), 4999); const c = r.data.country; assert.deepEqual([c.tier, c.region, c.regionName, c.worldMode, c.parcelId], [5, A.id, A.name, 'full_biome_game', A.parcelId]); assert.equal(c.radiusKm, A.radiusKm);
      r = await put({ gameId:gb2, parcelId:A.id }, rich); assert.equal(r.status, 409); r = await put({ gameId:gb2, parcelId:B.id }, bb); assert.equal(r.status, 402); assert.match(r.data.error, /70,001 more/);
      // a country that's in one already can take all of it, for the difference
      const p = B.parcelId, g = (await api('POST', '/api/worlds', { name:'Snowy', blocks:[[0,0,0,'plastic']] }, ba)).data.id; r = await api('POST', '/api/countries/claim', ask({ gameId:g, parcelId:p, tier:2, countryName:'Snowland', capitalName:'Ice' }), ba); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(await purse(ba), 75000); r = await api('POST', '/api/countries/' + p + '/update', { tier:5 }, ba); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.charged, 55000); assert.equal(await purse(ba), 20000); assert.equal(r.data.country.region, B.id);
      const before = await purse(rich); r = await put({ gameId:gb2, parcelId:C.id }, rich); assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.charged, 0); assert.equal(await purse(rich), before); assert.equal(r.data.country.ownerName, 'biome_b');
      const L = (await api('GET', '/api/countries')).data.countries; for(const q of L.filter(q => q.region)) assert.equal(L.filter(o => o.region === q.region).length, 1);
    });
    await check('biome countries: setCountryBiomes() makes the same land on every computer, only where it should, and takes it away again', async ()=>{
      const L = (await api('GET', '/api/countries')).data.countries, F = require.resolve('../public/rbx/lobby-avenue-gen.js'), fresh = () => { delete require.cache[F]; const g = require(F); delete require.cache[F]; return g; }, A = fresh(), B = fresh(), plain = fresh(), list = A.biomeList(L); assert.equal(list.length, 3); assert.deepEqual(list, B.biomeList(L.slice().reverse()), 'the order they come in makes no difference');
      const r = A.rng(77), P = []; for(const q of list){ const e = A.extent(q); for(let i = 0; i < 160; i++){ const a = r() * 6.283, m = Math.sqrt(r()) * e.r * 1.1; P.push([e.x + Math.cos(a) * m, e.z + Math.sin(a) * m]); } } for(let i = 0; i < 400; i++) P.push([(r() - 0.5) * 8e6, (r() - 0.5) * 8e6]); const all = (g) => P.map(p => g.elev(p[0], p[1], 8)), h0 = all(plain);
      const areas = A.setCountryBiomes(list); assert.ok(areas.length >= list.length); assert.deepEqual(A.setCountryBiomes(list), [], 'nothing changed: nothing to do again'); B.setCountryBiomes(list.slice(0, 1)); B.setCountryBiomes([]); B.setCountryBiomes(JSON.parse(JSON.stringify(list))); const h1 = all(A); assert.deepEqual(h1, all(B)); assert.deepEqual(h1, all(A)); assert.ok(h1.every(Number.isFinite));
      let moved = 0; P.forEach((p, i) => { const b = A.bioAt(p[0], p[1]); if(!b) assert.equal(h1[i], h0[i], 'land outside every biome stays as it was'); else if(h1[i] !== h0[i]) moved++; }); assert.ok(moved > P.length / 4); A.setCountryBiomes([]); assert.deepEqual(all(A), h0);
    });
    // ---- everything in one file, and back (snapshot.js)
    const adm = { 'x-admin-password':'test-admin-secret-42' }, raw = async (method, p, body, headers) => { const r = await fetch(BASE + p, { method, headers: Object.assign({ 'content-type':'application/json' }, headers), body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null), headers: r.headers }; };
    const backAgain = async (old) => { for(let i = 0; i < 160; i++){ await wait(100); try{ const e = (await raw('GET', '/api/status')).data; if(e && e.startedAt !== old) return e; }catch(e){} } throw new Error('it never came back'); };
    let whole = null;
    await check('a snapshot: only admins get one, with everything in it but nobody\'s login', async ()=>{
      assert.equal((await raw('GET', '/api/admin/snapshot')).status, 401); assert.equal((await api('GET', '/api/admin/snapshot', null, la)).status, 403); assert.equal((await raw('GET', '/api/admin/snapshot', null, { 'x-admin-password':'wrong-wrong-wrong' })).status, 403); assert.equal((await raw('GET', '/api/admin/snapshot/files')).status, 401); assert.equal((await raw('POST', '/api/admin/snapshot/import', { format:'neoblox-backup' })).status, 401); assert.equal((await api('POST', '/api/admin/snapshot/import', { format:'neoblox-backup' }, la)).status, 403); assert.equal((await api('POST', '/api/admin/snapshot/files', { files:[] }, la)).status, 403);
      const rich = (await api('POST', '/api/auth/login', { username:'richkid1', password:'secret123' })).data.token, r = await api('GET', '/api/admin/snapshot', null, rich); assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 200)); whole = r.data; assert.equal(whole.format, 'neoblox-backup'); assert.equal(whole.version, 1); assert.ok(Date.now() - whole.createdAt < 20000);
      const D = whole.data; assert.deepEqual(D.users.map(u => u.username).sort(), onDisk('users.json').map(u => u.username).sort()); assert.ok(D.users.every(u => /^[0-9a-f]{32}:[0-9a-f]{128}$/.test(u.passwordHash))); for(const k of ['worlds', 'countries', 'gamestats', 'saves', 'market', 'ugc', 'neoconnect', 'lobby_event', 'images']) assert.ok(D[k], k); assert.ok(Object.keys(D.saves).length > 0); assert.ok(whole.files.length > 0); const text = JSON.stringify(whole); assert.ok(!text.includes('sessions') && !text.includes(rich) && !text.includes('test-admin-secret'));
      whole.blobs = []; for(let at = 0; at !== null;){ const p = (await raw('GET', '/api/admin/snapshot/files?from=' + at, null, adm)).data; whole.blobs.push(...p.files); at = p.next; } assert.equal(whole.blobs.length, whole.files.length);
    });
    await check('a snapshot that isn\'t right is refused, and changes nothing', async ()=>{
      const put = (o) => raw('POST', '/api/admin/snapshot/import', o, adm), no = async (f, re) => { const c = JSON.parse(JSON.stringify(Object.assign({}, whole, { blobs: undefined }))); f(c); const r = await put(c); assert.equal(r.status, 400, JSON.stringify(r.data)); assert.match(r.data.error, re); }, before = fs.readFileSync(dataFile('countries.json'), 'utf8');
      assert.match((await put({ hello: 1 })).data.error, /isn't a Neoblox backup/); await no(c => { c.version = 9; }, /different version/); await no(c => { c.data.users[0].passwordHash = 'hunter2'; }, /accounts/); await no(c => { c.data.users[0].tokens = -5; }, /accounts/); await no(c => { c.data.users[0].id = '../x'; }, /accounts/); await no(c => { c.data.users.push(c.data.users[0]); }, /the same/); await no(c => { c.data.worlds[0].id = 'a/b'; }, /games/); await no(c => { c.data.saves['../../1'] = {}; }, /saved games/); await no(c => { c.data.countries[0].parcelId = 'x'; }, /countries/); await no(c => { c.data.users = {}; }, /list/); assert.equal(fs.readFileSync(dataFile('countries.json'), 'utf8'), before); assert.ok(!fs.existsSync(dataFile('import-pending.json')));
    });
    await check('out of one server and into an empty one: the same people (and passwords), tokens, games, countries, saves and pictures', async ()=>{
      await stopServer(srv, 'SIGTERM'); const kept = path.join(TMP, 'kept'); fs.renameSync(path.join(TMP, 'data'), kept); srv = await startServer(); const e0 = (await raw('GET', '/api/status')).data; assert.equal(e0.stats.users, 0);
      const r = await raw('POST', '/api/admin/snapshot/import', Object.assign({}, whole, { blobs: undefined }), adm); assert.equal(r.status, 200, JSON.stringify(r.data)); const e = await backAgain(e0.startedAt), old = JSON.parse(fs.readFileSync(path.join(kept, 'users.json'), 'utf8')), now = onDisk('users.json'); assert.equal(e.lastImportAt, r.data.lastImportAt); assert.equal(e.stats.users, old.length); assert.ok(!fs.existsSync(dataFile('import-pending.json')));
      assert.deepEqual(now.map(u => [u.id, u.username, u.passwordHash, u.tokens]), old.map(u => [u.id, u.username, u.passwordHash, u.tokens])); const w = (await api('GET', '/api/worlds?limit=200')).data; assert.equal(e.stats.worlds, whole.data.worlds.length); assert.ok(w.length > 3); const cs = (await api('GET', '/api/countries')).data.countries; assert.deepEqual(cs.map(c => [c.parcelId, c.countryName, c.tier, c.worldMode, c.biomeStyle, c.visits]).sort(), whole.data.countries.map(c => [c.parcelId, c.countryName, c.tier, c.worldMode || 'capital', c.biomeStyle || 'auto', c.visits || 0]).sort());
      const back = await api('POST', '/api/auth/login', { username:'landlord_a', password:'secret123' }); assert.equal(back.status, 200, 'the same password works'); assert.equal((await api('POST', '/api/auth/login', { username:'landlord_a', password:'secret124' })).status, 400);
      const f = await raw('POST', '/api/admin/snapshot/files', { files: whole.blobs.concat([{ p:'images/../../server.js', b64:'aGk=' }, { p:'images/aaaaaaaaaaaaaaaa.png', b64: PNG.toString('base64') }, { p: whole.blobs[0].p, b64: Buffer.from('<script>').toString('base64') }]) }, adm); assert.equal(f.status, 200, JSON.stringify(f.data)); assert.equal(f.data.saved, whole.blobs.length); assert.equal(f.data.skipped, 3); for(const b of whole.blobs) assert.equal(fs.readFileSync(path.join(TMP, 'data', b.p)).toString('base64'), b.b64); const k0 = Object.keys(whole.data.saves)[0]; assert.deepEqual(onDisk('saves/u' + k0 + '.json'), whole.data.saves[k0]);
      // a second time changes nothing more
      const again = await raw('POST', '/api/admin/snapshot/import', Object.assign({}, whole, { blobs: undefined }), adm); assert.equal(again.status, 200); assert.equal(again.data.report.users.added, 0); await backAgain(e.startedAt); assert.deepEqual(onDisk('users.json').map(u => [u.id, u.tokens]), old.map(u => [u.id, u.tokens])); assert.equal((await api('GET', '/api/countries')).data.countries.length, cs.length);
      await stopServer(srv, 'SIGTERM'); fs.rmSync(path.join(TMP, 'data'), { recursive: true }); fs.renameSync(kept, path.join(TMP, 'data')); srv = await startServer();
    });
    await check('a file and a server that both went on: nothing that was made on either is lost', async ()=>{
      const S = require('../snapshot.js'), h = 'a'.repeat(32) + ':' + 'b'.repeat(128), u = (id, username, tokens) => ({ id, username, passwordHash: h, tokens }), c = (parcelId, gameId, countryName, o) => Object.assign({ parcelId, gameKind:'world', gameId, countryName, tier: 1, flag:{} }, o), LAND = require('../public/rbx/lobby-avenue-gen.js');
      const main = { users:[u('1', 'Mo', 50), u('2', 'Cat', 5)], worlds:[{ id:'1', name:'One', updatedAt: 9, land: 0 }, { id:'2', name:'Two, on main', updatedAt: 5, land: 1 }], countries:[c('P05', '1', 'Oneland'), c('P09', '2', 'Twoland')], gamestats:{ 1:{ visits: 10, votes:{ 1: 1 } } }, saves:{ '1/1':{ updatedAt: 5, data:{ a: 1 } } }, market:{ nextId: 2, items:[{ id:'1', updatedAt: 1 }], owned:{ 1:['1'] }, receipts:[] }, ugc: null, neoconnect:{ convs:[{ a:'u:1', b:'u:2', msgs:[{ id:'x', ts: 1 }], read:{} }] }, lobby_event:{ phase:'done', at: 1 }, images: [] };
      const back = { users:[u('1', 'Mo', 80), u('1000000001', 'Zed', 7), u('1000000002', 'cat', 1)], worlds:[{ id:'1', name:'One, older', updatedAt: 3, land: 0 }, { id:'1000000001', name:'Made on the backup', updatedAt: 8, land: 1 }], countries:[c('P05', '1', 'Oneland the Great'), c('P09', '1000000001', 'Backupland')], gamestats:{ 1:{ visits: 7, votes:{ 2: -1 } }, 1000000001:{ visits: 3 } }, saves:{ '1/1':{ updatedAt: 4, data:{ a: 0 } }, '1000000001/1':{ updatedAt: 2, data:{} } }, market:{ nextId: 1000000002, items:[{ id:'1000000001' }], owned:{ 1:['1000000001'] }, receipts:[{ id:'r', done: false }] }, ugc: null, neoconnect:{ convs:[{ a:'u:1', b:'u:2', msgs:[{ id:'y', ts: 2 }, { id:'x', ts: 1 }], read:{ 'u:1': 2 } }] }, lobby_event:{ phase:'idle', at: 0 }, images: [] };
      const m = S.merge(JSON.parse(JSON.stringify(main)), JSON.parse(JSON.stringify(back)), S.freeLand(LAND)), o = m.out; assert.deepEqual(o.users.map(q => [q.id, q.username, q.tokens]), [['1', 'Mo', 80], ['2', 'Cat', 5], ['1000000001', 'Zed', 7], ['1000000002', 'cat_2', 1]]); assert.deepEqual(m.report.renamed, [['cat', 'cat_2']]); assert.deepEqual(o.worlds.map(q => [q.id, q.name, q.land]), [['1', 'One', 0], ['2', 'Two, on main', 1], ['1000000001', 'Made on the backup', undefined]]);
      assert.equal(o.countries.length, 3); assert.equal(o.countries.find(q => q.gameId === '1').countryName, 'Oneland the Great'); assert.equal(o.countries.find(q => q.gameId === '2').parcelId, 'P09'); const moved = o.countries.find(q => q.gameId === '1000000001'); assert.ok(LAND.parcel(moved.parcelId) && moved.parcelId !== 'P09' && moved.parcelId !== 'P05'); assert.deepEqual(m.report.countries.moved, ['Backupland']); assert.deepEqual(o.gamestats[1], { visits: 10, votes:{ 1: 1, 2: -1 } }); assert.deepEqual(o.saves['1/1'].data, { a: 1 }); assert.ok(o.saves['1000000001/1']); assert.deepEqual(o.market.owned[1], ['1', '1000000001']); assert.equal(o.market.nextId, 1000000002); assert.deepEqual(o.neoconnect.convs[0].msgs.map(q => q.id), ['x', 'y']); assert.equal(o.lobby_event.phase, 'done');
      assert.throws(() => S.merge({ users:[u('1', 'Mo', 1)] }, { users:[u('1', 'Somebody', 1)] }), /different people/); assert.equal(({}).polluted, undefined);
    });
    await check('a restart (like a new deploy) keeps you logged in; logging out still ends it', async ()=>{
      const p = { username:'stayer1', password:'secret123' }, one = (await api('POST', '/api/auth/register', p)).data.token, two = (await api('POST', '/api/auth/login', p)).data.token;
      const out = await api('POST', '/api/auth/logout', null, two); assert.equal(out.status, 200);
      const file = path.join(TMP, 'data', 'sessions.json');
      assert.equal(await stopServer(srv, 'SIGTERM'), 0);
      const text = fs.readFileSync(file, 'utf8'), d = JSON.parse(text); assert.equal(d.v, 1); assert.ok(d.sessions.length > 3);
      assert.ok(!text.includes(one) && !text.includes(token));                                     // the file alone can't log anyone in
      if(process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0);            // and only the server can read it
      // one nobody used for a month is over
      const old = d.sessions.find(x => x.k === require('crypto').createHash('sha256').update(token).digest('hex')); assert.ok(old); old.seen = Date.now() - 31 * 86400000; fs.writeFileSync(file, JSON.stringify(d));
      srv = await startServer();
      const me = await api('GET', '/api/me', null, one); assert.equal(me.status, 200); assert.equal(me.data.user.username, 'stayer1');
      assert.equal((await api('GET', '/api/me', null, two)).status, 401); assert.equal((await api('GET', '/api/me', null, token)).status, 401);
      // even when it's pulled out without a warning, a second later
      const three = (await api('POST', '/api/auth/login', p)).data.token; await wait(1400); await stopServer(srv, 'SIGKILL'); srv = await startServer();
      assert.equal((await api('GET', '/api/me', null, three)).status, 200); assert.equal((await api('GET', '/api/me', null, one)).status, 200);
      const c = await wsClient(); c.send({ t:'hello', name:'x', session:three }); c.send({ t:'presence', x:0,y:1,z:0, ry:0, world:'lobby' }); await wait(200);
      assert.ok((await api('GET', '/api/games')).data.find(g => g.key==='race').visits >= 1);        // (game stats came through as well)
      c.ws.close();
    });
    console.log('\nALL ' + passed + ' NEOBLOX SERVER CHECKS PASSED');
  }catch(err){
    console.error('\nFAILED:', err);
    process.exitCode = 1;
  }finally{
    srv.kill('SIGKILL');
    fs.rmSync(TMP, { recursive:true, force:true });
  }
})();
