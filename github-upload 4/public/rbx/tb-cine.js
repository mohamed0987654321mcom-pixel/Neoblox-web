// rbx/tb-cine.js — the ULTIMATE winner's cutscene (NeoTB.Cine). It plays the moment you win an
// Ultimate match, and your run carries on into the next one:
//   in the match (you keep running): the #1 ULTIMATE ROYALE badge swooshes in, the screen flushes
//   pink, RUN CONTINUED! and your level ticks up, you light up, then streaks of light rise round you
//   and everything goes white —
//   you, close up in a blue void, a ring of light and lightning behind you — a beam shoots up
//   through purple clouds, bursts out of them, and becomes a comet curving through space — inside
//   the comet you fall through streaks of light (CONTINUE RUN / PAUSE RUN) — the comet flies at a
//   star that bursts into a swirling ∞ galaxy, its tail turns to rays, it dives in — white — a
//   whirl of cloud — and you come down a beam of light into a match that's already going.
//   (Won on the iPhone Duo — the event — and instead of the star, the iPhone Duo appears out there:
//   it unfolds, its screen lights up, and it sucks you in. You play the next match as one.)
// The next match is built out of sight while the cutscene plays. All three.js, nothing to download.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {};
  const C = TB.Cine = {};
  const V3 = THREE.Vector3;
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v;
  const ease = (t)=>{ t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const lerp = (a, b, k)=> a + (b - a) * k;
  const band = (t, a, b)=> clamp((t - a) / (b - a), 0, 1);
  const pulse = (t, a, m, b)=> t < a || t > b ? 0 : t < m ? (t - a) / (m - a) : 1 - (t - m) / (b - m);
  // the timeline, in seconds from the moment you win
  const T = C.T = {
    logo: 1.5, tint: 2.9, continued: 3.4, glow: 4.0, back: 5.2, say: 5.3, rise: 7.6, flash1: 8.75,
    hero: 9.0, ring: 10.2, bubble: 10.8, flash2: 11.35,
    clouds: 11.6, burst: 12.2, above: 12.8,
    comet: 13.6, track: 14.6, plunge: 15.4,
    tunnel: 16.0, ui: 17.6, away: 20.5, uiEnd: 21.4,
    portal: 21.8, star: 22.4, flare: 24.8, ring2: 25.2, galaxy: 26.2, rays: 27.3, white: 29.2,
    vortex: 30.0, flare2: 30.85, end: 31.3,
  };
  const PAL = [0xffffff, 0xff5fd2, 0x5fc8ff, 0x9b5cff, 0x7fe8ff, 0xff8ae0, 0x4f7bff];

  // ------------------------------------------------------------------ textures (drawn once)
  const tex = {};
  function canvasTex(w, h, draw){ const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h); return new THREE.CanvasTexture(cv); }
  function glow(){ return tex.glow || (tex.glow = canvasTex(128, 128, (x)=>{ const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.22, 'rgba(255,255,255,0.75)'); g.addColorStop(0.55, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); })); }
  // a soft line, brightest in the middle (light streaks)
  function streakTex(){ return tex.streak || (tex.streak = canvasTex(16, 256, (x)=>{ const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 16, 256); edges(x, 16, 256); })); }
  // a tail: brightest at the top, fading away
  function tailTex(){ return tex.tail || (tex.tail = canvasTex(16, 256, (x)=>{ const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 16, 256); edges(x, 16, 256); })); }
  function edges(x, w, h){ const e = x.createLinearGradient(0, 0, w, 0); e.addColorStop(0, 'rgba(0,0,0,1)'); e.addColorStop(0.5, 'rgba(0,0,0,0)'); e.addColorStop(1, 'rgba(0,0,0,1)'); x.globalCompositeOperation = 'destination-out'; x.fillStyle = e; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'source-over'; }
  function ringTex(){ return tex.ring || (tex.ring = canvasTex(256, 256, (x)=>{ const g = x.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.62, 'rgba(255,255,255,0)'); g.addColorStop(0.8, 'rgba(255,255,255,1)'); g.addColorStop(0.9, 'rgba(255,255,255,0.3)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); })); }
  function cloudTex(){ return tex.cloud || (tex.cloud = canvasTex(128, 128, (x)=>{ for(let n = 0; n < 14; n++){ const px = 34 + Math.random() * 60, py = 40 + Math.random() * 50, r = 18 + Math.random() * 26; const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); } })); }
  function nebulaTex(){ return tex.neb || (tex.neb = canvasTex(256, 256, (x)=>{ for(let n = 0; n < 40; n++){ const px = 60 + Math.random() * 136, py = 60 + Math.random() * 136, r = 20 + Math.random() * 60; const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); } })); }
  // jagged lightning (a few of them, swapped while it flickers)
  function boltTex(n){
    tex.bolts = tex.bolts || [];
    return tex.bolts[n] || (tex.bolts[n] = canvasTex(128, 512, (x)=>{
      const path = (x0, y0, len, w, depth)=>{
        let px = x0, py = y0; const pts = [[px, py]];
        while(py < y0 + len){ px += (Math.random() - 0.5) * 34; py += 14 + Math.random() * 24; px = clamp(px, 8, 120); pts.push([px, py]); if(depth < 2 && Math.random() < 0.12) path(px, py, (y0 + len - py) * 0.5, w * 0.6, depth + 1); }
        x.beginPath(); pts.forEach(([a, b], k)=> k ? x.lineTo(a, b) : x.moveTo(a, b));
        x.strokeStyle = 'rgba(140,210,255,0.9)'; x.lineWidth = w * 2.4; x.shadowColor = '#5fc8ff'; x.shadowBlur = 14; x.stroke();
        x.strokeStyle = '#ffffff'; x.lineWidth = w; x.shadowBlur = 4; x.stroke();
      };
      path(64, 0, 512, 3, 0);
    }));
  }
  const add = (color, opacity)=> ({ color, transparent: true, opacity: opacity == null ? 1 : opacity, blending: THREE.AdditiveBlending, depthWrite: false });
  function sprite(color, size, opacity, map){ const s = new THREE.Sprite(new THREE.SpriteMaterial(Object.assign({ map: map || glow() }, add(color, opacity)))); s.scale.set(size, size, 1); return s; }
  function plane(w, h, map, color, opacity, top){ const g = new THREE.PlaneGeometry(w, h); if(top) g.translate(0, -h / 2, 0); return new THREE.Mesh(g, new THREE.MeshBasicMaterial(Object.assign({ map, side: THREE.DoubleSide }, add(color, opacity)))); }
  // a big ball you're inside of, coloured from straight ahead outwards
  function backdrop(c0, c1, c2){
    return new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { a: { value: new THREE.Color(c0) }, b: { value: new THREE.Color(c1) }, c: { value: new THREE.Color(c2) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 a, b, c; varying vec3 vP; void main(){ float k = clamp(-vP.z * 0.5 + 0.5, 0.0, 1.0); vec3 col = mix(c, mix(b, a, smoothstep(0.75, 1.0, k)), smoothstep(0.2, 0.9, k)); col += vec3(0.04, 0.0, 0.1) * (vP.y * 0.5 + 0.5); gl_FragColor = vec4(col, 1.0); }',
    }));
  }
  function stars(n, r, size){
    const g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), c = new Float32Array(n * 3);
    for(let i = 0; i < n; i++){ const v = new V3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize().multiplyScalar(r * (0.6 + Math.random() * 0.4)); p.set([v.x, v.y, v.z], i * 3); const k = 0.5 + Math.random() * 0.5, h = Math.random(); c.set([k * (h < 0.3 ? 0.75 : 1), k * (h > 0.7 ? 0.8 : 1), k], i * 3); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ size: size || 2, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }));
  }
  // a comet: a white-hot head and a fan of long pink, blue and white streaks behind it
  function comet(n, l0, l1, spread){
    const g = new THREE.Group(), fan = new THREE.Group();
    for(let i = 0; i < n; i++){
      const len = lerp(l0, l1, Math.pow(Math.random(), 0.7)), w = lerp(len * 0.012, len * 0.05, Math.random());
      const m = plane(1, 1, tailTex(), PAL[i % PAL.length], 0.45 + Math.random() * 0.45, true);
      m.scale.set(w, len, 1); m.rotation.z = (Math.random() - 0.5) * 2 * spread * Math.pow(Math.random(), 0.6);
      m.userData.op = m.material.opacity; fan.add(m);
    }
    const head = new THREE.Group(); head.add(sprite(0xffffff, 1, 1), sprite(0x9fe7ff, 2.6, 0.8), sprite(0xd77dff, 4.5, 0.45));
    g.add(fan, head); g.userData = { fan, head };
    return g;
  }
  // point the comet's tail along `d` (in the picture: x right, y up) and size it
  function aim(cm, dx, dy, headSize, tailScale){
    cm.userData.fan.rotation.z = Math.atan2(dx, -dy);
    cm.userData.fan.scale.setScalar(tailScale);
    cm.userData.head.scale.setScalar(headSize);
  }

  C.create = function(o){
    const R = o.renderer, me = o.me, el = o.el, level = Math.max(1, o.level | 0), resume = o.from === 'space', duo = o.duo || null;
    const cam = new THREE.PerspectiveCamera(50, 1, 0.05, 6000);
    const cine = { t: 0, stage: 1, done: false, choice: null };
    const cues = {};
    const cueAt = (name, at, fn)=>{ if(!cues[name] && cine.t >= at){ cues[name] = true; fn(); } };

    // ---- what's drawn over the picture
    const ui = document.createElement('div');
    ui.className = 'tb-cine';
    const badge = (cls)=> `<div class="tb-cbadge ${cls}"><div class="swoosh"></div><div class="em"><b>#1</b></div><div class="nm"><span>ULTIMATE</span><span>ROYALE</span></div><i class="bolt"></i></div>`;
    ui.innerHTML = `<div class="tint"></div><div class="vst"></div>
      <div class="top1" hidden>${badge('big')}<div class="sub"><span class="lbl">ULTIMATE LEVEL</span><span class="cont">RUN CONTINUED!</span><i class="num">${level - 1}</i></div></div>
      <div class="cap" hidden></div>
      <div class="top2" hidden>${badge('small')}</div>
      <div class="lvl" hidden><span>ULTIMATE LEVEL</span><i>${level}</i></div>
      <div class="note" hidden><b>!</b><span>${resume ? 'Your run carries on. You can take a break any time by going back to the lobby.' : 'Your Ultimate Level went up and your run is saved. You can take a break by going back to the lobby.'}</span></div>
      <div class="duocap" hidden><small>THE</small><b>📱 iPHONE DUO</b><span>is pulling you in!</span></div>
      <div class="btns" hidden><button class="go">CONTINUE RUN</button><button class="stop">PAUSE RUN</button><small>Enter · Esc</small></div>
      <div class="white"><div class="load"></div></div>`;
    el.appendChild(ui);
    const q = (s)=> ui.querySelector(s);
    const show = (s, on)=>{ const e = q(s); if(e.hidden === on) e.hidden = !on; };
    q('.go').addEventListener('click', (e)=>{ e.stopPropagation(); o.audio.ui(); cine.skip(); });
    q('.stop').addEventListener('click', (e)=>{ e.stopPropagation(); o.audio.ui(); cine.end(); });
    cine.skip = ()=>{ if(cine.stage === 2 && !cine.done && cine.t < T.portal) cine.t = T.portal; };
    cine.end = ()=>{ if(cine.stage === 2) finish('pause'); };

    // ---- part 1, in the match: you light up, then light rises all round you
    const fx1 = new THREE.Group(); if(o.scene) o.scene.add(fx1);
    const glowA = sprite(0xffc8f0, 1, 0), glowB = sprite(0x7fd8ff, 1, 0), ringA = sprite(0xff7ae0, 1, 0, ringTex());
    fx1.add(glowA, glowB, ringA);
    const rise = [];
    for(let n = 0; n < 110; n++){
      const m = plane(0.12 + Math.random() * 0.4, 5 + Math.random() * 12, streakTex(), PAL[n % PAL.length], 0);
      m.userData = { a: Math.random() * Math.PI * 2, r: 0.5 + Math.pow(Math.random(), 0.9) * 7, y: -6 + Math.random() * 30, v: 14 + Math.random() * 30, op: 0.5 + Math.random() * 0.5, at: T.rise + Math.random() * 0.9 };
      fx1.add(m); rise.push(m);
    }
    function stage1(dt, t, draw){
      // the badge, the level, the pink flush, the voice
      cueAt('logo', T.logo, ()=>{ show('.top1', true); o.audio.cue('logo'); });
      cueAt('continued', T.continued, ()=>{ q('.top1').classList.add('cont'); q('.top1 .num').textContent = level; q('.top1 .num').classList.add('pop'); o.audio.cue('continued'); });
      cueAt('glow', T.glow, ()=>{ o.audio.cue('glow'); if(o.burst) o.burst(); });
      cueAt('back', T.back, ()=> q('.top1').classList.remove('cont'));
      cueAt('say', T.say, ()=>{ caption('Ultimate Royale!'); o.audio.say('Ultimate Royale!'); });
      cueAt('capoff', T.say + 2.1, ()=> show('.cap', false));
      cueAt('rise', T.rise, ()=> o.audio.cue('rise'));
      const tint = q('.tint');
      const pink = pulse(t, T.tint, T.continued, T.glow + 0.5), blue = band(t, T.rise, T.rise + 0.6);
      // (plain see-through washes of colour: cheap to draw over the game)
      const tk = Math.max(pink * 0.34, blue * 0.3);
      tint.style.background = blue > pink ? 'radial-gradient(circle at 50% 55%, rgba(60,140,255,.55), rgba(30,70,220,1))' : 'radial-gradient(circle at 50% 55%, rgba(255,90,170,.5), rgba(230,20,90,1))';
      tint.style.opacity = String(tk); tint.style.display = tk > 0.001 ? 'block' : 'none';
      const vs = q('.vst'), vk = band(t, 8.25, 8.8);
      vs.style.opacity = String(vk); vs.style.display = vk > 0 ? 'block' : 'none'; vs.classList.toggle('on', vk > 0);
      q('.white').style.opacity = String(band(t, T.flash1, T.hero));
      // you glow
      const c = me.pos.clone().add(new V3(0, 1.2, 0));
      const g = pulse(t, T.glow - 0.15, T.glow + 0.15, T.glow + 1.1);
      glowA.position.copy(c); glowA.scale.setScalar(1.5 + g * 4.5); glowA.material.opacity = g * 0.95;
      glowB.position.copy(c); glowB.scale.setScalar(3 + g * 9); glowB.material.opacity = g * 0.55;
      const rk = band(t, T.glow - 0.1, T.glow + 0.9);
      ringA.position.copy(me.pos).add(new V3(0, 0.6, 0)); ringA.scale.setScalar(1 + rk * 12); ringA.material.opacity = (1 - rk) * (rk > 0 ? 0.9 : 0);
      // the light rising round you (fills the screen by the end)
      const camP = o.camera().position;
      const mid = me.pos.clone().lerp(camP, 0.5);
      rise.forEach((m)=>{
        const u = m.userData, on = band(t, u.at, u.at + 0.4);
        if(!on){ m.material.opacity = 0; return; }
        u.y += u.v * dt; if(u.y > 30) u.y -= 36;
        m.position.set(mid.x + Math.cos(u.a) * u.r, me.pos.y + u.y, mid.z + Math.sin(u.a) * u.r);
        m.rotation.set(0, Math.atan2(camP.x - m.position.x, camP.z - m.position.z), 0);
        m.material.opacity = u.op * on;
      });
      if(t >= T.hero) enterStage2();
    }
    function caption(txt){ const e = q('.cap'); e.innerHTML = `<b>Announcer:</b> ${txt}`; e.hidden = false; }

    // ---- part 2: the cutscene itself (built at the white flash, so nothing stutters while you play)
    let S2 = null;
    function enterStage2(){
      if(cine.stage === 2) return;
      cine.stage = 2;
      if(fx1.parent) fx1.parent.remove(fx1); dispose(fx1);
      show('.top1', false); show('.cap', false); q('.tint').style.display = 'none'; q('.vst').style.display = 'none'; q('.vst').classList.remove('on');
      q('.white').style.opacity = '1';
      S2 = build2();
      o.onStage2();
      // compile everything now (under the white), not halfway through a shot
      try{ [S2.hero, S2.clouds, S2.space, S2.tunnel, S2.vortex].forEach(sc=> R.compile(sc, cam)); }catch(e){}
    }
    function build2(){
      const s = {};
      // the close-up: a blue void with light running up it, a ring of light and lightning behind you
      s.hero = new THREE.Scene();
      s.heroBg = new THREE.Mesh(new THREE.PlaneGeometry(40, 24), new THREE.ShaderMaterial({
        depthWrite: false, uniforms: { time: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform float time; varying vec2 vUv;
          float h(float x){ return fract(sin(x * 127.1) * 43758.5453); }
          void main(){
            vec2 p = vUv - 0.5; float c = 1.0 - length(p * vec2(1.0, 1.5)) * 2.2;
            vec3 col = mix(vec3(0.01, 0.07, 0.3), vec3(0.06, 0.38, 0.92), smoothstep(-0.6, 0.45, c));
            col = mix(col, vec3(0.45, 0.85, 1.0), smoothstep(0.35, 1.0, c) * 0.7);
            float x = vUv.x * 220.0, id = floor(x), fx = fract(x);
            float line = smoothstep(0.5, 0.05, abs(fx - 0.5)) * step(0.7, h(id));
            float y = fract(vUv.y * 0.8 - time * (0.12 + h(id + 3.0) * 0.4) + h(id + 7.0));
            float seg = smoothstep(0.0, 0.35, y) * smoothstep(1.0, 0.55, y);
            vec3 lc = h(id + 13.0) > 0.85 ? vec3(1.0, 0.35, 0.75) : vec3(0.55, 0.88, 1.0);
            col += lc * line * seg * (0.2 + 0.55 * h(id + 11.0));
            gl_FragColor = vec4(col, 1.0);
          }`,
      }));
      s.heroBg.position.set(0, 1.5, -7); s.hero.add(s.heroBg);
      s.hero.add(new THREE.HemisphereLight(0xbfe8ff, 0x10204a, 0.95));
      const key = new THREE.DirectionalLight(0xffffff, 0.75); key.position.set(1.5, 2.5, 3); s.hero.add(key);
      const rimL = new THREE.DirectionalLight(0x5fc8ff, 1.3); rimL.position.set(-2.5, 1.5, -2); s.hero.add(rimL);
      const rimR = new THREE.DirectionalLight(0xff5fd2, 0.7); rimR.position.set(2.5, 1.2, -2); s.hero.add(rimR);
      s.heroRig = o.makeRig(); s.hero.add(s.heroRig.group);
      s.ring = new THREE.Group(); s.ring.position.set(0, 1.55, -0.9);
      s.ring.add(new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.035, 8, 160), new THREE.MeshBasicMaterial(add(0xff5fd2, 0.9))));
      s.ring.add(new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.02, 8, 160), new THREE.MeshBasicMaterial(add(0x9fe7ff, 0.9))));
      const rg = sprite(0x5fc8ff, 3.9, 0.85, ringTex()); s.ring.add(rg);
      const rg2 = sprite(0xff5fd2, 4.4, 0.45, ringTex()); s.ring.add(rg2);
      s.hero.add(s.ring);
      s.bolts = [];
      [[-1.7, 1.5, -0.4, 0.2], [-2.2, 1.1, -0.8, -0.15], [1.8, 1.6, -0.5, -0.25], [2.3, 1.0, -0.9, 0.1], [-1.2, 2.6, -1, 0.9], [1.3, 2.5, -1, -0.9]].forEach(([x, y, z, r])=>{
        const m = plane(1.1, 4.4, boltTex(0), 0xffffff, 0); m.position.set(x, y, z); m.rotation.z = r; s.hero.add(m); s.bolts.push(m);
      });
      s.bubble = new THREE.Mesh(new THREE.SphereGeometry(1.55, 48, 24), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { k: { value: 0 }, time: { value: 0 } },
        vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'uniform float k, time; varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.2); vec3 col = mix(vec3(0.3, 0.75, 1.0), vec3(1.0, 0.3, 0.8), 0.5 + 0.5 * sin(vP.y * 4.0 + vP.x * 2.0 + time * 3.0)); gl_FragColor = vec4(col * f * k, f * k); }',
      }));
      s.bubble.position.set(0, 1.45, 0); s.hero.add(s.bubble);

      // the clouds: a beam shoots up through them, bursts, and rises out of the top as a comet
      s.clouds = new THREE.Scene();
      s.cloudSky = [backdrop(0x7a55d8, 0x3a1f86, 0x0c0624), backdrop(0x3a1f86, 0x170a40, 0x04020e)];
      s.clouds.add(s.cloudSky[0], s.cloudSky[1]);
      s.cloudStars = stars(1400, 1200, 1.6); s.clouds.add(s.cloudStars);
      const cloudCol = [0x3a2478, 0x52349e, 0x6a46b8, 0x8a66d4, 0x2a1a5c];
      const puff = (x, y, z, sz)=>{ const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex(), color: cloudCol[(Math.random() * cloudCol.length) | 0], transparent: true, depthWrite: false, opacity: 0.85 })); m.position.set(x, y, z); m.scale.set(sz, sz * 0.7, 1); m.material.rotation = Math.random() * 6.28; return m; };
      s.puffs = new THREE.Group(); s.clouds.add(s.puffs);
      for(let n = 0; n < 120; n++) s.puffs.add(puff((Math.random() - 0.5) * 360, -30 + Math.random() * 260, -160 + Math.random() * 190, 40 + Math.random() * 90));
      s.sea = new THREE.Group(); s.clouds.add(s.sea);
      for(let n = 0; n < 170; n++){ const x = (Math.random() - 0.5) * 700, z = -380 + Math.random() * 470; if(Math.hypot(x, z) < 22) continue; s.sea.add(puff(x, -6 + Math.random() * 14, z, 50 + Math.random() * 90)); }
      s.beam = new THREE.Group();
      const bm = (rt, rb, col, op)=>{ const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, 1, 20, 1, true), new THREE.MeshBasicMaterial(Object.assign({ side: THREE.DoubleSide }, add(col, op)))); m.geometry.translate(0, 0.5, 0); s.beam.add(m); return m; };
      bm(0.45, 1.6, 0xffffff, 1); bm(1.2, 3.6, 0x7fd8ff, 0.4); bm(2.4, 6.5, 0x9b5cff, 0.12);
      s.beamTip = sprite(0xffffff, 14, 1); s.clouds.add(s.beam, s.beamTip);
      // (light is drawn after the clouds, so they don't hide it)
      [s.beamTip].concat(s.beam.children).forEach(m=> m.renderOrder = 5);
      s.cbolts = [];
      for(let n = 0; n < 4; n++){ const m = plane(8, 34, boltTex(1 + (n % 3)), 0xffffff, 0); m.renderOrder = 6; s.clouds.add(m); s.cbolts.push(m); }
      s.burst = new THREE.Group(); s.burst.add(sprite(0xffffff, 1, 1), sprite(0x7fd8ff, 2.2, 0.8)); s.burst.renderOrder = 5;
      for(let n = 0; n < 20; n++){ const m = plane(1, 1, streakTex(), n % 3 ? 0xdff4ff : 0xff8ae0, 0.95); m.userData = { w: 1 + Math.random() * 2.2, l: 35 + Math.random() * 85 }; m.rotation.z = Math.random() * Math.PI; s.burst.add(m); }
      s.clouds.add(s.burst);
      s.col = new THREE.Group();
      s.colTail = plane(1, 1, tailTex(), 0xf0d8ff, 0.95, true); s.col.add(s.colTail);
      s.colTail2 = plane(1, 1, tailTex(), 0x9b5cff, 0.6, true); s.col.add(s.colTail2);
      s.colHead = sprite(0xffffff, 12, 1); s.col.add(s.colHead, s.colHead2 = sprite(0xd77dff, 30, 0.6));
      s.clouds.add(s.col); s.col.traverse(m=> m.renderOrder = 5); s.burst.traverse(m=> m.renderOrder = 5);

      // space: the comet, the star that becomes an ∞ galaxy, the rays
      s.space = new THREE.Scene();
      s.space.add(backdrop(0x24105a, 0x0e0630, 0x020210));
      s.space.add(stars(3200, 1100, 2));
      [[0xb04dff, -420, 160, -900, 700], [0xff4fa8, 380, -120, -950, 600], [0x3fa0ff, 120, 260, -1000, 760], [0x7a3cff, -200, -300, -860, 560], [0x2a6cff, 560, 200, -900, 520]].forEach(([c, x, y, z, sz])=>{ const m = new THREE.Sprite(new THREE.SpriteMaterial(Object.assign({ map: nebulaTex() }, add(c, 0.5)))); m.position.set(x, y, z); m.scale.set(sz, sz, 1); s.space.add(m); });
      s.comet = comet(70, 0.25, 1, 0.24); s.space.add(s.comet);
      s.trail = [];
      for(let n = 0; n < 240; n++){ const m = sprite(PAL[n % PAL.length], 1, 0); m.userData = { life: 0 }; s.space.add(m); s.trail.push(m); }
      s.trailN = 0;
      const G = s.G = new V3(40, -14, -125);
      s.star = new THREE.Group(); s.star.position.copy(G);
      s.starCore = sprite(0xffffff, 1, 1); s.starGlow = sprite(0x7fd8ff, 1, 0.8);
      s.flare = new THREE.Group();
      [[0, 1], [Math.PI / 2, 1], [Math.PI / 4, 0.45], [-Math.PI / 4, 0.45]].forEach(([r, k])=>{ const m = plane(1, 1, streakTex(), 0xcfefff, 0.95); m.scale.set(0.9 * k, 70 * k, 1); m.rotation.z = r; s.flare.add(m); });
      s.ring2 = new THREE.Group(); s.ring2.rotation.set(1.15, 0.35, 0.3);
      s.ring2.add(new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 8, 120), new THREE.MeshBasicMaterial(add(0x7fd8ff, 0.9))));
      s.ring2.add(new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.05, 8, 120), new THREE.MeshBasicMaterial(add(0xff5fd2, 0.6))));
      s.shell = sprite(0x7fd8ff, 1, 0, ringTex()); s.shell2 = sprite(0xff7ae0, 1, 0, ringTex());
      s.star.add(s.starGlow, s.starCore, s.flare, s.ring2, s.shell, s.shell2);
      s.space.add(s.star);
      // the ∞: thousands of specks round a figure eight, pink at the rims, white-blue inside
      s.gal = new THREE.Group(); s.gal.position.copy(G); s.gal.rotation.set(0.78, 0, 0.52);
      s.galSpin = new THREE.Group(); s.gal.add(s.galSpin);
      (function(){
        const n = 11000, g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), c = new Float32Array(n * 3), col = new THREE.Color(), a = 46;
        for(let i = 0; i < n; i++){
          const t = Math.random() * Math.PI * 2, sn = Math.sin(t), d = 1 + sn * sn;
          const f = i % 3 ? 0.82 + Math.random() * 0.22 : Math.sqrt(Math.random());
          const x = a * Math.cos(t) / d * f, y = a * sn * Math.cos(t) / d * f, sp = 1.2 + Math.random() * 3.5;
          p.set([x + (Math.random() - 0.5) * sp, y + (Math.random() - 0.5) * sp, (Math.random() - 0.5) * sp * 0.8], i * 3);
          if(f > 0.85) col.setHSL(Math.random() < 0.6 ? 0.88 + Math.random() * 0.08 : 0.6 + Math.random() * 0.06, 0.95, 0.55 + Math.random() * 0.2);
          else col.setHSL(0.52 + Math.random() * 0.08, 0.7, 0.62 + Math.random() * 0.3);
          c.set([col.r, col.g, col.b], i * 3);
        }
        g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
        s.galPts = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.9, map: glow(), vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
        s.galSpin.add(s.galPts);
        s.galLobes = [];
        [[-20, 0, 0x7fd8ff], [20, 0, 0x7fd8ff], [-24, 2, 0xff7ae0], [24, -2, 0xb0f0ff]].forEach(([x, y, cl])=>{ const m = sprite(cl, 34, 0); m.position.set(x, y, 0); s.galSpin.add(m); s.galLobes.push(m); });
        s.galCore = sprite(0xffffff, 10, 0); s.gal.add(s.galCore);
      })();
      s.space.add(s.gal);
      s.rays = new THREE.Group();
      for(let n = 0; n < 70; n++){ const m = plane(1, 1, tailTex(), PAL[n % PAL.length], 0, true); m.scale.set(0.25 + Math.random() * 1.1, 160 + Math.random() * 420, 1); m.rotation.z = (Math.random() - 0.5) * 0.75; m.userData.op = 0.35 + Math.random() * 0.6; s.rays.add(m); }
      s.space.add(s.rays);
      s.boom = sprite(0xffffff, 1, 0); s.space.add(s.boom);
      // the iPhone Duo (won on it): out where the star would be, facing you
      if(duo){
        s.duo = new THREE.Group(); s.duo.position.copy(G); s.space.add(s.duo);
        s.duoFace = new THREE.Group(); s.duo.add(s.duoFace);
        s.duoFace.lookAt(new V3(0, 1, 0));   // (facing where you are)
        const k = 46 / 0.166; duo.scene.scale.setScalar(k); duo.scene.position.set(0, -0.059 * k, 0); duo.scene.rotation.set(0, 0, 0);
        s.duoFace.add(duo.scene);
        s.duoGlow = sprite(0x9fd0ff, 1, 0); s.duoFace.add(s.duoGlow);
        s.duoSuck = new THREE.Group(); s.duoFace.add(s.duoSuck); s.duoSuck.position.z = 1;
        for(let n = 0; n < 3; n++){ const m = sprite([0xff7ae0, 0x7fd8ff, 0xffffff][n], 1, 0, ringTex()); s.duoSuck.add(m); }
        s.space.add(new THREE.HemisphereLight(0xcfe0ff, 0x302050, 1.1));
        const dl = new THREE.DirectionalLight(0xffffff, 1.6); dl.position.set(-60, 80, 120); s.space.add(dl);
        if(o.envTex) s.space.environment = o.envTex;
        duo.setFold(1);
      }

      // inside the comet: you fall through streaks of light
      s.tunnel = new THREE.Scene();
      s.tunnel.add(backdrop(0x3a1478, 0x1a0a44, 0x07031a));
      s.tunnel.add(new THREE.HemisphereLight(0xffc8ff, 0x2030a0, 1.0));
      const tk = new THREE.DirectionalLight(0x8fe3ff, 0.9); tk.position.set(2, 3, 4); s.tunnel.add(tk);
      const tp = new THREE.DirectionalLight(0xff5fd2, 0.8); tp.position.set(-3, -1, 2); s.tunnel.add(tp);
      s.tunRig = o.makeRig(); s.tunnel.add(s.tunRig.group);
      const NS = 380;
      s.lines = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial(Object.assign({ map: streakTex(), side: THREE.DoubleSide }, add(0xffffff, 0.95))), NS);
      s.lineData = [];
      const lc = new THREE.Color();
      for(let n = 0; n < NS; n++){ s.lineData.push({ x: 0, y: 0, z: -(5 + Math.pow(Math.random(), 0.8) * 70), w: 0.05 + Math.random() * 0.35, l: 8 + Math.random() * 40, v: 0.9 + Math.random() * 1.6, init: false }); lc.setHex(PAL[n % PAL.length]); if(n % 7 === 0) lc.setHex(0xffffff); s.lines.setColorAt(n, lc); }
      s.tunnel.add(s.lines);

      // the whirl of cloud you come out of
      s.vortex = new THREE.Scene();
      s.vortexQ = new THREE.Mesh(new THREE.PlaneGeometry(6, 3.6), new THREE.ShaderMaterial({
        depthWrite: false, uniforms: { time: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform float time; varying vec2 vUv;
          float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
          void main(){
            vec2 p = (vUv - 0.5) * vec2(3.0, 1.8); float r = length(p), a = atan(p.y, p.x);
            float s = a + 1.8 / (r + 0.3) - time * 1.7;
            vec2 q = vec2(cos(s), sin(s)) * (2.0 + r * 3.0);
            float b = n(q * 1.3 + r * 2.0) * 0.6 + n(q * 3.1 - time) * 0.4;
            vec3 col = mix(vec3(0.35, 0.5, 0.95), vec3(0.95, 0.97, 1.0), smoothstep(0.42, 0.85, b));
            col = mix(col, vec3(1.0, 0.45, 0.85), smoothstep(0.62, 0.95, n(q * 0.8 + 5.0)) * 0.55);
            col += smoothstep(0.7, 0.0, r) * 0.55;
            gl_FragColor = vec4(col * (0.6 + 0.55 * b), 1.0);
          }`,
      }));
      s.vortexQ.position.z = -1.6; s.vortex.add(s.vortexQ);
      s.vflare = plane(1, 1, streakTex(), 0xffffff, 0); s.vflare.rotation.z = Math.PI / 2; s.vflare.position.z = -1.5; s.vortex.add(s.vflare);
      s.vbolts = [];
      for(let n = 0; n < 3; n++){ const m = plane(0.25, 1.0, boltTex(1 + n), 0xffffff, 0); m.position.set(-0.35 + n * 0.35, -0.55, -1.4); s.vortex.add(m); s.vbolts.push(m); }
      return s;
    }

    // ---- every frame
    const tmp = new THREE.Object3D(), _c = new THREE.Color();
    let prepared = false, readyOK = false;
    function size(){ const s = R.getSize(new THREE.Vector2()); cam.aspect = s.x / Math.max(1, s.y); }
    function look(fov, px, py, pz, tx, ty, tz){ cam.fov = fov; cam.updateProjectionMatrix(); cam.position.set(px, py, pz); cam.up.set(0, 1, 0); cam.lookAt(tx, ty, tz); }
    function flicker(list, t, on, opMax){ list.forEach((m, i)=>{ const f = on && Math.sin(t * 47 + i * 9.1) > 0.1; m.material.opacity = f ? opMax * (0.6 + 0.4 * Math.random()) : 0; if(f && Math.random() < 0.25) m.material.map = boltTex((Math.random() * 4) | 0); }); }
    function emitTrail(at, k, size){ const s = S2; for(let i = 0; i < k; i++){ const m = s.trail[s.trailN++ % s.trail.length]; m.position.copy(at).add(new V3((Math.random() - 0.5) * size * 0.4, (Math.random() - 0.5) * size * 0.4, (Math.random() - 0.5) * size * 0.4)); m.userData.life = 1; m.userData.size = size * (0.6 + Math.random() * 0.8); } }
    function updTrail(dt){ S2.trail.forEach((m)=>{ const u = m.userData; if(u.life <= 0){ m.material.opacity = 0; return; } u.life -= dt * 1.25; m.material.opacity = Math.max(0, u.life) * 0.7; m.scale.setScalar(u.size * (0.3 + u.life * 0.7)); }); }
    const bez = (a, b, c, u)=> new V3().copy(a).multiplyScalar((1 - u) * (1 - u)).addScaledVector(b, 2 * u * (1 - u)).addScaledVector(c, u * u);

    cine.frame = function(dt, draw){
      if(cine.done) return;
      if(cine.stage === 1){ cine.t += dt; stage1(dt, cine.t, draw); return; }
      // the next match must be ready before the white lifts
      if(cine.t >= T.vortex && !readyOK){
        const r = o.ready();
        if(!r.done){ q('.white').style.opacity = '1'; q('.load').textContent = 'ENTERING THE ULTIMATE SHOWDOWN… ' + Math.round(r.pct || 0) + '%'; return; }
        readyOK = true; q('.load').textContent = '';
      }
      cine.t += dt;
      const t = cine.t, s = S2;
      if(!prepared && t >= T.tunnel){ prepared = true; o.prepare(); }
      // sounds and words
      [['hero', T.hero], ['ring', T.ring], ['clouds', T.clouds], ['burst', T.burst], ['above', T.above], ['comet', T.comet], ['plunge', T.plunge], ['tunnel', T.tunnel], ['portal', T.portal], ['star', T.flare], ['galaxy', T.galaxy], ['rays', T.rays], ['white', T.white], ['vortex', T.vortex], ['flare', T.flare2]].forEach(([n, at])=> cueAt('a' + n, at, ()=> o.audio.cue(n)));
      // what's drawn over it
      const tunnelUI = t > T.ui && t < T.uiEnd;
      show('.top2', tunnelUI); show('.lvl', tunnelUI); show('.note', tunnelUI); show('.btns', tunnelUI);
      let white = Math.max(1 - band(t, cine.t0 + 0.1, cine.t0 + 0.45), pulse(t, T.flash2, T.flash2 + 0.18, T.clouds + 0.12), band(t, T.white, T.vortex - 0.05) * (1 - band(t, T.vortex, T.vortex + 0.35)), band(t, T.flare2 + 0.15, T.end));
      q('.white').style.opacity = String(clamp(white, 0, 1));
      if(t >= T.end){ finish('continue'); return; }
      if(!draw) return;
      size();
      if(t < T.clouds){
        // ---- you, close up
        const k = band(t, T.hero, T.clouds);
        o.pose(s.heroRig, t, 'hero');
        s.heroBg.material.uniforms.time.value = t;
        if(!s.fit || t < T.hero + 0.4){
          const bx = new THREE.Box3().setFromObject(s.heroRig.group), H = Math.max(1, bx.max.y - bx.min.y), top = bx.max.y;
          s.fit = { H, top, chest: top - H * 0.3 };
          s.ring.position.y = s.fit.chest; s.ring.userData.k = H * 0.44 / 1.45;
          s.bubble.position.y = s.fit.chest; s.bubble.scale.setScalar(H * 0.52 / 1.55);
        }
        const rk = ease(band(t, T.ring, T.ring + 0.45));
        s.ring.scale.setScalar((0.4 + rk * 0.6) * (s.ring.userData.k || 1)); s.ring.rotation.z = t * 0.5;
        s.ring.children.forEach((m)=>{ if(m.material) m.material.opacity = rk * (m.isSprite ? 0.4 : 0.9); });
        flicker(s.bolts, t, t > T.ring + 0.15, 0.95);
        s.bubble.material.uniforms.k.value = ease(band(t, T.bubble, T.bubble + 0.4)); s.bubble.material.uniforms.time.value = t;
        // waist up: from a bit above your head down to your middle, slowly closer
        const F = s.fit, y0 = F.top - F.H * 0.72, y1 = F.top + F.H * 0.08, mid = (y0 + y1) / 2, dist = (y1 - y0) / 2 / Math.tan(20 * Math.PI / 180);
        look(40, Math.sin(t * 0.7) * 0.06 * F.H, mid - F.H * 0.05, dist * (1.08 - ease(k) * 0.12), 0, mid, 0);
        R.setRenderTarget(null); R.render(s.hero, cam);
      } else if(t < T.comet){
        // ---- the clouds
        const aT = t < T.burst, bT = !aT && t < T.above;
        s.puffs.visible = !(!aT && !bT); s.sea.visible = !aT && !bT; s.cloudStars.visible = !aT && !bT;
        s.beam.visible = aT; s.beamTip.visible = aT; s.burst.visible = bT; s.col.visible = !aT && !bT;
        s.cloudSky[0].visible = aT || bT; s.cloudSky[1].visible = !aT && !bT;
        if(aT){
          // looking up a beam of light through the clouds, lightning crackling along it
          const k = band(t, T.clouds, T.burst);
          const from = new V3(0, -30, 24), to = new V3(0, 120 + k * 180, -80 - k * 30);
          s.beam.position.copy(from); s.beam.quaternion.setFromUnitVectors(new V3(0, 1, 0), to.clone().sub(from).normalize()); s.beam.scale.set(1, from.distanceTo(to), 1);
          s.beamTip.position.copy(to); s.beamTip.scale.setScalar(16 + k * 10);
          s.cbolts.forEach((m, i)=>{ m.position.set(i % 2 ? 9 : -9, 18 + i * 10, 6 - i * 10); });
          flicker(s.cbolts, t, true, 0.9);
          look(58, 0, 0, 34, 0, 95, -60);
        } else if(bT){
          // it bursts in the clouds
          const k = band(t, T.burst, T.above);
          s.burst.position.set(0, 66, 14);
          s.burst.children.forEach((m, i)=>{ if(m.isSprite){ m.scale.setScalar((i ? 110 : 45) * (0.3 + ease(k * 2) * 0.9)); m.material.opacity = 1 - band(k, 0.6, 1) * 0.6; } else { m.scale.set(m.userData.w, m.userData.l * (0.2 + ease(k * 1.8) * 0.8), 1); m.material.opacity = 0.95 * (1 - band(k, 0.6, 1)); } });
          s.cbolts.forEach((m)=> m.material.opacity = 0);
          look(62, 0, 46, 90, 0, 78, -60);
        } else {
          // from above the clouds: the light bursts out of them and rises into the stars
          const k = band(t, T.above, T.comet), y = 6 + ease(k) * 220, x = k * k * 50;
          s.colHead.position.set(x, y, -40); s.colHead2.position.copy(s.colHead.position);
          [s.colTail, s.colTail2].forEach((m, i)=>{ m.position.set(x, y, -40); m.rotation.z = Math.atan2(x, y - 6) * 0.5; m.scale.set(i ? 16 : 7, Math.max(1, y - 4), 1); });
          s.cbolts.forEach((m)=> m.material.opacity = 0);
          look(58, -10, 60, 170, 10, 70, -40);
        }
        R.setRenderTarget(null); R.render(s.clouds, cam);
      } else if(t < T.tunnel){
        // ---- the comet in space
        s.star.visible = false; s.gal.visible = false; s.rays.visible = false; s.boom.material.opacity = 0;
        const cm = s.comet;
        if(t < T.track){
          // curving up across the stars
          const u = ease(band(t, T.comet, T.track)) * 0.85 + band(t, T.comet, T.track) * 0.15, P0 = new V3(-22, -60, -70), P1 = new V3(-6, 10, -70), P2 = new V3(36, 20, -76);
          const p = bez(P0, P1, P2, u), d = bez(P0, P1, P2, Math.min(1, u + 0.02)).sub(p).normalize();
          cm.position.copy(p); aim(cm, -d.x, -d.y, 4, 26 + u * 30);
          emitTrail(p, 10, 9); updTrail(dt);
          look(55, 0, 0, 0, 0, 0, -100);
        } else {
          // right beside it, then into it
          const k = band(t, T.track, T.plunge), pk = ease(band(t, T.plunge, T.tunnel));
          updTrail(dt * 3);
          cm.position.set(14 - k * 2, -1 + k, -42); aim(cm, -1, 0.14, 4 + pk * 6, 70 + k * 10 + pk * 40);
          const camZ = pk * 34, camX = pk * 10;
          look(60 + pk * 45, camX, -0.5 + pk * 0.5, -camZ, camX + 10 - pk * 9, -0.6, -42 - camZ);
        }
        R.setRenderTarget(null); R.render(s.space, cam);
      } else if(t < T.portal){
        // ---- inside the comet: falling through streaks of light
        const k = band(t, T.tunnel, T.portal), fill = 1 - band(t, T.tunnel, T.tunnel + 0.6) + band(t, T.away + 0.4, T.portal);
        look(60, 0, 0, 0, 0, 0, -10);
        const dx = 0.5, dy = -0.866, ang = Math.atan2(-dx, dy), th = Math.tan(cam.fov * Math.PI / 360);
        s.lineData.forEach((d, n)=>{
          const hh = -d.z * th + d.l, hw = -d.z * th * cam.aspect + d.l;
          if(!d.init){ d.x = (Math.random() * 2 - 1) * hw; d.y = (Math.random() * 2 - 1) * hh; d.init = true; }
          const sp = d.v * -d.z * (1.6 + fill * 2.5);
          d.x -= dx * sp * dt; d.y -= dy * sp * dt;
          if(d.x < -hw || d.y > hh){ if(Math.random() < 0.5){ d.x = hw; d.y = (Math.random() * 2 - 1) * hh; } else { d.y = -hh; d.x = (Math.random() * 2 - 1) * hw; } }
          tmp.position.set(d.x, d.y, d.z); tmp.rotation.set(0, 0, ang); tmp.scale.set(d.w * (1 + fill * 2), d.l * (1 + fill), 1); tmp.updateMatrix(); s.lines.setMatrixAt(n, tmp.matrix);
        });
        s.lines.instanceMatrix.needsUpdate = true;
        const away = ease(band(t, T.away, T.portal));
        s.tunRig.group.position.set(-1.1 + Math.sin(t * 0.6) * 0.15 + away * 6, -0.55 + Math.sin(t * 0.8) * 0.12 + away * 4, -4.6 - away * 18);
        s.tunRig.group.rotation.set(0.25 + Math.sin(t * 0.5) * 0.15, 0.55 + Math.sin(t * 0.35) * 0.25 + away * 2, -0.35 + Math.sin(t * 0.45) * 0.12);
        o.pose(s.tunRig, t, 'fall');
        R.setRenderTarget(null); R.render(s.tunnel, cam);
      } else if(t < T.vortex){
        // ---- the comet flies at a star; the star bursts into an ∞ galaxy; the tail turns to rays; in it goes
        const cm = s.comet, G = s.G;
        s.star.visible = !s.duo; s.gal.visible = !s.duo; s.rays.visible = true;
        const sk = ease(band(t, T.star, T.flare)), fk = pulse(t, T.flare - 0.1, T.flare + 0.25, T.ring2 + 0.6);
        s.starCore.scale.setScalar(1 + sk * 5 + fk * 8); s.starGlow.scale.setScalar(3 + sk * 12 + fk * 30); s.starGlow.material.opacity = 0.5 + sk * 0.4;
        s.starCore.material.opacity = 1 - band(t, T.galaxy + 0.6, T.rays) * 0.6;
        s.flare.children.forEach((m)=> m.material.opacity = fk * 0.95); s.flare.rotation.z = t * 0.2;
        const rk = band(t, T.ring2, T.galaxy + 0.5);
        s.ring2.scale.setScalar(10 + ease(rk) * 40); s.ring2.rotation.z += dt * 1.5;
        const sh = pulse(t, T.ring2 - 0.1, T.ring2 + 0.5, T.galaxy + 0.6);
        s.shell.scale.setScalar(22 + ease(rk) * 70); s.shell.material.opacity = sh * 0.7; s.shell2.scale.setScalar(30 + ease(rk) * 80); s.shell2.material.opacity = sh * 0.35;
        s.starGlow.scale.multiplyScalar(1 + pulse(t, T.ring2, T.ring2 + 0.5, T.galaxy + 0.4) * 1.6);
        s.ring2.children.forEach((m)=> m.material.opacity = pulse(t, T.ring2, T.ring2 + 0.4, T.galaxy + 0.6) * 0.9);
        const gk = ease(band(t, T.galaxy, T.galaxy + 0.9));
        s.gal.scale.setScalar(0.15 + gk * 0.85); s.galPts.material.opacity = gk; s.galSpin.rotation.z = t * 0.12;
        s.galLobes.forEach((m)=> m.material.opacity = gk * 0.5); s.galCore.material.opacity = gk; s.galCore.scale.setScalar(12 + gk * 8);
        // the comet: cruising, then diving into the middle of the ∞
        const dk = ease(band(t, T.rays, T.white + 0.3));
        const p = new V3(lerp(-30, -14, band(t, T.portal, T.rays)), lerp(-2, -6, band(t, T.portal, T.rays)), -100).lerp(G, dk);
        cm.position.copy(p); aim(cm, -1, 0.42, 4.5 - dk * 2, 150 * (1 - dk * 0.5));
        cm.userData.fan.children.forEach((m)=> m.material.opacity = m.userData.op * (1 - dk * 0.6));
        emitTrail(p, 3, 5); updTrail(dt);
        const ray = band(t, T.rays, T.rays + 0.6);
        s.rays.position.copy(p); s.rays.rotation.z = Math.atan2(-1, -0.5);
        s.rays.children.forEach((m, i)=> m.material.opacity = m.userData.op * ray * (0.75 + 0.25 * Math.sin(t * 9 + i)));
        const bk = band(t, T.white - 0.2, T.vortex);
        s.boom.position.copy(G); s.boom.scale.setScalar(10 + bk * bk * 900); s.boom.material.opacity = bk;
        look(60, Math.sin(t * 0.3) * 2, Math.cos(t * 0.25), 0, 6 + Math.sin(t * 0.3) * 2, -4, -100);
        if(s.duo){
          // ---- the iPhone Duo: there it is, closed, turning — it opens up — and pulls you into its screen
          const ak = ease(band(t, T.portal, T.flare)), ok = ease(band(t, T.flare, T.galaxy + 0.4)), suck = ease(band(t, T.galaxy + 0.4, T.white + 0.2));
          s.duo.scale.setScalar(0.25 + ak * 0.45 + ok * 0.3 + suck * 0.9);
          s.duoFace.rotation.z = (1 - ok) * Math.sin(t * 0.8) * 0.35;
          s.duo.rotation.y = (1 - ok) * (t - T.portal) * 0.9;
          duo.setFold(1 - ok);
          duo.screens.forEach(m=> m.emissiveIntensity = 0.7 + ok * 0.8 + suck * 3);
          s.duoGlow.scale.set(70 + ok * 30 + suck * 80, 50 + ok * 20 + suck * 60, 1); s.duoGlow.material.opacity = 0.25 + ak * 0.25 + suck * 0.5;
          s.duoSuck.children.forEach((m, i)=>{ const ph = (t * (0.9 + i * 0.35) + i / 3) % 1; m.scale.setScalar(lerp(46, 4, ph) * (0.6 + suck)); m.material.opacity = suck > 0 ? (1 - ph) * Math.min(1, suck * 3) * 0.8 : 0; m.material.rotation = t * (2 + i); });
          s.starGlow.material.opacity = 0;
          if(t >= T.flare && !cues.duocap){ cues.duocap = true; show('.duocap', true); o.audio.cue('ring'); }
          if(t >= T.white - 0.4 && cues.duocap && !cues.duocapOff){ cues.duocapOff = true; show('.duocap', false); }
          // (the camera is drawn in towards the screen, too)
          const n = new V3(0, 1, 0).sub(G).normalize();
          if(suck > 0){ const cp = new V3(0, 1, 0).lerp(G.clone().addScaledVector(n, 22), suck); cam.position.copy(cp); cam.lookAt(G); }
        }
        R.setRenderTarget(null); R.render(s.space, cam);
      } else {
        // ---- a whirl of cloud, a flash of light — and you're coming down into the next match
        s.vortexQ.material.uniforms.time.value = t;
        const fk = band(t, T.flare2, T.end);
        s.vflare.scale.set(0.05 + fk * 0.25, 1.2 + fk * 4, 1); s.vflare.material.opacity = fk;
        flicker(s.vbolts, t, fk > 0.1, 0.9);
        look(60, 0, 0, 0, 0, 0, -1);
        R.setRenderTarget(null); R.render(s.vortex, cam);
      }
    };
    function finish(choice){
      if(cine.done) return;
      cine.done = true; cine.choice = choice;
      o.onChoice(choice, cine);
    }
    function dispose(root){ root.traverse(n=>{ if(n.geometry) n.geometry.dispose(); if(n.material && n.material.dispose) n.material.dispose(); }); }
    let gone = false;
    cine.dispose3d = function(){
      if(gone) return; gone = true;
      if(fx1.parent) fx1.parent.remove(fx1); dispose(fx1);
      if(S2) [S2.hero, S2.clouds, S2.space, S2.tunnel, S2.vortex].forEach(dispose);
    };
    cine.dispose = function(){ cine.dispose3d(); ui.remove(); };
    cine.white = (on)=>{ q('.white').style.opacity = on ? '1' : '0'; };
    cine.loading = (txt)=>{ q('.load').textContent = txt; };
    // the white fades away to show where you're coming down
    // carrying on a run from the lobby: no win this time, so the cutscene starts in space
    cine.t0 = T.hero;
    if(resume){
      cine.t0 = cine.t = T.comet;
      enterStage2();
      // (the sounds of the shots before it don't all play at once)
      ['hero', 'ring', 'clouds', 'burst', 'above'].forEach(n=> cues['a' + n] = true);
    }
    cine.fadeOut = function(){ cine.dispose3d(); ui.classList.add('fade'); q('.load').textContent = ''; q('.white').style.opacity = '0'; ['.top2', '.lvl', '.note', '.btns'].forEach(k=> show(k, false)); setTimeout(()=> ui.remove(), 900); };
    return cine;
  };
})();
