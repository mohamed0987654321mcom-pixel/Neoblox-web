// headers.js — the security headers on every answer. Used by security.js (the server) and worker/index.js (the page itself, on Cloudflare).
// host: the address this was asked for, so that the live connection back to it is allowed, whichever address that is
'use strict';
module.exports = function headers(host, https){
  host = String(host || '').replace(/[^a-zA-Z0-9.:-]/g, '');
  const h = {
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN', 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    // the mic (voice chat), the camera (calls) and VR are for this site only; nothing else
    'Permissions-Policy': 'camera=(self), microphone=(self), xr-spatial-tracking=(self), fullscreen=(self), geolocation=(), payment=(), usb=()',
    // the page itself: scripts only from this site, connections only back to this site
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob:",
      "media-src 'self' data: blob:",
      "connect-src 'self' blob: data:" + (host ? (https ? ' https://' + host : '') + ' wss://' + host + ' ws://' + host : ''),
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'self' https://*.mparadiseplatrforms.com",
    ].join('; '),
  };
  if(https) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  return h;
};
