const { Buffer } = require('buffer'), { sha256 } = require('@noble/hashes/sha2'), { scrypt } = require('@noble/hashes/scrypt'), bytes = (d)=> typeof d === 'string' ? new TextEncoder().encode(d) : new Uint8Array(d);
exports.randomBytes = (n)=>{ const b = Buffer.alloc(n); for(let i = 0; i < n; i += 65536) crypto.getRandomValues(b.subarray(i, i + 65536)); return b; };
exports.randomInt = (a, b)=>{ if(b === undefined){ b = a; a = 0; } const n = b - a, top = Math.floor(4294967296 / n) * n, u = new Uint32Array(1); do crypto.getRandomValues(u); while(u[0] >= top); return a + u[0] % n; };
exports.randomUUID = ()=> crypto.randomUUID ? crypto.randomUUID() : exports.randomBytes(16).toString('hex');
exports.createHash = (k)=>{ if(k !== 'sha256') throw new Error('only sha256 here'); const h = sha256.create(), o = { update(d){ h.update(bytes(d)); return o; }, digest(e){ const b = Buffer.from(h.digest()); return e ? b.toString(e) : b; } }; return o; };
// (the accounts here are only ever on this device, so a lighter setting than a public server's is plenty, and a phone stays quick)
exports.scryptSync = (pw, salt, len)=> Buffer.from(scrypt(bytes(pw), bytes(salt), { N: 1024, r: 8, p: 1, dkLen: len }));
exports.scrypt = (pw, salt, len, o, cb)=>{ cb = cb || o; let r; try{ r = exports.scryptSync(pw, salt, len); }catch(e){ return queueMicrotask(()=> cb(e)); } queueMicrotask(()=> cb(null, r)); };
exports.timingSafeEqual = (a, b)=>{ if(a.length !== b.length) throw new RangeError('lengths differ'); let d = 0; for(let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; };
