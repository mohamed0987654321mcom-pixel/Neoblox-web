// countries.js — countries on the Neoblox continent: a game's creator claims a parcel of land with tokens
// and the game becomes a nation there, with a name, a capital, a flag, an airport and a way straight in.
//
//  - Where: 75 fixed parcels (NeoAvenueGen.PARCELS in public/rbx/lobby-avenue-gen.js, the same file players'
//    browsers use). One country on each, one for each game.
//  - Three sizes. The 300 km round a capital are always its own; the bigger borders of a Nation or an Empire go
//    round other people's countries, never over them (G.countryAt), so an upgrade is never in anyone's way.
//  - The server decides everything: who owns a game, what's free, what it costs. A browser only ever asks; it can say
//    what it expects to pay ("expect"), and nothing is taken if that isn't the price any more.
//  - Paying and claiming are two files (users.json, countries.json). The tokens leave the account together with a
//    receipt, in one save; the receipt goes when the country is saved. A receipt still there at the next start means
//    the server stopped in between: the tokens go back.
// Kept in data/countries.json.
'use strict';
const path = require('path'), crypto = require('crypto');
const { writeJsonAtomic, readJson } = require('./store');

const TIERS = { 1: { name: 'Regional Territory', price: 5000 }, 2: { name: 'Sovereign Nation', price: 20000 }, 3: { name: 'Superpower Empire', price: 50000 } };
const EDIT_PRICE = 1000, EDIT_FREE_MS = 24 * 3600 * 1000;              // changing names or the flag: free once a day, or this
const PATTERNS = ['stripes', 'chevron', 'cross', 'sun', 'bolt', 'horizon'];
const BUILTIN = { sky: { title: 'Sky Rush', key: 'sky' }, race: { title: 'NeoNitro: Dubai Nights', key: 'race' }, tb: { title: 'Thunder Battle', key: 'battle' } };

