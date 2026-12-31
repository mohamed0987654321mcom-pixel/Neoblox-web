// Neoblox live server
// - Serves the static game client (./public)
// - Realtime presence/multiplayer, party system, chat, and WebRTC voice signaling over WebSocket at /ws
// - Persists published NeoStudio worlds to disk (./data/worlds.json) via a small REST API,
//   so "Publish to Neoblox" works the same way it does on claude.ai, just backed by this server.
//
// Run: npm install && npm start
// Env: PORT (default 8080)

const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const multer = require('multer');
const { WebSocketServer } = require('ws');
const snapshot = require('./snapshot');
snapshot.applyPending(path.join(__dirname, 'data'));   // (a backup that's waiting to be put in goes in before anything else looks at the files)
const accounts = require('./accounts');
const { writeJsonAtomic, readJson } = require('./store');
const { cleanVehicle, setEdge } = require('./vehicles');
const { checkGlb } = require('./ugc');
const crypto = require('crypto');

const PORT = process.env.PORT || 8080;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const WORLDS_FILE = path.join(DATA_DIR, 'worlds.json');
// rate limits, security headers, cleaning what players type, the security log (security.js)
const sec = require('./security')({ DATA_DIR });
accounts.setPasswordRules(sec.passwordProblem);

// Real, server-enforced admin auth — a client can never just claim to be admin, it has to
// prove it with this password. There is deliberately NO built-in password (this code is public):
// admin only exists once you set ADMIN_PASSWORD on your host (Railway → Variables), at least
// 10 characters. Without it, nobody can become admin.
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || '');
const ADMIN_ENABLED = ADMIN_PASSWORD.length >= 10;
if(!ADMIN_ENABLED) console.log('Admin is off — set ADMIN_PASSWORD (10+ characters) to turn it on.');
function isAdminPassword(p){
  if(!ADMIN_ENABLED || typeof p !== 'string' || !p) return false;
  const a = require('crypto').createHash('sha256').update(p).digest();
  const b = require('crypto').createHash('sha256').update(ADMIN_PASSWORD).digest();
  return require('crypto').timingSafeEqual(a, b); // same time whether it's close or not
}

// the admin password, from outside (an X-Admin-Password header): a handful of tries per address per hour
function adminPassOk(pass, req){
  // (an admin account is enough, when it's the one making the request)
  const u = req && optionalUser(req);
  if(u && accounts.isAdminAccount(u)) return true;
  if(!pass) return false;
  const ip = sec.ipOf(req);
  if(!sec.adminTryOk(ip)) return false;
  const ok = isAdminPassword(String(pass));
  if(!ok) sec.adminFailed(ip, 'http');
  return ok;
}

const app = express();
app.disable('x-powered-by');
app.use(sec.headers);
// Reading public data from another site is fine (GET only); nothing that changes anything is.
app.use((req, res, next) => {
  if(req.method === 'GET' && req.path.startsWith('/api/')) res.setHeader('Access-Control-Allow-Origin', '*');
  next();
});
// every address: up to 900 API calls a minute (a normal player makes a few dozen)
app.use('/api/', sec.routeLimit('api', 900, 60 * 1000));
// a game can be big (its blocks and scripts); everything else is small
const STARTED_AT = Date.now();
snapshot.install(app, { DATA_DIR, sec, express, adminPassOk, optionalUser, checkGlb, sniffImage: (b) => sniffImage(b), startedAt: STARTED_AT, land: () => LANDS, saveAll, restart, stats: () => ({ users: accounts.countUsers(), worlds: worlds.length, countries: countries.count() }) });
app.use('/api/worlds', express.json({ limit: '3mb' }));
app.use(express.json({ limit: '256kb' }));
app.use(express.static(PUBLIC_DIR, { extensions: ['html'], dotfiles: 'ignore' }));

// ---- published worlds (persisted to a JSON file — good enough for a hobby-scale game;
// swap for a real database later if Neoblox takes off) ----
function loadWorlds(){ const list = readJson(WORLDS_FILE, []); return Array.isArray(list) ? list : []; }
function saveWorlds(list){
  try{ writeJsonAtomic(WORLDS_FILE, list); }catch(e){ console.error('failed to save worlds.json', e); }
}
let worlds = loadWorlds();
let nextWorldId = require('./edition').nextId(worlds.map(w => w.id));

// ---- the more games there are, the bigger the continent is (public/rbx/lobby-avenue-gen.js) ----
// Every published game has a piece of land of its own, numbered in the order they came. A game keeps its
// number for good, so land never moves and the continent never shrinks.
let LANDS = { EDGE: 4590000, MAX_LANDS: 400, grow(){} };
try{ LANDS = require('./public/rbx/lobby-avenue-gen.js'); }catch(e){ console.error('The continent can\'t grow:', String(e.message).split('\n')[0]); }
let nextLand = worlds.reduce((m, w) => Math.max(m, Number.isInteger(w.land) ? w.land + 1 : 0), 0);
{ const old = worlds.filter(w => !Number.isInteger(w.land)); old.forEach(w => { w.land = nextLand++; }); if(old.length) saveWorlds(worlds); }
function growLand(){ LANDS.grow(nextLand); setEdge(LANDS.EDGE + 10000); }
growLand();
app.get('/api/lands', (req, res) => {
  res.json({ count: Math.min(nextLand, LANDS.MAX_LANDS), lands: worlds.filter(w => w.land < LANDS.MAX_LANDS).map(w => [w.land, w.id, w.name || 'Untitled', w.authorName || '']) });
});

// (a world as everyone sees it: without its secret edit key)
function pubWorld(w){ if(!w.editKeyHash) return w; const o = Object.assign({}, w); delete o.editKeyHash; return o; }
// one of them (to go into a game from its country, however old it is)
app.get('/api/worlds/:id', (req, res) => { const w = worlds.find(x => x.id === req.params.id); if(!w) return res.status(404).json({ error:'not found' }); res.json(pubWorld(w)); });
app.get('/api/worlds', (req, res) => {
  let list = worlds;
  if(req.query.authorId) list = list.filter(w => w.authorId === String(req.query.authorId));
  const order = ['createdAt', 'updatedAt', 'visits'].includes(req.query.order) ? req.query.order : 'createdAt';
  list = list.slice().sort((a, b) => (b[order] || 0) - (a[order] || 0));
  const limit = Math.max(1, Math.min(200, parseInt(req.query.limit, 10) || 50));
  res.json(list.slice(0, limit).map(pubWorld));
});

// Only the avatar fields the game actually uses, each a short plain value — anything else a
// client puts in its avatar is dropped before it's passed on to other players.
function cleanAvatar(a){
  a = a && typeof a === 'object' ? a : {};
  const str = (v, n, re) => typeof v === 'string' && v.length <= n && (!re || re.test(v)) ? v : null;
  return {
    // colours are colours: "#rrggbb", nothing else (they end up in other players' pages)
    skin: sec.isColor(a.skin) ? a.skin : null, shirt: sec.isColor(a.shirt) ? a.shirt : null, pants: sec.isColor(a.pants) ? a.pants : null,
    customSkin: str(a.customSkin, 40, /^[a-z0-9_]+$/i),
    accessories: Array.isArray(a.accessories) ? a.accessories.filter(x => str(x, 40, /^[a-z0-9_]+$/i)).slice(0, 12) : [],
    face: str(a.face, 40, /^[a-z0-9_]+$/i),
    animPack: str(a.animPack, 40, /^[a-z0-9_]+$/i),
  };
}
function optionalUser(req){
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? accounts.userForToken(h.slice(7)) : null;
}
// Fields a client may never set on a world itself (ids, timestamps, the owning account, stats).
function worldBody(body, u){
  const src = body && typeof body === 'object' ? body : {};
  // only the parts a game is made of — anything else is dropped
  const b = {};
  if(src.name !== undefined) b.name = sec.cleanText(src.name, 40) || 'My game';
  if(src.authorId !== undefined) b.authorId = String(src.authorId || '').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 40);
  // the creator's name: your account's, or (for guests) a guest name that can't pass as anyone's account
  if(src.authorName !== undefined || u) b.authorName = u ? u.username : sec.cleanName(src.authorName, (n) => !!accounts.findUser(n));
  const sized = (v, max) => { try{ return JSON.stringify(v).length <= max; }catch(e){ return false; } };
  if(Array.isArray(src.blocks) && src.blocks.length <= 60000 && sized(src.blocks, 2600000)) b.blocks = src.blocks;
  ['spawn', 'goal'].forEach(k => { const v = src[k]; if(v && typeof v === 'object' && !Array.isArray(v)) b[k] = { x: +v.x || 0, y: +v.y || 0, z: +v.z || 0 }; else if(v === null) b[k] = null; });
  if(src.ui !== undefined && src.ui !== null && typeof src.ui === 'object' && sized(src.ui, 300000)) b.ui = src.ui;
  if(src.baseplate !== undefined) b.baseplate = src.baseplate !== false;
  if(src.lighting && typeof src.lighting === 'object') b.lighting = { sky: /^[a-z]{1,16}$/.test(src.lighting.sky) ? src.lighting.sky : 'day' };
  if(src.cover !== undefined) b.cover = src.cover;
  if(src.scripts !== undefined) b.scripts = src.scripts;
  // ServerScriptService scripts (JavaScript, run by players' own browsers in a sandbox): keep
  // them to a sane size — up to 40 scripts of up to 20,000 characters each.
  if(Array.isArray(b.scripts)){
    b.scripts = b.scripts.slice(0, 40).filter(s => s && typeof s.code === 'string').map(s => ({
      id: String(s.id || '').slice(0, 40), name: String(s.name || 'Script').replace(/[<>]/g, '').slice(0, 40), code: s.code.slice(0, 20000),
    }));
  } else delete b.scripts;
  // the game's cover picture: an uploaded picture's id (see /api/images)
  if(b.cover !== undefined && !isImageId(b.cover)) delete b.cover;
  return b;
}
// A world published from an account can only be updated by that account. One published without
// an account gets a secret edit key (kept on the creator's device): only that key can update it.
const keyHash = (k) => crypto.createHash('sha256').update(String(k)).digest('hex');
app.post('/api/worlds', sec.routeLimit('publish', 20, 3600 * 1000, 'You\'ve published a lot of games — try again in a bit.'), (req, res) => {
  const u = optionalUser(req);
  const id = String(nextWorldId++);
  const editKey = crypto.randomBytes(24).toString('hex');
  const world = Object.assign(worldBody(req.body, u), { id, createdAt: Date.now(), updatedAt: Date.now(), ownerUserId: u ? u.id : null, editKeyHash: keyHash(editKey), land: nextLand++ });
  worlds.push(world);
  saveWorlds(worlds);
  growLand();
  broadcastAll({ t:'land_new', land: world.land, id, name: world.name || 'Untitled', by: world.authorName || '' });   // (every lobby grows, there and then)
  if(u) accounts.noteWorldPublish(u);
  res.json({ id, editKey });
});

