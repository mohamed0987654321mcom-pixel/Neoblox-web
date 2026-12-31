// rbx/admin.js — NeoAdmin: the admin panel (review reports · bans · flying), the report form
// anyone can use, and the screen a banned account sees. Everything an admin does here is checked
// again by the server (only a server-verified admin's messages are acted on).
'use strict';
(function(){
  const A = window.NeoAdmin = {};
  const esc = (s)=> String(s == null ? '' : s).replace(/[&<>"']/g, (c)=> ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const ago = (t)=>{ const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
  const when = (t)=> new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const isAdmin = ()=> typeof Admin !== 'undefined' && !!Admin.isAdmin;
  const send = (m)=>{ if(typeof netSend === 'function') netSend(m); };
  const toast = (t)=>{ if(typeof showToast === 'function') showToast(t); };
  A.REASONS = [['cheating', 'Cheating or exploiting'], ['bullying', 'Bullying or harassment'], ['language', 'Bad language'], ['name', 'Inappropriate name or avatar'], ['scam', 'Scamming'], ['other', 'Something else']];
  const S = { el: null, tab: 'open', reports: { open: [], done: [] }, bans: [], sec: [], open: 0, msg: '' };
  // what the security log's entries mean, in words
  const SEC = {
    login_failures: ['🔑', 'Wrong passwords for an account'], admin_password_wrong: ['🛡️', 'Wrong admin password'], admin_login: ['🛡️', 'Admin logged in with the password'],
    rate_limit: ['⏱️', 'Too many requests (slowed down)'], ws_flood: ['🌊', 'Message flood (disconnected)'], ws_too_many: ['🔌', 'Too many connections from one place'],
    ws_bad_origin: ['🚫', 'Connection from another website (blocked)'], chat_flood: ['🔇', 'Chat spam (muted 30 s)'], cheat: ['🚨', 'Anti-cheat blocked something impossible'],
    admin_ban: ['🔨', 'Ban'], admin_unban: ['✅', 'Unban'], admin_kick: ['🛑', 'Kick'], admin_event: ['☄️', 'Live event'],
  };

  // ------------------------------------------------------------------ flying (admins)
  const touch = ()=> typeof isTouchDevice === 'function' && isTouchDevice();
  // on a phone: a ▼ button next to ▲ (jump) to fly down with
  function downButton(){
    const box = document.getElementById('touchControls'); let b = document.getElementById('touchDownBtn');
    if(b && !A.fly){ b.remove(); App.input.down = false; }
    if(b || !box || !A.fly || !touch()) return;
    b = document.createElement('button'); b.id = 'touchDownBtn'; b.className = 'touch-jump-btn touch-down-btn interactive'; b.textContent = '▼'; b.setAttribute('aria-label', 'Fly down');
    b.addEventListener('pointerdown', (e)=>{ App.input.down = true; e.preventDefault(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(k=> b.addEventListener(k, ()=>{ App.input.down = false; }));
    box.appendChild(b);
  }
  A.fly = false;
  A.setFly = function(on){
    if(on && !isAdmin()){ toast('🔒 Flying is admin-only'); return; }
    A.fly = !!on;
    if(typeof App !== 'undefined' && App.player && App.player.vel) App.player.vel.y = 0;
    downButton();
    toast(!A.fly ? '🛬 Flying off' : touch() ? '✈️ Flying — hold ▲ to go up, ▼ to go down' : '✈️ Flying — Space to go up, Shift to go down, /fly to land');
    if(S.el) render();
  };

  // ------------------------------------------------------------------ the panel
  A.open = function(tab){
    if(!isAdmin()){ toast('🔒 The admin panel is admin-only — log in to an admin account (or /admin <password>)'); return; }
    if(tab) S.tab = tab;
    if(!S.el){
      S.el = document.createElement('div'); S.el.className = 'nb-admin';
      S.el.addEventListener('click', (e)=>{ if(e.target === S.el) A.close(); });
      S.el.addEventListener('keydown', (e)=>{ e.stopPropagation(); if(e.key === 'Escape') A.close(); });
      document.body.appendChild(S.el);
      try{ if(document.pointerLockElement) document.exitPointerLock(); }catch(e){}
    }
    refresh(); render();
  };
  A.close = function(){ if(S.el){ S.el.remove(); S.el = null; } };
  A.isOpen = ()=> !!S.el;
  function refresh(){
    if(S.tab === 'bans') send({ t: 'admin_bans' });
    else if(S.tab === 'open' || S.tab === 'done') send({ t: 'admin_reports', which: S.tab });
    else if(S.tab === 'security') send({ t: 'admin_security' });
    else if(S.tab === 'backup' && !B.busy) edition();
  }
  function render(){
    if(!S.el) return;
    const tabs = [['open', `📣 Reports${S.open ? ` <i>${S.open}</i>` : ''}`], ['done', '✅ Done'], ['bans', '🔨 Bans'], ['security', '🛡️ Security'], ['powers', '✈️ Powers']].concat(window.PocketCloud ? [] : [['backup', '💾 Backup & Sync']]);
    let body = '';
    if(S.tab === 'open' || S.tab === 'done'){
      const list = S.reports[S.tab];
      body = list.length ? list.map(reportCard).join('') : `<div class="empty">${S.tab === 'open' ? '🎉 No reports to review.' : 'Nothing here yet.'}</div>`;
    } else if(S.tab === 'security'){
      const cheats = S.sec.filter(e=> e.type === 'cheat').length, fails = S.sec.filter(e=> e.type === 'login_failures' || e.type === 'admin_password_wrong').length;
      body = `<div class="secsum"><div><b>${cheats}</b><span>cheats blocked</span></div><div><b>${fails}</b><span>password attacks</span></div><div><b>${S.sec.filter(e=> e.type === 'rate_limit' || e.type === 'ws_flood' || e.type === 'chat_flood').length}</b><span>floods slowed</span></div><button data-refresh="1">↻ Refresh</button></div>
        <div class="sm">Recent security events (newest first). Addresses are never shown — only a short tag, so you can see when it's the same one again.</div>` +
        (S.sec.length ? S.sec.map(e=>{ const [ic, label] = SEC[e.type] || ['•', e.type];
          const who = [e.player && 'player ' + e.player, e.user && 'account #' + e.user, e.target && '→ ' + e.target, e.by && 'by ' + e.by, e.what && String(e.what).replace(/_/g, ' '), e.n && e.n + ' tries', e.detail, e.reason, e.ip && 'from ' + e.ip].filter(Boolean).join(' · ');
          return `<div class="sec ${e.type === 'cheat' ? 'bad' : ''}"><span class="ic">${ic}</span><div><b>${esc(label)}</b><div class="sm">${esc(who)}</div></div><span class="sm right">${esc(ago(e.at))}</span></div>`; }).join('') : '<div class="empty">🛡️ All quiet.</div>');
    } else if(S.tab === 'bans'){
      body = `<form class="banform"><b>Ban an account</b><input name="u" placeholder="username" maxlength="24" autocomplete="off"><select name="d">${dayOpts(7)}</select><input name="r" placeholder="why (they'll see this)" maxlength="200"><button>🔨 Ban</button></form>` +
        (S.bans.length ? S.bans.map(b=> `<div class="ban"><div><b>${esc(b.username)}</b> <span class="sm">${b.until ? 'until ' + esc(when(b.until)) : 'for good'}</span><div class="sm">${esc(b.reason || 'no reason given')} · by ${esc(b.by)} · ${esc(ago(b.at))}</div></div><button data-unban="${esc(b.username)}">Unban</button></div>`).join('') : '<div class="empty">Nobody is banned.</div>');
    } else if(S.tab === 'backup') body = backupTab();
    else {
      body = `<div class="power"><div><b>✈️ Fly</b><div class="sm">Fly anywhere in Neoblox games and the lobby (through walls too). ${touch() ? 'Hold ▲ to go up, ▼ to go down' : 'Space up · Shift down'} · or type /fly</div></div><button class="sw${A.fly ? ' on' : ''}" data-fly="1"><i></i></button></div>
        <div class="power"><div><b>🛑 Kick · 🔨 Ban from the player list</b><div class="sm">In a game, ${touch() ? 'tap the menu button' : 'press Esc'} → Players: every player has Kick and Ban buttons for you.</div></div></div>
        <div class="power"><div><b>⌨️ Chat commands</b><div class="sm">/kick name · /ban name [days] [why] · /unban name · /bans · /reports · /fly · /ultimate (start [seconds] · skip · reset)</div></div></div>`;
    }
    const old = S.el.querySelector('.body'), at = old && S.shown === S.tab ? old.scrollTop : 0; S.shown = S.tab;
    S.el.innerHTML = `<div class="nb-apanel" role="dialog" aria-label="Admin">
      <div class="hd"><b>🛡️ ADMIN</b><button class="x" data-x="1" aria-label="Close">✕</button></div>
      <div class="tabs">${tabs.map(([k, t])=> `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${t}</button>`).join('')}</div>
      ${S.msg ? `<div class="msg ${S.msgOk ? 'ok' : 'bad'}">${esc(S.msg)}</div>` : ''}
      <div class="body">${body}</div></div>`;
    S.el.querySelector('.body').scrollTop = at;   // (a tap doesn't throw you back to the top)
    const bar = S.el.querySelector('.tabs'), on = bar.querySelector('.on');   // (the tab you're on stays in sight)
    if(on) bar.scrollLeft = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
    const q = (s)=> S.el.querySelectorAll(s);
    q('[data-x]').forEach(b=> b.onclick = A.close);
    q('[data-tab]').forEach(b=> b.onclick = ()=>{ S.tab = b.dataset.tab; S.msg = ''; refresh(); render(); });
    q('[data-fly]').forEach(b=> b.onclick = ()=> A.setFly(!A.fly));
    q('[data-unban]').forEach(b=> b.onclick = ()=> send({ t: 'admin_unban', username: b.dataset.unban }));
    q('.banform').forEach(f=> f.onsubmit = (e)=>{ e.preventDefault(); const u = f.u.value.trim(); if(!u) return; send({ t: 'admin_ban', username: u, days: +f.d.value, reason: f.r.value }); });
    q('[data-act]').forEach(b=> b.onclick = ()=> act(b.dataset.act, +b.dataset.id));
    q('[data-refresh]').forEach(b=> b.onclick = refresh); if(S.tab === 'backup') wireBackup();
  }
  // ------------------------------------------------------------------ everything in one file, and back in (the server's side: snapshot.js)
  const B = { info: null, busy: false, text: '', bad: false, done: 0, file: null, pass: '', need: false }, num = (n)=> Number(n || 0).toLocaleString('en'), some = (n, one, many)=> num(n) + ' ' + (n === 1 ? one : many || one + 's'), nap = (ms)=> new Promise(r=> setTimeout(r, ms)), tell = (t, bad)=>{ B.text = t; B.bad = !!bad; if(S.el && S.tab === 'backup') render(); };
  const ask = (p, o)=> apiFetch('/api/admin/snapshot' + p, Object.assign({ cache: 'no-store' }, o, { headers: B.pass || (Admin.pass || '') ? { 'X-Admin-Password': B.pass || Admin.pass } : {} })), edition = async ()=>{ try{ B.info = await apiFetch('/api/edition', { cache: 'no-store' }); }catch(e){} if(S.el && S.tab === 'backup') render(); return B.info; };
  function backupTab(){
    const i = B.info, f = B.file; return `<div class="power"><div><b>💾 ${i ? esc(i.label) : 'This server'}</b><div class="sm">${i ? `${some(i.stats.users, 'account')} · ${some(i.stats.worlds, 'game')} · ${some(i.stats.countries, 'country', 'countries')}<br>Last sync: ${i.lastSyncAt ? esc(when(i.lastSyncAt)) + ' (' + esc(ago(i.lastSyncAt)) + ')' : 'none yet'}` : 'Looking…'}</div></div></div>
      ${B.need ? `<div class="power"><div><b>🔑 Admin password</b><div class="sm">You aren't logged in to an admin account, so the server needs its admin password.</div></div><input type="password" data-bk="pass" autocomplete="off" aria-label="Admin password" value="${esc(B.pass)}"></div>` : ''}
      <div class="power"><div><b>Download Full Backup (.json)</b><div class="sm">Every account, game, country, save, shop item, chat and picture, in one file on your device. Everybody's accounts are in it, so keep it to yourself.</div></div><button class="bk" data-bk="out" ${B.busy ? 'disabled' : ''}>⬇️ Download</button></div>
      <div class="power"><div><b>Import Backup Snapshot</b><div class="sm">Puts such a file into this server. What's in the file replaces the same accounts and countries here; games and saves keep the newest; what's only here stays.</div></div><button class="bk" data-bk="pick" ${B.busy ? 'disabled' : ''}>📂 Choose file</button><input type="file" accept=".json,application/json" data-bk="file" hidden></div>
      ${f ? `<div class="power warn"><div><b>${esc(f.name)}</b><div class="sm">From ${esc(f.s.from && f.s.from.edition === 'backup' ? 'the Backup Edition' : 'the main Neoblox')}, ${esc(when(f.s.createdAt))} (${esc(ago(f.s.createdAt))}): ${some((f.s.data.users || []).length, 'account')}, ${some((f.s.data.worlds || []).length, 'game')}, ${some((f.s.data.countries || []).length, 'country', 'countries')}. Tokens go back to what they were then. Everybody here is reconnected once.</div></div><button class="bk go" data-bk="in" ${B.busy ? 'disabled' : ''}>Import it</button></div>` : ''}
      ${B.text ? `<div class="msg ${B.bad ? 'bad' : 'ok'}" role="status">${esc(B.text)}</div>` : ''}`;
  }
  function wireBackup(){ const on = (k, ev, f)=>{ const b = S.el.querySelector(`[data-bk=${k}]`); if(b) b['on' + ev] = f; }; on('out', 'click', takeOut); on('pick', 'click', ()=> S.el.querySelector('[data-bk=file]').click()); on('file', 'change', (e)=> choose(e.target.files[0])); on('in', 'click', putIn); on('pass', 'input', (e)=>{ B.pass = e.target.value; }); }
  const failed = (e)=>{ B.busy = false; if(e.status === 401 || e.status === 403) B.need = true; tell('⚠️ ' + ((e && e.message) || 'That didn\'t work.'), true); };
  async function takeOut(){
    if(B.busy) return; B.busy = true; tell('Collecting everything…'); try{ const s = await ask(''), parts = [JSON.stringify(s).slice(0, -1) + ',"blobs":[']; let n = 0; for(let at = 0; at !== null;){ const p = await ask('/files?from=' + at); for(const f of p.files) parts.push((n++ ? ',' : '') + JSON.stringify(f)); at = p.next; tell(`Collecting pictures and models… ${n} of ${s.files.length}`); } parts.push(']}');
      const b = new Blob(parts, { type: 'application/json' }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'neoblox-backup-' + new Date(s.createdAt).toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.json'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=> URL.revokeObjectURL(a.href), 60000); B.busy = false; B.need = false; tell(`✅ Saved ${a.download} (${(b.size / 1048576).toFixed(1)} MB)`); }catch(e){ failed(e); }
  }
  async function choose(f){ if(!f) return; B.file = null; tell('Reading it…'); try{ const s = JSON.parse(await f.text()); if(!s || s.format !== 'neoblox-backup' || !s.data) throw 0; B.file = { name: f.name, s }; tell(''); }catch(e){ tell('⚠️ That isn\'t a Neoblox backup file.', true); } }
  async function putIn(){
    if(B.busy || !B.file) return; B.busy = true; const s = B.file.s, L = s.blobs || [], old = B.info || await edition(); tell('Putting it in…'); try{ const r = await ask('/import', { method: 'POST', body: JSON.stringify(Object.assign({}, s, { blobs: undefined })) }); tell('The server starts again with it…'); let now = null; for(let i = 0; i < 90 && !now; i++){ await nap(500); const e = await apiFetch('/api/edition', { cache: 'no-store' }).catch(()=> null); if(e && e.startedAt !== (old && old.startedAt)) now = e; } if(!now) throw new Error('The server is taking long to come back. Look again in a minute.'); B.info = now;
      let n = 0, skip = 0; for(let i = 0; i < L.length;){ const q = []; let size = 0; while(i < L.length && (!q.length || size + L[i].b64.length < 4e6)){ size += L[i].b64.length; q.push(L[i++]); } const a = await ask('/files', { method: 'POST', body: JSON.stringify({ files: q }) }); n += a.saved; skip += a.skipped; tell(`Pictures and models… ${n} of ${L.length}`); }
      const q = r.report, more = [q.renamed.length ? 'renamed: ' + q.renamed.map(x=> x[0] + ' → ' + x[1]).join(', ') : '', q.countries.moved.length ? 'moved to free land: ' + q.countries.moved.join(', ') : '', q.countries.left.length ? 'no room for: ' + q.countries.left.join(', ') : '', skip ? skip + ' files left out' : ''].filter(Boolean); B.busy = false; B.file = null; B.need = false; tell(`✅ In. ${some(now.stats.users, 'account')}, ${some(now.stats.worlds, 'game')} and ${some(now.stats.countries, 'country', 'countries')} are on this server now.${more.length ? ' ' + more.join('; ') + '.' : ''}`); }catch(e){ failed(e); }
  }
  function dayOpts(sel){ return [[1, '1 day'], [3, '3 days'], [7, '7 days'], [30, '30 days'], [0, 'For good']].map(([v, t])=> `<option value="${v}"${v === sel ? ' selected' : ''}>${t}</option>`).join(''); }
  function reportCard(r){
    const done = r.status !== 'open';
    const tgt = `<b>${esc(r.target.name)}</b> <span class="tag">${r.target.userId ? 'account' : 'guest'}</span>${r.onlineId ? ' <span class="tag on">● here now</span>' : ''}${r.banned ? ' <span class="tag ban">banned</span>' : ''}`;
    const ev = (r.evidence || []).length ? `<details${done ? '' : ' open'}><summary>What ${esc(r.target.name)} said last (${r.evidence.length})</summary>${r.evidence.map(e=> `<div class="chat"><span class="sm">${esc(when(e.at))}${e.scope && e.scope !== 'global' ? ' · ' + esc(e.scope) : ''}</span> ${esc(e.text)}</div>`).join('')}</details>` : '<div class="sm">They hadn\'t said anything in chat.</div>';
    const acts = done ? `<div class="sm closed">${r.status === 'dismissed' ? 'Dismissed' : 'Done: ' + esc(r.action || 'handled')} by ${esc(r.closedBy || '?')} · ${esc(ago(r.closedAt || r.at))}${r.note ? ' — ' + esc(r.note) : ''}</div>`
      : `<div class="acts">${r.target.userId && !r.banned ? `<select data-days="${r.id}">${dayOpts(1)}</select><input data-why="${r.id}" maxlength="200" value="${esc(r.reasonText)}"><button class="ban" data-act="ban" data-id="${r.id}">🔨 Ban</button>` : ''}${r.onlineId ? `<button data-act="kick" data-id="${r.id}">🛑 Kick</button>` : ''}<button data-act="done" data-id="${r.id}">✅ Handled</button><button class="ghost" data-act="dismiss" data-id="${r.id}">Dismiss</button></div>`;
    return `<div class="rep${done ? ' done' : ''}"><div class="top">${tgt}<span class="reason">${esc(r.reasonText)}</span><span class="sm right">${esc(ago(r.at))}</span></div>
      ${r.details ? `<div class="det">“${esc(r.details)}”</div>` : ''}
      <div class="sm">Reported by ${esc(r.reporter.name)}${r.reporter.userId ? '' : ' (guest)'}${r.world ? ' · in ' + esc(r.world) : ''}</div>
      ${ev}${acts}</div>`;
  }
  function act(a, id){
    const r = S.reports.open.find(x=> x.id === id); if(!r) return;
    if(a === 'ban'){ const d = S.el.querySelector(`[data-days="${id}"]`), w = S.el.querySelector(`[data-why="${id}"]`); send({ t: 'admin_ban', reportId: id, days: d ? +d.value : 1, reason: w ? w.value : r.reasonText }); }
    else if(a === 'kick') send({ t: 'admin_kick', targetId: r.onlineId, reportId: id });
    else send({ t: 'admin_report_close', id, status: a === 'dismiss' ? 'dismissed' : 'resolved', action: a === 'dismiss' ? 'dismissed' : 'handled' });
  }

  // ------------------------------------------------------------------ what the server says
  A.onMsg = function(msg){
    switch(msg.t){
      case 'admin_reports': S.reports[msg.which] = msg.list || []; S.open = msg.open || 0; render(); return true;
      case 'admin_bans': S.bans = msg.list || []; render(); return true;
      case 'admin_security': S.sec = msg.list || []; render(); return true;
      case 'admin_result':
        S.msg = msg.text || ''; S.msgOk = !!msg.ok; toast((msg.ok ? '✅ ' : '⚠️ ') + (msg.text || ''));
        if(msg.refresh){ if(msg.refresh === 'all' || msg.refresh === 'reports'){ send({ t: 'admin_reports', which: 'open' }); if(S.tab === 'done') send({ t: 'admin_reports', which: 'done' }); } if(msg.refresh === 'all' || msg.refresh === 'bans') send({ t: 'admin_bans' }); }
        render(); return true;
      case 'admin_report_new':
        S.open = msg.open || S.open + 1;
        toast(`📣 New report: ${msg.by} reported ${msg.name} (${msg.reason}) — /reports to review`);
        if(S.el && S.tab === 'open') send({ t: 'admin_reports', which: 'open' });
        return true;
      case 'report_ok': toast(`✅ Thanks — your report about ${msg.name} was sent. An admin will look at it.`); closeReport(); return true;
      case 'report_err': toast('⚠️ ' + (msg.text || "Couldn't send that report")); return true;
      case 'banned': A.showBanned(msg); return true;
    }
    return false;
  };
  // an admin just logged in: say if there's anything to review
  A.onAdmin = function(reports){ S.open = reports || 0; if(reports) setTimeout(()=> toast(`📣 ${reports} report${reports === 1 ? '' : 's'} to review — type /reports`), 1200); };

  // ------------------------------------------------------------------ the report form (everyone)
  let rep = null;
  A.report = function(targetId, name){
    if(typeof Net === 'undefined' || !Net.connected){ toast('Reporting needs a connection to the server'); return; }
    closeReport();
    rep = document.createElement('div'); rep.className = 'nb-report';
    rep.innerHTML = `<form class="nb-rpanel"><b>🚩 Report ${esc(name)}</b>
      <p>What did they do? An admin will look at it — and at what they said in chat.</p>
      ${A.REASONS.map(([k, t], i)=> `<label><input type="radio" name="why" value="${k}"${i ? '' : ' checked'}> ${esc(t)}</label>`).join('')}
      <textarea name="det" maxlength="300" placeholder="A few words about what happened (optional)"></textarea>
      <div class="row"><button class="send">Send report</button><button type="button" class="ghost" data-no="1">Cancel</button></div></form>`;
    rep.addEventListener('keydown', (e)=>{ e.stopPropagation(); if(e.key === 'Escape') closeReport(); });
    rep.addEventListener('click', (e)=>{ if(e.target === rep) closeReport(); });
    const f = rep.querySelector('form');
    f.onsubmit = (e)=>{ e.preventDefault(); send({ t: 'report', targetId, reason: f.why.value, details: f.det.value }); f.querySelector('.send').disabled = true; f.querySelector('.send').textContent = 'Sending…'; };
    rep.querySelector('[data-no]').onclick = closeReport;
    document.body.appendChild(rep);
    try{ if(document.pointerLockElement) document.exitPointerLock(); }catch(e){}
  };
  function closeReport(){ if(rep){ rep.remove(); rep = null; } }

  // ------------------------------------------------------------------ banned
  A.showBanned = function(m){
    try{ if(typeof clearSession === 'function') clearSession(); }catch(e){}
    A.fly = false;
    const el = document.createElement('div'); el.className = 'nb-banned';
    el.innerHTML = `<div class="nb-bpanel"><div class="ic">🔨</div><h2>Your account has been banned</h2>
      <p>${esc(m.text || 'An admin banned this account.')}</p>${m.by ? `<p class="sm">Banned by ${esc(m.by)}</p>` : ''}
      <p class="sm">${m.until ? 'You can log in again after ' + esc(when(m.until)) + '.' : "This ban doesn't end."}</p><button>OK</button></div>`;
    el.querySelector('button').onclick = ()=>{ el.remove(); try{ if(typeof backToMenu === 'function') backToMenu(); }catch(e){} };
    document.body.appendChild(el);
  };
})();
