// Your save, a second time: in your own private corner of this page's storage on claude.ai (nobody else can read it), so it's still there
// if the phone clears the page's data, and on your other devices. Without it (signed out, or not allowed) everything still works from this device.
'use strict';
(function(){
  const PC = window.PocketCloud = {}, CH = 180000, after = (ms, v)=> new Promise(r=> setTimeout(()=> r(v), ms)); let col = null, mark = null, index = null, dev = '', P = null, todo = new Set(), busy = false, timer = 0, off = false;
  const b64 = (b)=>{ const u = new Uint8Array(b); let s = ''; for(let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }, raw = (s)=>{ const t = atob(s), u = new Uint8Array(t.length); for(let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
  const open = PC.open = (async()=>{ try{ if(!window.claude || !claude.use) return null; const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]); const id = db && user && await user.id(); if(!id) return null; col = db.collection('data/users/' + id); return col; }catch(e){ return null; } })();
  // is there one that's newer than what's here (mine: when this device last started; 0: it has nothing)? → { name, files }
  PC.newer = async function(mine, me, ms){
    const look = async()=>{ const c = await open; if(!c) return null; const s = await c.doc('index').get(); if(!s.exists) return null; const x = s.data(); index = x; if(mine && (x.dev === me || !(x.at > mine))) return null; const files = []; for(const [p, f] of Object.entries(x.files)){ let t = ''; for(let i = 0; i < f.n; i++){ const d = await c.doc(f.id + '-' + i).get(); if(!d.exists) return null; t += d.data().d; } files.push([p, raw(t)]); } return { name: x.name, files }; };
    return Promise.race([look().catch(()=> null), after(ms, null)]);
  };
  PC.changed = (L)=>{ for(const p of L) todo.add(p); if(P && !timer) timer = setTimeout(push, 12000); };
  PC.start = async function(pocket, me){ dev = me; P = pocket; const c = await open; if(!c){ off = true; return; } if(!index){ try{ const s = await c.doc('index').get(); if(s.exists) index = s.data(); }catch(e){} } if(!index || index.dev !== me) todo.add('*'); if(todo.size && !timer) timer = setTimeout(push, 4000); };
  // only what changed, one thing at a time; the list of what's there goes last, so a copy is never half a copy
  async function push(){
    timer = 0; if(off || busy || !todo.size) return; busy = true; const L = [...todo], all = todo.has('*'); todo.clear(); try{ const files = await P.copy(all ? null : L), now = { name: P.name, at: Date.now(), dev, files: all || !index ? {} : Object.assign({}, index.files) }, old = []; let total = 0;
      if(!all) for(const p of L) if(!files.some(f=> f[0] === p) && now.files[p]){ old.push(now.files[p]); delete now.files[p]; }
      for(const [p, d] of files){ if(d.byteLength > 3000000) continue; total += d.byteLength; if(total > 24000000) break; const t = b64(d), id = 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), n = Math.max(1, Math.ceil(t.length / CH)); for(let i = 0; i < n; i++) await col.doc(id + '-' + i).set({ d: t.slice(i * CH, (i + 1) * CH) }); if(index && index.files[p]) old.push(index.files[p]); now.files[p] = { id, n }; }
      await col.doc('index').set(now); const was = index; index = now; PC.at = now.at; if(all && was) for(const f of Object.values(was.files)) if(!old.includes(f)) old.push(f); for(const f of old) for(let i = 0; i < f.n; i++) await col.doc(f.id + '-' + i).delete().catch(()=>{});
    }catch(e){ if(/quota|invalid|revoked|not_granted|disabled/.test(e && e.code || '')){ off = true; console.info('Neoblox: saved on this device only (' + (e && e.code) + ')'); } else for(const p of L) todo.add(p); } busy = false; if(todo.size && !off && !timer) timer = setTimeout(push, 20000);
  }
})();
