// (the server only ever uses this to read the weapon tables out of tb-items.js: build.js packs that file as a function)
module.exports = { createContext: (c)=> c, runInContext(code, c){ if(code !== '@@tb-items') throw new Error('not here'); require('pocket:tb-items')(c.window, Math); } };
