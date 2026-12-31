// store.js — saving JSON files so a crash (or a Railway redeploy in the middle of a save) can never
// leave half a file: the new version is written next to the old one, pushed to the disk, and only then
// takes its place in one step. Whatever happens, there is always one whole file.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function writeJsonAtomic(filePath, data, opts){
  const text = JSON.stringify(data);
  if(text === undefined) throw new TypeError('writeJsonAtomic: nothing to save in ' + path.basename(filePath));
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + '.tmp.' + process.pid + '.' + crypto.randomBytes(4).toString('hex');
  let fd = null;
  try{
    fd = fs.openSync(tmp, 'wx', (opts && opts.mode) || 0o644);
    fs.writeFileSync(fd, text);
    fs.fsyncSync(fd); fs.closeSync(fd); fd = null;
    fs.renameSync(tmp, filePath);
  }catch(e){
    if(fd !== null) try{ fs.closeSync(fd); }catch(_){}
    try{ fs.unlinkSync(tmp); }catch(_){}
    throw e;
  }
}

// Reads one back. A file that isn't there yet is just the fallback; one that can't be read is kept
// aside (.broken-<time>) before anything gets saved over it, so nothing is ever lost quietly.
function readJson(filePath, fallback){
  let text;
  try{ text = fs.readFileSync(filePath, 'utf8'); }catch(e){ return fallback; }
  try{ const v = JSON.parse(text); return v === null || v === undefined ? fallback : v; }
  catch(e){
    const aside = filePath + '.broken-' + Date.now();
    try{ fs.copyFileSync(filePath, aside); }catch(_){}
    console.error('could not read ' + path.basename(filePath) + ' — kept a copy as ' + path.basename(aside));
    return fallback;
  }
}

// Leftovers from a save that was cut off (the process died before the swap).
function sweepTemp(dir){
  let names = []; try{ names = fs.readdirSync(dir); }catch(e){ return; }
  for(const n of names) if(/\.json\.tmp\.\d+\.[0-9a-f]{8}$/.test(n)) try{ fs.unlinkSync(path.join(dir, n)); }catch(e){}
}

// the next free number. ids: the ones there are ('12', 12 or 'ugc_12')
function nextId(ids){ let top = 0; for(const v of ids){ const n = parseInt(String(v).replace(/^\D+/, ''), 10); if(n > top) top = n; } return top + 1; }

module.exports = { writeJsonAtomic, readJson, sweepTemp, nextId };
