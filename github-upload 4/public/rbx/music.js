// rbx/music.js — Neoblox home-screen music: "Beyond the Home Screen", a Neoblox original.
// It starts when you press start on the title screen, plays while you're on the home screen,
// fades out when you go into a game, NeoNitro, NeoStudio or a NeoConnect call, and picks up
// where it left off when you come back. A music button in the home top bar (and the 🎵 dock)
// lets you pause it or change the volume; both are remembered on this device.
// Loaded early (right after the start screen) and has no dependencies.
'use strict';
(function(){
  const M = window.NeoMusic = {};
  const TRACK = M.track = {
    title: 'Beyond the Home Screen', artist: 'Neoblox', credit: 'Neoblox Original', note: 'Made by Neoblox with Gemini',
    src: 'music/beyond-the-home-screen.mp3', cover: 'music/beyond-the-home-screen.jpg', length: 177.6,
  };
  const KEY = 'nb_music';
  const pref = { on: true, vol: 0.6 };
  try{ const p = JSON.parse(localStorage.getItem(KEY) || '{}'); if(typeof p.on === 'boolean') pref.on = p.on; if(isFinite(p.vol)) pref.vol = Math.min(1, Math.max(0, +p.vol)); }catch(e){}
  const save = ()=>{ try{ localStorage.setItem(KEY, JSON.stringify(pref)); }catch(e){} };

  // iPhone/iPad ignore audio.volume, so there the track goes through a Web Audio gain instead
  const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let audio = null, ac = null, gainNode = null;
  let unlocked = false, started = false, level = 0, audible = false, lastAudible = 0, cardShown = 0, wantGesture = false;
  const subs = new Set();
  const emit = ()=> subs.forEach(fn=>{ try{ fn(); }catch(e){} });
  M.on = (fn)=>{ subs.add(fn); return ()=> subs.delete(fn); };

  function el(){
    if(audio) return audio;
    audio = new Audio();
    audio.src = TRACK.src; audio.loop = true; audio.preload = 'auto';
    audio.setAttribute('playsinline', ''); audio.volume = 0;
    audio.addEventListener('loadedmetadata', emit);
    return audio;
  }
  function setLevel(v){
    level = v;
    if(gainNode){ gainNode.gain.value = v; if(audio.volume !== 1) audio.volume = 1; }
    else if(audio) audio.volume = Math.min(1, Math.max(0, v));
  }
  const curve = (v)=> Math.pow(v, 1.7);

  // Must be called from a tap/click/key press (the start screen does) — browsers only let sound
  // start from one. Playing silently here "unlocks" the track so it can fade in later by itself.
  M.unlock = function(){
    const a = el();
    if(IOS && !ac){
      try{
        const AC = window.AudioContext || window.webkitAudioContext;
        ac = new AC(); const src = ac.createMediaElementSource(a); gainNode = ac.createGain(); gainNode.gain.value = 0;
        src.connect(gainNode); gainNode.connect(ac.destination);
      }catch(e){ ac = null; gainNode = null; }
    }
    if(ac && ac.state !== 'running') ac.resume().catch(()=>{});
    setLevel(level);
    if(a.paused) startPlay(true);
    else unlocked = true;
  };
  // audio.play() with its promise tracked, so the fader never pauses a play that's still starting
  let pending = false;
  function startPlay(fromGesture){
    if(pending) return;
    const p = audio.play();
    if(!p || !p.then){ if(fromGesture) unlocked = true; return; }
    pending = true;
    p.then(()=>{ pending = false; unlocked = true; wantGesture = false; tick(); })
     .catch((e)=>{ pending = false; if(e && e.name === 'NotAllowedError') wantGesture = true; });
  }
  // the start screen was dismissed: music may begin
  M.start = function(){ started = true; tick(); };
  M.started = ()=> started;

  function inCall(){ try{ return !!(window.NeoConnect && NeoConnect.inCall && NeoConnect.inCall()); }catch(e){ return false; } }
  // where the home music is allowed to play: the home screen, nothing on top of it
  function allowed(){
    if(!pref.on || !started || document.hidden) return false;
    const b = document.body; if(!b) return false;
    const boot = document.getElementById('screen-boot');
    if(!boot || boot.hidden || !b.classList.contains('nh-on')) return false;
    if(b.classList.contains('nr-on') || b.classList.contains('sd-on')) return false;
    if(window.NeoRace && NeoRace.active && NeoRace.active()) return false;
    const join = document.getElementById('nhJoin'); if(join && !join.hidden) return false; // joining a game: fade out with the loading screen
    if(inCall()) return false;
    return true;
  }
  M.allowed = allowed;

  let lastT = performance.now();
  function tick(){
    const now = performance.now(), dt = Math.min(0.5, (now - lastT) / 1000); lastT = now;
    if(!audio) return;
    const want = allowed() && unlocked;
    const target = want ? curve(pref.vol) : 0;
    if(document.hidden && !audio.paused && !pending){ setLevel(0); audio.pause(); }
    if(want && audio.paused){
      startPlay(false);
      if(ac && ac.state !== 'running') ac.resume().catch(()=>{});
    }
    // fade: in over ~1.5s, out over ~0.6s
    const tau = target > level ? 0.55 : 0.22;
    let v = level + (target - level) * (1 - Math.exp(-dt / tau));
    if(Math.abs(target - v) < 0.004) v = target;
    if(v !== level) setLevel(v);
    if(!want && level <= 0.001 && !audio.paused && !pending) audio.pause();
    const nowAudible = !audio.paused && level > 0.02;
    if(nowAudible !== audible){
      audible = nowAudible;
      if(audible){ const away = (now - lastAudible) / 1000; if(!cardShown || away > 20) showCard(); }
      else lastAudible = now;
      emit();
    }
    if(audible) lastAudible = now;
  }
  setInterval(tick, 60);
  document.addEventListener('visibilitychange', tick);
  // if a browser refused to start the sound, the next tap or key press does it
  const retry = ()=>{ if(started && pref.on && (!unlocked || wantGesture || (ac && ac.state !== 'running'))) M.unlock(); };
  window.addEventListener('pointerup', retry, true);
  window.addEventListener('keydown', retry, true);

  M.playing = ()=> audible;
  M.isOn = ()=> pref.on;
  M.volume = ()=> pref.vol;
  M.setOn = function(on){ pref.on = !!on; save(); if(pref.on) M.unlock(); tick(); emit(); };
  M.toggle = ()=> M.setOn(!pref.on);
  M.setVolume = function(v){ pref.vol = Math.min(1, Math.max(0, +v || 0)); save(); emit(); };
  M.time = ()=> audio ? audio.currentTime : 0;
  M.duration = ()=> (audio && isFinite(audio.duration) && audio.duration) || TRACK.length;
  M.seek = (t)=>{ if(audio){ try{ audio.currentTime = Math.max(0, Math.min(M.duration() - 0.2, t)); }catch(e){} emit(); } };
  M.level = ()=> level;
  M._debug = ()=>({ unlocked, started, wantGesture, allowed: allowed(), level, paused: audio ? audio.paused : null, ready: audio ? audio.readyState : null, err: audio && audio.error ? audio.error.code : null, ac: ac ? ac.state : null });

  // ------------------------------------------------------------------ UI
  const esc = (t)=> String(t).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const EQ = '<span class="nbm-eq"><i></i><i></i><i></i><i></i></span>';
  const PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2z"/></svg>';
  const PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4.2" height="15" rx="1.2"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2"/></svg>';
  const MUTED = '<svg class="nbm-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4V5z" fill="currentColor"/><path d="m22 9-6 6M16 9l6 6"/></svg>';
  const fmt = (s)=>{ s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  // a small player: cover, title, play/pause, progress, volume
  function mini(kicker){
    const w = document.createElement('div');
    w.className = 'nbm-mini';
    w.innerHTML = `<div class="nbm-row">
        <div class="nbm-art"><img alt="" src="${TRACK.cover}">${EQ}</div>
        <div class="nbm-meta"><div class="nbm-k">${esc(kicker)}</div><div class="nbm-t">${esc(TRACK.title)}</div><div class="nbm-a">${esc(TRACK.credit)}</div></div>
        <button class="nbm-pp" type="button" aria-label="Play">${PLAY}</button>
      </div>
      <div class="nbm-bar" title="Seek"><b></b></div>
      <div class="nbm-times"><span class="nbm-cur">0:00</span><span class="nbm-dur">${fmt(TRACK.length)}</span></div>
      <label class="nbm-vol"><span aria-hidden="true">🔉</span><input type="range" min="0" max="100" aria-label="Music volume"><span aria-hidden="true">🔊</span></label>
      <div class="nbm-note">${esc(TRACK.note)} · plays on the home screen and pauses while you're in a game.</div>`;
    const pp = w.querySelector('.nbm-pp'), vol = w.querySelector('input'), bar = w.querySelector('.nbm-bar');
    pp.addEventListener('click', (e)=>{ e.stopPropagation(); M.toggle(); });
    vol.addEventListener('input', ()=> M.setVolume(vol.value / 100));
    vol.addEventListener('keydown', (e)=> e.stopPropagation());
    bar.addEventListener('click', (e)=>{ const r = bar.getBoundingClientRect(); M.seek((e.clientX - r.left) / r.width * M.duration()); });
    w._sync = ()=>{
      const on = pref.on;
      w.classList.toggle('on', audible);
      pp.innerHTML = on ? PAUSE : PLAY; pp.setAttribute('aria-label', on ? 'Pause music' : 'Play music');
      if(document.activeElement !== vol) vol.value = Math.round(pref.vol * 100);
      const d = M.duration(), t = M.time() % d;
      w.querySelector('.nbm-bar b').style.width = (100 * t / d).toFixed(2) + '%';
      w.querySelector('.nbm-cur').textContent = fmt(t);
      w.querySelector('.nbm-dur').textContent = fmt(d);
    };
    w._sync();
    return w;
  }
  const minis = [];
  function syncAll(){
    minis.forEach(m=>{ if(m.isConnected && m.offsetParent !== null) m._sync(); });
    const top = document.getElementById('nbmTop');
    if(top){
      top.classList.toggle('on', audible); top.classList.toggle('off', !pref.on);
      top.title = pref.on ? 'Music: ' + TRACK.title : 'Music is off';
      top.setAttribute('aria-label', top.title);
    }
    const dock = document.getElementById('musicDock'); if(dock) dock.classList.toggle('nbm-playing', audible);
  }
  M.on(syncAll);
  setInterval(syncAll, 500);

  function placePop(pop, btn){
    const r = btn.getBoundingClientRect();
    pop.style.top = Math.round(r.bottom + 10) + 'px';
    pop.style.right = Math.max(12, Math.round(window.innerWidth - r.right - 6)) + 'px';
  }
  function buildUI(){
    // top bar button + drop-down mini player
    const right = document.getElementById('nhRight');
    if(right && !document.getElementById('nbmTop')){
      const btn = document.createElement('button');
      btn.className = 'nbm-top'; btn.id = 'nbmTop'; btn.type = 'button';
      btn.innerHTML = EQ + MUTED;
      right.parentNode.insertBefore(btn, right);
      const pop = document.createElement('div');
      pop.className = 'nbm-pop'; pop.id = 'nbmPop'; pop.hidden = true;
      const m = mini('HOME MUSIC'); pop.appendChild(m); minis.push(m);
      document.body.appendChild(pop);
      btn.addEventListener('click', (e)=>{ e.stopPropagation(); pop.hidden = !pop.hidden; if(!pop.hidden){ placePop(pop, btn); m._sync(); } });
      pop.addEventListener('click', (e)=> e.stopPropagation());
      document.addEventListener('click', ()=>{ pop.hidden = true; });
      window.addEventListener('keydown', (e)=>{ if(e.key === 'Escape') pop.hidden = true; });
      window.addEventListener('resize', ()=>{ if(!pop.hidden) placePop(pop, btn); });
    }
    // the 🎵 dock panel: home music on top, your own lobby song underneath
    const panel = document.getElementById('musicPanel');
    if(panel && !panel.querySelector('.nbm-mini')){
      const t = panel.querySelector('.party-head .t'); if(t) t.textContent = 'Music';
      const body = panel.querySelector('.party-body');
      if(body){
        const m = mini('HOME MUSIC'); minis.push(m);
        const sub = document.createElement('div'); sub.className = 'nbm-sub'; sub.textContent = 'YOUR OWN SONG · LOBBY';
        body.insertBefore(sub, body.firstChild); body.insertBefore(m, sub);
      }
    }
    syncAll();
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', buildUI); else buildUI();

  // "now playing" card that slides in when the music starts
  let cardEl = null, cardT = 0;
  function showCard(){
    cardShown = performance.now();
    if(!document.body) return;
    if(!cardEl){
      cardEl = document.createElement('div'); cardEl.className = 'nbm-card'; cardEl.setAttribute('aria-live', 'polite');
      cardEl.innerHTML = `<img alt="" src="${TRACK.cover}"><div><small>NOW PLAYING</small><b>${esc(TRACK.title)}</b><span>${esc(TRACK.credit)}</span></div>`;
      document.body.appendChild(cardEl);
    }
    clearTimeout(cardT);
    requestAnimationFrame(()=> requestAnimationFrame(()=> cardEl.classList.add('in')));
    cardT = setTimeout(()=> cardEl.classList.remove('in'), 4200);
  }
})();
