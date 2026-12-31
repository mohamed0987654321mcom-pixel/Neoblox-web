// what Node has and a Web Worker hasn't: Buffer, process, and timers you can unref()
import { Buffer } from 'buffer';
const on = {}, process = {
  env: self.__POCKET_ENV || (self.__POCKET_ENV = {}), pid: 1, platform: 'browser', argv: [], version: 'v20.0.0', versions: {}, cwd: ()=> '/app', uptime: ()=> performance.now() / 1000, memoryUsage: ()=> ({ rss: 0, heapUsed: 0, heapTotal: 0 }),
  on(e, f){ (on[e] = on[e] || []).push(f); return process; }, once(e, f){ return process.on(e, f); }, prependListener(e, f){ (on[e] = on[e] || []).unshift(f); return process; }, emit(e, ...a){ (on[e] || []).forEach(f=>{ try{ f(...a); }catch(err){ console.error(err); } }); }, exit(){}, nextTick: (f, ...a)=> queueMicrotask(()=> f(...a)),
  hrtime: Object.assign(()=>{ const t = performance.now(); return [Math.floor(t / 1000), Math.floor(t % 1000 * 1e6)]; }, { bigint: ()=> BigInt(Math.round(performance.now() * 1e6)) }),
};
if(!self.__pocketTimers){
  self.__pocketTimers = true; const wrap = (make)=> (f, ms, ...a)=>{ const id = make(f, ms, ...a); return { id, unref(){ return this; }, ref(){ return this; }, hasRef: ()=> true, [Symbol.toPrimitive]: ()=> id }; }, of = (t)=> t && typeof t === 'object' ? t.id : t;
  const st = self.setTimeout.bind(self), si = self.setInterval.bind(self), ct = self.clearTimeout.bind(self), ci = self.clearInterval.bind(self); self.setTimeout = wrap(st); self.setInterval = wrap(si); self.clearTimeout = (t)=> ct(of(t)); self.clearInterval = (t)=> ci(of(t)); self.setImmediate = (f, ...a)=> self.setTimeout(f, 0, ...a); self.clearImmediate = self.clearTimeout;
}
export { Buffer, process };
