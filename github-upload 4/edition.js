// edition.js — which Neoblox this is: the main one, or the Backup Edition (NEOBLOX_EDITION=backup: see wrangler.jsonc and worker/).
//
// Accounts, games and shop items are numbered. The Backup Edition gives out numbers from a range of its own (a billion and up), so what
// people make there while the main server is away never gets a number the main server gives to something else, and the two can be put
// together again afterwards (snapshot.js).
'use strict';
const BACKUP = String(process.env.NEOBLOX_EDITION || '').trim().toLowerCase() === 'backup', SPAN = 1e9, BASE = BACKUP ? SPAN : 0, HOST = /^nblx\.backup\./i;
// the next free number here. ids: the ones there are ('12', 12 or 'ugc_12')
function nextId(ids){ let top = BASE; for(const v of ids){ const n = parseInt(String(v).replace(/^\D+/, ''), 10); if(n > top && n < BASE + SPAN) top = n; } return top + 1; }
const isBackup = (host)=> BACKUP || HOST.test(String(host || ''));
const labelOf = (backup)=> backup ? String(process.env.NEOBLOX_EDITION_LABEL || '').slice(0, 60) || 'Neoblox Backup Edition' : 'Neoblox';
module.exports = { BACKUP, nextId, isBackup, labelOf };