app.put('/api/worlds/:id', sec.routeLimit('update', 120, 3600 * 1000), (req, res) => {
  const idx = worlds.findIndex(w => w.id === req.params.id);
  if(idx < 0) return res.status(404).json({ error:'not found' });
  const u = optionalUser(req), w = worlds[idx];
  if(w.ownerUserId){ if(!u || u.id !== w.ownerUserId) return res.status(403).json({ error:'Only the creator can update this world.' }); }
  else {
    const k = String(req.headers['x-edit-key'] || '');
    const ok = w.editKeyHash && k && crypto.timingSafeEqual(Buffer.from(keyHash(k), 'hex'), Buffer.from(w.editKeyHash, 'hex'));
    if(!ok) return res.status(403).json({ error:'Only the creator can update this world (from the device it was published on).' });
  }
  worlds[idx] = Object.assign({}, worlds[idx], worldBody(req.body, w.ownerUserId ? u : null), { updatedAt: Date.now() });
  saveWorlds(worlds);
  res.json({ ok:true });
});

// ---- game stats: visits, thumbs up/down and who's playing right now (the Home page tiles) ----
const GAMESTATS_FILE = path.join(DATA_DIR, 'gamestats.json');
let gameStats = readJson(GAMESTATS_FILE, {});
let gameStatsDirty = false;
function gameStat(key){ return gameStats[key] || (gameStats[key] = { visits:0, votes:{} }); }
function saveGameStats(){
  if(!gameStatsDirty) return;
  try{ writeJsonAtomic(GAMESTATS_FILE, gameStats); gameStatsDirty = false; }
  catch(e){ console.error('failed to save gamestats.json', e); }
}
setInterval(saveGameStats, 15000).unref();
// accounts.js exits on SIGTERM/SIGINT after saving users — save game stats first
process.prependListener('SIGTERM', saveGameStats);
process.prependListener('SIGINT', saveGameStats);
// Neoblox's own games
const BUILTIN_GAMES = ['lobby', 'sky', 'battle', 'race'];
// which game a websocket "world" label belongs to: lobby, tb (Thunder Battle; battle: the old arena),
// race (NeoNitro), play:sky (Sky Rush), play:<world id>
function gameKeyForWorld(world){
  if(world === 'tb') return 'battle';
  if(world === 'lobby' || world === 'battle' || world === 'race') return world;
  if(typeof world === 'string' && world.indexOf('play:') === 0) return world.slice(5);
  return null;
}
function gameSummary(key, u){
  const st = gameStats[key] || { visits:0, votes:{} };
  let up = 0, down = 0;
  Object.values(st.votes || {}).forEach(v => { if(v > 0) up++; else if(v < 0) down++; });
  let playing = 0;
  for(const p of players.values()) if(gameKeyForWorld(p.world) === key) playing++;
  return { key, visits: st.visits || 0, up, down, playing, myVote: u ? ((st.votes||{})[u.id] || 0) : 0 };
}
app.get('/api/games', (req, res) => {
  const u = optionalUser(req);
  const keys = BUILTIN_GAMES.concat(worlds.map(w => w.id));
  res.json(keys.map(k => gameSummary(k, u)));
});
app.post('/api/games/:key/vote', requireAuth, (req, res) => {
  const key = String(req.params.key);
  const known = BUILTIN_GAMES.includes(key) || worlds.some(w => w.id === key);
  if(!known) return res.status(404).json({ error:'No such game.' });
  const v = Number(req.body && req.body.v);
  const st = gameStat(key);
  st.votes = st.votes || {};
  if(v === 1 || v === -1) st.votes[req.authedUser.id] = v; else delete st.votes[req.authedUser.id];
  gameStatsDirty = true;
  res.json(gameSummary(key, req.authedUser));
});

// ---- accounts, tokens, quests, avatar uploads (see accounts.js) ----
function requireAuth(req, res, next){
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  const user = token && accounts.userForToken(token);
  if(!user) return res.status(401).json({ error:'Not logged in.' });
  req.authedUser = user;
  next();
}

app.post('/api/auth/register', sec.routeLimit('register', 20, 3600 * 1000, 'Too many new accounts from here — try again later.'), (req, res) => {
  const { username, password, ownerPassword } = req.body || {};
  // (the Backup Edition starts empty: an admin's name isn't there for whoever comes first)
  if(require('./edition').BACKUP && accounts.isAdminName(username) && !accounts.findUser(username) && !adminPassOk(ownerPassword, req)) return res.status(403).json({ error:'That name is kept for the owner of Neoblox.' + (ownerPassword ? ' That admin password isn\'t right.' : ''), owner: true });
  const result = accounts.register(username, password);
  if(result.error) return res.status(400).json({ error: result.error });
  accounts.noteLogin(result.user);
  const token = accounts.createSession(result.user.id);
  res.json({ token, user: accounts.publicUser(result.user) });
});

app.post('/api/auth/login', sec.routeLimit('login', 100, 10 * 60 * 1000, 'Too many tries — wait a few minutes and try again.'), (req, res) => {
  const { username, password } = req.body || {};
  // a few wrong passwords for one account, and that account is locked for 15 minutes (from anywhere)
  const uKey = 'loginfail:' + String(username || '').trim().toLowerCase().slice(0, 30);
  if(sec.count(uKey, 15 * 60 * 1000) >= 8) return res.status(429).json({ error:'Too many wrong passwords for this account — wait 15 minutes and try again.' });
  const result = accounts.login(username, password);
  if(result.error && !result.banned){
    sec.limit(uKey, 1e9, 15 * 60 * 1000);
    const n = sec.count(uKey, 15 * 60 * 1000);
    if(n === 5 || n === 8) sec.event('login_failures', { user: String(username || '').slice(0, 24), n, ip: sec.ipTag(sec.ipOf(req)) });
  }
  if(result.error) return res.status(result.banned ? 403 : 400).json({ error: result.error, banned: result.banned || undefined });
  sec.reset(uKey);
  accounts.noteLogin(result.user);
  const token = accounts.createSession(result.user.id);
  res.json({ token, user: accounts.publicUser(result.user) });
});

app.post('/api/auth/logout', (req, res) => {
  const h = req.headers.authorization || '';
  if(h.startsWith('Bearer ')) accounts.destroySession(h.slice(7));
  res.json({ ok:true });
});

app.get('/api/me', requireAuth, (req, res) => {
  res.json({ user: accounts.publicUser(req.authedUser) });
});

app.post('/api/quests/:id/claim', requireAuth, (req, res) => {
  const result = accounts.claimQuest(req.authedUser, req.params.id);
  if(result.error) return res.status(400).json({ error: result.error });
  res.json({ user: accounts.publicUser(req.authedUser), reward: result.reward });
});

app.get('/api/shop', (req, res) => res.json(accounts.SHOP_ITEMS));
app.post('/api/shop/buy/:id', requireAuth, (req, res) => {
  const result = accounts.buyItem(req.authedUser, req.params.id);
  if(result.error) return res.status(400).json({ error: result.error });
  res.json({ user: accounts.publicUser(req.authedUser), item: result.item });
});

// Thunder Battle's Thunder+ pass and its win reward (see accounts.js)
app.post('/api/tb/plus', requireAuth, (req, res) => {
  const result = accounts.buyThunderPlus(req.authedUser);
  if(result.error) return res.status(400).json({ error: result.error });
  res.json({ user: accounts.publicUser(req.authedUser) });
});
app.post('/api/tb/match', requireAuth, (req, res) => {
  const result = accounts.startTbMatch(req.authedUser);
  if(result.error) return res.status(400).json({ error: result.error });
  res.json({ ticket: result.ticket });
});
app.post('/api/tb/win', requireAuth, (req, res) => {
  const result = accounts.claimTbWin(req.authedUser, (req.body || {}).ticket);
  if(result.error) return res.status(400).json({ error: result.error });
  res.json({ user: accounts.publicUser(req.authedUser), reward: result.reward, winsLeft: result.winsLeft });
});

const avatarUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, accounts.AVATARS_DIR),
    filename: (req, file, cb) => cb(null, req.authedUser.id + '.glb'),
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.glb$/i.test(file.originalname) || file.mimetype === 'model/gltf-binary';
    cb(ok ? null : new Error('Only .glb files are supported — export/re-export as glTF Binary (.glb).'), ok);
  },
}).single('model');

app.post('/api/avatar', sec.routeLimit('avatar', 20, 3600 * 1000), requireAuth, (req, res) => {
  avatarUpload(req, res, (err) => {
    if(err) return res.status(400).json({ error: err.message || 'Upload failed.' });
    if(!req.file) return res.status(400).json({ error: 'No file received.' });
    // a real, self-contained .glb only (same check as UGC items)
    let bad = null;
    try{ bad = checkGlb(fs.readFileSync(req.file.path)); }catch(e){ bad = 'Upload failed.'; }
    if(bad){ try{ fs.unlinkSync(req.file.path); }catch(e){} req.authedUser.avatarFile = null; accounts.markDirty(); return res.status(400).json({ error: bad }); }
    req.authedUser.avatarFile = req.file.filename;
    accounts.noteAvatarUpload(req.authedUser);
    accounts.markDirty(); accounts.saveNow();
    res.json({ user: accounts.publicUser(req.authedUser) });
  });
});

app.delete('/api/avatar', requireAuth, (req, res) => {
  const u = req.authedUser;
  if(u.avatarFile){
    try{ fs.unlinkSync(path.join(accounts.AVATARS_DIR, u.avatarFile)); }catch(e){}
    u.avatarFile = null;
    accounts.markDirty(); accounts.saveNow();
  }
  res.json({ user: accounts.publicUser(u) });
});

app.use('/api/avatars', express.static(accounts.AVATARS_DIR, {
  maxAge: '1h',
  setHeaders: (res, filePath) => { if(filePath.endsWith('.glb')) res.setHeader('Content-Type', 'model/gltf-binary'); },
}));

