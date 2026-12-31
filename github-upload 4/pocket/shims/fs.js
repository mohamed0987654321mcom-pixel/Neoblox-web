// a small disk: files live in memory while the game runs, and in IndexedDB between visits
const { Buffer } = require('buffer'), files = new Map(), dirs = new Set(['/', '/app', '/app/data']), dirty = new Set(), fds = new Map(); let fd = 3, timer = 0, db = null, busy = null;
const norm = (p)=>{ const out = []; for(const s of String(p).split('/')){ if(!s || s === '.') continue; if(s === '..') out.pop(); else out.push(s); } return '/' + out.join('/'); }, dirOf = (p)=> p.slice(0, p.lastIndexOf('/')) || '/', kept = (p)=> p.startsWith('/app/data/') && !/\.tmp(\.|$)/.test(p);
const fail = (code, p)=> Object.assign(new Error(code + ': ' + p), { code, path: p }), buf = (d)=> Buffer.isBuffer(d) ? Buffer.from(d) : typeof d === 'string' ? Buffer.from(d, 'utf8') : Buffer.from(d), enc = (o)=> typeof o === 'string' ? o : o && o.encoding;
function touch(p){ if(!kept(p)) return; dirty.add(p); if(!timer) timer = setTimeout(()=>{ timer = 0; flush(); }, 350); }
const req = (r)=> new Promise((ok, no)=>{ r.onsuccess = ()=> ok(r.result); r.onerror = ()=> no(r.error); });
async function open(){ if(db) return db; const r = indexedDB.open('neoblox-pocket', 1); r.onupgradeneeded = ()=> r.result.createObjectStore('files'); return db = await req(r); }
// everything that's new or gone goes to the phone's own storage
async function flush(){ if(busy) await busy; if(!dirty.size) return; const L = [...dirty]; dirty.clear(); busy = (async()=>{ try{ const s = (await open()).transaction('files', 'readwrite').objectStore('files'); for(const p of L) files.has(p) ? s.put(new Uint8Array(files.get(p)), p) : s.delete(p); await new Promise((ok, no)=>{ s.transaction.oncomplete = ok; s.transaction.onerror = s.transaction.onabort = ()=> no(s.transaction.error); }); if(FS.onSaved) FS.onSaved(L); }catch(e){ console.warn('could not save on this device:', e && e.message); } })(); await busy; busy = null; }
async function load(){ try{ const s = (await open()).transaction('files').objectStore('files'), [K, V] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]); K.forEach((k, i)=>{ files.set(k, Buffer.from(V[i])); addDir(dirOf(k)); }); }catch(e){ console.warn('nothing can be kept on this device:', e && e.message); } }
const addDir = (d)=>{ while(d && !dirs.has(d)){ dirs.add(d); d = dirOf(d); } };
const FS = module.exports = {
  constants: {}, existsSync: (p)=> files.has(norm(p)) || dirs.has(norm(p)),
  readFileSync(p, o){ p = norm(p); if(/\/public\/rbx\/tb-items\.js$/.test(p)) return '@@tb-items'; if(!files.has(p)) throw fail('ENOENT', p); const b = files.get(p); return enc(o) ? b.toString(enc(o)) : Buffer.from(b); },
  writeFileSync(p, d){ if(typeof p === 'number'){ files.set(fds.get(p), buf(d)); touch(fds.get(p)); return; } p = norm(p); if(!dirs.has(dirOf(p))) throw fail('ENOENT', p); files.set(p, buf(d)); touch(p); },
  mkdirSync(p){ addDir(norm(p)); }, openSync(p){ p = norm(p); if(!dirs.has(dirOf(p))) throw fail('ENOENT', p); files.set(p, Buffer.alloc(0)); fds.set(++fd, p); return fd; }, closeSync(n){ fds.delete(n); }, fsyncSync(){},
  renameSync(a, b){ a = norm(a); b = norm(b); if(!files.has(a)) throw fail('ENOENT', a); files.set(b, files.get(a)); files.delete(a); touch(a); touch(b); }, unlinkSync(p){ p = norm(p); if(!files.delete(p)) throw fail('ENOENT', p); touch(p); }, copyFileSync(a, b){ FS.writeFileSync(b, FS.readFileSync(a)); },
  readdirSync(p){ p = norm(p); if(!dirs.has(p)) throw fail('ENOENT', p); const at = p === '/' ? '/' : p + '/', out = new Set(); for(const k of [...files.keys(), ...dirs]) if(k !== p && k.startsWith(at)) out.add(k.slice(at.length).split('/')[0]); return [...out]; },
  statSync(p){ p = norm(p); if(files.has(p)) return { size: files.get(p).length, isFile: ()=> true, isDirectory: ()=> false, mtimeMs: 0 }; if(dirs.has(p)) return { size: 0, isFile: ()=> false, isDirectory: ()=> true, mtimeMs: 0 }; throw fail('ENOENT', p); },
  readFile(p, o, cb){ if(!cb){ cb = o; o = null; } let d; try{ d = FS.readFileSync(p, o); }catch(e){ queueMicrotask(()=> cb(e)); return; } queueMicrotask(()=> cb(null, d)); }, appendFile(p, d, cb){ p = norm(p); files.set(p, Buffer.concat([files.get(p) || Buffer.alloc(0), buf(d)])); if(!/\.log$/.test(p)) touch(p); if(cb) queueMicrotask(()=> cb(null)); },
  _: { files, load, flush, touch, addDir, dirOf },
};
FS.promises = {}; for(const k of ['readFile', 'writeFile', 'mkdir', 'readdir', 'rename', 'unlink', 'stat', 'copyFile']) FS.promises[k] = async (...a)=> FS[k + 'Sync'](...a);
