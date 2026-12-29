// rbx/ultimate-fx.js — the extra realism for Lobby Avenue Ultimate (rbx/ultimate-world.js builds the
// place, rbx/ultimate.js runs it):
//   NeoUltimate.FX   — camera effects: the scene is drawn into an HDR picture, then bright things
//                      glow (bloom), the sun glares and throws soft lens ghosts, highlights roll off
//                      like film, colours get a gentle grade and the corners darken a touch.
//   NeoUltimate.Life — seagulls wheeling overhead, dolphins jumping out at sea, and the sound of
//                      the place: surf on the beaches, wind on open water, gulls calling.
// Settings → "Realistic Graphics" turns the camera effects and the grass off on slow devices.
'use strict';
(function(){
  const NU = window.NeoUltimate = window.NeoUltimate || {};
  const TAU = Math.PI * 2;
  const fxOn = ()=> !(App.settings && App.settings.fx === false);

  // ================================================================== camera effects
  const FX = NU.FX = {};
  let P = null;           // passes, made the first time
  let broken = false;     // this device can't do it: draw the plain way
  const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
  function quadMat(fs, uniforms){ return new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false }); }
  function setup(renderer){
    const caps = renderer.capabilities, ext = renderer.extensions;
    if(!caps.isWebGL2) throw new Error('needs WebGL2');
    const half = !!(ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float'));
    const type = half ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const opts = { format: THREE.RGBAFormat, type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false };
    const scene = new THREE.WebGLMultisampleRenderTarget(4, 4, { format: THREE.RGBAFormat, type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    scene.samples = 4;
    const rt = ()=> new THREE.WebGLRenderTarget(4, 4, opts);
    P = { half, scene, a: rt(), b: rt(), c: rt(), d: rt(), size: new THREE.Vector2(-1, -1), cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), sq: new THREE.Scene() };
    P.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null); P.quad.frustumCulled = false; P.sq.add(P.quad);
    // 1: keep only what's brighter than paper-white (4 taps so thin glints don't flicker)
    P.bright = quadMat(`
      uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThr; varying vec2 vUv;
      vec3 b(vec2 o){ vec3 c = texture2D(tSrc, vUv + o * uTexel).rgb; float l = max(c.r, max(c.g, c.b)); return c * max(l - uThr, 0.0) / max(l, 1e-4); }
      void main(){ gl_FragColor = vec4((b(vec2(-1.0, -1.0)) + b(vec2(1.0, -1.0)) + b(vec2(-1.0, 1.0)) + b(vec2(1.0, 1.0))) * 0.25, 1.0); }`,
      { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThr: { value: 0.8 } });
    // 2: soft blur, one direction at a time (9 taps folded into 5 reads)
    P.blur = quadMat(`
      uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
      void main(){
        vec3 c = texture2D(tSrc, vUv).rgb * 0.2270270270;
        c += texture2D(tSrc, vUv + uDir * 1.3846153846).rgb * 0.3162162162; c += texture2D(tSrc, vUv - uDir * 1.3846153846).rgb * 0.3162162162;
        c += texture2D(tSrc, vUv + uDir * 3.2307692308).rgb * 0.0702702703; c += texture2D(tSrc, vUv - uDir * 3.2307692308).rgb * 0.0702702703;
        gl_FragColor = vec4(c, 1.0);
      }`, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });
    P.copy = quadMat(`uniform sampler2D tSrc; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(tSrc, vUv).rgb, 1.0); }`, { tSrc: { value: null } });
    // 3: put it all together on the screen
    P.final = quadMat(`
      uniform sampler2D tScene; uniform sampler2D tB1; uniform sampler2D tB2;
      uniform vec2 uSun; uniform float uSunOn; uniform float uAspect; uniform float uHdr; uniform float uDim;
      varying vec2 vUv;
      float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
      void main(){
        vec3 c = texture2D(tScene, vUv).rgb;
        vec3 b1 = texture2D(tB1, vUv).rgb, b2 = texture2D(tB2, vUv).rgb;
        c += b1 * 0.28 + b2 * 0.42;
        // the sun: how much of it is showing decides how hard it glares
        float sunSeen = uSunOn * clamp(lum(texture2D(tB1, uSun).rgb) * 1.4, 0.0, 1.0);
        vec2 d = (vUv - uSun) * vec2(uAspect, 1.0); float r = length(d);
        vec3 warm = vec3(1.0, 0.86, 0.64);
        c += warm * (exp(-r * 7.0) * 0.32 + exp(-r * 2.2) * 0.09) * sunSeen;
        c += warm * exp(-abs(d.y) * 120.0) * exp(-abs(d.x) * 3.0) * 0.18 * sunSeen;           // a thin horizontal streak
        // lens ghosts on the line through the middle of the picture
        vec2 g = vec2(0.5) - uSun;
        c += vec3(0.55, 0.8, 1.0) * smoothstep(0.06, 0.0, length((vUv - (uSun + g * 1.45)) * vec2(uAspect, 1.0))) * 0.10 * sunSeen;
        c += vec3(1.0, 0.7, 0.45) * smoothstep(0.035, 0.0, length((vUv - (uSun + g * 1.8)) * vec2(uAspect, 1.0))) * 0.12 * sunSeen;
        c += vec3(0.7, 1.0, 0.75) * smoothstep(0.11, 0.07, length((vUv - (uSun + g * 2.3)) * vec2(uAspect, 1.0))) * 0.045 * sunSeen;
        // film-like highlights: untouched below 0.7, then a soft shoulder (only with HDR)
        vec3 sh = 0.7 + 0.3 * (1.0 - exp(-(c - 0.7) / 0.3));
        c = mix(c, mix(c, sh, step(0.7, c)), uHdr);
        // grade: a touch more colour, cool shadows, warm highlights, gentle contrast
        float l = lum(c);
        c = mix(vec3(l), c, 1.1);
        c *= mix(vec3(0.95, 0.99, 1.05), vec3(1.0), smoothstep(0.0, 0.45, l));
        c *= mix(vec3(1.0), vec3(1.035, 1.0, 0.95), smoothstep(0.55, 1.0, l));
        c = clamp(c, 0.0, 1.0);
        c = mix(c, c * c * (3.0 - 2.0 * c), 0.14);
        // corners a little darker
        vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0) / max(uAspect, 1.0);
        c *= 1.0 - dot(q, q) * 0.42;
        c *= 1.0 - uDim;
        // dither (no banding in the sky)
        c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
        gl_FragColor = vec4(c, 1.0);
      }`, { tScene: { value: null }, tB1: { value: null }, tB2: { value: null }, uSun: { value: new THREE.Vector2() }, uSunOn: { value: 0 }, uAspect: { value: 1 }, uHdr: { value: half ? 1 : 0 }, uDim: { value: 0 } });
  }
  function pass(renderer, mat, target){ P.quad.material = mat; renderer.setRenderTarget(target); renderer.render(P.sq, P.cam); }
  const _v = new THREE.Vector2(), _s = new THREE.Vector3();
  FX.ok = ()=> !broken;
  FX.dim = 0;
  // draw the frame with effects; false = do it the plain way
  FX.render = function(renderer, scene, camera){
    if(broken || !fxOn() || !App.lobbyUltimate) return false;
    if(renderer.xr && renderer.xr.isPresenting) return false;
    try{
      if(!P) setup(renderer);
      renderer.getDrawingBufferSize(_v);
      const W = Math.max(1, _v.x | 0), H = Math.max(1, _v.y | 0);
      if(W !== P.size.x || H !== P.size.y){
        P.size.set(W, H);
        P.scene.setSize(W, H);
        const w4 = Math.max(1, W >> 2), h4 = Math.max(1, H >> 2), w8 = Math.max(1, W >> 3), h8 = Math.max(1, H >> 3);
        P.a.setSize(w4, h4); P.b.setSize(w4, h4); P.c.setSize(w8, h8); P.d.setSize(w8, h8);
      }
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(P.scene); renderer.render(scene, camera);
      // bloom: a quarter-size glow and an eighth-size wide glow
      P.bright.uniforms.tSrc.value = P.scene.texture; P.bright.uniforms.uTexel.value.set(1 / W, 1 / H);
      P.bright.uniforms.uThr.value = P.half ? 1.0 : 0.9;   // only things brighter than white glow (no haze over sand)
      pass(renderer, P.bright, P.a);
      const bl = P.blur.uniforms;
      bl.tSrc.value = P.a.texture; bl.uDir.value.set(1 / P.a.width, 0); pass(renderer, P.blur, P.b);
      bl.tSrc.value = P.b.texture; bl.uDir.value.set(0, 1 / P.a.height); pass(renderer, P.blur, P.a);
      P.copy.uniforms.tSrc.value = P.a.texture; pass(renderer, P.copy, P.c);
      bl.tSrc.value = P.c.texture; bl.uDir.value.set(1.6 / P.c.width, 0); pass(renderer, P.blur, P.d);
      bl.tSrc.value = P.d.texture; bl.uDir.value.set(0, 1.6 / P.c.height); pass(renderer, P.blur, P.c);
      // where the sun is on screen
      const f = P.final.uniforms, sd = NU.World && NU.World.sunDir ? NU.World.sunDir() : null;
      let on = 0;
      if(sd){
        _s.copy(sd).multiplyScalar(1000).add(camera.position).project(camera);
        const inFront = _s.z < 1 && _s.z > -1;
        f.uSun.value.set(_s.x * 0.5 + 0.5, _s.y * 0.5 + 0.5);
        const edge = Math.max(Math.abs(_s.x), Math.abs(_s.y));
        on = inFront ? Math.max(0, Math.min(1, (1.25 - edge) / 0.35)) : 0;
      }
      f.uSunOn.value = on; f.uAspect.value = W / H; f.uDim.value = FX.dim;
      f.tScene.value = P.scene.texture; f.tB1.value = P.a.texture; f.tB2.value = P.c.texture;
      pass(renderer, P.final, prev);
      return true;
    }catch(e){
      broken = true;
      try{ console.warn('[Neoblox] camera effects off on this device:', e && e.message); }catch(_){}
      try{ renderer.setRenderTarget(null); }catch(_){}
      return false;
    }
  };

  // ================================================================== the living world
  const Life = NU.Life = {};
  let L = null;
  const rand = (seed)=>{ let t = seed >>> 0 || 1; return ()=>{ t = (t * 16807) % 2147483647; return t / 2147483647; }; };
  function flat0(pts, mat){ const sh = new THREE.Shape(); sh.moveTo(pts[0][0], pts[0][1]); pts.slice(1).forEach(q=> sh.lineTo(q[0], q[1])); const geo = new THREE.ShapeGeometry(sh); geo.rotateX(Math.PI/2); return new THREE.Mesh(geo, mat); }
  function gullMesh(){
    const g = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.7 }), grey = new THREE.MeshStandardMaterial({ color: 0x8d97a3, roughness: 0.7 }), dark = new THREE.MeshStandardMaterial({ color: 0x2a2e35, roughness: 0.6 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), white); body.scale.set(1, 0.85, 2.4); g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), white); head.position.set(0, 0.06, 0.36); g.add(head);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.12, 6), new THREE.MeshStandardMaterial({ color: 0xf2b134, roughness: 0.5 })); beak.rotation.x = Math.PI/2; beak.position.set(0, 0.05, 0.5); g.add(beak);
    const tail = flat0([[-0.1, -0.3], [0.1, -0.3], [0.07, -0.52], [-0.07, -0.52]], white); g.add(tail);
    // wings: a broad inner part and a long swept-back outer part with a black tip (flat shapes)
    const flat = (pts, mat)=>{ const sh = new THREE.Shape(); sh.moveTo(pts[0][0], pts[0][1]); pts.slice(1).forEach(q=> sh.lineTo(q[0], q[1])); const geo = new THREE.ShapeGeometry(sh); geo.rotateX(Math.PI/2); return new THREE.Mesh(geo, mat); };
    [white, grey, dark].forEach(m=> m.side = THREE.DoubleSide);
    const wings = [];
    for(const s of [-1, 1]){
      const pivot = new THREE.Group(); pivot.position.set(s * 0.1, 0.05, 0.04);
      pivot.add(flat([[0, 0.16], [s * 0.62, 0.1], [s * 0.62, -0.14], [0, -0.16]], white));
      const outerPivot = new THREE.Group(); outerPivot.position.x = s * 0.62; pivot.add(outerPivot);
      outerPivot.add(flat([[0, 0.1], [s * 0.42, 0.0], [s * 0.42, -0.14], [0, -0.14]], grey));
      outerPivot.add(flat([[s * 0.42, 0.0], [s * 0.7, -0.12], [s * 0.42, -0.14]], dark));
      g.add(pivot); wings.push({ pivot, outerPivot, s });
    }
    g.userData.wings = wings;
    return g;
  }
  function dolphinMesh(){
    const g = new THREE.Group();
    const geo = new THREE.SphereGeometry(0.34, 16, 12); geo.scale(1, 0.9, 3.6);
    const P = geo.attributes.position, col = [];
    for(let i = 0; i < P.count; i++){ const y = P.getY(i), z = P.getZ(i); const top = y > -0.05 ? 1 : Math.max(0, (y + 0.3) / 0.25); const c = 0.78 - top * 0.42; col.push(c * 0.92, c * 0.98, c * 1.06); if(z < -0.7) P.setY(i, y * (1 - (-0.7 - z) * 0.35)); }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
    const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.05 });
    const body = new THREE.Mesh(geo, skin); g.add(body);
    const darkSkin = new THREE.MeshStandardMaterial({ color: 0x4a5866, roughness: 0.35 });
    const snout = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.42, 8), darkSkin); snout.rotation.x = Math.PI/2; snout.position.set(0, -0.04, 1.35); g.add(snout);
    const finShape = new THREE.Shape(); finShape.moveTo(0, 0); finShape.lineTo(0.42, 0); finShape.quadraticCurveTo(0.05, 0.12, -0.12, 0.42); finShape.lineTo(0, 0);
    const fin = new THREE.Mesh(new THREE.ExtrudeGeometry(finShape, { depth: 0.035, bevelEnabled: false }), darkSkin); fin.rotation.y = Math.PI/2; fin.position.set(0.017, 0.26, 0.15); g.add(fin);
    const fluke = flat0([[0, -1.12], [0.52, -1.5], [0.36, -1.6], [0, -1.42], [-0.36, -1.6], [-0.52, -1.5]], darkSkin); darkSkin.side = THREE.DoubleSide; g.add(fluke);
    g.traverse(o=>{ if(o.isMesh) o.castShadow = true; });
    return g;
  }
  Life.start = function(scene){
    Life.stop();
    const r = rand(2027);
    L = { scene, gulls: [], pod: [], podT: 4 + r()*4, gullCallT: 3, r };
    const n = (typeof isTouchDevice === 'function' && isTouchDevice()) ? 7 : 12;
    for(let i = 0; i < n; i++){
      const m = gullMesh(); m.scale.setScalar(1.15); scene.add(m);
      const followsYou = i % 2 === 1;
      L.gulls.push({ m, follows: followsYou, cx: (r() - 0.5) * 30, cz: (r() - 0.5) * 30, R: 14 + r()*26, h: 13 + r()*16, sp: (0.16 + r()*0.1) * (r() < 0.5 ? -1 : 1), a: r()*TAU, ph: r()*TAU, flapUntil: 0, nextFlap: r()*4 });
    }
    for(let i = 0; i < 3; i++){ const m = dolphinMesh(); m.visible = false; scene.add(m); L.pod.push({ m, t: -1 }); }
    ambStart();
    S.start(scene);
  };
  Life.stop = function(){
    if(L) L.gulls.concat(L.pod).forEach(q=>{ if(q.m.parent) q.m.parent.remove(q.m); q.m.traverse(o=>{ if(o.isMesh){ o.geometry.dispose(); o.material.dispose(); } }); });
    L = null;
    ambStop();
    S.stop();
  };
  Life.soon = ()=>{ if(L) L.podT = 0; };   // (for testing: dolphins right now)
  Life.tick = function(dt, t, camera){
    if(!L || !NU.World || !NU.World.ready()) return;
    const W = NU.World, cam = camera.position, r = L.r;
    // seagulls: lazy circles, sometimes flapping, banking into the turn; half of them stay near you
    L.gulls.forEach(g=>{
      if(g.follows){ g.cx += (cam.x - g.cx) * Math.min(1, dt * 0.08); g.cz += (cam.z - g.cz) * Math.min(1, dt * 0.08); }
      g.a += g.sp * dt * (24 / g.R);
      const x = g.cx + Math.cos(g.a) * g.R, z = g.cz + Math.sin(g.a) * g.R, y = g.h + Math.sin(t * 0.3 + g.ph) * 2.5;
      const dx = -Math.sin(g.a) * Math.sign(g.sp), dz = Math.cos(g.a) * Math.sign(g.sp);
      g.m.position.set(x, y, z);
      g.m.rotation.set(0, Math.atan2(dx, dz), 0); g.m.rotateZ(-Math.sign(g.sp) * 0.38);
      if(t > g.nextFlap){ g.flapUntil = t + 1.2 + r()*1.8; g.nextFlap = g.flapUntil + 2 + r()*6; }
      const flapping = t < g.flapUntil;
      const k = flapping ? Math.sin(t * 9 + g.ph) : 0;
      g.m.userData.wings.forEach(w=>{ w.pivot.rotation.z = w.s * (flapping ? k * 0.75 + 0.1 : 0.12 + Math.sin(t * 1.3 + g.ph) * 0.04); w.outerPivot.rotation.z = w.s * (flapping ? k * 0.35 : -0.1); });
    });
    // dolphins: now and then a pod of three leaps out of the deep water in front of you
    L.podT -= dt;
    if(L.podT <= 0 && L.pod.every(d=> d.t < 0)){
      L.podT = 9 + r()*12;
      const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd); fwd.y = 0; if(fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1); fwd.normalize();
      for(let tries = 0; tries < 8; tries++){
        const side = (r() - 0.5) * 1.1, dist = 22 + r()*30;
        const dir = fwd.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), side);
        const x = cam.x + dir.x * dist, z = cam.z + dir.z * dist;
        if(W.groundAt(x, z) > -5) continue;
        const head = r()*TAU;
        L.pod.forEach((d, i)=>{ d.t = -i * 0.32 - 0.001; d.x0 = x + Math.cos(head + 1.57) * (i - 1) * 2.2 - Math.cos(head) * i * 1.2; d.z0 = z + Math.sin(head + 1.57) * (i - 1) * 2.2 - Math.sin(head) * i * 1.2; d.head = head; d.jumps = 2 + (r() < 0.5 ? 1 : 0); d.go = true; d.splashed = {}; });
        break;
      }
    }
    L.pod.forEach(d=>{
      if(!d.go){ d.m.visible = false; return; }
      d.t += dt;
      if(d.t < 0){ d.m.visible = false; return; }
      const JT = 1.25, JL = 7.5, k = d.t % JT / JT, j = Math.floor(d.t / JT);
      if(j >= d.jumps){ d.go = false; d.t = -1; d.m.visible = false; return; }
      const along = (j + k) * JL;
      const x = d.x0 + Math.cos(d.head) * along, z = d.z0 + Math.sin(d.head) * along;
      const sea = W.waveAt(x, z, t).y;
      const y = sea - 0.7 + Math.sin(k * Math.PI) * 2.6;
      d.m.visible = true;
      d.m.position.set(x, y, z);
      d.m.rotation.set(0, Math.PI/2 - d.head, 0); d.m.rotateX(-Math.cos(k * Math.PI) * 0.95);
      const key = j + (k < 0.5 ? 'up' : 'down');   // a splash leaving the water and another going back in
      if((k < 0.12 || k > 0.88) && !d.splashed[key]){
        d.splashed[key] = true;
        if(NU._foam) NU._foam(x, z, 0.8);
        S.burst(x, z, { n: 26, dir: Math.PI/2 - d.head + (k < 0.5 ? 0 : Math.PI), spread: 1.2, out: [0.6, 2.4], up: [1.5, 3.6], r: 0.4, size: [0.05, 0.11], mist: 2 });
        S.sound(0.3, x, z);
      }
    });
    ambTick(dt, t, cam);
    S.tick(dt, t, camera);
  };

  // ------------------------------------------------------------------ sound of the place
  let A = null;
  function ac(){ try{ return typeof actx === 'function' ? actx() : null; }catch(e){ return null; } }
  function vol(){ return (App.settings && App.settings.volume !== undefined) ? App.settings.volume : 1; }
  function noiseBuf(ctx){
    const b = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), d = b.getChannelData(0);
    let br = 0; for(let i = 0; i < d.length; i++){ const w = Math.random()*2 - 1; br = (br + 0.02*w) / 1.02; d[i] = w * 0.35 + br * 3.2; }
    return b;
  }
  function ambStart(){
    const ctx = ac(); if(!ctx || A) return;
    try{
      const buf = noiseBuf(ctx), out = ctx.createGain(); out.gain.value = 1; out.connect(ctx.destination);
      const chain = (type, f, q)=>{ const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = 0.8 + Math.random()*0.4; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(out); s.start(ctx.currentTime + Math.random()*0.5); return { s, fl, g }; };
      A = { ctx, out, surf: chain('lowpass', 520, 0.5), wash: chain('bandpass', 1500, 0.45), wind: chain('bandpass', 420, 0.35), gullT: 4 };
    }catch(e){ A = null; }
  }
  function ambStop(){ if(!A) return; try{ ['surf', 'wash', 'wind'].forEach(k=> A[k].s.stop()); A.out.disconnect(); }catch(e){} A = null; }
  function gull(pan){
    const ctx = A && A.ctx; if(!ctx) return;
    const n = 2 + (Math.random()*3 | 0), t0 = ctx.currentTime + 0.05, base = 1050 + Math.random()*250;
    const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null; if(p){ p.pan.value = pan; p.connect(A.out); }
    for(let i = 0; i < n; i++){
      const st = t0 + i * (0.27 + Math.random()*0.08), o = ctx.createOscillator(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
      o.type = 'sawtooth'; bp.type = 'bandpass'; bp.frequency.value = 1900; bp.Q.value = 3;
      o.frequency.setValueAtTime(base, st); o.frequency.linearRampToValueAtTime(base * 1.55, st + 0.05); o.frequency.exponentialRampToValueAtTime(base * 0.78, st + 0.24);
      g.gain.setValueAtTime(0.0001, st); g.gain.exponentialRampToValueAtTime(0.03 * vol() + 0.0002, st + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, st + 0.26);
      o.connect(bp); bp.connect(g); g.connect(p || A.out); o.start(st); o.stop(st + 0.3);
    }
  }
  function ambTick(dt, t, cam){
    if(!A){ ambStart(); if(!A) return; }
    const W = NU.World;
    // how close the nearest beach is (1 = on it, 0 = open sea)
    let f = 9; W.islands.forEach(i=>{ const d = Math.hypot(cam.x - i.x, cam.z - i.z); if(d < i.r * 4) f = Math.min(f, W.fOf(i, cam.x, cam.z)); });
    const shore = Math.max(0, 1 - Math.abs(f - 1.0) / 1.2), open = Math.min(1, Math.max(0, (f - 1.6) / 2)), high = Math.min(1, Math.max(0, (cam.y - 6) / 40));
    const v = vol(), now = A.ctx.currentTime;
    const crash = Math.pow(0.5 + 0.5 * Math.sin(t * TAU / 6.5), 3);               // a wave breaking every ~6.5 s
    A.surf.g.gain.setTargetAtTime(v * (0.035 + 0.11 * shore) * (0.55 + 0.45 * crash), now, 0.25);
    A.wash.g.gain.setTargetAtTime(v * 0.045 * shore * crash, now, 0.2);
    A.wind.g.gain.setTargetAtTime(v * (0.018 + 0.03 * open + 0.06 * high), now, 0.5);
    A.gullT -= dt;
    if(A.gullT <= 0){ A.gullT = 5 + Math.random() * 12; if(f < 3) gull(Math.random()*1.4 - 0.7); }
  }

  // ================================================================== splashes
  // NeoUltimate.Splash — water that flies: droplets (lit, round, with a glint) that arc and fall
  // back into the sea, soft white mist, bubbly foam rings, a real V-shaped wake behind boats, and
  // the sound of it all. Swimming strokes, kicks, jumping in, boats (bow spray, prop wash, wave
  // slams, sharp turns), seaplanes skimming in and dolphins all use it.
  const S = NU.Splash = {};
  let SP = null;
  const lowDev = ()=> (typeof isTouchDevice === 'function' && isTouchDevice());
  const rr = (a, b)=> a + Math.random() * (b - a);
  // a tileable, bubbly noise (foam) — used by the foam rings and the wake
  let _bubbles = null;
  function bubbleCanvas(){
    if(_bubbles) return _bubbles;
    const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
    const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, N, N);
    const r = rand(4711);
    for(let i = 0; i < 1400; i++){
      const px = r()*N, py = r()*N, s = 1 + Math.pow(r(), 3) * 9, a = 0.25 + r()*0.6;
      for(const ox of [-N, 0, N]) for(const oy of [-N, 0, N]){
        const cx = px + ox, cy = py + oy; if(cx < -12 || cx > N + 12 || cy < -12 || cy > N + 12) continue;
        const g = x.createRadialGradient(cx, cy, 0, cx, cy, s); g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(0.7, `rgba(255,255,255,${a*0.8})`); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.beginPath(); x.arc(cx, cy, s, 0, TAU); x.fill();
      }
    }
    _bubbles = c; return c;
  }
  let _noiseTex = null;
  function noiseTex(){
    if(_noiseTex) return _noiseTex;
    const t = new THREE.CanvasTexture(bubbleCanvas()); t.wrapS = t.wrapT = THREE.RepeatWrapping; _noiseTex = t; return t;
  }
  // a foam ring: a bubbly ring with lacy foam inside it, see-through between the bubbles
  let _foamTex = null;
  S.foamTex = function(){
    if(_foamTex) return _foamTex;
    const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
    const x = c.getContext('2d'), src = bubbleCanvas().getContext('2d').getImageData(0, 0, 256, 256).data, img = x.createImageData(N, N);
    for(let j = 0; j < N; j++) for(let i = 0; i < N; i++){
      const dx = (i - 63.5) / 63.5, dy = (j - 63.5) / 63.5, r = Math.hypot(dx, dy), k = (j*N + i)*4;
      const b = src[((j*4) % 256 * 256 + (i*4) % 256) * 4] / 255;
      const ring = Math.exp(-Math.pow((r - 0.82) / 0.07, 2)), inner = Math.max(0, 1 - r / 0.78) * 0.18;
      const a = Math.min(1, (ring * 1.1 + inner) * (0.2 + b * 1.1)) * (r < 1 ? 1 : 0);
      img.data[k] = img.data[k+1] = img.data[k+2] = 255; img.data[k+3] = Math.round(a * 255);
    }
    x.putImageData(img, 0, 0);
    _foamTex = new THREE.CanvasTexture(c); return _foamTex;
  };

  // drops are little quads stretched along their motion (what a camera sees of flying spray);
  // mist is a soft round puff
  function particleMaterial(){
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uBlur: { value: 0.028 }, uCamVel: { value: new THREE.Vector3() } }]),
      vertexShader: `
        attribute vec2 corner;
        attribute vec3 iPos; attribute vec3 iVel; attribute vec3 iMisc;   // misc: size, alpha, soft
        uniform float uBlur; uniform vec3 uCamVel;
        varying vec2 vUv; varying float vAlpha; varying float vSoft; varying float vAsp;
        #include <fog_pars_vertex>
        void main(){
          float size = iMisc.x; vSoft = iMisc.z; vUv = corner;
          vec4 mvPosition = modelViewMatrix * vec4(iPos, 1.0);
          vec4 ahead = modelViewMatrix * vec4(iPos + (iVel - uCamVel) * uBlur, 1.0);   // blur as the camera sees it (it may be riding along)
          vec2 dir = ahead.xy - mvPosition.xy; float len = length(dir);
          vec2 d = vec2(0.0, 1.0);
          if(len > 1e-5) d = dir / len;
          vec2 nrm = vec2(d.y, -d.x);   // (keeps the quad facing the camera)
          float streak = vSoft > 0.5 ? 0.0 : min(len, size * 5.0);
          vAsp = (size + streak * 0.5) / size;   // how long the streak is for its width (round ends)
          mvPosition.xy += nrm * corner.x * size + d * (corner.y * (size + streak * 0.5) - streak * 0.5);
          // tiny drops far away: keep at least ~1 pixel wide but fade them instead of shrinking away
          vAlpha = iMisc.y * clamp(size / max(-mvPosition.z * 0.0016, 1e-4), 0.2, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        varying vec2 vUv; varying float vAlpha; varying float vSoft; varying float vAsp;
        #include <fog_pars_fragment>
        void main(){
          vec3 c; float a;
          if(vSoft < 0.5){
            // a drop (blurred into a streak): bright, nearly white water, soft at the ends
            // a capsule: round ends however long the streak is
            vec2 q = vec2(vUv.x, vUv.y * vAsp); float e = max(vAsp - 1.0, 0.0);
            float dd = length(vec2(q.x, q.y - clamp(q.y, -e, e)));
            a = 1.0 - smoothstep(0.45, 1.0, dd);
            c = mix(vec3(0.84, 0.92, 0.97), vec3(1.25, 1.22, 1.15), 1.0 - smoothstep(0.0, 0.75, dd));
          } else {
            float r = dot(vUv, vUv);
            if(r > 1.0) discard;
            a = exp(-r * 3.2) * (1.0 - r);
            c = vec3(0.96, 0.98, 1.0);
          }
          gl_FragColor = vec4(c, a * vAlpha);
          #include <fog_fragment>
        }`,
    });
  }
  function wakeMaterial(){
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uNoise: { value: null }, uTime: { value: 0 } }]),
      vertexShader: `
        attribute vec2 aUv; attribute float aAge; attribute float aStr;
        varying vec2 vUv; varying float vAge; varying float vStr; varying vec2 vW;
        #include <fog_pars_vertex>
        void main(){
          vUv = aUv; vAge = aAge; vStr = aStr; vW = position.xz;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D uNoise; uniform float uTime;
        varying vec2 vUv; varying float vAge; varying float vStr; varying vec2 vW;
        #include <fog_pars_fragment>
        void main(){
          float x = abs(vUv.x * 2.0 - 1.0);                            // 0 middle, 1 the wake's outer edge
          float n1 = texture2D(uNoise, vW * 0.21 + vec2(uTime * 0.01, 0.0)).r;
          float n2 = texture2D(uNoise, vW * 0.07 - vec2(0.0, uTime * 0.008)).r;
          float n = n1 * 0.65 + n2 * 0.6;
          // churned white water right behind the motor, fading fast; two foam lines spreading out (the V)
          float churn = (1.0 - smoothstep(0.0, 0.5, x)) * (1.0 - smoothstep(0.0, 0.3, vAge));
          float lines = smoothstep(0.7, 0.88, x) * (1.0 - smoothstep(0.93, 1.0, x)) * (1.0 - smoothstep(0.3, 1.0, vAge));
          float trail = (1.0 - smoothstep(0.0, 0.75, x)) * 0.3 * (1.0 - smoothstep(0.1, 0.8, vAge));   // lacy foam left behind
          float a = (churn * 1.1 + lines * 1.1 + trail) * smoothstep(0.2, 0.8, n + churn * 0.3) * vStr;
          a *= smoothstep(0.0, 0.04, vUv.y);                          // soft start right at the stern
          gl_FragColor = vec4(vec3(0.97, 0.99, 1.0), clamp(a, 0.0, 0.95));
          #include <fog_fragment>
        }`,
    });
  }

  S.start = function(scene){
    S.stop();
    const N = lowDev() ? 600 : 1400;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
    geo.setAttribute('corner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const iPos = new THREE.InstancedBufferAttribute(new Float32Array(N*3), 3).setUsage(THREE.DynamicDrawUsage);
    const iVel = new THREE.InstancedBufferAttribute(new Float32Array(N*3), 3).setUsage(THREE.DynamicDrawUsage);
    const iMisc = new THREE.InstancedBufferAttribute(new Float32Array(N*3), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', iPos); geo.setAttribute('iVel', iVel); geo.setAttribute('iMisc', iMisc);
    geo.instanceCount = 0;
    const pts = new THREE.Mesh(geo, particleMaterial()); pts.frustumCulled = false; pts.renderOrder = 4; pts.userData.splash = true;
    scene.add(pts);
    SP = { scene, pts, geo, N, n: 0, p: [], wakes: {}, rush: null, sndAt: 0 };
    for(let i = 0; i < N; i++) SP.p.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, s0: 0.1, s1: 0.1, a: 1, soft: 0, g: 9.8, drag: 0.4, alive: false });
  };
  S.stop = function(){
    if(!SP) return;
    if(SP.pts.parent) SP.pts.parent.remove(SP.pts);
    SP.geo.dispose(); SP.pts.material.dispose();
    Object.values(SP.wakes).forEach(w=>{ if(w.mesh.parent) w.mesh.parent.remove(w.mesh); w.mesh.geometry.dispose(); w.mesh.material.dispose(); });
    try{ if(SP.rush){ SP.rush.s.stop(); SP.rush.g.disconnect(); } }catch(e){}
    SP = null;
  };
  // one particle; kind 0 = drop, 1 = mist
  let _next = 0;
  function emit(x, y, z, vx, vy, vz, size, kind, life, alpha){
    if(!SP) return;
    let q = null;
    for(let k = 0; k < SP.N; k++){ const i = (_next + k) % SP.N; if(!SP.p[i].alive){ q = SP.p[i]; _next = (i + 1) % SP.N; break; } }
    if(!q){ q = SP.p[_next]; _next = (_next + 1) % SP.N; }   // full: reuse the oldest-ish
    q.alive = true; q.x = x; q.y = y; q.z = z; q.vx = vx; q.vy = vy; q.vz = vz; q.age = 0;
    q.soft = kind; q.s0 = kind ? size * 0.5 : size * 0.32; q.s1 = kind ? size * 1.3 : size * 0.26; q.life = life || (kind ? rr(1.0, 1.8) : 3);
    q.g = kind ? -0.25 : 9.8; q.drag = kind ? 1.6 : 0.35; q.a = alpha || (kind ? rr(0.22, 0.4) : rr(0.8, 1.0));
  }
  S.drop = (x, y, z, vx, vy, vz, size)=> emit(x, y, z, vx, vy, vz, size, 0);
  S.mist = (x, y, z, vx, vy, vz, size, life)=> emit(x, y, z, vx, vy, vz, size, 1, life);
  // a burst: n drops thrown up and out around (x, z)
  S.burst = function(x, z, o){
    if(!SP) return;
    o = o || {};
    const W = NU.World, y = (o.y !== undefined ? o.y : W.waveAt(x, z, App.clockT).y) + 0.05;
    const n = Math.round((o.n || 20) * (lowDev() ? 0.6 : 1));
    for(let i = 0; i < n; i++){
      const a = o.dir !== undefined ? o.dir + rr(-1, 1) * (o.spread || 0.6) : Math.random() * TAU;
      const out = rr(o.out ? o.out[0] : 0.6, o.out ? o.out[1] : 2.2), up = rr(o.up ? o.up[0] : 1.5, o.up ? o.up[1] : 4);
      const r0 = rr(0, o.r || 0.25);
      emit(x + Math.sin(a) * r0, y, z + Math.cos(a) * r0, Math.sin(a) * out + (o.vx || 0) + rr(-0.2, 0.2), up, Math.cos(a) * out + (o.vz || 0) + rr(-0.2, 0.2), rr(o.size ? o.size[0] : 0.05, o.size ? o.size[1] : 0.11), 0);
    }
    for(let i = 0; i < (o.mist || 0); i++){
      const a = Math.random() * TAU, d = rr(0, o.r || 0.4);
      emit(x + Math.sin(a) * d, y + rr(0.1, 0.5), z + Math.cos(a) * d, Math.sin(a) * rr(0.2, 1) + (o.vx || 0) * 0.5, rr(0.3, 1.2), Math.cos(a) * rr(0.2, 1) + (o.vz || 0) * 0.5, rr(0.6, 1.3) * (o.mistSize || 1), 1);
    }
  };
  // jumping (or falling) into the water: a crown of spray, a column, mist, rings and a sploosh
  S.jump = function(x, z, power){
    const k = Math.max(0.25, Math.min(1.4, power || 1));
    S.burst(x, z, { n: 70 * k, out: [1.2, 3.6 * k + 0.6], up: [2.2, 5.5 * k + 1], r: 0.55, size: [0.06, 0.14], mist: Math.round(9 * k), mistSize: 1.4 });
    S.burst(x, z, { n: 22 * k, out: [0, 0.6], up: [4, 6.5 * k + 1.5], r: 0.15, size: [0.05, 0.1] });
    if(NU._foam){ NU._foam(x, z, 1); setTimeout(()=> NU._foam && NU._foam(x, z, 0.7), 260); }
    S.sound(0.55 + 0.45 * Math.min(1, k), x, z);
  };
  // one swimming stroke: a hand going into the water
  S.stroke = function(x, z, fx, fz, k){
    k = k || 1;
    S.burst(x, z, { n: 18 * k, dir: Math.atan2(fx, fz), spread: 1.7, out: [0.4, 1.6], up: [1.5, 3.2], r: 0.15, size: [0.06, 0.13], vx: fx * 0.7, vz: fz * 0.7 });
    const sea = NU.World.waveAt(x, z, App.clockT).y;
    for(let i = 0; i < 2; i++) emit(x + rr(-0.15, 0.15), sea + 0.1, z + rr(-0.15, 0.15), fx * 0.4, rr(0.2, 0.6), fz * 0.4, rr(0.35, 0.6), 1, rr(0.5, 0.8), rr(0.45, 0.7));
    if(NU._foam) NU._foam(x, z, 0.25 * k);
    S.sound(0.13 * k, x, z);
  };
  // legs kicking at the surface: low, white, churned-up water
  S.kick = function(x, z, fx, fz){
    S.burst(x, z, { n: 6, dir: Math.atan2(-fx, -fz), spread: 1.2, out: [0.2, 0.9], up: [0.6, 1.7], r: 0.25, size: [0.05, 0.1] });
    const sea = NU.World.waveAt(x, z, App.clockT).y;
    emit(x + rr(-0.25, 0.25), sea + 0.08, z + rr(-0.25, 0.25), -fx * 0.3, rr(0.1, 0.4), -fz * 0.3, rr(0.3, 0.55), 1, rr(0.4, 0.7), rr(0.4, 0.65));
  };
  S.sound = function(power, x, z){
    const ctx = ac(); if(!ctx) return;
    const now = performance.now(); if(power < 0.3 && now - (SP ? SP.sndAt : 0) < 70) return; if(SP) SP.sndAt = now;
    let d = 0; if(App.camera && x !== undefined){ d = Math.hypot(App.camera.position.x - x, App.camera.position.z - z); }
    const g0 = vol() * (0.04 + 0.32 * power) / (1 + d / 9); if(g0 < 0.002) return;
    try{
      if(!S._buf){ S._buf = noiseBuf(ctx); }
      const t0 = ctx.currentTime, dur = 0.12 + power * 0.9;
      const src = ctx.createBufferSource(); src.buffer = S._buf; src.playbackRate.value = rr(0.85, 1.25);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400 - power * 1300 + rr(-200, 200); bp.Q.value = 0.8;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(g0, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(bp); bp.connect(g); g.connect(ctx.destination); src.start(t0, Math.random() * 2); src.stop(t0 + dur + 0.05);
      if(power > 0.4){   // the deep 'ploomp' of a body going in
        const o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'sine';
        o.frequency.setValueAtTime(190, t0); o.frequency.exponentialRampToValueAtTime(55, t0 + 0.3);
        og.gain.setValueAtTime(0.0001, t0); og.gain.exponentialRampToValueAtTime(g0 * 0.9, t0 + 0.02); og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
        o.connect(og); og.connect(ctx.destination); o.start(t0); o.stop(t0 + 0.4);
      }
    }catch(e){}
  };
  // the hiss of water rushing past a hull (0..1)
  function rush(level){
    const ctx = ac(); if(!ctx || !SP) return;
    if(!SP.rush){
      if(level < 0.02) return;
      try{
        if(!S._buf) S._buf = noiseBuf(ctx);
        const s = ctx.createBufferSource(); s.buffer = S._buf; s.loop = true;
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.5;
        const g = ctx.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(ctx.destination); s.start();
        SP.rush = { s, f, g };
      }catch(e){ return; }
    }
    SP.rush.g.gain.setTargetAtTime(vol() * 0.09 * level, ctx.currentTime, 0.15);
    SP.rush.f.frequency.setTargetAtTime(700 + level * 900, ctx.currentTime, 0.2);
  }
  S.rushLevel = 0;

  // ---- wakes: one ribbon per boat, built from where its stern has been
  const WAKE_MAX = 72, WAKE_LIFE = 7;
  function wakeFor(id){
    let w = SP.wakes[id];
    if(w) return w;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(WAKE_MAX * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aUv', new THREE.BufferAttribute(new Float32Array(WAKE_MAX * 2 * 2), 2).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAge', new THREE.BufferAttribute(new Float32Array(WAKE_MAX * 2), 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aStr', new THREE.BufferAttribute(new Float32Array(WAKE_MAX * 2), 1).setUsage(THREE.DynamicDrawUsage));
    const idx = []; for(let i = 0; i < WAKE_MAX - 1; i++){ const a = i*2; idx.push(a, a+1, a+2, a+1, a+3, a+2); }
    geo.setIndex(idx); geo.setDrawRange(0, 0);
    const mat = wakeMaterial(); mat.uniforms.uNoise.value = noiseTex();
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 2;
    SP.scene.add(mesh);
    w = SP.wakes[id] = { mesh, pts: [], acc: 0, seen: 0, last: null };
    return w;
  }
  function wakeSample(w, x, z, yaw, str, half){
    const px = Math.cos(yaw), pz = -Math.sin(yaw);  // the boat's right-hand side
    w.pts.unshift({ x, z, px, pz, t: App.clockT, str, half });
    if(w.pts.length > WAKE_MAX) w.pts.length = WAKE_MAX;
  }
  function buildWake(w, t){
    const W = NU.World, g = w.mesh.geometry;
    const P = g.attributes.position.array, U = g.attributes.aUv.array, Ag = g.attributes.aAge.array, St = g.attributes.aStr.array;
    while(w.pts.length && t - w.pts[w.pts.length - 1].t > WAKE_LIFE) w.pts.pop();
    const n = w.pts.length;
    let along = 0;
    for(let i = 0; i < n; i++){
      const s = w.pts[i], age = Math.min(1, (t - s.t) / WAKE_LIFE);
      if(i) along += Math.hypot(s.x - w.pts[i-1].x, s.z - w.pts[i-1].z);
      const half = s.half + (t - s.t) * (1.4 + 2.8 * s.str);          // the V spreads out as it ages
      for(const side of [0, 1]){
        const sg = side ? 1 : -1, x = s.x + s.px * half * sg, z = s.z + s.pz * half * sg, k = (i*2 + side);
        P[k*3] = x; P[k*3+1] = W.waveAt(x, z, t).y + 0.05; P[k*3+2] = z;
        U[k*2] = side; U[k*2+1] = along / 12; Ag[k] = age; St[k] = s.str;
      }
    }
    g.attributes.position.needsUpdate = true; g.attributes.aUv.needsUpdate = true; g.attributes.aAge.needsUpdate = true; g.attributes.aStr.needsUpdate = true;
    g.setDrawRange(0, Math.max(0, n - 1) * 6);
    w.mesh.material.uniforms.uTime.value = t;
  }

  // a boat this frame (yours or someone else's): wake, bow spray, prop wash, slams and turns
  const BOAT_TOP = 26;
  S.boat = function(id, x, y, z, yaw, speed, dt, opts){
    if(!SP || dt <= 0) return;
    opts = opts || {};
    const w = wakeFor(id), sp = Math.abs(speed), k = Math.min(1, sp / BOAT_TOP);
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw), dir = speed < 0 ? -1 : 1;
    const vx = fx * speed, vz = fz * speed;
    w.seen = App.clockT;
    // wake: a new slice behind the stern every few metres
    if(sp > 1.2){
      const sx = x - fx * 3.0 * dir, sz = z - fz * 3.0 * dir;
      if(!w.last || Math.hypot(sx - w.last.x, sz - w.last.z) > 0.9 || App.clockT - w.last.t > 0.35){ wakeSample(w, sx, sz, yaw, 0.35 + 0.65 * k, 0.75); w.last = { x: sx, z: sz, t: App.clockT }; }
    }
    // turning: how fast the heading changes
    const yr = w.prevYaw === undefined ? 0 : Math.atan2(Math.sin(yaw - w.prevYaw), Math.cos(yaw - w.prevYaw)) / dt; w.prevYaw = yaw;
    // the hull rising and slamming down on the waves
    const vy = w.prevY === undefined ? 0 : (y - w.prevY) / dt; w.prevY = y;
    const scale = lowDev() ? 0.55 : 1;
    w.acc += dt;
    const sea = NU.World.waveAt(x, z, App.clockT).y;
    // bow spray: two sheets of drops peeling off the hull's sides
    const bowRate = 260 * Math.max(0, k - 0.1) * scale;
    w.bowAcc = (w.bowAcc || 0) + bowRate * dt;
    while(w.bowAcc >= 1){
      w.bowAcc -= 1;
      const side = Math.random() < 0.5 ? -1 : 1, along = rr(0.6, 1.9) * dir;
      const px = x + fx * along + rx * side * 0.85, pz = z + fz * along + rz * side * 0.85;
      const out = rr(1.2, 1.5 + 3.4 * k), up = rr(1.0, 1.4 + 3.0 * k), fw = rr(0.35, 0.7);
      emit(px, sea + 0.08, pz, vx * fw + rx * side * out, up, vz * fw + rz * side * out, rr(0.06, 0.16), 0);
    }
    // prop wash: white water kicked up behind the motor
    const washRate = (22 * k + (sp > 0.8 ? 6 : 0)) * scale;
    w.washAcc = (w.washAcc || 0) + washRate * dt;
    while(w.washAcc >= 1){
      w.washAcc -= 1;
      const px = x - fx * 3.15 * dir + rx * rr(-0.25, 0.25), pz = z - fz * 3.15 * dir + rz * rr(-0.25, 0.25);
      emit(px, sea + 0.05, pz, vx * 0.25 - fx * dir * rr(0.5, 2) + rr(-0.6, 0.6), rr(0.6, 1.6 + 1.6 * k), vz * 0.25 - fz * dir * rr(0.5, 2) + rr(-0.6, 0.6), rr(0.04, 0.09), 0);
    }
    // white sheets of water peeling off the hull at the waterline
    w.sheetAcc = (w.sheetAcc || 0) + 60 * Math.max(0, k - 0.12) * scale * dt;
    while(w.sheetAcc >= 1){
      w.sheetAcc -= 1;
      const side = Math.random() < 0.5 ? -1 : 1, along = rr(-1.2, 1.7) * dir;
      emit(x + fx * along + rx * side * 1.05, sea + 0.15, z + fz * along + rz * side * 1.05, vx * 0.6 + rx * side * rr(0.6, 2.0), rr(0.3, 1.0), vz * 0.6 + rz * side * rr(0.6, 2.0), rr(0.5, 1.0), 1, rr(0.45, 0.8), rr(0.5, 0.8));
    }
    // mist off the bow and the wash
    w.mistAcc = (w.mistAcc || 0) + (16 * k * k) * scale * dt;
    while(w.mistAcc >= 1){
      w.mistAcc -= 1;
      const side = Math.random() < 0.5 ? -1 : 1, bow = Math.random() < 0.6;
      const px = bow ? x + fx * 1.2 * dir + rx * side * 1.1 : x - fx * 3.4 * dir, pz = bow ? z + fz * 1.2 * dir + rz * side * 1.1 : z - fz * 3.4 * dir;
      emit(px, sea + 0.3, pz, vx * 0.35 + (bow ? rx * side * 1.2 : 0), rr(0.4, 1.1), vz * 0.35 + (bow ? rz * side * 1.2 : 0), rr(0.7, 1.4), 1);
    }
    // slamming into a wave: a big sheet of spray from the bow
    if(vy < -1.1 && k > 0.35 && App.clockT - (w.slamAt || 0) > 0.5){
      w.slamAt = App.clockT;
      for(const side of [-1, 1]) S.burst(x + fx * 1.6 * dir + rx * side * 0.9, z + fz * 1.6 * dir + rz * side * 0.9, { n: 26 * k, dir: Math.atan2(rx * side, rz * side), spread: 0.7, out: [1.5, 4.5 * k + 1], up: [2, 4.5 * k + 1], size: [0.06, 0.14], vx: vx * 0.5, vz: vz * 0.5, mist: 3 });
      S.sound(0.3 + 0.35 * k, x, z);
    }
    // carving a sharp turn: a rooster tail thrown out on the outside of the turn
    if(Math.abs(yr) > 0.35 && k > 0.3){
      w.turnAcc = (w.turnAcc || 0) + Math.min(1, Math.abs(yr)) * 60 * k * scale * dt;
      const side = yr > 0 ? -1 : 1;   // the outside of the turn
      while(w.turnAcc >= 1){
        w.turnAcc -= 1;
        const px = x - fx * 1.8 * dir + rx * side * 0.9, pz = z - fz * 1.8 * dir + rz * side * 0.9;
        emit(px, sea + 0.1, pz, vx * 0.3 + rx * side * rr(2, 5) * k, rr(1.5, 3.5) * k + 0.5, vz * 0.3 + rz * side * rr(2, 5) * k, rr(0.05, 0.12), 0);
      }
    }
    if(opts.mine) S.rushLevel = Math.max(S.rushLevel, 0.2 + 0.8 * k);
  };
  // a seaplane touching the water: spray off both floats and a wake
  S.skim = function(id, x, z, yaw, speed, dt){
    if(!SP || dt <= 0) return;
    const w = wakeFor(id), k = Math.min(1, speed / 40), fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    w.seen = App.clockT;
    if(!w.last || Math.hypot(x - w.last.x, z - w.last.z) > 1.2){ wakeSample(w, x - fx * 2.2, z - fz * 2.2, yaw, 0.5 + 0.5 * k, 1.6); w.last = { x, z, t: App.clockT }; }
    const sea = NU.World.waveAt(x, z, App.clockT).y;
    w.bowAcc = (w.bowAcc || 0) + 120 * k * (lowDev() ? 0.55 : 1) * dt;
    while(w.bowAcc >= 1){
      w.bowAcc -= 1;
      const side = Math.random() < 0.5 ? -1 : 1, along = rr(-2.0, 1.2);
      const px = x + fx * along + rx * side * 1.4, pz = z + fz * along + rz * side * 1.4;
      emit(px, sea + 0.08, pz, fx * speed * 0.3 + rx * side * rr(0.8, 3), rr(1, 3.5) * k + 0.5, fz * speed * 0.3 + rz * side * rr(0.8, 3), rr(0.05, 0.12), 0);
    }
    w.mistAcc = (w.mistAcc || 0) + 14 * k * dt;
    while(w.mistAcc >= 1){ w.mistAcc -= 1; const side = Math.random() < 0.5 ? -1 : 1; emit(x - fx * 2 + rx * side * 1.4, sea + 0.3, z - fz * 2 + rz * side * 1.4, fx * speed * 0.25, rr(0.4, 1), fz * speed * 0.25, rr(1, 2), 1); }
    S.rushLevel = Math.max(S.rushLevel, 0.4 + 0.6 * k);
  };

  S.tick = function(dt, t, camera){
    if(!SP) return;
    const W = NU.World, p = SP.p, A1 = SP.geo.attributes, pos = A1.iPos.array, vel = A1.iVel.array, misc = A1.iMisc.array;
    dt = Math.min(dt, 0.05);
    let n = 0;
    for(let i = 0; i < SP.N; i++){
      const q = p[i];
      if(!q.alive) continue;
      q.age += dt;
      q.vy -= q.g * dt;
      const d = Math.max(0, 1 - q.drag * dt); q.vx *= d; q.vz *= d; if(q.soft) q.vy *= d;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      const k = q.age / q.life;
      if(k >= 1){ q.alive = false; continue; }
      if(!q.soft && q.vy < 0 && q.y < W.waveAt(q.x, q.z, t).y){ q.alive = false; continue; }   // back in the sea
      pos[n*3] = q.x; pos[n*3+1] = q.y; pos[n*3+2] = q.z;
      vel[n*3] = q.vx; vel[n*3+1] = q.vy; vel[n*3+2] = q.vz;
      misc[n*3] = q.s0 + (q.s1 - q.s0) * k;
      misc[n*3+1] = q.a * (q.soft ? Math.sin(Math.min(1, k * 1.6) * Math.PI * 0.5) * (1 - k) : (k < 0.85 ? 1 : (1 - k) / 0.15));
      misc[n*3+2] = q.soft;
      n++;
    }
    SP.geo.instanceCount = n;
    if(n){ A1.iPos.needsUpdate = true; A1.iVel.needsUpdate = true; A1.iMisc.needsUpdate = true; }
    // how fast the camera itself is moving (riding a boat, the spray beside you hardly blurs)
    if(camera && dt > 0){
      const cv = SP.pts.material.uniforms.uCamVel.value;
      if(SP.camPrev && SP.camPrev.distanceTo(camera.position) < 6) cv.copy(camera.position).sub(SP.camPrev).divideScalar(dt); else cv.set(0, 0, 0);
      SP.camPrev = (SP.camPrev || new THREE.Vector3()).copy(camera.position);
    }
    // wakes: build them; drop the ones whose boats are gone and whose foam has faded
    Object.keys(SP.wakes).forEach(id=>{
      const w = SP.wakes[id];
      buildWake(w, t);
      if(!w.pts.length && t - w.seen > 1){ if(w.mesh.parent) w.mesh.parent.remove(w.mesh); w.mesh.geometry.dispose(); w.mesh.material.dispose(); delete SP.wakes[id]; }
    });
    rush(S.rushLevel); S.rushLevel = 0;
  };
})();