// ---- pictures: uploaded by logged-in builders for their games (cover pictures, decals on parts,
// on-screen images). The browser shrinks and re-encodes each picture before upload (which also
// strips photo metadata); here we only accept bytes that really are PNG/JPEG/WebP/GIF, keep them
// small, and serve them as plain images that can never run as a page.
const IMAGES_DIR = path.join(DATA_DIR, 'images');
const IMAGES_FILE = path.join(DATA_DIR, 'images.json');
const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const IMAGES_PER_USER = 150;
const IMAGE_TYPES = { png:'image/png', jpg:'image/jpeg', webp:'image/webp', gif:'image/gif' };
let images = (()=>{ try{ return JSON.parse(fs.readFileSync(IMAGES_FILE, 'utf8')) || []; }catch(e){ return []; } })();
const imageById = new Map(images.map(i => [i.id, i]));
function saveImages(){
  try{ writeJsonAtomic(IMAGES_FILE, images); }
  catch(e){ console.error('failed to save images.json', e); }
}
function isImageId(id){ return typeof id === 'string' && /^[a-z0-9]{12,32}$/.test(id); }
function sniffImage(buf){
  if(!buf || buf.length < 12) return null;
  if(buf[0]===0x89 && buf[1]===0x50 && buf[2]===0x4E && buf[3]===0x47) return 'png';
  if(buf[0]===0xFF && buf[1]===0xD8 && buf[2]===0xFF) return 'jpg';
  if(buf.toString('ascii', 0, 4)==='RIFF' && buf.toString('ascii', 8, 12)==='WEBP') return 'webp';
  if(buf.toString('ascii', 0, 6)==='GIF87a' || buf.toString('ascii', 0, 6)==='GIF89a') return 'gif';
  return null;
}
function imageInfo(i){ return { id:i.id, name:i.name, url:'/img/' + i.id, size:i.size, createdAt:i.createdAt }; }
app.post('/api/images', sec.routeLimit('images', 120, 3600 * 1000), requireAuth, express.raw({ type: () => true, limit: IMAGE_MAX_BYTES }), (req, res) => {
  const u = req.authedUser;
  const buf = Buffer.isBuffer(req.body) ? req.body : null;
  const ext = sniffImage(buf);
  if(!ext) return res.status(400).json({ error:'That file isn\'t a picture Neoblox can use — try a PNG, JPEG, WebP or GIF.' });
  if(images.filter(i => i.owner === u.id).length >= IMAGES_PER_USER) return res.status(400).json({ error:'You have ' + IMAGES_PER_USER + ' pictures already — delete some to upload more.' });
  let id; do{ id = require('crypto').randomBytes(10).toString('hex'); }while(imageById.has(id));
  let name = '';
  try{ name = decodeURIComponent(String(req.headers['x-image-name'] || '')); }catch(e){ name = ''; }
  name = name.replace(/[<>\u0000-\u001f]/g, '').replace(/\.[a-z0-9]{2,5}$/i, '').trim().slice(0, 40) || 'Picture';
  try{ fs.mkdirSync(IMAGES_DIR, { recursive:true }); fs.writeFileSync(path.join(IMAGES_DIR, id + '.' + ext), buf); }
  catch(e){ return res.status(500).json({ error:'Couldn\'t save the picture — try again.' }); }
  const rec = { id, owner:u.id, ext, name, size:buf.length, createdAt:Date.now() };
  images.push(rec); imageById.set(id, rec); saveImages();
  res.json(imageInfo(rec));
});
app.get('/api/images/mine', requireAuth, (req, res) => {
  res.json(images.filter(i => i.owner === req.authedUser.id).sort((a, b) => b.createdAt - a.createdAt).map(imageInfo));
});
// The owner can delete a picture; so can an admin (X-Admin-Password), to take down anything inappropriate.
app.delete('/api/images/:id', (req, res) => {
  const rec = imageById.get(String(req.params.id));
  if(!rec) return res.status(404).json({ error:'No such picture.' });
  const admin = adminPassOk(req.headers['x-admin-password'], req);
  const u = optionalUser(req);
  if(!admin && (!u || u.id !== rec.owner)) return res.status(403).json({ error:'Only the person who uploaded a picture can delete it.' });
  try{ fs.unlinkSync(path.join(IMAGES_DIR, rec.id + '.' + rec.ext)); }catch(e){}
  images = images.filter(i => i !== rec); imageById.delete(rec.id); saveImages();
  res.json({ ok:true });
});
app.get('/img/:id', (req, res) => {
  const rec = isImageId(req.params.id) && imageById.get(req.params.id);
  if(!rec) return res.status(404).end();
  res.setHeader('Content-Type', IMAGE_TYPES[rec.ext] || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.join(IMAGES_DIR, rec.id + '.' + rec.ext), (err) => { if(err && !res.headersSent) res.status(404).end(); });
});

// ---- game saves (DataStoreService): each player's progress in each game — coins, levels,
// items — saved by the game's scripts and loaded again the next time they play, on any device.
// Kept per account in data/saves/u<userId>/<worldId>.json. Scripts run on each player's own
// device, so a player only ever reads or writes their OWN save for a game, never anyone else's.
const SAVES_DIR = path.join(DATA_DIR, 'saves');
const SAVE_MAX_BYTES = 50000;       // per player, per game (the browser checks this too)
const SAVE_GAMES_PER_USER = 500;    // games one account can have saves in
const saveBuckets = new Map();      // userId -> { n, at }: about one write every 2s, bursts of 30
const saveChains = new Map();       // file -> the write in progress, so writes land in order
function saveIdsOk(userId, worldId){ return /^\d{1,12}$/.test(String(userId)) && /^\d{1,12}$/.test(String(worldId)); }
function saveFileOf(userId, worldId){ return path.join(SAVES_DIR, 'u' + userId, worldId + '.json'); }
function saveAllowed(userId){
  const now = Date.now();
  const b = saveBuckets.get(userId) || { n: 30, at: now };
  b.n = Math.min(30, b.n + (now - b.at) / 2000); b.at = now;
  saveBuckets.set(userId, b);
  if(b.n < 1) return false;
  b.n -= 1;
  return true;
}
setInterval(() => { const old = Date.now() - 120000; saveBuckets.forEach((b, k) => { if(b.at < old) saveBuckets.delete(k); }); }, 60000).unref();
function saveGameOk(req, res){
  const wid = String(req.params.worldId);
  if(!saveIdsOk(req.authedUser.id, wid) || !worlds.some(w => w.id === wid)){ res.status(404).json({ error:'No such game.' }); return null; }
  return wid;
}
app.get('/api/saves/:worldId', requireAuth, (req, res) => {
  const wid = saveGameOk(req, res); if(!wid) return;
  res.setHeader('Cache-Control', 'no-store');
  fs.readFile(saveFileOf(req.authedUser.id, wid), 'utf8', (err, txt) => {
    // nothing saved yet is fine; any OTHER read problem must not look like an empty save,
    // or the game would start this player from zero and then save over their progress
    if(err) return err.code === 'ENOENT' ? res.json({ data:null, updatedAt:0 }) : res.status(500).json({ error:'Couldn\'t load your save — try again.' });
    try{ const rec = JSON.parse(txt); res.json({ data: rec.data || null, updatedAt: rec.updatedAt || 0 }); }
    catch(e){ res.status(500).json({ error:'Couldn\'t load your save — try again.' }); }
  });
});
app.put('/api/saves/:worldId', requireAuth, (req, res) => {
  const wid = saveGameOk(req, res); if(!wid) return;
  const u = req.authedUser;
  const data = req.body && req.body.data;
  if(!data || typeof data !== 'object' || Array.isArray(data)) return res.status(400).json({ error:'Save data must be a table.' });
  const json = JSON.stringify(data);
  if(Buffer.byteLength(json) > SAVE_MAX_BYTES) return res.status(413).json({ error:'Too much saved data — each player can save up to 50 KB per game.' });
  if(!saveAllowed(u.id)) return res.status(429).json({ error:'Saving too often — try again in a moment.' });
  // sid/rev: one play session's writes are numbered, so if two of them arrive out of order (one
  // sent while leaving the game while an earlier one was still on its way) the older one is dropped
  const sid = typeof req.body.sid === 'string' && /^[a-z0-9]{1,40}$/.test(req.body.sid) ? req.body.sid : null;
  const rev = sid && Number.isSafeInteger(req.body.rev) && req.body.rev > 0 ? req.body.rev : 0;
  const dir = path.join(SAVES_DIR, 'u' + u.id), file = saveFileOf(u.id, wid);
  const updatedAt = Date.now();
  const prev = saveChains.get(file) || Promise.resolve();
  const job = prev.then(async () => {
    await fs.promises.mkdir(dir, { recursive:true });
    let old = null, exists = true;
    try{ old = await fs.promises.readFile(file, 'utf8'); }catch(e){ exists = false; }
    if(old && sid){
      let rec = null; try{ rec = JSON.parse(old); }catch(e){}
      if(rec && rec.sid === sid && rec.rev >= rev) return { status:200, body:{ ok:true, updatedAt: rec.updatedAt, stale:true } };
    }
    if(!exists){
      const n = (await fs.promises.readdir(dir)).filter(f => f.endsWith('.json')).length;
      if(n >= SAVE_GAMES_PER_USER) return { status:400, body:{ error:'You have saves in ' + SAVE_GAMES_PER_USER + ' games already.' } };
    }
    // write a temp file and rename it over the old one, so a crash never leaves half a save
    const tmp = file + '.' + process.pid + '.' + updatedAt + '.tmp';
    await fs.promises.writeFile(tmp, '{"updatedAt":' + updatedAt + (sid ? ',"sid":"' + sid + '","rev":' + rev : '') + ',"data":' + json + '}');
    await fs.promises.rename(tmp, file);
    return { status:200, body:{ ok:true, updatedAt } };
  });
  const settled = job.catch(() => {});
  saveChains.set(file, settled);
  settled.then(() => { if(saveChains.get(file) === settled) saveChains.delete(file); });
  job.then(r => res.status(r.status).json(r.body), (e) => { console.error('failed to write a save', e); res.status(500).json({ error:'Couldn\'t save — try again.' }); });
});

// ---- paid items in games (game passes + developer products, bought with tokens) — market.js ----
require('./market')(app, {
  accounts, requireAuth, optionalUser, DATA_DIR,
  worldById: (id) => worlds.find(w => w.id === id) || null,
  imageExists: (id) => isImageId(id) && imageById.has(id),
});

// ---- countries on the lobby's continent: a game's own nation, claimed with tokens — countries.js ----
const countries = require('./countries')(app, {
  accounts, sec, requireAuth, optionalUser, DATA_DIR, LAND: LANDS, onLand: () => setEdge(LANDS.EDGE + 10000),
  worldById: (id) => worlds.find(w => w.id === id) || null,
  allWorlds: () => worlds,
  broadcast: (msg) => broadcastWorld('lobby', msg),
});

