// accounts.js — user accounts, token currency, quests, and avatar uploads for Neoblox.
//
// Self-contained on purpose: server.js just requires this and calls a handful of hooks at the
// right points in its existing WebSocket handlers (hello/presence/chat/party/voice). Persisted
// to ./data/users.json (+ uploaded avatar files under ./data/avatars/*.glb) so accounts, token
// balances and avatars survive restarts — as long as ./data sits on a real persistent volume
// (a Railway Volume in production, or just a normal disk when self-hosting elsewhere). Without
// one this resets on every redeploy, the same limitation worlds.json already had before this.
//
// Passwords are hashed with Node's built-in crypto.scrypt (salt + scrypt + timing-safe compare)
// rather than adding bcrypt as a dependency — scrypt is a well-regarded, memory-hard KDF and
// this avoids a native-module build step on top of what Railway's Railpack builder already does.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeJsonAtomic, readJson, sweepTemp } = require('./store');

const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const AVATARS_DIR = path.join(DATA_DIR, 'avatars');

fs.mkdirSync(AVATARS_DIR, { recursive: true });
sweepTemp(DATA_DIR);

function loadUsers(){ const list = readJson(USERS_FILE, []); return Array.isArray(list) ? list : []; }
let dirty = false;
let users = loadUsers();
// Fields left over from an old, since-removed cross-game account link (storm* ids/names/coin
// mirror plus the mirrored restriction flags). Dropped on load (and written back on the next
// save) so they don't linger; passwords, tokens, stats and avatars are untouched.
const LEGACY_FIELDS = new Set(['restricted', 'ageGroup', 'kidSettings']);
const isLegacyField = (k) => LEGACY_FIELDS.has(k) || /^storm[A-Z]/.test(k);
users.forEach(u => {
  if(!u || typeof u !== 'object') return;
  Object.keys(u).forEach(k => { if(isLegacyField(k)){ delete u[k]; dirty = true; } });
});
function markDirty(){ dirty = true; }
// → is everything on the disk now?
function saveNow(){
  if(!dirty) return true;
  try{
    writeJsonAtomic(USERS_FILE, users);
    dirty = false; return true;
  }catch(e){ console.error('failed to save users.json', e); return false; }
}
// Presence updates arrive ~10x/sec per player and touch stats (distanceWalked) — flushing to
// disk on every one of those would hammer the filesystem, so writes batch on a short interval
// instead, plus immediately after anything a player is actively waiting on (register/login/
// claim/avatar upload all call saveNow() directly too).
setInterval(saveNow, 15000);
process.on('SIGTERM', () => { saveNow(); saveSessions(); process.exit(0); });
process.on('SIGINT', () => { saveNow(); saveSessions(); process.exit(0); });

const byId = new Map();
const byUsernameLower = new Map();
function indexUser(u){ byId.set(u.id, u); byUsernameLower.set(u.username.toLowerCase(), u); }
users.forEach(indexUser);

let nextUserId = require('./edition').nextId(users.map(u => u.id));