module.exports = function installCountries(app, ctx){
  const { accounts, sec, requireAuth, optionalUser, worldById, allWorlds, broadcast, LAND, DATA_DIR } = ctx, FILE = path.join(DATA_DIR, 'countries.json');
  const PARCELS = (LAND && LAND.PARCELS) || [], parcelOf = new Map(PARCELS.map(p => [p.id, p])), SIZE = (LAND && LAND.TIERS) || { 1: { r: 300000 }, 2: { r: 800000 }, 3: { r: 1500000 } }, radiusKm = (t) => SIZE[t].r / 1000;
  const saved = readJson(FILE, []), byParcel = new Map((Array.isArray(saved) ? saved : []).filter(c => c && parcelOf.has(c.parcelId)).map(c => [c.parcelId, c]));
  const all = () => [...byParcel.values()], save = () => writeJsonAtomic(FILE, all());
  const no = (status, error, more) => Object.assign({ status, error }, more);

  // payments that never became a country (the server stopped in between): back to whoever paid
  { let n = 0; for(const { user, receipt } of accounts.countryReceipts()){ const c = byParcel.get(receipt.parcelId), done = !!c && c.receipt === receipt.id; accounts.settleCountry(user, receipt.id, !done); if(!done) n++; } if(n) console.log('countries: gave back ' + n + ' unfinished payment' + (n === 1 ? '' : 's')); }

  // ---- what everyone sees
  function gameOf(kind, id){
    if(kind === 'builtin'){ const b = Object.prototype.hasOwnProperty.call(BUILTIN, id) ? BUILTIN[id] : null; return b && { kind, id, key: b.key, title: b.title, author: 'Neoblox', cover: null, sky: 'day', playable: true }; }
    const w = worldById(id); return w && { kind: 'world', id: w.id, key: w.id, title: w.name || 'Untitled', author: w.authorName || '', cover: w.cover || null, sky: (w.lighting && w.lighting.sky) || 'day', playable: true };
  }
  function view(c){
    const p = parcelOf.get(c.parcelId), g = gameOf(c.gameKind, c.gameId) || { kind: c.gameKind, id: c.gameId, key: null, title: 'A lost game', author: '', cover: null, sky: 'day', playable: false };
    return { parcelId: c.parcelId, x: p.x, z: p.z, biome: p.biome, defaultRunwayHeading: p.hdg, tier: c.tier, tierName: TIERS[c.tier].name, radiusKm: radiusKm(c.tier), countryName: c.countryName, capitalName: c.capitalName, motto: c.motto, flag: c.flag, accentColor: c.accentColor,
      gameKind: c.gameKind, gameId: c.gameId, game: g, ownerUserId: c.ownerUserId, ownerName: c.ownerName, visits: c.visits || 0, finishes: c.finishes || 0, claimedAt: c.claimedAt, updatedAt: c.updatedAt, editFreeAt: c.editedAt ? c.editedAt + EDIT_FREE_MS : 0 };
  }
  const list = () => all().map(view);
  const parcelView = (p) => ({ parcelId: p.id, x: p.x, z: p.z, radiusKm: p.radiusKm, biome: p.biome, defaultRunwayHeading: p.hdg });
  const tell = (type, parcelId) => broadcast({ t: 'country_update', countries: list(), change: { type, parcelId } });

  // ---- what people type
  const len = (s) => Array.from(s).length;
  function words(v, lo, hi, what){ const t = sec.cleanText(typeof v === 'string' ? v : '', 400).normalize('NFC'); return len(t) < lo || len(t) > hi ? no(400, lo ? `${what} needs to be ${lo} to ${hi} characters.` : `${what} can be up to ${hi} characters.`) : { text: t }; }
  const color = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : null;
  function flagOf(f){ if(!f || typeof f !== 'object' || Array.isArray(f)) return null; const o = { primary: color(f.primary), secondary: color(f.secondary), accent: color(f.accent), pattern: PATTERNS.includes(f.pattern) ? f.pattern : null }; return o.primary && o.secondary && o.accent && o.pattern ? o : null; }
  // the parts of `b` that customise a country, checked. was: what it has now (what isn't sent stays the same)
  function look(b, was){
    const out = {}; for(const [k, lo, hi, what] of [['countryName', 3, 28, 'The country\'s name'], ['capitalName', 2, 24, 'The capital\'s name'], ['motto', 0, 60, 'The motto']]){ if(was && b[k] === undefined){ out[k] = was[k]; continue; } const r = words(b[k] === undefined && !lo ? '' : b[k], lo, hi, what); if(r.error) return r; out[k] = r.text; }
    if(was && b.flag === undefined) out.flag = was.flag; else { out.flag = flagOf(b.flag); if(!out.flag) return no(400, 'That flag isn\'t complete: three colours and a pattern.'); }
    if(b.accentColor === undefined || b.accentColor === null) out.accentColor = was && b.flag === undefined ? was.accentColor : out.flag.accent; else { out.accentColor = color(b.accentColor); if(!out.accentColor) return no(400, 'That isn\'t a colour.'); } return { look: out };
  }
  const same = (a, b) => ['countryName', 'capitalName', 'motto', 'accentColor'].every(k => a[k] === b[k]) && ['primary', 'secondary', 'accent', 'pattern'].every(k => a.flag[k] === b.flag[k]);

  // ---- who may
  const isAdmin = (u) => accounts.isAdminAccount(u);
  // (the account a game was published from. authorId is only something a browser said, so it counts just for games nobody's account owns)
  const ownsWorld = (u, w) => w.ownerUserId ? w.ownerUserId === u.id : !!w.authorId && w.authorId === u.id;

  // ---- pay, then do it; if it can't be saved, everything is as it was
  function pay(user, price, parcelId, apply, undo){
    const id = crypto.randomBytes(8).toString('hex'), p = accounts.payForCountry(user, price, { id, parcelId, at: Date.now() }); if(p.error) return no(p.short ? 402 : 503, p.error, p.short ? { need: price, short: p.short } : null);
    try{ apply(id); save(); }catch(e){ console.error('failed to save countries.json', e && e.message); undo(); accounts.settleCountry(user, id, true); return no(503, 'That couldn\'t be saved — nothing was charged. Try again in a moment.'); }
    accounts.settleCountry(user, id, false); return { charged: p.charged };
  }
  const priceMoved = (b, price) => b.expect !== undefined && +b.expect !== price ? no(409, `The price is ${price.toLocaleString('en-US')} tokens now. Nothing was charged.`, { price }) : null;

  function claim(user, b){
    b = b && typeof b === 'object' ? b : {}; const tier = +b.tier, p = parcelOf.get(String(b.parcelId)), kind = b.gameKind, gameId = String(b.gameId === undefined ? '' : b.gameId).slice(0, 40), admin = isAdmin(user);
    if(!TIERS[tier]) return no(400, 'Pick one of the three sizes.'); if(!p) return no(404, 'There\'s no such piece of land.'); if(kind !== 'world' && kind !== 'builtin') return no(400, 'Pick a game.');
    const g = gameOf(kind, gameId); if(!g) return no(404, 'That game doesn\'t exist.'); const w = kind === 'world' ? worldById(gameId) : null;
    if(!admin && (!w || !ownsWorld(user, w))) return no(403, w ? 'Only the creator of a game can give it a country.' : 'Only admins can give Neoblox\'s own games a country.');
    if(byParcel.has(p.id)) return no(409, 'Somebody already has a country there. Pick another spot.'); if(all().some(c => c.gameKind === kind && c.gameId === gameId)) return no(409, 'This game already has a country.');
    const l = look(b); if(l.error) return l; const price = admin && b.waive === true ? 0 : TIERS[tier].price, m = priceMoved(b, price); if(m) return m;
    // (an admin giving somebody's game a country gives it to its creator)
    const owner = w && w.ownerUserId && admin ? accounts.getUser(w.ownerUserId) || user : user, now = Date.now();
    const c = Object.assign({ parcelId: p.id, gameKind: kind, gameId, tier, radiusKm: radiusKm(tier) }, l.look, { ownerUserId: owner.id, ownerName: owner.username, claimedAt: now, updatedAt: now, editedAt: 0, visits: 0 });
    const r = pay(user, price, p.id, (id) => { c.receipt = id; byParcel.set(p.id, c); }, () => byParcel.delete(p.id)); if(r.error) return r; tell('claimed', p.id); return { country: view(c), charged: r.charged };
  }

  function update(user, parcelId, b){
    b = b && typeof b === 'object' ? b : {}; const c = byParcel.get(String(parcelId)); if(!c) return no(404, 'There\'s no country there.'); const mine = c.ownerUserId === user.id, admin = isAdmin(user); if(!mine && !admin) return no(403, 'Only this country\'s owner can change it.');
    const l = look(b, c); if(l.error) return l; const edits = !same(c, l.look), tier = b.tier === undefined ? c.tier : +b.tier; if(!TIERS[tier]) return no(400, 'Pick one of the three sizes.'); if(tier < c.tier) return no(400, 'A country can only grow.'); if(!edits && tier === c.tier) return no(400, 'Nothing\'s different.');
    const now = Date.now(), free = admin || !c.editedAt || now - c.editedAt >= EDIT_FREE_MS, upgrade = TIERS[tier].price - TIERS[c.tier].price, price = admin && b.waive === true ? 0 : upgrade + (edits && !free ? EDIT_PRICE : 0), m = priceMoved(b, price); if(m) return m;
    const was = Object.assign({}, c), r = pay(user, price, c.parcelId, (id) => { Object.assign(c, l.look, { tier, radiusKm: radiusKm(tier), updatedAt: now, receipt: id }); if(edits && mine) c.editedAt = now; }, () => { Object.keys(c).forEach(k => delete c[k]); Object.assign(c, was); }); if(r.error) return r;
    tell(tier > was.tier ? 'upgraded' : 'changed', c.parcelId); return { country: view(c), charged: r.charged };
  }

  // somebody went into the game from inside its country. (the same person counts once a minute)
  let dirty = false; function visit(parcelId, who){ const c = byParcel.get(String(parcelId)); if(!c) return no(404, 'There\'s no country there.'); if(!sec.limit('country_visit:' + c.parcelId + ':' + who, 1, 60000)){ c.visits = (c.visits || 0) + 1; dirty = true; } return { visits: c.visits || 0, finishes: c.finishes || 0 }; }
  // somebody got to the end of the game that stands there (one a minute for each person)
  function finish(parcelId, who){ const c = byParcel.get(String(parcelId)); if(!c) return no(404, 'There\'s no country there.'); if(!sec.limit('country_finish:' + c.parcelId + ':' + who, 1, 60000)){ c.finishes = (c.finishes || 0) + 1; dirty = true; } return { visits: c.visits || 0, finishes: c.finishes || 0 }; }
  function flush(){ if(!dirty) return; try{ save(); dirty = false; }catch(e){ console.error('failed to save countries.json', e && e.message); } }
  setInterval(flush, 10000).unref(); process.on('exit', flush);

  // ---- the doors
  const out = (res, r) => r.error ? res.status(r.status || 400).json({ error: r.error, price: r.price, need: r.need, short: r.short }) : res.json(r);
  const withUser = (req, r) => r.error ? r : Object.assign(r, { user: accounts.publicUser(req.authedUser) });
  app.get('/api/countries', sec.routeLimit('countries', 240, 60000), (req, res) => {
    res.json({ countries: list(), parcels: PARCELS.filter(p => !byParcel.has(p.id)).map(parcelView), tiers: Object.fromEntries(Object.keys(TIERS).map(t => [t, { name: TIERS[t].name, price: TIERS[t].price, radiusKm: radiusKm(t) }])), editPrice: EDIT_PRICE, editFreeMs: EDIT_FREE_MS, patterns: PATTERNS, now: Date.now() });
  });
  // the games you could give a country (an admin: all of them)
  app.get('/api/countries/games', requireAuth, (req, res) => {
    const u = req.authedUser, admin = isAdmin(u), has = new Map(all().map(c => [c.gameKind + ':' + c.gameId, c.parcelId])), row = (g) => ({ gameKind: g.kind, gameId: g.id, key: g.key, title: g.title, author: g.author, cover: g.cover, parcelId: has.get(g.kind + ':' + g.id) || null });
    res.json({ admin, games: allWorlds().filter(w => admin || ownsWorld(u, w)).slice(-300).reverse().map(w => row(gameOf('world', w.id))).concat(admin ? Object.keys(BUILTIN).map(id => row(gameOf('builtin', id))) : []) });
  });
  app.post('/api/countries/claim', sec.routeLimit('country_claim', 40, 10 * 60000), requireAuth, (req, res) => out(res, withUser(req, claim(req.authedUser, req.body))));
  app.post('/api/countries/:parcelId/update', sec.routeLimit('country_update', 60, 10 * 60000), requireAuth, (req, res) => out(res, withUser(req, update(req.authedUser, req.params.parcelId, req.body))));
  app.post('/api/countries/:parcelId/visit', sec.routeLimit('country_visit', 60, 60000), (req, res) => { const u = optionalUser(req), who = u ? 'u' + u.id : 'ip' + sec.ipOf(req); out(res, req.body && req.body.finished === true ? finish(req.params.parcelId, who) : visit(req.params.parcelId, who)); });
  return { list, flush };
};
module.exports.TIERS = TIERS;
