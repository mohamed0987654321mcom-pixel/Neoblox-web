// rbx/tb-bg-sky.js — THUNDER BATTLEGROUNDS' air (NeoTB.BGSky): the sky over the whole day, haze that
// thickens with distance, clouds and their shadows, and the thunderstorms — towers you can see from
// 60 km away, rain, forked lightning that lights up the sky and the ground, and thunder that
// arrives as late as it really would (343 m a second).
//
//  - Everyone sees the same weather: where a storm is, and every bolt, come from the clock (TBGen).
//  - Y.GLSL is shared by everything drawn in this mode (Y.patch puts it in a material), so the ground,
//    the trees, the buildings and the sky agree on the light, the haze and the tone mapping (ACES).
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {}, Y = TB.BGSky = {}, V3 = THREE.Vector3, V4 = THREE.Vector4;
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v, lerp = (a, b, t)=> a + (b - a) * t, sm = (a, b, v)=>{ const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const NS = 4;                                          // storms the pictures know about at once (the nearest)
  Y.SOUND = 343;

  const U = Y.U = { uSun: { value: new V3(0, 1, 0) }, uDay: { value: 1 }, uDusk: { value: 0 }, uGloom: { value: 0 }, uExp: { value: 1.5 }, uTime: { value: 0 }, uHaze: { value: 1 / 26000 },
    uStorm: { value: [...Array(NS)].map(()=> new V4(0, 0, 1, 0)) }, uBolt: { value: new V4(0, 0, 0, 0) }, uNoise: { value: null }, uOrg: { value: new THREE.Vector2() }, uSunC: { value: new THREE.Color(1, 1, 1) } };

  Y.GLSL = `
    uniform vec3 uSun, uSunC; uniform float uDay, uDusk, uGloom, uExp, uTime, uHaze; uniform vec4 uStorm[${NS}]; uniform vec4 uBolt; uniform sampler2D uNoise; uniform vec2 uOrg;
    // the light of the sky in a direction (no clouds)
    vec3 bgSky(vec3 d){
      float y = max(d.y, 0.0), s = dot(d, uSun), g = max(s, 0.0);
      vec3 day = mix(vec3(0.33, 0.45, 0.62), vec3(0.036, 0.105, 0.34), 1.0 - exp(-y * 3.8)) + vec3(1.0, 0.84, 0.60) * (pow(g, 7.0) * 0.10 + pow(g, 70.0) * 0.30);
      vec3 low = mix(vec3(0.95, 0.36, 0.13), vec3(0.12, 0.13, 0.30), 1.0 - exp(-y * 5.0));
      vec3 dusk = mix(low * vec3(0.34, 0.36, 0.62), low, smoothstep(-0.5, 0.95, s)) + vec3(1.0, 0.46, 0.18) * pow(g, 14.0) * 0.85;
      vec3 night = mix(vec3(0.0085, 0.0125, 0.024), vec3(0.0018, 0.0034, 0.0095), 1.0 - exp(-y * 3.0));
      vec3 c = night + day * uDay * (1.0 - uDusk * 0.55) + dusk * uDusk * 0.8;
      float l = dot(c, vec3(0.3, 0.5, 0.2));
      return mix(c, vec3(0.40, 0.46, 0.54) * l * 0.75, uGloom * 0.88) + vec3(0.55, 0.62, 1.0) * uBolt.w * 0.16 * uGloom;
    }
    // how much of a storm is over a spot, 0..1
    float bgWet(vec2 p){ float w = 0.0; for(int i = 0; i < ${NS}; i++) w = max(w, uStorm[i].w * (1.0 - smoothstep(uStorm[i].z * 0.70, uStorm[i].z, distance(p, uStorm[i].xy)))); return w; }
    // thicker with distance, thinner high up
    vec3 bgHaze(vec3 c, vec3 P, vec3 C){
      vec3 v = P - C; float d = length(v); vec3 n = v / max(d, 0.001);
      float f = 1.0 - exp(-d * uHaze * exp(-max(0.0, (C.y + P.y) * 0.5) / 2400.0) * (1.0 + uGloom * 11.0));
      return mix(c, bgSky(normalize(vec3(n.x, max(n.y, 0.0) * 0.7 + 0.015, n.z))), f);
    }
    // tone mapping (ACES filmic), then the screen's gamma
    vec3 bgOut(vec3 c){ c *= uExp; c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14); return pow(max(c, 0.0), vec3(0.4545)); }
    // clouds drifting over the sun
    float bgShade(vec2 p){ float n = texture2D(uNoise, (p + uOrg + uTime * vec2(9.0, 4.0)) / 4096.0).r; return mix(1.0, 0.42, smoothstep(0.50, 0.68, n) * uDay) * (1.0 - bgWet(p) * 0.8); }
    // lightning on the ground: a light as high as the cloud, straight from the bolt
    float bgFlash(vec3 P, vec3 N){ vec3 v = uBolt.xyz - P; float d2 = dot(v, v); return uBolt.w * (0.35 + 0.65 * max(dot(N, v * inversesqrt(d2)), 0.0)) * 5.0 / (1.0 + d2 / 1.6e6); }`;

  // put the shared light, haze and tone mapping into a three.js material (its colours are screen colours: they're
  // turned into light first). o: { wet: gets wet, vert / frag: more code, extra: more uniforms, linear: colours already are light }
  Y.patch = function(mat, o){
    o = o || {}; const prev = mat.onBeforeCompile;
    mat.fog = false;
    mat.onBeforeCompile = function(sh, r){
      Object.assign(sh.uniforms, U, o.extra || {});
      sh.vertexShader = 'varying vec3 vBP;\n' + (o.vpars || '') + '\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (o.vert || '')).replace('#include <project_vertex>', `#include <project_vertex>
        vec4 bwp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          bwp = instanceMatrix * bwp;
        #endif
        vBP = (modelMatrix * bwp).xyz;`);
      let f = sh.fragmentShader;
      f = 'varying vec3 vBP;\n' + Y.GLSL + '\n' + (o.fpars || '') + '\n' + f;
      f = f.replace('#include <color_fragment>', '#include <color_fragment>\n' + (o.linear ? '' : 'diffuseColor.rgb = pow(diffuseColor.rgb, vec3(2.2));') + '\nfloat bWet = ' + (o.wet === false ? '0.0' : 'bgWet(vBP.xz)') + ';\n' + (o.frag || ''));
      f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, roughnessFactor * 0.45, bWet);\n' + (o.rough || ''));
      if(o.normal) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + o.normal);
      f = f.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float bSh = bgShade(vBP.xz); reflectedLight.directDiffuse *= bSh; reflectedLight.directSpecular *= bSh;
        reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.62, 0.70, 1.0) * bgFlash(vBP, normalize((vec4(normal, 0.0) * viewMatrix).xyz));` + (o.light || ''));
      f = f.replace('#include <tonemapping_fragment>', '').replace('#include <encodings_fragment>', '').replace('#include <fog_fragment>', 'gl_FragColor.rgb = bgOut(bgHaze(gl_FragColor.rgb, vBP, cameraPosition));');
      sh.fragmentShader = f; if(prev) prev.call(this, sh, r);
    };
    const key = (o.key || '') + (o.vert || '') + (o.frag || '') + (o.wet === false ? 'd' : 'w') + (o.linear ? 'l' : 's');
    mat.customProgramCacheKey = ()=> 'bg:' + key;
    return mat;
  };

  // ------------------------------------------------------------------ one sky, for as long as you're in the mode
  Y.create = function(renderer, scene, o){
    const S = { storms: [], here: 0, bolts: [], t: 0, elev: 1 }, G = window.TBGen, FAR = 1;
    // ---- the dome
    const domeF = `varying vec3 vD; ${Y.GLSL}
      float h31(vec3 p){ p = fract(p * vec3(443.897, 441.423, 437.195)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
      void main(){
        vec3 d = normalize(vD); vec3 c = bgSky(d); float s = dot(d, uSun), night = 1.0 - uDay;
        // stars, the moon, the sun
        if(d.y > 0.0 && night > 0.02){ vec3 q = d * 190.0, g = floor(q); float r = h31(g); if(r > 0.988){ float w = length(fract(q) - 0.5); c += vec3(0.8 + 0.4 * fract(r * 91.0), 0.9, 1.0) * smoothstep(0.32, 0.0, w) * (r - 0.985) * 46.0 * night * (0.75 + 0.25 * sin(uTime * 3.0 + r * 900.0)) * (1.0 - uGloom); } }
        float m = dot(d, -uSun); if(m > 0.0 && night > 0.02){ c += vec3(0.75, 0.82, 1.0) * night * (smoothstep(0.99965, 0.9998, m) * 1.5 + pow(m, 260.0) * 0.10) * (1.0 - uGloom); }
        c += uSunC * (smoothstep(0.99988, 0.99994, s) * 26.0) * (1.0 - uGloom) * step(-0.03, d.y);
        // the clouds: a layer 1,900 m up, lit from the sun's side
        float up = 1900.0 - cameraPosition.y;
        if(d.y > 0.004 && up > 0.0){
          float t = up / d.y; vec2 p = cameraPosition.xz + d.xz * t; vec2 q = p + uOrg + uTime * vec2(9.0, 4.0); float fade = exp(-t / 34000.0);
          float w = bgWet(p), n = texture2D(uNoise, q / 8192.0).r * 0.62 + texture2D(uNoise, q / 2048.0).g * 0.28 + texture2D(uNoise, q / 512.0).a * 0.10;
          vec2 sd = normalize(uSun.xz + 0.0001) * 420.0; float n2 = texture2D(uNoise, (q + sd) / 8192.0).r * 0.7 + texture2D(uNoise, (q + sd) / 2048.0).g * 0.3;
          float cov = mix(0.545, 0.20, max(w, uGloom * 0.9)), a = smoothstep(cov, cov + 0.20, n), li = clamp(0.62 + (n - n2) * 3.2, 0.18, 1.25);
          vec3 lit = uSunC * (0.012 + uDay * 0.72 + uDusk * 0.5) * li * (0.80 + uDusk * 0.35) + bgSky(vec3(0.0, 1.0, 0.0)) * 0.55, dark = vec3(0.062, 0.071, 0.092) * (0.05 + uDay * 0.95);
          vec3 cl = mix(lit, dark * (0.7 + n * 0.8), max(w, uGloom * 0.92)); vec2 bd = (p - uBolt.xz) / 2600.0; cl += vec3(0.62, 0.70, 1.0) * uBolt.w * exp(-dot(bd, bd)) * 3.2 * (0.4 + n);
          c = mix(c, cl, a * fade * 0.97);
        }
        // storms far away: dark towers with flat tops, and rain falling out of them
        vec2 hd = d.xz / max(length(d.xz), 0.0001); float ty = d.y / max(length(d.xz), 0.0001);
        for(int i = 0; i < ${NS}; i++){
          vec4 st = uStorm[i]; if(st.w < 0.02) continue; vec2 to = st.xy - cameraPosition.xz; float al = dot(to, hd), D = length(to); if(al < 0.0 || D < st.z * 1.15) continue;
          float b = (to.x * hd.y - to.y * hd.x) / st.z, hgt = cameraPosition.y + al * ty; float n = texture2D(uNoise, vec2(b * 0.23 + st.x * 0.0001, hgt / 9000.0 + st.y * 0.0001)).r, n1 = texture2D(uNoise, vec2(b * 0.9, hgt / 2400.0)).g;
          float top = 10500.0 * (0.72 + n * 0.5), wide = mix(0.86, 1.32, smoothstep(6500.0, 9800.0, hgt)) * (0.78 + n * 0.45);
          float a = (1.0 - smoothstep(wide * 0.82, wide, abs(b) + (n1 - 0.5) * 0.22)) * smoothstep(1300.0, 2100.0, hgt + n1 * 500.0) * (1.0 - smoothstep(top * 0.9, top, hgt + n1 * 900.0));
          float side = clamp(0.5 + b * sign(hd.x * uSun.z - hd.y * uSun.x) * 0.45 + (n1 - 0.5) * 1.3 + hgt / 16000.0, 0.05, 1.2);
          vec3 cc = mix(vec3(0.060, 0.070, 0.092) * (0.05 + uDay), uSunC * (0.015 + uDay * 0.58 + uDusk * 0.42) * side, smoothstep(1500.0, 7000.0, hgt)); vec2 bd = vec2(((uBolt.x - cameraPosition.x) * hd.y - (uBolt.z - cameraPosition.z) * hd.x) / 3400.0, (hgt - 3600.0) / 3000.0); cc += vec3(0.62, 0.70, 1.0) * uBolt.w * exp(-dot(bd, bd)) * 2.6 * (0.35 + n1);
          float hz = exp(-D * uHaze * 0.55);
          c = mix(c, mix(bgSky(normalize(vec3(d.x, max(d.y, 0.02), d.z))), cc, hz), a * st.w * smoothstep(-0.02, 0.01, d.y) * (0.45 + 0.55 * hz));
          float rain = (1.0 - smoothstep(0.35, 0.95, abs(b))) * (1.0 - smoothstep(1300.0, 1900.0, hgt)) * smoothstep(-0.03, 0.0, d.y) * (0.45 + 0.5 * texture2D(uNoise, vec2(b * 2.1 + hgt * 0.00006, 0.3 + uTime * 0.01)).g);
          c = mix(c, vec3(0.19, 0.215, 0.26) * (0.03 + uDay * 0.75) + bgSky(vec3(hd.x, 0.05, hd.y)) * 0.18, rain * st.w * 0.72 * hz);
        }
        RAW
      }`;
    const mk = (raw)=> new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: !raw, fog: false, uniforms: U, vertexShader: `varying vec3 vD; void main(){ vD = position; ${raw ? 'gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);' : 'vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww;'} }`,
      fragmentShader: domeF.replace('RAW', raw ? 'if(d.y < 0.0) c = mix(c, vec3(0.10, 0.10, 0.085) * (0.1 + uDay), min(1.0, -d.y * 4.0)); gl_FragColor = vec4(clamp(c, 0.0, 6.0), 1.0);\n#include <encodings_fragment>\n' : 'gl_FragColor = vec4(bgOut(c) + uSunC * smoothstep(0.99988, 0.99994, s) * 1.4 * (1.0 - uGloom) * step(-0.02, d.y), 1.0);') });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), mk(false)); dome.frustumCulled = false; dome.renderOrder = -20; dome.layers.set(FAR); scene.add(dome);
    // ---- reflections and soft light from that sky, drawn again as the day goes on
    const envS = new THREE.Scene(), envD = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), mk(true)); envS.add(envD); let envRT = null, envAt = -1e9;
    function env(now){ const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(envS, 0.03); pm.dispose(); scene.environment = rt.texture; if(envRT) envRT.dispose(); envRT = rt; envAt = now; }
    // ---- lights: the sun or the moon (with shadows), and the sky's fill
    const sun = new THREE.DirectionalLight(0xffffff, 1.2), hemi = new THREE.HemisphereLight(0xcfe2ff, 0x5c5640, 0.4); [sun, hemi].forEach(l=> l.layers.enable(FAR));
    sun.castShadow = o.gfx === 'high'; const R = 78, big = o.gfx === 'high' && renderer.capabilities.maxTextureSize >= 4096; sun.shadow.mapSize.set(big ? 4096 : 2048, big ? 4096 : 2048); Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 520 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.06;
    scene.add(sun, sun.target, hemi); S.sun = sun; S.hemi = hemi;
    // ---- rain: streaks in a 32 m box that goes with you (all moved by the graphics card)
    const RN = o.gfx === 'high' ? 5200 : 1800, rg = new THREE.BufferGeometry(), rp = new Float32Array(RN * 6), re = new Float32Array(RN * 2), rr = G.rng(77);
    for(let n = 0; n < RN; n++){ const x = rr(), y = rr(), z = rr(); rp.set([x, y, z, x, y, z], n * 6); re[n * 2 + 1] = 1; } rg.setAttribute('position', new THREE.BufferAttribute(rp, 3)); rg.setAttribute('e', new THREE.BufferAttribute(re, 1));
    const rainM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, uniforms: Object.assign({ uK: { value: 0 } }, U), vertexShader: `attribute float e; uniform float uTime, uK; varying float vA; void main(){ float sp = 21.0 + fract(position.x * 57.0) * 7.0; vec3 w = vec3(3.2, -1.0, 1.4), p = position * 32.0; p.y -= uTime * sp; p.xz += uTime * w.xz * 1.6; p = mod(p - cameraPosition, 32.0) - 16.0 + cameraPosition; vA = step(fract(position.z * 91.0), uK) * (1.0 - e * 0.75) * smoothstep(16.0, 9.0, length(p - cameraPosition)) * smoothstep(0.6, 2.2, length(p - cameraPosition)); p += e * vec3(w.x * 0.05, 1.0, w.z * 0.05) * 0.62; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: 'varying float vA; uniform float uDay, uGloom; uniform vec4 uBolt; void main(){ gl_FragColor = vec4(vec3(0.62, 0.68, 0.78) * (0.35 + uDay * 0.6) + uBolt.w * 0.6, vA * 0.34); }' });
    const rain = new THREE.LineSegments(rg, rainM); rain.frustumCulled = false; rain.visible = false; rain.renderOrder = 7; scene.add(rain);
    // ---- lightning: a forked bolt from the cloud to the ground
    const boltM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uA: { value: 1 } },
      vertexShader: 'attribute vec3 dir; attribute vec2 sw; varying vec2 vS; void main(){ vec4 a = modelViewMatrix * vec4(position, 1.0); vec3 t = normalize((modelViewMatrix * vec4(dir, 0.0)).xyz); vec3 s = normalize(cross(t, normalize(a.xyz))); float w = sw.y * max(1.0, -a.z / 1500.0); a.xyz += s * sw.x * w; vS = vec2(sw.x, sw.y); gl_Position = projectionMatrix * a; }',
      fragmentShader: 'uniform float uA; varying vec2 vS; void main(){ float d = abs(vS.x), core = smoothstep(0.28, 0.08, d), glow = pow(max(0.0, 1.0 - d), 3.0); gl_FragColor = vec4((vec3(1.4, 1.5, 1.9) * core * 2.2 + vec3(0.42, 0.50, 1.0) * glow * 0.75) * uA, 1.0); }' });
    function boltMesh(b, base){
      const r = G.rng(b.seed), P = [], D = [], SW = [], IX = [], h0 = 1950, seg = (x0, y0, z0, x1, y1, z1, w)=>{ const n = P.length / 3; for(const [x, y, z] of [[x0, y0, z0], [x1, y1, z1]]) for(const s of [-1, 1]){ P.push(x, y, z); D.push(x1 - x0, y1 - y0, z1 - z0); SW.push(s, w); } IX.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); };
      const path = (x, y, z, X, Yy, Z, w, dep)=>{ let pts = [[x, y, z], [X, Yy, Z]]; const L = Math.hypot(X - x, Yy - y, Z - z), it = dep ? 4 : 6; let j = L * 0.13; for(let q = 0; q < it; q++){ const n = [pts[0]]; for(let i = 1; i < pts.length; i++){ const a = pts[i - 1], c = pts[i]; n.push([(a[0] + c[0]) / 2 + (r() - 0.5) * j * 2, (a[1] + c[1]) / 2 + (r() - 0.5) * j * 0.5, (a[2] + c[2]) / 2 + (r() - 0.5) * j * 2], c); } pts = n; j *= 0.52; }
        for(let i = 1; i < pts.length; i++){ const a = pts[i - 1], c = pts[i]; seg(a[0], a[1], a[2], c[0], c[1], c[2], w * (1 - i / pts.length * 0.45)); if(dep < 2 && r() < (dep ? 0.05 : 0.11)){ const an = r() * 6.28, l = (180 + r() * 480) / (dep + 1), dn = 0.5 + r() * 0.8; path(c[0], c[1], c[2], c[0] + Math.cos(an) * l, Math.max(base + 40, c[1] - l * dn), c[2] + Math.sin(an) * l, w * 0.42, dep + 1); } } };
      path((r() - 0.5) * 900, h0, (r() - 0.5) * 900, 0, b.ground ? base : 1100, 0, 9, 0);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('dir', new THREE.Float32BufferAttribute(D, 3)); g.setAttribute('sw', new THREE.Float32BufferAttribute(SW, 2)); g.setIndex(IX);
      const m = new THREE.Mesh(g, boltM.clone()); m.frustumCulled = false; m.renderOrder = 6; m.layers.enable(FAR); m.position.set(b.x, 0, b.z); return m;
    }
    let secAt = null;
    // look at the clock: any bolts this second, in the storms around you
    function lightning(T, cam){
      const sec = Math.floor(T); if(secAt === null || sec - secAt > 3) secAt = sec - 1;
      while(secAt < sec){ secAt++; for(const s of S.storms){ const b = G.strike(s, secAt); if(b) S.bolts.push(Object.assign(b, { t0: secAt + b.at + 1, d: Math.hypot(b.x - cam.x, b.z - cam.z), m: null, rung: false })); } }
      let fl = 0, fb = null;
      for(let n = S.bolts.length - 1; n >= 0; n--){
        const b = S.bolts[n], a = T - b.t0; if(a < 0) continue;
        const d = Math.hypot(b.x - cam.x, b.z - cam.z);
        if(a < 0.6){
          // it flickers: a bright stroke, then one or two more down the same path
          const k = Math.max(0, 1 - a / 0.13) + (a > 0.17 ? Math.max(0, 1 - (a - 0.17) / 0.10) * 0.75 : 0) + ((b.seed >>> 9 & 1) && a > 0.33 ? Math.max(0, 1 - (a - 0.33) / 0.16) * 0.55 : 0);
          if(!b.m && d < 45000){ b.m = boltMesh(b, G.elev(b.x, b.z, 60)); scene.add(b.m); } if(b.m) b.m.material.uniforms.uA.value = k * (0.4 + 0.6 * Math.exp(-d / 26000));
          const see = k * Math.exp(-d / 21000); if(see > fl){ fl = see; fb = b; }
        } else if(b.m){ scene.remove(b.m); b.m.geometry.dispose(); b.m.material.dispose(); b.m = null; }
        if(!b.rung && a >= d / Y.SOUND){ b.rung = true; S.thunders = (S.thunders || 0) + 1; S.lastThunder = { d, a }; if(d < 19000 && o.onThunder) o.onThunder(d, b); }
        if(a > Math.max(1, 19000 / Y.SOUND)) S.bolts.splice(n, 1);
      }
      if(fb) U.uBolt.value.set(fb.x - S.ox, 1500, fb.z - S.oz, fl); else U.uBolt.value.w = 0; S.flash = fl;
    }
    const col = new THREE.Color();
    S.ox = S.oz = 0;
    // every frame. cam: where you are in the world (64-bit); T: the server's clock, in seconds; ox, oz: what the picture is drawn around
    S.update = function(dt, cam, T, ox, oz){
      S.ox = ox; S.oz = oz; U.uOrg.value.set(((ox % 8192) + 8192) % 8192, ((oz % 8192) + 8192) % 8192); U.uTime.value = T % 4096;
      const day = S.day != null ? S.day : G.dayTime(T), a = (day - 0.25) * Math.PI * 2, el = Math.sin(a) * 0.93; U.uSun.value.set(Math.cos(a), Math.sin(a), 0.38).normalize(); S.elev = U.uSun.value.y; S.dayT = day;
      const e = U.uSun.value.y; U.uDay.value = sm(-0.09, 0.24, e); U.uDusk.value = Math.exp(-(e - 0.05) * (e - 0.05) / 0.020);
      // the storms around (looked up twice a second; they drift slowly)
      if((S.stT = (S.stT || 0) - dt) <= 0){ S.stT = 0.5; S.storms = G.stormsNear(cam.x, cam.z, 70000, T).slice(0, 12); }
      let here = 0; for(let n = 0; n < NS; n++){ const s = S.storms[n], v = U.uStorm.value[n]; if(s) v.set(s.x - ox, s.z - oz, s.r, s.k); else v.set(0, 0, 1, 0); if(s) here = Math.max(here, s.k * (1 - sm(s.r * 0.70, s.r, Math.hypot(s.x - cam.x, s.z - cam.z)))); }
      S.here += (here - S.here) * (1 - Math.exp(-dt * 0.8)); if(S.jump){ S.here = here; S.jump = false; }
      U.uGloom.value = S.here; rainM.uniforms.uK.value = S.here; rain.visible = S.here > 0.02;
      lightning(T, cam);
      // the sun (or the moon), its colour, and how bright everything is
      const D = U.uDay.value, K = U.uDusk.value, moon = e < -0.02, g = 1 - S.here * 0.82;
      col.setRGB(1, lerp(0.93, 0.50, clamp(K * 1.1, 0, 1)), lerp(0.82, 0.22, clamp(K * 1.1, 0, 1))); U.uSunC.value.copy(col);
      if(moon){ sun.color.setRGB(0.55, 0.68, 1); sun.intensity = 0.27 * sm(-0.02, -0.16, e) * g; } else { sun.color.copy(col); sun.intensity = 2.15 * sm(-0.02, 0.18, e) * g; }
      const sd = S.sunDir = S.sunDir || new V3(); sd.copy(U.uSun.value); if(moon) sd.negate(); if(sd.y < 0.16) sd.y = 0.16; sd.normalize();
      hemi.intensity = lerp(0.135, 0.34, D) + S.flash * 0.9; hemi.color.setRGB(lerp(0.42, 0.78, D), lerp(0.52, 0.87, D), 1); hemi.groundColor.setRGB(lerp(0.12, 0.36, D), lerp(0.13, 0.34, D), lerp(0.18, 0.27, D));
      U.uExp.value = lerp(2.5, 1.18, sm(0, 1, D)) * (1 + K * 0.30); U.uHaze.value = 1 / lerp(20000, 38000, D);
      if(scene.fog){ scene.fog.color.copy(S.horizon()); scene.fog.density = 0.00006 + S.here * 0.0011; }
      const now = performance.now(); if(U.uNoise.value && now - envAt > (o.gfx === 'high' ? 9000 : 40000)) env(now);
    };
    S.refreshEnv = ()=>{ envAt = -1e9; };
    // about the colour low in the sky, for things that only know a plain fog colour
    const hc = new THREE.Color(); S.horizon = ()=>{ const D = U.uDay.value, K = U.uDusk.value, gl = U.uGloom.value; hc.setRGB(0.06 + D * 0.66 + K * 0.22, 0.08 + D * 0.72 - K * 0.02, 0.13 + D * 0.74 - K * 0.12); return hc.lerp(col2.setRGB(0.30 * (0.25 + D), 0.33 * (0.25 + D), 0.38 * (0.25 + D)), gl * 0.85); }; const col2 = new THREE.Color();
    // the shadows stay round where you are
    S.follow = (p, gy)=>{ const f = S.f = S.f || new V3(), tx = 156 / sun.shadow.mapSize.x * 4; f.set(Math.round(p.x / tx) * tx, Math.min(p.y, gy + 30), Math.round(p.z / tx) * tx); sun.target.position.copy(f); sun.position.copy(f).addScaledVector(S.sunDir, 240); };
    S.dispose = ()=>{ S.bolts.forEach(b=>{ if(b.m){ b.m.geometry.dispose(); b.m.material.dispose(); } }); if(envRT) envRT.dispose(); envD.geometry.dispose(); envD.material.dispose(); };
    return S;
  };
})();