// ---- UGC: avatar items players make and sell in the Avatar Shop — ugc.js ----
const ugc = require('./ugc')(app, { accounts, requireAuth, optionalUser, DATA_DIR, isAdminPassword: adminPassOk });
// player reports, for admins to review (moderation.js); bans live on the accounts (accounts.js)
const moderation = require('./moderation')({ DATA_DIR });

// ---- the Storm: a live lobby event, the same moment for everyone (public/rbx/ultimate.js) ----
// An admin schedules it; at that moment every lobby sees the storm, and the zap turns Lobby Avenue
// into Lobby Avenue Ultimate for good (phase 'done' after it). Kept in data/lobby_event.json.
const LOBBY_EVENT_FILE = path.join(DATA_DIR, 'lobby_event.json');
const LOBBY_EVENT_SHOW_MS = 60 * 1000; // after this long the show is over and the new lobby just is
let lobbyEvent = (()=>{ try{ const e = JSON.parse(fs.readFileSync(LOBBY_EVENT_FILE, 'utf8')); return e && typeof e.phase === 'string' ? e : null; }catch(e){ return null; } })() || { phase:'idle', at:0 };
function saveLobbyEvent(){ try{ writeJsonAtomic(LOBBY_EVENT_FILE, lobbyEvent); }catch(e){ console.error('failed to save lobby_event.json', e); } }
function lobbyEventMsg(){
  if(lobbyEvent.phase === 'scheduled' && Date.now() > lobbyEvent.at + LOBBY_EVENT_SHOW_MS){ lobbyEvent = { phase:'done', at: lobbyEvent.at }; saveLobbyEvent(); }
  return { t:'lobby_event', phase: lobbyEvent.phase, at: lobbyEvent.at, now: Date.now() };
}
app.get('/api/lobby-event', (req, res) => { const m = lobbyEventMsg(); res.json({ phase: m.phase, at: m.at, now: m.now }); });

// ---- ULTIMATE ROYALE: Thunder Battle's live event, the same moment for everyone (public/rbx/tb-event.js) ----
// An admin schedules it (the ADMIN button in the Thunder Battle lobby). At that moment every Thunder
// Battle lobby sees the storm orb burst, meteors strike the island and circle it, and one hit the
// lobby — then each player chooses: JOIN the event in the game (the island splits into the new
// world) or stay. After the show the new world just is (phase 'done'). Kept in data/tb_event.json.
const ROYALE_EVENT_FILE = path.join(DATA_DIR, 'tb_event.json');
const ROYALE_SHOW_MS = 90 * 1000;   // (the lobby part of the show; the in-game part can be joined any time after)
let royaleEvent = (()=>{ try{ const e = JSON.parse(fs.readFileSync(ROYALE_EVENT_FILE, 'utf8')); return e && typeof e.phase === 'string' ? e : null; }catch(e){ return null; } })() || { phase:'idle', at:0 };
function saveRoyaleEvent(){ try{ fs.mkdirSync(DATA_DIR, { recursive:true }); fs.writeFileSync(ROYALE_EVENT_FILE, JSON.stringify(royaleEvent)); }catch(e){ console.error('failed to save tb_event.json', e); } }
function royaleEventMsg(){
  if(royaleEvent.phase === 'scheduled' && Date.now() > royaleEvent.at + ROYALE_SHOW_MS){ royaleEvent = { phase:'done', at: royaleEvent.at }; saveRoyaleEvent(); }
  return { t:'royale_event', phase: royaleEvent.phase, at: royaleEvent.at, now: Date.now() };
}
app.get('/api/royale-event', (req, res) => { const m = royaleEventMsg(); res.json({ phase: m.phase, at: m.at, now: m.now }); });

// WebRTC ICE servers for NeoConnect calls (and voice chat): public STUN always; a TURN relay too
// when TURN_URL / TURN_USERNAME / TURN_CREDENTIAL are set, for people behind strict networks.
app.get('/api/ice', (req, res) => {
  const ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  const turn = String(process.env.TURN_URL || '').split(',').map(s => s.trim()).filter(Boolean);
  if(turn.length) ice.push({ urls: turn, username: process.env.TURN_USERNAME || '', credential: process.env.TURN_CREDENTIAL || '' });
  res.json({ iceServers: ice });
});

app.get('/healthz', (req, res) => res.json({ ok: true, edition: require('./edition').isBackup(String(req.headers.host || '').split(':')[0]) ? 'backup' : 'main', players: players.size, parties: parties.size }));
// how the endless war is doing (tbground.js)
app.get('/api/tb/ground', sec.routeLimit('tbground', 60, 60000), (req, res) => { const i = bg.info(); res.json({ players: i.players, regions: (i.regions || []).length, fronts: i.fronts || 0, threads: i.threads || 0, handoffs: i.handoffs || 0, tickMs: i.tickMs || 0 }); });
// anything else under /api is a 404 (as JSON), and no error ever shows a stack trace
app.use('/api/', (req, res) => res.status(404).json({ error:'Not found.' }));
app.use(sec.errors);

const server = http.createServer(app);
// WebSocket: messages up to 256 KB; only from this site's own pages (or apps with no Origin);
// up to 50 connections from one address at once (a whole school or family can share one)
const wsPerIp = new Map();
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024, verifyClient: (info, cb) => {
  const ip = sec.ipOf(info.req), origin = info.origin || info.req.headers.origin || '';
  if(origin){
    let oh = ''; try{ oh = new URL(origin).host; }catch(e){}
    const host = String(info.req.headers.host || '');
    if(oh !== host && !/(^|\.)mparadiseplatrforms\.com$/.test(oh.split(':')[0]) && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(oh)){ sec.event('ws_bad_origin', { origin: origin.slice(0, 80), ip: sec.ipTag(ip) }); return cb(false, 403); }
  }
  if((wsPerIp.get(ip) || 0) >= (+process.env.WS_PER_IP || 50)){ if(sec.limit('wsfull:' + ip, 1, 60000) === false) sec.event('ws_too_many', { ip: sec.ipTag(ip) }); return cb(false, 429); }
  cb(true);
} });

// ---- state ----
/** id -> { ws, id, name, avatar, x,y,z,ry, anim, world, partyCode, alive } */
const players = new Map();
// There is ONE party system, this one. A party is a leader and everyone who came with them, wherever
// they are on Neoblox; Thunder Battle's matchmaking (tbmatch.js) and Battlegrounds ask it who belongs
// together (partyOf). The game shows it in one window too: public/rbx/party.js.
/** code -> { leader, members: Set<id>, voice: Set<id>, ready: Set<id>, invited: Set<id>, back: Map<key, { lead, at }>, emptyAt } */
const parties = new Map();
const PARTY_MAX = 8, PARTY_BACK_MS = 60000;   // (a dropped connection can come back to its place for a minute)
/** everyone currently in the site-wide voice room (not party-scoped) */
const globalVoice = new Set();
// Mesh WebRTC means every extra participant adds a connection to everyone else already in the
// room (O(n^2)) — fine for a small hobby-scale hangout, not for hundreds at once, so cap it.
const MAX_GLOBAL_VOICE = 12;

let nextId = 1;
function makeId(){ return 'p' + (nextId++) + '_' + crypto.randomBytes(4).toString('hex'); }
function makePartyCode(){
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for(let i=0;i<6;i++) s += chars[crypto.randomInt(chars.length)];
  return parties.has(s) ? makePartyCode() : s;
}

function send(ws, msg){
  if(ws.readyState === ws.OPEN){
    try{ ws.send(JSON.stringify(msg)); }catch(e){}
  }
}
function sendTo(id, msg){
  const p = players.get(id);
  if(p) send(p.ws, msg);
}
function broadcastAll(msg, exceptId){
  for(const p of players.values()){
    if(p.id !== exceptId) send(p.ws, msg);
  }
}
// ---- NeoConnect: direct messages + 1:1 voice/video calls (neoconnect.js) ----
const nc = require('./neoconnect')({ players, accounts, send, DATA_DIR });
// ---- online Thunder Battle matches (tbmatch.js) ----
// (its anti-cheat reports what it catches: logged, and after a few, a report for admins to review)
const tbm = require('./tbmatch')({ players, send,
  partyOf: (p) => { const party = p.partyCode && parties.get(p.partyCode); return party ? { leader: party.leader, mates: [...party.members].filter(id => id !== p.id).map(id => players.get(id)).filter(Boolean) } : null; },
  onStatus: (ids) => ids.forEach(i => { const p = players.get(i), party = p && p.partyCode && parties.get(p.partyCode); if(!party) return; if(tbm.status(i) === 'match') party.ready.delete(i); touchParty(p.partyCode); }),
  onCheat: (p, what, detail) => tbCheat(p, what, detail) });
