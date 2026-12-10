// rbx/connect.js — NeoConnect: chat and call anyone on Neoblox, from the home menu.
//
// Chats: your conversations and everyone who's online, one conversation at a time, with read
// receipts (✓ sent, ✓✓ seen), typing dots, emoji and call history. Messages to someone who's
// logged in but offline wait for them on the server; guests' chats last while they're online.
//
// Calls: 1:1 voice or video over WebRTC, straight between the two browsers. They ring wherever
// you are — the home menu, a game, NeoStudio — and can be minimised to a small bar so you keep
// playing while you talk. The server side (ringing, signalling, call logs) is neoconnect.js.
'use strict';
(function(){
  const NC = window.NeoConnect = {};
  const $ = (q, r)=> (r||document).querySelector(q);
  const esc = (t)=> String(t==null?'':t).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const now = ()=> Date.now();
  const rid = ()=> Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const svg = (d, vb)=> `<svg viewBox="${vb||'0 0 24 24'}" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;
  const I = {
    phone: svg('M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.02-.24c1.12.37 2.33.57 3.57.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1.02l-2.2 2.2z'),
    video: svg('M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11l-4 4z'),
    videoOff: svg('M21 6.5l-4 4V7a1 1 0 0 0-1-1H9.82L21 17.18V6.5zM3.27 2L2 3.27 4.73 6H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12c.21 0 .39-.08.54-.18L19.73 21 21 19.73 3.27 2z'),
    mic: svg('M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z'),
    micOff: svg('M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5a3 3 0 0 0-6 0v.18l5.98 5.99zM4.27 3L3 4.27l6.01 6.01V11a3 3 0 0 0 3.64 2.92l1.66 1.66c-.71.33-1.5.52-2.31.52-2.76 0-5.3-2.1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c.91-.13 1.77-.45 2.54-.9L19.73 21 21 19.73 4.27 3z'),
    hang: svg('M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.99.99 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67a.99.99 0 0 1 0 1.42l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28a11.27 11.27 0 0 0-2.67-1.85.996.996 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z'),
    send: svg('M2.01 21L23 12 2.01 3 2 10l15 2-15 2z'),
    search: svg('M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z'),
    back: svg('M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z'),
    down: svg('M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z'),
    more: svg('M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z'),
    chat: svg('M20 2H4a2 2 0 0 0-1.99 2L2 22l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zM6 9h12v2H6V9zm8 5H6v-2h8v2zm4-6H6V6h12v2z'),
    check: svg('M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z'),
    check2: svg('M18 7l-1.41-1.41-6.34 6.34 1.41 1.41L18 7zm4.24-1.41L11.66 16.17 7.48 12l-1.41 1.41L11.66 19l12-12-1.42-1.41zM.41 13.41L6 19l1.41-1.41L1.83 12 .41 13.41z'),
    lock: svg('M18 8h-1V6A5 5 0 0 0 7 6v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zm-6 9a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm3.1-9H8.9V6a3.1 3.1 0 0 1 6.2 0v2z'),
    missed: svg('M19.59 7L12 14.59 6.41 9H11V7H3v8h2v-4.59l7 7 9-9z'),
  };
  const EMOJI = ['😀','😂','🥹','😍','😎','🤩','😜','🤔','😅','😭','😡','🥳','😴','🤯','🫡','🙏','👍','👎','👏','🙌','💪','🔥','✨','💯','❤️','💙','💚','💜','🎉','🎮','🏆','⚡','🚀','👀','💀','🤝','👋','🌊','⛵','🍕'];
  const TYPING_MS = 4500;

  // ------------------------------------------------------------------ state
  const S = {
    me: null,                 // my contact key ('u:<id>' logged in, 'g:<connection id>' guest)
    rows: new Map(),          // key -> { key, name, guest, face, last, unread, seen }
    msgs: new Map(),          // key -> messages we have for that chat (oldest first)
    seen: new Map(),          // key -> how far they've read my messages (timestamp)
    gone: new Set(),          // chats that ended (a guest left)
    blocked: new Set(),       // people I blocked
    typing: new Map(),        // key -> typing until (timestamp)
    active: null, tab: 'chats', q: '',
    lookup: null, lookupT: 0, lastTypingSent: 0,
    msgsDirty: true, renderedKey: null, built: false,
  };
  const connected = ()=> typeof Net !== 'undefined' && !!Net.connected;
  const homeVisible = ()=>{ const b = document.getElementById('screen-boot'); return !!(b && !b.hidden); };
  const pageOn = ()=>{ const s = document.querySelector('.nh-page[data-page="connect"]'); return !!(s && s.classList.contains('on')); };
  const viewing = (key)=> homeVisible() && pageOn() && S.active === key && document.visibilityState !== 'hidden';
  function toast(t){ try{ showToast(t); }catch(e){} }
  function hash(s){ let h = 0; for(let i=0;i<s.length;i++) h = (h*31 + s.charCodeAt(i)) | 0; return Math.abs(h); }
  function lookFrom(a){
    a = a || {};
    return { skin:a.skin||'#f0b98d', shirt:a.shirt||'#4dabf7', pants:a.pants||'#2a3350', accessories:a.accessories||[], face:a.face||null, customSkin:a.customSkin||null };
  }
  function livePeer(key){
    if(!connected() || !key) return null;
    for(const p of Object.values(Net.peers || {})) if(p && p.ck === key) return p;
    return null;
  }
  function onlinePeople(){
    const m = new Map();
    if(!connected()) return m;
    for(const p of Object.values(Net.peers || {})){ if(p && p.ck && p.ck !== S.me && !m.has(p.ck)) m.set(p.ck, p); }
    return m;
  }
  function contact(key){
    const row = S.rows.get(key) || {};
    const p = livePeer(key);
    return { key, name: (p && p.name) || row.name || 'Player', guest: String(key).indexOf('g:') === 0, online: !!p,
      world: p ? p.world : null, look: p && p.avatar ? p.avatar : (row.face || null) };
  }
  function upsert(c){
    if(!c || !c.key) return null;
    let r = S.rows.get(c.key);
    if(!r){ r = { key:c.key, name:c.name || 'Player', guest:!!c.guest, face:c.face || null, last:null, unread:0, seen:0 }; S.rows.set(c.key, r); }
    if(c.name) r.name = c.name;
    if(c.face) r.face = c.face;
    return r;
  }
  function where(world){ try{ return window.NeoHome && NeoHome.whereLabel ? NeoHome.whereLabel(world) : ''; }catch(e){ return ''; } }
  function joinKey(world){
    if(!world) return null;
    if(world === 'lobby' || world === 'battle') return world;
    if(String(world).indexOf('play:') === 0) return String(world).slice(5);
    return null;
  }
  function avHtml(c, size, cls){
    let img = '';
    if(c.look && window.NeoHome && NeoHome.headshot){ try{ img = NeoHome.headshot(lookFrom(c.look), size); }catch(e){ img = ''; } }
    const letter = esc((String(c.name || '?').trim()[0] || '?').toUpperCase());
    return `<div class="nc-av ${cls||''}" style="--h:${hash(c.key||c.name||'')%360}">${img ? `<img alt="" src="${img}">` : `<span>${letter}</span>`}${c.online ? '<i class="on"></i>' : ''}</div>`;
  }
  // time labels
  const dayKey = (ts)=>{ const d = new Date(ts); return d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate(); };
  const hm = (ts)=> new Date(ts).toLocaleTimeString([], { hour:'numeric', minute:'2-digit' });
  function dayLabel(ts){
    const y = new Date(); y.setDate(y.getDate() - 1);
    if(dayKey(ts) === dayKey(now())) return 'Today';
    if(dayKey(ts) === dayKey(y.getTime())) return 'Yesterday';
    return new Date(ts).toLocaleDateString([], { weekday:'long', month:'short', day:'numeric' });
  }
  function shortWhen(ts){
    if(dayKey(ts) === dayKey(now())) return hm(ts);
    const l = dayLabel(ts); if(l === 'Yesterday') return l;
    if(now() - ts < 6*864e5) return new Date(ts).toLocaleDateString([], { weekday:'short' });
    return new Date(ts).toLocaleDateString([], { month:'short', day:'numeric' });
  }
  function dur(s){
    s = Math.max(0, Math.round(s || 0));
    const h = Math.floor(s/3600), m = Math.floor(s%3600/60), x = s%60;
    return (h ? h+':'+String(m).padStart(2,'0') : m) + ':' + String(x).padStart(2,'0');
  }
  function callText(m){
    const kind = m.video ? 'Video' : 'Voice';
    if(m.missed) return m.from === S.me ? kind+' call · no answer' : 'Missed '+kind.toLowerCase()+' call';
    return kind+' call · '+dur(m.dur);
  }
  function previewHtml(r){
    if((S.typing.get(r.key) || 0) > now()) return '<span class="ty">typing…</span>';
    const m = r.last; if(!m) return '';
    if(m.kind === 'call') return (m.video ? '📹 ' : '📞 ') + esc(callText(m));
    return (m.from === S.me ? 'You: ' : '') + esc(String(m.text || '').replace(/\s+/g, ' ').slice(0, 90));
  }
  let EMOJI_RE = null;
  try{ EMOJI_RE = new RegExp('^(?:\\p{Extended_Pictographic}|\\p{Emoji_Modifier}|\\u200d|\\ufe0f|\\s)+$', 'u'); }catch(e){}
  function bigEmoji(t){
    if(!EMOJI_RE || !t || t.length > 24 || !EMOJI_RE.test(t)) return false;
    try{ return (t.match(/\p{Extended_Pictographic}/gu) || []).length <= 3; }catch(e){ return false; }
  }
  function totalUnread(){ let n = 0; S.rows.forEach(r=>{ if(!S.blocked.has(r.key)) n += r.unread || 0; }); return n; }

  // ------------------------------------------------------------------ the page
  function build(){
    const root = document.getElementById('ncRoot');
    if(!root || S.built) return !!root;
    S.built = true;
    root.className = 'nc';
    root.innerHTML = `
      <aside class="nc-side">
        <div class="nc-brand"><div class="nc-logo">${I.chat}<i>${I.phone}</i></div><div><b>NeoConnect</b><small>Chat &amp; call anyone on Neoblox</small></div></div>
        <div class="nc-guest" id="ncGuest" hidden><span>👋 Guest chats vanish when you leave.</span><button id="ncLogin">Log in</button></div>
        <label class="nc-search"><span class="ic">${I.search}</span><input id="ncSearch" type="text" placeholder="Search or start a new chat" autocomplete="off" maxlength="40"></label>
        <div class="nc-tabs"><button data-nctab="chats" class="on">Chats <em id="ncChatsN"></em></button><button data-nctab="online">Online <em id="ncOnlineN"></em></button></div>
        <div class="nc-list" id="ncList"></div>
      </aside>
      <section class="nc-main">
        <div class="nc-welcome" id="ncWelcome">
          <div class="art"><div class="b1">hey! 👋</div><div class="b2">wanna play? 🎮</div><div class="ph">${I.phone}</div></div>
          <h2>NeoConnect</h2>
          <p>Message anyone on Neoblox, and jump on a voice or video call — it rings them wherever they are, even mid-game.</p>
          <div class="pts"><div><span>💬</span>Pick a chat, or someone from <b>&nbsp;Online</b></div><div><span>📞</span>Tap the phone or camera to call</div><div><span>🔎</span>Search a username to message them, even offline</div></div>
        </div>
        <div class="nc-conv" id="ncConv" hidden>
          <header class="nc-chead">
            <button class="nc-back" id="ncBack" aria-label="Back">${I.back}</button>
            <div id="ncCAv"></div>
            <div class="who"><b><span id="ncCName"></span><span class="nc-tag" id="ncCTag" hidden>guest</span></b><small id="ncCStatus"></small></div>
            <div class="nc-acts">
              <button class="call" id="ncVoice" title="Voice call" aria-label="Voice call">${I.phone}</button>
              <button class="call" id="ncVideo" title="Video call" aria-label="Video call">${I.video}</button>
              <button id="ncMore" title="More" aria-label="More">${I.more}</button>
            </div>
          </header>
          <div class="nc-note" id="ncNote" hidden></div>
          <div class="nc-msgs" id="ncMsgs"></div>
          <footer class="nc-compose">
            <button class="emo" id="ncEmojiBtn" aria-label="Emoji">😊</button>
            <div class="nc-emoji" id="ncEmoji" hidden>${EMOJI.map(e=>`<button type="button">${e}</button>`).join('')}</div>
            <textarea id="ncInput" rows="1" maxlength="1000" placeholder="Message"></textarea>
            <button class="nc-send" id="ncSend" aria-label="Send" disabled>${I.send}</button>
          </footer>
        </div>
      </section>`;
    // keep typing in here from moving your character / triggering game keys
    root.querySelectorAll('input,textarea').forEach(el=> ['keydown','keyup','keypress'].forEach(ev=> el.addEventListener(ev, e=> e.stopPropagation())));
    $('#ncLogin').addEventListener('click', ()=>{ if(window.NeoHome && NeoHome.openLogin) NeoHome.openLogin('login', 'Log in to keep your chats'); });
    const search = $('#ncSearch');
    search.addEventListener('input', ()=>{
      S.q = search.value.trim();
      clearTimeout(S.lookupT);
      if(/^[a-zA-Z0-9_]{3,20}$/.test(S.q) && connected()) S.lookupT = setTimeout(()=> netSend({ t:'nc_lookup', name:S.q }), 350);
      renderList();
    });
    root.querySelectorAll('[data-nctab]').forEach(b=> b.addEventListener('click', ()=>{ S.tab = b.dataset.nctab; renderList(); }));
    $('#ncList').addEventListener('click', (e)=>{
      const cb = e.target.closest('[data-call]');
      if(cb){ e.stopPropagation(); startCall(cb.dataset.call, cb.dataset.video === '1'); return; }
      const tb = e.target.closest('[data-tab-go]');
      if(tb){ S.tab = tb.dataset.tabGo; renderList(); return; }
      const r = e.target.closest('[data-open]');
      if(r) open(r.dataset.open);
    });
    $('#ncBack').addEventListener('click', ()=>{ S.active = null; root.classList.remove('in-conv'); render(); });
    $('#ncVoice').addEventListener('click', ()=> S.active && startCall(S.active, false));
    $('#ncVideo').addEventListener('click', ()=> S.active && startCall(S.active, true));
    $('#ncMore').addEventListener('click', (e)=>{ e.stopPropagation(); toggleMenu(); });
    const inp = $('#ncInput');
    inp.addEventListener('input', ()=>{
      autosize(inp);
      $('#ncSend').disabled = !inp.value.trim() || inp.disabled;
      if(S.active && inp.value.trim() && now() - S.lastTypingSent > 2500 && connected()){ S.lastTypingSent = now(); netSend({ t:'nc_typing', to:S.active }); }
    });
    inp.addEventListener('keydown', (e)=>{
      if(e.key === 'Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); sendText(); }
    });
    $('#ncSend').addEventListener('click', sendText);
    $('#ncEmojiBtn').addEventListener('click', (e)=>{ e.stopPropagation(); const p = $('#ncEmoji'); p.hidden = !p.hidden; });
    $('#ncEmoji').addEventListener('click', (e)=>{
      const b = e.target.closest('button'); if(!b) return;
      const s = inp.selectionStart ?? inp.value.length, en = inp.selectionEnd ?? inp.value.length;
      inp.value = inp.value.slice(0, s) + b.textContent + inp.value.slice(en);
      inp.focus(); inp.selectionStart = inp.selectionEnd = s + b.textContent.length;
      inp.dispatchEvent(new Event('input'));
    });
    document.addEventListener('click', (e)=>{
      const p = $('#ncEmoji'); if(p && !p.hidden && !p.contains(e.target) && e.target.id !== 'ncEmojiBtn') p.hidden = true;
      const m = $('#ncMenuPop'); if(m && !m.contains(e.target)) m.remove();
    });
    $('#ncMsgs').addEventListener('click', (e)=>{
      const chip = e.target.closest('[data-callback]');
      if(chip && S.active) startCall(S.active, chip.dataset.callback === '1');
      const nb = e.target.closest('[data-unblock]');
      if(nb) netSend({ t:'nc_block', with:S.active, on:false });
    });
    $('#ncNote').addEventListener('click', (e)=>{
      const b = e.target.closest('button'); if(!b) return;
      if(b.dataset.act === 'unblock') netSend({ t:'nc_block', with:S.active, on:false });
      if(b.dataset.act === 'login' && window.NeoHome) NeoHome.openLogin('login', 'Log in to keep your chats');
    });
    return true;
  }
  function autosize(el){ el.style.height = 'auto'; el.style.height = Math.min(132, el.scrollHeight + 2) + 'px'; }
  function toggleMenu(){
    const ex = $('#ncMenuPop'); if(ex){ ex.remove(); return; }
    if(!S.active) return;
    const c = contact(S.active), blocked = S.blocked.has(S.active), jk = c.online && joinKey(c.world);
    const m = document.createElement('div');
    m.className = 'nc-menu'; m.id = 'ncMenuPop';
    m.innerHTML = (jk ? `<button data-act="join">🎮 Join ${esc(c.name)}'s game</button>` : '') +
      `<button data-act="block" class="${blocked ? '' : 'bad'}">${blocked ? '✅ Unblock' : '🚫 Block'} ${esc(c.name)}</button>`;
    $('.nc-conv').appendChild(m);
    m.addEventListener('click', (e)=>{
      const b = e.target.closest('button'); if(!b) return;
      m.remove();
      if(b.dataset.act === 'join' && window.NeoHome && NeoHome.openGame) NeoHome.openGame(jk);
      if(b.dataset.act === 'block') netSend({ t:'nc_block', with:S.active, on:!blocked });
    });
  }

  function rowHtml(r){
    const c = contact(r.key);
    const unread = S.blocked.has(r.key) ? 0 : (r.unread || 0);
    const miss = r.last && r.last.kind === 'call' && r.last.missed && r.last.from !== S.me;
    return `<div class="nc-row${S.active === r.key ? ' on' : ''}${unread ? ' unread' : ''}" role="button" tabindex="0" data-open="${esc(r.key)}">
      ${avHtml(c, 96)}
      <div class="tx"><div class="l1"><b>${esc(c.name)}</b>${r.last ? `<time>${esc(shortWhen(r.last.ts))}</time>` : ''}</div>
      <div class="l2"><span class="pv${miss ? ' miss' : ''}">${previewHtml(r)}</span>${unread ? `<em>${unread > 99 ? '99+' : unread}</em>` : ''}</div></div></div>`;
  }
  function personHtml(key, p){
    const c = contact(key);
    return `<div class="nc-row${S.active === key ? ' on' : ''}" role="button" tabindex="0" data-open="${esc(key)}">
      ${avHtml(c, 96)}
      <div class="tx"><div class="l1"><b>${esc(c.name)}</b>${c.guest ? '<span class="nc-tag">guest</span>' : ''}</div><div class="l2"><span class="pv">${esc(c.online ? (where(c.world) || 'Online') : 'Offline')}</span></div></div>
      ${c.online ? `<div class="qa"><button data-call="${esc(key)}" data-video="0" title="Voice call" aria-label="Voice call">${I.phone}</button><button data-call="${esc(key)}" data-video="1" title="Video call" aria-label="Video call">${I.video}</button></div>` : ''}</div>`;
  }
  function renderList(){
    const box = $('#ncList'); if(!box) return;
    const q = S.q.toLowerCase();
    const people = onlinePeople();
    const unread = totalUnread();
    const cn = $('#ncChatsN'); cn.textContent = unread ? (unread > 99 ? '99+' : unread) : ''; cn.classList.toggle('hot', !!unread);
    $('#ncOnlineN').textContent = people.size || '';
    document.querySelectorAll('[data-nctab]').forEach(b=> b.classList.toggle('on', b.dataset.nctab === S.tab));
    $('#ncGuest').hidden = !!(typeof Session !== 'undefined' && Session.user) || !connected();
    let html = '';
    if(!connected()){
      html = '<div class="nc-empty"><span class="big">📡</span>You\'re offline right now.<br>NeoConnect works when the Neoblox server is connected.</div>';
      box.innerHTML = html; return;
    }
    const shown = new Set();
    if(S.tab === 'chats'){
      const rows = [...S.rows.values()].filter(r=> r.last && (!q || String(contact(r.key).name).toLowerCase().indexOf(q) >= 0));
      rows.sort((a, b)=> b.last.ts - a.last.ts);
      rows.forEach(r=> shown.add(r.key));
      html += rows.map(rowHtml).join('');
      if(q){
        const more = [...people].filter(([k, p])=> !shown.has(k) && String(p.name||'').toLowerCase().indexOf(q) >= 0);
        if(more.length){ html += '<div class="nc-sec">Online</div>' + more.map(([k])=>{ shown.add(k); return personHtml(k); }).join(''); }
      } else if(!rows.length){
        html += `<div class="nc-empty"><span class="big">💬</span>No chats yet.<br>Say hi to someone who's online!<br><button data-tab-go="online">See who's online${people.size ? ' ('+people.size+')' : ''}</button></div>`;
      }
    } else {
      const list = [...people].filter(([, p])=> !q || String(p.name||'').toLowerCase().indexOf(q) >= 0)
        .sort((a, b)=> String(a[1].name||'').localeCompare(String(b[1].name||'')));
      list.forEach(([k])=> shown.add(k));
      html += list.map(([k])=> personHtml(k)).join('') ||
        (q ? '' : '<div class="nc-empty"><span class="big">🌙</span>Nobody else is online right now.<br>Search a username to message them anyway.</div>');
    }
    const lk = S.lookup;
    if(q && lk && lk.name.toLowerCase() === q.toLowerCase()){
      if(lk.contact && !shown.has(lk.contact.key)){ upsert(lk.contact); html += '<div class="nc-sec">People</div>' + personHtml(lk.contact.key); shown.add(lk.contact.key); }
    }
    if(q && !shown.size) html += `<div class="nc-empty">No one called “${esc(S.q)}”${/^[a-zA-Z0-9_]{3,20}$/.test(S.q) && !(lk && lk.name.toLowerCase() === q) ? '… searching' : ''}.</div>`;
    box.innerHTML = html;
  }

  function statusLine(c){
    if((S.typing.get(c.key) || 0) > now()) return { t:'typing…', live:true };
    if(S.blocked.has(c.key)) return { t:'Blocked' };
    if(c.online){ const w = where(c.world); return { t: 'Online' + (w ? ' · ' + w : ''), live:true }; }
    if(c.guest) return { t:'Left Neoblox' };
    return { t:'Offline' };
  }
  function renderConv(){
    if(!$('#ncConv')) return;
    const key = S.active;
    $('#ncWelcome').hidden = !!key;
    $('#ncConv').hidden = !key;
    $('#ncRoot').classList.toggle('in-conv', !!key);
    if(!key) return;
    const c = contact(key);
    const avKey = key + '|' + JSON.stringify(c.look || null) + '|' + c.online;
    if($('#ncCAv').dataset.k !== avKey){ $('#ncCAv').innerHTML = avHtml(c, 96, 'sm'); $('#ncCAv').dataset.k = avKey; }
    $('#ncCName').textContent = c.name;
    $('#ncCTag').hidden = !c.guest;
    const st = statusLine(c), sEl = $('#ncCStatus');
    sEl.textContent = st.t; sEl.classList.toggle('live', !!st.live); sEl.classList.toggle('nc-ty', st.t === 'typing…');
    const blocked = S.blocked.has(key), gone = S.gone.has(key) || (c.guest && !c.online);
    const canCall = connected() && c.online && !blocked && !C.st;
    $('#ncVoice').disabled = !canCall; $('#ncVideo').disabled = !canCall;
    const note = $('#ncNote');
    let nh = '';
    if(!connected()) nh = '📡 You\'re offline — messages send when you\'re back.';
    else if(blocked) nh = `🚫 You blocked ${esc(c.name)}. They can't message or call you. <button data-act="unblock">Unblock</button>`;
    else if(gone) nh = `👋 ${esc(c.name)} left — guest chats end when they leave.`;
    else if(!c.online && S.msgs.has(key)) nh = `🌙 ${esc(c.name)} is offline — they'll get your messages next time they're on.`;
    else if(typeof Session !== 'undefined' && !Session.user) nh = '👋 You\'re a guest — this chat disappears when you leave. <button data-act="login">Log in</button>';
    note.innerHTML = nh; note.hidden = !nh;
    const inp = $('#ncInput');
    const can = connected() && !blocked && !gone;
    inp.disabled = !can;
    inp.placeholder = !connected() ? 'You\'re offline' : blocked ? 'You blocked them' : gone ? 'This chat has ended' : 'Message ' + c.name;
    $('#ncSend').disabled = !can || !inp.value.trim();
    if(S.msgsDirty || S.renderedKey !== key) renderMsgs(key);
  }
  function renderMsgs(key, forceBottom){
    const box = $('#ncMsgs'); if(!box) return;
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
    const list = S.msgs.get(key);
    if(!list){ box.innerHTML = '<div class="nc-loading"><i></i><i></i><i></i></div>'; S.renderedKey = null; return; }
    const c = contact(key);
    const seen = S.seen.get(key) || 0;
    let html = `<div class="nc-start">${avHtml(c, 168, 'lg')}<b>${esc(c.name)}</b>${list.length ? 'This is your chat with ' + esc(c.name) + '.' : 'Say hi to ' + esc(c.name) + '! 👋'}</div>`;
    let prevDay = null;
    list.forEach((m, i)=>{
      const d = dayKey(m.ts);
      if(d !== prevDay){ html += `<div class="nc-day"><span>${esc(dayLabel(m.ts))}</span></div>`; prevDay = d; }
      if(m.kind === 'call'){
        const miss = m.missed && m.from !== S.me;
        html += `<div class="nc-callchip${miss ? ' miss' : ''}" data-callback="${m.video ? 1 : 0}" title="Call back"><span class="ci">${miss ? I.missed : (m.video ? I.video : I.phone)}</span><div>${esc(callText(m))}<small>${esc(hm(m.ts))} · tap to call back</small></div></div>`;
        return;
      }
      const mine = m.from === S.me;
      const prev = list[i-1], next = list[i+1];
      const joins = (a, b)=> a && b && a.kind !== 'call' && b.kind !== 'call' && a.from === b.from && Math.abs(b.ts - a.ts) < 5*60e3 && dayKey(a.ts) === dayKey(b.ts);
      const first = !joins(prev, m), last = !joins(m, next);
      let tick = '';
      if(mine) tick = m.failed ? '<i class="tk fail" title="Not sent">!</i>' : m.pending ? '<i class="tk wait"></i>' : (m.ts <= seen ? `<i class="tk seen" title="Seen">${I.check2}</i>` : `<i class="tk" title="Sent">${I.check}</i>`);
      const big = bigEmoji(m.text);
      html += `<div class="nc-b ${mine ? 'me' : 'them'}${first ? ' first' : ''}${last ? ' last' : ''}${big ? ' big' : ''}${m.failed ? ' failed' : ''}"><div class="bb">${esc(m.text).replace(/\n/g, '<br>')}<span class="mt">${esc(hm(m.ts))}${tick}</span></div></div>`;
    });
    if((S.typing.get(key) || 0) > now()) html += '<div class="nc-b them first last typing"><div class="bb"><i></i><i></i><i></i></div></div>';
    box.innerHTML = html;
    if(forceBottom || nearBottom || S.renderedKey !== key) box.scrollTop = box.scrollHeight;
    S.renderedKey = key; S.msgsDirty = false;
  }
  function badges(){
    const n = totalUnread(), t = n > 99 ? '99+' : String(n);
    ['ncPill', 'ncTopPill', 'ncBottomPill'].forEach(id=>{ const el = document.getElementById(id); if(el){ el.hidden = !n; el.textContent = t; } });
  }
  function render(){
    if(!build()) return;
    renderList(); renderConv(); badges();
    if(S.active && viewing(S.active)){
      const r = S.rows.get(S.active);
      if(r && r.unread){ r.unread = 0; netSend({ t:'nc_read', with:S.active }); badges(); renderList(); }
    }
  }
  NC.render = render;

  function open(key){
    if(!key || key === S.me) return;
    build();
    if(S.active !== key){ const inp = $('#ncInput'); if(inp){ inp.value = ''; autosize(inp); } }
    S.active = key; S.msgsDirty = true;
    const r = S.rows.get(key); if(r) r.unread = 0;
    if(connected()) netSend({ t:'nc_open', with:key });
    render();
    if(!(window.matchMedia && matchMedia('(pointer: coarse)').matches)) setTimeout(()=>{ const i = $('#ncInput'); if(i && !i.disabled) i.focus(); }, 40);
  }
  // open a chat from anywhere: the home switches to NeoConnect
  NC.openChat = function(key, c){
    if(c) upsert(c);
    if(window.NeoHome && NeoHome.go && homeVisible()) NeoHome.go('connect');
    open(key);
  };
  NC.call = (key, video)=> startCall(key, !!video);
  NC.inCall = ()=> !!C.st;   // the home music (rbx/music.js) fades out during calls

  function sendText(){
    const inp = $('#ncInput');
    const text = inp.value.trim();
    if(!text || !S.active || inp.disabled) return;
    queueSend(S.active, text);
    inp.value = ''; autosize(inp); $('#ncSend').disabled = true;
    $('#ncEmoji').hidden = true;
    S.msgsDirty = true; renderMsgs(S.active, true);
  }
  function queueSend(key, text){
    if(!connected()){ toast('You\'re offline'); return; }
    const ref = rid();
    const m = { id:ref, ref, from:S.me, text:text.slice(0, 1000), ts:now(), pending:true };
    if(S.msgs.has(key)) S.msgs.get(key).push(m);
    netSend({ t:'nc_send', to:key, text:m.text, ref });
    setTimeout(()=>{ if(m.pending){ m.pending = false; m.failed = true; if(S.active === key){ S.msgsDirty = true; renderConv(); } } }, 12000);
  }

  // ------------------------------------------------------------------ messages from the server
  function onNet(m){
    switch(m.t){
      case 'nc_inbox': {
        if(S.me !== m.me){
          // a different you (just logged in or out): start fresh
          S.rows.clear(); S.msgs.clear(); S.seen.clear(); S.gone.clear(); S.typing.clear();
          S.active = null; S.renderedKey = null;
        }
        S.me = m.me;
        S.blocked = new Set(m.blocked || []);
        (m.list || []).forEach(x=>{ const r = upsert(x); r.last = x.last; r.unread = x.unread || 0; r.seen = x.seen || 0; S.seen.set(x.key, x.seen || 0); });
        if(S.active) netSend({ t:'nc_open', with:S.active }); // catch up on anything missed while offline
        render();
        break;
      }
      case 'nc_history': {
        const key = m.with;
        if(m.gone){ S.gone.add(key); if(!S.msgs.has(key)) S.msgs.set(key, []); }
        else {
          upsert(m.contact);
          const pend = (S.msgs.get(key) || []).filter(x=> x.pending || x.failed);
          S.msgs.set(key, (m.msgs || []).concat(pend));
          S.seen.set(key, m.seen || 0);
          if(m.blocked) S.blocked.add(key);
        }
        if(S.active === key){ S.msgsDirty = true; render(); }
        break;
      }
      case 'nc_msg': {
        const key = m.with, msg = m.msg;
        const r = upsert(m.contact || { key });
        r.last = msg;
        const arr = S.msgs.get(key);
        if(arr){
          const i = m.ref ? arr.findIndex(x=> x.ref === m.ref) : -1;
          if(i >= 0) arr[i] = msg;
          else if(!arr.some(x=> x.id === msg.id)) arr.push(msg);
        }
        const incoming = msg.from !== S.me;
        if(incoming){
          S.typing.delete(key);
          if(viewing(key)) netSend({ t:'nc_read', with:key });
          else { r.unread = (r.unread || 0) + 1; if(msg.kind !== 'call') notify(key, msg); }
        }
        if(S.active === key) S.msgsDirty = true;
        if(S.built){ renderList(); if(S.active === key) renderConv(); }
        badges();
        break;
      }
      case 'nc_error': {
        const arr = S.msgs.get(m.with);
        const x = arr && arr.find(y=> y.ref === m.ref);
        if(x){ x.pending = false; x.failed = true; if(S.active === m.with){ S.msgsDirty = true; renderConv(); } }
        const why = { blocked:'You can\'t message this person.', you_blocked:'Unblock them to send messages.', slow:'Slow down a little! ⏳', not_found:'They\'re not here anymore.' }[m.reason];
        if(why) toast(why);
        break;
      }
      case 'nc_seen': {
        S.seen.set(m.with, m.ts);
        const r = S.rows.get(m.with); if(r) r.seen = m.ts;
        if(S.active === m.with){ S.msgsDirty = true; renderConv(); }
        break;
      }
      case 'nc_read': {
        const r = S.rows.get(m.with); if(r){ r.unread = 0; badges(); if(S.built) renderList(); }
        break;
      }
      case 'nc_typing': {
        const key = m.from;
        S.typing.set(key, now() + TYPING_MS);
        if(S.built){ renderList(); if(S.active === key){ S.msgsDirty = true; renderConv(); } }
        setTimeout(()=>{
          if((S.typing.get(key) || 0) <= now()){ S.typing.delete(key); if(S.built){ renderList(); if(S.active === key){ S.msgsDirty = true; renderConv(); } } }
        }, TYPING_MS + 60);
        break;
      }
      case 'nc_lookup': {
        S.lookup = { name:m.name, contact:m.contact };
        if(m.contact) upsert(m.contact);
        if(S.built) renderList();
        break;
      }
      case 'nc_blocked': {
        if(m.on) S.blocked.add(m.with); else S.blocked.delete(m.with);
        const c = contact(m.with);
        toast(m.on ? '🚫 Blocked ' + c.name : '✅ Unblocked ' + c.name);
        if(m.on && C.st && C.st.key === m.with) finish(C.st, 'ended');
        render();
        break;
      }
      case 'nc_calling': case 'nc_ring': case 'nc_answered': case 'nc_call_end': case 'nc_sig':
        onCallNet(m);
        break;
    }
  }

  // ------------------------------------------------------------------ pop-ups for new messages
  function notify(key, msg){
    tone('pop');
    let box = document.getElementById('ncToasts');
    if(!box){ box = document.createElement('div'); box.id = 'ncToasts'; box.className = 'nc-toasts'; document.body.appendChild(box); }
    const c = contact(key);
    let el = box.querySelector('[data-key="' + CSS.escape(key) + '"]');
    const text = esc(String(msg.text || '').slice(0, 160));
    if(el){ el.querySelector('.tx > span').innerHTML = text; el._bump(); return; }
    el = document.createElement('div');
    el.className = 'nc-toast'; el.dataset.key = key;
    el.innerHTML = `${avHtml(c, 96)}<div class="tx"><b>${esc(c.name)} <small>NeoConnect</small></b><span>${text}</span>
      <form hidden><input type="text" maxlength="1000" placeholder="Reply to ${esc(c.name)}…"><button type="submit" aria-label="Send">${I.send}</button></form></div><button class="x" aria-label="Close">✕</button>`;
    let t = 0, keep = false;
    const close = ()=>{ el.classList.add('out'); setTimeout(()=> el.remove(), 260); };
    el._bump = ()=>{ clearTimeout(t); if(!keep) t = setTimeout(close, 7000); };
    el.addEventListener('mouseenter', ()=> clearTimeout(t));
    el.addEventListener('mouseleave', ()=> el._bump());
    el.querySelector('.x').addEventListener('click', (e)=>{ e.stopPropagation(); close(); });
    const form = el.querySelector('form'), input = form.querySelector('input');
    ['keydown','keyup','keypress'].forEach(ev=> input.addEventListener(ev, e=> e.stopPropagation()));
    form.addEventListener('click', e=> e.stopPropagation());
    form.addEventListener('submit', (e)=>{
      e.preventDefault();
      const v = input.value.trim(); if(!v) return;
      queueSend(key, v); input.value = '';
      toast('Sent to ' + c.name + ' ✓'); close();
    });
    el.addEventListener('click', ()=>{
      if(homeVisible()){ close(); NC.openChat(key); return; }
      // in a game: reply right here instead of leaving it
      keep = true; clearTimeout(t);
      form.hidden = false;
      try{ if(document.pointerLockElement) document.exitPointerLock(); }catch(e){}
      input.focus();
    });
    box.prepend(el);
    while(box.children.length > 3) box.lastChild.remove();
    el._bump();
  }

  // ------------------------------------------------------------------ calls
  const C = { st:null, ac:null, toneT:null, ice:null, tickT:null, lvlT:null };
  const VIDEO = { facingMode:'user', width:{ ideal:960 }, height:{ ideal:540 }, frameRate:{ ideal:30, max:30 } };
  const AUDIO = { echoCancellation:true, noiseSuppression:true, autoGainControl:true };
  async function iceServers(){
    if(C.ice) return C.ice;
    try{
      const r = await fetch((typeof netHttpBase === 'function' ? netHttpBase() : '') + '/api/ice');
      const d = await r.json();
      if(d && Array.isArray(d.iceServers) && d.iceServers.length) return (C.ice = d.iceServers);
    }catch(e){}
    return (C.ice = (typeof ICE_SERVERS !== 'undefined' ? ICE_SERVERS : [{ urls:'stun:stun.l.google.com:19302' }]));
  }
  async function getMedia(video){
    const md = navigator.mediaDevices;
    const empty = ()=> (typeof MediaStream !== 'undefined' ? new MediaStream() : null);
    if(!md || !md.getUserMedia) return { stream: empty(), note:'none' };
    if(video){ try{ return { stream: await md.getUserMedia({ audio:AUDIO, video:VIDEO }) }; }catch(e){} }
    try{ return { stream: await md.getUserMedia({ audio:AUDIO }), note: video ? 'nocam' : null }; }catch(e){}
    if(video){ try{ return { stream: await md.getUserMedia({ video:VIDEO }), note:'nomic' }; }catch(e){} }
    return { stream: empty(), note:'none' };
  }
  function mediaNote(n){
    if(n === 'nocam') toast('📷 No camera — using voice only');
    else if(n === 'nomic') toast('🎙️ No microphone — they won\'t hear you');
    else if(n === 'none') toast('🎙️ Allow your microphone so they can hear you');
  }
  const stopStream = (s)=>{ if(s) s.getTracks().forEach(t=>{ try{ t.stop(); }catch(e){} }); };
  const sig = (st, data)=>{ if(st.id) netSend({ t:'nc_sig', id:st.id, data }); };
  const chain = (st, fn)=>{ st.chain = (st.chain || Promise.resolve()).then(()=> C.st === st && st.phase !== 'ended' ? fn() : null).catch(e=> console.warn('NeoConnect call', e)); };

  async function startCall(key, video){
    if(C.st){ toast('You\'re already in a call'); C.st.min = false; showCall(); return; }
    if(!connected()){ toast('You\'re offline'); return; }
    const c = contact(key);
    if(!c.online){ toast(c.name + ' is offline right now'); return; }
    if(S.blocked.has(key)){ toast('Unblock ' + c.name + ' to call them'); return; }
    audio();
    const st = C.st = { key, c, video, role:'caller', phase:'starting', ref:rid(), id:null, mic:true, cam:false, remoteCam:false, remoteMic:true, iceQ:[], min:false };
    showCall();
    const { stream, note } = await getMedia(video);
    if(C.st !== st || st.phase === 'ended'){ stopStream(stream); return; }
    st.local = stream; st.cam = !!(stream && stream.getVideoTracks().length); mediaNote(note);
    attachSelf();
    st.phase = 'calling';
    netSend({ t:'nc_call', to:key, video, ref:st.ref });
    showCall();
    if(S.built) renderConv();
  }
  async function accept(){
    const st = C.st; if(!st || st.phase !== 'incoming') return;
    tone(null); audio();
    st.phase = 'connecting'; showCall();
    const { stream, note } = await getMedia(st.video);
    if(C.st !== st || st.phase === 'ended'){ stopStream(stream); return; }
    st.local = stream; st.cam = !!(stream && stream.getVideoTracks().length); mediaNote(note);
    attachSelf();
    const ice = await iceServers();
    if(C.st !== st || st.phase === 'ended') return;
    st.pc = makePC(st, ice);
    netSend({ t:'nc_answer', id:st.id });
    armConnectTimeout(st);
  }
  function hangup(){
    const st = C.st; if(!st || st.phase === 'ended') return;
    if(st.id) netSend({ t: st.phase === 'incoming' ? 'nc_decline' : 'nc_hangup', id:st.id });
    finish(st, st.phase === 'incoming' ? 'declined_me' : st.role === 'caller' && !st.t0 ? 'cancelled_me' : 'ended');
  }
  function armConnectTimeout(st){
    clearTimeout(st.connT);
    st.connT = setTimeout(()=>{ if(C.st === st && st.phase !== 'live'){ if(st.id) netSend({ t:'nc_hangup', id:st.id }); finish(st, 'failed'); } }, 25000);
  }
  function makePC(st, ice){
    const pc = new RTCPeerConnection({ iceServers: ice });
    pc.onicecandidate = (e)=>{ if(e.candidate) sig(st, { candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate }); };
    pc.ontrack = (e)=>{
      if(C.st !== st) return;
      const t = e.track;
      if(t.kind === 'audio'){
        st.rAudio = t;
        const a = $('#nccAudio'); a.srcObject = new MediaStream([t]); a.play().catch(()=>{});
        watchLevel(st, t);
      } else {
        st.rVideo = new MediaStream([t]);
        ['#nccRemote', '#nccMiniVideo'].forEach(q=>{ const v = $(q); v.srcObject = st.rVideo; v.play().catch(()=>{}); });
      }
      showCall();
    };
    const onState = ()=>{
      if(C.st !== st) return;
      const s = pc.connectionState || pc.iceConnectionState;
      if(s === 'connected' || s === 'completed'){
        st.weak = false;
        if(st.phase !== 'live'){
          st.phase = 'live'; st.t0 = st.t0 || now(); clearTimeout(st.connT); tone('connect');
          if(!st.video && !homeVisible()) st.min = true; // voice call during a game: keep playing
          clearInterval(C.tickT); C.tickT = setInterval(()=>{ if(C.st === st && st.phase === 'live') showCall(); }, 1000);
        }
        showCall();
      } else if(s === 'disconnected'){ st.weak = true; showCall(); }
      else if(s === 'failed'){ if(st.id) netSend({ t:'nc_hangup', id:st.id }); finish(st, 'failed'); }
    };
    pc.onconnectionstatechange = onState;
    pc.oniceconnectionstatechange = onState;
    return pc;
  }
  async function handleSig(st, data){
    const pc = st.pc; if(!pc) return;
    if(data.sdp){
      await pc.setRemoteDescription(data.sdp);
      if(data.sdp.type === 'offer'){
        // answer on the same two lines the caller opened (sound + camera), sending ours on them
        const a = st.local && st.local.getAudioTracks()[0], v = st.local && st.local.getVideoTracks()[0];
        const trs = pc.getTransceivers();
        st.aT = trs.find(t=> t.receiver && t.receiver.track && t.receiver.track.kind === 'audio');
        st.vT = trs.find(t=> t.receiver && t.receiver.track && t.receiver.track.kind === 'video');
        if(st.aT){ st.aT.direction = 'sendrecv'; if(a) await st.aT.sender.replaceTrack(a); }
        if(st.vT){ st.vT.direction = 'sendrecv'; if(v) await st.vT.sender.replaceTrack(v); }
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        sig(st, { sdp:{ type:pc.localDescription.type, sdp:pc.localDescription.sdp } });
        sig(st, { st:{ mic:st.mic, cam:st.cam } });
      }
      for(const cand of st.iceQ.splice(0)){ try{ await pc.addIceCandidate(cand); }catch(e){} }
    } else if(data.candidate){
      if(pc.remoteDescription){ try{ await pc.addIceCandidate(data.candidate); }catch(e){} }
      else st.iceQ.push(data.candidate);
    } else if(data.st){
      st.remoteMic = data.st.mic !== false; st.remoteCam = !!data.st.cam;
      showCall();
    }
  }
  function onCallNet(m){
    const st = C.st;
    if(m.t === 'nc_ring'){
      if(st){ netSend({ t:'nc_decline', id:m.id }); return; }
      upsert(m.contact);
      const c = Object.assign(contact(m.with), m.contact && !livePeer(m.with) ? { name:m.contact.name, look:m.contact.face } : {});
      C.st = { id:m.id, key:m.with, c, video:!!m.video, role:'callee', phase:'incoming', mic:true, cam:false, remoteCam:!!m.video, remoteMic:true, iceQ:[], min:false };
      try{ if(document.pointerLockElement) document.exitPointerLock(); }catch(e){}
      showCall(); tone('ring');
      if(S.built) renderConv();
      return;
    }
    if(!st) { if(m.t === 'nc_calling' && m.id) netSend({ t:'nc_hangup', id:m.id }); return; }
    if(m.t === 'nc_calling'){
      if(st.ref === m.ref && !st.id){ st.id = m.id; st.phase = 'ringing'; tone('ringback'); showCall(); }
      else if(m.id && m.id !== st.id) netSend({ t:'nc_hangup', id:m.id }); // a call we already gave up on
    } else if(m.t === 'nc_answered'){
      if(st.id !== m.id) return;
      tone(null); st.phase = 'connecting'; showCall(); armConnectTimeout(st);
      chain(st, async ()=>{
        const ice = await iceServers();
        if(C.st !== st || st.phase === 'ended') return;
        st.pc = makePC(st, ice);
        const a = st.local && st.local.getAudioTracks()[0], v = st.local && st.local.getVideoTracks()[0];
        const opts = st.local ? { direction:'sendrecv', streams:[st.local] } : { direction:'sendrecv' };
        st.aT = st.pc.addTransceiver(a || 'audio', opts);
        st.vT = st.pc.addTransceiver(v || 'video', opts); // always open a camera line, so either of you can turn one on later
        const offer = await st.pc.createOffer();
        await st.pc.setLocalDescription(offer);
        sig(st, { sdp:{ type:st.pc.localDescription.type, sdp:st.pc.localDescription.sdp } });
        sig(st, { st:{ mic:st.mic, cam:st.cam } });
      });
    } else if(m.t === 'nc_sig'){
      if(st.id !== m.id || !m.data) return;
      chain(st, ()=> handleSig(st, m.data));
    } else if(m.t === 'nc_call_end'){
      if((m.id && st.id === m.id) || (!m.id && m.ref && st.ref === m.ref)) finish(st, m.reason);
    }
  }
  function reasonText(r, caller){
    switch(r){
      case 'declined': return caller ? 'Declined' : 'Call declined';
      case 'declined_me': return 'Call declined';
      case 'no_answer': return caller ? 'No answer' : 'Missed call';
      case 'cancelled': return caller ? 'Call ended' : 'Missed call';
      case 'cancelled_me': return 'Call cancelled';
      case 'busy': return 'Busy — they\'re on another call';
      case 'offline': return 'They\'re offline';
      case 'blocked': return 'You can\'t call this person';
      case 'not_found': return 'Couldn\'t reach them';
      case 'slow': return 'Too many calls — wait a moment';
      case 'elsewhere': return 'Answered on another device';
      case 'dropped': return 'Call dropped';
      case 'failed': return 'Couldn\'t connect — try again';
      default: return 'Call ended';
    }
  }
  function finish(st, reason){
    if(!st || st.phase === 'ended') return;
    const wasLive = st.phase === 'live';
    tone(null);
    clearTimeout(st.connT); clearInterval(C.tickT); clearInterval(C.lvlT);
    try{ if(st.pc) st.pc.close(); }catch(e){}
    stopStream(st.local);
    ['#nccRemote', '#nccMiniVideo', '#nccSelf', '#nccAudio'].forEach(q=>{ const el = $(q); if(el) el.srcObject = null; });
    if(st.lvl){ try{ st.lvl.src.disconnect(); }catch(e){} }
    st.endText = reasonText(reason, st.role === 'caller') + (wasLive && st.t0 ? ' · ' + dur((now() - st.t0)/1000) : '');
    st.phase = 'ended'; st.min = false;
    if(reason !== 'elsewhere') tone('end');
    showCall();
    setTimeout(()=>{ if(C.st === st){ C.st = null; showCall(); if(S.built) renderConv(); } }, reason === 'elsewhere' ? 300 : 1700);
  }
  function toggleMic(){
    const st = C.st; if(!st || !st.local) return;
    const tr = st.local.getAudioTracks();
    if(!tr.length){ toast('🎙️ No microphone'); return; }
    st.mic = !st.mic; tr.forEach(t=> t.enabled = st.mic);
    sig(st, { st:{ mic:st.mic, cam:st.cam } });
    showCall();
  }
  async function toggleCam(){
    const st = C.st; if(!st || !st.local || st.camBusy) return;
    st.camBusy = true;
    try{
      if(st.cam){
        st.local.getVideoTracks().forEach(t=>{ t.stop(); st.local.removeTrack(t); });
        st.cam = false;
        if(st.vT){ try{ await st.vT.sender.replaceTrack(null); }catch(e){} }
      } else {
        let t = null;
        try{ const s = await navigator.mediaDevices.getUserMedia({ video:VIDEO }); t = s.getVideoTracks()[0]; }catch(e){}
        if(!t){ toast('📷 Camera not available'); return; }
        if(C.st !== st || st.phase === 'ended'){ t.stop(); return; }
        st.local.addTrack(t); st.cam = true;
        if(st.vT){ try{ await st.vT.sender.replaceTrack(t); }catch(e){} }
      }
      attachSelf(); sig(st, { st:{ mic:st.mic, cam:st.cam } }); showCall();
    } finally { st.camBusy = false; }
  }
  function attachSelf(){
    const st = C.st, v = $('#nccSelf'); if(!v || !st) return;
    const vt = st.local && st.local.getVideoTracks()[0];
    v.srcObject = vt ? new MediaStream([vt]) : null;
    if(vt) v.play().catch(()=>{});
  }
  // a green ring around them while they talk
  function watchLevel(st, track){
    const ac = audio(); if(!ac) return;
    try{
      const src = ac.createMediaStreamSource(new MediaStream([track]));
      const an = ac.createAnalyser(); an.fftSize = 512; src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      st.lvl = { src };
      clearInterval(C.lvlT);
      C.lvlT = setInterval(()=>{
        if(C.st !== st){ clearInterval(C.lvlT); return; }
        an.getByteTimeDomainData(buf);
        let s = 0; for(let i=0;i<buf.length;i++){ const x = (buf[i] - 128) / 128; s += x*x; }
        const talk = Math.sqrt(s / buf.length) > 0.035 && st.remoteMic;
        if(talk !== st.talk){ st.talk = talk; document.querySelectorAll('.ncc-av, .mm-av').forEach(el=> el.classList.toggle('talk', talk)); }
      }, 120);
    }catch(e){}
  }

  // ---- the call screen ----
  function buildCall(){
    if(document.getElementById('ncCall')) return;
    const w = document.createElement('div');
    w.innerHTML = `
      <div class="ncc" id="ncCall" hidden>
        <div class="ncc-bg" id="nccBg"></div>
        <video class="ncc-remote" id="nccRemote" playsinline autoplay muted></video>
        <video class="ncc-self" id="nccSelf" playsinline autoplay muted></video>
        <div class="ncc-shade"></div>
        <div class="ncc-top"><button class="ncc-ic" id="nccMin" title="Minimise" aria-label="Minimise">${I.down}</button><span class="ncc-e2e"><i>${I.lock}</i>NeoConnect · direct call</span><span style="width:42px"></span></div>
        <div class="ncc-mid">
          <div class="ncc-av" id="nccAv"></div>
          <div class="ncc-name" id="nccName"></div>
          <div class="ncc-status" id="nccStatus"></div>
          <div class="ncc-muted" id="nccMuted" hidden><i>${I.micOff}</i><span></span></div>
        </div>
        <div class="ncc-bar">
          <div class="ncc-in">
            <button class="ncc-btn red" id="nccDecline"><i>${I.hang}</i>Decline</button>
            <button class="ncc-btn green" id="nccAccept"><i id="nccAcceptIc">${I.phone}</i>Accept</button>
          </div>
          <div class="ncc-act">
            <button class="ncc-btn" id="nccMic"><i>${I.mic}</i><span>Mute</span></button>
            <button class="ncc-btn" id="nccCam"><i>${I.video}</i><span>Camera</span></button>
            <button class="ncc-btn red" id="nccEnd"><i>${I.hang}</i>End</button>
          </div>
        </div>
      </div>
      <div class="ncc-mini" id="ncCallMini" hidden>
        <video id="nccMiniVideo" playsinline autoplay muted></video>
        <div class="mm-row"><div class="mm-av" id="nccMiniAv"></div><div class="mm-tx"><b id="nccMiniName"></b><span id="nccMiniStatus"></span></div>
        <button class="mm-b" id="nccMiniMic" aria-label="Mute">${I.mic}</button><button class="mm-b red" id="nccMiniEnd" aria-label="Hang up">${I.hang}</button></div>
      </div>
      <audio id="nccAudio" autoplay playsinline></audio>`;
    while(w.firstElementChild) document.body.appendChild(w.firstElementChild);
    $('#nccAccept').addEventListener('click', accept);
    $('#nccDecline').addEventListener('click', hangup);
    $('#nccEnd').addEventListener('click', hangup);
    $('#nccMiniEnd').addEventListener('click', (e)=>{ e.stopPropagation(); hangup(); });
    $('#nccMic').addEventListener('click', toggleMic);
    $('#nccMiniMic').addEventListener('click', (e)=>{ e.stopPropagation(); toggleMic(); });
    $('#nccCam').addEventListener('click', toggleCam);
    $('#nccMin').addEventListener('click', ()=>{ if(C.st && C.st.phase !== 'incoming'){ C.st.min = true; showCall(); } });
    ['keydown','keyup'].forEach(ev=> $('#ncCall').addEventListener(ev, e=> e.stopPropagation()));
    // the mini bar: drag it anywhere, tap it to open the call again
    const mini = $('#ncCallMini');
    let drag = null;
    mini.addEventListener('pointerdown', (e)=>{
      if(e.target.closest('button')) return;
      const r = mini.getBoundingClientRect();
      drag = { x:e.clientX, y:e.clientY, l:r.left, t:r.top, moved:false };
      try{ mini.setPointerCapture(e.pointerId); }catch(err){}
    });
    mini.addEventListener('pointermove', (e)=>{
      if(!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if(!drag.moved && Math.hypot(dx, dy) < 6) return;
      drag.moved = true;
      const w = mini.offsetWidth, h = mini.offsetHeight;
      mini.style.transform = 'none';
      mini.style.left = Math.max(4, Math.min(innerWidth - w - 4, drag.l + dx)) + 'px';
      mini.style.top = Math.max(4, Math.min(innerHeight - h - 4, drag.t + dy)) + 'px';
    });
    mini.addEventListener('pointerup', ()=>{
      const d = drag; drag = null;
      if(d && !d.moved && C.st){ C.st.min = false; showCall(); }
    });
  }
  function showCall(){
    buildCall();
    const el = $('#ncCall'), mini = $('#ncCallMini'), st = C.st;
    if(!st){ el.hidden = true; mini.hidden = true; document.body.classList.remove('nc-in-call'); return; }
    document.body.classList.add('nc-in-call');
    const c = st.c;
    if(el.dataset.k !== (st.id || st.ref || '') + c.key){
      el.dataset.k = (st.id || st.ref || '') + c.key;
      el.style.setProperty('--h', hash(c.key) % 360);
      const big = avHtml(Object.assign({}, c, { online:false }), 300);
      $('#nccAv').innerHTML = '<b></b><b></b><b></b><span class="lvl"></span>' + big;
      $('#nccMiniAv').innerHTML = avHtml(Object.assign({}, c, { online:false }), 96);
      const img = $('#nccAv img');
      $('#nccBg').style.backgroundImage = img ? 'url("' + img.src + '")' : 'none';
      $('#nccName').textContent = c.name; $('#nccMiniName').textContent = c.name;
      $('#nccAcceptIc').innerHTML = st.video ? I.video : I.phone;
    }
    const vid = !!(st.rVideo && st.remoteCam && (st.phase === 'live' || st.phase === 'connecting'));
    el.dataset.phase = st.phase;
    el.classList.toggle('vid', vid);
    el.classList.toggle('selfcam', !!st.cam && st.phase !== 'ended');
    let status = '';
    switch(st.phase){
      case 'starting': status = 'Starting…'; break;
      case 'calling': status = st.video ? 'Video calling…' : 'Calling…'; break;
      case 'ringing': status = 'Ringing…'; break;
      case 'incoming': status = st.video ? '📹 Incoming video call' : '📞 Incoming voice call'; break;
      case 'connecting': status = 'Connecting…'; break;
      case 'live': status = st.weak ? 'Reconnecting…' : dur((now() - st.t0)/1000); break;
      case 'ended': status = st.endText || 'Call ended'; break;
    }
    $('#nccStatus').textContent = status;
    $('#nccMiniStatus').textContent = status;
    const muted = $('#nccMuted');
    muted.hidden = !(st.phase === 'live' && !st.remoteMic);
    muted.querySelector('span').textContent = c.name + ' is muted';
    const mic = $('#nccMic'); mic.classList.toggle('off', !st.mic); mic.querySelector('i').innerHTML = st.mic ? I.mic : I.micOff; mic.querySelector('span').textContent = st.mic ? 'Mute' : 'Unmute';
    const cam = $('#nccCam'); cam.classList.toggle('off', !st.cam); cam.querySelector('i').innerHTML = st.cam ? I.video : I.videoOff; cam.querySelector('span').textContent = st.cam ? 'Camera' : 'Camera off';
    const mm = $('#nccMiniMic'); mm.classList.toggle('off', !st.mic); mm.innerHTML = st.mic ? I.mic : I.micOff;
    $('#nccMin').style.visibility = st.phase === 'incoming' || st.phase === 'ended' ? 'hidden' : 'visible';
    el.hidden = !!st.min;
    mini.hidden = !st.min;
    mini.classList.toggle('vid', vid);
  }

  // ---- sounds (made on the fly — no audio files) ----
  function audio(){
    if(!C.ac){ const A = window.AudioContext || window.webkitAudioContext; if(!A) return null; try{ C.ac = new A(); }catch(e){ return null; } }
    if(C.ac.state === 'suspended') C.ac.resume().catch(()=>{});
    return C.ac;
  }
  function note(f, t, d, g, type){
    const ac = C.ac; if(!ac) return;
    const o = ac.createOscillator(), v = ac.createGain();
    o.type = type || 'sine'; o.frequency.value = f;
    v.gain.setValueAtTime(0.0001, t);
    v.gain.exponentialRampToValueAtTime(g, t + 0.012);
    v.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(v); v.connect(ac.destination);
    o.start(t); o.stop(t + d + 0.05);
  }
  function tone(kind){
    clearInterval(C.toneT); C.toneT = null;
    if(!kind) return;
    const ac = audio(); if(!ac) return;
    const T = ()=> ac.currentTime + 0.03;
    if(kind === 'ring'){
      const play = ()=>{
        const t = T();
        [659.25, 830.61, 987.77, 1318.51, 987.77, 1318.51].forEach((f, i)=>{ note(f, t + i*0.12, 0.6, 0.14); note(f*2, t + i*0.12, 0.25, 0.025, 'triangle'); });
        try{ if(navigator.vibrate) navigator.vibrate([350, 180, 350]); }catch(e){}
      };
      play(); C.toneT = setInterval(play, 2600);
    } else if(kind === 'ringback'){
      const play = ()=>{ const t = T(); note(440, t, 1.5, 0.045); note(480, t, 1.5, 0.045); };
      play(); C.toneT = setInterval(play, 4000);
    } else if(kind === 'connect'){ const t = T(); note(880, t, 0.14, 0.07); note(1318.5, t + 0.1, 0.22, 0.07); }
    else if(kind === 'end'){ const t = T(); note(659.25, t, 0.18, 0.07); note(440, t + 0.15, 0.3, 0.07); }
    else if(kind === 'pop'){ if(!C.ac || C.ac.state !== 'running') return; const t = T(); note(1046.5, t, 0.1, 0.05); note(1568, t + 0.06, 0.14, 0.045); }
  }

  // ------------------------------------------------------------------ start up
  function init(){
    if(typeof netOn !== 'function') return;
    netOn('nc', onNet);
    netOn('connection', (online)=>{
      if(!online){
        S.typing.clear();
        if(C.st) finish(C.st, 'dropped');
      } else iceServers();
      if(S.built) render(); else badges();
    });
    netOn('peer_leave', ()=>{ if(S.built && pageOn()) { renderList(); renderConv(); } });
    // who's online changes all the time — keep the open page fresh
    setInterval(()=>{ if(S.built && homeVisible() && pageOn()){ renderList(); renderConv(); } }, 3000);
    document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState === 'visible' && S.built && pageOn()) render(); });
    // let the ringtone play later: browsers only allow sound after you've tapped something
    ['pointerdown','keydown','touchstart'].forEach(ev=> window.addEventListener(ev, ()=>{ if(C.ac && C.ac.state === 'suspended') C.ac.resume().catch(()=>{}); }, { capture:true, passive:true }));
    if(connected()) iceServers();
    badges();
  }
  NC._s = S; NC._c = C;
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
