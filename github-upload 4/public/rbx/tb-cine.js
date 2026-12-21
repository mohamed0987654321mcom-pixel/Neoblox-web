// rbx/tb-cine.js — the Ultimate Royale cutscene (NeoTB.Cine). Win a match and your run carries on:
// a beam of light lifts you off the island, a close-up of you in a ring of light, you streak
// through space as a comet, tumble down a tunnel of light (where you choose: carry on, or back to
// the lobby), dive into a swirling ∞ portal — a flash of white — and you crash into a match that's
// already going, with all your loot. All drawn with three.js, nothing to download.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {};
  const C = TB.Cine = {};
  const V3 = THREE.Vector3;
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v;
  const ease = (t)=> t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t);
  // when each shot starts (seconds)
  const T = C.T = { beam: 0, hero: 2.4, comet: 5.0, tunnel: 7.4, portal: 11.6, end: 14.2 };

  // ------------------------------------------------------------------ textures (drawn once)
  const tex = {};
  function glow(){ if(tex.glow) return tex.glow; const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d'); const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return (tex.glow = new THREE.CanvasTexture(cv)); }
  function streakTex(){ if(tex.streak) return tex.streak; const cv = document.createElement('canvas'); cv.width = 16; cv.height = 256; const x = cv.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.75, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 16, 256); const h = x.createLinearGradient(0, 0, 16, 0); h.addColorStop(0, 'rgba(0,0,0,1)'); h.addColorStop(0.5, 'rgba(0,0,0,0)'); h.addColorStop(1, 'rgba(0,0,0,1)'); x.globalCompositeOperation = 'destination-out'; x.fillStyle = h; x.fillRect(0, 0, 16, 256); return (tex.streak = new THREE.CanvasTexture(cv)); }
  function nebulaTex(){ if(tex.neb) return tex.neb; const cv = document.createElement('canvas'); cv.width = cv.height = 256; const x = cv.getContext('2d'); for(let n = 0; n < 40; n++){ const px = 60 + Math.random() * 136, py = 60 + Math.random() * 136, r = 20 + Math.random() * 60; const g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); } return (tex.neb = new THREE.CanvasTexture(cv)); }
  const add = (color, opacity)=> ({ color, transparent: true, opacity: opacity == null ? 1 : opacity, blending: THREE.AdditiveBlending, depthWrite: false });
  function sprite(color, size, opacity){ const s = new THREE.Sprite(new THREE.SpriteMaterial(Object.assign({ map: glow() }, add(color, opacity)))); s.scale.set(size, size, 1); return s; }
  // a big ball you're inside of, coloured from the middle out (the backdrops)
  function backdrop(c0, c1, c2){
    return new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { a: { value: new THREE.Color(c0) }, b: { value: new THREE.Color(c1) }, c: { value: new THREE.Color(c2) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 a, b, c; varying vec3 vP; void main(){ float k = clamp(-vP.z * 0.5 + 0.5, 0.0, 1.0); vec3 col = mix(c, mix(b, a, smoothstep(0.75, 1.0, k)), smoothstep(0.2, 0.9, k)); col += vec3(0.05, 0.0, 0.12) * (vP.y * 0.5 + 0.5); gl_FragColor = vec4(col, 1.0); }',
    }));
  }
  function stars(n, r){
    const g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), c = new Float32Array(n * 3);
    for(let i = 0; i < n; i++){ const v = new V3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize().multiplyScalar(r * (0.6 + Math.random() * 0.4)); p.set([v.x, v.y, v.z], i * 3); const k = 0.6 + Math.random() * 0.4, tint = Math.random(); c.set([k * (tint < 0.3 ? 0.8 : 1), k * (tint > 0.7 ? 0.85 : 1), k], i * 3); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }));
  }
  // a comet: a white-hot head and a long tail of pink and blue light
  function comet(){
    const g = new THREE.Group();
    g.add(sprite(0xffffff, 6), sprite(0xd77dff, 16, 0.85), sprite(0x6fd6ff, 26, 0.45));
    const tail = new THREE.Group();
    [[0xffffff, 2.2, 70], [0xff5fd2, 7, 90], [0x5fc8ff, 11, 110], [0x9b5cff, 16, 80]].forEach(([col, w, l])=>{
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshBasicMaterial(Object.assign({ map: streakTex(), side: THREE.DoubleSide }, add(col, 0.9))));
      m.position.y = -l / 2; tail.add(m);
      const m2 = m.clone(); m2.rotation.y = Math.PI / 2; tail.add(m2);
    });
    g.add(tail); g.userData.tail = tail;
    return g;
  }

  C.create = function(o){
    const R = o.renderer, me = o.me, el = o.el;
    const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 5000);
    const cine = { t: 0, choice: null, done: false };
    const kill = [];   // things to take back out of the match scene at the end

    // ---- the overlay: letterbox bars, the #1 badge, the choice, the white flash
    const ui = document.createElement('div');
    ui.className = 'tb-cine';
    ui.innerHTML = `<div class="bar t"></div><div class="bar b"></div>
      <div class="logo" hidden><b>#1</b><span>ULTIMATE<br>ROYALE</span></div>
      <div class="streak" hidden>STREAK <b>${o.streak}</b></div>
      <div class="choice" hidden><p>Your run carries on: you keep all your loot and crash into a match that's already going.</p>
        <div class="row"><button class="go">▶ CONTINUE RUN</button><button class="stop">⏸ END RUN</button></div><small>Enter = continue · Esc = end run</small></div>
      <div class="white"><div class="load"></div></div>`;
    el.appendChild(ui);
    const q = (s)=> ui.querySelector(s);
    q('.go').addEventListener('click', (e)=>{ e.stopPropagation(); o.audio.ui(); cine.skip(); });
    q('.stop').addEventListener('click', (e)=>{ e.stopPropagation(); o.audio.ui(); cine.end(); });
    // straight on to the portal (the rest plays out)
    cine.skip = ()=>{ if(!cine.done && cine.t < T.portal) cine.t = T.portal; };
    cine.end = ()=> finish('lobby');

    // ---- shot 1: a beam of light lifts you off the island
    const beam = new THREE.Group();
    const beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { time: { value: 0 }, k: { value: 0 } },
      vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform float time, k; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float edge = 1.0 - abs(dot(vN, vV)); float stripes = 0.6 + 0.4 * sin(vUv.y * 160.0 - time * 14.0 + vUv.x * 30.0); vec3 col = mix(vec3(0.35, 0.75, 1.0), vec3(1.0, 0.35, 0.85), vUv.x * 0.5 + 0.5 * sin(vUv.y * 20.0 + time)); float a = (0.12 + edge * 0.7) * stripes * k * (1.0 - smoothstep(0.6, 1.0, vUv.y)); gl_FragColor = vec4(col * a, a); }',
    });
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 400, 32, 1, true), beamMat); tube.position.y = 200; beam.add(tube);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 400, 16, 1, true), new THREE.MeshBasicMaterial(add(0xffffff, 0))); core.position.y = 200; beam.add(core);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.7, 48), new THREE.MeshBasicMaterial(Object.assign({ side: THREE.DoubleSide }, add(0x9fe7ff, 0)))); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; beam.add(ring);
    const up = []; for(let n = 0; n < 70; n++){ const s = sprite(n % 2 ? 0x8fe3ff : 0xff8ae0, 0.25 + Math.random() * 0.35, 0); s.userData = { a: Math.random() * 6.28, r: 0.4 + Math.random() * 1.6, y: Math.random() * 6, v: 2 + Math.random() * 4 }; beam.add(s); up.push(s); }
    const base = me.pos.clone();
    beam.position.copy(base);
    o.scene.add(beam); kill.push(beam);
    const yaw0 = me.yaw || 0;
    // the camera goes where there's room (not inside a wall), a little in front of you if it can
    let camA = yaw0, best = -1;
    const eye0 = base.clone().add(new V3(0, 3, 0));
    for(let n = 0; n < 16; n++){
      const a = yaw0 + n / 16 * Math.PI * 2, d = o.clear ? o.clear(eye0, new V3(Math.sin(a), 0.12, Math.cos(a)).normalize(), 9) : 9;
      const score = d + (Math.cos(a - yaw0) > 0.3 ? 0.6 : 0);
      if(score > best){ best = score; camA = a; }
    }
    const camR = clamp(best - 1.2, 3, 7);

    // ---- shot 2: you, close up, in a ring of light
    const heroScene = new THREE.Scene();
    heroScene.add(backdrop(0x7fe7ff, 0x1d7fd6, 0x081a4a));
    heroScene.add(new THREE.HemisphereLight(0xcfefff, 0x203060, 1.0));
    const key = new THREE.DirectionalLight(0xffffff, 0.9); key.position.set(1, 2, 3); heroScene.add(key);
    const rimL = new THREE.DirectionalLight(0x6fd6ff, 1.1); rimL.position.set(-2, 1, -2); heroScene.add(rimL);
    const heroRig = o.makeRig(); heroScene.add(heroRig.group);
    const rings = [[0xff6ad5, 1.55], [0x6fd6ff, 1.75], [0xffffff, 1.95]].map(([col, r], n)=>{ const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.016, 8, 160), new THREE.MeshBasicMaterial(add(col, 0.9))); m.position.y = 1.2; m.rotation.x = 1.2 + n * 0.5; heroScene.add(m); return m; });
    const bubble = new THREE.Mesh(new THREE.SphereGeometry(1.7, 48, 24), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { k: { value: 0 }, time: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform float k, time; varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.5); vec3 col = mix(vec3(0.3, 0.8, 1.0), vec3(1.0, 0.3, 0.8), 0.5 + 0.5 * sin(vP.y * 3.0 + time * 2.0)); gl_FragColor = vec4(col * f * k, f * k); }',
    }));
    bubble.position.y = 1.2; heroScene.add(bubble);
    const heroStreaks = []; for(let n = 0; n < 40; n++){ const m = new THREE.Mesh(new THREE.PlaneGeometry(0.05 + Math.random() * 0.12, 3 + Math.random() * 6), new THREE.MeshBasicMaterial(Object.assign({ map: streakTex() }, add(n % 3 ? 0x9fe7ff : 0xffffff, 0.5)))); m.position.set((Math.random() - 0.5) * 14, Math.random() * 12 - 4, -3 - Math.random() * 6); heroScene.add(m); heroStreaks.push(m); }

    // ---- shots 3 and 5: space, a comet, the ∞ portal
    const space = new THREE.Scene();
    space.add(backdrop(0x2a0a5a, 0x120634, 0x03020c));
    space.add(stars(2600, 700));
    [[0xb04dff, -260, 120, -500, 420], [0xff4fa8, 220, -60, -560, 380], [0x3fa0ff, 60, 200, -620, 460], [0x7a3cff, -120, -180, -480, 360]].forEach(([col, x, y, z, s])=>{ const m = new THREE.Sprite(new THREE.SpriteMaterial(Object.assign({ map: nebulaTex() }, add(col, 0.55)))); m.position.set(x, y, z); m.scale.set(s, s, 1); space.add(m); });
    const cm = comet(); space.add(cm);
    // the portal: thousands of specks of light round an ∞ that slowly turns
    const portal = new THREE.Group();
    (function(){
      const n = 5000, g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), c = new Float32Array(n * 3), col = new THREE.Color();
      for(let i = 0; i < n; i++){
        const t = Math.random() * Math.PI * 2, s = Math.sin(t), d = 1 + s * s, a = 80;
        const x = a * Math.cos(t) / d, y = a * s * Math.cos(t) / d, sp = 4 + Math.random() * 10 * Math.random();
        p.set([x + (Math.random() - 0.5) * sp, y + (Math.random() - 0.5) * sp, (Math.random() - 0.5) * sp * 0.6], i * 3);
        col.setHSL(0.55 + Math.random() * 0.35, 0.9, 0.55 + Math.random() * 0.3); c.set([col.r, col.g, col.b], i * 3);
      }
      g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      portal.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, map: glow(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
      portal.add(sprite(0xffffff, 30, 0.9), sprite(0x9b5cff, 120, 0.5));
    })();
    portal.position.set(0, 0, -900); space.add(portal);
    const burst = sprite(0xffffff, 1, 0); space.add(burst);
    const rays = new THREE.Group();
    for(let n = 0; n < 18; n++){ const m = new THREE.Mesh(new THREE.PlaneGeometry(4, 400), new THREE.MeshBasicMaterial(Object.assign({ map: streakTex(), side: THREE.DoubleSide }, add(n % 2 ? 0x9fe7ff : 0xff9ae6, 0)))); m.rotation.z = n / 18 * Math.PI * 2; m.position.z = 0; rays.add(m); }
    space.add(rays);

    // ---- shot 4: tumbling down a tunnel of light
    const tunnel = new THREE.Scene();
    tunnel.add(backdrop(0x3b0e6e, 0x14062e, 0x05020f));
    tunnel.add(new THREE.HemisphereLight(0xffc8ff, 0x203070, 1.0));
    const tk = new THREE.DirectionalLight(0x8fe3ff, 1.0); tk.position.set(2, 3, 4); tunnel.add(tk);
    const tunRig = o.makeRig(); tunnel.add(tunRig.group);
    const lines = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.12, 14), new THREE.MeshBasicMaterial(Object.assign({ map: streakTex(), side: THREE.DoubleSide }, add(0xffffff, 0.9))), 420);
    const lineData = []; const lc = new THREE.Color();
    for(let n = 0; n < 420; n++){ const a = Math.random() * Math.PI * 2, r = 2.5 + Math.random() * 16; lineData.push({ a, r, z: -Math.random() * 260, v: 90 + Math.random() * 140 }); lines.setColorAt(n, lc.setHSL([0.92, 0.58, 0.78, 0.7][n % 4], 0.95, 0.6 + Math.random() * 0.25)); }
    tunnel.add(lines);
    const tmp = new THREE.Object3D();

    // ---- every frame
    function size(){ const s = R.getSize(new THREE.Vector2()); cam.aspect = s.x / Math.max(1, s.y); cam.updateProjectionMatrix(); }
    function shotOf(t){ return t < T.hero ? 'beam' : t < T.comet ? 'hero' : t < T.tunnel ? 'comet' : t < T.portal ? 'tunnel' : 'portal'; }
    let lastShot = '';
    cine.frame = function(dt, draw){
      if(cine.done) return;
      cine.t += dt;
      const t = cine.t, shot = shotOf(t);
      if(shot !== lastShot){ lastShot = shot; o.audio.cue(shot); }
      q('.logo').hidden = t < 0.6 || (t > T.hero && t < T.tunnel);
      q('.streak').hidden = t < 0.9 || (t > T.hero && t < T.tunnel);
      q('.choice').hidden = !(t > T.tunnel + 0.6 && t < T.end - 0.8);
      // a white flash between the first two shots, and white at the very end
      q('.white').style.opacity = String(Math.min(1, clamp((t - (T.end - 0.6)) / 0.5, 0, 1) + clamp(1 - Math.abs(t - T.hero) / 0.18, 0, 1) * 0.8));
      ui.classList.toggle('on', t > 0.2);
      if(t >= T.end){ finish('continue'); return; }
      if(!draw) return;
      size();
      if(shot === 'beam'){
        const k = t / T.hero;
        beamMat.uniforms.time.value = t; beamMat.uniforms.k.value = ease(k * 3);
        core.material.opacity = ease((k - 0.2) * 2) * 0.6;
        ring.scale.setScalar(1 + k * 6); ring.material.opacity = 0.8 * (1 - k);
        up.forEach((s)=>{ const u = s.userData; u.y = (u.y + u.v * dt) % 9; s.position.set(Math.cos(u.a + t) * u.r, u.y, Math.sin(u.a + t) * u.r); s.material.opacity = 0.9 * ease(k * 4); });
        // you float up into the light
        me.rig.group.visible = true;
        me.rig.group.position.copy(base).add(new V3(0, Math.max(0, t - 0.7) * Math.max(0, t - 0.7) * 2.2, 0));
        me.rig.group.rotation.set(0, camA - 0.35 + t * 0.3, 0);
        o.pose(me.rig, t, 'float');
        if(me.gun) me.gun.visible = false; if(me.pick) me.pick.visible = false;
        const a = camA + t * 0.12, rr = camR * (1 - k * 0.2), chest = me.rig.group.position.clone().add(new V3(0, 1.3, 0));
        cam.fov = 55; cam.updateProjectionMatrix();
        cam.position.set(base.x + Math.sin(a) * rr, base.y + 3 + k * 2.6, base.z + Math.cos(a) * rr); cam.lookAt(chest.x, chest.y + 0.2, chest.z);
        R.setRenderTarget(null); R.render(o.scene, cam);
      } else if(shot === 'hero'){
        const k = (t - T.hero) / (T.comet - T.hero);
        heroRig.group.position.set(0, 0, 0); heroRig.group.rotation.set(0, 0, 0);
        o.pose(heroRig, t, 'hero');
        rings.forEach((m, n)=>{ m.rotation.x += dt * (0.6 + n * 0.3); m.rotation.y += dt * (0.9 - n * 0.2); m.scale.setScalar(0.6 + ease(k * 2) * 0.5); m.material.opacity = 0.9 * ease(k * 3); });
        bubble.material.uniforms.k.value = ease((k - 0.25) * 2.5); bubble.material.uniforms.time.value = t;
        heroStreaks.forEach((m)=>{ m.position.y += dt * 6; if(m.position.y > 9) m.position.y -= 14; });
        cam.fov = 38; cam.position.set(Math.sin(k * 0.6) * 0.35, 1.5, 4.6 - ease(k) * 1.1); cam.lookAt(0, 1.32, 0); cam.updateProjectionMatrix();
        R.setRenderTarget(null); R.render(heroScene, cam);
      } else if(shot === 'comet' || shot === 'portal'){
        const inPortal = shot === 'portal';
        const k = inPortal ? (t - T.portal) / (T.end - T.portal) : (t - T.comet) / (T.tunnel - T.comet);
        cam.fov = 60; cam.updateProjectionMatrix();
        if(!inPortal){
          // right to left across the stars
          const p = new V3(90 - k * 190, 30 - k * 40 + Math.sin(k * 3) * 8, -160 + k * 40), v = new V3(-190, -40 + Math.cos(k * 3) * 24, 40).normalize();
          cm.position.copy(p); cm.userData.tail.quaternion.setFromUnitVectors(new V3(0, 1, 0), v.clone().negate());
          cm.userData.tail.scale.setScalar(0.8 + k * 0.6);
          cam.position.set(0, 0, 0); cam.lookAt(p.x * 0.4, p.y * 0.4, -200);
          portal.visible = false; burst.material.opacity = 0; rays.children.forEach(m=> m.material.opacity = 0);
        } else {
          // into the portal: closer and closer, then a burst of light
          portal.visible = true; portal.rotation.z = t * 0.25; portal.position.set(0, 0, -900 + ease(k) * 700);
          const p = new V3(-8 + k * 8, -4 + k * 4, -60 - ease(k) * 220);
          cm.position.copy(p); cm.userData.tail.quaternion.setFromUnitVectors(new V3(0, 1, 0), new V3(0.05, 0.02, 1).normalize());
          cam.position.set(0, 2, 30); cam.lookAt(0, 0, -400);
          const b = clamp((k - 0.6) / 0.4, 0, 1);
          burst.position.copy(portal.position); burst.scale.setScalar(10 + b * b * 900); burst.material.opacity = b;
          rays.position.copy(portal.position).add(new V3(0, 0, 10)); rays.rotation.z = t * 0.6; rays.children.forEach(m=> m.material.opacity = b * 0.8);
        }
        R.setRenderTarget(null); R.render(space, cam);
      } else if(shot === 'tunnel'){
        const k = (t - T.tunnel) / (T.portal - T.tunnel);
        lineData.forEach((d, n)=>{ d.z += d.v * dt; if(d.z > 10) d.z -= 270; tmp.position.set(Math.cos(d.a) * d.r, Math.sin(d.a) * d.r, d.z); tmp.rotation.set(Math.PI / 2, 0, 0); tmp.updateMatrix(); lines.setMatrixAt(n, tmp.matrix); });
        lines.instanceMatrix.needsUpdate = true;
        tunRig.group.position.set(0.6 + Math.sin(t * 0.7) * 0.3, -1.0 + Math.sin(t * 0.9) * 0.2, -4.2);
        tunRig.group.rotation.set(0.5 + Math.sin(t * 0.6) * 0.4, 2.6 + t * 0.35, 0.3 + Math.sin(t * 0.5) * 0.3);
        o.pose(tunRig, t, 'tumble');
        cam.fov = 70; cam.updateProjectionMatrix(); cam.position.set(Math.sin(t * 13) * 0.03, Math.cos(t * 11) * 0.03, 0); cam.lookAt(0, 0, -10);
        R.setRenderTarget(null); R.render(tunnel, cam);
      }
    };
    function finish(choice){
      if(cine.done) return;
      cine.done = true; cine.choice = choice;
      o.onChoice(choice, cine);
    }
    cine.white = (on)=>{ q('.white').style.opacity = on ? '1' : '0'; };
    cine.loading = (txt)=>{ q('.load').textContent = txt; };
    let gone = false;
    cine.dispose3d = function(){
      if(gone) return; gone = true;
      kill.forEach(k=> k.parent && k.parent.remove(k));
      [heroScene, space, tunnel, beam].forEach(sc=> sc.traverse(n=>{ if(n.geometry) n.geometry.dispose(); if(n.material) n.material.dispose(); }));
    };
    cine.dispose = function(){ cine.dispose3d(); ui.remove(); };
    // the white fades away to show where you've landed
    cine.fadeOut = function(){ cine.dispose3d(); ui.classList.add('fade'); q('.load').textContent = ''; q('.white').style.opacity = '0'; setTimeout(()=> ui.remove(), 900); };
    return cine;
  };
})();