function hashPassword(password){
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return salt + ':' + hash;
}
function verifyPassword(password, stored){
  const parts = String(stored||'').split(':');
  if(parts.length !== 2) return false;
  const [salt, hash] = parts;
  const test = crypto.scryptSync(password, salt, 64).toString('hex');
  const a = Buffer.from(hash, 'hex'), b = Buffer.from(test, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// the password rules live in security.js; server.js hands them over at start-up
let passwordRules = (pw)=> String(pw || '').length < 8 ? 'Passwords need at least 8 characters.' : null;
function setPasswordRules(fn){ if(typeof fn === 'function') passwordRules = fn; }
function todayKey(){ return new Date().toISOString().slice(0,10); }

// Server is the single source of truth for what counts as "done" and what it pays — the client
// only ever displays progress it's told, never decides completion or awards itself tokens.
const QUESTS = [
  { id:'welcome',        title:'Welcome Gift',       desc:'Thanks for joining Neoblox!',    reward:50, repeat:'once',  goal:1,   stat:()=>1 },
  { id:'sky_rusher',     title:'Obby Time',          desc:'Play Sky Rush',                  reward:20, repeat:'once',  goal:1,   stat:s=>(s.worldsVisited||[]).includes('play:sky') ? 1 : 0 },
  { id:'thunder_rookie', title:'Into the Storm',     desc:'Play Thunder Battle',            reward:20, repeat:'once',  goal:1,   stat:s=>(s.worldsVisited||[]).some(w=> w === 'battle' || w === 'tb') ? 1 : 0 },
  { id:'world_builder',  title:'World Builder',      desc:'Publish a world from NeoStudio', reward:60, repeat:'once',  goal:1,   stat:s=>s.worldsPublished||0 },
  { id:'first_steps',    title:'First Steps',        desc:'Send your first chat message',  reward:20, repeat:'once',  goal:1,   stat:s=>s.chatCount||0 },
  { id:'chatterbox',     title:'Chatterbox',         desc:'Send 25 chat messages',          reward:50, repeat:'once',  goal:25,  stat:s=>s.chatCount||0 },
  { id:'world_traveler', title:'World Traveler',     desc:'Visit 3 different worlds',       reward:40, repeat:'once',  goal:3,   stat:s=>(s.worldsVisited||[]).length },
  { id:'party_starter',  title:'Party Starter',      desc:'Create or join a party',         reward:25, repeat:'once',  goal:1,   stat:s=>s.partyJoins||0 },
  { id:'voice_of_lobby', title:'Voice of the Lobby', desc:'Join the global voice room',     reward:25, repeat:'once',  goal:1,   stat:s=>s.gvoiceJoins||0 },
  { id:'marathoner',     title:'Marathoner',         desc:'Walk a cumulative 500m',         reward:60, repeat:'once',  goal:500, stat:s=>Math.floor(s.distanceWalked||0) },
  { id:'trendsetter',    title:'Trendsetter',        desc:'Upload a custom avatar model',   reward:50, repeat:'once',  goal:1,   stat:s=>s.hasUploadedAvatar ? 1 : 0 },
  { id:'daily_login',    title:'Daily Check-in',     desc:'Log in today',                   reward:15, repeat:'daily', goal:1,   stat:s=>(s.loginDates||[]).includes(todayKey()) ? 1 : 0 },
];

function freshStats(){
  return { chatCount:0, worldsVisited:[], partyJoins:0, gvoiceJoins:0, distanceWalked:0, hasUploadedAvatar:false, loginDates:[], lastX:null, lastZ:null };
}

function questProgressFor(u){
  const claimed = u.claimedQuests || {};
  return QUESTS.map(q => {
    const progress = Math.min(q.goal, q.stat(u.stats || freshStats()));
    const claimedMark = claimed[q.id];
    const alreadyClaimed = q.repeat === 'daily' ? claimedMark === todayKey() : !!claimedMark;
    return {
      id: q.id, title: q.title, desc: q.desc, reward: q.reward, repeat: q.repeat,
      progress, goal: q.goal,
      complete: progress >= q.goal,
      claimed: alreadyClaimed,
      canClaim: progress >= q.goal && !alreadyClaimed,
    };
  });
}

// ---- Avatar Shop: accessories and faces bought with tokens. The server is the only one that
// decides prices and what you own; the client just draws the items. ----
const SHOP_ITEMS = [
  { id:'cap_red',      name:'Sporty Cap',          kind:'hat',  price:40  },
  { id:'party_hat',    name:'Party Hat',           kind:'hat',  price:30  },
  { id:'top_hat',      name:'Fancy Top Hat',       kind:'hat',  price:75  },
  { id:'viking_helm',  name:'Viking Helm',         kind:'hat',  price:120 },
  { id:'royal_crown',  name:'Royal Crown',         kind:'hat',  price:250 },
  { id:'bunny_ears',   name:'Bunny Ears',          kind:'hat',  price:45  },
  { id:'neon_halo',    name:'Neon Halo',           kind:'hat',  price:200 },
  { id:'headphones',   name:'Pro Headphones',      kind:'hat',  price:90  },
  { id:'pixel_shades', name:'Pixel Shades',        kind:'face_acc', price:60 },
  { id:'backpack',     name:'Adventurer Backpack', kind:'back', price:50  },
  { id:'hero_cape',    name:'Hero Cape',           kind:'back', price:80  },
  { id:'sky_wings',    name:'Sky Wings',           kind:'back', price:300 },
  { id:'face_grin',    name:'Big Grin',            kind:'face', price:20  },
  { id:'face_wink',    name:'Wink',                kind:'face', price:25  },
  { id:'face_shocked', name:'Shocked',             kind:'face', price:25  },
  { id:'face_chill',   name:'Chill',               kind:'face', price:40  },
  // animation packs: change how you idle, walk, jump and fall (drawn by public/rbx/animpacks.js)
  { id:'anim_toy',        name:'Toy Animation Pack',        kind:'anim', price:60  },
  { id:'anim_zombie',     name:'Zombie Animation Pack',     kind:'anim', price:80  },
  { id:'anim_cartoony',   name:'Cartoony Animation Pack',   kind:'anim', price:90  },
  { id:'anim_robot',      name:'Robot Animation Pack',      kind:'anim', price:100 },
  { id:'anim_stylish',    name:'Stylish Animation Pack',    kind:'anim', price:120 },
  { id:'anim_ninja',      name:'Ninja Animation Pack',      kind:'anim', price:150 },
  { id:'anim_superhero',  name:'Superhero Animation Pack',  kind:'anim', price:200 },
  { id:'anim_levitation', name:'Levitation Animation Pack', kind:'anim', price:250 },
];
const SHOP_BY_ID = new Map(SHOP_ITEMS.map(i => [i.id, i]));
// Unlimited tokens for the game owner's own accounts: set UNLIMITED_TOKENS on the server to a
// comma-separated list of usernames (e.g. UNLIMITED_TOKENS=mohamed111111). Those accounts can buy
// anything without spending tokens. Only whoever runs the server can set it.
const UNLIMITED = new Set(String(process.env.UNLIMITED_TOKENS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
function hasUnlimitedTokens(u){ return !!(u && u.username && UNLIMITED.has(String(u.username).toLowerCase())); }
// Admin accounts: set ADMIN_USERS on the server to a comma-separated list of usernames — logging in
// to one of them makes you admin straight away (no /admin password needed). Left unset, the game
// owner's UNLIMITED_TOKENS accounts are the admins. Only whoever runs the server can set either.
const ADMIN_USERS = new Set(String(process.env.ADMIN_USERS || process.env.UNLIMITED_TOKENS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
const isAdminName = (n) => ADMIN_USERS.has(String(n || '').trim().toLowerCase());
function isAdminAccount(u){ return !!(u && u.username && ADMIN_USERS.has(String(u.username).toLowerCase())); }

function buyItem(u, itemId){
  if(!u) return { error:'Log in to buy items.' };
  const item = SHOP_BY_ID.get(String(itemId||''));
  if(!item) return { error:'That item isn\'t in the shop.' };
  u.inventory = Array.isArray(u.inventory) ? u.inventory : [];
  if(u.inventory.includes(item.id)) return { error:'You already own this.' };
  const unlimited = hasUnlimitedTokens(u);
  if(!unlimited && (u.tokens||0) < item.price) return { error:'Not enough tokens — finish quests to earn more!' };
  if(!unlimited) u.tokens -= item.price;
  u.inventory.push(item.id);
  markDirty(); saveNow();
  return { user:u, item };
}
// Paying for a game pass / developer product another player made (see market.js): the buyer
// pays `price` tokens and the game's creator earns CREATOR_SHARE of it (the rest just
// disappears, which slows down farming tokens with extra accounts). Free — and no earnings —
// when the creator buys their own item, or for UNLIMITED_TOKENS accounts (whose tokens aren't
// real, so they must never turn into real tokens for someone else).
const CREATOR_SHARE = 0.7;
function payForGameItem(buyer, creatorId, price){
  if(!buyer) return { error:'Log in to buy this.' };
  price = Math.max(0, Math.floor(Number(price) || 0));
  const own = creatorId && buyer.id === creatorId;
  const unlimited = hasUnlimitedTokens(buyer);
  const charged = own || unlimited ? 0 : price;
  if((buyer.tokens || 0) < charged) return { error:'Not enough tokens — you need ' + (charged - (buyer.tokens || 0)) + ' more. Finish quests to earn some!' };
  buyer.tokens = (buyer.tokens || 0) - charged;
  let earned = 0;
  const creator = !own && !unlimited && creatorId ? byId.get(creatorId) : null;
  if(creator){ earned = Math.floor(charged * CREATOR_SHARE); creator.tokens = (creator.tokens || 0) + earned; }
  markDirty(); saveNow();
  return { charged, earned };
}
// Paying for a country (countries.js): the tokens leave together with a receipt, in one save. settleCountry takes
// the receipt away again once the country is saved too — or gives the tokens back, when it couldn't be.
function payForCountry(u, price, receipt){
  if(!u) return { error:'Log in first.' };
  price = Math.max(0, Math.floor(Number(price) || 0));
  const charged = hasUnlimitedTokens(u) ? 0 : price, have = u.tokens || 0;
  if(have < charged) return { error:'Not enough tokens — you need ' + (charged - have).toLocaleString('en-US') + ' more.', short: charged - have };
  if(charged) u.tokens = have - charged;
  u.countryReceipts = (Array.isArray(u.countryReceipts) ? u.countryReceipts : []).concat([Object.assign({}, receipt, { charged })]);
  markDirty(); if(saveNow()) return { charged };
  settleCountry(u, receipt.id, true); return { error:'That couldn\'t be saved — nothing was charged. Try again in a moment.' };
}
function settleCountry(u, id, refund){
  const all = Array.isArray(u && u.countryReceipts) ? u.countryReceipts : [], r = all.find(x => x.id === id); if(!r) return;
  if(refund && r.charged) u.tokens = (u.tokens || 0) + r.charged;
  u.countryReceipts = all.filter(x => x !== r); if(!u.countryReceipts.length) delete u.countryReceipts;
  markDirty(); saveNow();
}
const countryReceipts = () => users.flatMap(user => (Array.isArray(user && user.countryReceipts) ? user.countryReceipts : []).map(receipt => ({ user, receipt })));
// What a player may actually show on their avatar: only items their account owns. ugcKind(id)
// says what a player-made (UGC) item is — 'hat' / 'face_acc' / 'back' / 'body' — or null once
// it has been taken down, so taken-down items stop showing for everyone.
const ACCESSORY_KINDS = new Set(['hat', 'face_acc', 'back']);
function ownedCosmetics(u, wanted, ugcKind){
  const inv = new Set(u && Array.isArray(u.inventory) ? u.inventory : []);
  const kindOf = (id) => SHOP_BY_ID.has(id) ? SHOP_BY_ID.get(id).kind : (/^ugc_\d+$/.test(id) && ugcKind ? ugcKind(id) : null);
  const isAccessory = (id) => typeof id === 'string' && inv.has(id) && ACCESSORY_KINDS.has(kindOf(id));
  const acc = Array.isArray(wanted && wanted.accessories) ? Array.from(new Set(wanted.accessories.filter(isAccessory))).slice(0, 6) : [];
  const face = wanted && typeof wanted.face === 'string' && inv.has(wanted.face) && kindOf(wanted.face) === 'face' ? wanted.face : null;
  const animPack = wanted && typeof wanted.animPack === 'string' && inv.has(wanted.animPack) && kindOf(wanted.animPack) === 'anim' ? wanted.animPack : null;
  return { accessories: acc, face, animPack };
}
function ownsItem(u, id){ return !!(u && Array.isArray(u.inventory) && u.inventory.includes(id)); }
function addToInventory(u, id){
  if(!u) return;
  u.inventory = Array.isArray(u.inventory) ? u.inventory : [];
  if(!u.inventory.includes(id)) u.inventory.push(id);
  markDirty(); saveNow();
}
function noteWorldPublish(u){ if(!u) return; u.stats = u.stats||freshStats(); u.stats.worldsPublished = (u.stats.worldsPublished||0)+1; markDirty(); }

function publicUser(u){
  return {
    id: u.id,
    username: u.username,
    tokens: hasUnlimitedTokens(u) ? 999999999 : (u.tokens || 0),
    unlimited: hasUnlimitedTokens(u),
    avatarUrl: avatarUrlOf(u),
    quests: questProgressFor(u),
    inventory: Array.isArray(u.inventory) ? u.inventory.slice() : [],
  };
}

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;
function register(username, password){
  username = String(username||'').trim();
  password = String(password||'');
  if(!USERNAME_RE.test(username)) return { error:'Usernames are 3-20 characters: letters, numbers, underscore only.' };
  if(/^(admin|administrator|mod|moderator|neoblox|mparadise|system|server|staff|owner|anticheat|anti_cheat|support|official)\d*$/i.test(username.replace(/_/g, ''))) return { error:'That username is reserved — pick another one.' };
  const pwBad = passwordRules(password, username);
  if(pwBad) return { error: pwBad };
  if(byUsernameLower.has(username.toLowerCase())) return { error:'That username is already taken.' };
  const u = {
    id: String(nextUserId++),
    username,
    passwordHash: hashPassword(password),
    tokens: 0,
    avatarFile: null,
    stats: freshStats(),
    claimedQuests: {},
    inventory: [],
    createdAt: Date.now(),
  };
  users.push(u); indexUser(u); markDirty(); saveNow();
  return { user: u };
}
// (a made-up hash, checked when the username doesn't exist, so a login takes the same time either
// way and nobody can find out which usernames exist by timing it)
const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString('hex'));
function login(username, password){
  password = String(password || '');
  if(password.length > 128) return { error:'Wrong username or password.' };
  const u = byUsernameLower.get(String(username||'').trim().toLowerCase());
  if(!u){ verifyPassword(password, DUMMY_HASH); return { error:'Wrong username or password.' }; }
  if(!verifyPassword(password, u.passwordHash)) return { error:'Wrong username or password.' };
  const b = banOf(u);
  if(b) return { error: banText(b), banned: banPublic(b) };
  return { user: u };
}

// ---- bans: an admin can ban an account (for a while, or for good). A banned account can't log in,
// and every session it already had stops working at once (see userForToken). Admin accounts
// can't be banned. ----
function banOf(u){
  const b = u && u.ban;
  if(!b) return null;
  if(b.until && Date.now() >= b.until){ delete u.ban; markDirty(); return null; }
  return b;
}
function banPublic(b){ return { reason: b.reason || '', by: b.by || '', at: b.at, until: b.until || null }; }
function banText(b){
  const end = b.until ? 'until ' + new Date(b.until).toUTCString().replace(/:\d\d GMT$/, ' GMT') : 'for good';
  return 'This account is banned ' + end + (b.reason ? ' — ' + b.reason : '') + '.';
}
function banUser(u, by, reason, days){
  if(!u) return { error:'No such account.' };
  if(isAdminAccount(u)) return { error:"Admin accounts can't be banned." };
  const d = Number(days);
  u.ban = { by: String(by || '').slice(0, 24), reason: String(reason || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 200), at: Date.now(), until: d > 0 ? Date.now() + Math.min(d, 3650) * 86400000 : null };
  for(const [t, ss] of sessions) if(ss.uid === u.id) sessions.delete(t);
  touchSessions();
  markDirty(); saveNow();
  return { ok: true, ban: banPublic(u.ban) };
}
function unbanUser(u){
  if(!u) return { error:'No such account.' };
  if(!u.ban) return { error: u.username + " isn't banned." };
  delete u.ban; markDirty(); saveNow();
  return { ok: true };
}
function listBans(){ return users.filter(u => banOf(u)).map(u => Object.assign({ username: u.username }, banPublic(u.ban))).sort((a, b)=> b.at - a.at); }
function getUser(id){ return byId.get(id) || null; }
function findUser(username){ return byUsernameLower.get(String(username||'').trim().toLowerCase()) || null; }

// ---- sessions: bearer tokens. They're saved to ./data/sessions.json, so a redeploy doesn't log
// everyone out (as long as ./data is on a volume, like the rest). Only a SHA-256 of each token is
// kept, in memory and on disk: someone who got hold of the file still couldn't log in with it. ----
// A session ends after 30 days without being used; each account keeps at most 15 at once (the
// oldest go first), and logging out ends one straight away.
const SESSION_IDLE_MS = 30 * 86400000, SESSIONS_PER_USER = 15;
const sessionKey = (token) => crypto.createHash('sha256').update(token).digest('hex');
const sessions = new Map(); // sha256(token) -> { uid, at, seen }
let sessionsDirty = false, sessionTimer = null;
function loadSessions(){
  const d = readJson(SESSIONS_FILE, null), list = d && Array.isArray(d.sessions) ? d.sessions : [], now = Date.now();
  for(const s of list){
    if(!s || typeof s.k !== 'string' || !/^[0-9a-f]{64}$/.test(s.k) || !byId.has(s.uid)) continue;
    const seen = Number(s.seen), at = Number(s.at);
    if(!(seen > 0) || now - seen > SESSION_IDLE_MS){ sessionsDirty = true; continue; }
    sessions.set(s.k, { uid: s.uid, at: at > 0 ? at : seen, seen: Math.min(seen, now) });
  }
}
function saveSessions(){
  clearTimeout(sessionTimer); sessionTimer = null;
  if(!sessionsDirty) return;
  try{ writeJsonAtomic(SESSIONS_FILE, { v: 1, sessions: [...sessions].map(([k, s]) => ({ k, uid: s.uid, at: s.at, seen: s.seen })) }, { mode: 0o600 }); sessionsDirty = false; }
  catch(e){ console.error('failed to save sessions.json', e); }
}
// (a burst of logins is one save, a second later)
function touchSessions(){ sessionsDirty = true; if(!sessionTimer){ sessionTimer = setTimeout(saveSessions, 1000); sessionTimer.unref(); } }
loadSessions();
function createSession(userId){
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  sessions.set(sessionKey(token), { uid: userId, at: now, seen: now });
  const mine = [...sessions].filter(([, ss]) => ss.uid === userId).sort((a, b) => a[1].seen - b[1].seen);
  while(mine.length > SESSIONS_PER_USER) sessions.delete(mine.shift()[0]);
  touchSessions();
  return token;
}
function userForToken(token){
  if(typeof token !== 'string' || !token || token.length > 128) return null;
  const k = sessionKey(token), ss = sessions.get(k);
  if(!ss) return null;
  const now = Date.now();
  if(now - ss.seen > SESSION_IDLE_MS){ sessions.delete(k); touchSessions(); return null; }
  if(now - (ss.noted || ss.at) > 3600000){ ss.noted = now; touchSessions(); }   // (when it was last used matters by the day, not the second)
  ss.seen = now;
  const u = byId.get(ss.uid) || null;
  if(u && banOf(u)){ sessions.delete(k); touchSessions(); return null; }   // (banned: that session is over)
  return u;
}
function destroySession(token){ const gone = sessions.delete(sessionKey(String(token || ''))); if(gone) touchSessions(); return gone; }
setInterval(()=>{ const now = Date.now(); for(const [t, ss] of sessions) if(now - ss.seen > SESSION_IDLE_MS){ sessions.delete(t); sessionsDirty = true; } saveSessions(); }, 3600 * 1000).unref();

function noteLogin(u){
  if(!u) return;
  u.stats = u.stats || freshStats();
  const today = todayKey();
  if(!(u.stats.loginDates||[]).includes(today)){
    u.stats.loginDates = [...(u.stats.loginDates||[]).slice(-13), today];
    markDirty();
  }
}
function noteChat(u){ if(!u) return; u.stats = u.stats||freshStats(); u.stats.chatCount = (u.stats.chatCount||0)+1; markDirty(); }
function noteWorldVisit(u, world){
  if(!u || !world) return;
  u.stats = u.stats||freshStats();
  if(!(u.stats.worldsVisited||[]).includes(world)){
    u.stats.worldsVisited = [...(u.stats.worldsVisited||[]), world];
    markDirty();
  }
}
function noteMove(u, x, z){
  if(!u) return;
  u.stats = u.stats||freshStats();
  if(u.stats.lastX !== null && u.stats.lastZ !== null){
    const d = Math.hypot(x-u.stats.lastX, z-u.stats.lastZ);
    // A sane per-tick cap (5m) so a teleport/mode-switch/portal jump can't be replayed into
    // free distance — presence ticks land ~10x/sec, so 5m/tick is already a very generous
    // ceiling for genuine walking/running speed.
    if(d > 0 && d < 5){ u.stats.distanceWalked = (u.stats.distanceWalked||0) + d; markDirty(); }
  }
  u.stats.lastX = x; u.stats.lastZ = z;
}
function notePartyJoin(u){ if(!u) return; u.stats = u.stats||freshStats(); u.stats.partyJoins = (u.stats.partyJoins||0)+1; markDirty(); }
function noteGVoiceJoin(u){ if(!u) return; u.stats = u.stats||freshStats(); u.stats.gvoiceJoins = (u.stats.gvoiceJoins||0)+1; markDirty(); }
function noteAvatarUpload(u){ if(!u) return; u.stats = u.stats||freshStats(); u.stats.hasUploadedAvatar = true; u.avatarVer = Date.now(); markDirty(); }
// ?v= changes with every upload, so a new avatar shows right away instead of the cached old one
function avatarUrlOf(u){ return u && u.avatarFile ? ('/api/avatars/' + u.id + '.glb' + (u.avatarVer ? '?v=' + u.avatarVer : '')) : null; }

function claimQuest(u, questId){
  if(!u) return { error:'Not logged in.' };
  const q = QUESTS.find(x=>x.id===questId);
  if(!q) return { error:'No such quest.' };
  const progress = q.stat(u.stats||freshStats());
  if(progress < q.goal) return { error:'Not complete yet.' };
  u.claimedQuests = u.claimedQuests || {};
  const already = q.repeat==='daily' ? u.claimedQuests[q.id]===todayKey() : !!u.claimedQuests[q.id];
  if(already) return { error:'Already claimed.' };
  u.claimedQuests[q.id] = q.repeat==='daily' ? todayKey() : true;
  u.tokens = (u.tokens||0) + q.reward;
  markDirty(); saveNow();
  return { user: u, reward: q.reward };
}

// ---- Thunder Battle: Thunder+ (a pass bought once with tokens: better loot, auto aim, auto
// shoot) and its reward for winning. A match runs on the player's own device, so the server
// can't watch the win happen — instead each win needs a match ticket from when the match began,
// the match has to have lasted a while, a ticket pays once, and wins pay out a set number of
// times a day. That keeps the reward for playing, not for a script calling the API.
const TB_PLUS_ID = 'thunder_plus', TB_PLUS_PRICE = 100000, TB_WIN_REWARD = 20000;
// (3 minutes: a real win against 23 others can't come any sooner — the drop alone takes about one)
const TB_MIN_MATCH_MS = (+process.env.TB_MIN_WIN_S || 180) * 1000, TB_TICKET_MS = 45 * 60 * 1000, TB_WINS_PER_DAY = 20;
const tbTickets = new Map(); // ticket -> { uid, at }
function hasThunderPlus(u){ return !!(u && Array.isArray(u.inventory) && u.inventory.includes(TB_PLUS_ID)); }
function buyThunderPlus(u){
  if(!u) return { error:'Log in to get Thunder+.' };
  if(hasThunderPlus(u)) return { error:'You already have Thunder+.' };
  const unlimited = hasUnlimitedTokens(u);
  if(!unlimited && (u.tokens || 0) < TB_PLUS_PRICE) return { error:'Not enough tokens — Thunder+ costs ' + TB_PLUS_PRICE.toLocaleString('en-US') + ', you have ' + (u.tokens || 0).toLocaleString('en-US') + '.' };
  if(!unlimited) u.tokens -= TB_PLUS_PRICE;
  u.inventory = Array.isArray(u.inventory) ? u.inventory : [];
  u.inventory.push(TB_PLUS_ID);
  markDirty(); saveNow();
  return { user: u };
}
function startTbMatch(u){
  if(!u) return { error:'Not logged in.' };
  if(!hasThunderPlus(u)) return { error:'Thunder+ only.' };
  const now = Date.now();
  for(const [k, t] of tbTickets) if(now - t.at > TB_TICKET_MS || t.uid === u.id) tbTickets.delete(k);   // one open match each
  const ticket = crypto.randomBytes(16).toString('hex');
  tbTickets.set(ticket, { uid: u.id, at: now });
  return { ticket };
}
function claimTbWin(u, ticket){
  if(!u) return { error:'Not logged in.' };
  if(!hasThunderPlus(u)) return { error:'Thunder+ only.' };
  const t = tbTickets.get(String(ticket || ''));
  if(!t || t.uid !== u.id) return { error:'That match can\'t be rewarded.' };
  const age = Date.now() - t.at;
  if(age > TB_TICKET_MS) { tbTickets.delete(ticket); return { error:'That match can\'t be rewarded.' }; }
  if(age < TB_MIN_MATCH_MS) return { error:'That match was too short to reward.' };
  tbTickets.delete(ticket);
  const day = todayKey();
  if(!u.tbWins || u.tbWins.day !== day) u.tbWins = { day, n: 0 };
  if(u.tbWins.n >= TB_WINS_PER_DAY) return { error:'You\'ve had today\'s ' + TB_WINS_PER_DAY + ' rewarded wins — more tomorrow!' };
  u.tbWins.n++;
  u.tokens = (u.tokens || 0) + TB_WIN_REWARD;
  markDirty(); saveNow();
  return { user: u, reward: TB_WIN_REWARD, winsLeft: TB_WINS_PER_DAY - u.tbWins.n };
}

module.exports = {
  AVATARS_DIR,
  register, login, getUser, findUser, createSession, userForToken, destroySession, publicUser,
  noteLogin, noteChat, noteWorldVisit, noteMove, notePartyJoin, noteGVoiceJoin, noteAvatarUpload, avatarUrlOf, ownsItem, addToInventory,
  claimQuest, saveNow, markDirty,
  SHOP_ITEMS, buyItem, ownedCosmetics, noteWorldPublish,
  payForGameItem, payForCountry, settleCountry, countryReceipts, hasUnlimitedTokens, isAdminAccount, isAdminName, CREATOR_SHARE,
  countUsers: () => users.length, saveSessions,
  banOf, banPublic, banText, banUser, unbanUser, listBans, setPasswordRules,
  TB_PLUS_PRICE, TB_WIN_REWARD, hasThunderPlus, buyThunderPlus, startTbMatch, claimTbWin,
};
