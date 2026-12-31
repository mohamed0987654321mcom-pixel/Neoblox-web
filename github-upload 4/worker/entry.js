// worker/entry.js — ../server.js, whole and unchanged, as something worker/index.js can start inside a Durable Object. build.js packs this
// (with the same small stand-ins for Express, multer and ws that Neoblox Pocket uses) into a function; every start of the object calls it anew.
'use strict';
const http = require('http'), { WebSocketServer } = require('ws'); let app = null; const make = http.createServer; http.createServer = (a)=>{ app = a; return make(a); };
HERE.modules['tb-bg-gen.js'] = ()=> require('../public/rbx/tb-bg-gen.js'); HERE.modules['tb-bg-war.js'] = ()=> require('../public/rbx/tb-bg-war.js');
require('../server.js');
module.exports = { handle: (q)=> app.handle(q), connect: (out, info)=> WebSocketServer.now.connect(out, info) };