function tbCheat(p, what, detail){
  sec.event('cheat', { player: p.name, user: p.userId || null, what, detail: String(detail || '').slice(0, 120) });
  p.cheats = (p.cheats || 0) + 1;
  if(p.cheats === 25 || p.cheats === 200){
    const tu = p.userId ? accounts.getUser(p.userId) : null;
    const r = moderation.add({ reporter: { name: 'Anti-cheat', userId: null }, reporterKey: 'anticheat', target: { name: p.name, userId: p.userId, username: tu ? tu.username : null },
      reason: 'cheating', details: 'Thunder Battle anti-cheat blocked ' + p.cheats + ' impossible actions (' + what + ').', world: 'thunder battle', evidence: p.chatLog });
    if(!r.error) for(const a of players.values()) if(a.isAdmin) send(a.ws, { t:'admin_report_new', name: p.name, by: 'Anti-cheat', reason: moderation.REASONS.cheating, open: moderation.openCount() });
  }
}
// ---- THUNDER BATTLEGROUNDS: the endless war (tbground.js) — the same anti-cheat reports, parties and data folder
const partyMates = (p) => { const party = p.partyCode && parties.get(p.partyCode); return party ? { leader: party.leader, mates: [...party.members].filter(id => id !== p.id) } : null; };
const bg = require('./tbground')({ players, send, DATA_DIR, partyOf: partyMates, onCheat: (p, what, detail) => tbCheat(p, what, detail) });
// What an 'anim' message may carry: up to 8 tracks, each an animation of up to 200 keyframes moving
// known joints by bounded angles. Anything else is dropped. Returns null if it's not a list at all.
const ANIM_JOINTS = new Set(['h','t','b','la','ra','ll','rl']);
function sanitizeAnimTracks(list){
  if(!Array.isArray(list)) return null;
  if(JSON.stringify(list).length > 24000) return null;
  const n = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
  const out = [];
  for(const tr of list.slice(0, 8)){
    if(!tr || typeof tr !== 'object' || !Number.isInteger(tr.id) || tr.id < 0 || tr.id > 1e9) continue;
    const d = tr.d;
    if(!d || !Array.isArray(d.k) || !d.k.length || d.k.length > 200) continue;
    let last = 0, ok = true;
    const k = [];
    for(const kf of d.k){
      const t = Number(kf && kf.t);
      if(!Number.isFinite(t) || t < last || t > 60){ ok = false; break; }
      last = t;
      const o = { t: Math.round(t * 1000) / 1000, e: Number.isInteger(kf.e) && kf.e >= 0 && kf.e < 33 ? kf.e : 2, j: {} };
      if(kf.j && typeof kf.j === 'object'){
        for(const j of Object.keys(kf.j)){
          const v = kf.j[j];
          if(!ANIM_JOINTS.has(j) || !Array.isArray(v) || v.length !== 3){ ok = false; break; }
          o.j[j] = v.map(x => Math.round(n(x, -1440, 1440, 0) * 100) / 100);
        }
      }
      if(!ok) break;
      if(kf.l !== undefined && kf.l !== null) o.l = Math.round(n(kf.l, -10, 10, 0) * 1000) / 1000;
      k.push(o);
    }
    if(!ok) continue;
    out.push({ id: tr.id, d: { len: last, k }, loop: !!tr.loop, speed: n(tr.speed, 0, 10, 1), w: n(tr.w, 0, 1, 1),
      prio: Number.isInteger(tr.prio) ? Math.min(6, Math.max(0, tr.prio)) : 3, pos: n(tr.pos, 0, last, 0) });
  }
  return out;
}
function broadcastWorld(world, msg, exceptId){
  for(const p of players.values()){
    if(p.world === world && p.id !== exceptId) send(p.ws, msg);
  }
}
function partyOf(id){
  const p = players.get(id);
  if(!p || !p.partyCode) return null;
  return parties.get(p.partyCode) || null;
}
function partyRoster(code){
  const party = parties.get(code);
  if(!party) return [];
  return [...party.members].map(id => {
    const p = players.get(id);
    // (where they are, and whether they're waiting for a match, in one, or ready: so nobody has to guess)
    return p ? { id: p.id, name: p.name, avatar: p.avatar, inVoice: party.voice.has(id), world: p.world || null, tb: tbm.status(id), ready: party.ready.has(id) } : null;
  }).filter(Boolean);
}
function globalVoiceRoster(){
  return [...globalVoice].map(id => {
    const p = players.get(id);
    return p ? { id: p.id, name: p.name } : null;
  }).filter(Boolean);
}
function broadcastGlobalVoiceUpdate(){
  // Sent to everyone online (not just current members) so anyone can see the room is active
  // and choose to join it — that's the point of it being "global".
  broadcastAll({ t:'gvoice_update', members: globalVoiceRoster() });
}
function broadcastPartyUpdate(code){
  const party = parties.get(code);
  if(!party) return;
  const msg = { t:'party_update', code, leader: party.leader, members: partyRoster(code) };
  // (key: yours alone — it gets you back in, as the leader if you were, after a dropped connection)
  for(const id of party.members){ const p = players.get(id); if(p) send(p.ws, Object.assign({ key: p.partyKey || null }, msg)); }
}
// something about a member changed (where they are, a match…): tell the party, once for a burst of changes
const partyDirty = new Set();
function touchParty(code){ if(!partyDirty.size) setTimeout(()=>{ const a = [...partyDirty]; partyDirty.clear(); a.forEach(broadcastPartyUpdate); }, 40); partyDirty.add(code); }
function newParty(p){
  const code = makePartyCode();
  parties.set(code, { leader: p.id, members: new Set([p.id]), voice: new Set(), ready: new Set(), invited: new Set(), back: new Map(), emptyAt: 0 });
  p.partyCode = code; p.partyKey = crypto.randomBytes(9).toString('hex');
  return code;
}
function endParty(code){ const party = parties.get(code); if(!party) return; parties.delete(code); for(const i of party.invited) sendTo(i, { t:'party_invite_gone', code }); }
setInterval(()=>{ const now = Date.now(); for(const [code, party] of parties) if(!party.members.size && now - party.emptyAt > PARTY_BACK_MS) endParty(code); }, 15000).unref();
function leavePartyInternal(id, dropped){
  const p = dropped || players.get(id);
  if(!p || !p.partyCode) return;
  const code = p.partyCode, key = p.partyKey;
  const party = parties.get(code);
  p.partyCode = null; p.partyKey = null;
  if(!party) return;
  party.members.delete(id);
  party.voice.delete(id);
  party.ready.delete(id);
  // (the connection dropped: keep their place for a minute, and the party too if they were alone in it)
  if(dropped && key) party.back.set(key, { lead: party.leader === id, at: Date.now() });
  if(party.members.size === 0){
    if(dropped) party.emptyAt = Date.now(); else endParty(code);
    return;
  }
  if(party.leader === id){
    party.leader = [...party.members][0];
  }
  broadcastPartyUpdate(code);
}

const HEARTBEAT_MS = 20000;
setInterval(() => {
  for(const p of players.values()){
    if(p.alive === false){
      try{ p.ws.terminate(); }catch(e){}
      continue;
    }
    p.alive = false;
    try{ p.ws.ping(); }catch(e){}
  }
}, HEARTBEAT_MS);

// ---- Thunder Battle rounds -------------------------------------------------------------------
// Thunder Battle's combat runs in the players' browsers (each client applies hits and storm damage
// to itself and announces its own eliminations), so on its own there was no match end and no
// placement. The server runs ROUNDS for everyone in the battle world: one shared clock (so the
// storm closes at the same time for everybody), its own count of eliminations from the relayed
// 'ko' events — with limits that make farming with a second account pointless — and placements
// at the end.
const GAME_EVT_PREFIX = 'NBGAME';
const BATTLE_WORLD = 'battle';
const ROUND_MS = Number(process.env.BATTLE_ROUND_MS) || 180000;
const BREAK_MS = Number(process.env.BATTLE_BREAK_MS) || 8000;
const MAX_HIT_DMG = 65;        // the strongest weapon (Boom Launcher)
const MAX_HITS_PER_SEC = 8;
const MAX_KILLS_PER_PAIR = 3;  // the same victim can only feed the same killer 3 times a round
const MIN_DEATH_GAP_MS = Number(process.env.BATTLE_DEATH_GAP_MS) || 2500; // respawning takes 3 s
const battle = { roundId: 0, state: 'idle', startedAt: 0, endsAt: 0, breakUntil: 0, stats: new Map() };

function battlePlayers(){ return [...players.values()].filter(p => p.world === BATTLE_WORLD); }
function battleStat(p){
  let s = battle.stats.get(p.id);
  if(!s){ s = { kills:0, deaths:0, lastDeathAt:0, pair:new Map() }; battle.stats.set(p.id, s); }
  s.name = p.name; s.userId = p.userId;
  return s;
}
function battleRoundMsg(){
  const now = Date.now();
  return {
    t:'battle_round', roundId: battle.roundId, state: battle.state, durationMs: ROUND_MS,
    elapsedMs: battle.state === 'live' ? now - battle.startedAt : 0,
    nextInMs: battle.state === 'break' ? Math.max(0, battle.breakUntil - now) : 0,
  };
}
function startBattleRound(){
  battle.roundId += 1;
  battle.state = 'live';
  battle.startedAt = Date.now();
  battle.endsAt = battle.startedAt + ROUND_MS;
  battle.stats = new Map();
  const here = battlePlayers();
  here.forEach(battleStat);
  const msg = battleRoundMsg();
  here.forEach(p => send(p.ws, msg));
}
function endBattleRound(){
  // placed: everyone still in the arena at the bell, by eliminations, then fewest deaths
  const rows = battlePlayers().map(p => { const s = battleStat(p); return { id:p.id, name:p.name, userId:p.userId, kills:s.kills, deaths:s.deaths }; });
  rows.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  let place = 0;
  rows.forEach((r, i) => { if(i === 0 || r.kills !== rows[i-1].kills || r.deaths !== rows[i-1].deaths) place = i + 1; r.placement = place; });
  const tiedTop = rows.length > 1 && rows[1].placement === 1;
  rows.forEach(r => { r.won = r.placement === 1 && r.kills > 0 && !tiedTop; });
  battle.state = 'break';
  battle.breakUntil = Date.now() + BREAK_MS;
  const msg = { t:'battle_round_end', roundId: battle.roundId, size: rows.length, nextInMs: BREAK_MS,
    results: rows.map(r => ({ id:r.id, name:r.name, kills:r.kills, deaths:r.deaths, placement:r.placement, won:r.won })) };
  battlePlayers().forEach(p => send(p.ws, msg));
}
setInterval(() => {
  if(!battlePlayers().length){ battle.state = 'idle'; battle.stats = new Map(); return; }
  const now = Date.now();
  if(battle.state === 'idle') startBattleRound();
  else if(battle.state === 'live' && now >= battle.endsAt) endBattleRound();
  else if(battle.state === 'break' && now >= battle.breakUntil) startBattleRound();
}, 500);

function battleEnter(player){
  if(battle.state === 'idle') return startBattleRound(); // tells everyone in the arena, them included
  if(battle.state === 'live') battleStat(player);
  send(player.ws, battleRoundMsg());
}

