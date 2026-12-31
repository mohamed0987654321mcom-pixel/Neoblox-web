// ugc.js — UGC: avatar items players make and sell in the Avatar Shop (like Roblox UGC).
//   - kinds: 'hat' (sits on the head), 'face_acc' (glasses, masks), 'back' (wings, capes,
//     backpacks) and 'body' (a whole avatar with joints, worn like a skin)
//   - the creator uploads a .glb plus a small picture made in the browser; for a body the
//     browser has already asked where the neck, shoulders and hips are and built the joints,
//     for an accessory it saved where it sits (fit: size, position, turn)
//   - a price of 0 makes it free; otherwise buyers pay tokens and the creator earns 70%
//     (accounts.payForGameItem, same as game passes)
//   - the creator can rename it, change the price or take it off sale, and delete it while
//     nobody has bought it; an admin can take any item down for everyone
// Kept in data/ugc.json, files in data/ugc/.

const fs = require('fs');
const path = require('path');
const multer = require('multer');

const KINDS = ['hat', 'face_acc', 'back', 'body'];

// A .glb is only accepted when it really is one (glTF 2.0 binary with a readable JSON chunk)
// and is self-contained: no buffer or picture pointing at another file or website, so wearing
// it can never make other players' browsers load something from elsewhere.
function checkGlb(buf){
  if(!Buffer.isBuffer(buf) || buf.length < 28) return 'That isn\'t a .glb file.';
  if(buf.readUInt32LE(0) !== 0x46546C67) return 'That isn\'t a .glb file — export it as glTF Binary (.glb).';
  if(buf.readUInt32LE(4) !== 2) return 'Only glTF 2.0 .glb files are supported.';
  if(buf.readUInt32LE(8) !== buf.length) return 'That .glb file is damaged (wrong length).';
  const jsonLen = buf.readUInt32LE(12);
  if(buf.readUInt32LE(16) !== 0x4E4F534A || 20 + jsonLen > buf.length) return 'That .glb file is damaged.';
  let json;
  try{ json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8')); }catch(e){ return 'That .glb file is damaged.'; }
  const linked = [].concat(json.buffers || [], json.images || []).some(b => b && typeof b.uri === 'string' && !b.uri.startsWith('data:'));
  if(linked) return 'That .glb links to outside files — export it with everything embedded.';
  if(!Array.isArray(json.meshes) || !json.meshes.length) return 'That .glb has no 3D model in it.';
  return null;
}
function isPng(buf){ return Buffer.isBuffer(buf) && buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47; }

function installUgc(app, ctx){
  const { accounts, requireAuth, optionalUser, DATA_DIR, isAdminPassword } = ctx;
  const DIR = path.join(DATA_DIR, 'ugc');
  const FILE = path.join(DATA_DIR, 'ugc.json');
  const LIMITS = { nameLen: 40, maxPrice: 10000, perUser: 30, glbBytes: 15 * 1024 * 1024, thumbBytes: 400 * 1024, uploadsPerHour: 12, buysPerMinute: 20 };
  fs.mkdirSync(DIR, { recursive: true });

  let db = (()=>{ try{ return JSON.parse(fs.readFileSync(FILE, 'utf8')); }catch(e){ return null; } })() || {};
  db.items = Array.isArray(db.items) ? db.items : [];
  db.nextId = require('./edition').nextId(db.items.map(i => i.id).concat((db.nextId || 1) - 1));
  const byId = new Map(db.items.map(i => [i.id, i]));
  function save(){
    try{
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(db));
      fs.renameSync(tmp, FILE);
    }catch(e){ console.error('failed to save ugc.json', e); }
  }

  const clean = (s, n) => String(s == null ? '' : s).replace(/[<>\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  const num = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.round(Math.min(hi, Math.max(lo, x)) * 1000) / 1000 : d; };
  // where an accessory sits on the head / back: size, offset and turn (rig units)
  function fitOf(kind, raw){
    if(kind === 'body') return null;
    let f = raw;
    if(typeof f === 'string'){ try{ f = JSON.parse(f); }catch(e){ f = null; } }
    f = f && typeof f === 'object' ? f : {};
    return { s: num(f.s, 0.05, 3, 0.5), x: num(f.x, -2, 2, 0), y: num(f.y, -2, 2, 0), z: num(f.z, -2, 2, 0), ry: num(f.ry, -Math.PI, Math.PI, 0) };
  }
  function priceOf(v){ const p = Number(v); return Number.isInteger(p) && p >= 0 && p <= LIMITS.maxPrice ? p : null; }
  const fileUrl = (id, ext) => '/api/ugc/file/' + id + '.' + ext;
  function pub(i, forCreator){
    const o = { id: i.id, kind: i.kind, name: i.name, price: i.price, onSale: !!i.onSale, creatorId: i.creatorId, creatorName: i.creatorName,
      createdAt: i.createdAt, fit: i.fit, model: fileUrl(i.id, 'glb'), thumb: fileUrl(i.id, 'png') };
    if(forCreator){ o.sales = i.sales || 0; o.earned = i.earned || 0; }
    return o;
  }
  const isAdminReq = (req) => !!(isAdminPassword && isAdminPassword(String(req.headers['x-admin-password'] || ''), req));

  // a few uploads an hour and buys a minute per account, so nobody can flood the shop
  const recent = new Map();
  function tooFast(key, max, ms){
    const now = Date.now(), list = (recent.get(key) || []).filter(t => now - t < ms);
    if(list.length >= max){ recent.set(key, list); return true; }
    list.push(now); recent.set(key, list); return false;
  }

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITS.glbBytes, files: 2, fields: 8, fieldSize: 4096 } })
    .fields([{ name: 'model', maxCount: 1 }, { name: 'thumb', maxCount: 1 }]);

  // every item (the shop shows the ones on sale; people who own an off-sale item still wear it)
  app.get('/api/ugc', (req, res) => res.json(db.items.map(i => pub(i))));
  app.get('/api/ugc/mine', requireAuth, (req, res) => res.json(db.items.filter(i => i.creatorId === req.authedUser.id).map(i => pub(i, true))));
  app.get('/api/ugc/file/:name', (req, res) => {
    const m = /^(ugc_\d+)\.(glb|png)$/.exec(req.params.name);
    const it = m && byId.get(m[1]);
    if(!it) return res.status(404).end();
    res.setHeader('Content-Type', m[2] === 'glb' ? 'model/gltf-binary' : 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(path.join(DIR, m[1] + '.' + m[2]), (err) => { if(err && !res.headersSent) res.status(404).end(); });
  });

  app.post('/api/ugc', requireAuth, (req, res) => {
    const u = req.authedUser;
    if(tooFast('up:' + u.id, LIMITS.uploadsPerHour, 3600 * 1000)) return res.status(429).json({ error: 'That\'s a lot of uploads — try again in a bit.' });
    upload(req, res, (err) => {
      if(err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That file is over 15 MB.' : (err.message || 'Upload failed.') });
      const b = req.body || {};
      const model = req.files && req.files.model && req.files.model[0];
      const thumb = req.files && req.files.thumb && req.files.thumb[0];
      const kind = String(b.kind || '');
      if(!KINDS.includes(kind)) return res.status(400).json({ error: 'Pick what it is: hat, face item, back item or body.' });
      const name = clean(b.name, LIMITS.nameLen);
      if(!name) return res.status(400).json({ error: 'Give it a name.' });
      const price = priceOf(b.price);
      if(price === null) return res.status(400).json({ error: 'Prices are whole numbers of tokens from 0 (free) to ' + LIMITS.maxPrice + '.' });
      if(!model) return res.status(400).json({ error: 'No .glb file received.' });
      const bad = checkGlb(model.buffer);
      if(bad) return res.status(400).json({ error: bad });
      if(!thumb || !isPng(thumb.buffer) || thumb.size > LIMITS.thumbBytes) return res.status(400).json({ error: 'The item picture is missing — try again.' });
      if(db.items.filter(i => i.creatorId === u.id).length >= LIMITS.perUser) return res.status(400).json({ error: 'You can have up to ' + LIMITS.perUser + ' items — delete one first.' });
      const id = 'ugc_' + (db.nextId++);
      try{
        fs.writeFileSync(path.join(DIR, id + '.glb'), model.buffer);
        fs.writeFileSync(path.join(DIR, id + '.png'), thumb.buffer);
      }catch(e){ console.error('failed to store a UGC item', e); return res.status(500).json({ error: 'Couldn\'t save it — try again.' }); }
      const it = { id, kind, name, price, onSale: true, fit: fitOf(kind, b.fit), creatorId: u.id, creatorName: u.username, createdAt: Date.now(), sales: 0, earned: 0 };
      db.items.push(it); byId.set(id, it); save();
      accounts.addToInventory(u, id); // you always own what you made
      res.json({ item: pub(it, true), user: accounts.publicUser(u) });
    });
  });

  app.post('/api/ugc/:id/buy', requireAuth, (req, res) => {
    const u = req.authedUser, it = byId.get(String(req.params.id));
    if(!it) return res.status(404).json({ error: 'That item isn\'t in the shop any more.' });
    if(accounts.ownsItem(u, it.id)) return res.status(400).json({ error: 'You already own this.' });
    if(!it.onSale) return res.status(400).json({ error: 'That item is off sale.' });
    if(tooFast('buy:' + u.id, LIMITS.buysPerMinute, 60 * 1000)) return res.status(429).json({ error: 'Slow down a little!' });
    const r = accounts.payForGameItem(u, it.creatorId, it.price);
    if(r.error) return res.status(400).json({ error: r.error });
    accounts.addToInventory(u, it.id);
    it.sales = (it.sales || 0) + 1; it.earned = (it.earned || 0) + (r.earned || 0); save();
    res.json({ item: pub(it), user: accounts.publicUser(u), charged: r.charged });
  });

  app.put('/api/ugc/:id', requireAuth, (req, res) => {
    const it = byId.get(String(req.params.id));
    if(!it) return res.status(404).json({ error: 'No such item.' });
    if(it.creatorId !== req.authedUser.id) return res.status(403).json({ error: 'Only its creator can change it.' });
    const b = req.body || {};
    if(b.name !== undefined){ const n = clean(b.name, LIMITS.nameLen); if(!n) return res.status(400).json({ error: 'Give it a name.' }); it.name = n; }
    if(b.price !== undefined){ const p = priceOf(b.price); if(p === null) return res.status(400).json({ error: 'Prices are whole numbers of tokens from 0 to ' + LIMITS.maxPrice + '.' }); it.price = p; }
    if(b.onSale !== undefined) it.onSale = !!b.onSale;
    if(b.fit !== undefined && it.kind !== 'body') it.fit = fitOf(it.kind, b.fit);
    save();
    res.json({ item: pub(it, true) });
  });

  // creators can delete items nobody bought; an admin can take anything down (it stops showing
  // on everyone who owned it)
  app.delete('/api/ugc/:id', (req, res) => {
    const it = byId.get(String(req.params.id));
    if(!it) return res.status(404).json({ error: 'No such item.' });
    const admin = isAdminReq(req), u = optionalUser(req);
    if(!admin && (!u || it.creatorId !== u.id)) return res.status(403).json({ error: 'Only its creator can delete it.' });
    if(!admin && (it.sales || 0) > 0) return res.status(400).json({ error: 'People own this — take it off sale instead.' });
    db.items = db.items.filter(i => i !== it); byId.delete(it.id); save();
    for(const ext of ['glb', 'png']){ try{ fs.unlinkSync(path.join(DIR, it.id + '.' + ext)); }catch(e){} }
    res.json({ ok: true });
  });

  return {
    kindOf: (id) => { const it = byId.get(id); return it ? it.kind : null; },
    modelUrl: (id) => byId.has(id) ? fileUrl(id, 'glb') : null,
  };
}

module.exports = installUgc;
module.exports.checkGlb = checkGlb;
module.exports.KINDS = KINDS;
