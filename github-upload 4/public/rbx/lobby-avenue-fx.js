// rbx/lobby-avenue-fx.js — how the Neoblox continent looks (NeoAvenueFX): the sky from the beach to the
// edge of space, the light, the weather, the sea, the clouds, the materials and the picture pass.
// lobby-avenue.js builds the place; lobby-planes.js and lobby-cars.js move through it.
//
//  - Sky: sunlight scattered through a real atmosphere (Rayleigh + Mie + ozone), worked out into a small
//    picture (the "sky table") whenever the sun or your height has changed. The dome, the haze on far
//    things, the sea's reflections and the light on every shiny surface (PMREM) all read that same picture.
//    Climb and it thins out: darker and darker, stars, and a blue rim along a horizon that really curves.
//  - Weather: clear, golden hour, coastal fog, rainstorm — the same for everyone at the same moment, or
//    picked by hand. Rain makes paving wet: darker, shinier, with puddles you can see the sky in.
//  - Floating origin: every position in the game is a true 64-bit one; just for drawing, the whole scene is
//    moved by (FX.org.x, FX.org.z), a multiple of 1,024 m, so the graphics card only ever sees small numbers.
//    Every repeating pattern divides 1,024 m evenly, so nothing jumps when the origin does.
//  - Colours are worked out in linear HDR light and shown through ACES + sRGB. The rest of Neoblox doesn't
//    work that way, so the renderer is only switched for the moment the lobby is drawn, and put back after.
//  - Everything's textures are made here in code: no downloads. Graphics: ultra / high / low (nb_lobby_gfx).
'use strict';
(function(){
  const FX = window.NeoAvenueFX = {};
  const V3 = THREE.Vector3, TAU = Math.PI * 2;
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v, lerp = (a, b, t)=> a + (b - a) * t, sm = (a, b, x)=>{ const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  FX.clamp = clamp; FX.lerp = lerp; FX.sm = sm;
  const touch = ()=> typeof isTouchDevice === 'function' && isTouchDevice();

  // ================================================================== quality
  const KEY = 'nb_lobby_gfx';
  FX.LEVELS = {
    ultra: { name: 'Ultra', shadow: 4096, hdr: true, samples: 4, tex: 512, aniso: 16, clouds: 1, city: 1, props: 1, trees: 1, lod: 2.3, treeR: 1500, sea: 176, rooms: 1, lamps: 4, rain: 3600, traffic: 3, workers: 3 },
    high:  { name: 'High',  shadow: 2048, hdr: true, samples: 4, tex: 512, aniso: 8, clouds: 0.7, city: 0.85, props: 0.8, trees: 0.7, lod: 1.8, treeR: 1000, sea: 128, rooms: 1, lamps: 3, rain: 2400, traffic: 2, workers: 2 },
    low:   { name: 'Low',   shadow: 1024, hdr: false, samples: 0, tex: 256, aniso: 2, clouds: 0.35, city: 0.6, props: 0.45, trees: 0.35, lod: 1.0, treeR: 420, sea: 80, rooms: 0, lamps: 0, rain: 900, traffic: 0, workers: 1 },
  };
  let level = null;
  FX.auto = function(renderer){
    if(touch()) return 'low'; let name = '';
    try{ const gl = renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); name = e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : ''; }catch(e){}
    if(/swiftshader|llvmpipe|software|basic render/i.test(name) || !renderer.capabilities.isWebGL2) return 'low';
    return /rtx|radeon rx|radeon pro|apple m\d|apple gpu|gtx 1[06-9]\d|gtx 9[78]0|quadro|arc\(?tm\)? a/i.test(name) && renderer.capabilities.maxTextureSize >= 8192 ? 'ultra' : 'high';
  };
  FX.level = ()=> level || 'high';
  FX.Q = ()=> FX.LEVELS[FX.level()];
  const halfOk = (r)=> r.capabilities.isWebGL2 && !!(r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float'));
  FX.pick = function(renderer){ let s = null; try{ s = localStorage.getItem(KEY); }catch(e){} level = FX.LEVELS[s] ? s : FX.auto(renderer); if(level !== 'low' && !halfOk(renderer)) level = 'low'; return level; };
  FX.setLevel = function(l){ if(!FX.LEVELS[l]) return; try{ localStorage.setItem(KEY, l); }catch(e){} level = l; };
  FX.supported = (r)=> !!(r && r.capabilities.isWebGL2);

  // ================================================================== the clock and the weather, the same for everyone. A day is 24 minutes (nights are short); weather comes in 5 minute spells
  FX.DAY = 1440; FX.fixed = null;     // (fixed: 0..1 holds the sun still — for the weather buttons, pictures and tests)
  const clockDay = ()=>{ const u = (Date.now() / 1000 / FX.DAY) % 1; return u < 0.80 ? 0.235 + u / 0.80 * 0.53 : (0.765 + (u - 0.80) / 0.20 * 0.47) % 1; };  // 0.25 sunrise, 0.5 noon, 0.75 sunset
  FX.WEATHER = { auto: { name: 'Live', icon: '🌍' }, clear: { name: 'Clear Sun', short: 'Clear', icon: '☀️', day: 0.40 }, golden: { name: 'Golden Hour', short: 'Golden', icon: '🌅', day: 0.727 }, fog: { name: 'Coastal Fog', short: 'Fog', icon: '🌫️' }, rain: { name: 'Rainstorm', short: 'Rain', icon: '⛈️' }, night: { name: 'Night', icon: '🌙', day: 0.93 } };
  const MIX = { clear: [0, 0.42, 0], golden: [0, 0.46, 0.05], fog: [0, 0.74, 1], rain: [1, 1, 0.10], night: [0, 0.40, 0] };   // [rain, cloud cover, fog]
  let mode = 'auto'; const wx = { rain: 0, cover: 0.42, fog: 0, wet: 0, over: 0, day: null, flash: 0, next: 0 };
  FX.weather = ()=> mode; FX.setWeather = function(m){ if(FX.WEATHER[m]) mode = m; }; FX.wx = wx;
  FX.event = null; FX.liveWeather = function(){ if(FX.event) return 'night'; const n = Math.floor(Date.now() / 300000), h = hsh(n, 7, 501); if(h < 0.17) return 'rain'; if(h < 0.30) return 'fog'; const d = clockDay(); return (d > 0.69 && d < 0.76) || (d > 0.24 && d < 0.30) ? 'golden' : d < 0.235 || d > 0.765 ? 'night' : 'clear'; };
  FX.weatherNow = ()=> mode === 'auto' ? FX.liveWeather() : mode;
  // the air of the biome country you're in (lobby-biomes.js): k: how much of it (0..1). It only touches the weather while that's on Live
  const air = FX.air = { k: 0, tint: [1, 1, 1], tk: 0, sun: [1, 1, 1], haze: 1, fog: 0, cover: 0.42, rain: 0, day: null, aurora: 0, bolt: 0, mote: 0, mc: [1, 1, 1], mg: 0, mv: [0, -1, 0], ms: 0.05 }; FX.onBolt = null;
  function weather(dt, camY){
    let m = MIX[FX.weatherNow()]; const live = mode === 'auto' && !FX.event ? air.k : 0;   // (FX.event: a live event wants a clear night, see newyear.js)
    if(live > 0) m = [lerp(m[0], air.rain, live), lerp(m[1], air.cover, live), lerp(m[2], air.fog, live)]; const k = dt === 0 ? 1 : 1 - Math.exp(-dt / 2.6), W = FX.WEATHER[mode]; wx.rain = lerp(wx.rain, m[0], k); wx.cover = lerp(wx.cover, m[1], k); wx.fog = lerp(wx.fog, m[2], k); wx.wet = dt === 0 ? m[0] : clamp(wx.wet + (wx.rain > 0.35 ? dt / 7 : -dt / 45), 0, 1);
    const want = FX.fixed != null ? FX.fixed : W.day != null ? W.day : FX.event ? FX.event.day : live > 0.5 && air.day !== null ? air.day : clockDay(); if(wx.day === null || dt === 0) wx.day = want; else { let d = want - wx.day; d -= Math.round(d); wx.day = ((wx.day + clamp(d, -dt * 0.10, dt * 0.10)) % 1 + 1) % 1; }
    const below = 1 - sm(1500, 2700, camY); wx.over = Math.max(sm(0.78, 0.98, wx.cover), wx.fog * 0.45) * below; wx.here = below; U.uWet.value = wx.wet; U.uOver.value = wx.over; U.uRain.value = wx.rain * below; U.uFog.value = wx.fog * 0.0036; U.uHaze.value = 0.00004 * lerp(1, air.haze, air.k); U.uBioK.value = air.tk * air.k; const lum = air.tint[0] * 0.3 + air.tint[1] * 0.55 + air.tint[2] * 0.15 || 1; U.uBioC.value.setRGB(air.tint[0] / lum, air.tint[1] / lum, air.tint[2] / lum); U.uAur.value = air.aurora * air.k * (1 - wx.over * 0.8);
    // lightning, now and then, and its thunder as long after as the sound takes to get here
    if(wx.rain > 0.62 && below > 0.3 && !FX.still){ const t = performance.now(); const often = 1 - 0.72 * air.bolt * live; if(!wx.next) wx.next = t + (3000 + Math.random() * 7000) * often; if(t > wx.next){ wx.next = t + (5000 + Math.random() * 14000) * often; const km = 0.5 + Math.random() * 5; wx.flash = 1.1 - km * 0.13; wx.again = Math.random() < 0.6 ? t + 130 : 0; if(FX.onBolt) FX.onBolt(km); thunder(km * 1000 / 340, 1.15 - km * 0.15); } if(wx.again && t > wx.again){ wx.again = 0; wx.flash = Math.max(wx.flash, 0.7); } } else wx.next = 0;
    wx.flash *= Math.exp(-dt * 7); rainSound(wx.rain * below);
  }
  // ---- rain and thunder you can hear (made here, no files)
  let snd = null; const ac = ()=>{ try{ return typeof actx === 'function' ? actx() : null; }catch(e){ return null; } }; FX.ac = ac; FX.vol = ()=> App.settings && App.settings.volume !== undefined ? App.settings.volume : 1;
  let nbuf = null; FX.noiseBuf = function(c){ if(nbuf && nbuf.sampleRate === c.sampleRate) return nbuf; nbuf = c.createBuffer(1, c.sampleRate * 3 | 0, c.sampleRate); const d = nbuf.getChannelData(0); let l = 0; for(let i = 0; i < d.length; i++){ const w = Math.random() * 2 - 1; l = (l + 0.02 * w) / 1.02; d[i] = w * 0.5 + l * 3.2; } return nbuf; };
  function rainSound(k){ if(k < 0.02){ if(snd){ try{ snd.g.gain.setTargetAtTime(0, snd.c.currentTime, 0.2); const s = snd.s; s.stop(snd.c.currentTime + 1); }catch(e){} snd = null; } return; } const c = ac(); if(!c || c.state !== 'running') return; if(!snd){ const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = FX.noiseBuf(c); s.loop = true; f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 0.5; g.gain.value = 0; s.connect(f); f.connect(g); g.connect(c.destination); s.start(); snd = { c, s, g }; } snd.g.gain.setTargetAtTime(k * 0.13 * FX.vol() * (FX.muffle || 1), c.currentTime, 0.3); }
  function thunder(delay, p){ const c = ac(); if(!c || c.state !== 'running') return; const t = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = FX.noiseBuf(c); f.type = 'lowpass'; f.frequency.setValueAtTime(420 * p + 90, t); f.frequency.exponentialRampToValueAtTime(70, t + 2.6); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.55 * p * FX.vol() + 0.001, t + 0.06); g.gain.exponentialRampToValueAtTime(0.12 * p * FX.vol() + 0.0005, t + 0.9); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.8); s.connect(f); f.connect(g); g.connect(c.destination); s.start(t); s.stop(t + 2.9); }
  FX.thunder = thunder;

  // ================================================================== the atmosphere, here and on the graphics card (the same sums)
  const RG = 6360, RT = 6460, BR = [5.802e-3, 13.558e-3, 33.1e-3], BO = [0.650e-3, 1.881e-3, 0.085e-3], SUNE = 3.9;
  const ext = (h, c)=> BR[c] * Math.exp(-h / 8) + 6.2e-3 * Math.exp(-h / 1.2) + BO[c] * Math.max(0, 1 - Math.abs(h - 25) / 15);
  // how much sunlight gets down to height h (km) when the sun is at sine s above the horizon
  FX.sunThrough = function(s, h){
    const r = RG + (h || 0.05), b = r * s, disc = b * b - r * r + RT * RT, L = -b + Math.sqrt(Math.max(0, disc)), o = [0, 0, 0], n = 24;
    if(s < 0 && b * b - r * r + RG * RG > 0) return [0, 0, 0]; for(let i = 0; i < n; i++){ const a = L * Math.pow((i + 0.5) / n, 2), ds = L * (Math.pow((i + 1) / n, 2) - Math.pow(i / n, 2)), hh = Math.sqrt(r * r + a * a + 2 * a * b) - RG; for(let c = 0; c < 3; c++) o[c] += ext(hh, c) * ds; } return o.map(v=> Math.exp(-v));
  };
  const ATM = `
    const float RG = 6360.0, RT = 6460.0; const vec3 BR = vec3(5.802e-3, 13.558e-3, 33.1e-3), BO = vec3(0.650e-3, 1.881e-3, 0.085e-3);
    float toTop(vec3 p, vec3 d, float R){ float b = dot(p, d), c = dot(p, p) - R * R; return -b + sqrt(max(0.0, b * b - c)); }
    bool hitsGround(vec3 p, vec3 d){ float b = dot(p, d), c = dot(p, p) - RG * RG; return b < 0.0 && b * b - c > 0.0; }
    vec3 extAt(float h){ return BR * exp(-h / 8.0) + vec3(6.2e-3 * exp(-h / 1.2)) + BO * max(0.0, 1.0 - abs(h - 25.0) / 15.0); }
    vec3 sunAt(vec3 p, vec3 s){ if(hitsGround(p, s)) return vec3(0.0); float L = toTop(p, s, RT); vec3 o = vec3(0.0); for(int i = 0; i < 10; i++){ float a = (float(i) + 0.5) / 10.0, t = L * a * a, dt = L * ((a + 0.05) * (a + 0.05) - (a - 0.05) * (a - 0.05)); o += extAt(max(0.0, length(p + s * t) - RG)) * dt; } return exp(-o); }
    vec3 scatter(vec3 d, vec3 s, float H){
      vec3 p = vec3(0.0, RG + H, 0.0); bool g = hitsGround(p, d); float b = dot(p, d), L = g ? -b - sqrt(max(0.0, b * b - dot(p, p) + RG * RG)) : toTop(p, d, RT);
      float c = dot(d, s), pr = 0.0597 * (1.0 + c * c), pm = 0.0796 * (1.0 - 0.64) / pow(1.0 + 0.64 - 1.6 * c, 1.5); vec3 sum = vec3(0.0), o = vec3(0.0);
      // (from high up most of the air is halfway along a level ray, not next to you: even steps then)
      float lin = smoothstep(4.0, 14.0, H);
      for(int i = 0; i < 40; i++){ float a = (float(i) + 0.5) / 40.0, a0 = float(i) / 40.0, a1 = float(i + 1) / 40.0, t = L * mix(a * a, a, lin), dt = L * mix(a1 * a1 - a0 * a0, 0.025, lin); vec3 q = p + d * t; float h = max(0.0, length(q) - RG); vec3 e = extAt(h) * dt; vec3 T = exp(-(o + e * 0.5)); o += e; vec3 S = sunAt(q, s); vec3 dR = BR * exp(-h / 8.0); float dM = 5.6e-3 * exp(-h / 1.2);
        sum += T * dt * (S * (dR * pr + dM * pm) + (S * 0.55 + 0.04 * sunAt(vec3(0.0, RG + 12.0, 0.0), s)) * (dR + dM) * 0.0796); }
      if(g){ vec3 q = p + d * L; sum += exp(-o) * sunAt(q, s) * max(0.0, dot(normalize(q), s)) * vec3(0.05, 0.075, 0.10) * 0.318; }
      return sum * ${SUNE.toFixed(2)} * 3.14159;
    }`;

  // ================================================================== what every material here shares
  const val = (v)=> ({ value: v });
  const U = FX.U = { uLut: val(null), uSun: val(new V3(0, 1, 0)), uSunC: val(new THREE.Color()), uMoon: val(new V3(0, 1, 0)), uTime: val(0), uNight: val(0), uNoise: val(null), uHaze: val(0.00004), uDip: val(0), uSpace: val(0), uOver: val(0), uOvC: val(new THREE.Color()), uFog: val(0), uWet: val(0), uRain: val(0), uLamps: val(0), uFlash: val(0), uBioC: val(new THREE.Color(1, 1, 1)), uBioK: val(0), uAur: val(0),
    uAlb: val(null), uNR: val(null), uS0: val(null), uS1: val(null), uS2: val(null), uB0: val(new THREE.Vector4(0, 0, 1, 0)), uB1: val(new THREE.Vector4(0, 0, 1, 0)), uB2: val(new THREE.Vector4(0, 0, 1, 0)) };
  FX.org = { x: 0, z: 0 }; const SNAP = 1024;
  const SKYU = ['uLut', 'uSun', 'uNight', 'uDip', 'uOver', 'uOvC', 'uHaze', 'uFog', 'uFlash', 'uBioC', 'uBioK'];
  const SKYG = `
    uniform sampler2D uLut; uniform vec3 uSun, uOvC, uBioC; uniform float uNight, uDip, uOver, uHaze, uFog, uFlash, uBioK;
    vec3 skyL(vec3 d){ float el = asin(clamp(d.y, -1.0, 1.0)) + uDip, v = el >= 0.0 ? 0.5 + 0.5 * sqrt(min(1.0, el / (1.5708 + uDip))) : 0.5 - 0.5 * sqrt(min(1.0, -el / (1.5708 - uDip))); vec2 h = d.xz / max(1e-4, length(d.xz)), s = uSun.xz / max(1e-4, length(uSun.xz)); vec3 c = texture2D(uLut, vec2(acos(clamp(dot(h, s), -1.0, 1.0)) / 3.14159, v)).rgb * 3.0;
      c = c * c + uNight * mix(vec3(0.0095, 0.0125, 0.023), vec3(0.0030, 0.0050, 0.0125), sqrt(max(0.0, d.y))) * (1.0 - smoothstep(0.02, 0.2, uDip)); c = mix(c, uOvC * (0.80 + 0.35 * max(0.0, d.y)) + uFlash * vec3(0.5, 0.55, 0.75), uOver);
      return mix(c, uBioC * dot(c, vec3(0.30, 0.55, 0.15)) * 1.08, uBioK * (1.0 - 0.55 * sqrt(clamp(d.y, 0.0, 1.0)))); }   // (a biome country has a sky of its own colour, most of all by the horizon)
    // how much air is between two heights, as if it were all sea-level air (1.0 = every metre counts)
    float airK(float a, float b, float H){ a = max(0.0, a) / H; b = max(0.0, b) / H; float d = b - a; return abs(d) < 0.004 ? exp(-a) : (exp(-a) - exp(-b)) / d; }
    vec3 hazeMix(vec3 c, vec3 d, float D){ float y0 = cameraPosition.y, y1 = y0 + d.y * D + D * D * 7.86e-8, f = 1.0 - exp(-pow(D * uHaze * airK(y0, y1, 1900.0), 1.35) - D * uFog * airK(y0, y1, 85.0)); return mix(c, skyL(normalize(vec3(d.x, sin(-uDip) + 0.012 + max(0.0, d.y) * 0.35, d.z))), f); }`;
  FX.SKYG = SKYG;
  const HAZE = `
    { vec3 wv = (vec4(-vViewPosition, 0.0) * viewMatrix).xyz; float hd = length(wv); gl_FragColor.rgb = hazeMix(gl_FragColor.rgb, wv / max(hd, 0.001), hd); }`;
  // the ground curves away from you (past 12 km: nearer than that it's a few centimetres)
  const CURVE = `
    { float cd = max(0.0, length(mvPosition.xyz) - 12000.0); mvPosition.xyz -= viewMatrix[1].xyz * (cd * cd * 7.86e-8); gl_Position = projectionMatrix * mvPosition; }`;
  // o: { key, uniforms, vpars, vert (after begin_vertex), vnorm, fpars, map (after map_fragment), normal, rough (after both), emis, light (after the lights), out }
  FX.patch = function(m, o){
    o = o || {}; m.onBeforeCompile = (s)=>{
      SKYU.concat(['uTime', 'uSunC', 'uNoise', 'uWet', 'uRain', 'uLamps']).forEach(k=> s.uniforms[k] = U[k]); if(o.uniforms) Object.keys(o.uniforms).forEach(k=> s.uniforms[k] = o.uniforms[k]);
      let v = s.vertexShader, f = s.fragmentShader; if(o.vpars) v = v.replace('#include <common>', '#include <common>\n' + o.vpars); if(o.vert) v = v.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + o.vert); if(o.vnorm) v = v.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + o.vnorm); v = v.replace('#include <project_vertex>', '#include <project_vertex>' + CURVE + (o.vend || ''));
      f = f.replace('#include <common>', '#include <common>\nuniform float uTime, uWet, uRain, uLamps; uniform vec3 uSunC; uniform sampler2D uNoise;' + SKYG + (o.fpars || '')); if(o.map) f = f.replace('#include <map_fragment>', '#include <map_fragment>\n' + o.map); if(o.normal) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + o.normal);
      if(o.rough) f = f.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + o.rough); if(o.emis) f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + o.emis); if(o.light) f = f.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + o.light); f = f.replace('#include <fog_fragment>', (o.out || '') + HAZE);
      s.vertexShader = v; s.fragmentShader = f;
    };
    m.fog = false; m.customProgramCacheKey = ()=> 'nav:' + (o.key || '') + (m.type || ''); m.userData.nav = true; return m;
  };

  // ================================================================== textures: noise first, then everything else out of it
  const TEX = {}; const mark = (t)=>{ t.userData = Object.assign({}, t.userData, { keep: true }); return t; };
  if(!THREE.Texture.prototype.userData) THREE.Texture.prototype.userData = undefined;
  const hsh = (x, y, s)=>{ let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 982451653) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  FX.hash = hsh;
  // noise that repeats after p cells; and layers of it
  function tn(x, y, p, s){ const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), m = (a)=> ((a % p) + p) % p, x0 = m(ix), x1 = m(ix + 1), y0 = m(iy), y1 = m(iy + 1), a = hsh(x0, y0, s), b = hsh(x1, y0, s), c = hsh(x0, y1, s), d = hsh(x1, y1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
  const N = 512; let F = null;
  function fields(){
    if(F) return F; const mk = (p, oct, s)=>{ const a = new Float32Array(N * N); let amp = 0.5, tot = 0; for(let o = 0; o < oct; o++){ const q = p << o; for(let j = 0; j < N; j++) for(let i = 0; i < N; i++) a[j * N + i] += tn(i / N * q, j / N * q, q, s + o) * amp; tot += amp; amp *= 0.5; } for(let i = 0; i < a.length; i++) a[i] /= tot; return a; };
    const cell = (p, s)=>{ const a = new Float32Array(N * N), e = new Float32Array(N * N), id = new Float32Array(N * N); for(let j = 0; j < N; j++) for(let i = 0; i < N; i++){ const x = i / N * p, y = j / N * p, ix = Math.floor(x), iy = Math.floor(y); let d1 = 9, d2 = 9, w = 0; for(let v = -1; v <= 1; v++) for(let u = -1; u <= 1; u++){ const cx = ((ix + u) % p + p) % p, cy = ((iy + v) % p + p) % p, dx = ix + u + hsh(cx, cy, s) - x, dy = iy + v + hsh(cx, cy, s + 1) - y, d = dx * dx + dy * dy; if(d < d1){ d2 = d1; d1 = d; w = hsh(cx, cy, s + 2); } else if(d < d2) d2 = d; } const o = j * N + i; a[o] = Math.sqrt(d1); e[o] = Math.sqrt(d2) - a[o]; id[o] = w; } return { a, e, id }; };
    return (F = { lo: mk(4, 6, 11), mid: mk(8, 5, 31), hi: mk(32, 4, 51), fine: mk(128, 2, 71), peb: cell(48, 5), slab: cell(7, 9) });
  }
  const at = (a, i, j)=> a[((j % N + N) % N) * N + ((i % N + N) % N)];
  const LAYERS = FX.LAYERS = ['asphalt', 'concrete', 'travertine', 'sandstone', 'grass', 'rock', 'sand', 'deck'];
  // each: (i, j on a 512 grid) → [height, r, g, b (sRGB-ish 0..1), roughness]
  const PAINT = {
    asphalt(i, j, f){ const g = at(f.fine, i, j), h = at(f.hi, i, j), p = f.peb, o = j * N + i, l = at(f.lo, i, j), cr = 1 - sm(0.0, 0.018, Math.abs(at(f.mid, i * 0.5 | 0, j * 0.5 | 0) - 0.5) * (l > 0.56 ? 16 : 60)), s = sm(0.42, 0.10, p.a[o]) * (p.id[o] > 0.35 ? 1 : 0.3), damp = sm(0.56, 0.68, l), k = 0.155 + s * 0.085 * p.id[o] + (g - 0.5) * 0.09 + (l - 0.5) * 0.07; return [h * 0.25 + s * 0.65 - cr * 0.9, k * (1 - cr * 0.6), k * (1 - cr * 0.6), k * 1.03 * (1 - cr * 0.55), lerp(0.92 - s * 0.06, 0.82, damp * 0.6) - cr * 0.3]; },
    concrete(i, j, f){ const l = at(f.lo, i, j), g = at(f.fine, i, j), h = at(f.hi, i, j), jx = Math.min(i % 256, 256 - i % 256), jy = Math.min(j % 256, 256 - j % 256), jn = 1 - sm(1.2, 3.4, Math.min(jx, jy)), st = sm(0.55, 0.75, at(f.mid, i, j)) * 0.10, k = 0.60 + (l - 0.5) * 0.22 + (g - 0.5) * 0.10 - st; return [h * 0.4 + g * 0.3 - jn * 1.4, k * (1 - jn * 0.55), k * 0.985 * (1 - jn * 0.55), k * 0.945 * (1 - jn * 0.55), 0.86 - st]; },
    travertine(i, j, f){ const tx = i % 128, ty = (j + ((i / 128 | 0) % 2) * 0) % 128, off = ((j / 128 | 0) % 2) * 64, bx = (i + off) % 128, e = Math.min(bx, 128 - bx, ty, 128 - ty), jn = 1 - sm(0.8, 2.6, e), id = hsh((i + off) / 128 | 0, j / 128 | 0, 77), v = at(f.mid, i, j * 3), pit = sm(0.70, 0.80, at(f.hi, i, j * 2)) * sm(0.45, 0.6, v), k = 0.74 + (id - 0.5) * 0.10 + (v - 0.5) * 0.24 - pit * 0.20; return [0.6 - jn * 1.6 - pit * 0.6 + (v - 0.5) * 0.2, k * (1 - jn * 0.45), k * 0.955 * (1 - jn * 0.46), k * 0.875 * (1 - jn * 0.48), 0.52 + pit * 0.3 + jn * 0.3 + (id - 0.5) * 0.12]; },
    sandstone(i, j, f){ const row = j / 64 | 0, off = (row % 2) * 32, bx = (i + off) % 64, by = j % 64, e = Math.min(bx, 64 - bx, by, 64 - by), jn = 1 - sm(0.8, 2.8, e), id = hsh((i + off) / 64 | 0, row, 79), g = at(f.fine, i, j), v = at(f.mid, i, j), k = 0.66 + (id - 0.5) * 0.20 + (v - 0.5) * 0.18 + (g - 0.5) * 0.10, w = hsh((i + off) / 64 | 0, row, 80); return [0.5 - jn * 1.8 + (g - 0.5) * 0.3, k * (1 - jn * 0.5), k * lerp(0.74, 0.86, w) * (1 - jn * 0.5), k * lerp(0.54, 0.70, w) * (1 - jn * 0.5), 0.80 + jn * 0.1]; },
    grass(i, j, f){ const b = at(f.hi, i * 3, j), c = at(f.fine, i, j * 2), l = at(f.lo, i, j), m = at(f.mid, i, j), k = 0.42 + b * 0.42 + (c - 0.5) * 0.34, dry = sm(0.52, 0.74, l); return [b * 0.7 + c * 0.5, lerp(0.24, 0.44, dry) * k * 1.25, lerp(0.42, 0.46, dry) * k * 1.25, lerp(0.13, 0.20, dry) * k * 1.25, 0.90 - m * 0.06]; },
    rock(i, j, f){ const l = at(f.lo, i, j), r1 = 1 - Math.abs(at(f.mid, i, j) * 2 - 1), h = at(f.hi, i, j), s = 0.5 + 0.5 * Math.sin((j / N * 9 + l * 3.2) * TAU), cr = sm(0.88, 0.99, r1), k = 0.38 + l * 0.30 + h * 0.20 + s * 0.06 - cr * 0.16; return [l * 0.9 + h * 0.5 + s * 0.25 - cr * 0.8, k * 1.02, k * 0.96, k * 0.88, 0.88 - h * 0.1]; },
    sand(i, j, f){ const l = at(f.lo, i, j), rp = 0.5 + 0.5 * Math.sin((j / N * 26 + l * 5.0 + at(f.mid, i, j) * 1.6) * TAU), g = at(f.fine, i, j), k = 0.86 + (l - 0.5) * 0.12 + rp * 0.05 + (g - 0.5) * 0.12; return [rp * 0.75 + g * 0.25, 0.93 * k, 0.835 * k, 0.665 * k, 0.93]; },
    deck(i, j, f){ const w = 64, p = i / w | 0, x = i % w, e = Math.min(x, w - x), gap = 1 - sm(1.0, 2.6, e), n = at(f.hi, i * 2, (j >> 3) + p * 91), n2 = at(f.mid, i * 3, (j >> 2) + p * 57), id = hsh(p, 0, 83), nail = (Math.hypot(x - 10, (j % 256) - 8) < 2.4 || Math.hypot(x - 54, (j % 256) - 8) < 2.4) ? 1 : 0, k = 0.50 + (id - 0.5) * 0.14 + (n - 0.5) * 0.36 + (n2 - 0.5) * 0.18; return [0.6 + n * 0.3 - gap * 2, k * (1 - gap * 0.8) * (1 - nail * 0.5), k * 0.80 * (1 - gap * 0.8) * (1 - nail * 0.5), k * 0.62 * (1 - gap * 0.8) * (1 - nail * 0.4), 0.78 - nail * 0.4]; },
  };
  const BUMP = { asphalt: 1.5, concrete: 1.0, travertine: 1.2, sandstone: 1.6, grass: 2.6, rock: 4.2, sand: 1.5, deck: 1.8 };
  const array = (d, S, L, r)=>{ const t = mark(new THREE.DataTexture2DArray(d, S, S, L)); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = Math.min(FX.Q().aniso, r.capabilities.getMaxAnisotropy()); t.needsUpdate = true; return t; };
  FX.packs = function(r){
    const S = FX.Q().tex; if(TEX.S === S) return TEX; Object.keys(TEX).forEach(k=>{ if(TEX[k] && TEX[k].dispose) TEX[k].dispose(); delete TEX[k]; }); TEX.S = S; const f = fields(), L = LAYERS.length, alb = new Uint8Array(S * S * 4 * L), nr = new Uint8Array(S * S * 4 * L), q = N / S, H = new Float32Array(S * S);
    LAYERS.forEach((name, l)=>{ const fn = PAINT[name], B = BUMP[name] * S / 512, base = l * S * S * 4; for(let j = 0, o = 0; j < S; j++) for(let i = 0; i < S; i++, o++){ const c = fn(i * q, j * q, f), p = base + o * 4; H[o] = c[0]; alb[p] = clamp(c[1], 0, 1) * 255; alb[p + 1] = clamp(c[2], 0, 1) * 255; alb[p + 2] = clamp(c[3], 0, 1) * 255; alb[p + 3] = clamp(c[0] * 0.5 + 0.35, 0, 1) * 255; nr[p + 2] = clamp(c[4], 0.04, 1) * 255; nr[p + 3] = 255; }
      for(let j = 0, o = 0; j < S; j++) for(let i = 0; i < S; i++, o++){ const dx = (H[j * S + (i + 1) % S] - H[j * S + (i + S - 1) % S]) * B, dy = (H[((j + 1) % S) * S + i] - H[((j + S - 1) % S) * S + i]) * B, k = 1 / Math.sqrt(dx * dx + dy * dy + 1), p = base + o * 4; nr[p] = (-dx * k * 0.5 + 0.5) * 255; nr[p + 1] = (-dy * k * 0.5 + 0.5) * 255; } });
    TEX.alb = array(alb, S, L, r); TEX.nr = array(nr, S, L, r); U.uAlb.value = TEX.alb; U.uNR.value = TEX.nr;
    // one picture of noise for clouds, waves and wear
    const nd = new Uint8Array(N * N * 4); for(let o = 0; o < N * N; o++){ nd[o * 4] = clamp((f.lo[o] - 0.5) * 1.9 + 0.5, 0, 1) * 255; nd[o * 4 + 1] = clamp((f.mid[o] - 0.5) * 1.9 + 0.5, 0, 1) * 255; nd[o * 4 + 2] = clamp((f.hi[o] - 0.5) * 1.8 + 0.5, 0, 1) * 255; nd[o * 4 + 3] = clamp(f.slab.a[o], 0, 1) * 255; }
    TEX.noise = mark(new THREE.DataTexture(nd, N, N, THREE.RGBAFormat)); TEX.noise.wrapS = TEX.noise.wrapT = THREE.RepeatWrapping; TEX.noise.minFilter = THREE.LinearMipmapLinearFilter; TEX.noise.magFilter = THREE.LinearFilter; TEX.noise.generateMipmaps = true; TEX.noise.needsUpdate = true; U.uNoise.value = TEX.noise;
    facades(r); return TEX;
  };
  // ---- building fronts: 4 bays × 4 floors. rgb colour + how much is glass; normal, roughness, metal; the rooms behind (lit at night)
  FX.FACES = ['glass', 'grid', 'stone', 'ribbon'];
  function facades(r){
    const S = FX.Q().tex, L = 4, A = new Uint8Array(S * S * 4 * L), B = new Uint8Array(S * S * 4 * L), E = new Uint8Array(S * S * 4 * L), H = new Float32Array(S * S), f = F, q = N / S;
    const kinds = [ // frame colour, frame width (across, down), spandrel height, glass tint, metal
      { c: [0.36, 0.39, 0.42], fx: 0.035, fy: 0.03, sp: 0.16, g: [0.10, 0.145, 0.175], m: 0.9, r: 0.32 }, { c: [0.74, 0.735, 0.72], fx: 0.11, fy: 0.10, sp: 0.10, g: [0.09, 0.12, 0.14], m: 0.0, r: 0.62 },
      { c: [0.72, 0.60, 0.47], fx: 0.21, fy: 0.16, sp: 0.12, g: [0.08, 0.10, 0.115], m: 0.0, r: 0.80 }, { c: [0.88, 0.885, 0.88], fx: 0.018, fy: 0.05, sp: 0.36, g: [0.085, 0.135, 0.165], m: 0.0, r: 0.38 }];
    kinds.forEach((K, l)=>{ for(let j = 0, o = 0; j < S; j++) for(let i = 0; i < S; i++, o++){ const u = i / S * 4, v = j / S * 4, bx = Math.floor(u), by = Math.floor(v), x = u - bx, y = v - by, p = (l * S * S + o) * 4, n = at(f.mid, i * q | 0, j * q | 0), g = at(f.fine, i * q | 0, j * q | 0);
        const ex = Math.min(x, 1 - x), glass = ex > K.fx && y > K.fy && y < 1 - K.fy, span = glass && y < K.fy + K.sp, room = glass && !span, id = hsh(bx, by, 91 + l), blind = room && y > 1 - K.fy - (id > 0.55 ? (id - 0.55) * 1.1 : 0), wear = (n - 0.5) * 0.10 + (g - 0.5) * 0.05;
        let c = K.c.map(a=> a + wear), h = 1, rough = K.r + wear, metal = K.m, gl = 0; if(span){ c = l === 0 ? [0.12, 0.15, 0.17] : l === 3 ? [0.80, 0.80, 0.79] : K.c.map(a=> a * 0.72); h = 0.55; rough = l === 3 ? 0.4 : 0.22; metal = l === 0 ? 0.6 : 0; gl = l === 0 ? 0.5 : 0; } if(room){ c = K.g.map(a=> a * (0.9 + id * 0.25)); h = 0; rough = 0.05; metal = 0.0; gl = 1; if(blind){ c = [0.46, 0.45, 0.42].map(a=> a * (0.8 + 0.2 * Math.sin(y * 220))); gl = 0.55; } }
        H[o] = h; A[p] = clamp(c[0], 0, 1) * 255; A[p + 1] = clamp(c[1], 0, 1) * 255; A[p + 2] = clamp(c[2], 0, 1) * 255; A[p + 3] = gl * 255; B[p + 2] = clamp(rough, 0.03, 1) * 255; B[p + 3] = metal * 255;
        if(room){ const up = (y - K.fy) / (1 - 2 * K.fy), lamp = Math.exp(-Math.pow((up - 0.93) * 9, 2)) * (Math.abs(x - 0.5) < 0.3 ? 1 : 0.2), wall = 0.42 + 0.35 * up + (hsh(Math.floor(x * 5), by * 7 + bx, 97) - 0.5) * 0.25, fur = up < 0.36 && hsh(Math.floor(x * 7), by * 5 + bx * 3, 99) > 0.45 ? 0.35 : 1, k = (wall * fur + lamp * 1.4) * (blind ? 0.55 : 1); E[p] = clamp(k, 0, 1) * 255; E[p + 1] = clamp(k * 0.96, 0, 1) * 255; E[p + 2] = clamp(k * 0.9, 0, 1) * 255; } E[p + 3] = room ? 255 : 0; }
      for(let j = 0, o = 0; j < S; j++) for(let i = 0; i < S; i++, o++){ const dx = (H[j * S + (i + 1) % S] - H[j * S + (i + S - 1) % S]) * 1.3, dy = (H[((j + 1) % S) * S + i] - H[((j + S - 1) % S) * S + i]) * 1.3, k = 1 / Math.sqrt(dx * dx + dy * dy + 1), p = (l * S * S + o) * 4; B[p] = (-dx * k * 0.5 + 0.5) * 255; B[p + 1] = (-dy * k * 0.5 + 0.5) * 255; } });
    TEX.fa = array(A, S, L, r); TEX.fb = array(B, S, L, r); TEX.fe = array(E, S, L, r);
  }
  FX.TEX = TEX;

  // ================================================================== drawing full pictures
  const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const quad = (fs, uniforms, o)=> new THREE.ShaderMaterial(Object.assign({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, toneMapped: false, fog: false }, o || {}));
  let P = null, st = null;
  function pass(r, mat, target){ P.quad.material = mat; r.setRenderTarget(target); r.render(P.sq, P.cam); }
  function kit(r){
    if(P) return P; const half = halfOk(r), type = half ? THREE.HalfFloatType : THREE.UnsignedByteType, opt = { format: THREE.RGBAFormat, type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false };
    P = { half, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), sq: new THREE.Scene(), w: 0, h: 0, scale: 1 }; P.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null); P.quad.frustumCulled = false; P.sq.add(P.quad);
    P.lut = new THREE.WebGLRenderTarget(192, 192, opt); P.lutM = quad(`precision highp float; varying vec2 vUv; uniform vec3 uS; uniform float uH, uDip; ${ATM} void main(){ float az = vUv.x * 3.14159, q = vUv.y * 2.0 - 1.0, el = q >= 0.0 ? q * q * (1.5708 + uDip) - uDip : -q * q * (1.5708 - uDip) - uDip; vec3 c = scatter(vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az)), uS, uH); gl_FragColor = vec4(sqrt(max(c, 0.0)) / 3.0, 1.0); }`, { uS: val(new V3()), uH: val(0.25), uDip: U.uDip }); U.uLut.value = P.lut.texture;
    if(FX.Q().hdr && half){
      const Q = FX.Q(); P.scene = Q.samples ? new THREE.WebGLMultisampleRenderTarget(4, 4, { format: THREE.RGBAFormat, type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, stencilBuffer: true }) : new THREE.WebGLRenderTarget(4, 4, Object.assign({}, opt, { depthBuffer: true, stencilBuffer: true })); if(Q.samples) P.scene.samples = Q.samples;   // (stencil: that's how r128 gets a 24-bit depth buffer)
      const rt = ()=> new THREE.WebGLRenderTarget(4, 4, opt); P.a = [rt(), rt(), rt()]; P.b = [rt(), rt(), rt()];
      P.bright = quad('uniform sampler2D t; uniform vec2 px; uniform float ex; varying vec2 vUv; vec3 s(vec2 o){ vec3 c = min(max(texture2D(t, vUv + o * px).rgb, vec3(0.0)) * ex, vec3(24.0)); float l = max(c.r, max(c.g, c.b)); return c * max(0.0, l - 1.05) / max(l, 0.001) / (1.0 + l * 0.12); } void main(){ gl_FragColor = vec4((s(vec2(-1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, 1.0)) + s(vec2(1.0))) * 0.25, 1.0); }', { t: val(null), px: val(new THREE.Vector2()), ex: val(1) });
      P.blur = quad('uniform sampler2D t; uniform vec2 d; varying vec2 vUv; void main(){ vec3 c = texture2D(t, vUv).rgb * 0.227; c += (texture2D(t, vUv + d * 1.385).rgb + texture2D(t, vUv - d * 1.385).rgb) * 0.316; c += (texture2D(t, vUv + d * 3.231).rgb + texture2D(t, vUv - d * 3.231).rgb) * 0.0703; gl_FragColor = vec4(c, 1.0); }', { t: val(null), d: val(new THREE.Vector2()) });
      // uWarp: hot air round a very fast hull bends what's behind it; uStreak: speed pulls the edges of the picture outwards
      P.final = quad(`uniform sampler2D t, b0, b1, b2; uniform float bloom, vig, asp, fl, uTime, uWarp, uStreak, uLens; varying vec2 vUv;
        void main(){ vec2 p = vUv, q0 = vUv - 0.5; if(uWarp > 0.0) p += vec2(sin(vUv.y * 90.0 + uTime * 31.0) + sin(vUv.y * 41.0 - uTime * 23.0), cos(vUv.x * 77.0 + uTime * 27.0)) * 0.0011 * uWarp * smoothstep(0.42, 0.10, length(q0 * vec2(asp, 1.0) + vec2(0.0, 0.10)));
          vec3 c = texture2D(t, p).rgb; if(uLens > 0.0){ vec2 s = q0 * dot(q0, q0) * uLens; c.r = texture2D(t, p - s).r; c.b = texture2D(t, p + s).b; } if(uStreak > 0.0){ float e = smoothstep(0.18, 0.75, length(q0)) * uStreak; for(int i = 1; i < 6; i++) c += texture2D(t, p - q0 * e * 0.055 * float(i)).rgb; c /= 6.0; } if(!(c.r + c.g + c.b >= 0.0)) c = vec3(0.0); c = max(c, vec3(0.0)); vec3 g = texture2D(b0, vUv).rgb * 0.45 + texture2D(b1, vUv).rgb * 0.75 + texture2D(b2, vUv).rgb * 1.0; c += g * bloom / max(0.05, toneMappingExposure); vec2 q = q0 * vec2(min(asp, 1.8), 1.0); c *= 1.0 - vig * smoothstep(0.25, 1.05, length(q)); c += fl;
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <encodings_fragment>
          float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453); gl_FragColor.rgb += (n - 0.5) / 200.0; }`, { t: val(null), b0: val(null), b1: val(null), b2: val(null), bloom: val(0.16), vig: val(0.30), asp: val(1), fl: val(0), uTime: U.uTime, uWarp: val(0), uStreak: val(0), uLens: val(0) }, { toneMapped: true });
    }
    return P;
  }

  // ================================================================== the scene's light and air
  FX.begin = function(r, scene, camera){
    FX.end(); FX.packs(r); kit(r); const Q = FX.Q(); st = { r, scene, camera, pr: r.getPixelRatio(), prev: { type: r.shadowMap.type, enabled: r.shadowMap.enabled }, envAt: -1e9, sunE: 9, alt: 9, ov: 9, focus: new V3(), exposure: 0.8, own: [], fl: 0 };
    wx.day = null; FX.org.x = FX.org.z = 0; camera.near = 0.3; camera.far = 2600000; camera.updateProjectionMatrix(); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const sun = st.sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.castShadow = !(App.settings && App.settings.shadows === false); sun.shadow.mapSize.set(Q.shadow, Q.shadow); sun.shadow.bias = -0.00025; sun.shadow.normalBias = 0.045; Object.assign(sun.shadow.camera, { near: 1, far: 1400 }); scene.add(sun, sun.target); st.half = 0;
    scene.fog = null; scene.background = null; App.sunLight = null;   // (the platform's own sun-following is for its own suns)
    dome(scene); clouds(scene); rain(scene); motes(scene); FX.update(0, camera, null); return st;
  };
  FX.sun = ()=> st && st.sun; FX.active = ()=> !!st; FX.sunDir = ()=> U.uSun.value; FX.night = ()=> U.uNight.value; FX.lamps = ()=> U.uLamps.value;
  const own = FX.own = (x)=>{ if(st) st.own.push(x); return x; };      // (given back when the lobby closes)

  // ---- the dome: the sky table, the sun and moon, stars, high thin cloud
  function dome(scene){
    const fs = (env)=> `precision highp float; varying vec3 vD; uniform vec3 uSunC, uMoon; uniform sampler2D uNoise; uniform float uTime, uSpace, uAur; ${SKYG}
      float h3(vec3 p){ p = fract(p * vec3(443.897, 441.423, 437.195)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
      void main(){ vec3 d = normalize(vD); vec3 c = skyL(d); float cl = 1.0 - uOver; ${env ? 'if(d.y < -sin(uDip)) c = mix(c, vec3(0.10, 0.11, 0.10) * (uSunC * cl * max(0.0, uSun.y) + 0.10 * skyL(vec3(0.0, 1.0, 0.0))) , min(1.0, (-d.y - sin(uDip)) * 5.0) * (1.0 - uSpace));' : `
        float s = dot(d, uSun); c += uSunC * cl * (smoothstep(0.999955, 0.999975, s) * 42.0 + pow(max(0.0, s), 1800.0) * 0.55);
        float m = dot(d, uMoon); if(uNight > 0.02 && m > 0.99){ vec2 q = vec2(dot(d, normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)))), d.y - uMoon.y) * 90.0; c += cl * uNight * vec3(0.85, 0.90, 1.0) * (smoothstep(0.99982, 0.99986, m) * (0.55 + 0.55 * texture2D(uNoise, q * 0.35 + 0.3).r) + pow(m, 900.0) * 0.035); }
        // stars: at night, and any time from the edge of space
        float sf = max(uNight, uSpace) * cl, up = smoothstep(-uDip + 0.02, -uDip + 0.20, d.y); if(sf > 0.05 && up > 0.0){ vec3 q = d * 230.0, g = floor(q); float r = h3(g); if(r > 0.988){ float w = length(fract(q) - 0.5); c += sf * (0.7 + 0.5 * vec3(fract(r * 91.0), 0.7, fract(r * 57.0) * 0.6 + 0.6)) * smoothstep(0.30, 0.02, w) * (r - 0.987) * mix(42.0, 70.0, uSpace) * (1.0 - (1.0 - uSpace) * 0.25 * (1.0 + sin(uTime * 2.5 + r * 900.0))) * up; } float mw = texture2D(uNoise, vec2(atan(d.z, d.x) * 0.32, dot(d, vec3(0.36, 0.48, 0.80)) * 0.6)).r; c += sf * up * vec3(0.010, 0.011, 0.016) * exp(-pow(dot(d, vec3(0.36, 0.48, 0.80)) * 3.4, 2.0)) * smoothstep(0.35, 0.8, mw) * 1.6; }
        if(d.y > 0.015 && uSpace < 0.99){ vec2 u = d.xz / (d.y + 0.05) * 0.13 + uTime * 0.00035; float n = texture2D(uNoise, u * vec2(0.5, 1.4)).r * 0.6 + texture2D(uNoise, u * vec2(1.7, 4.1)).g * 0.4, a = smoothstep(0.52, 0.86, n) * smoothstep(0.015, 0.22, d.y) * 0.42 * (1.0 - uSpace) * cl; vec3 lit = uSunC * (0.42 + 0.9 * pow(max(0.0, s), 14.0)) + skyL(vec3(0.0, 1.0, 0.0)) * 0.6; c = mix(c, lit, a); }
        // northern lights: curtains that sway, green at the foot and violet at the top (only over the frozen countries)
        if(uAur > 0.01 && d.y > 0.03){ vec2 u = d.xz / (d.y + 0.30); float sw = texture2D(uNoise, u * 0.10 + vec2(uTime * 0.0016, 0.0)).r, a = 0.0; for(int i = 0; i < 3; i++){ float f = float(i), q = u.y * (0.9 + f * 0.35) + u.x * 0.28 + (sw - 0.5) * 2.6 + f * 1.7, w = abs(fract(q * 0.42 + uTime * 0.0021 * (f + 1.0)) - 0.5); a += exp(-w * w * 190.0) * (0.35 + 0.65 * texture2D(uNoise, vec2(u.x * 0.9 + f * 0.3, uTime * 0.012)).g); } c += mix(vec3(0.05, 0.95, 0.45), vec3(0.50, 0.22, 1.0), smoothstep(0.12, 0.62, d.y)) * a * uAur * smoothstep(0.03, 0.16, d.y) * (0.045 + 0.10 * uNight) * (1.0 - uSpace); }
        if(uOver > 0.01 && d.y > 0.0){ vec2 u = d.xz / (d.y + 0.12) * 0.22 + uTime * 0.0011; float n = texture2D(uNoise, u).r * 0.6 + texture2D(uNoise, u * 2.7 + 0.3).g * 0.4; c *= mix(1.0, 0.62 + 0.72 * n, uOver * smoothstep(0.0, 0.25, d.y)); }`}
        gl_FragColor = vec4(min(c, vec3(60.0)), 1.0);
        ${env ? '#include <encodings_fragment>' : '#include <tonemapping_fragment>\n#include <encodings_fragment>'} }`;
    const uni = {}; SKYU.concat(['uSunC', 'uMoon', 'uNoise', 'uTime', 'uSpace', 'uAur']).forEach(k=> uni[k] = U[k]); const vs = 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }';
    st.dome = own(new THREE.Mesh(new THREE.SphereGeometry(10, 40, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: uni, vertexShader: vs, fragmentShader: fs(false) }))); st.dome.frustumCulled = false; st.dome.renderOrder = -100; scene.add(st.dome);
    st.envS = new THREE.Scene(); st.envD = own(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, uniforms: uni, vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: fs(true) }))); st.envS.add(st.envD);
  }
  function relight(force, camY){
    const r = st.r, day = wx.day, a = (day - 0.25) * TAU, s = U.uSun.value.set(Math.cos(a), Math.sin(a) * 0.94, 0.42).normalize(), now = performance.now(), H = Math.max(0.12, camY / 1000), la = Math.log(H + 0.4); st.day = day;
    const fast = Math.abs(s.y - st.sunE) > 0.03 || Math.abs(la - st.alt) > 0.25 || Math.abs(wx.over - st.ov) > 0.08 || Math.abs(air.k * air.tk - (st.ak || 0)) > 0.10, due = Math.abs(air.k * air.tk - (st.ak || 0)) > 0.02 || Math.abs(s.y - st.sunE) >= 0.004 || Math.abs(la - st.alt) > 0.05 || Math.abs(wx.over - st.ov) > 0.02 || now - st.envAt > 60000; if(!force && (!due || now - st.envAt < (fast ? 260 : 1400))) return; st.sunE = s.y; st.envAt = now; st.alt = la; st.ov = wx.over; st.ak = air.k * air.tk;
    const T = FX.sunThrough(s.y, H), k = SUNE / Math.PI, dip = Math.acos(RG / (RG + Math.min(60, H))), up = sm(-0.02 - dip, 0.03 - dip, s.y); U.uDip.value = dip; U.uSpace.value = sm(11, 32, H); U.uSunC.value.setRGB(T[0] * k * up * lerp(1, air.sun[0], air.k), T[1] * k * up * lerp(1, air.sun[1], air.k), T[2] * k * up * lerp(1, air.sun[2], air.k)); U.uNight.value = 1 - sm(-0.16, 0.05, s.y); U.uMoon.value.set(-s.x * 0.8, Math.max(0.35, -s.y), -0.35).normalize();
    const g = 0.28 * sm(-0.10, 0.55, s.y) + 0.010; U.uOvC.value.setRGB(g * 0.90, g * 0.96, g * 1.05);
    // the sky table, then the light that comes off it
    const save = keepState(r); plain(r); P.lutM.uniforms.uS.value.set(Math.sqrt(1 - s.y * s.y), s.y, 0); P.lutM.uniforms.uH.value = Math.min(70, H + 0.12); pass(r, P.lutM, P.lut);
    if(!st.pm) st.pm = new THREE.PMREMGenerator(r); const e = st.pm.fromScene(st.envS, 0, 0.1, 100); st.scene.environment = e.texture; if(st.env) st.env.dispose(); st.env = e; back(r, save);
    // sun by day, moon by night
    const nt = s.y < -0.03 - dip, cl = 1 - wx.over * 0.94; st.sun.color.copy(nt ? new THREE.Color(0.52, 0.66, 1.0) : U.uSunC.value); st.sunI = (nt ? 0.055 * sm(-0.03, -0.14, s.y) : 1.0) * cl; st.ld = (nt ? U.uMoon.value : s).clone(); if(st.ld.y < 0.09) st.ld.y = 0.09; st.ld.normalize();
    st.exposure = lerp(0.74, 3.4, U.uNight.value) * (1 + 0.95 * Math.exp(-Math.pow((s.y - 0.05) / 0.13, 2))) * lerp(1, 1.45, wx.over * (1 - U.uNight.value));
    U.uLamps.value = Math.max(sm(0.13, -0.03, s.y), sm(0.3, 0.8, wx.over) * 0.75);
  }
  FX.exposure = ()=> st ? st.exposure : 1;

  // ---- clouds you can fly through: soft puffs, 900–2,200 m up, in clusters that stay put in the world; further away (and from above) a sheet of the same cover
  function clouds(scene){
    const Q = FX.Q(), CELL = 1600, RAD = Q.clouds > 0.5 ? 6 : 4, MAX = Math.round((RAD * 2 + 1) * (RAD * 2 + 1) * 13 * Q.clouds), g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const A = new Float32Array(MAX * 4), B = new Float32Array(MAX * 4), dyn = (a)=>{ const q = new THREE.InstancedBufferAttribute(a, 4); q.setUsage(THREE.DynamicDrawUsage); return q; }; g.setAttribute('a', dyn(A)); g.setAttribute('b', dyn(B)); g.instanceCount = 0;
    const uni = { uHi: val(0), uCover: val(0.4), uOff: val(new THREE.Vector2()) }; SKYU.concat(['uSunC', 'uNoise', 'uTime']).forEach(k=> uni[k] = U[k]);
    const LIT = `vec3 cloudLit(vec3 v, float up, float n, float thick){ float s = max(0.0, dot(v, uSun)), cl = 1.0 - uOver * 0.92; vec3 amb = skyL(vec3(0.0, 1.0, 0.0)) * 0.95 + skyL(vec3(uSun.x, 0.05, uSun.z)) * 0.18; return uSunC * cl * (mix(0.20, 0.98, up) * (0.62 + 0.5 * n) + 1.5 * pow(s, 10.0) * (1.0 - thick)) + amb * mix(0.50, 1.0, up) * mix(1.0, 0.75, uOver) + uNight * vec3(0.006, 0.008, 0.013) + uFlash * vec3(0.7, 0.75, 1.0); }`;
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, uniforms: uni,
      vertexShader: 'attribute vec4 a, b; varying vec2 vQ; varying vec4 vB; varying vec3 vW; varying float vNear; void main(){ vec4 w = modelMatrix * vec4(a.xyz, 1.0); vec4 mv = viewMatrix * w; float r = b.w, cs = cos(r), sn = sin(r); mv.xy += mat2(cs, sn, -sn, cs) * (position.xy * vec2(1.0, 0.72)) * a.w; vQ = position.xy; vB = b; vW = w.xyz; vNear = smoothstep(a.w * 0.15, a.w * 0.9, -mv.z); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `varying vec2 vQ; varying vec4 vB; varying vec3 vW; varying float vNear; uniform vec3 uSunC; uniform sampler2D uNoise; uniform float uTime, uHi; ${SKYG} ${LIT}
        void main(){ float d = length(vQ); vec2 u = vQ * 0.24 + vB.xy; float n = texture2D(uNoise, u + uTime * 0.0006).g * 0.62 + texture2D(uNoise, u * 3.1).b * 0.38, a = smoothstep(1.0, 0.18, d + (n - 0.5) * 1.15) * 0.80 * vNear; if(a < 0.004) discard; vec3 v = normalize(vW - cameraPosition); float hd = distance(vW, cameraPosition); vec3 c = hazeMix(cloudLit(v, vB.z, n, a * (0.55 + n * 0.6)), v, hd);
          gl_FragColor = vec4(c, a * (1.0 - uHi) * (1.0 - smoothstep(${(CELL * RAD * 0.72).toFixed(1)}, ${(CELL * RAD * 0.98).toFixed(1)}, hd)));
          #include <tonemapping_fragment>
          #include <encodings_fragment>
        }` });
    const mesh = st.clouds = own(new THREE.Mesh(g, m)); mesh.frustumCulled = false; mesh.renderOrder = 6; scene.add(mesh); st.cl = { A, B, MAX, CELL, RAD, g, at: -1e9, k: Q.clouds, uni };
    const sg = disc(48, [600, 1500, 3000, 6000, 10000, 16000, 26000, 42000, 70000, 120000, 210000, 380000, 700000]), sh = st.sheet = own(new THREE.Mesh(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, uniforms: uni,
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; ' + CURVE + ' }',
      fragmentShader: `varying vec3 vW; uniform vec3 uSunC; uniform sampler2D uNoise; uniform float uTime, uHi, uCover; uniform vec2 uOff; ${SKYG} ${LIT}
        void main(){ vec3 v = vW - cameraPosition; float D = length(v); v /= D; vec2 p = vW.xz + uOff + uTime * vec2(3.2, 0.0); float w = texture2D(uNoise, p / 131072.0).r, n = texture2D(uNoise, p / 32768.0 + w * 0.12).r * 0.55 + texture2D(uNoise, p / 8192.0).g * 0.30 + texture2D(uNoise, p / 2048.0).b * 0.15, a = smoothstep(0.86 - uCover * 0.62, 1.02 - uCover * 0.50, n + (w - 0.5) * 0.45); a *= mix(smoothstep(5200.0, 9500.0, D), 1.0, uHi) * 0.92 * smoothstep(0.0, 0.03 + 40.0 / D, abs(v.y)); if(a < 0.004) discard;
          vec3 c = hazeMix(cloudLit(v, v.y < 0.0 ? 0.62 + n * 0.4 : 0.25, n, a), v, D); gl_FragColor = vec4(c, a);
          #include <tonemapping_fragment>
          #include <encodings_fragment>
        }` }))); sh.frustumCulled = false; sh.renderOrder = 5; scene.add(sh);
  }
  function sortClouds(cam){
    const c = st.cl, now = performance.now(); c.uni.uHi.value = sm(5500, 10000, cam.y); c.uni.uCover.value = wx.cover; const q = 131072, off = (v)=> ((v % q) + q) % q; c.uni.uOff.value.set(off(FX.org.x), off(FX.org.z)); st.sheet.position.set(Math.round(cam.x / 512) * 512, 1550, Math.round(cam.z / 512) * 512); st.clouds.visible = c.uni.uHi.value < 0.99; if(!st.clouds.visible) return;
    if(now - c.at < 350 && c.ox === FX.org.x && c.oz === FX.org.z) return; c.at = now; c.ox = FX.org.x; c.oz = FX.org.z; st.clouds.position.set(c.ox, 0, c.oz); const drift = (Date.now() / 1000 % 86400) * 3.2, ci = Math.floor((cam.x - drift) / c.CELL), ck = Math.floor(cam.z / c.CELL), L = [], per = Math.round(6 + 9 * c.k), th = 1 - wx.cover;
    for(let i = ci - c.RAD; i <= ci + c.RAD; i++) for(let k = ck - c.RAD; k <= ck + c.RAD; k++){ const h = hsh(i, k, 401); if(h < th) continue; const big = clamp((h - th) / Math.max(0.25, wx.cover), 0, 1), cx = (i + 0.2 + hsh(i, k, 402) * 0.6) * c.CELL + drift, cz = (k + 0.2 + hsh(i, k, 403) * 0.6) * c.CELL, cy = 980 + hsh(i, k, 404) * 420, R = 230 + big * 520, H = 90 + big * 620 * hsh(i, k, 412), n = Math.round(per * (0.45 + big * 0.75));
      for(let q = 0; q < n; q++){ const a = hsh(i * 31 + q, k, 405) * TAU, rr = Math.sqrt(hsh(i, k * 31 + q, 406)) * R, up = hsh(i + q * 17, k - q * 13, 407), y = cy + up * H * (1 - rr / R * 0.65), x = cx + Math.cos(a) * rr * 1.25, z = cz + Math.sin(a) * rr, s = (110 + hsh(q, i + k, 408) * 110) * (0.8 + big * 0.55); L.push([(x - cam.x) * (x - cam.x) + (y - cam.y) * (y - cam.y) + (z - cam.z) * (z - cam.z), x - c.ox, y, z - c.oz, s, hsh(q, i, 409), hsh(q, k, 410), clamp(0.25 + up * 0.9 - (rr / R) * 0.15, 0, 1), hsh(q, i * 3 + k, 411) * 6.28]); } }
    L.sort((a, b)=> b[0] - a[0]); const n0 = Math.max(0, L.length - c.MAX), n = L.length - n0; for(let q = 0; q < n; q++){ const e = L[n0 + q]; c.A.set([e[1], e[2], e[3], e[4]], q * 4); c.B.set([e[5], e[6], e[7], e[8]], q * 4); } c.g.instanceCount = n; c.g.attributes.a.needsUpdate = true; c.g.attributes.b.needsUpdate = true;
  }
  // rings of flat ground round the middle, finer near it
  function disc(SEG, rings){ const pos = [0, 0, 0], idx = []; rings.forEach(q=>{ for(let s = 0; s < SEG; s++){ const a = s / SEG * TAU; pos.push(Math.cos(a) * q, 0, Math.sin(a) * q); } }); for(let s = 0; s < SEG; s++) idx.push(0, 1 + (s + 1) % SEG, 1 + s); for(let i = 0; i < rings.length - 1; i++) for(let s = 0; s < SEG; s++){ const a = 1 + i * SEG + s, b = 1 + i * SEG + (s + 1) % SEG, c = a + SEG, d = b + SEG; idx.push(a, b, c, b, d, c); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g; }

  // ---- rain: streaks in a box round the camera, leaning with the wind and with how fast you're going
  function rain(scene){
    const n = FX.Q().rain, p = new Float32Array(n * 6), e = new Float32Array(n * 2); for(let i = 0; i < n; i++){ const x = Math.random(), y = Math.random(), z = Math.random(); p.set([x, y, z, x, y, z], i * 6); e[i * 2 + 1] = 1; } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 1));
    const uni = { uV: val(new V3(1.6, -11, 0.7)), uFall: val(new V3()) }; SKYU.concat(['uRain']).forEach(k=> uni[k] = U[k]);
    st.rain = own(new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, uniforms: uni, vertexShader: 'attribute float e; uniform vec3 uV, uFall; varying float vA; void main(){ vec3 B = vec3(46.0, 26.0, 46.0), q = mod(position * B + uFall - cameraPosition, B) - B * 0.5 + vec3(0.0, 4.0, 0.0); vA = (1.0 - smoothstep(12.0, 23.0, length(q.xz))) * smoothstep(0.6, 2.5, length(q)) * (1.0 - 0.7 * e); vec3 w = cameraPosition + q - uV * 0.045 * e; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }',
      fragmentShader: `varying float vA; uniform float uRain; ${SKYG} void main(){ gl_FragColor = vec4(skyL(vec3(0.0, 1.0, 0.0)) * 1.5 + 0.02 + uFlash, vA * uRain * 0.34);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
        }` }))); st.rain.frustumCulled = false; st.rain.renderOrder = 9; scene.add(st.rain); st.fall = new V3();
  }
  function moveRain(dt, vel){ const on = U.uRain.value > 0.02; st.rain.visible = on; if(!on) return; const w = [1.6, -11, 0.7], u = st.rain.material.uniforms, f = u.uFall.value, B = [46, 26, 46]; ['x', 'y', 'z'].forEach((k, i)=>{ f[k] = (f[k] + w[i] * dt) % B[i]; u.uV.value[k] = w[i] - (vel ? clamp(vel[k], -60, 60) : 0); }); }

  // ---- what's in the air of a biome: snow, embers, dust, pollen… dots in a box round the camera. (FX.air says which)
  function motes(scene){
    const n = Math.round(FX.Q().rain * 0.55), p = new Float32Array(n * 3), e = new Float32Array(n * 2); for(let i = 0; i < n; i++){ p.set([Math.random(), Math.random(), Math.random()], i * 3); e.set([Math.random(), Math.random()], i * 2); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 2));
    const uni = { uFall: val(new V3()), uCol: val(new THREE.Color()), uGl: val(0), uSz: val(0.05), uK: val(0), uPx: val(700) }; SKYU.concat(['uTime', 'uSunC']).forEach(k=> uni[k] = U[k]); (st.pts = st.pts || []).push(uni);
    st.motes = own(new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, uniforms: uni, vertexShader: 'attribute vec2 e; uniform vec3 uFall; uniform float uTime, uSz, uPx, uK; varying float vA, vE; void main(){ vec3 B = vec3(54.0, 30.0, 54.0), q = mod(position * B + uFall * (0.6 + 0.8 * e.x) - cameraPosition, B) - B * 0.5; q += vec3(sin(uTime * (0.7 + e.y) + e.x * 40.0), 0.4 * sin(uTime * 1.3 + e.y * 30.0), cos(uTime * (0.5 + e.x) + e.y * 50.0)) * 0.45; float d = length(q); vA = (1.0 - smoothstep(16.0, 27.0, length(q.xz))) * smoothstep(0.5, 2.2, d) * uK; vE = e.y; vec4 mv = viewMatrix * vec4(cameraPosition + q, 1.0); gl_PointSize = clamp(uSz * (0.6 + 0.9 * e.x) * uPx / max(0.4, -mv.z), 1.0, 26.0); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `varying float vA, vE; uniform vec3 uCol, uSunC; uniform float uGl, uTime; ${SKYG} void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if(d > 1.0 || vA < 0.01) discard; vec3 lit = (skyL(vec3(0.0, 1.0, 0.0)) * 1.6 + uSunC * 0.45 * (1.0 - uOver) + uFlash * 0.5) * uCol; gl_FragColor = vec4(mix(lit, uCol * (1.6 + 1.2 * sin(uTime * 5.0 + vE * 60.0)), uGl), vA * (1.0 - d * d) * mix(0.85, 1.0, uGl));
        #include <tonemapping_fragment>
        #include <encodings_fragment>
        }` }))); st.motes.frustumCulled = false; st.motes.renderOrder = 9; st.motes.visible = false; scene.add(st.motes);
  }
  function moveMotes(dt, vel, camY){ const m = st.motes, k = air.k * air.mote * (1 - sm(1900, 3400, camY)); m.visible = k > 0.03; if(!m.visible) return; const u = m.material.uniforms, f = u.uFall.value, B = [54, 30, 54]; ['x', 'y', 'z'].forEach((q, i)=>{ f[q] = (f[q] + air.mv[i] * dt) % (B[i] * 1000); }); u.uCol.value.setRGB(air.mc[0], air.mc[1], air.mc[2]); u.uGl.value = air.mg; u.uSz.value = air.ms; u.uK.value = k; }

  // ================================================================== the sea
  // waves that fit 1,024 m exactly (so the floating origin can move without a ripple): [x, z, height, how fast, start]
  const W2 = TAU / 1024; FX.WAVES = [[61, 0.3, 0.26], [43, -0.5, 0.18], [24, 1.1, 0.10], [15, -1.3, 0.055], [9.2, 0.2, 0.030]].map((w, i)=>{ const m = Math.round(1024 / w[0] * Math.cos(w[1] + 1.2)), n = Math.round(1024 / w[0] * Math.sin(w[1] + 1.2)), kx = m * W2, kz = n * W2, k = Math.hypot(kx, kz); return { x: kx, z: kz, a: w[2], w: Math.round(Math.sqrt(9.81 * k) * 3600 / TAU) * TAU / 3600, p: i * 1.7 }; });
  const secs = ()=> (Date.now() / 1000) % 3600;
  // how far out from the shore a depth is (the beach has one shape everywhere)
  const outOf = (h)=> h > 0 ? h * 15.45 : h > -3 ? h * 20 : -60 + (h + 3) * 45.45;
  FX.waveAt = function(x, z, bed){ const t = secs(), k = sm(4, -70, outOf(bed)) * (1 + wx.rain * 0.7); let y = 0, gx = 0, gz = 0; for(const w of FX.WAVES){ const p = w.x * x + w.z * z - w.w * t + w.p, c = Math.cos(p) * w.a; y += Math.sin(p) * w.a; gx += c * w.x; gz += c * w.z; } return { y: y * k, gx: gx * k, gz: gz * k }; };
  const BED = `uniform sampler2D uS0, uS1, uS2; uniform vec4 uB0, uB1, uB2; float bedIn(vec2 p, vec4 b){ vec2 u = abs((p - b.xy) / b.z - 0.5); return b.w * (1.0 - smoothstep(0.40, 0.48, max(u.x, u.y))); }
    float bedAt(vec2 p){ float h = -300.0, k = bedIn(p, uB2); if(k > 0.0) h = mix(h, texture2D(uS2, (p - uB2.xy) / uB2.z).r, k); k = bedIn(p, uB1); if(k > 0.0) h = mix(h, texture2D(uS1, (p - uB1.xy) / uB1.z).r, k); k = bedIn(p, uB0); if(k > 0.0) h = mix(h, texture2D(uS0, (p - uB0.xy) / uB0.z).r, k); return h; } float outOf(float h){ return h > 0.0 ? h * 15.45 : h > -3.0 ? h * 20.0 : -60.0 + (h + 3.0) * 45.45; }`;
  const bedU = ()=>({ uS0: U.uS0, uS1: U.uS1, uS2: U.uS2, uB0: U.uB0, uB1: U.uB1, uB2: U.uB2 });
  FX.ocean = function(scene){
    const SEG = FX.Q().sea, rings = []; let r = 1.2; const grow = 1 + 7.6 / SEG; while(r < 60000){ rings.push(r); r *= grow; } while(r < 1500000){ rings.push(r); r *= 1.35; } const g = disc(SEG, rings), rainy = '(1.0 + uRain * 0.7)';
    const wv = FX.WAVES.map(w=> `{ float p = dot(vec2(${w.x.toFixed(8)}, ${w.z.toFixed(8)}), P) - ${w.w.toFixed(6)} * uTime + ${w.p.toFixed(3)}; H += ${w.a.toFixed(4)} * sin(p); G += ${w.a.toFixed(4)} * cos(p) * vec2(${w.x.toFixed(8)}, ${w.z.toFixed(8)}); }`).join('\n'), uni = bedU(); SKYU.concat(['uSunC', 'uMoon', 'uNoise', 'uTime', 'uRain', 'uLamps']).forEach(k=> uni[k] = U[k]);
    const m = new THREE.ShaderMaterial({ transparent: true, fog: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 0.5, polygonOffsetUnits: 6, extensions: { derivatives: true }, uniforms: uni,
      vertexShader: `varying vec3 vW; varying vec2 vG; uniform float uTime, uRain; ${BED}
        void main(){ vec2 P = (modelMatrix * vec4(position, 1.0)).xz; float H = 0.0; vec2 G = vec2(0.0); ${wv} float calm = smoothstep(4.0, -70.0, outOf(bedAt(P))) * ${rainy}, D = distance(vec3(P.x, 0.0, P.y), cameraPosition), far = smoothstep(2600.0, 700.0, D); H *= calm * far; G *= calm * far; vG = G; vW = vec3(P.x, H, P.y); vec4 mvPosition = viewMatrix * vec4(vW, 1.0); ${CURVE} }`,
      fragmentShader: `varying vec3 vW; varying vec2 vG; uniform sampler2D uNoise; uniform float uTime, uRain, uLamps; uniform vec3 uSunC, uMoon; ${SKYG} ${BED}
        float hN(vec2 u){ return texture2D(uNoise, u).g; } vec2 nz(vec2 u, float e){ float a = hN(u); return vec2(hN(u + vec2(e, 0.0)) - a, hN(u + vec2(0.0, e)) - a) / e; }
        vec2 nf(vec2 u){ float e = 0.0045, a = texture2D(uNoise, u).b; return vec2(texture2D(uNoise, u + vec2(e, 0.0)).b - a, texture2D(uNoise, u + vec2(0.0, e)).b - a) / e; }
        vec2 ring(vec2 p, float o){ vec2 c = floor(p), f = fract(p) - 0.5; float h = fract(sin(dot(c, vec2(12.99, 78.23)) + o) * 43758.5), t = fract(uTime * 1.1 + h), d = length(f - (h - 0.5) * 0.4), w = sin((d - t * 0.5) * 60.0) * smoothstep(0.07, 0.0, abs(d - t * 0.5)) * (1.0 - t); return f / max(d, 0.01) * w; }
        void main(){ vec3 V = cameraPosition - vW; float D = length(V); V /= D; vec2 P = vW.xz; float bed = bedAt(P); if(bed > 1.6 && D < 1400.0) discard; float dep = max(0.0, vW.y - bed), sd = outOf(bed);
          vec2 n = nf(P / vec2(10.24, 6.0235) + uTime * vec2(0.021, 0.034)) * 0.0050 * exp(-D / 70.0) + nf(P.yx / vec2(18.2857, 34.1333) + uTime * vec2(-0.016, 0.021)) * 0.0085 * exp(-D / 260.0) + nz(P / vec2(20.48, 10.24) + uTime * vec2(-0.012, 0.030), 0.010) * 0.0062 * exp(-D / 500.0) + nz(P / vec2(93.0909, 46.5455) + uTime * vec2(0.0052, 0.0091), 0.008) * 0.0100 * exp(-D / 2600.0) + nz(P / 512.0 + uTime * 0.0011, 0.006) * 0.0060 * exp(-D / 90000.0); float calm = smoothstep(6.0, -60.0, sd) * 0.75 + 0.25; n *= calm * (1.0 + uRain * 0.8); if(uRain > 0.02 && D < 60.0) n += (ring(P * 1.3, 0.0) + ring(P * 2.1 + 3.0, 5.0)) * 0.10 * uRain * (1.0 - D / 60.0);
          vec3 N = normalize(vec3(-vG.x - n.x, 1.0, -vG.y - n.y)); if(!gl_FrontFacing) N.y = abs(N.y); float nv = max(0.02, dot(N, V)), rough = 0.045 + 0.16 * smoothstep(60.0, 6000.0, D) + uRain * 0.10, F = 0.02 + 0.98 * pow(1.0 - nv, 5.0) / (1.0 + rough * 5.0); vec3 R = reflect(-V, N); R.y = abs(R.y) + rough * 0.25; vec3 refl = skyL(normalize(R));
          // the sun's (or moon's) glitter path
          vec3 L = uSun.y > -0.02 ? uSun : uMoon, Hh = normalize(L + V); float nh = max(0.0, dot(N, Hh)), al = rough * rough + 0.0016, dd = nh * nh * (al * al - 1.0) + 1.0, spec = al * al / (3.1416 * dd * dd) * 0.25 * max(0.0, L.y * 3.0 + 0.2), cl = 1.0 - uOver * 0.97; vec3 sunL = (uSun.y > -0.02 ? uSunC : vec3(0.030, 0.036, 0.052)) * cl; refl += sunL * min(spec, 160.0);
          // what comes up from below: turquoise over sand, blue out deep
          vec3 sky = skyL(vec3(0.0, 1.0, 0.0)), day = uSunC * cl * max(0.12, uSun.y) + sky * 0.9; float k = 1.0 - exp(-dep * 0.115); vec3 body = mix(vec3(0.050, 0.310, 0.300), vec3(0.0045, 0.048, 0.090), k) * day; body += vec3(0.010, 0.075, 0.062) * uSunC * cl * pow(max(0.0, dot(V, -L) * 0.5 + 0.5), 3.0) * max(0.0, vW.y * 3.0 + 0.3);
          // foam: lines that roll in to the beach, and a lacy edge where the water ends
          float lace = texture2D(uNoise, P / 5.12 + uTime * vec2(0.010, 0.008)).b * 0.6 + texture2D(uNoise, P / 1.9104 - uTime * 0.012).b * 0.4, wob = texture2D(uNoise, P / 85.3333).r * 9.0, ph = (sd + wob) / 13.0 - uTime * 0.115, w = fract(ph), line = smoothstep(0.0, 0.06, w) * smoothstep(0.42, 0.06, w), band = smoothstep(-46.0, -6.0, sd) * smoothstep(3.5, -1.0, sd), edge = smoothstep(0.34 + 0.16 * sin(uTime * 0.72 + wob), 0.02, dep), foam = max(line * band * smoothstep(0.40, 0.66, lace) * 0.95, edge * smoothstep(0.30, 0.55, lace)) * smoothstep(9000.0, 2500.0, D); foam = max(foam, smoothstep(0.70, 0.86, lace) * smoothstep(0.045, 0.10, length(vG)) * (0.5 + uRain * 0.4) * exp(-D / 500.0)); vec3 white = (uSunC * cl * max(0.15, uSun.y) * 0.95 + sky * 0.95) * 0.86;
          float a = clamp(1.0 - exp(-dep * 1.05), 0.0, 1.0); a = max(a, F); vec3 c = mix(body, refl, F); c = mix(c, white, clamp(foam, 0.0, 1.0)); a = max(a, foam) * smoothstep(0.0, 0.05, dep); a = max(a, smoothstep(300.0, 900.0, D)); gl_FragColor = vec4(hazeMix(c, -V, D), a);
          #include <tonemapping_fragment>
          #include <encodings_fragment>
        }` });
    const mesh = own(new THREE.Mesh(g, m)); mesh.frustumCulled = false; mesh.renderOrder = 1; scene.add(mesh); st.sea = mesh; return mesh;
  };
  // the sea bed pictures (from the worker): three of them, each 32 × wider than the last. x, z: their corner, in the world
  const beds = [null, null, null];
  FX.setBed = function(n, x, z, size, w, h){ const t = new THREE.DataTexture(h, w, w, THREE.RedFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; const o = U['uS' + n]; if(o.value) o.value.dispose(); o.value = t; beds[n] = { x, z, size }; placeBeds(); };
  function placeBeds(){ beds.forEach((b, n)=>{ const v = U['uB' + n].value; if(b) v.set(b.x - FX.org.x, b.z - FX.org.z, b.size, 1); else v.w = 0; }); }

  // ================================================================== the ground: grass, sand, snow and rock, by country, slope and height. Rock is laid on from three sides, so cliffs don't stretch
  const ARR = 'precision highp sampler2DArray; uniform sampler2DArray uAlb, uNR;';
  const RING = 'vec2 ring(vec2 p, float o){ vec2 c = floor(p), f = fract(p) - 0.5; float h = fract(sin(dot(c, vec2(12.99, 78.23)) + o) * 43758.5), t = fract(uTime * 1.2 + h), d = length(f - (h - 0.5) * 0.4), w = sin((d - t * 0.5) * 60.0) * smoothstep(0.07, 0.0, abs(d - t * 0.5)) * (1.0 - t); return f / max(d, 0.01) * w; }';
  FX.terrainMaterial = function(){
    const Q = FX.Q(), low = FX.level() === 'low';
    return own(FX.patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: 0.5, polygonOffsetUnits: 2 }), { key: 'land' + FX.level(), uniforms: { uAlb: U.uAlb, uNR: U.uNR },
      vpars: 'attribute vec4 bio, y0, y1, y2, y3; varying vec3 vP, vNw; varying vec4 vBio, vY0, vY1, vY2, vY3;', vert: 'vP = (modelMatrix * vec4(position, 1.0)).xyz; vNw = normal; vBio = bio; vY0 = y0; vY1 = y1; vY2 = y2; vY3 = y3;',
      fpars: ARR + `varying vec3 vP, vNw; varying vec4 vBio, vY0, vY1, vY2, vY3; vec3 gX, gY; float gD; vec4 gA, gN;
        void tex(float l, vec2 u, vec2 a, vec2 b, float w){ gA += textureGrad(uAlb, vec3(u, l), a, b) * w; ${low ? 'gN += vec4(0.5, 0.5, 0.9, 1.0) * w;' : 'gN += textureGrad(uNR, vec3(u, l), a, b) * w;'} }
        void flatTex(float l, float s0, float s1){ gA = gN = vec4(0.0); float f = smoothstep(s0 * 7.0, s0 * 50.0, gD); if(f < 0.99) tex(l, vP.xz / s0, gX.xz / s0, gY.xz / s0, 1.0 - f); if(f > 0.01) tex(l, vP.zx / s1, gX.zx / s1, gY.zx / s1, f); }`,
      map: `
        gX = dFdx(vP); gY = dFdy(vP); gD = length(vP - cameraPosition); if(vP.y < -0.5 && gD > 1300.0) discard;
        vec3 wN = normalize(vNw); float hh = vP.y + gD * gD * 7.86e-8 * step(12000.0, gD), slope = 1.0 - wN.y; vec4 n0 = texture2D(uNoise, vP.xz / 64.0), n1 = texture2D(uNoise, vP.zx / 512.0); float des = vBio.x, alp = vBio.y, emr = vBio.z, gol = clamp(1.0 - des - alp - emr, 0.0, 1.0);
        float rk = smoothstep(0.10, 0.25, slope + (n0.g - 0.5) * 0.10 + alp * smoothstep(1500.0, 2300.0, hh) * 0.10 - des * 0.01), sn = alp * smoothstep(1750.0, 2350.0, hh + (n1.r - 0.5) * 900.0 + (n0.r - 0.5) * 160.0) * (1.0 - smoothstep(0.13, 0.25, slope + (n0.g - 0.5) * 0.13 + (n1.b - 0.5) * 0.06)), beach = smoothstep(3.0, 1.9, hh + (n0.r - 0.5) * 0.8) * step(-400.0, hh) * (1.0 - rk), sa = max(beach, des * (1.0 - rk) * smoothstep(0.30, 0.52, n1.r * 0.6 + n0.r * 0.25 + des * 0.35)) * (1.0 - sn), gr = (1.0 - rk) * (1.0 - sa) * (1.0 - sn); rk *= 1.0 - sn;
        vec3 C = vec3(0.0), T = vec3(0.0); float Ro = 0.0;
        if(gr > 0.01){ flatTex(4.0, 4.0, 32.0); vec3 g = mix(vec3(0.115, 0.128, 0.040), vec3(0.200, 0.170, 0.072), smoothstep(0.35, 0.70, n1.g * 0.7 + n0.r * 0.3)) * gol + mix(vec3(0.040, 0.080, 0.024), vec3(0.082, 0.108, 0.036), n1.r) * emr + mix(vec3(0.085, 0.098, 0.044), vec3(0.150, 0.138, 0.090), smoothstep(700.0, 1900.0, hh)) * alp + vec3(0.300, 0.215, 0.115) * des; C += g * clamp(gA.g * gA.g / 0.075, 0.25, 2.4) * gr; T += vec3(gN.x * 2.0 - 1.0, 0.0, gN.y * 2.0 - 1.0) * gr; Ro += gN.z * gr; }
        if(sa > 0.01){ flatTex(6.0, 8.0, 64.0); vec3 g = mix(vec3(0.60, 0.49, 0.33), mix(vec3(0.62, 0.36, 0.17), vec3(0.66, 0.43, 0.23), n1.g), des) * (1.0 - 0.55 * smoothstep(0.55, 0.05, hh) * (1.0 - des)); C += g * clamp(gA.g * gA.g / 0.68, 0.4, 1.4) * sa; T += vec3(gN.x * 2.0 - 1.0, 0.0, gN.y * 2.0 - 1.0) * sa * 0.8; Ro += mix(0.92, 0.35, smoothstep(0.55, 0.05, hh) * (1.0 - des)) * sa; }
        if(sn > 0.01){ C += vec3(0.80, 0.84, 0.90) * (0.92 + 0.08 * n0.b) * sn; T += vec3(n0.g - 0.5, 0.0, n0.b - 0.5) * 0.25 * sn * smoothstep(900.0, 100.0, gD); Ro += 0.62 * sn; }
        if(rk > 0.01){ vec3 b = pow(abs(wN), vec3(5.0)); b /= b.x + b.y + b.z; float s = gD < 90.0 ? 8.0 : gD < 900.0 ? 32.0 : 256.0; vec4 A = vec4(0.0); vec3 M = vec3(0.0); float R = 0.0;
          if(b.x > 0.04){ gA = gN = vec4(0.0); tex(5.0, vP.zy / s, gX.zy / s, gY.zy / s, 1.0); A += gA * b.x; M += vec3(0.0, gN.y * 2.0 - 1.0, gN.x * 2.0 - 1.0) * b.x; R += gN.z * b.x; } if(b.z > 0.04){ gA = gN = vec4(0.0); tex(5.0, vP.xy / s, gX.xy / s, gY.xy / s, 1.0); A += gA * b.z; M += vec3(gN.x * 2.0 - 1.0, gN.y * 2.0 - 1.0, 0.0) * b.z; R += gN.z * b.z; } if(b.y > 0.04){ gA = gN = vec4(0.0); tex(5.0, vP.xz / s, gX.xz / s, gY.xz / s, 1.0); A += gA * b.y; M += vec3(gN.x * 2.0 - 1.0, 0.0, gN.y * 2.0 - 1.0) * b.y; R += gN.z * b.y; }
          // (layers of rock: bands by height, a little wavy)
          float bd = fract(hh / 23.0 + n1.r * 0.9 + n0.g * 0.12), bd2 = fract(hh / 7.1 + n1.g * 0.6); vec3 red = mix(mix(vec3(0.42, 0.155, 0.070), vec3(0.56, 0.290, 0.150), smoothstep(0.30, 0.45, bd) * smoothstep(0.95, 0.75, bd)), vec3(0.66, 0.46, 0.30), smoothstep(0.72, 0.80, bd2) * smoothstep(0.98, 0.90, bd2) * 0.6), g = mix(vec3(0.225, 0.205, 0.175), vec3(0.330, 0.300, 0.250), smoothstep(0.35, 0.6, bd)) * (gol + emr) + mix(vec3(0.150, 0.152, 0.160), vec3(0.275, 0.268, 0.258), smoothstep(0.30, 0.70, n1.r * 0.55 + n0.b * 0.25 + bd * 0.20)) * alp + red * des; C += g * clamp(A.g * A.g / 0.27, 0.22, 2.0) * rk; T += M * 1.15 * rk; Ro += R * rk; }
        float yw = vY0.x, ywet = 0.0, yk = 0.0, yl = clamp(dot(C, vec3(0.30, 0.50, 0.20)) / max(0.03, gr * 0.105 + sa * 0.42 + sn * 0.83 + rk * mix(0.24, 0.30, des)), 0.45, 1.75); vec3 yE = vec3(0.0);
        // close up: every blade, grain and chip (the same pictures, laid on again at one metre)
        ${low ? '' : `{ float md = 1.0 - smoothstep(7.0, 42.0, gD); if(md > 0.01){ float ml = rk > 0.5 ? 5.0 : sa > 0.5 ? 6.0 : 4.0, mm = rk > 0.5 ? 0.27 : sa > 0.5 ? 0.68 : 0.075; vec2 mu = rk > 0.5 ? vP.xz + vec2(vP.y * 0.7, vP.y * 0.7) : vP.xz; vec4 dA = textureGrad(uAlb, vec3(mu, ml), gX.xz, gY.xz), dN = textureGrad(uNR, vec3(mu, ml), gX.xz, gY.xz); C *= mix(1.0, clamp(dA.g * dA.g / mm, 0.45, 1.75), md * 0.62 * (1.0 - sn)); T += vec3(dN.x * 2.0 - 1.0, 0.0, dN.y * 2.0 - 1.0) * md * 0.75 * (1.0 - sn); Ro = mix(Ro, dN.z * (sa > 0.5 ? mix(0.95, 0.40, smoothstep(0.55, 0.05, hh) * (1.0 - des)) : 1.0), md * 0.35); } }`}
        // forests further off than the trees that are really there: part of the ground's colour
        float fo = clamp(emr * 1.25 + alp * 0.7 * smoothstep(2300.0, 1500.0, hh), 0.0, 1.0) * (1.0 - sn) * smoothstep(0.30, 0.18, slope) * smoothstep(${(Q.treeR * 0.7).toFixed(1)}, ${(Q.treeR * 1.05).toFixed(1)}, gD) * smoothstep(0.32, 0.55, n1.g * 0.6 + n1.r * 0.4 + 0.10); C = mix(C, vec3(0.022, 0.044, 0.017) * (0.5 + n0.b * 1.1), fo * 0.88 * (1.0 - yw));
        // a biome country: its own ground, its own rock, and what glows in them (cracks of lava, lines of neon, rivers of either)
        if(yw > 0.004){
          vec3 gc = vY1.rgb * vY1.rgb, cc = vY2.rgb * vY2.rgb, gl = vY3.rgb * vY3.rgb; yk = smoothstep(0.13, 0.27, slope + (n0.g - 0.5) * 0.09); float yf = 1.0 - smoothstep(420.0, 2300.0, gD); vec3 Y = mix(gc * (0.82 + 0.40 * n1.g), cc * (0.78 + 0.5 * n1.r), yk); Y *= mix(1.0, yl, 0.75); float snw = vY0.w * (1.0 - smoothstep(0.20, 0.34, slope + (n0.g - 0.5) * 0.12)); Y = mix(Y, vec3(0.78, 0.84, 0.92) * (0.90 + 0.12 * n0.b), snw * (0.72 + 0.28 * smoothstep(0.35, 0.6, n1.b)));
          float ck = 0.0; if(vY0.y > 0.02){ vec2 q = vP.xz; float a = texture2D(uNoise, q / 143.0).r + 0.5 * texture2D(uNoise, q / 51.0 + 0.37).g - 0.75, b = texture2D(uNoise, q.yx / 97.0 + 0.61).b - 0.5, fw = fwidth(a) * 1.2 + 0.004, fb = fwidth(b) * 1.2 + 0.004; ck = max(1.0 - smoothstep(fw, 0.016 + fw * 1.6, abs(a)), (1.0 - smoothstep(fb, 0.012 + fb * 1.6, abs(b))) * 0.7) * smoothstep(0.54, 0.68, n1.b * 0.6 + n1.r * 0.4) * min(1.0, 0.020 / (fw + 0.010)) * yf * (1.0 - 0.45 * yk); yE += gl * ck * vY0.y * (1.7 + 0.8 * sin(uTime * 0.9 + n0.r * 9.0)); Y *= 1.0 - 0.6 * ck * vY0.y; }
          if(vY0.z > 0.02){ vec2 q = vP.xz, g8 = abs(fract(q / 8.0) - 0.5) * 8.0, g64 = abs(fract(q / 64.0) - 0.5) * 64.0, w8 = fwidth(q) * 1.0 + 0.03, l8 = 1.0 - smoothstep(vec2(0.0), w8 * 1.5, 4.0 - g8), l64 = 1.0 - smoothstep(vec2(0.05), w8 * 1.5 + 0.22, 32.0 - g64); float a = max(l8.x, l8.y) * (1.0 - smoothstep(60.0, 260.0, gD)) * 0.22, b = max(l64.x, l64.y) * (1.0 - smoothstep(700.0, 2600.0, gD)); float pu = 0.65 + 0.35 * sin(uTime * 1.4 - (q.x + q.y) * 0.012); vec3 g2 = mix(gl, gl.zxy * vec3(1.0, 0.35, 1.0) + vec3(0.25, 0.0, 0.15), step(0.5, fract((q.x + q.y) / 256.0))); yE += vY0.z * (1.0 - yk * 0.7) * (gl * a + g2 * b * 1.35 * pu); }
          float rv = vY3.w; if(rv > 0.01){ vec2 q = vP.xz; float m = texture2D(uNoise, q / 57.0 + uTime * vec2(0.010, 0.006)).r * 0.6 + texture2D(uNoise, q.yx / 23.0 - uTime * 0.013).g * 0.4, cr = smoothstep(0.40, 0.66, m); if(vY0.y > 0.5){ yE += (gl * (0.35 + 2.4 * cr) + vec3(1.0, 0.62, 0.12) * smoothstep(0.60, 0.80, m) * 1.8) * rv; Y = mix(Y, vec3(0.03, 0.012, 0.008), rv); } else { yE += gl * (0.45 + 1.5 * cr) * rv; Y = mix(Y, gl * 0.05, rv); } ywet = max(ywet, rv * 0.9); }
          ywet = max(ywet, vY1.w * (1.0 - snw)); C = mix(C, Y, yw); Ro = mix(Ro, mix(Ro, 0.55, vY0.w * 0.6), yw); T *= 1.0 - 0.35 * snw * yw; yE *= yw * (0.55 + 0.75 * uLamps);
        }
        C = mix(C, vec3(0.13, 0.115, 0.095) * (0.8 + n0.g * 0.5), vBio.w * 0.85 * (1.0 - yw * 0.55)); float wet = max(uWet * (1.0 - sn) * (1.0 - des * 0.35), ywet * yw * 0.85), pud = wet * smoothstep(0.985, 0.997, wN.y) * smoothstep(0.60, 0.70, n0.g * 0.7 + n1.b * 0.3) * (1.0 - sa); C *= 1.0 - 0.42 * wet; C = mix(C, C * 0.35, pud); diffuseColor.rgb = C;`,
      normal: 'vec3 tN = normalize(wN + T * (1.0 - smoothstep(6000.0, 30000.0, gD) * 0.7)); tN = normalize(mix(tN, wN, pud)); normal = normalize((viewMatrix * vec4(tN, 0.0)).xyz);', rough: 'roughnessFactor = mix(clamp(Ro, 0.05, 1.0) * (1.0 - 0.35 * wet), 0.05, pud);', emis: 'totalEmissiveRadiance += yE;' }));
  };

  // ================================================================== everything paved: boulevards, runways, highways, plazas, the promenade… one material, drawn from measurements, so lines are sharp at any distance
  // pk: [kind, half its width, its length, spacing of the lamps along it]; pl: metres along and across it
  FX.PAVE = { apron: 0, runway: 1, avenue: 2, highway: 3, street: 4, plaza: 5, promenade: 6, deck: 7, lawn: 8, walk: 9, taxiway: 10, road: 11, cars: 12, planes: 13, helm: 14 };
  FX.paveMaterial = function(){
    const low = FX.level() === 'low';
    return own(FX.patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -10, side: THREE.DoubleSide }), { key: 'pave' + FX.level(), uniforms: { uAlb: U.uAlb, uNR: U.uNR },
      vpars: 'attribute vec4 pk; attribute vec2 pl; varying vec4 vK; varying vec2 vL; varying vec3 vP;', vert: 'vK = pk; vL = pl; vP = (modelMatrix * vec4(position, 1.0)).xyz;',
      fpars: ARR + RING + `varying vec4 vK; varying vec2 vL; varying vec3 vP;
        float wU, wV; float stripe(float x, float c, float w, float a){ return clamp((w * 0.5 - abs(x - c)) / a + 0.5, 0.0, 1.0) * min(1.0, w / a); } float dash(float u, float per, float on){ float x = abs(mod(u, per) - per * 0.5); return clamp((on * 0.5 - x) / wU + 0.5, 0.0, 1.0); }`,
      map: `
        float kd = floor(vK.x + 0.5), hw = vK.y, ln = vK.z, gD = length(vP - cameraPosition), av = abs(vL.y), au = abs(vL.x); wU = fwidth(vL.x) + 0.004; wV = fwidth(vL.y) + 0.004;
        float ly = kd < 0.5 || kd == 9.0 || kd >= 12.0 ? 1.0 : kd == 5.0 ? 2.0 : kd == 6.0 ? 3.0 : kd == 7.0 ? 7.0 : kd == 8.0 ? 4.0 : 0.0, sc = kd < 0.5 || kd >= 12.0 ? 12.0 : kd == 9.0 ? 4.0 : kd == 7.0 ? 1.6 : 4.0; vec2 q = vL / sc, q2 = vL.yx / (sc * 8.0); vec2 dx = dFdx(vL) / sc, dy = dFdy(vL) / sc;
        float ff = smoothstep(sc * 14.0, sc * 60.0, gD); vec4 A = mix(textureGrad(uAlb, vec3(q, ly), dx, dy), textureGrad(uAlb, vec3(q2, ly), dx.yx / 8.0, dy.yx / 8.0), ff * 0.7), Nr = ${low ? 'vec4(0.5, 0.5, 0.75, 1.0)' : 'textureGrad(uNR, vec3(q, ly), dx, dy)'}; vec4 n0 = texture2D(uNoise, vL / 64.0), n1 = texture2D(uNoise, vL.yx / 512.0); vec3 C = A.rgb * A.rgb * (0.86 + 0.28 * n0.r); vec2 T = (Nr.xy * 2.0 - 1.0) * (1.0 - ff); float Ro = Nr.z, gl = 0.0; vec3 Em = vec3(0.0); float white = 0.0, yell = 0.0, wear = smoothstep(0.30, 0.62, n0.b * 0.5 + A.a * 0.5 + 0.12);
        if(kd == 1.0){ // a runway: threshold keys, touchdown marks, centre line, and years of tyre rubber
          C = mix(C * 1.45, C * vec3(1.9, 1.85, 1.75), n1.r * 0.4); float e = ln * 0.5 - au; white = max(stripe(av, hw - 1.4, 0.9, wV), stripe(vL.y, 0.0, 0.9, wV) * dash(vL.x, 60.0, 36.0) * step(95.0, e));
          float key = step(8.0, e) * step(e, 46.0) * step(2.0, av) * step(av, hw - 3.0); { float x = mod(av - 2.0, 3.6); key *= clamp((1.8 - x) / wV + 0.5, 0.0, 1.0); } white = max(white, key); float tz = 0.0; for(int i = 1; i < 6; i++){ float c = 150.0 * float(i) + (i == 2 ? 100.0 : 0.0), n = i == 2 ? 3.0 : i < 2 ? 3.0 : i < 4 ? 2.0 : 1.0; tz = max(tz, stripe(e, c + 15.0, i == 2 ? 50.0 : 24.0, wU) * step(7.0, av) * (i == 2 ? step(av, 14.0) : step(av, 7.0 + n * 3.0) * step(mod(av - 7.0, 3.0), 1.9))); } white = max(white, tz); white *= 0.80 + 0.2 * wear;
          float rub = smoothstep(100.0, 300.0, e) * smoothstep(1100.0, 450.0, e) * (exp(-pow((av - 4.2) / 2.6, 2.0)) * 0.75 + exp(-pow(vL.y / 9.0, 2.0)) * 0.35) * (0.45 + 0.9 * texture2D(uNoise, vec2(vL.x / 512.0, vL.y / 6.0)).g); rub = clamp(rub, 0.0, 0.92); C = mix(C, vec3(0.012), rub); white *= 1.0 - rub * 0.75; Ro = mix(Ro, 0.55, rub); }
        else if(kd == 2.0){ white = max(stripe(av, hw - 0.35, 0.16, wV), max(stripe(av, hw / 3.0, 0.14, wV) * dash(vL.x, 9.0, 3.2), 0.0)); float e = ln * 0.5 - au; if(e < 9.0){ white *= step(6.6, e); white = max(white, step(2.0, e) * step(e, 5.4) * clamp((0.28 - abs(mod(vL.y, 1.1) - 0.55)) / wV + 0.5, 0.0, 1.0)); white = max(white, stripe(e, 7.2, 0.45, wU) * step(0.0, vL.x * vK.w)); } white *= 0.55 + 0.45 * wear; float tr = exp(-pow((mod(vL.y + hw / 3.0, hw / 1.5) - hw / 3.0) / 0.9, 2.0)); C *= 1.0 - tr * 0.10; }
        else if(kd == 3.0){ float bar = smoothstep(0.62, 0.50, av); yell = stripe(av, 1.15, 0.16, wV); white = max(stripe(av, 11.4, 0.18, wV), (stripe(av, 4.6, 0.14, wV) + stripe(av, 8.0, 0.14, wV)) * dash(vL.x, 12.0, 4.0)); white *= 0.55 + 0.45 * wear; C = mix(C, vec3(0.42, 0.41, 0.39), bar); C *= 1.0 - 0.10 * exp(-pow((mod(av - 1.15, 3.42) - 1.71) / 0.8, 2.0)); C = mix(C, vec3(0.10, 0.09, 0.075), smoothstep(12.2, 13.4, av) * 0.7); }
        else if(kd == 4.0){ yell = stripe(vL.y, 0.0, 0.14, wV) * dash(vL.x, 9.0, 4.5); float e = ln * 0.5 - au; white = step(1.6, e) * step(e, 4.6) * clamp((0.28 - abs(mod(vL.y, 1.1) - 0.55)) / wV + 0.5, 0.0, 1.0); yell *= step(7.0, e); white *= 0.5 + 0.5 * wear; }
        else if(kd == 10.0){ yell = max(stripe(vL.y, 0.0, 0.30, wV), max(stripe(av, hw - 0.7, 0.16, wV), stripe(av, hw - 1.05, 0.16, wV))); C *= 1.35; }
        else if(kd < 0.5){ vec2 s = abs(mod(vL, 7.5) - 3.75); float j = max(stripe(s.x, 3.75, 0.07, wU), stripe(s.y, 3.75, 0.07, wV)); C = C * 1.12; C *= 1.0 - 0.5 * j; C *= 1.0 - 0.18 * smoothstep(0.62, 0.80, n0.g) * smoothstep(0.45, 0.7, n1.b); }
        else if(kd == 8.0){ vec3 g = vK.w > -1.5 ? mix(vec3(0.060, 0.115, 0.026), vec3(0.105, 0.135, 0.038), n0.r) : mix(vec3(0.43, 0.27, 0.14), vec3(0.52, 0.35, 0.20), n0.r); C = g * clamp(A.g * A.g / 0.075, 0.3, 2.2); float cu = smoothstep(hw - 0.42, hw - 0.36, av) * step(hw, 6.0); C = mix(C, vec3(0.42, 0.41, 0.39), cu); T *= 1.0 - cu; }
        else if(kd >= 12.0){ float r = length(vL), rim = stripe(r, hw - 0.6, 0.35, wV) + stripe(r, hw - 1.5, 0.12, wV); vec3 col = kd == 12.0 ? vec3(0.55, 1.0, 0.12) : kd == 13.0 ? vec3(0.10, 0.62, 1.0) : vec3(0.55, 0.25, 1.0); C *= 0.45; float sw = 0.5 + 0.5 * sin(atan(vL.y, vL.x) * 3.0 - uTime * 2.2); Em = col * (rim * (1.2 + 1.5 * uLamps) + smoothstep(hw, 0.0, r) * 0.05 * (1.0 + sw)); white = stripe(av, 0.0, 0.18, wV) * step(au, hw * 0.35) * 0.5 + stripe(au, 0.0, 0.18, wU) * step(av, hw * 0.35) * 0.5; if(r > hw) discard; }
        if(kd >= 1.0 && kd != 8.0 && kd != 7.0 && kd < 12.0 && uWet < 0.9) Ro = mix(Ro, Ro * 0.90, smoothstep(0.62, 0.82, n0.g * 0.6 + n1.g * 0.4) * (1.0 - uWet) * (kd == 5.0 ? 0.0 : 1.0));
        C = mix(C, vec3(0.80), clamp(white, 0.0, 1.0)); C = mix(C, vec3(0.78, 0.50, 0.05), clamp(yell, 0.0, 1.0) * (0.6 + 0.4 * wear)); Ro = mix(Ro, 0.55, clamp(white + yell, 0.0, 1.0));
        // rain: everything darkens and shines; low spots fill up into mirrors, with a ring for every drop
        float ab = kd == 8.0 ? 0.35 : 1.0, pu = uWet * ab * smoothstep(0.505, 0.60, n0.g * 0.55 + n1.r * 0.30 + (1.0 - A.a) * 0.22); C *= 1.0 - 0.45 * uWet * ab; C = mix(C, C * 0.45, pu); Ro = mix(Ro * (1.0 - 0.62 * uWet * ab), 0.025, pu); T *= (1.0 - 0.55 * uWet) * (1.0 - pu); if(uRain > 0.02 && gD < 22.0) T += (ring(vL * 1.6, 0.0) + ring(vL * 2.4 + 5.0, 7.0)) * 0.16 * uRain * pow(1.0 - gD / 22.0, 1.5) * max(pu, uWet * 0.2);
        // the light under the street lamps
        if(vK.w != 0.0 && kd != 8.0 && uLamps > 0.01){ float sp = abs(vK.w), lu = mod(vL.x + sp * 0.5, sp) - sp * 0.5, lv = av - hw; gl = exp(-(lu * lu + lv * lv) / 46.0) + 0.35 * exp(-(lu * lu + lv * lv) / 220.0); }
        diffuseColor.rgb = C;`,
      normal: 'vec3 pU = normalize(dFdx(vP) * dFdy(vL).y - dFdy(vP) * dFdx(vL).y), pV = normalize(dFdy(vP) * dFdx(vL).x - dFdx(vP) * dFdy(vL).x), pN = vec3(0.0, 1.0, 0.0); float pS = sign(dFdx(vL).x * dFdy(vL).y - dFdy(vL).x * dFdx(vL).y); pN = normalize(inverseTransformDirection(normalize(vNormal), viewMatrix)); if(pN.y < 0.0) pN = -pN; vec3 tN = pN + (pU * T.x + pV * T.y) * pS * 0.9; if(any(isnan(tN)) || any(isinf(tN))) tN = pN; normal = normalize((viewMatrix * vec4(normalize(tN), 0.0)).xyz);',
      rough: 'roughnessFactor = clamp(Ro, 0.02, 1.0);', emis: 'totalEmissiveRadiance += Em;', light: 'reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.70, 0.40) * gl * uLamps * 0.95 + vec3(1.0, 0.72, 0.42) * gl * uLamps * uWet * 0.05;' }));
  };

  // ================================================================== building fronts. fa: [style 0–3, which one (0..1), warmth of its stone, how much of it is lit at night]
  FX.facadeMaterial = function(){
    const Q = FX.Q();
    return own(FX.patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }), { key: 'face' + FX.level(), uniforms: { uFA: val(TEX.fa), uFB: val(TEX.fb), uFE: val(TEX.fe), uAlb: U.uAlb },
      vpars: 'attribute vec4 fa; flat varying vec4 vFa; varying vec3 vF, vVt, vTw; flat varying float vTopF, vHt;',
      vert: `{ vec3 s = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vec3 q = position * s; vTopF = abs(normal.y) > 0.5 ? 1.0 : 0.0; vec3 tg = vec3(normal.z, 0.0, -normal.x); float w = abs(normal.x) > 0.5 ? s.z : s.x; vF = vec3(dot(q, tg) + w * 0.5, q.y, w); if(vTopF > 0.5) vF = vec3(q.xz, 0.0); vHt = s.y; vFa = fa; mat3 R = mat3(instanceMatrix[0].xyz / s.x, instanceMatrix[1].xyz / s.y, instanceMatrix[2].xyz / s.z); vec3 V = (cameraPosition - (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz) * R; vVt = vec3(dot(V, tg), V.y, dot(V, normal)); vTw = R * tg; }`,
      fpars: ARR.replace('uAlb, uNR', 'uFA, uFB, uFE, uAlb') + `flat varying vec4 vFa; varying vec3 vF, vVt, vTw; flat varying float vTopF, vHt; float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`,
      map: `
        float fD = length(vVt), Me = 0.0, Ro = 0.9; vec3 Em = vec3(0.0); vec2 T = vec2(0.0); vec3 C;
        if(vTopF > 0.5){ vec4 a = texture(uAlb, vec3(vF.xy / 8.0, 1.0)); C = a.rgb * a.rgb * 0.7; Ro = 0.9 * (1.0 - 0.7 * uWet); }
        else {
          float bays = max(1.0, floor(vF.z / 3.4 + 0.5)), bw = vF.z / bays, fl = 3.7; vec2 cu = vec2(vF.x / bw, vF.y / fl), uv = cu / 4.0; vec3 lay = vec3(uv, vFa.x); vec4 a = texture(uFA, lay), b = texture(uFB, lay); vec2 cell = floor(cu); float g = a.a, id = h2(cell + vFa.y * 91.0), far = smoothstep(450.0, 1500.0, fD);
          vec3 stone = mix(vec3(1.0), mix(vec3(0.80, 0.90, 1.06), vec3(1.16, 0.98, 0.80), vFa.z), 0.75); C = a.rgb * a.rgb * mix(stone, vec3(1.0), g); T = b.xy * 2.0 - 1.0; Ro = b.z; Me = b.a;
          // coated glass: mostly mirror, each pane set a hair differently
          vec3 gt = mix(vec3(0.34, 0.42, 0.47), mix(vec3(0.28, 0.44, 0.52), vec3(0.46, 0.42, 0.34), fract(vFa.y * 7.3)), 0.6); float room = smoothstep(0.75, 0.95, g); C = mix(C, gt, room * 0.92); Me = mix(Me, 0.86, room); Ro = mix(Ro, 0.045 + 0.06 * far, room); T += (vec2(id, h2(cell + 3.7)) - 0.5) * 0.022 * room;
          float lit = step(1.0 - vFa.w, h2(cell * 1.7 + vFa.y * 37.0 + 5.0)); vec3 warm = mix(vec3(1.0, 0.66, 0.34), vec3(0.92, 0.94, 1.0), step(0.72, id));
          ${Q.rooms ? `if(room > 0.01 && fD < 900.0){ // the room behind the glass, seen at the angle you're looking from
            vec2 f = fract(cu), o = -vVt.xy / max(0.12 * fD, vVt.z) * vec2(0.62 / bw * 1.7, 0.62 / fl * 1.7) * 1.9; f = clamp(f + o * (1.0 - far), 0.03, 0.97); vec4 e = textureLod(uFE, vec3((cell + f) / 4.0, vFa.x), clamp(log2(fD / 26.0), 0.0, 6.0)); Em += e.rgb * room * (warm * lit * uLamps * 1.15 + vec3(0.030) * (1.0 - uLamps) * max(0.0, uSun.y)) * (1.0 - far); }` : 'Em += warm * lit * room * uLamps * 0.42 * (1.0 - far);'}
          Em += mix(warm, vec3(1.0, 0.74, 0.46), 0.6) * vFa.w * 0.40 * uLamps * room * far;
          // shops along the street
          if(vF.y < 4.4 && vHt > 9.0){ float x = fract(vF.x / 6.8), in1 = step(0.05, x) * step(x, 0.95) * step(0.35, vF.y) * step(vF.y, 3.5); float s = h2(vec2(floor(vF.x / 6.8), vFa.y * 53.0)); vec3 hue = 0.5 + 0.5 * cos(6.283 * (s + vec3(0.0, 0.33, 0.67))); C = mix(C * 0.55, vec3(0.05, 0.06, 0.07), in1); Me = in1 * 0.3; Ro = mix(0.5, 0.05, in1); T *= 1.0 - in1; vec2 o = vVt.xy / max(0.1 * fD, vVt.z); float sh = 0.55 + 0.45 * sin((vF.x + o.x * -1.5) * 2.6 + s * 9.0) * step(vF.y, 2.2); Em = in1 * mix(warm, hue, 0.35) * sh * (0.10 + uLamps * 0.75) * step(0.15, s) + step(3.7, vF.y) * step(vF.y, 4.2) * step(0.12, x) * step(x, 0.88) * hue * (0.15 + uLamps * 1.7) * step(0.35, s); }
          if(vFa.y > 0.62 && vHt > 60.0){ float e = vHt - vF.y; Em += (0.5 + 0.5 * cos(6.283 * (fract(vFa.y * 13.7) + vec3(0.0, 0.33, 0.67)))) * smoothstep(1.3, 0.9, e) * uLamps * 3.2; }
          C *= mix(0.62, 1.0, smoothstep(0.0, 11.0, vF.y)); Ro *= 1.0 - 0.3 * uWet; }
        diffuseColor.rgb = C;`,
      normal: 'vec3 fN = normalize(vNormal); if(vTopF < 0.5) fN = normalize(fN + (viewMatrix * vec4(normalize(vTw), 0.0)).xyz * T.x * (1.0 - smoothstep(120.0, 500.0, fD)) + (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz * T.y * (1.0 - smoothstep(120.0, 500.0, fD))); normal = fN;', rough: 'roughnessFactor = clamp(Ro, 0.03, 1.0); metalnessFactor = Me;', emis: 'totalEmissiveRadiance += Em;' }));
  };

  // ================================================================== other things
  // a plain surface. o: color, rough, metal, glow (0..: shines at night), always (0..: shines all the time), glowC, clear (clearcoat), map, side, wetter
  FX.mat = function(o){
    const phys = o.clear || o.sheen, M = phys ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial, p = { color: new THREE.Color(o.color === undefined ? 0xffffff : o.color).convertSRGBToLinear(), roughness: o.rough === undefined ? 0.6 : o.rough, metalness: o.metal || 0, side: o.side || THREE.FrontSide, transparent: !!o.opacity, opacity: o.opacity || 1, vertexColors: !!o.vc, flatShading: !!o.flat };
    if(phys){ p.clearcoat = o.clear; p.clearcoatRoughness = o.clearRough || 0.03; } if(o.map){ o.map.encoding = THREE.sRGBEncoding; p.map = o.map; } if(o.alphaTest) p.alphaTest = o.alphaTest; if(o.env !== undefined) p.envMapIntensity = o.env; if(o.glow || o.always || o.emap){ p.emissive = new THREE.Color(o.glowC === undefined ? (o.emap || o.color === undefined ? 0xffffff : o.color) : o.glowC).convertSRGBToLinear(); if(o.emap){ o.emap.encoding = THREE.sRGBEncoding; p.emissiveMap = o.emap; } }
    const m = new M(p), uK = m.userData.uK = val(o.boost === undefined ? 1 : o.boost), emis = o.glow || o.always || o.emap ? `totalEmissiveRadiance *= (${(o.always || 0).toFixed(3)} + ${(o.glow || 0).toFixed(3)} * uLamps) * uK;` : ''; if(o.depthWrite === false) m.depthWrite = false; if(o.add) m.blending = THREE.AdditiveBlending;
    return own(FX.patch(m, { key: 'std' + (o.always || 0) + '-' + (o.glow || 0) + (o.wind ? 'w' : '') + (o.key || ''), uniforms: Object.assign({ uK }, o.uniforms), fpars: 'uniform float uK;' + (o.fpars || ''), vpars: (o.vpars || '') + (o.wind ? 'uniform float uTime;' : ''), vert: (o.wind ? `{ vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; float h = max(0.0, position.y), w = (sin(uTime * 1.3 + ip.x * 0.11 + ip.z * 0.07) * 0.6 + sin(uTime * 2.9 + ip.x * 0.31 + position.x) * 0.25) * ${o.wind.toFixed(4)}; transformed.x += w * h * h; transformed.z += w * 0.6 * h * h; }` : '') + (o.vert || ''), map: o.frag, normal: (o.side === THREE.DoubleSide && o.leaf ? 'normal = normalize(vNormal);' : '') + (o.normal || ''), emis: emis + (o.emis || ''), light: (o.leaf ? 'reflectedLight.directDiffuse += diffuseColor.rgb * uSunC * (1.0 - uOver) * pow(max(dot(normalize((vec4(-vViewPosition, 0.0) * viewMatrix).xyz), uSun), 0.0), 3.0) * 0.45;' : '') + (o.light || ''), rough: (o.dry ? '' : 'roughnessFactor *= 1.0 - 0.45 * uWet;') + (o.rgh || '') }));
  };
  // points of light: street lamps, runway edges, beacons. L: [x, y, z, r, g, b, size (m), blink every (s; 0: steady), when] …; day: how much they show in daylight
  FX.lights = function(L, day, bx, bz){
    const n = L.length / 9, p = new Float32Array(n * 3), c = new Float32Array(n * 3), e = new Float32Array(n * 3); for(let i = 0; i < n; i++){ p.set([L[i * 9] - bx, L[i * 9 + 1], L[i * 9 + 2] - bz], i * 3); c.set([L[i * 9 + 3], L[i * 9 + 4], L[i * 9 + 5]], i * 3); e.set([L[i * 9 + 6], L[i * 9 + 7], L[i * 9 + 8]], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('col', new THREE.BufferAttribute(c, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 3)); const uni = { uDay: val(day || 0), uPx: val(700) }; SKYU.concat(['uTime', 'uLamps']).forEach(k=> uni[k] = U[k]); (st.pts = st.pts || []).push(uni);
    const o = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, uniforms: uni, vertexShader: 'attribute vec3 col, e; varying vec3 vC, vW; uniform float uTime, uLamps, uDay, uPx; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; ' + CURVE + ' float s = e.x * uPx / max(0.5, -mvPosition.z), k = max(uLamps, uDay); if(e.y > 0.0){ float t = fract(uTime / e.y + e.z); k *= smoothstep(0.10, 0.03, t) + 0.02; } gl_PointSize = clamp(s, 1.7, 90.0); vC = col * k * min(1.0, s * s / 2.9 + 0.12) * step(0.01, k); }',
      fragmentShader: `varying vec3 vC, vW; ${SKYG} void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if(d > 1.0) discard; float a = exp(-d * d * 7.0) * 1.6 + pow(1.0 - d, 2.0) * 0.28; vec3 v = vW - cameraPosition; float D = length(v), f = exp(-pow(D * uHaze * airK(cameraPosition.y, vW.y, 1900.0), 1.35) - D * uFog * 0.6); gl_FragColor = vec4(vC * a * f, 1.0);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
        }` })); o.position.set(bx, 0, bz); o.frustumCulled = false; o.renderOrder = 7; o.userData.uni = uni; return o;
  };
  FX.unlit = (o)=>{ if(!o || !o.userData.uni) return; if(st && st.pts){ const i = st.pts.indexOf(o.userData.uni); if(i >= 0) st.pts.splice(i, 1); } o.material.dispose(); };   // (points of light that are taken away again before the lobby closes)
  // glowing additive shapes (flames, cones, plasma, beams): frag sets vec3 c from vUv, vN2 (how side-on it is), uTime, k
  FX.glow = function(frag, o){
    o = o || {}; const uni = Object.assign({ k: val(1), uC: val(new THREE.Color(1, 1, 1)) }, o.uniforms); SKYU.concat(['uTime', 'uNoise', 'uSunC']).forEach(q=> uni[q] = U[q]); const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: o.side === undefined ? THREE.DoubleSide : o.side, blending: o.normal ? THREE.NormalBlending : THREE.AdditiveBlending, fog: false, uniforms: uni,
      vertexShader: `varying vec2 vUv0; varying float vN20; varying vec3 vO, vW; uniform float uTime, k; uniform sampler2D uNoise; void main(){ vUv0 = uv; vO = position; vec3 P = position; ${o.vert || ''} vec4 w = modelMatrix * vec4(P, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; vN20 = abs(dot(normalize(normalMatrix * normal), normalize(mvPosition.xyz))); ${CURVE} }`,
      fragmentShader: `varying vec2 vUv0; varying float vN20; varying vec3 vO, vW; uniform float uTime, k; uniform vec3 uC, uSunC; uniform sampler2D uNoise; ${SKYG} ${o.pars || ''} void main(){ vec2 vUv = clamp(vUv0, 0.0, 1.0); float vN2 = clamp(vN20, 0.0, 1.0), a = 1.0; vec3 c = vec3(0.0);   /* (at an edge the in-between values can run over: pow() of less than 0 is not a number) */ ${frag} gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
        }` }); return o.free ? m : own(m);
  };

  // ================================================================== people and things made elsewhere in Neoblox: the same look, in this light
  const skins = new WeakMap(), pics = new WeakMap(); let made = [];
  const srgbPic = (t)=>{ if(!t || t.encoding === THREE.sRGBEncoding) return t; let c = pics.get(t); if(!c || c.image !== t.image){ c = t.clone(); c.encoding = THREE.sRGBEncoding; c.needsUpdate = true; pics.set(t, c); made.push(c); } return c; };
  function skinOf(m){
    if(!m || m.userData.nav || m.isShaderMaterial) return m; let c = skins.get(m); if(c && c._src === (m.map || null) && c._gone !== true) return c; const raw = !(m.map && m.map.encoding === THREE.sRGBEncoding);
    if(m.isMeshBasicMaterial || m.isMeshStandardMaterial){ c = m.clone(); if(raw) c.color.convertSRGBToLinear(); if(c.emissive && raw) c.emissive.convertSRGBToLinear(); }
    else if(m.isMeshPhongMaterial || m.isMeshLambertMaterial || m.isMeshToonMaterial){ c = new THREE.MeshStandardMaterial({ color: m.color.clone().convertSRGBToLinear(), roughness: m.isMeshPhongMaterial ? 0.52 : 0.85, metalness: 0, transparent: m.transparent, opacity: m.opacity, side: m.side, alphaTest: m.alphaTest, skinning: !!m.skinning, morphTargets: !!m.morphTargets, vertexColors: m.vertexColors, flatShading: !!m.flatShading }); if(m.emissive){ c.emissive.copy(m.emissive).convertSRGBToLinear(); c.emissiveIntensity = m.emissiveIntensity; } c.map = m.map || null; if(m.emissiveMap) c.emissiveMap = srgbPic(m.emissiveMap); }
    else return m; c.map = raw ? srgbPic(c.map) : c.map; c.userData = Object.assign({}, m.userData, { nav: true, keep: false }); c._src = m.map || null; skins.set(m, c); made.push(c); return c;
  }
  FX.dress = function(o){ if(!o) return o; o.traverse(n=>{ if(n.isSprite && n.material && n.material.map && !n.material.userData.nav){ n.material.userData.nav = true; n.material.map.encoding = THREE.sRGBEncoding; n.material.map.needsUpdate = true; n.material.color.multiplyScalar(1.4); } else if(n.isMesh && n.material) n.material = Array.isArray(n.material) ? n.material.map(skinOf) : skinOf(n.material); }); return o; };

  // ================================================================== every frame
  // focus: { p: where the shadows should be sharp, half: how wide, near: nearest thing drawn, vel: how you're moving, warp, streak }
  FX.update = function(dt, camera, focus){
    if(!st) return; const c = camera.position, O = FX.org; U.uTime.value = secs();
    // the origin: a multiple of 1,024 m near you. (Lobby Avenue's plaza is at 0, and it stays there until you're well away)
    if(Math.abs(c.x - O.x) > SNAP * 1.5 || Math.abs(c.z - O.z) > SNAP * 1.5){ O.x = Math.round(c.x / SNAP) * SNAP; O.z = Math.round(c.z / SNAP) * SNAP; } placeBeds();
    weather(dt, c.y); relight(dt === 0, c.y); sortClouds(c); moveRain(dt, focus && focus.vel); moveMotes(dt, focus && focus.vel, c.y); const half = focus && focus.half || 55, p = focus && focus.p || c, sun = st.sun; if(half !== st.half){ st.half = half; Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half }); sun.shadow.camera.updateProjectionMatrix(); }
    // the shadow picture moves in whole texels, so edges don't crawl as you move
    const tx = half * 2 / sun.shadow.mapSize.x, d = st.ld, rx = new V3(0, 1, 0).cross(d).normalize(), ry = d.clone().cross(rx), lx = p.x - O.x, lz = p.z - O.z, u = Math.round((lx * rx.x + p.y * rx.y + lz * rx.z) / tx) * tx, v = Math.round((lx * ry.x + p.y * ry.y + lz * ry.z) / tx) * tx, w = lx * d.x + p.y * d.y + lz * d.z; st.focus.set(0, 0, 0).addScaledVector(rx, u).addScaledVector(ry, v).addScaledVector(d, w); st.focus.x += O.x; st.focus.z += O.z; sun.target.position.copy(st.focus); sun.position.copy(st.focus).addScaledVector(d, 700); sun.shadow.normalBias = 0.02 + tx * 0.9; const sh = !(App.settings && App.settings.shadows === false) && !(focus && focus.noShadow) && st.sunI > 0.02; if(sh !== sun.castShadow){ sun.castShadow = sh; }
    sun.intensity = Math.max(0.0001, st.sunI) + wx.flash * 0.5 * (wx.here || 0); U.uFlash.value = wx.flash * 0.5 * (wx.here || 0);
    if(st.sea) st.sea.position.set(Math.round(c.x / 8) * 8, 0, Math.round(c.z / 8) * 8);
    if(st.pts){ const px = (P && P.h ? P.h : window.innerHeight * (st.r.getPixelRatio() || 1)) / (2 * Math.tan(camera.fov * Math.PI / 360)); for(const q of st.pts) q.uPx.value = px; }
    const near = focus && focus.near || 0.3; if(Math.abs(camera.near - near) > 0.02 || camera.far !== 2600000){ camera.near = near; camera.far = 2600000; camera.updateProjectionMatrix(); } if(st.fl > 0) st.fl = Math.max(0, st.fl - dt * 2);
    if(P.final){ P.final.uniforms.uWarp.value = focus && focus.warp || 0; P.final.uniforms.uStreak.value = focus && focus.streak || 0; }
  };
  FX.flash = (k)=>{ if(st) st.fl = k; };
  const keepState = (r)=>({ t: r.toneMapping, e: r.outputEncoding, x: r.toneMappingExposure, rt: r.getRenderTarget(), ac: r.autoClear });
  const plain = (r)=>{ r.toneMapping = THREE.NoToneMapping; r.outputEncoding = THREE.LinearEncoding; };
  const back = (r, s)=>{ r.toneMapping = s.t; r.outputEncoding = s.e; r.toneMappingExposure = s.x; r.autoClear = s.ac; r.setRenderTarget(s.rt); };
  let broken = false; const sz = new THREE.Vector2();
  // draws the scene with everything moved to the floating origin; afterwards all positions are the true ones again
  function shifted(r, scene, camera){
    const O = FX.org; if(!O.x && !O.z){ r.render(scene, camera); return; } const free = !camera.parent; scene.position.set(-O.x, 0, -O.z); if(free){ camera.position.x -= O.x; camera.position.z -= O.z; }
    try{ r.render(scene, camera); } finally { scene.position.set(0, 0, 0); scene.matrix.identity(); scene.matrixWorld.identity(); if(free){ camera.position.x += O.x; camera.position.z += O.z; camera.updateMatrixWorld(); } }
  }
  // FX.cine: { scene, camera, exposure, bloom }: drawn instead of the lobby for a while, through the same picture (lobby-rift-cine.js); FX.lens: how far the edges of the picture split into colours
  FX.cine = null; FX.lens = 0;
  FX.render = function(r, scene, camera){
    if(!st || scene !== st.scene) return false; const save = keepState(r), xr = r.xr && r.xr.isPresenting, X = xr ? null : FX.cine, ex = X ? X.exposure : st.exposure, draw = ()=> X ? r.render(X.scene, X.camera) : shifted(r, scene, camera); r.toneMappingExposure = ex;
    try{
      if(!P.scene || broken || xr || (App.settings && App.settings.fx === false)){ r.toneMapping = THREE.ACESFilmicToneMapping; r.outputEncoding = THREE.sRGBEncoding; if(st.direct !== true) restage(true); if(!xr) scaler(); draw(); }
      else {
        if(st.direct !== false) restage(false); r.getDrawingBufferSize(sz); scaler(); const W = Math.max(8, Math.round(sz.x * P.scale)), H = Math.max(8, Math.round(sz.y * P.scale)); if(W !== P.w || H !== P.h){ P.w = W; P.h = H; P.scene.setSize(W, H); [4, 8, 20].forEach((q, n)=>{ const w = Math.max(2, W / q | 0), h = Math.max(2, H / q | 0); P.a[n].setSize(w, h); P.b[n].setSize(w, h); }); }
        plain(r); r.setRenderTarget(P.scene); draw(); st.calls = r.info.render.calls; st.tris = r.info.render.triangles; P.bright.uniforms.t.value = P.scene.texture; P.bright.uniforms.px.value.set(1.2 / W, 1.2 / H); P.bright.uniforms.ex.value = ex; pass(r, P.bright, P.a[0]);
        for(let n = 0; n < 3; n++){ const a = P.a[n], b = P.b[n], u = P.blur.uniforms; if(n){ u.t.value = P.a[n - 1].texture; u.d.value.set(1 / P.a[n - 1].width, 0); pass(r, P.blur, a); } u.t.value = a.texture; u.d.value.set(1 / a.width, 0); pass(r, P.blur, b); u.t.value = b.texture; u.d.value.set(0, 1 / a.height); pass(r, P.blur, a); }
        r.toneMapping = THREE.ACESFilmicToneMapping; r.outputEncoding = THREE.sRGBEncoding; const f = P.final.uniforms; f.t.value = P.scene.texture; f.b0.value = P.a[0].texture; f.b1.value = P.a[1].texture; f.b2.value = P.a[2].texture; f.asp.value = W / H; f.fl.value = st.fl || 0; f.bloom.value = X ? X.bloom : lerp(0.13, 0.30, U.uNight.value); f.uLens.value = FX.lens; pass(r, P.final, save.rt);
      }
    }catch(e){ if(!broken){ broken = true; try{ console.warn('[Neoblox] Lobby Avenue picture effects off on this device:', e && e.message); }catch(_){} } }
    back(r, save); return true;
  };
  // drawn straight to the screen (Low, VR) or through the picture pass: three.js r128 builds that into each shader, so they're made again when it changes
  function restage(direct){ if(st.direct !== undefined) st.scene.traverse(o=>{ if(o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m=> m.needsUpdate = true); }); st.direct = direct; }
  // keeps it smooth: the picture is drawn a bit smaller while frames take too long, and full size again when they don't
  // (drawing straight to the screen, that's done with the screen's own resolution)
  function scaler(){ if(st.direct){ const top = Math.min(st.pr, touch() ? 1.35 : 1.5), want = Math.max(0.6, Math.round(top * P.scale * 20) / 20); if(Math.abs(st.r.getPixelRatio() - want) > 0.02) st.r.setPixelRatio(want); } const now = performance.now(), ms = now - (st.last || now); st.last = now; if(ms <= 0 || ms > 400) return; st.ms = (st.ms || 16) * 0.95 + ms * 0.05; if(now - (st.scAt || 0) < 1500) return; st.scAt = now; if(st.ms > 27 && P.scale > 0.6) P.scale = Math.max(0.6, P.scale - 0.1); else if(st.ms < 17.5 && P.scale < 1) P.scale = Math.min(1, P.scale + 0.05); }
  FX.stats = ()=> st ? { level: FX.level(), scale: P.scale, exposure: st.exposure, day: st.day, direct: st.direct, broken, calls: st.direct ? st.r.info.render.calls : st.calls, tris: st.direct ? st.r.info.render.triangles : st.tris, org: [FX.org.x, FX.org.z] } : null;

  // ================================================================== leaving: everything made for this picture is given back
  FX.end = function(){
    rainSound(0); FX.cine = null; FX.lens = 0; if(!st) return; const s = st; st = null; if(s.r.getPixelRatio() !== s.pr) s.r.setPixelRatio(s.pr); s.scene.environment = null; s.scene.position.set(0, 0, 0);
    s.own.forEach(x=>{ if(x.isMesh || x.isPoints || x.isLineSegments){ if(x.parent) x.parent.remove(x); if(x.geometry) x.geometry.dispose(); if(x.material) x.material.dispose(); } else if(x.dispose) x.dispose(); }); made.forEach(x=>{ x._gone = true; x.dispose(); }); made = [];
    if(s.env) s.env.dispose(); if(s.pm) s.pm.dispose(); if(s.sun.shadow.map) s.sun.shadow.map.dispose(); if(s.sun.dispose) s.sun.dispose();
    if(P){ [P.lut, P.scene].concat(P.a || [], P.b || []).forEach(t=> t && t.dispose()); [P.lutM, P.bright, P.blur, P.final].forEach(m=> m && m.dispose()); P.quad.geometry.dispose(); P = null; } U.uLut.value = null; [0, 1, 2].forEach(n=>{ const q = U['uS' + n]; if(q.value) q.value.dispose(); q.value = null; beds[n] = null; });
    // (the texture packs stay in memory, so coming back is quick, but not on the graphics card)
    Object.keys(TEX).forEach(k=>{ if(TEX[k] && TEX[k].dispose) TEX[k].dispose(); }); FX.org.x = FX.org.z = 0; wx.flash = 0; s.r.shadowMap.type = s.prev.type; s.r.shadowMap.enabled = s.prev.enabled; s.r.toneMapping = THREE.NoToneMapping; s.r.outputEncoding = THREE.LinearEncoding; s.r.toneMappingExposure = 1; broken = false;
  };
})();
