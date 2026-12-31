// Neoblox's own server (../server.js and everything it needs, unchanged), running in a Web Worker on the player's device.
// The page (client.js) sends it requests and live messages; its files are kept by shims/fs.js.
'use strict';
const fs = require('fs'), { Buffer } = require('buffer'), Q = [], socks = new Map(), gone = new Set(); let app = null, acc = null;
self.require = (p)=>{ const n = String(p).split('/').pop(); if(n === 'tb-bg-gen.js') return require('../public/rbx/tb-bg-gen.js'); if(n === 'tb-bg-war.js') return require('../public/rbx/tb-bg-war.js'); throw new Error('not packed: ' + p); };
const say = (m, t)=> self.postMessage(m, t || []), empty = ()=> !fs._.files.has('/app/data/users.json');
// a save from somewhere else (the cloud, another device) takes the place of what's here. Only before the server has started
function take(files){ for(const k of [...fs._.files.keys()]){ fs._.files.delete(k); fs._.touch(k); } for(const [p, d] of files){ fs._.addDir(fs._.dirOf(p)); fs._.files.set(p, Buffer.from(d)); fs._.touch(p); } }
async function start(m){
  if(m.files) take(m.files); Object.assign(process.env, m.env);
  // (the two big live events have been: Lobby Avenue on its continent, and Thunder Battle's new world, are there from the start)
  for(const f of ['lobby_event.json', 'tb_event.json']) if(!fs.existsSync('/app/data/' + f)) fs.writeFileSync('/app/data/' + f, JSON.stringify({ phase: 'done', at: 1700000000000 })); const http = require('http'), make = http.createServer; http.createServer = (a)=>{ app = a; return make(a); }; require('../server.js'); acc = require('../accounts.js');
  let u = acc.findUser ? acc.findUser(m.name) : null; if(u && u.user) u = u.user; if(!u){ const r = acc.register(m.name, [...crypto.getRandomValues(new Uint8Array(18))].map(b=> b.toString(16).padStart(2, '0')).join('')); if(r.error) throw new Error(r.error); u = r.user; } const token = acc.createSession(u.id); if(acc.noteLogin) acc.noteLogin(u);
  const pics = []; try{ for(const i of JSON.parse(fs.readFileSync('/app/data/images.json', 'utf8'))) try{ pics.push([i.id, i.ext, Uint8Array.from(fs.readFileSync('/app/data/images/' + i.id + '.' + i.ext)).buffer]); }catch(e){} }catch(e){} say({ k: 'ready', token, user: acc.publicUser(u), pics }); for(const f of Q.splice(0)) f();
}
const on = {
  async open(m){ await fs._.load(); let who = null; try{ who = JSON.parse(fs.readFileSync('/app/data/pocket.json', 'utf8')); }catch(e){} say({ k: 'opened', empty: empty(), who }); },
  start(m){ fs._.addDir('/app/data'); start(m).then(()=> fs.writeFileSync('/app/data/pocket.json', JSON.stringify({ name: m.name, at: Date.now(), dev: m.dev }))).catch((e)=>{ console.error(e); say({ k: 'failed', error: String(e && e.message || e) }); }); },
  http(m){ const go = ()=> app.handle({ method: m.method, url: m.url, headers: m.headers, body: m.body, form: m.form }).then((r)=>{ const b = r.body ? Uint8Array.from(r.body).buffer : null; say({ k: 'http', id: m.id, status: r.status, headers: r.headers, body: b }, b ? [b] : []); }); app ? go() : Q.push(go); },
  wsopen(m){ const go = ()=>{ if(gone.delete(m.id)) return; const { WebSocketServer } = require('ws'); say({ k: 'ws', id: m.id, what: 'open' }); const s = WebSocketServer.now.connect((o)=>{ if(o.k === 'msg') say({ k: 'ws', id: m.id, what: 'msg', d: o.d }, typeof o.d === 'string' ? [] : [o.d]); else { socks.delete(m.id); say({ k: 'ws', id: m.id, what: 'close', code: o.code, why: o.why }); } }); if(s) socks.set(m.id, s); }; app ? go() : Q.push(go); },
  wsmsg(m){ const s = socks.get(m.id); if(s) s.emit('message', typeof m.d === 'string' ? Buffer.from(m.d, 'utf8') : Buffer.from(m.d), typeof m.d !== 'string'); }, wsclose(m){ const s = socks.get(m.id); if(s) return s.close(m.code); gone.add(m.id); /* (given up before the server was awake) */ say({ k: 'ws', id: m.id, what: 'close', code: 1006, why: '' }); },
  save(){ if(acc) acc.saveNow(); fs._.flush(); },
  // everything worth keeping somewhere else too: no logins, no passwords
  copy(m){ if(acc) acc.saveNow(); const out = []; for(const [p, d] of fs._.files){ if(!p.startsWith('/app/data/') || /sessions\.json|\.log|\.tmp/.test(p)) continue; if(m.only && !m.only.includes(p)) continue; let b = d; if(p.endsWith('/users.json')) b = Buffer.from(JSON.stringify(JSON.parse(d.toString('utf8')).map(u=> Object.assign({}, u, { passwordHash: '' })))); out.push([p, Uint8Array.from(b).buffer]); } say({ k: 'copy', id: m.id, files: out }); },
};
fs.onSaved = (L)=> say({ k: 'saved', files: L.filter(p=> !/sessions\.json|\.log/.test(p)) });
self.onmessage = (e)=>{ const m = e.data; try{ on[m.k](m); }catch(err){ console.error('pocket', m.k, err); } };
say({ k: 'awake' });
