// rbx/start.js — the Neoblox start screen: the logo drops in over a neon floor with floating
// blocks while the site loads, then "Tap to start" / "Press any key". Pressing start is the tap
// browsers need before sound can play, so it also starts the home-screen music (rbx/music.js).
// Loaded right after the start screen's markup so it shows (and animates) immediately.
'use strict';
(function(){
  const el = document.getElementById('nbStart');
  if(!el) return;
  if(/[?&]nostart\b/.test(location.search)){ el.remove(); if(window.NeoMusic) NeoMusic.start(); return; }
  document.documentElement.classList.add('nbs-on');
  const prompt = document.getElementById('nbStartPrompt');
  const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  const READY_TEXT = coarse ? 'TAP TO START' : 'CLICK OR PRESS ANY KEY';
  let ready = false, wanted = false, done = false, raf = 0;

  // ------------------------------------------------------------------ floating blocks
  const cv = el.querySelector('canvas'), g = cv.getContext('2d');
  const SETS = [['#c8ff4d', '#2aa7c9', '#7b3fd0'], ['#8ff3ff', '#2a74d6', '#5a2bb3'], ['#d6a8ff', '#7b3fd0', '#3a1d7c'], ['#ff9fc0', '#c63f80', '#6b1f61']];
  let W = 0, H = 0, dpr = 1, cubes = [], mx = 0, my = 0, pmx = 0, pmy = 0;
  function size(){
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    W = el.clientWidth; H = el.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  }
  function spawn(anyY){
    const z = Math.random();                       // 0 far … 1 near
    return { x: Math.random() * W, y: anyY ? Math.random() * H : H + 60, z, s: 6 + z * z * 34,
      v: 10 + z * 38, sway: Math.random() * 6.28, set: SETS[(Math.random() * SETS.length) | 0], a: 0.12 + z * 0.42 };
  }
  function cube(x, y, s, c, a){
    const k = s * 0.866;
    g.globalAlpha = a;
    g.fillStyle = c[0]; g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + k, y - s / 2); g.lineTo(x, y); g.lineTo(x - k, y - s / 2); g.closePath(); g.fill();
    g.fillStyle = c[1]; g.beginPath(); g.moveTo(x - k, y - s / 2); g.lineTo(x, y); g.lineTo(x, y + s); g.lineTo(x - k, y + s / 2); g.closePath(); g.fill();
    g.fillStyle = c[2]; g.beginPath(); g.moveTo(x, y); g.lineTo(x + k, y - s / 2); g.lineTo(x + k, y + s / 2); g.lineTo(x, y + s); g.closePath(); g.fill();
  }
  let last = performance.now();
  function frame(now){
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    pmx += (mx - pmx) * Math.min(1, dt * 3); pmy += (my - pmy) * Math.min(1, dt * 3);
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    for(const c of cubes){
      c.y -= c.v * dt; c.sway += dt * 0.7;
      if(c.y < -60) Object.assign(c, spawn(false));
      cube(c.x + Math.sin(c.sway) * 10 * c.z - pmx * 26 * c.z, c.y - pmy * 16 * c.z, c.s, c.set, c.a);
    }
    g.globalAlpha = 1;
  }
  function startBlocks(){
    size();
    const n = Math.round(Math.min(46, Math.max(18, W * H / 26000)));
    cubes = []; for(let i = 0; i < n; i++) cubes.push(spawn(true));
    cubes.sort((a, b)=> a.z - b.z);
    if(!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) raf = requestAnimationFrame(frame);
    else frame(performance.now());
  }
  window.addEventListener('resize', ()=>{ if(!done){ size(); } });
  el.addEventListener('pointermove', (e)=>{ mx = e.clientX / Math.max(1, W) - 0.5; my = e.clientY / Math.max(1, H) - 0.5; });
  startBlocks();

  // ------------------------------------------------------------------ start
  function markReady(){
    if(ready) return;
    ready = true;
    el.classList.add('ready');
    prompt.textContent = READY_TEXT;
    if(wanted) go();
  }
  (function waitForHome(t0){
    // the home screen is wired up (rbx/home.js) — or give up waiting after 12s
    if(document.body.classList.contains('nh-on') || performance.now() - t0 > 12000) markReady();
    else setTimeout(()=> waitForHome(t0), 120);
  })(performance.now());

  const IGNORE = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab', 'Fn', 'OS']);
  function onKey(e){
    if(done || IGNORE.has(e.key)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    press();
  }
  function onClick(e){ if(done) return; e.preventDefault(); e.stopPropagation(); press(); }
  function press(){
    if(window.NeoMusic) NeoMusic.unlock();   // inside the tap / key press, so sound is allowed
    wanted = true;
    if(ready) go(); else prompt.textContent = 'LOADING…';
  }
  function go(){
    if(done) return;
    done = true;
    window.removeEventListener('keydown', onKey, true);
    el.classList.add('go');
    if(window.NeoMusic) NeoMusic.start();
    setTimeout(()=>{
      cancelAnimationFrame(raf);
      el.hidden = true; el.remove();
      document.documentElement.classList.remove('nbs-on');
      window.dispatchEvent(new Event('neoblox:started'));
    }, 850);
  }
  window.addEventListener('keydown', onKey, true);
  el.addEventListener('click', onClick);
  window.NeoStart = { go: press, ready: ()=> ready, done: ()=> done };
})();
