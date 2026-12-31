module.exports = { createServer: (app)=> ({ app, on(){ return this; }, listen(port, cb){ if(cb) queueMicrotask(cb); return this; }, close(){} }) };