// Thunder Battle's game events ride on 'game'-scope chat. The server now checks the two that decide
// who wins — hits and eliminations — before passing anything on, and rewrites them with the names
// it knows (so nobody can put words or kills in someone else's mouth).
function handleGameEvent(player, raw){
  if(raw.length > 2000) return;
  let evt;
  try{ evt = JSON.parse(raw.slice(GAME_EVT_PREFIX.length)); }catch(e){ return; }
  if(!evt || typeof evt !== 'object' || typeof evt.k !== 'string') return;
  const now = Date.now();
  if(evt.k === 'hit'){
    if(player.world !== BATTLE_WORLD || battle.state === 'break') return;
    const dmg = Number(evt.dmg);
    if(!(dmg > 0 && dmg <= MAX_HIT_DMG)) return;
    const target = players.get(String(evt.target || ''));
    if(!target || target.world !== BATTLE_WORLD || target.id === player.id) return;
    player.hitTimes = (player.hitTimes || []).filter(t => now - t < 1000);
    if(player.hitTimes.length >= MAX_HITS_PER_SEC) return;
    player.hitTimes.push(now);
    evt = { k:'hit', target:target.id, by:player.id, byName:player.name, dmg };
  } else if(evt.k === 'ko'){
    if(player.world !== BATTLE_WORLD) return;
    // the sender is always the one eliminated; the killer has to be someone else in the arena
    const k = evt.by ? players.get(String(evt.by)) : null;
    const killer = k && k.world === BATTLE_WORLD && k.id !== player.id ? k : null;
    if(battle.state === 'live'){
      const v = battleStat(player);
      if(now - v.lastDeathAt >= MIN_DEATH_GAP_MS){
        v.lastDeathAt = now;
        v.deaths += 1;
        if(killer){
          const ks = battleStat(killer);
          const n = ks.pair.get(player.id) || 0;
          if(n < MAX_KILLS_PER_PAIR){ ks.pair.set(player.id, n + 1); ks.kills += 1; }
        }
      }
    }
    evt = { k:'ko', by: killer ? killer.id : null, byName: killer ? killer.name : null, victimName: player.name };
  } else if(evt.k === 'crate'){
    evt = { k:'crate', i: Math.floor(Number(evt.i)) || 0 };
  } // 'build' and anything else passes through unchanged
  // everyone else in the world (the sender already applied it locally)
  broadcastWorld(player.world, { t:'chat', scope:'game', from:player.id, name:player.name, text: GAME_EVT_PREFIX + JSON.stringify(evt), ts: now }, player.id);
}

