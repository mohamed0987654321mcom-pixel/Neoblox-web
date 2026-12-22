// security.js — Neoblox's defences: rate limits, security headers, cleaning what players type,
// and a security log admins can read. The game runs in players' browsers, so the server never
// trusts them: everything that matters (accounts, tokens, purchases, bans, admin) is decided here,
// and everything a player sends is checked, size-capped and rate-limited.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');

module.exports = function({ DATA_DIR }){
  const S = {};

  // ------------------------------------------------------------------ who's asking
  // On Railway, the edge proxy puts the player's real address in X-Real-IP (and replaces anything a
  // player sends in it), so that's the one to trust; X-Forwarded-For's first entry is the fallback.
  S.ipOf = function(req){
    const h = (req && req.headers) || {};
    const real = String(h['x-real-ip'] || '').trim();
    const xf = String(h['x-forwarded-for'] || '').split(',')[0].trim();
    const ip = real || xf || (req.socket && req.socket.remoteAddress) || '';
    return ip.replace(/^::ffff:/, '').slice(0, 64) || 'unknown';
  };
  // the log never keeps whole addresses: a short fingerprint is enough to see "same person again"
  const SALT = crypto.randomBytes(16);
  S.ipTag = (ip)=> crypto.createHash('sha256').update(SALT).update(String(ip)).digest('hex').slice(0, 10);

  // ------------------------------------------------------------------ rate limits
  // a fixed number of tries per window, per key (an address, an account, a username…)
  const windows = new Map();
  S.limit = function(key, max, ms){
    const now = Date.now();
    let w = windows.get(key);
    if(!w || now - w.at >= ms){ w = { at: now, n: 0 }; windows.set(key, w); }
    w.n++;
    return w.n > max;   // true = too many
  };
  S.count = function(key, ms){ const w = windows.get(key); return w && Date.now() - w.at < ms ? w.n : 0; };
  S.reset = (key)=> windows.delete(key);
  setInterval(()=>{ const now = Date.now(); for(const [k, w] of windows) if(now - w.at > 3600 * 1000) windows.delete(k); }, 60000).unref();
  // a token bucket: `rate` per second, bursts up to `burst` (for fast streams like game messages)
  S.bucket = function(o, rate, burst){
    const now = Date.now();
    if(o.tk === undefined){ o.tk = burst; o.tkAt = now; }
    o.tk = Math.min(burst, o.tk + (now - o.tkAt) / 1000 * rate); o.tkAt = now;
    if(o.tk < 1) return false;
    o.tk -= 1; return true;
  };
  // express middleware: `max` requests per `ms` per address for this route
  S.routeLimit = function(name, max, ms, message){
    return (req, res, next)=>{
      const ip = S.ipOf(req);
      if(S.limit(name + ':' + ip, max, ms)){
        if(S.count(name + ':' + ip, ms) === max + 1) S.event('rate_limit', { what: name, ip: S.ipTag(ip) });
        res.setHeader('Retry-After', String(Math.ceil(ms / 1000)));
        return res.status(429).json({ error: message || 'Too many requests — slow down and try again in a bit.' });
      }
      next();
    };
  };

  // ------------------------------------------------------------------ the admin password: a handful of tries per address per hour
  S.adminTryOk = function(ip){ return S.count('adminfail:' + ip, 3600 * 1000) < 8; };
  S.adminFailed = function(ip, where){
    S.limit('adminfail:' + ip, 1e9, 3600 * 1000);
    S.event('admin_password_wrong', { where, ip: S.ipTag(ip), n: S.count('adminfail:' + ip, 3600 * 1000) });
  };

  // ------------------------------------------------------------------ headers on everything
  S.headers = function(req, res, next){
    res.removeHeader('X-Powered-By');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    // the mic (voice chat), the camera (calls) and VR are for this site only; nothing else
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), xr-spatial-tracking=(self), fullscreen=(self), geolocation=(), payment=(), usb=()');
    const https = req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
    if(https) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    // the page itself: scripts only from this site, connections only back to this site
    const host = String(req.headers.host || '').replace(/[^a-zA-Z0-9.:-]/g, '');
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob:",
      "media-src 'self' data: blob:",
      "connect-src 'self' blob: data:" + (host ? ' wss://' + host + ' ws://' + host : ''),
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self' https://*.mparadiseplatrforms.com",
    ].join('; '));
    next();
  };
  // no stack traces or file paths to the outside, ever
  S.errors = function(err, req, res, next){
    if(res.headersSent) return next(err);
    const status = err && (err.status || err.statusCode) && +(err.status || err.statusCode) < 500 ? +(err.status || err.statusCode) : 500;
    if(status >= 500) console.error('server error', req.method, req.path, err && err.message);
    res.status(status).json({ error: status === 413 ? 'That is too big.' : status < 500 ? 'Bad request.' : 'Something went wrong — try again.' });
  };

  // ------------------------------------------------------------------ cleaning what people type
  // invisible characters, text-direction tricks and control characters out; no angle brackets
  const BAD = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff<>]/g;
  S.cleanText = (v, n)=> String(v == null ? '' : v).replace(BAD, '').replace(/\s+/g, ' ').trim().slice(0, n || 200);
  S.cleanChat = (v)=> String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').slice(0, 500);
  S.isColor = (v)=> typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v);
  // names anyone can see: no pretending to be the game, staff, or someone else's account
  const RESERVED = /^(admin|administrator|mod|moderator|neoblox|mparadise|system|server|staff|owner|anti-?cheat)$/i;
  S.cleanName = function(v, takenByAccount){
    let n = S.cleanText(v, 24).replace(/[^\p{L}\p{N} _.\-!?'~*()\p{Extended_Pictographic}]/gu, '').trim();
    if(!n) n = 'Player';
    if(RESERVED.test(n.replace(/[ _.\-]/g, '')) || (takenByAccount && takenByAccount(n))) n = ('Guest ' + n).slice(0, 24);
    return n;
  };
  S.WORLD_RE = /^[a-zA-Z0-9:_\-]{1,64}$/;

  // ------------------------------------------------------------------ password rules
  const COMMON = new Set(('123456 1234567 12345678 123456789 1234567890 password password1 password123 qwerty qwerty123 qwertyuiop abc123 111111 000000 iloveyou admin admin123 letmein welcome monkey dragon football baseball sunshine princess ' +
    'master shadow trustno1 superman batman 654321 666666 777777 888888 999999 121212 123123 112233 aaaaaa asdfgh asdfghjkl zxcvbnm passw0rd p@ssword minecraft roblox fortnite neoblox gamer123').split(' '));
  S.passwordProblem = function(pw, username){
    pw = String(pw || '');
    if(pw.length < 8) return 'Passwords need at least 8 characters.';
    if(pw.length > 128) return 'Passwords can be up to 128 characters.';
    if(COMMON.has(pw.toLowerCase())) return 'That password is too easy to guess — pick another one.';
    if(username && pw.toLowerCase().includes(String(username).toLowerCase())) return "Your password can't contain your username.";
    if(/^(.)\1+$/.test(pw)) return 'That password is too easy to guess — pick another one.';
    return null;
  };

  // ------------------------------------------------------------------ the security log (admins can read it)
  const LOG = path.join(DATA_DIR, 'security.log');
  const recent = [];
  S.event = function(type, info){
    const e = Object.assign({ at: Date.now(), type }, info || {});
    recent.push(e); if(recent.length > 300) recent.shift();
    try{
      fs.mkdirSync(DATA_DIR, { recursive: true });
      let size = 0; try{ size = fs.statSync(LOG).size; }catch(x){}
      if(size > 5 * 1024 * 1024){ try{ fs.renameSync(LOG, LOG + '.old'); }catch(x){} }
      fs.appendFile(LOG, JSON.stringify(e) + '\n', ()=>{});
    }catch(x){}
    return e;
  };
  S.recent = (n)=> recent.slice(-(n || 200)).reverse();
  return S;
};
