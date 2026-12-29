// rbx/party.js — the party (NeoParty): the one place in Neoblox where a party is made, joined, shown and
// answered. The server keeps the party (server.js); this draws it — the same window in the 💬 Party & chat
// panel and in Thunder Battle's 👥 — and gets everyone from an invite into the same match:
//
//   1  you invite someone (or share the code)      → a card on their screen, on top of everything, until they answer
//   2  they press JOIN                              → they're in your party; if you're in Thunder Battle, they're brought there
//   3  the 👑 leader presses PLAY                   → everyone in the party is called into that match, wherever they are
//
// A dropped connection (or a refresh) puts you back in the same party, as its leader if you were.
'use strict';
(function(){
  const NP = window.NeoParty = {};
  const esc = (s)=> String(s == null ? '' : s).replace(/[&<>"']/g, c=> ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (q, el)=> (el || document).querySelector(q), $$ = (q, el)=> [...(el || document).querySelectorAll(q)];
  const net = ()=> typeof Net !== 'undefined' ? Net : null, on = ()=> !!(net() && Net.connected);
  const send = (m)=>{ if(typeof netSend === 'function') netSend(m); };
  const KEY = 'nb_party', AUTO_S = 6;
  let invites = [], go = null, layer = null, tick = 0, joining = null, lostAt = 0, last = null; const muted = new Map(), asked = new Map(), subs = [];

  // ------------------------------------------------------------------ the party you're in
  NP.party = ()=>{ const p = net() && Net.party; return p && Array.isArray(p.members) ? p : null; };
  NP.me = ()=> (net() && Net.id) || null;
  NP.size = ()=> { const p = NP.party(); return p ? p.members.length : 0; };
  NP.leading = ()=> { const p = NP.party(); return !!p && p.leader === NP.me(); };
  NP.leader = ()=> { const p = NP.party(); return p ? p.members.find(m=> m.id === p.leader) || null : null; };
  NP.has = (id)=> { const p = NP.party(); return !!p && p.members.some(m=> m.id === id); };
  NP.ready = ()=> { const p = NP.party(), m = p && p.members.find(m=> m.id === NP.me()); return !!(m && m.ready); };
  NP.setReady = (v)=> send({ t: 'party_ready', on: !!v });
  NP.invites = ()=> invites.slice();
  NP.onChange = (cb)=>{ subs.push(cb); };
  const changed = ()=>{ subs.forEach(cb=>{ try{ cb(); }catch(e){} }); drawBoxes(); badge(); };

  // where are you right now, as far as being called into a match goes?
  function here(){
    try{ if(window.NeoTB && NeoTB.active()) return 'tb-' + (NeoTB.partyState ? NeoTB.partyState() : 'busy'); }catch(e){}
    try{ if(window.NeoRace && NeoRace.active && NeoRace.active()) return 'busy'; if(window.NeoMeteor && NeoMeteor.state && NeoMeteor.state() !== 'idle') return 'busy'; }catch(e){}
    const m = typeof App !== 'undefined' ? App.mode : null; return m === 'play' || m === 'studio' || m === 'battle' ? 'busy' : 'free';
  }
  NP.here = here;
  // (wherever you are, somewhere you'll see it)
  function say(txt){ if(window.NeoTB && NeoTB.active() && NeoTB.toast) NeoTB.toast(esc(txt)); else if(typeof showToast === 'function') showToast(txt); }
  function chime(up){ try{ (up ? [659, 880, 1175] : [880, 659]).forEach((f, i)=> setTimeout(()=> beep(f, 0.16, 'triangle', 0.05), i * 90)); }catch(e){} }

  // ------------------------------------------------------------------ what the server says
  function onParty(p){
    const was = last;
    last = p ? { code: p.code, key: p.key || null, n: p.members.length } : null;
    try{ if(last) sessionStorage.setItem(KEY, JSON.stringify({ code: last.code, key: last.key, at: Date.now() })); else sessionStorage.removeItem(KEY); }catch(e){}
    if(p){
      invites = invites.filter(i=> i.code !== p.code);
      if(joining === p.code){ joining = null; arrived(p); }
      else if(was && was.code === p.code && p.members.length > was.n){ const m = p.members[p.members.length - 1]; if(m && m.id !== NP.me()){ say('🎉 ' + m.name + ' joined your party'); chime(true); } }
    } else go = null;
    changed(); draw();
  }
  // you just joined: straight to where the party is
  function arrived(p){
    const lead = NP.leader(), at = here(); chime(true);
    say('🎉 You\'re in ' + (lead && lead.id !== NP.me() ? lead.name + '\'s' : 'the') + ' party');
    if(lead && lead.id !== NP.me() && lead.world === 'tb' && at === 'free' && window.NeoTB && NeoTB.open) NeoTB.open({ from: typeof App !== 'undefined' && App.mode === 'lobby' ? 'lobby' : 'home' });
  }
  function onInvite(m){
    if(!m || !m.code || NP.party() && NP.party().code === m.code) return;
    if((muted.get(m.from) || 0) > Date.now()) return;   // (you just said no to them)
    invites = invites.filter(i=> i.from !== m.from && i.code !== m.code); invites.push({ from: m.from, name: m.name || 'Someone', code: m.code, n: m.n || 1, world: m.world || null, at: Date.now() }); if(invites.length > 8) invites.shift();
    chime(true); changed(); draw();
  }
  function onError(why, code, name){
    if(why === 'back'){ last = null; try{ sessionStorage.removeItem(KEY); }catch(e){} return; }
    if(code){ const had = invites.some(i=> i.code === code); invites = invites.filter(i=> i.code !== code); if(joining === code) joining = null; if(had && why === 'not_found'){ say('That party is over — ask for a new invite'); changed(); draw(); return; } }
    say(why === 'not_found' ? 'No party found for ' + (code || 'that code') : why === 'full' ? 'That party is full (8 players)' : why === 'already' ? (name || 'They') + ' is already in your party' : 'Party error'); changed(); draw();
  }
  // the leader pressed PLAY
  function onGo(m){
    const at = here();
    if(at === 'tb-lobby'){ go = null; draw(); NeoTB.partyJoin(m); return; }
    // on the home page, in the lobby or done with your match: you're taken along (you can say no); in the
    // middle of something: your choice
    const auto = at === 'free' || at === 'tb-results'; go = { m, until: Date.now() + (m.startsIn > 0 ? m.startsIn : 60000), auto: auto ? Date.now() + AUTO_S * 1000 : 0 }; chime(true); draw();
  }
  function follow(){ const m = go && go.m; go = null; draw(); if(!m || !window.NeoTB) return; if(!NeoTB.active()) NeoTB.open({ from: typeof App !== 'undefined' && App.mode === 'lobby' ? 'lobby' : 'home' }); if(NeoTB.active()) NeoTB.partyJoin(m); }
  function skip(){ go = null; send({ t: 'tb_pass' }); draw(); }

  // ------------------------------------------------------------------ doing things
  NP.create = ()=> send({ t: 'party_create' });
  NP.leave = ()=> send({ t: 'party_leave' });
  NP.join = (code)=>{ code = String(code || '').trim().toUpperCase(); if(!code) return; joining = code; send({ t: 'party_join', code }); };
  NP.invite = (id)=>{ asked.set(id, Date.now()); send({ t: 'party_invite', targetId: id }); drawBoxes(); };
  NP.accept = (code)=>{ NP.join(code); };
  NP.decline = (code)=>{ const i = invites.find(q=> q.code === code); invites = invites.filter(q=> q.code !== code); if(i){ muted.set(i.from, Date.now() + 60000); send({ t: 'party_decline', code, from: i.from }); } changed(); draw(); };
  function copy(){ const p = NP.party(); if(!p) return; const no = ()=> say('Your party code: ' + p.code); try{ navigator.clipboard.writeText(p.code).then(()=> say('Party code copied!'), no); }catch(e){ no(); } }

  // ------------------------------------------------------------------ the window
  const modeName = (m)=> m.mode === 'bg' ? '⚡ Thunder Battlegrounds' : m.mode === 'duo' ? '📱 iPhone Duo' : m.mode === 'ult' ? '☄️ Ultimate' : '⚡ Classic';
  function whereIs(m){
    if(m.tb === 'match') return ['🎯', 'In a match'];
    if(m.tb === 'queue') return ['⏳', 'Waiting for a match'];
    if(m.world === 'tb') return m.ready ? ['✅', 'Ready'] : ['⚡', 'In the Thunder Battle lobby'];
    const w = window.NeoHome && NeoHome.whereLabel ? NeoHome.whereLabel(m.world) : ''; return [m.ready ? '✅' : '🟢', w || 'Online'];
  }
  function html(id){
    const p = NP.party(), me = NP.me(); let h = '';
    if(!on()) return '<p class="np-how">Can\'t reach the Neoblox server right now — trying again…</p>';
    invites.forEach(i=>{ h += `<div class="np-inv"><span>💌 <b>${esc(i.name)}</b> invited you</span><button class="yes" data-acc="${esc(i.code)}">JOIN</button><button class="no" data-dec="${esc(i.code)}" aria-label="Decline">✕</button></div>`; });
    if(p){
      const lead = p.leader === me, L = NP.leader();
      h += `<div class="np-code tl-code"><span>PARTY CODE</span><b>${esc(p.code)}</b><button data-pa="copy">Copy</button></div><div class="np-mem">`;
      p.members.forEach(m=>{ const w = whereIs(m), a = m.avatar || {}; h += `<div class="${m.id === me ? 'me' : ''}"><i style="background:${/^#[0-9a-f]{3,8}$/i.test(a.shirt || '') ? a.shirt : '#4dabf7'}">${esc((m.name || '?')[0].toUpperCase())}</i><span><b>${m.id === p.leader ? '👑 ' : ''}${esc(m.name || 'Player')}${m.id === me ? ' <small>(you)</small>' : ''}</b><em>${w[0]} ${esc(w[1])}${m.inVoice ? ' · 🎙️' : ''}</em></span></div>`; });
      h += `</div><p class="np-how">${p.members.length < 2 ? 'Invite someone below, or share the code. When you press <b>PLAY</b>, your whole party lands in the same match.' : lead ? 'You\'re the 👑 leader: press <b>PLAY</b> in Thunder Battle and everyone comes with you, wherever they are.' : `When 👑 <b>${esc(L ? L.name : 'the leader')}</b> presses PLAY, you\'re taken to the same match.`}</p>`;
    } else h += '<p class="np-how">Play together in <b>the same match</b>: invite someone, or share a code. Then the 👑 leader presses PLAY, and everyone comes along.</p>';
    const peers = Object.values(Net.peers || {}).filter(x=> x && x.id && x.name && !NP.has(x.id)).slice(0, 12);
    if(!p || p.members.length < 8) h += `<div class="np-sec">ONLINE NOW</div>` + (peers.length ? `<div class="np-near">${peers.map(x=>{ const sent = Date.now() - (asked.get(x.id) || 0) < 20000; return `<div><span>${esc(x.name)}</span><button data-inv="${esc(x.id)}"${sent ? ' disabled' : ''}>${sent ? 'Invited ✓' : 'Invite'}</button></div>`; }).join('')}</div>` : '<p class="np-how dim">Nobody else is online right now. Send a friend the code!</p>');
    h += p ? '<button class="np-btn ghost" data-pa="leave">Leave party</button>' : `<div class="np-two"><button class="np-btn" data-pa="create">Get a party code</button><div class="np-join tl-join"><input id="${id}" maxlength="8" placeholder="Got a code?" aria-label="Party code" autocomplete="off" autocapitalize="characters" spellcheck="false"><button data-pa="join">JOIN</button></div></div>`;
    return h;
  }
  const boxes = new Map();   // element → the id of its code box
  NP.mount = (el, id)=>{ if(!el) return; boxes.set(el, id || 'partyJoinCode'); el.classList.add('np'); if(!el._np){ el._np = true; el.addEventListener('click', click); el.addEventListener('keydown', (e)=>{ if(e.target.tagName === 'INPUT'){ e.stopPropagation(); if(e.key === 'Enter'){ e.preventDefault(); NP.join(e.target.value); } if(e.key === 'Escape') e.target.blur(); } }); } drawBox(el); };
  function drawBox(el){
    const id = boxes.get(el), was = $('input', el), v = was ? was.value : '', f = was && document.activeElement === was, h = html(id);
    if(el._h === h) return; el._h = h; el.innerHTML = h; const i = $('input', el); if(i){ i.value = v; if(f){ i.focus(); try{ i.setSelectionRange(v.length, v.length); }catch(e){} } }
  }
  function drawBoxes(){ for(const el of [...boxes.keys()]) if(el.isConnected) drawBox(el); else boxes.delete(el); }
  function click(e){
    const b = e.target.closest('button'); if(!b || b.disabled) return; const d = b.dataset; try{ SFX.click(); }catch(err){}
    if(d.pa === 'create') NP.create(); else if(d.pa === 'leave') NP.leave(); else if(d.pa === 'copy') copy(); else if(d.pa === 'join'){ const i = $('input', b.parentElement); if(i) NP.join(i.value); }
    else if(d.inv) NP.invite(d.inv); else if(d.acc) NP.accept(d.acc); else if(d.dec) NP.decline(d.dec); else if(d.go === 'yes') follow(); else if(d.go === 'no') skip();
  }
  function badge(){
    const c = document.getElementById('partyCnt'), n = NP.size(); if(c){ c.hidden = !invites.length && n < 2; c.textContent = invites.length ? '💌' : n; c.classList.toggle('inv', invites.length > 0); }
  }

  // ------------------------------------------------------------------ the cards on top of everything: they stay until you answer
  function draw(){
    if(!layer){ layer = document.createElement('div'); layer.id = 'npLayer'; document.body.appendChild(layer); layer.addEventListener('click', click); document.addEventListener('pointerlockchange', draw); ['pointerdown', 'mousedown', 'touchstart'].forEach(t=> layer.addEventListener(t, (e)=> e.stopPropagation())); }
    const locked = !!document.pointerLockElement; let h = '';
    if(go){ const m = go.m, s = go.auto ? Math.max(0, Math.ceil((go.auto - Date.now()) / 1000)) : 0; h += `<div class="np-card go"><i>🎮</i><span><b>${esc(m.by || 'Your party leader')} started a match</b><small>${modeName(m)}${s ? ' · taking you there in <u>' + s + '</u>' : locked ? ' · press Esc to answer' : ' · leave what you\'re doing and join?'}</small></span><button class="yes" data-go="yes">JOIN</button><button class="no" data-go="no">Not now</button></div>`; }
    invites.slice(-2).reverse().forEach(i=>{ h += `<div class="np-card inv"><i>💌</i><span><b>${esc(i.name)} invited you to their party</b><small>${i.world === 'tb' ? '⚡ They\'re in Thunder Battle' : i.n > 1 ? i.n + ' players in it' : 'Play in the same match'}${locked ? ' · press Esc to answer' : ''}</small></span><button class="yes" data-acc="${esc(i.code)}">JOIN</button><button class="no" data-dec="${esc(i.code)}">Decline</button></div>`; });
    if(invites.length > 2) h += `<div class="np-more">+ ${invites.length - 2} more in 👥 Party</div>`;
    if(layer._h !== h){ layer._h = h; layer.innerHTML = h; } layer.classList.toggle('locked', locked);
    if(go && !tick) tick = setInterval(beat, 250); else if(!go && tick){ clearInterval(tick); tick = 0; }
  }
  function beat(){
    if(!go) return draw(); const now = Date.now(); if(go.auto && here() !== 'free' && here() !== 'tb-results' && here() !== 'tb-lobby') go.auto = 0;   // (you started something else)
    if(go.auto && now >= go.auto) return follow(); if(now > go.until){ go = null; say('Your party\'s match has started — you\'ll be called for the next one'); } draw();
  }

  // ------------------------------------------------------------------ back after a dropped connection or a refresh
  function back(ok){
    if(!ok){ lostAt = Date.now(); if(last) last.lost = true; invites = []; changed(); draw(); return; }
    let p = last; if(!p) try{ const s = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if(s && Date.now() - s.at < 60000) p = s; else sessionStorage.removeItem(KEY); }catch(e){}
    if(p && p.code && p.key && (!lostAt || Date.now() - lostAt < 60000)) send({ t: 'party_join', code: p.code, key: p.key });
    changed();
  }
  NP.init = function(){
    if(NP._on || typeof netOn !== 'function') return; NP._on = true;
    netOn('party', onParty); netOn('party_error', onError); netOn('party_invited', onInvite);
    netOn('party_note', (m)=>{ if(m.t === 'party_invite_gone'){ const had = invites.length; invites = invites.filter(i=> i.code !== m.code); if(invites.length !== had){ changed(); draw(); } } else if(m.t === 'party_invite_sent') say('💌 Invite sent to ' + m.name + ' — it stays on their screen until they answer'); else if(m.t === 'party_declined') say(m.name + ' can\'t join right now'); });
    netOn('tb', (m)=>{ if(m.t === 'tb_party_go') onGo(m); else if(m.t === 'tb_go') { go = null; draw(); } });
    netOn('connection', back);
    netOn('peer_leave', ()=> drawBoxes());
    window.addEventListener('pagehide', ()=>{ try{ if(last) sessionStorage.setItem(KEY, JSON.stringify({ code: last.code, key: last.key, at: Date.now() })); }catch(e){} });
    setInterval(()=>{ if([...boxes.keys()].some(el=> el.isConnected && el.offsetParent)) drawBoxes(); }, 3000);
    NP.mount(document.getElementById('npBox'), 'partyJoinCode'); if(on()) back(true);
  };
})();