wss.on('connection', (ws, req) => {
  const id = makeId();
  const ip = sec.ipOf(req);
  wsPerIp.set(ip, (wsPerIp.get(ip) || 0) + 1);
  // world starts as null (not 'lobby') — the player is still on the name-entry screen until
  // their first real 'presence' message says otherwise, so they don't briefly appear to be
  // standing in the lobby (with a not-yet-final name) to everyone already there.
  const player = { ws, id, ip, name:'Player', avatar:null, x:0,y:1,z:0, ry:0, anim:'idle', world:null, partyCode:null, alive:true, isAdmin:false, userId:null, chatLog:[] };
  const budget = {}; let dropped = 0, droppedAt = Date.now();
  players.set(id, player);

  ws.on('pong', () => { player.alive = true; });

  send(ws, {
    t:'welcome',
    id,
    players: [...players.values()].filter(p=>p.id!==id).map(p=>({ id:p.id, ck:nc.keyOf(p), name:p.name, avatar:p.avatar, x:p.x,y:p.y,z:p.z, ry:p.ry, anim:p.anim, world:p.world, isAdmin:p.isAdmin })),
    gvoiceMembers: globalVoiceRoster(),
    lobbyEvent: lobbyEventMsg(),
    royaleEvent: royaleEventMsg(),
  });

  ws.on('message', (raw, isBinary) => {
    // up to 150 messages a second (bursts of 300) — a flood gets dropped, and a long one cut off
    if(!sec.bucket(budget, 150, 300)){
      const now = Date.now(); if(now - droppedAt > 10000){ dropped = 0; droppedAt = now; }
      if(++dropped === 1500){ sec.event('ws_flood', { player: player.name, user: player.userId || null, ip: sec.ipTag(ip) }); try{ ws.close(1008, 'too many messages'); }catch(e){} }
      return;
    }
    if(isBinary){ bg.binary(player, raw); return; }
    let msg;
    try{ msg = JSON.parse(raw); }catch(e){ return; }
    if(!msg || typeof msg !== 'object' || typeof msg.t !== 'string' || msg.t.length > 40) return;

    switch(msg.t){
      case 'hello': {
        // A logged-in session token (see accounts.js) makes this connection an authenticated
        // player — their name comes from their real account (never the client-supplied name,
        // so nobody can impersonate another account's identity) and their uploaded avatar (if
        // any) rides along in the same avatar object the client already broadcasts cosmetics
        // through. No session token at all just means "playing as a guest", same as before —
        // guests can still play, they just don't earn tokens or have an account-tied avatar.
        const prevKey = nc.keyOf(player);
        const authedUser = msg.session ? accounts.userForToken(String(msg.session)) : null;
        if(authedUser){
          player.userId = authedUser.id;
          player.name = authedUser.username.slice(0, 24);
          accounts.noteLogin(authedUser);
        } else {
          player.userId = null;
          player.name = sec.cleanName(msg.name, (n) => !!accounts.findUser(n));
        }
        const avatarIn = cleanAvatar(msg.avatar);
        // the model URL always comes from the server: your own upload, or a UGC body you own
        player.avatar = Object.assign({}, avatarIn, { uploadedAvatarUrl: authedUser ? accounts.avatarUrlOf(authedUser) : null });
        if(/^ugc_\d+$/.test(avatarIn.customSkin || '')){
          const ok = authedUser && accounts.ownsItem(authedUser, avatarIn.customSkin) && ugc.kindOf(avatarIn.customSkin) === 'body';
          if(ok) player.avatar.uploadedAvatarUrl = ugc.modelUrl(avatarIn.customSkin);
          else player.avatar.customSkin = null;
        }
        // shop accessories/faces/animation packs show only if this account really owns them (guests own none)
        Object.assign(player.avatar, accounts.ownedCosmetics(authedUser, avatarIn, ugc.kindOf));
        // an admin account (ADMIN_USERS, see accounts.js) is admin as soon as it's logged in
        if(authedUser && accounts.isAdminAccount(authedUser)){
          if(!player.isAdmin){ player.isAdmin = true; player.adminBy = 'account'; broadcastAll({ t:'admin_status', id, name:player.name, isAdmin:true }, id); }
          send(ws, { t:'admin_ok', auto:true, reports: moderation.openCount() });
        } else if(player.adminBy === 'account'){
          player.isAdmin = false; player.adminBy = null;
          send(ws, { t:'admin_off' });
          broadcastAll({ t:'admin_status', id, name:player.name, isAdmin:false }, id);
        }
        broadcastAll({ t:'player_join', id, ck:nc.keyOf(player), name:player.name, avatar:player.avatar, world:player.world, isAdmin:player.isAdmin }, id);
        nc.onHello(player, prevKey);
        break;
      }
      case 'presence': {
        const num = (v, m) => { const x = +v; return Number.isFinite(x) ? Math.max(-m, Math.min(m, x)) : 0; };
        // (the lobby is a continent: 4,600 km each way from Lobby Avenue, and more with every game and every continent)
        const far = (msg.world || player.world) === 'lobby' ? LANDS.EDGE + 10000 : 1e5;
        player.x = num(msg.x, far); player.y = num(msg.y, 1e5); player.z = num(msg.z, far);
        player.ry = num(msg.ry, 1e3); player.anim = typeof msg.anim === 'string' && /^[a-z0-9_]{1,16}$/i.test(msg.anim) ? msg.anim : 'idle';
        if(msg.world !== undefined && !(typeof msg.world === 'string' && sec.WORLD_RE.test(msg.world))) msg.world = undefined;
        if(player.userId){
          const u = accounts.getUser(player.userId);
          if(u && !(player.pstate && player.pstate.veh)) accounts.noteMove(u, player.x, player.z);   // (walking, not driving or flying)
        }
        if(msg.world && msg.world !== player.world){
          const prevWorld = player.world;
          player.world = msg.world;
          if(player.userId){
            const u = accounts.getUser(player.userId);
            if(u && player.world !== 'home') accounts.noteWorldVisit(u, player.world);
          }
          player.animState = null; // a new game: animations from the last one are over
          if(player.pstate) player.pstate.veh = null;   // (and out of whatever they were driving or flying)
          broadcastWorld(prevWorld, { t:'player_leave_world', id, world: prevWorld }, id);
          broadcastWorld(player.world, { t:'player_join_world', id, ck:nc.keyOf(player), name:player.name, avatar:player.avatar, world:player.world, isAdmin:player.isAdmin, pstate:player.pstate || null }, id);
          // and the newcomer gets everyone-already-here's leaderboard stats / knocked-out state
          for(const other of players.values()){
            if(other.id !== id && other.world === player.world && other.pstate) send(ws, { t:'pstate', id:other.id, dead:other.pstate.dead, stats:other.pstate.stats, veh:other.pstate.veh || null });
            if(other.id !== id && other.world === player.world && other.animState) send(ws, { t:'anim', id:other.id, tracks:other.animState });
          }
          if(player.partyCode) touchParty(player.partyCode);
          if(player.world === BATTLE_WORLD) battleEnter(player);
          const gk = gameKeyForWorld(player.world);
          if(gk){ gameStat(gk).visits++; gameStatsDirty = true; }
        }
        broadcastWorld(player.world, { t:'presence', id, x:player.x,y:player.y,z:player.z, ry:player.ry, anim:player.anim, world:player.world }, id);
        break;
      }
      case 'admin_auth': {
        // Real server-side check — a client can set whatever it wants locally, but only
        // this comparison against the server's own password can ever set isAdmin=true.
        // a few tries per connection, so the password can't be guessed by brute force
        player.adminTries = (player.adminTries || 0) + 1;
        if(!sec.adminTryOk(ip)){ send(ws, { t:'admin_fail', locked:true }); break; }
        const passOk = player.adminTries <= 5 && isAdminPassword(String(msg.pass || '').slice(0, 200));
        if(!passOk) sec.adminFailed(ip, 'ws');
        if(passOk){
          sec.event('admin_login', { player: player.name, user: player.userId || null, ip: sec.ipTag(ip) });
          player.isAdmin = true;
          send(ws, { t:'admin_ok', reports: moderation.openCount() });
          broadcastAll({ t:'admin_status', id, name:player.name, isAdmin:true }, id);
        } else {
          send(ws, { t:'admin_fail' });
        }
        break;
      }
      case 'lobby_event_admin': {
        // only a verified admin can schedule, skip or reset the Storm; everyone hears about it
        if(!player.isAdmin) break;
        const now = Date.now();
        if(msg.action === 'schedule'){
          const secs = Math.round(Number(msg.seconds));
          if(!Number.isFinite(secs) || secs < 5 || secs > 7 * 24 * 3600) break;
          lobbyEvent = { phase:'scheduled', at: now + secs * 1000 };
          const when = secs < 90 ? secs + ' seconds' : Math.round(secs / 60) + ' minutes';
          broadcastAll({ t:'chat', scope:'global', from:id, name:'Neoblox', text: '⚡ THE STORM is coming to Lobby Avenue in ' + when + '! Be in the lobby to see it.', ts: now });
        } else if(msg.action === 'skip'){
          lobbyEvent = { phase:'done', at: now - LOBBY_EVENT_SHOW_MS };
        } else if(msg.action === 'reset'){
          lobbyEvent = { phase:'idle', at: 0 };
        } else break;
        saveLobbyEvent();
        broadcastAll(lobbyEventMsg());
        break;
      }
      case 'royale_admin': {
        // only a verified admin can schedule, skip or reset Ultimate Royale's start; everyone hears about it
        if(!player.isAdmin) break;
        const now = Date.now();
        if(msg.action === 'schedule'){
          const secs = Math.round(Number(msg.seconds));
          if(!Number.isFinite(secs) || secs < 5 || secs > 7 * 24 * 3600) break;
          royaleEvent = { phase:'scheduled', at: now + secs * 1000 };
          const when = secs < 90 ? secs + ' seconds' : secs < 5400 ? Math.round(secs / 60) + ' minutes' : Math.round(secs / 3600) + ' hours';
          broadcastAll({ t:'chat', scope:'global', from:id, name:'Neoblox', text: '☄️ ULTIMATE ROYALE starts in ' + when + '! Be in the Thunder Battle lobby to see it.', ts: now });
        } else if(msg.action === 'skip'){
          royaleEvent = { phase:'done', at: now - ROYALE_SHOW_MS };
        } else if(msg.action === 'reset'){
          royaleEvent = { phase:'idle', at: 0 };
        } else break;
        sec.event('admin_event', { by: player.name, what: 'Ultimate Royale event: ' + msg.action });
        saveRoyaleEvent();
        broadcastAll(royaleEventMsg());
        break;
      }
      case 'report': {
        // anyone can report someone they're playing with; admins review it
        const now = Date.now();
        if(player.reportAt && now - player.reportAt < 20000){ send(ws, { t:'report_err', text:'Wait a few seconds before sending another report.' }); break; }
        const target = msg.targetId ? players.get(String(msg.targetId)) : [...players.values()].find(p => p.name.toLowerCase() === String(msg.targetName || '').trim().toLowerCase());
        if(!target || target.id === id){ send(ws, { t:'report_err', text: target ? "You can't report yourself." : "That player isn't here right now." }); break; }
        player.reportAt = now;
        const tu = target.userId ? accounts.getUser(target.userId) : null;
        const r = moderation.add({
          reporter: { name: player.name, userId: player.userId }, reporterKey: player.userId ? 'u' + player.userId : 'g' + id,
          target: { name: target.name, userId: target.userId, username: tu ? tu.username : null },
          reason: String(msg.reason || ''), details: msg.details, world: player.world || '', evidence: target.chatLog,
        });
        if(r.error){ send(ws, { t:'report_err', text: r.error }); break; }
        send(ws, { t:'report_ok', name: target.name });
        const open = moderation.openCount();
        for(const a of players.values()) if(a.isAdmin) send(a.ws, { t:'admin_report_new', name: r.target.name, by: r.reporter.name, reason: moderation.REASONS[r.reason], open });
        break;
      }
      case 'admin_reports': {
        if(!player.isAdmin) break;
        const which = msg.which === 'done' ? 'done' : 'open';
        // (who's online right now, so a report can be acted on: kick needs them here)
        const list = moderation.list(which).map(r => {
          const on = [...players.values()].find(p => (r.target.userId && p.userId === r.target.userId) || (!r.target.userId && p.name === r.target.name));
          return Object.assign(r, { onlineId: on ? on.id : null, banned: r.target.userId ? !!accounts.banOf(accounts.getUser(r.target.userId)) : false });
        });
        send(ws, { t:'admin_reports', which, list, open: moderation.openCount() });
        break;
      }
      case 'admin_report_close': {
        if(!player.isAdmin) break;
        const res = moderation.close(msg.id, { by: player.name, status: msg.status, action: msg.action, note: msg.note });
        send(ws, { t:'admin_result', ok: !res.error, text: res.error || (msg.status === 'dismissed' ? 'Report dismissed.' : 'Report closed.'), refresh: 'reports' });
        break;
      }
      case 'admin_ban': {
        // a ban is announced to everyone, like a kick — never silent
        if(!player.isAdmin) break;
        let u = null, report = null;
        if(msg.reportId){ report = moderation.get(msg.reportId); if(report && report.target.userId) u = accounts.getUser(report.target.userId); }
        else if(msg.targetId){ const t = players.get(String(msg.targetId)); if(t && t.userId) u = accounts.getUser(t.userId); else if(t){ send(ws, { t:'admin_result', ok:false, text: t.name + " is playing as a guest (no account) — kick them instead." }); break; } }
        else u = accounts.findUser(msg.username);
        if(!u){ send(ws, { t:'admin_result', ok:false, text: report ? report.target.name + ' was playing as a guest (no account to ban) — kick them if they\'re here.' : 'No account called "' + String(msg.username || '').slice(0, 24) + '".' }); break; }
        if(u.id === player.userId){ send(ws, { t:'admin_result', ok:false, text: "You can't ban yourself." }); break; }
        const res = accounts.banUser(u, player.name, msg.reason, msg.days);
        if(res.error){ send(ws, { t:'admin_result', ok:false, text: res.error }); break; }
        const end = res.ban.until ? 'for ' + Math.round((res.ban.until - Date.now()) / 86400000) + ' day' + (Math.round((res.ban.until - Date.now()) / 86400000) === 1 ? '' : 's') : 'for good';
        broadcastAll({ t:'chat', scope:'global', from:id, name:player.name, text: '🔨 ' + player.name + ' banned ' + u.username + ' ' + end + '.', ts: Date.now() });
        // everyone playing on that account is out, right now
        for(const p of players.values()) if(p.userId === u.id){
          send(p.ws, Object.assign({ t:'banned', text: accounts.banText(u.ban) }, res.ban));
          const w = p.ws; setTimeout(() => { try{ w.close(); }catch(e){} }, 200);
        }
        sec.event('admin_ban', { by: player.name, target: u.username, days: +msg.days || 0, reason: String(msg.reason || '').slice(0, 80) });
        if(report) moderation.close(report.id, { by: player.name, status: 'resolved', action: 'banned', note: msg.reason });
        else moderation.closeAbout({ userId: u.id, name: u.username }, player.name, 'banned');
        send(ws, { t:'admin_result', ok:true, text: u.username + ' is banned ' + end + '.', refresh: 'all' });
        break;
      }
      case 'admin_unban': {
        if(!player.isAdmin) break;
        const u = accounts.findUser(msg.username);
        const res = accounts.unbanUser(u);
        if(!res.error) sec.event('admin_unban', { by: player.name, target: u.username });
        send(ws, { t:'admin_result', ok: !res.error, text: res.error || u.username + ' can log in again.', refresh: 'bans' });
        break;
      }
      case 'admin_bans': {
        if(!player.isAdmin) break;
        send(ws, { t:'admin_bans', list: accounts.listBans() });
        break;
      }
      case 'admin_security': {
        if(!player.isAdmin) break;
        send(ws, { t:'admin_security', list: sec.recent(200) });
        break;
      }
      case 'admin_kick': {
        // Visible, announced moderation — never a silent removal. Everyone in the game sees
        // who did it and who it happened to, same as any other chat message.
        if(!player.isAdmin) break;
        const target = players.get(String(msg.targetId || ''));
        if(target && target.id !== player.id){
          broadcastAll({ t:'chat', scope:'global', from:id, name:player.name, text: '🛑 '+player.name+' kicked '+target.name+' from the game.', ts: Date.now() });
          sec.event('admin_kick', { by: player.name, target: target.name });
          send(target.ws, { t:'kicked', by: player.name });
          setTimeout(() => { try{ target.ws.close(); }catch(e){} }, 150);
          if(msg.reportId){ moderation.close(msg.reportId, { by: player.name, status: 'resolved', action: 'kicked' }); send(ws, { t:'admin_result', ok:true, text: target.name + ' was kicked.', refresh: 'reports' }); }
        } else if(msg.reportId) send(ws, { t:'admin_result', ok:false, text: "They're not in the game right now." });
        break;
      }
      case 'pstate': {
        // In-experience state others need to see: knocked out (your character fell apart) and
        // your leaderboard stats (e.g. Stage in an obby, KOs in Thunder Battle). Cosmetic and
        // self-reported, like presence — sanitized to a few short numbers/strings.
        const st = player.pstate || (player.pstate = { dead:false, stats:{}, veh:null });
        // the plane or car they're in, in the lobby (vehicles.js decides what's possible). A made-up
        // one is dropped without a word, and so is anything past 20 a second.
        if(msg.veh !== undefined){
          if(msg.veh !== null){
            if(player.world !== 'lobby' || !sec.bucket(player.vehB = player.vehB || {}, 20, 30)) break;
            const veh = cleanVehicle(msg.veh); if(!veh) break;
            st.veh = veh; player.x = veh.x; player.y = veh.y; player.z = veh.z;
          } else if(!st.veh) break; else st.veh = null;
        }
        if(typeof msg.dead === 'boolean') st.dead = msg.dead;
        if(msg.stats && typeof msg.stats === 'object' && !Array.isArray(msg.stats)){
          const out = {};
          Object.keys(msg.stats).slice(0, 4).forEach(k => {
            const key = String(k).replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 16);
            const v = msg.stats[k];
            if(!key) return;
            if(typeof v === 'number' && Number.isFinite(v)) out[key] = Math.max(-1e9, Math.min(1e9, Math.round(v)));
            else if(typeof v === 'string') out[key] = v.slice(0, 16);
          });
          st.stats = out;
        }
        broadcastWorld(player.world, { t:'pstate', id, dead: st.dead, stats: st.stats, veh: st.veh || null }, id);
        break;
      }
      case 'emote': {
        if(typeof msg.kind !== 'string' || !/^[a-z0-9_]{1,24}$/i.test(msg.kind) || !sec.bucket(player.emoteB = player.emoteB || {}, 2, 6)) break;
        broadcastWorld(player.world, { t:'emote', id, kind: msg.kind }, id);
        break;
      }
      case 'anim': {
        // Animations a game's scripts are playing on this player's own character, for everyone
        // else in the same game to see (and anyone who joins later). Cosmetic, like presence —
        // checked, size-capped and rate-limited here, and checked again by every receiver.
        const now = Date.now();
        player.animBucket = Math.min(10, (player.animBucket === undefined ? 10 : player.animBucket) + (now - (player.animAt || now)) / 200);
        player.animAt = now;
        if(player.animBucket < 1) break;
        player.animBucket -= 1;
        const tracks = sanitizeAnimTracks(msg.tracks);
        if(!tracks) break;
        player.animState = tracks.length ? tracks : null;
        broadcastWorld(player.world, { t:'anim', id, tracks }, id);
        break;
      }
      case 'chat': {
        if(msg.scope === 'game' && typeof msg.text === 'string' && msg.text.indexOf(GAME_EVT_PREFIX) === 0){
          handleGameEvent(player, msg.text);
          break;
        }
        const text = sec.cleanChat(msg.text);
        if(!text.trim()) break;
        if(!player.isAdmin){
          const now = Date.now();
          player.chatT = (player.chatT || []).filter(t => now - t < 5000);
          const same = player.chatLog.filter(c => c.text === text.slice(0, 300) && now - c.at < 30000).length;
          if(player.chatT.length >= 6 || same >= 2 || (player.mutedUntil && now < player.mutedUntil)){
            if(player.chatT.length >= 12 && !(player.mutedUntil > now)){ player.mutedUntil = now + 30000; sec.event('chat_flood', { player: player.name, user: player.userId || null, ip: sec.ipTag(ip) }); }
            send(ws, { t:'chat', scope:'global', from:'', name:'Neoblox', text: player.mutedUntil > now ? '🔇 Too many messages — you can chat again in ' + Math.ceil((player.mutedUntil - now) / 1000) + ' seconds.' : '⏳ Slow down — you\'re sending messages too fast.', ts: now });
            player.chatT.push(now);
            break;
          }
          player.chatT.push(now);
        }
        if(player.userId){
          const u = accounts.getUser(player.userId);
          if(u) accounts.noteChat(u);
        }
        const scope = msg.scope === 'party' ? 'party' : msg.scope === 'game' ? 'game' : 'global';
        const out = { t:'chat', scope, from:id, name:player.name, text, ts: Date.now() };
        // (the last few things each player said, in case someone reports them)
        player.chatLog.push({ at: out.ts, text: text.slice(0, 300), scope }); if(player.chatLog.length > 15) player.chatLog.shift();
        if(scope === 'party'){
          const party = partyOf(id);
          if(party) for(const mid of party.members) sendTo(mid, out);
          else sendTo(id, out); // solo — echo back so the UI shows it
        } else if(scope === 'game'){
          broadcastWorld(player.world, out); // includes sender
        } else {
          broadcastAll(out); // players map includes the sender, so this reaches everyone
        }
        break;
      }
      case 'party_create': {
        if(player.partyCode) leavePartyInternal(id);
        const code = newParty(player);
        if(player.userId){ const u = accounts.getUser(player.userId); if(u) accounts.notePartyJoin(u); }
        broadcastPartyUpdate(code);
        break;
      }
      case 'party_join': {
        if(sec.limit('pjoin:' + ip, 20, 60000)){ send(ws, { t:'party_error', reason:'not_found', code:'' }); break; }
        const code = String(msg.code || '').toUpperCase().trim().slice(0, 8);
        const party = parties.get(code);
        // (back: this is the game itself, picking up after a dropped connection — no need to say it's over)
        if(!party){ send(ws, { t:'party_error', reason: msg.key ? 'back' : 'not_found', code }); break; }
        if(player.partyCode === code){ broadcastPartyUpdate(code); break; }
        if(party.members.size >= PARTY_MAX){ send(ws, { t:'party_error', reason:'full', code }); break; }
        if(player.partyCode) leavePartyInternal(id);
        const back = typeof msg.key === 'string' && party.back.get(msg.key); if(back) party.back.delete(msg.key);
        party.members.add(id); party.invited.delete(id); party.emptyAt = 0;
        if(party.members.size === 1 || (back && back.lead && Date.now() - back.at < PARTY_BACK_MS)) party.leader = id;
        player.partyCode = code; player.partyKey = crypto.randomBytes(9).toString('hex');
        if(player.userId){ const u = accounts.getUser(player.userId); if(u) accounts.notePartyJoin(u); }
        broadcastPartyUpdate(code);
        tbm.callIn(player);   // (they're waiting for a match right now: in you go)
        break;
      }
      case 'party_leave': {
        leavePartyInternal(id);
        send(ws, { t:'party_update', code:null, leader:null, members:[] });   // (you're out: say so, so your screen stops showing it)
        break;
      }
      case 'party_invite': {
        if(!sec.bucket(player.invB = player.invB || {}, 0.2, 5)) break;
        const target = players.get(String(msg.targetId || ''));
        if(!target || target.id === id) break;
        let code = player.partyCode;
        if(!code){ code = newParty(player); broadcastPartyUpdate(code); }
        const party = parties.get(code);
        if(party.members.has(target.id)){ send(ws, { t:'party_error', reason:'already', code, name: target.name }); break; }
        party.invited.add(target.id);
        send(target.ws, { t:'party_invited', from:id, name:player.name, code, n: party.members.size, world: player.world || null });
        send(ws, { t:'party_invite_sent', to: target.id, name: target.name });
        break;
      }
      case 'party_decline': {
        if(!sec.bucket(player.decB = player.decB || {}, 1, 5)) break;
        const party = parties.get(String(msg.code || '').toUpperCase().slice(0, 8));
        if(party && party.invited.delete(id)) for(const mid of party.members) if(mid === msg.from) sendTo(mid, { t:'party_declined', name: player.name });
        break;
      }
      case 'party_ready': {
        const party = partyOf(id); if(!party || !sec.bucket(player.rdyB = player.rdyB || {}, 2, 6)) break;
        if(msg.on) party.ready.add(id); else party.ready.delete(id);
        broadcastPartyUpdate(player.partyCode);
        break;
      }
      case 'gvoice_join': {
        if(!globalVoice.has(id) && globalVoice.size >= MAX_GLOBAL_VOICE){ send(ws, { t:'gvoice_full' }); break; }
        if(player.userId){ const u = accounts.getUser(player.userId); if(u) accounts.noteGVoiceJoin(u); }
        globalVoice.add(id);
        const roster = [...globalVoice].filter(v=>v!==id);
        send(ws, { t:'gvoice_roster', peers: roster });
        for(const pid of roster) sendTo(pid, { t:'gvoice_peer_join', id, name: player.name });
        broadcastGlobalVoiceUpdate();
        break;
      }
      case 'gvoice_leave': {
        if(!globalVoice.has(id)) break;
        globalVoice.delete(id);
        for(const pid of globalVoice) sendTo(pid, { t:'gvoice_peer_leave', id });
        broadcastGlobalVoiceUpdate();
        break;
      }
      case 'voice_join': {
        const party = partyOf(id);
        if(!party) break;
        party.voice.add(id);
        const roster = [...party.voice].filter(v=>v!==id);
        send(ws, { t:'voice_roster', code: player.partyCode, peers: roster });
        for(const pid of roster) sendTo(pid, { t:'voice_peer_join', id });
        broadcastPartyUpdate(player.partyCode);
        break;
      }
      case 'voice_leave': {
        const party = partyOf(id);
        if(!party) break;
        party.voice.delete(id);
        for(const pid of party.members) if(pid!==id) sendTo(pid, { t:'voice_peer_leave', id });
        broadcastPartyUpdate(player.partyCode);
        break;
      }
      case 'rtc_signal': {
        // relay WebRTC offer/answer/ICE between two voice peers — either two party voice
        // members, or two people both in the global voice room (never a mix of the two).
        if(!msg.to || !msg.data || typeof msg.to !== 'string') break;
        if(JSON.stringify(msg.data).length > 64000) break;
        const scope = msg.scope === 'global' ? 'global' : 'party';
        if(scope === 'global'){
          if(!globalVoice.has(id) || !globalVoice.has(msg.to)) break;
        } else {
          const party = partyOf(id);
          if(!party || !party.members.has(msg.to)) break;
        }
        sendTo(msg.to, { t:'rtc_signal', from:id, data: msg.data, scope });
        break;
      }
      case 'voice_speaking': {
        // Live "who's talking right now" indicator — relayed only to players who'd actually
        // see this avatar (same world), same trust model as emote/presence: no server-side
        // check that the sender is really in a voice room, since a false positive here is
        // harmless (a mic icon blinking on someone not in voice, at worst).
        broadcastWorld(player.world, { t:'voice_speaking', id, speaking: !!msg.speaking }, id);
        break;
      }
      default:
        if(msg.t.startsWith('nc_')) nc.handle(player, msg);
        else if(msg.t.startsWith('tb_bg_')) bg.handle(player, msg);
        else if(msg.t.startsWith('tb_')) tbm.handle(player, msg);
        break;
    }
  });

  ws.on('close', () => {
    const n = (wsPerIp.get(ip) || 1) - 1; if(n > 0) wsPerIp.set(ip, n); else wsPerIp.delete(ip);
    players.delete(id);
    nc.onClose(player);
    tbm.onClose(player); bg.onClose(player);
    leavePartyInternal(id, player);   // (they're already off the list: hand them over, or they'd stay in the party as a ghost)
    if(globalVoice.has(id)){
      globalVoice.delete(id);
      for(const pid of globalVoice) sendTo(pid, { t:'gvoice_peer_leave', id });
      broadcastGlobalVoiceUpdate();
    }
    broadcastAll({ t:'player_leave', id, world: player.world });
  });
  ws.on('error', () => {});
});

