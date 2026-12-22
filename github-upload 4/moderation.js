// moderation.js — player reports for admins to review. Anyone can report someone they're playing
// with (what for, a few words, and — so admins can see for themselves — the last things that
// person said in chat). Admins see the reports, ban or kick, or dismiss them. Kept in
// data/reports.json.
'use strict';
const fs = require('fs'), path = require('path');

module.exports = function({ DATA_DIR }){
  const FILE = path.join(DATA_DIR, 'reports.json');
  const REASONS = {
    cheating: 'Cheating or exploiting', bullying: 'Bullying or harassment', language: 'Bad language',
    name: 'Inappropriate name or avatar', scam: 'Scamming', other: 'Something else',
  };
  const MAX_REPORTS = 3000;
  let db = { nextId: 1, reports: [] };
  try{ const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); if(d && Array.isArray(d.reports)) db = d; }catch(e){}
  let saveT = null;
  function save(){
    clearTimeout(saveT);
    saveT = setTimeout(()=>{ try{ fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); }catch(e){ console.error('failed to save reports.json', e); } }, 300);
  }
  const clean = (v, n)=> String(v || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, n);

  // a new report. `reporter` and `target` are { name, userId, username }; returns the report, or { error }
  function add({ reporter, reporterKey, target, reason, details, world, evidence }){
    const now = Date.now();
    if(!REASONS[reason]) reason = 'other';
    // (the same person can't pile up reports on the same player)
    const dup = db.reports.find(r => r.status === 'open' && r.reporterKey === reporterKey && r.target.name === target.name && now - r.at < 10 * 60 * 1000);
    if(dup) return { error: "You've already reported " + target.name + ' — an admin will look at it.' };
    const r = {
      id: db.nextId++, at: now, status: 'open', reason, details: clean(details, 300), world: clean(world, 60),
      reporter: { name: clean(reporter.name, 24), userId: reporter.userId || null }, reporterKey,
      target: { name: clean(target.name, 24), userId: target.userId || null, username: target.username || null },
      evidence: (evidence || []).slice(-15).map(e => ({ at: e.at, text: clean(e.text, 300), scope: e.scope })),
    };
    db.reports.push(r);
    // keep the newest; old closed ones go first
    if(db.reports.length > MAX_REPORTS){ const i = db.reports.findIndex(x => x.status !== 'open'); db.reports.splice(i >= 0 ? i : 0, 1); }
    save();
    return r;
  }
  function list(which){
    const open = which !== 'done';
    return db.reports.filter(r => (r.status === 'open') === open).slice(-200).reverse().map(view);
  }
  function view(r){ const o = Object.assign({}, r); delete o.reporterKey; o.reasonText = REASONS[r.reason] || r.reason; return o; }
  function get(id){ return db.reports.find(r => r.id === +id) || null; }
  // close a report (and, when someone's banned, every open report about them)
  function close(id, { by, status, action, note }){
    const r = get(id); if(!r) return { error: 'No such report.' };
    const st = status === 'dismissed' ? 'dismissed' : 'resolved';
    const done = (x)=>{ x.status = st; x.action = clean(action, 40) || (st === 'dismissed' ? 'dismissed' : 'handled'); x.note = clean(note, 200); x.closedBy = clean(by, 24); x.closedAt = Date.now(); };
    done(r);
    if(action === 'banned') db.reports.forEach(x => { if(x.status === 'open' && ((r.target.userId && x.target.userId === r.target.userId) || x.target.name === r.target.name)) done(x); });
    save();
    return { ok: true };
  }
  // when an account is banned some other way (/ban), its open reports are handled too
  function closeAbout(target, by, action){
    let n = 0;
    db.reports.forEach(x => { if(x.status === 'open' && ((target.userId && x.target.userId === target.userId) || (target.name && x.target.name.toLowerCase() === target.name.toLowerCase()))){ x.status = 'resolved'; x.action = action; x.closedBy = by; x.closedAt = Date.now(); n++; } });
    if(n) save();
    return n;
  }
  function openCount(){ return db.reports.filter(r => r.status === 'open').length; }
  return { REASONS, add, list, get, close, closeAbout, openCount };
};
