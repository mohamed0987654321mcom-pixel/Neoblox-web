// rbx/meteor.js — the Meteor Drop: how you travel from a lobby portal into a game.
//   1. Launch: you shoot straight up out of the portal in a beam of light.
//   2. Space (the loading screen): your own avatar, head-first, wrapped in fire, falls from
//      orbit through the atmosphere toward a planet — sparks, smoke, the glow on your body,
//      stars giving way to blue sky, then you punch through the clouds. The game's name, a picture
//      of it, your altitude and speed, and a progress bar. (Tap / click / Space skips ahead.)
//   3. Landing: in the game you come in from the sky as a fireball and slam into the spawn —
//      white flash, shockwave, dust, flying rubble, a glowing scorch mark, the camera shakes —
//      and you get up from a superhero landing.
// It has its own little renderer for the space scene; the game is built while you're in space.
'use strict';
(function(){
  const M = window.NeoMeteor = {};
  const TAU = Math.PI * 2, V3 = THREE.Vector3;
  const low = ()=> (typeof isTouchDevice === 'function' && isTouchDevice());
  const vol = ()=> (App.settings && App.settings.volume !== undefined) ? App.settings.volume : 1;
  const clamp = (v, a, b)=> Math.max(a, Math.min(b, v));
  const sm = (a, b, x)=>{ const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const rr = (a, b)=> a + Math.random() * (b - a);
  const UP = new V3(0, 1, 0);
  const SPACE_T = 4.8;      // seconds in space
  const LAND_T = 1.6;       // the fall in the game
  const POSE_T = 0.7;       // the superhero landing before you can move

  let state = 'idle';       // idle | launch | space | land | after
  let trip = null;          // this trip: { ref, enter, info, ... }
  let afterFx = [];         // effects still playing after you got control back

  // ================================================================== shared bits
  const NOISE = `
    float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float vnoise(vec3 x){
      vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(h31(i), h31(i + vec3(1.0, 0.0, 0.0)), f.x), mix(h31(i + vec3(0.0, 1.0, 0.0)), h31(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
                 mix(mix(h31(i + vec3(0.0, 0.0, 1.0)), h31(i + vec3(1.0, 0.0, 1.0)), f.x), mix(h31(i + vec3(0.0, 1.0, 1.0)), h31(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
    }
    float fbm(vec3 p){ float a = 0.5, s = 0.0; for(int i = 0; i < 4; i++){ s += a * vnoise(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }`;

  // A fireball: the glowing shock wave in front, a long flame trail behind, a hot core and an
  // orange light. Its local +Y is the way the flames stream (opposite to where it's going).
  // (daylight: normal blending, so the fire stays orange against a bright sky instead of washing out)
  function fireball(scale, daylight){
    const g = new THREE.Group();
    const BL = daylight ? THREE.NormalBlending : THREE.AdditiveBlending;
    const U = { uTime: { value: 0 }, uI: { value: 1 } };
    const vs = `varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vUv;
      void main(){ vP = position; vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
    const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), new THREE.ShaderMaterial({
      uniforms: U, transparent: true, depthWrite: false, blending: BL, vertexShader: vs, defines: daylight ? { DAY: '' } : {},
      fragmentShader: `uniform float uTime; uniform float uI; varying vec3 vN; varying vec3 vV; varying vec3 vP; ${NOISE}
        void main(){
          float fres = pow(1.0 - abs(dot(vN, vV)), 1.5);
          float lead = smoothstep(0.3, -1.0, vP.y);                 // the front of it is the hottest
          float n = fbm(vP * 2.4 + vec3(0.0, uTime * 3.2, uTime * 0.7));
          vec3 hot = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.86, 0.55), lead);
          #ifdef DAY
            // in daylight: a solid, glowing ball of fire (you're a dark shape inside it)
            vec3 c = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.9, 0.6), (1.0 - fres) * 0.8 + lead * 0.3);
            gl_FragColor = vec4(c, clamp((0.55 + fres * 0.5) * (0.55 + 0.6 * n), 0.0, 0.95) * uI);
          #else
            gl_FragColor = vec4(hot, clamp((pow(fres, 1.4) * 1.05 + lead * fres * 0.5) * (0.35 + 0.9 * n), 0.0, 1.0) * uI);
          #endif
        }`,
    }));
    shell.scale.set(1.3, 1.75, 1.3).multiplyScalar(scale); shell.position.y = -0.15 * scale;
    g.add(shell);
    const trail = (radius, len, colA, colB, colC, speed)=>{
      const geo = new THREE.CylinderGeometry(0.16, 1, 1, 28, 12, true); geo.translate(0, 0.5, 0);
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        defines: daylight ? { DAY: '' } : {},
        uniforms: Object.assign({ uA: { value: new THREE.Color(colA) }, uB: { value: new THREE.Color(colB) }, uC: { value: new THREE.Color(colC) }, uSp: { value: speed } }, U),
        transparent: true, depthWrite: false, blending: BL, side: THREE.DoubleSide, vertexShader: vs,
        fragmentShader: `uniform float uTime; uniform float uI; uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform float uSp;
          varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vUv; ${NOISE}
          void main(){
            float y = vP.y;                                            // 0 at the fireball, 1 at the end of the trail
            float n = fbm(vec3(vP.x * 3.0, y * 7.0 - uTime * uSp, vP.z * 3.0));
            float body = 1.0 - smoothstep(0.02, 1.0, y + (n - 0.5) * 0.55);
            float face = 0.3 + 0.7 * pow(abs(dot(vN, vV)), 1.3);        // soft edges, bright through the middle
            vec3 col = mix(uA, uB, smoothstep(0.0, 0.3, y)); col = mix(col, uC, smoothstep(0.3, 0.8, y));
            #ifdef DAY
              gl_FragColor = vec4(col, clamp(body * face * (0.6 + 0.9 * n) * 1.5, 0.0, 0.95) * uI);
            #else
              gl_FragColor = vec4(col, clamp(body * face * (0.4 + 0.85 * n), 0.0, 1.0) * uI);
            #endif
          }`,
      }));
      m.scale.set(radius * scale, len * scale, radius * scale); m.position.y = 0.35 * scale;
      return m;
    };
    const outer = trail(1.45, 11, 0xffe2a8, 0xff6f1a, 0x7a1605, 5.5), inner = trail(0.75, 5.5, 0xfff4d6, 0xffc060, 0xff5a10, 8);
    g.add(outer); g.add(inner);
    const light = new THREE.PointLight(0xff7a2a, 3.2, 16 * scale, 2); light.position.y = -0.8 * scale; g.add(light);
    g.userData = { U, light, outer, inner, scale };
    g.update = (t, I, stretch)=>{
      U.uTime.value = t; U.uI.value = I;
      outer.scale.y = 11 * scale * (0.6 + 0.6 * (stretch === undefined ? 1 : stretch)) * (0.92 + 0.08 * Math.sin(t * 23));
      inner.scale.y = 5.5 * scale * (0.65 + 0.5 * (stretch === undefined ? 1 : stretch));
      light.intensity = 3.2 * I * (0.85 + 0.15 * Math.sin(t * 31));
    };
    return g;
  }

  // particles: sparks (glowing, added on top) or smoke and dust (soft, see-through)
  function particles(scene, max, additive){
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(max * 3), col = new Float32Array(max * 3), siz = new Float32Array(max), alp = new Float32Array(max);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aCol', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(siz, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alp, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uPx: { value: 600 } },
      vertexShader: `attribute vec3 aCol; attribute float aSize; attribute float aAlpha; uniform float uPx; varying vec3 vC; varying float vA;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(aSize * uPx / max(-mv.z, 0.05), 1.0, 300.0); vC = aCol; vA = aAlpha; }`,
      fragmentShader: `varying vec3 vC; varying float vA;
        void main(){ vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p); if(r > 1.0) discard; float a = ${additive ? 'exp(-r * 2.6)' : 'exp(-r * 2.4) * (1.0 - r)'}; gl_FragColor = vec4(vC, a * vA); }`,
    });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = additive ? 6 : 5;
    scene.add(pts);
    const P = [];
    const _v = new THREE.Vector2();
    return {
      add(x, y, z, vx, vy, vz, o){ if(P.length >= max) P.shift(); P.push({ x, y, z, vx, vy, vz, age: 0, life: o.life || 1, s0: o.s0 || 0.2, s1: o.s1 === undefined ? (o.s0 || 0.2) : o.s1, a: o.a || 1, c: o.c || [1, 1, 1], g: o.g || 0, drag: o.drag || 0, floor: o.floor }); },
      update(dt, camera, renderer){
        let n = 0;
        for(let i = P.length - 1; i >= 0; i--){ const q = P[i]; q.age += dt; if(q.age >= q.life) P.splice(i, 1); }
        for(const q of P){
          q.vy -= q.g * dt; const d = Math.max(0, 1 - q.drag * dt); q.vx *= d; q.vy *= d; q.vz *= d;
          q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
          if(q.floor !== undefined && q.y < q.floor){ q.y = q.floor; q.vy = Math.abs(q.vy) * 0.2; }
          const k = q.age / q.life;
          pos[n*3] = q.x; pos[n*3+1] = q.y; pos[n*3+2] = q.z;
          col[n*3] = q.c[0]; col[n*3+1] = q.c[1]; col[n*3+2] = q.c[2];
          siz[n] = q.s0 + (q.s1 - q.s0) * k;
          alp[n] = q.a * Math.min(1, k * 8) * (1 - k);
          n++;
        }
        geo.setDrawRange(0, n);
        if(n){ ['position', 'aCol', 'aSize', 'aAlpha'].forEach(a=> geo.attributes[a].needsUpdate = true); }
        if(camera && renderer){ renderer.getDrawingBufferSize(_v); mat.uniforms.uPx.value = _v.y / (2 * Math.tan(camera.fov * Math.PI / 360)); }
      },
      count: ()=> P.length,
      dispose(){ if(pts.parent) pts.parent.remove(pts); geo.dispose(); mat.dispose(); },
    };
  }
  function puffTexture(){
    if(puffTexture.t) return puffTexture.t;
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    for(let i = 0; i < 26; i++){
      const px = 64 + rr(-30, 30), py = 64 + rr(-22, 22), r = rr(18, 40);
      const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill();
    }
    puffTexture.t = new THREE.CanvasTexture(c); return puffTexture.t;
  }

  // ================================================================== sound
  function ac(){ try{ return typeof actx === 'function' ? actx() : null; }catch(e){ return null; } }
  let nbuf = null;
  function noise(ctx){
    if(nbuf) return nbuf;
    nbuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate); const d = nbuf.getChannelData(0); let b = 0;
    for(let i = 0; i < d.length; i++){ const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = w * 0.4 + b * 3; }
    return nbuf;
  }
  function env(ctx, node, t0, peak, a, dcy){ const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * vol()), t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + dcy); node.connect(g); g.connect(ctx.destination); return g; }
  function whoosh(){
    const ctx = ac(); if(!ctx) return; const t0 = ctx.currentTime;
    try{
      const s = ctx.createBufferSource(); s.buffer = noise(ctx); const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
      f.frequency.setValueAtTime(300, t0); f.frequency.exponentialRampToValueAtTime(3200, t0 + 0.85); s.connect(f); env(ctx, f, t0, 0.35, 0.25, 0.75); s.start(t0); s.stop(t0 + 1.2);
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(180, t0); o.frequency.exponentialRampToValueAtTime(950, t0 + 0.8); env(ctx, o, t0, 0.06, 0.1, 0.8); o.start(t0); o.stop(t0 + 1);
    }catch(e){}
  }
  let roar = null;
  function roarSet(level){
    const ctx = ac(); if(!ctx) return;
    try{
      if(!roar){
        if(level < 0.01) return;
        const s = ctx.createBufferSource(); s.buffer = noise(ctx); s.loop = true;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380;
        const g = ctx.createGain(); g.gain.value = 0;
        const s2 = ctx.createBufferSource(); s2.buffer = noise(ctx); s2.loop = true; s2.playbackRate.value = 1.3;
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1600; bp.Q.value = 0.7;
        const g2 = ctx.createGain(); g2.gain.value = 0;
        s.connect(lp); lp.connect(g); g.connect(ctx.destination); s2.connect(bp); bp.connect(g2); g2.connect(ctx.destination);
        s.start(); s2.start();
        roar = { s, s2, g, g2, lp };
      }
      const now = ctx.currentTime;
      roar.g.gain.setTargetAtTime(0.42 * level * vol(), now, 0.12);
      roar.g2.gain.setTargetAtTime(0.1 * level * (0.6 + 0.4 * Math.random()) * vol(), now, 0.05);   // crackle
      roar.lp.frequency.setTargetAtTime(260 + 520 * level, now, 0.2);
    }catch(e){}
  }
  function roarStop(){ if(!roar) return; try{ const ctx = ac(); roar.g.gain.setTargetAtTime(0, ctx.currentTime, 0.15); roar.g2.gain.setTargetAtTime(0, ctx.currentTime, 0.1); const r = roar; setTimeout(()=>{ try{ r.s.stop(); r.s2.stop(); }catch(e){} }, 900); }catch(e){} roar = null; }
  function boom(){
    const ctx = ac(); if(!ctx) return; const t0 = ctx.currentTime;
    try{
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(95, t0); o.frequency.exponentialRampToValueAtTime(26, t0 + 1.0); env(ctx, o, t0, 0.7, 0.01, 1.2); o.start(t0); o.stop(t0 + 1.3);
      const s = ctx.createBufferSource(); s.buffer = noise(ctx); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t0); lp.frequency.exponentialRampToValueAtTime(140, t0 + 1.3);
      s.connect(lp); env(ctx, lp, t0, 0.55, 0.008, 1.5); s.start(t0); s.stop(t0 + 1.7);
      const c = ctx.createBufferSource(); c.buffer = noise(ctx); const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2200;
      c.connect(hp); env(ctx, hp, t0, 0.3, 0.003, 0.18); c.start(t0); c.stop(t0 + 0.3);
      // rubble pattering down
      for(let i = 0; i < 9; i++){ const tt = t0 + 0.35 + Math.random() * 0.9, r = ctx.createBufferSource(); r.buffer = noise(ctx); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = rr(700, 2400); bp.Q.value = 2; r.connect(bp); env(ctx, bp, tt, rr(0.03, 0.08), 0.004, 0.08); r.start(tt, Math.random() * 2); r.stop(tt + 0.15); }
    }catch(e){}
  }

  // ================================================================== the screen (DOM)
  let ui = null;
  const $ = (id)=> document.getElementById(id);
  function ensureUi(){
    if(ui) return ui;
    ui = document.createElement('div'); ui.id = 'nmUi'; ui.hidden = true;
    ui.innerHTML = `
      <canvas id="nmCanvas"></canvas>
      <div class="nm-vig"></div>
      <div class="nm-top">
        <div class="nm-tag">☄️ METEOR DROP</div>
        <div class="nm-name" id="nmName">Sky Rush</div>
        <div class="nm-by" id="nmBy">Neoblox original</div>
      </div>
      <div class="nm-stats">
        <div><small>TO THE PORTAL</small><b id="nmAlt">120</b><small>km</small></div>
        <div><small>SPEED</small><b id="nmSpd">0</b><small>km/h</small></div>
        <div class="nm-heat"><small>PORTAL PULL</small><b id="nmHeat">0</b><small>%</small></div>
      </div>
      <div class="nm-card" id="nmCard"><img id="nmPic" alt=""></div>
      <div class="nm-bottom">
        <div class="nm-msg" id="nmMsg">Leaving the lobby…</div>
        <div class="nm-bar"><i id="nmBar"></i></div>
        <div class="nm-skip" id="nmSkip">${(typeof isTouchDevice === 'function' && isTouchDevice()) ? 'Tap' : 'Click or press Space'} to skip</div>
      </div>`;
    document.body.appendChild(ui);
    const fl = document.createElement('div'); fl.id = 'nmFlash'; document.body.appendChild(fl);
    const skip = (e)=>{ if(state !== 'space') return; if(e && e.type === 'keydown' && !(e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape')) return; if(e) e.preventDefault(); M.skip(); };
    ui.addEventListener('pointerdown', skip);
    // while you're in space, the game underneath doesn't get your keys
    window.addEventListener('keydown', (e)=>{ if(state === 'space' || state === 'launch' || state === 'land'){ if(state === 'space') skip(e); e.stopPropagation(); } }, true);
    return ui;
  }
  function flash(to, secs){ const f = $('nmFlash'); if(!f) return; f.style.transition = 'opacity ' + (secs || 0.3) + 's ease'; f.style.opacity = String(to); }

  // ================================================================== portals
  // a swirling energy portal (a disc facing +Z before you turn it); day = normal blending for a
  // bright sky, otherwise it glows (added on top)
  function vortexMaterial(color, day){
    return new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uCol: { value: new THREE.Color(color) }, uI: { value: 1 }, uOpen: { value: 1 } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: day ? THREE.NormalBlending : THREE.AdditiveBlending,
      defines: day ? { DAY: '' } : {},
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uTime; uniform vec3 uCol; uniform float uI; uniform float uOpen; varying vec2 vUv; ${NOISE}
        void main(){
          vec2 p = (vUv * 2.0 - 1.0) / max(uOpen, 0.001); float r = length(p);
          if(r > 1.0) discard;
          float a = atan(p.y, p.x);
          float tw = a + 3.2 / (r + 0.18) - uTime * 1.7;             // twisted harder toward the middle
          float arms = 0.5 + 0.5 * sin(tw * 3.0);
          float n = fbm(vec3(cos(tw) * r * 3.5, sin(tw) * r * 3.5, uTime * 0.35));
          float edge = smoothstep(1.0, 0.82, r);
          float rim = exp(-pow((r - 0.84) / 0.055, 2.0));
          float core = smoothstep(0.42, 0.0, r);
          float sw = (arms * 0.5 + n * 0.75) * edge * (0.35 + 0.65 * smoothstep(0.05, 0.7, r));
          vec3 col = mix(uCol * (0.6 + 0.6 * n), vec3(1.0), core * 0.95 + rim * 0.35);
          float g = sw + rim * 1.3 + core * 1.4;
          #ifdef DAY
            col = mix(uCol * 0.55, col, 0.6 + 0.4 * n);
            gl_FragColor = vec4(col, clamp(g * 1.1 + 0.25 * edge, 0.0, 1.0) * uI);
          #else
            gl_FragColor = vec4(col, clamp(g, 0.0, 1.0) * uI);
          #endif
        }`,
    });
  }
  // streams of light spiralling into a portal (all worked out on the graphics card)
  function accretion(color, R, n){
    const geo = new THREE.BufferGeometry(), seed = new Float32Array(n * 4), pos = new Float32Array(n * 3);
    for(let i = 0; i < n; i++){ seed[i*4] = Math.random() * TAU; seed[i*4+1] = rr(0.7, 1.9); seed[i*4+2] = rr(0.12, 0.35); seed[i*4+3] = Math.random(); }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    const m = new THREE.Points(geo, new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uR: { value: R }, uCol: { value: new THREE.Color(color) }, uPx: { value: 600 }, uI: { value: 1 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec4 aSeed; uniform float uTime; uniform float uR; uniform float uPx; varying float vK;
        void main(){
          float ph = fract(uTime * aSeed.z + aSeed.w);
          float r = uR * aSeed.y * (1.0 - ph * 0.96);
          float a = aSeed.x + ph * 7.0 + uTime * 0.25;
          vec3 p = vec3(cos(a) * r, (1.0 - ph) * (aSeed.y - 0.7) * 6.0, sin(a) * r);
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
          vK = ph; gl_PointSize = clamp((0.14 + ph * 0.32) * uPx / max(-mv.z, 0.1), 1.0, 14.0);
        }`,
      fragmentShader: `uniform vec3 uCol; uniform float uI; varying float vK;
        void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); if(d > 1.0) discard; gl_FragColor = vec4(mix(uCol, vec3(1.0), vK * 0.8), exp(-d * 3.0) * (0.35 + 0.65 * vK) * uI); }`,
    }));
    m.frustumCulled = false;
    return m;
  }
  // the tunnel of light on the far side of the portal
  function warpTunnel(color){
    const geo = new THREE.CylinderGeometry(7, 7, 420, 64, 1, true);
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uCol: { value: new THREE.Color(color) }, uI: { value: 0 } },
      transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uTime; uniform vec3 uCol; uniform float uI; varying vec2 vUv; ${NOISE}
        void main(){
          float ang = vUv.x * 6.2831853;
          float n = vnoise(vec3(cos(ang) * 9.0, sin(ang) * 9.0, vUv.y * 30.0 + uTime * 26.0));
          float m = vnoise(vec3(cos(ang) * 3.0, sin(ang) * 3.0, vUv.y * 8.0 + uTime * 9.0));
          float streak = smoothstep(0.55, 0.95, n);
          vec3 col = mix(uCol, vec3(1.0), streak * 0.85);
          gl_FragColor = vec4(col, (0.12 + 0.3 * m + streak * 0.9) * uI);
        }`,
    }));
    m.frustumCulled = false;
    return m;
  }
  // the game's colour (its island's colour in Lobby Avenue Ultimate)
  function gameColor(key){
    try{ const is = window.NeoUltimate && NeoUltimate.World && NeoUltimate.World.islands.find(i=> i.key === key); if(is && is.color) return is.color; }catch(e){}
    return key === 'sky' ? 0xff5c72 : key === 'battle' ? 0xffd23f : 0x4de3ff;
  }

  // ================================================================== space (its own renderer)
  let SP = null;
  function buildSpace(){
    const canvas = $('nmCanvas');
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, low() ? 1.5 : 2));
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x01020a);
    const cam = new THREE.PerspectiveCamera(62, 1, 0.1, 6000);
    // stars
    const sp = [], sc = [];
    for(let i = 0; i < 1600; i++){
      const v = new V3(rr(-1, 1), rr(-0.15, 1), rr(-1, 1)).normalize().multiplyScalar(3000); sp.push(v.x, v.y, v.z);
      const w = Math.random(), b = 0.5 + Math.random() * 0.5; sc.push(b * (w < 0.2 ? 0.8 : 1), b * (w < 0.2 ? 0.88 : w > 0.9 ? 0.85 : 1), b);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }));
    scene.add(stars);
    // deep space: faint coloured nebula behind the stars
    const neb = new THREE.Mesh(new THREE.SphereGeometry(3200, 48, 24), new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Color(0x7c5cff) } }, side: THREE.BackSide, depthWrite: false,
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uCol; varying vec3 vD; ${NOISE}
        void main(){
          float n = fbm(vD * 2.2), m = fbm(vD * 5.0 + 3.0);
          vec3 c = vec3(0.004, 0.008, 0.03) + uCol * pow(n, 2.6) * 0.32 + vec3(0.1, 0.18, 0.4) * pow(m, 3.0) * 0.28;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    neb.renderOrder = -2; scene.add(neb);
    stars.renderOrder = -1;
    // the portal you fall into: a swirling disc of energy in the game's colour, a blazing rim,
    // a white-hot heart, streams of light spiralling in, and a tunnel of light on the other side
    const portal = new THREE.Group(); scene.add(portal);
    const PR = 42;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(PR, 96), vortexMaterial(0x7c5cff, false));
    disc.rotation.x = -Math.PI / 2; portal.add(disc);
    const halo = new THREE.Mesh(new THREE.CircleGeometry(PR * 1.6, 64), new THREE.ShaderMaterial({
      uniforms: { uCol: disc.material.uniforms.uCol, uI: disc.material.uniforms.uI }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec3 uCol; uniform float uI; varying vec2 vUv; void main(){ float r = length(vUv * 2.0 - 1.0); gl_FragColor = vec4(uCol, smoothstep(1.0, 0.55, r) * smoothstep(0.35, 0.62, r) * 0.45 * uI); }`,
    }));
    halo.rotation.x = -Math.PI / 2; halo.position.y = -0.3; portal.add(halo);
    const swirl = accretion(0x7c5cff, PR, low() ? 700 : 1500); portal.add(swirl);
    const glow = new THREE.PointLight(0x7c5cff, 0, 120, 1.6); scene.add(glow);
    const tunnel = warpTunnel(0x7c5cff); tunnel.visible = false; scene.add(tunnel);
    scene.add(new THREE.HemisphereLight(0xb8c8ff, 0x10081c, 0.5));
    const sunL = new THREE.DirectionalLight(0xfff1dc, 0.9); sunL.position.set(30, 40, 50); scene.add(sunL);
    // you: no fire in empty space (no air to burn) — a glow of the portal's energy instead
    const holder = new THREE.Group(); scene.add(holder);
    const fire = fireball(1); fire.visible = false; scene.add(fire);
    const aura = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Color(0x7c5cff) }, uI: { value: 0.3 }, uTime: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP = position; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uCol; uniform float uI; uniform float uTime; varying vec3 vN; varying vec3 vV; varying vec3 vP; ${NOISE}
        void main(){ float fres = pow(1.0 - abs(dot(vN, vV)), 2.2); float n = fbm(vP * 3.0 + vec3(0.0, uTime * 2.5, 0.0));
          gl_FragColor = vec4(mix(uCol, vec3(1.0), fres * 0.35), clamp(fres * (0.45 + 0.8 * n), 0.0, 1.0) * uI); }`,
    }));
    aura.scale.set(0.85, 1.45, 0.85); scene.add(aura);
    const embers = particles(scene, low() ? 140 : 260, true), smoke = particles(scene, low() ? 60 : 110, false);
    // dust streaking past
    const N = 140, dp = new Float32Array(N * 6), seeds = [];
    for(let i = 0; i < N; i++) seeds.push({ p: new V3(rr(-30, 30), rr(-60, 60), rr(-30, 12)), l: rr(1.5, 5) });
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3).setUsage(THREE.DynamicDrawUsage));
    const dust = new THREE.LineSegments(dg, new THREE.LineBasicMaterial({ color: 0xcfe3ff, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    dust.frustumCulled = false; scene.add(dust);
    SP = { r, scene, cam, stars, neb, portal, disc, halo, swirl, glow, tunnel, PR, holder, fire, aura, embers, smoke, dust, seeds, col: [0.5, 0.4, 1], size: new THREE.Vector2() };
  }
  function setAvatar(){
    SP.holder.children.slice().forEach(c=> SP.holder.remove(c));
    try{
      const rig = buildAvatar(myAvatarProfile());
      if(typeof applyEquippedSkin === 'function') applyEquippedSkin(rig);
      SP.holder.add(rig.group); SP.rig = rig;
    }catch(e){ SP.rig = null; }
  }
  // the trip's lines on the loading screen
  function phaseMsg(p){
    if(p < 0.12) return 'Leaving ' + (trip.from || 'the lobby') + '…';
    if(p < 0.32) return 'Falling through space…';
    if(p < 0.56) return 'The portal to ' + trip.info.name + ' is pulling you in 🌀';
    if(p < 0.74) return 'Diving into the portal…';
    if(p < 0.93) return 'Warping to ' + trip.info.name + '…';
    return 'Landing in ' + trip.info.name + '!';
  }
  const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler();
  function spaceFrame(){
    if(state !== 'space' || !SP) return;
    if(!M._manual) requestAnimationFrame(spaceFrame);
    const now = performance.now(), dt = Math.min(0.05, (now - trip.last) / 1000); trip.last = now;
    trip.st += dt;
    const t = trip.st, p = clamp(t / SPACE_T, 0, 1);
    // size
    const w = window.innerWidth, h = window.innerHeight;
    SP.r.getSize(SP.size); if(SP.size.x !== w || SP.size.y !== h){ SP.r.setSize(w, h, false); SP.cam.aspect = w / h; SP.cam.updateProjectionMatrix(); }
    // how hot, how far to the portal (it's under you), then through it
    const MOUTH = 0.74;
    const heat = sm(0.06, 0.3, p);
    const D = p < MOUTH ? 3 + 240 * Math.pow(1 - p / MOUTH, 1.6) : 3 - (p - MOUTH) * 700;
    const inside = sm(MOUTH - 0.015, MOUTH + 0.05, p);
    const pull = sm(0, MOUTH, p);
    // the falling avatar: head-first, diving at the portal below, slowly turning
    const head = new V3(0, -1, -0.27).normalize(), trailDir = head.clone().negate();
    _q.setFromUnitVectors(UP, head);
    _q2.setFromAxisAngle(head, t * 0.5);
    if(SP.rig){
      animateAvatar(SP.rig, t, { jumping: true });
      SP.rig.leftArm.rotation.z = -0.25 + Math.sin(t * 7) * 0.05 * heat; SP.rig.rightArm.rotation.z = 0.25 - Math.sin(t * 7.3) * 0.05 * heat;
      SP.rig.leftLeg.rotation.x = Math.sin(t * 5) * 0.12; SP.rig.rightLeg.rotation.x = -Math.sin(t * 5) * 0.12;
      SP.rig.group.quaternion.copy(_q2).multiply(_q);
      SP.rig.group.position.copy(head).multiplyScalar(-1.15);     // body centre on the fireball
    }
    // the portal's energy wraps around you as it pulls you in; sparks of it stream off you
    SP.aura.quaternion.setFromUnitVectors(UP, head);
    SP.aura.material.uniforms.uI.value = 0.2 + 0.9 * pull + 0.4 * inside; SP.aura.material.uniforms.uTime.value = t;
    const em = (low() ? 60 : 130) * (0.15 + pull) * dt; trip.emAcc = (trip.emAcc || 0) + em;
    while(trip.emAcc >= 1){
      trip.emAcc -= 1;
      const a = rr(0, TAU), rad = rr(0.4, 1.3), side = new V3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(rad).applyQuaternion(_q);
      const p0 = head.clone().multiplyScalar(rr(-0.8, 1.2)).add(side);
      const v = trailDir.clone().multiplyScalar(rr(6, 16)).add(side.multiplyScalar(rr(0.5, 2)));
      SP.embers.add(p0.x, p0.y, p0.z, v.x, v.y, v.z, { life: rr(0.4, 1.0), s0: rr(0.06, 0.16), s1: 0.02, c: Math.random() < 0.35 ? [1, 1, 1] : SP.col, a: 1 });
    }
    SP.embers.update(dt, SP.cam, SP.r); SP.smoke.update(dt, SP.cam, SP.r);
    // dust lines rushing past (faster and brighter as you heat up)
    const spd = 18 + 70 * heat + 90 * inside, dpa = SP.dust.geometry.attributes.position.array;
    SP.seeds.forEach((s, i)=>{
      s.p.addScaledVector(trailDir, spd * dt);
      if(s.p.y > 60) s.p.set(rr(-30, 30), s.p.y - 120, rr(-30, 12));
      const len = s.l * (0.5 + heat * 2.2);
      dpa[i*6] = s.p.x; dpa[i*6+1] = s.p.y; dpa[i*6+2] = s.p.z;
      dpa[i*6+3] = s.p.x + trailDir.x * len; dpa[i*6+4] = s.p.y + trailDir.y * len; dpa[i*6+5] = s.p.z + trailDir.z * len;
    });
    SP.dust.geometry.attributes.position.needsUpdate = true;
    SP.dust.material.opacity = 0.18 + 0.4 * heat;
    // the portal rushes up to meet you; on the other side, a tunnel of light
    SP.portal.position.copy(head).multiplyScalar(D + 1.2);
    SP.portal.quaternion.setFromUnitVectors(UP, trailDir);       // facing you
    SP.portal.visible = D > -4;
    SP.disc.material.uniforms.uTime.value = t; SP.swirl.material.uniforms.uTime.value = t;
    SP.disc.material.uniforms.uI.value = 0.85 + 0.15 * Math.sin(t * 9) * sm(0.4, 0.74, p);
    SP.glow.position.copy(head).multiplyScalar(Math.min(Math.max(D, 0) + 2, 28));
    SP.glow.intensity = (0.4 + 4.6 * sm(220, 8, D)) * (1 - 0.6 * inside);
    SP.tunnel.visible = inside > 0.001; SP.tunnel.material.uniforms.uI.value = inside; SP.tunnel.material.uniforms.uTime.value = t;
    SP.tunnel.quaternion.setFromUnitVectors(UP, head);
    SP.stars.material.opacity = 1 - inside;
    // the camera: above and behind you, looking down past you into the portal; then down the tunnel
    const shake = 0.03 + 0.12 * pull + 0.15 * sm(60, 4, D) + 0.1 * inside;
    SP.cam.position.set(Math.sin(t * 0.3) * 1.0 * (1 - inside) + rr(-1, 1) * shake * 0.3, 4.2 - 1.2 * inside + rr(-1, 1) * shake * 0.3, 5.2 - 1.8 * inside);
    const look = head.clone().multiplyScalar(7); SP.cam.lookAt(look.x + rr(-1, 1) * shake * 0.4, look.y, look.z);
    SP.swirl.material.uniforms.uPx.value = SP.size.y * SP.r.getPixelRatio() / (2 * Math.tan(SP.cam.fov * Math.PI / 360));
    SP.r.render(SP.scene, SP.cam);
    // sound
    roarSet(0.1 + 0.6 * pull + 0.5 * inside);
    // the screen
    if(now - (trip.uiAt || 0) > 60){
      trip.uiAt = now;
      $('nmBar').style.width = (p * 100).toFixed(1) + '%';
      $('nmMsg').textContent = phaseMsg(p);
      const km = Math.max(0, D - 3) * 0.5;
      $('nmAlt').textContent = km >= 1 ? Math.round(km) : Math.max(0, Math.round(km * 1000)).toLocaleString();
      $('nmAlt').nextElementSibling.textContent = km >= 1 ? 'km' : 'm';
      $('nmSpd').textContent = Math.round(1800 + 26000 * heat + 70000 * inside).toLocaleString();
      $('nmHeat').textContent = Math.round(100 * Math.max(pull, inside));
    }
    // build the game while you're up here (a hiccup here is hidden by the fall)
    if(p >= 0.84 && !trip.built){ trip.built = true; try{ trip.enter(); }catch(e){ console.error('[Neoblox] couldn\'t enter the game', e); } }
    if(p > 0.92 && !trip.white){ trip.white = true; flash(1, 0.3); }
    if(p >= 1) endSpace();
  }
  function endSpace(){
    roarStop();
    if(!trip.built){ trip.built = true; try{ trip.enter(); }catch(e){} }
    ui.hidden = true;
    document.body.classList.remove('nm-on');
    if(App.mode === 'play' && App.player && App.scene) startLanding();
    else { state = 'idle'; flash(0, 0.6); try{ App.clock.getDelta(); }catch(e){} }
  }

  // ================================================================== 1. launch from the portal
  M.busy = ()=> state !== 'idle' || afterFx.length > 0;
  M.state = ()=> state;
  M.go = function(ref, enter){
    if(state !== 'idle' || !App.player || !App.scene || !App.renderer) return false;
    ensureUi();
    const key = ref.kind === 'builtin' ? (ref.id === 'skyrush' ? 'sky' : 'battle') : String(ref.id);
    const info = ref.kind === 'builtin'
      ? (ref.id === 'skyrush' ? { name: 'Sky Rush', by: 'Neoblox original' } : { name: 'Thunder Battle', by: 'Neoblox original' })
      : { name: (ref.data && ref.data.name) || 'A game', by: ref.data && ref.data.authorName ? 'by ' + ref.data.authorName : '' };
    trip = { ref, enter, info, key, from: App.lobbyUltimate ? 'Lobby Avenue Ultimate' : 'Lobby Avenue', lt: 0, p0: App.player.pos.clone(), cam0: App.camera.position.clone() };
    // a beam of light where you stood
    const beamGeo = new THREE.CylinderGeometry(0.9, 1.3, 90, 24, 1, true); beamGeo.translate(0, 45, 0);
    const beam = new THREE.Mesh(beamGeo, new THREE.ShaderMaterial({
      uniforms: { uA: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uA; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(abs(dot(vN, vV)), 2.0); gl_FragColor = vec4(mix(vec3(0.6, 0.85, 1.0), vec3(1.0), f), f * uA * (1.0 - vUv.y * 0.6)); }`,
    }));
    beam.position.copy(trip.p0); App.scene.add(beam); trip.beam = beam;
    trip.streak = fireball(0.7); trip.streak.traverse(o=>{ if(o.material && o.material.uniforms && o.material.uniforms.uA) o.material.uniforms.uA.value.set(0xffffff); if(o.material && o.material.uniforms && o.material.uniforms.uB) o.material.uniforms.uB.value.set(0x9fd8ff); if(o.material && o.material.uniforms && o.material.uniforms.uC) o.material.uniforms.uC.value.set(0x3b6cff); });
    trip.streak.userData.light.color.set(0x9fd8ff);
    App.scene.add(trip.streak);
    state = 'launch';
    whoosh();
    try{ if(App.input){ ['forward', 'back', 'left', 'right', 'jump'].forEach(k=> App.input[k] = false); } }catch(e){}
    return true;
  };
  // (for recording a preview: step the space screen by hand)
  M._step = function(dt){ if(state !== 'space' || !trip) return; trip.last = performance.now() - dt * 1000; spaceFrame(); };
  M.skip = function(){ if(state === 'space' && trip && trip.st < SPACE_T - 0.7) trip.st = SPACE_T - 0.7; };

  function renderMain(){
    if(!(App.lobbyUltimate && window.NeoUltimate && NeoUltimate.FX && NeoUltimate.FX.render(App.renderer, App.scene, App.camera))) App.renderer.render(App.scene, App.camera);
  }
  function launchFrame(dt){
    trip.lt += dt;
    const k = clamp(trip.lt / 0.95, 0, 1), P = App.player;
    const y = trip.p0.y + 0.6 + 60 * Math.pow(k, 2.1);
    P.pos.set(trip.p0.x, y, trip.p0.z); P.rig.group.position.copy(P.pos);
    animateAvatar(P.rig, App.clockT, { jumping: true });
    P.rig.group.rotation.y += dt * 9 * k;
    trip.beam.material.uniforms.uA.value = Math.sin(Math.min(1, k * 1.4) * Math.PI) * 0.9 + 0.15;
    trip.streak.position.set(P.pos.x, P.pos.y + 0.4, P.pos.z); trip.streak.quaternion.setFromUnitVectors(UP, new V3(0, -1, 0));
    trip.streak.update(App.clockT, 0.25 + 0.75 * k, 0.4 + k);
    const shake = 0.12 * k;
    App.camera.position.copy(trip.cam0).add(new V3(rr(-1, 1) * shake, rr(-1, 1) * shake, rr(-1, 1) * shake));
    App.camera.lookAt(P.pos.x, P.pos.y + 1, P.pos.z);
    if(App.lobbyUltimate && window.NeoUltimate) try{ NeoUltimate.tick(dt); }catch(e){}
    renderMain();
    if(k > 0.62 && !trip.flashed){ trip.flashed = true; flash(1, 0.3); }
    if(k >= 1) startSpace();
  }
  function startSpace(){
    try{ disposeGroup(trip.beam); disposeGroup(trip.streak); }catch(e){}
    if(!SP){ try{ buildSpace(); }catch(e){ console.warn('[Neoblox] no space scene on this device', e); SP = null; } }
    if(!SP){ state = 'idle'; flash(0, 0.4); trip.enter(); return; }
    setAvatar();
    const col = gameColor(trip.key);
    [SP.disc.material, SP.swirl.material, SP.tunnel.material, SP.neb.material, SP.aura.material].forEach(m=> m.uniforms.uCol.value.set(col));
    SP.glow.color.set(col);
    const cc = new THREE.Color(col); SP.col = [cc.r, cc.g, cc.b];
    $('nmName').textContent = trip.info.name; $('nmBy').textContent = trip.info.by;
    let pic = ''; try{ pic = window.NeoHome && NeoHome.thumbUrl ? NeoHome.thumbUrl(trip.key, 480, 300) : ''; }catch(e){}
    $('nmCard').hidden = !pic; if(pic) $('nmPic').src = pic;
    ui.hidden = false; document.body.classList.add('nm-on');
    state = 'space'; trip.st = 0; trip.last = performance.now();
    flash(0, 0.7);
    if(!M._manual) requestAnimationFrame(spaceFrame);
  }

  // ================================================================== 3. landing in the game
  function startLanding(){
    const P = App.player, E = P.pos.clone();
    const fwd = new V3(Math.sin(App.yaw), 0, Math.cos(App.yaw));   // the way the camera will look
    // in from the sky ahead of you, toward where you'll stand
    const right = new V3(fwd.z, 0, -fwd.x), side = Math.random() < 0.5 ? -1 : 1;
    const S = E.clone().addScaledVector(fwd, 8).addScaledVector(right, 30 * side).add(new V3(0, 30, 0));   // across the sky, so you see its trail
    App.pitch = -0.3;
    const fire = fireball(1.3, true); App.scene.add(fire);
    // the portal in the sky you come flying out of
    const gate = new THREE.Mesh(new THREE.CircleGeometry(7, 72), vortexMaterial(gameColor(trip.key), true));
    gate.position.copy(S).add(new V3(0, 1.1, 0)); gate.lookAt(E.clone().add(new V3(0, 1.1, 0)));
    gate.material.uniforms.uOpen.value = 0.01; gate.renderOrder = 3; App.scene.add(gate);
    const gateLight = new THREE.PointLight(gameColor(trip.key), 4, 40, 1.5); gateLight.position.copy(gate.position); App.scene.add(gateLight);
    trip.land = { t: 0, E, S, fwd, fire, gate, gateLight, fov0: App.camera.fov, embers: particles(App.scene, 220, true), smoke: particles(App.scene, 120, false), scene: App.scene, hit: false };
    state = 'land';
    flash(0, 0.5);
    roarSet(0.9);
    try{ App.clock.getDelta(); }catch(e){}
  }
  const _a = new V3(), _b = new V3();
  function followCam(E){
    const dir = camDirFromYawPitch(App.yaw, App.pitch);
    const focus = E.clone().add(new V3(0, 1.55, 0));
    return { pos: focus.clone().addScaledVector(dir, -7), focus };
  }
  function landFrame(dt){
    const L = trip.land, P = App.player;
    if(App.scene !== L.scene || App.mode !== 'play'){ cleanupLanding(true); return false; }
    L.t += dt;
    const k = clamp(L.t / LAND_T, 0, 1), e = Math.pow(k, 1.7);
    if(L.gate){
      const open = sm(0, 0.12, k) * (1 - sm(0.42, 0.68, k));
      L.gate.material.uniforms.uOpen.value = Math.max(0.01, open); L.gate.material.uniforms.uTime.value = App.clockT;
      L.gateLight.intensity = 4 * open;
      if(k > 0.7){ disposeGroup(L.gate); disposeGroup(L.gateLight); L.gate = null; }
    }
    const fc = followCam(L.E);
    if(!L.hit){
      // the fireball's path, accelerating down onto the spawn
      // (the path is for the middle of your body; it ends with your feet on the spawn)
      const lift = new V3(0, 1.1, 0);
      const kk = Math.max(0, (k - 0.08) / 0.92), ee = Math.pow(kk, 1.7);      // (out of the portal once it's open)
      const center = _a.copy(L.S).add(lift).lerp(_b.copy(L.E).add(lift), ee).clone();
      const next = L.S.clone().add(lift).lerp(L.E.clone().add(lift), Math.pow(Math.min(1, kk + 0.02), 1.7));
      const vel = next.sub(center); if(vel.lengthSq() < 1e-8) vel.set(0, -1, 0); vel.normalize();
      const flip = sm(0.82, 0.97, k);   // flip feet-first just before you hit
      const out = k > 0.06;              // you appear once the portal is open
      P.rig.group.visible = out; L.fire.visible = out;
      animateAvatar(P.rig, App.clockT, { jumping: true });
      _q.setFromUnitVectors(UP, vel);   // head first
      _q2.setFromAxisAngle(UP, App.yaw);
      P.rig.group.quaternion.copy(_q).slerp(_q2, flip);
      const feetDive = center.clone().addScaledVector(vel, -1.1), feetUp = center.clone().sub(lift);
      P.pos.copy(feetDive).lerp(feetUp, flip);
      P.rig.group.position.copy(P.pos);
      L.fire.position.copy(center); L.fire.quaternion.setFromUnitVectors(UP, vel.clone().negate());
      L.fire.update(App.clockT, 1 - 0.3 * flip, 1);
      // sparks and smoke streaming off it
      const trail = vel.clone().negate();
      L.emAcc = (L.emAcc || 0) + (out ? 140 : 0) * dt;
      while(L.emAcc >= 1){ L.emAcc -= 1; const s = new V3(rr(-0.8, 0.8), rr(-0.8, 0.8), rr(-0.8, 0.8)); const v = trail.clone().multiplyScalar(rr(4, 14)).add(s.clone().multiplyScalar(2)); L.embers.add(center.x + s.x, center.y + s.y, center.z + s.z, v.x, v.y, v.z, { life: rr(0.3, 0.8), s0: rr(0.08, 0.2), s1: 0.03, c: Math.random() < 0.3 ? [1, 0.95, 0.75] : [1, rr(0.4, 0.7), 0.1], g: 3 }); }
      L.smAcc = (L.smAcc || 0) + (out ? 46 : 0) * dt;
      while(L.smAcc >= 1){ L.smAcc -= 1; const v = trail.clone().multiplyScalar(rr(1, 3)); const back = rr(0.5, 2.5); L.smoke.add(center.x + trail.x * back + rr(-0.5, 0.5), center.y + trail.y * back + rr(-0.5, 0.5), center.z + trail.z * back + rr(-0.5, 0.5), v.x, v.y + 0.5, v.z, { life: rr(2.4, 3.6), s0: 1.1, s1: 4.2, c: [0.3, 0.28, 0.27], a: 0.5, drag: 0.7 }); }
      L.embers.update(dt, App.camera, App.renderer); L.smoke.update(dt, App.camera, App.renderer);
      // the camera waits where it'll follow you from, watching you come in
      const look = center.clone().lerp(fc.focus, sm(0.55, 1, k));
      const sh = 0.06 * k;
      App.camera.position.copy(fc.pos).add(new V3(rr(-1, 1) * sh, rr(-1, 1) * sh, rr(-1, 1) * sh));
      App.camera.lookAt(look);
      // zoomed in on the fireball high up, widening out as it comes down
      App.camera.fov = 24 + (L.fov0 - 24) * sm(0.3, 0.92, k); App.camera.updateProjectionMatrix();
      roarSet(0.6 + 0.4 * k);
      if(k >= 1) impact(L);
    } else {
      // the superhero landing, getting up, the dust settling
      const pk = clamp((L.t - LAND_T) / POSE_T, 0, 1);
      P.pos.copy(L.E); P.vel.set(0, 0, 0); P.grounded = true;
      superheroPose(P.rig, pk);
      P.rig.group.position.copy(P.pos);
      P.rig.group.position.y -= 0.35 * (1 - sm(0.5, 1, pk));
      const sh = 0.55 * Math.pow(1 - clamp((L.t - LAND_T) / 0.6, 0, 1), 2);
      App.camera.position.copy(fc.pos).add(new V3(rr(-1, 1) * sh, rr(-1, 1) * sh, rr(-1, 1) * sh));
      App.camera.lookAt(fc.focus);
      if(pk >= 1){ endLanding(); }
    }
    tickFx(dt);
    App.renderer.render(App.scene, App.camera);
    return true;
  }
  function superheroPose(rig, k){
    const down = 1 - sm(0.45, 1, k);
    rig.group.quaternion.setFromAxisAngle(UP, App.yaw);
    [rig.headPivot, rig.leftArm, rig.rightArm, rig.leftLeg, rig.rightLeg].forEach(o=>{ if(o) o.rotation.set(0, 0, 0); });
    rig.leftLeg.rotation.x = -1.25 * down; rig.rightLeg.rotation.x = 1.0 * down;
    rig.rightArm.rotation.set(-0.35 * down, 0, 0.25 * down); rig.leftArm.rotation.set(-1.1 * down, 0, -0.5 * down);
    rig.headPivot.rotation.x = 0.25 * down;
    if(typeof syncSkinPose === 'function') try{ syncSkinPose(rig, App.clockT, {}); }catch(e){}
  }
  function impact(L){
    L.hit = true;
    App.camera.fov = L.fov0; App.camera.updateProjectionMatrix();
    roarStop(); boom();
    const E = L.E, sc = App.scene;
    flash(0.85, 0.05); setTimeout(()=> flash(0, 0.45), 70);
    disposeGroup(L.fire);
    // shockwave on the ground
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 1, 72), new THREE.MeshBasicMaterial({ color: 0xffc27a, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(E.x, E.y + 0.06, E.z); sc.add(ring);
    const ring2 = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 72), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
    ring2.rotation.x = -Math.PI / 2; ring2.position.set(E.x, E.y + 0.08, E.z); sc.add(ring2);
    // a scorched crater with glowing cracks
    const scorch = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshBasicMaterial({ map: scorchTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    scorch.rotation.x = -Math.PI / 2; scorch.rotation.z = rr(0, TAU); scorch.position.set(E.x, E.y + 0.03, E.z); sc.add(scorch);
    const cracks = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshBasicMaterial({ map: crackTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }));
    cracks.rotation.copy(scorch.rotation); cracks.position.set(E.x, E.y + 0.035, E.z); sc.add(cracks);
    // rubble flying out
    const rocks = [], rockGeo = new THREE.DodecahedronGeometry(1, 0);
    for(let i = 0; i < (low() ? 10 : 18); i++){
      const m = new THREE.Mesh(rockGeo, new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(0.07, 0.15, rr(0.18, 0.35)), emissive: 0xff5a10, emissiveIntensity: rr(0.4, 1.2), roughness: 0.9, flatShading: true }));
      const s = rr(0.08, 0.26); m.scale.setScalar(s); m.position.set(E.x, E.y + 0.3, E.z); m.castShadow = true; sc.add(m);
      const a = rr(0, TAU), sp = rr(3, 8);
      rocks.push({ m, vx: Math.cos(a) * sp, vy: rr(4, 10), vz: Math.sin(a) * sp, rx: rr(-9, 9), rz: rr(-9, 9), s });
    }
    // dust rolling out, sparks
    for(let i = 0; i < (low() ? 18 : 32); i++){
      const a = (i / 32) * TAU + rr(-0.1, 0.1), sp = rr(3, 7.5);
      L.smoke.add(E.x + Math.cos(a) * 0.6, E.y + rr(0.2, 0.7), E.z + Math.sin(a) * 0.6, Math.cos(a) * sp, rr(0.3, 1.6), Math.sin(a) * sp, { life: rr(1.2, 2.0), s0: 0.8, s1: rr(2.4, 3.8), c: [0.66, 0.6, 0.53], a: 0.45, drag: 1.8 });
    }
    for(let i = 0; i < 14; i++) L.smoke.add(E.x + rr(-0.6, 0.6), E.y + 0.4, E.z + rr(-0.6, 0.6), rr(-1, 1), rr(2, 4), rr(-1, 1), { life: rr(1.2, 2.0), s0: 0.8, s1: rr(2.2, 3.4), c: [0.42, 0.39, 0.36], a: 0.35, drag: 1.4 });
    for(let i = 0; i < 70; i++){ const a = rr(0, TAU), sp = rr(3, 11); L.embers.add(E.x, E.y + 0.3, E.z, Math.cos(a) * sp, rr(2, 9), Math.sin(a) * sp, { life: rr(0.4, 1.1), s0: rr(0.06, 0.16), s1: 0.02, c: Math.random() < 0.3 ? [1, 0.95, 0.8] : [1, rr(0.45, 0.7), 0.12], g: 9.8, floor: E.y + 0.05 }); }
    // a flash of light
    const light = new THREE.PointLight(0xffb070, 6, 22, 2); light.position.set(E.x, E.y + 1.2, E.z); sc.add(light);
    afterFx.push({ scene: sc, t: 0, E, ring, ring2, scorch, cracks, rocks, light, embers: L.embers, smoke: L.smoke, rockGeo });
  }
  function disposeGroup(g){ if(!g) return; if(g.parent) g.parent.remove(g); g.traverse(o=>{ if(o.geometry) o.geometry.dispose(); if(o.material) o.material.dispose(); }); }
  function scorchTexture(){
    if(scorchTexture.t) return scorchTexture.t;
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    const g = x.createRadialGradient(128, 128, 10, 128, 128, 128); g.addColorStop(0, 'rgba(18,12,8,0.92)'); g.addColorStop(0.55, 'rgba(30,22,16,0.7)'); g.addColorStop(1, 'rgba(40,30,20,0)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    for(let i = 0; i < 140; i++){ const a = rr(0, TAU), d = rr(30, 120); x.fillStyle = `rgba(10,8,6,${rr(0.1, 0.35)})`; x.beginPath(); x.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, rr(2, 9), 0, TAU); x.fill(); }
    scorchTexture.t = new THREE.CanvasTexture(c); return scorchTexture.t;
  }
  function crackTexture(){
    if(crackTexture.t) return crackTexture.t;
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    x.lineCap = 'round'; x.shadowColor = '#ff7a1a'; x.shadowBlur = 8;
    for(let i = 0; i < 11; i++){
      let px = 128, py = 128, a = (i / 11) * TAU + rr(-0.2, 0.2);
      x.strokeStyle = i % 3 ? '#ff8a2a' : '#ffd27a'; x.lineWidth = rr(2, 4);
      x.beginPath(); x.moveTo(px, py);
      for(let s = 0; s < 8; s++){ a += rr(-0.5, 0.5); const l = rr(8, 16); px += Math.cos(a) * l; py += Math.sin(a) * l; x.lineTo(px, py); x.lineWidth *= 0.88; }
      x.stroke();
    }
    const g = x.createRadialGradient(128, 128, 0, 128, 128, 40); g.addColorStop(0, 'rgba(255,170,80,0.9)'); g.addColorStop(1, 'rgba(255,90,20,0)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    crackTexture.t = new THREE.CanvasTexture(c); return crackTexture.t;
  }
  function tickFx(dt){
    for(let i = afterFx.length - 1; i >= 0; i--){
      const f = afterFx[i];
      if(f.scene !== App.scene){ disposeFx(f); afterFx.splice(i, 1); continue; }
      f.t += dt;
      const t = f.t;
      f.ring.scale.setScalar(0.6 + 13 * (1 - Math.pow(1 - Math.min(1, t / 0.7), 2))); f.ring.material.opacity = Math.max(0, 1 - t / 0.7);
      f.ring2.scale.setScalar(0.5 + 7 * Math.min(1, t / 0.45)); f.ring2.material.opacity = Math.max(0, 0.6 * (1 - t / 0.45));
      f.light.intensity = 6 * Math.max(0, 1 - t / 0.5);
      f.cracks.material.opacity = Math.max(0, 1 - t / 3.5) * (0.8 + 0.2 * Math.sin(t * 13));
      f.scorch.material.opacity = t < 7 ? 1 : Math.max(0, 1 - (t - 7) / 3);
      f.rocks.forEach(r=>{
        if(!r.m.parent) return;
        r.vy -= 18 * dt; r.m.position.x += r.vx * dt; r.m.position.y += r.vy * dt; r.m.position.z += r.vz * dt;
        r.m.rotation.x += r.rx * dt; r.m.rotation.z += r.rz * dt;
        if(r.m.position.y < f.E.y + r.s * 0.6 && r.vy < 0 && Math.hypot(r.m.position.x - f.E.x, r.m.position.z - f.E.z) < 14){ r.m.position.y = f.E.y + r.s * 0.6; r.vy *= -0.3; r.vx *= 0.6; r.vz *= 0.6; r.rx *= 0.5; r.rz *= 0.5; }
        r.m.material.emissiveIntensity = Math.max(0, r.m.material.emissiveIntensity - dt * 0.8);
        if(t > 2.2) r.m.scale.setScalar(r.s * Math.max(0.001, 1 - (t - 2.2) / 0.8));
      });
      f.embers.update(dt, App.camera, App.renderer); f.smoke.update(dt, App.camera, App.renderer);
      if(t > 10){ disposeFx(f); afterFx.splice(i, 1); }
    }
  }
  function disposeFx(f){
    [f.ring, f.ring2, f.scorch, f.cracks, f.light].forEach(o=>{ if(o.parent) o.parent.remove(o); if(o.geometry) o.geometry.dispose(); if(o.material) o.material.dispose(); });
    f.rocks.forEach(r=>{ if(r.m.parent) r.m.parent.remove(r.m); r.m.material.dispose(); });
    f.rockGeo.dispose(); f.embers.dispose(); f.smoke.dispose();
  }
  function endLanding(){
    const P = App.player;
    P.rig.group.visible = true;
    P.rig.group.quaternion.identity(); P.rig.group.rotation.set(0, App.yaw, 0);
    P.pos.copy(trip.land.E); P.vel.set(0, 0, 0); P.grounded = true; P.rig.group.position.copy(P.pos);
    App.playStart = App.clockT;        // the obby timer starts when you're on your feet
    state = 'after';
    trip.land = null;
    try{ if(typeof sendPresence === 'function') sendPresence(); }catch(e){}
  }
  function cleanupLanding(){
    roarStop();
    try{ if(App.player && App.player.rig) App.player.rig.group.visible = true; }catch(e){}
    const L = trip && trip.land;
    if(L){ try{ disposeGroup(L.fire); disposeGroup(L.gate); disposeGroup(L.gateLight); if(!L.hit){ L.embers.dispose(); L.smoke.dispose(); } if(App.camera && L.fov0){ App.camera.fov = L.fov0; App.camera.updateProjectionMatrix(); } }catch(e){} }
    state = 'idle'; flash(0, 0.3);
  }

  // ================================================================== the main loop hands frames here
  // true = this frame is handled (the game underneath is paused)
  M.frame = function(dt){
    try{
      if(state === 'launch'){ launchFrame(dt); return true; }
      if(state === 'space') return true;                  // the space screen draws itself
      if(state === 'land') return landFrame(dt);
      if(state === 'after' || afterFx.length){
        tickFx(dt);
        if(!afterFx.length) state = 'idle';
        else if(state === 'after' && afterFx.every(f=> f.t > 3)) state = 'idle';
        return false;                                        // you're playing; the dust keeps settling
      }
    }catch(e){
      console.error('[Neoblox] meteor', e);
      state = 'idle'; afterFx.length = 0; roarStop(); flash(0, 0.3);
      if(ui){ ui.hidden = true; document.body.classList.remove('nm-on'); }
      if(trip && !trip.built){ trip.built = true; try{ trip.enter(); }catch(_){} }
    }
    return false;
  };
})();