// everything that's waiting to be saved, now. → did it work?
function saveAll(){ saveGameStats(); nc.save(); countries.flush(); bg.save && bg.save(); accounts.saveSessions(); return accounts.saveNow(); }
// start again from what's on the disk (a backup was put in: snapshot.js). Everybody's page finds its way back by itself in a few seconds
function restart(){
  if(typeof globalThis.NEOBLOX_RESTART === 'function') return globalThis.NEOBLOX_RESTART();   // (on Cloudflare: worker/index.js)
  setTimeout(() => {
    for(const p of players.values()) try{ p.ws.close(1012, 'restarting'); }catch(e){} try{ server.closeAllConnections && server.closeAllConnections(); }catch(e){}
    const gone = process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_NAME; if(gone){ console.log('Starting again with the backup that was put in…'); process.exit(1); }   // (Railway starts a server that stopped like this again)
    // anywhere else: this process makes way for a new one, and only passes on what it's told
    process.removeAllListeners('SIGTERM'); process.removeAllListeners('SIGINT'); process.removeAllListeners('exit'); wss.close(); server.close(() => { const c = require('child_process').spawn(process.execPath, process.argv.slice(1), { stdio: 'inherit' }); for(const s of ['SIGTERM', 'SIGINT']) process.on(s, () => c.kill(s)); c.on('exit', (code) => process.exit(code === null ? 1 : code)); });
  }, 250);
}

server.listen(PORT, () => {
  console.log(`Neoblox server listening on :${PORT}`);
  console.log(`  static site: http://localhost:${PORT}/`);
  console.log(`  websocket:   ws://localhost:${PORT}/ws`);
});
