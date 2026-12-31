// worker/index.js — the Neoblox Backup Edition on Cloudflare (nblx.backup.mparadiseplatrforms.com). See wrangler.jsonc and README.md
//
//   the page and its files      straight from Cloudflare, close to the player (public/)
//   /api, /img, /ws, /healthz   LobbyHubDO: one Durable Object that runs ../server.js itself, the same server as the main Neoblox, with
//                               everybody in it: the lobby, parties, Thunder Battle's matches and Battlegrounds
//   D1 (DB)                     a second copy of everything that object keeps, for if it's ever lost: written a minute after a change
//                               at most, read only when the object starts and finds nothing
import { DurableObject } from 'cloudflare:workers';
import * as nodeCrypto from 'node:crypto';
import * as nodePath from 'node:path';
import * as nodeBuffer from 'node:buffer';
import server from './dist/server.mjs';
import disk from './disk.js';
import headers from '../headers.js';
const { Buffer } = nodeBuffer, KEEP = ['kv_state', 'blobs'], MAX_MSG = 256 * 1024;

export class LobbyHubDO extends DurableObject {
  constructor(ctx, env){ super(ctx, env); this.sql = ctx.storage.sql; ctx.blockConcurrencyWhile(()=> this.start()); }
  async start(){
    const { ctx, env } = this; this.sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v)'); let due = !!(await ctx.storage.getAlarm()); this.fs = disk(this.sql, ()=>{ if(!due && env.DB){ due = true; ctx.waitUntil(ctx.storage.setAlarm(Date.now() + (+env.NEOBLOX_COPY_MS || 60000))); } }, Buffer); this.copied = ()=>{ due = false; };
    if(env.DB && !this.fs.existsSync('/app/data/users.json')) await this.fetchCopy().catch(e=> console.error('the second copy (D1) can\'t be read:', e && e.message));
    // what Node has and a Worker hasn't
    const vars = {}; for(const k in env) if(typeof env[k] === 'string') vars[k] = env[k]; const none = ()=> proc, proc = { env: vars, pid: 1, platform: 'cloudflare', argv: [], version: 'v22.0.0', versions: {}, cwd: ()=> '/app', uptime: ()=> performance.now() / 1000, memoryUsage: ()=> ({ rss: 0, heapUsed: 0, heapTotal: 0 }), on: none, once: none, prependListener: none, removeAllListeners: none, exit(){}, nextTick: (f, ...a)=> queueMicrotask(()=> f(...a)), hrtime: Object.assign(()=>{ const t = performance.now(); return [Math.floor(t / 1000), Math.floor(t % 1000 * 1e6)]; }, { bigint: ()=> BigInt(Math.round(performance.now() * 1e6)) }) };
    const G = globalThis, timer = (make)=> (f, ms, ...a)=>{ const id = make.call(G, f, ms, ...a); return { id, unref(){ return this; }, ref(){ return this; } }; }, stop = (end)=> (t)=> end.call(G, t && typeof t === 'object' && 'id' in t ? t.id : t), set = timer(G.setTimeout), HERE = { modules: {} };
    const req = (n)=>{ n = String(n); const m = HERE.modules[n.split('/').pop()]; if(m) return m(); n = n.replace(/^node:/, ''); if(n === 'fs') return this.fs; if(n === 'crypto') return nodeCrypto.default || nodeCrypto; if(n === 'path') return nodePath.default || nodePath; if(n === 'buffer') return nodeBuffer; throw new Error('not here: ' + n); };
    G.NEOBLOX_RESTART = ()=>{ set(async()=>{ await ctx.storage.sync(); ctx.abort('starting again with the backup that was put in'); }, 400); };
    this.app = server(HERE, req, proc, set, timer(G.setInterval), stop(G.clearTimeout), stop(G.clearInterval), (f, ...a)=> set(f, 0, ...a));
  }
  async fetch(request){
    const url = new URL(request.url), h = Object.fromEntries(request.headers), ip = h['cf-connecting-ip'] || '127.0.0.1'; h.host = url.host; h['x-real-ip'] = ip; h['x-forwarded-for'] = ip; h['x-forwarded-proto'] = url.protocol.slice(0, -1);   // (whatever a player says about where they are doesn't count)
    if(url.pathname === '/ws') return this.socket(request, h, ip);
    let body, form; if(request.method !== 'GET' && request.method !== 'HEAD'){ if(/^multipart\/form-data/i.test(h['content-type'] || '')){ form = []; try{ for(const [name, v] of await request.formData()) form.push(typeof v === 'string' ? { name, text: v } : { name, filename: v.name, type: v.type, data: await v.arrayBuffer() }); }catch(e){ return Response.json({ error: 'Bad request.' }, { status: 400 }); } } else body = await request.arrayBuffer(); }
    const r = await this.app.handle({ method: request.method === 'HEAD' ? 'GET' : request.method, url: url.pathname + url.search, headers: h, body: body && body.byteLength ? body : undefined, form, ip }); return new Response(request.method === 'HEAD' || r.status === 204 || r.status === 304 ? null : r.body, { status: r.status, headers: r.headers });
  }
  socket(request, h, ip){
    if((h.upgrade || '').toLowerCase() !== 'websocket') return new Response('This is where the game connects.', { status: 426 });
    const [client, sock] = Object.values(new WebSocketPair()); let open = false, no = 0; const s = this.app.connect((o)=>{ if(o.k === 'msg'){ try{ sock.send(o.d); }catch(e){} } else if(!open) no = o.code; else try{ sock.close(o.code >= 1000 && o.code !== 1005 && o.code !== 1006 ? o.code : 1000, o.why); }catch(e){} }, { ip, headers: h, origin: h.origin || '', before(){ sock.accept(); try{ sock.binaryType = 'arraybuffer'; }catch(e){} open = true; } }); if(!s) return new Response(null, { status: no >= 400 && no < 600 ? no : 403 });
    sock.addEventListener('message', (e)=>{ const t = typeof e.data === 'string'; if((t ? e.data.length : e.data.byteLength) > MAX_MSG){ s.close(1009, 'too big'); return; } s.emit('message', t ? Buffer.from(e.data, 'utf8') : Buffer.from(e.data), !t); }); const end = (e)=>{ if(s.readyState < 3){ s.readyState = 3; s.emit('close', (e && e.code) || 1006, Buffer.alloc(0)); } try{ sock.close(); }catch(x){} }; sock.addEventListener('close', end); sock.addEventListener('error', end); return new Response(null, { status: 101, webSocket: client });
  }

  // ================================================================== the second copy (D1)
  async tables(){ const D = this.env.DB; await D.batch([D.prepare('CREATE TABLE IF NOT EXISTS kv_state (key TEXT NOT NULL, part INTEGER NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (key, part)) WITHOUT ROWID'), D.prepare('CREATE TABLE IF NOT EXISTS blobs (key TEXT NOT NULL, part INTEGER NOT NULL, body BLOB NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (key, part)) WITHOUT ROWID')]); }
  // (once a minute while things change: only what's new since the last time)
  async alarm(){
    this.copied(); const D = this.env.DB; if(!D) return; const at = Date.now(), last = (this.sql.exec("SELECT v FROM meta WHERE k = 'copied'").toArray()[0] || { v: 0 }).v; await this.tables();
    for(const t of KEEP){ const L = this.sql.exec(`SELECT key, COUNT(*) AS n FROM ${t} WHERE at >= ? GROUP BY key`, last).toArray(); for(const { key } of L){ if(/^(import-pending|before-import)\.json$/.test(key)) continue; const P = this.sql.exec(`SELECT part, body, at FROM ${t} WHERE key = ? ORDER BY part`, key).toArray(); for(let i = 0; i < P.length; i += 4) await D.batch(P.slice(i, i + 4).map(p=> D.prepare(`INSERT OR REPLACE INTO ${t} (key, part, body, at) VALUES (?, ?, ?, ?)`).bind(key, p.part, p.body, p.at))); await D.prepare(`DELETE FROM ${t} WHERE key = ? AND part >= ?`).bind(key, P.length).run(); } }
    this.sql.exec("INSERT OR REPLACE INTO meta (k, v) VALUES ('copied', ?)", at);
  }
  async fetchCopy(){ const D = this.env.DB; await this.tables(); let n = 0; for(const t of KEEP) for(let k = '', p = -1;;){ const r = (await D.prepare(`SELECT key, part, body, at FROM ${t} WHERE key > ? OR (key = ? AND part > ?) ORDER BY key, part LIMIT 1`).bind(k, k, p).all()).results[0]; if(!r) break; k = r.key; p = r.part; n++; this.sql.exec(`INSERT OR REPLACE INTO ${t} (key, part, body, at) VALUES (?, ?, ?, ?)`, k, p, typeof r.body === 'string' ? r.body : new Uint8Array(r.body).buffer, r.at); } if(n) console.log('Everything was read back from the second copy: ' + n + ' parts'); }
}

export default {
  async fetch(request, env){
    const url = new URL(request.url); if(/^\/(api|img)\/|^\/(ws|healthz)$/.test(url.pathname)) return env.LOBBY.get(env.LOBBY.idFromName('neoblox'), { locationHint: 'me' }).fetch(request);   // (there's one of these, near the Gulf)
    const r = await env.ASSETS.fetch(request), out = new Response(r.body, r), h = headers(url.host, url.protocol === 'https:'); for(const k in h) out.headers.set(k, h[k]); return out;
  },
};
