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
  };
  Life.stop = function(){
    if(L){ L.gulls.forEach(g=> g.m.parent && g.m.parent.remove(g.m)); L.pod.forEach(d=> d.m.parent && d.m.parent.remove(d.m)); }
    L = null;
    ambStop();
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
      if((k < 0.12 || k > 0.88) && NU._foam && !d.splashed[key]){ d.splashed[key] = true; NU._foam(x, z, 0.8); }
    });
    ambTick(dt, t, cam);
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
})();
