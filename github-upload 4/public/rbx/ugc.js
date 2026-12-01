// rbx/ugc.js — UGC: avatar items players make and sell in the Avatar Shop (server: ugc.js).
//
// 1. The catalog (/api/ugc) and wearing items: hats / face items / back items load their .glb and
//    sit where their creator put them (buildAvatar calls NeoUGC.attachAccessory); a UGC body is
//    worn like an uploaded avatar (index.html: ugcBodyUrl / attachUploadedAvatar).
// 2. The upload window, used for UGC and for "Upload your own avatar":
//    - a body asks WHERE THE JOINTS ARE: click the neck, both shoulders and both hips on the model
//      (good guesses are filled in). The model is cut into head / arms / legs / torso around those
//      points and saved with joints named Head, LeftArm, RightArm, LeftLeg, RightLeg, so the game
//      can walk it, jump it and play every emote, animation pack and script animation on it.
//      "Test it" plays that on the real file before uploading. A model that already has those
//      joints is kept as it is.
//    - an accessory asks WHERE IT GOES: on the head, on the face or on the back, then size,
//      up/down, forward/back, left/right and turn, shown on your avatar.
//    - UGC then asks for a name and a price (0 = free; the creator earns 70% of each sale).
'use strict';
(function(){
  const U = window.NeoUGC = {};
  const V3 = THREE.Vector3;
  const base = ()=> (typeof netHttpBase === 'function' ? netHttpBase() : '');
  const esc = (t)=> String(t == null ? '' : t).replace(/[&<>"']/g, c=>({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const toast = (m)=>{ try{ showToast(m); }catch(e){} };
  const R_ = ()=> (typeof RIG !== 'undefined' ? RIG : { legH:0.8, torsoH:0.8, torsoW:0.72, torsoD:0.36, headS:0.46, limbW:0.36 });

  const KINDS = {
    hat:      { label:'Hat or hair', emoji:'🎩', on:'head',  tip:'sits on top of the head' },
    face_acc: { label:'Face item',   emoji:'🕶️', on:'head',  tip:'glasses, masks, face gear' },
    back:     { label:'Back item',   emoji:'🎒', on:'torso', tip:'wings, capes, backpacks' },
    body:     { label:'Full body',   emoji:'🧍', tip:'a whole avatar people can wear' },
  };
  U.KINDS = KINDS;
  U.LIMIT_MB = { avatar: 20, ugc: 15 };

  // ------------------------------------------------------------------ catalog
  let items = new Map(), loading = null;
  U.load = function(force){
    if(loading && !force) return loading;
    loading = fetch(base() + '/api/ugc').then(r=> r.ok ? r.json() : []).then(list=>{
      items = new Map((Array.isArray(list) ? list : []).map(i=> [i.id, i]));
      return U.list();
    }).catch(()=> U.list());
    return loading;
  };
  U.list = ()=> Array.from(items.values());
  U.get = (id)=> items.get(id) || null;
  U.fileUrl = (id, ext)=> base() + '/api/ugc/file/' + id + '.' + ext;
  U.mine = ()=> apiFetch('/api/ugc/mine');
  U.buy = (id)=> apiFetch('/api/ugc/' + encodeURIComponent(id) + '/buy', { method:'POST' });
  U.update = (id, body)=> apiFetch('/api/ugc/' + encodeURIComponent(id), { method:'PUT', body: JSON.stringify(body) });
  U.remove = function(id){
    const headers = {};
    const pass = typeof Admin !== 'undefined' && Admin.isAdmin && typeof loadLocal === 'function' ? loadLocal('nb_admin_pass', null) : null;
    if(pass) headers['X-Admin-Password'] = pass;
    return apiFetch('/api/ugc/' + encodeURIComponent(id), { method:'DELETE', headers });
  };

  // ------------------------------------------------------------------ accessory models
  const tpl = {};   // id -> { promise, ready: { scene, unit } }
  function keepShared(scene){
    scene.traverse(o=>{
      if(!o.isMesh) return;
      o.castShadow = true;
      if(o.geometry) o.geometry.userData.keep = true; // shared by every avatar wearing it — disposeObj leaves it
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(m=>{ if(m) m.userData.keep = true; });
    });
  }
  // size and middle of a model, so any upload can be brought to "1 unit, centered"
  function unitOf(obj){
    obj.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(obj);
    if(b.isEmpty()) b.set(new V3(-0.5, -0.5, -0.5), new V3(0.5, 0.5, 0.5));
    const c = b.getCenter(new V3()), sz = b.getSize(new V3());
    const m = Math.max(sz.x, sz.y, sz.z) || 1;
    return { c, m, size: sz.clone().divideScalar(m) };
  }
  function loadTemplate(id){
    if(tpl[id]) return tpl[id].promise;
    const rec = tpl[id] = { ready: null };
    rec.promise = new Promise((resolve, reject)=>{
      new THREE.GLTFLoader().load(U.fileUrl(id, 'glb'), (g)=>{ keepShared(g.scene); rec.ready = { scene: g.scene, unit: unitOf(g.scene) }; resolve(rec.ready); },
        undefined, (e)=>{ delete tpl[id]; reject(e); });
    });
    rec.promise.catch(()=>{});
    return rec.promise;
  }
  function applyFit(g, f){
    f = f || {};
    g.scale.setScalar(f.s || 0.5);
    g.position.set(f.x || 0, f.y || 0, f.z || 0);
    g.rotation.set(0, f.ry || 0, 0);
  }
  // the item at unit size around its middle, then placed by its fit
  function placed(t, fit){
    const inner = new THREE.Group(); inner.position.copy(t.unit.c).negate(); inner.add(t.scene.clone(true));
    const unit = new THREE.Group(); unit.scale.setScalar(1 / t.unit.m); unit.add(inner);
    const g = new THREE.Group(); g.add(unit); applyFit(g, fit);
    return g;
  }
  U.attachAccessory = function(parts, id){
    const holder = new THREE.Group(); holder.name = 'ugc:' + id; holder.userData.accessoryId = id;
    const put = ()=>{
      const it = items.get(id), t = tpl[id] && tpl[id].ready;
      if(!it || !t || !KINDS[it.kind] || it.kind === 'body') return false;
      if(holder.parent) return true;
      holder.add(placed(t, it.fit));
      (KINDS[it.kind].on === 'torso' ? parts.torso : parts.headPivot).add(holder);
      return true;
    };
    if(put()) return holder; // already loaded: right away (pictures of avatars need that)
    U.load().then(()=>{ const it = items.get(id); if(it && it.kind !== 'body') return loadTemplate(id).then(put); }).catch(()=>{});
    return holder;
  };
  U.isReady = (id)=> !!(items.get(id) && tpl[id] && tpl[id].ready);
  U.prefetch = (ids)=> U.load().then(()=> Promise.all((ids || []).filter(id=> items.has(id) && items.get(id).kind !== 'body').map(id=> loadTemplate(id).catch(()=> null))));

  // ------------------------------------------------------------------ joints: guess, cut, build
  const H = 2.06; // models are shown at the box avatar's height (RIG legH + torsoH + headS)
  const MARKS = [
    { k:'neck', label:'Neck',           note:'where the head meets the body', color:'#ffd43b' },
    { k:'rs',   label:'Right shoulder', note:'their right — on your left',    color:'#ff6b6b' },
    { k:'ls',   label:'Left shoulder',  note:'their left — on your right',    color:'#4dabf7' },
    { k:'rh',   label:'Right hip',      note:'top of the leg on your left',   color:'#ff922b' },
    { k:'lh',   label:'Left hip',       note:'top of the leg on your right',  color:'#69db7c' },
  ];
  const PART_COLOR = { Head:'#ffd43b', RightArm:'#ff6b6b', LeftArm:'#4dabf7', RightLeg:'#ff922b', LeftLeg:'#69db7c', Torso:'#adb5bd' };
  const JOINTS = ['Head', 'RightArm', 'LeftArm', 'RightLeg', 'LeftLeg'];

  // does it already have joints like the box avatar? (same rule as index.html's findAvatarPivots)
  function hasJoints(root){
    let head = 0, arms = 0, legs = 0;
    root.traverse(o=>{
      if(o === root || o.isMesh || o.isBone || o.isSkinnedMesh) return;
      const n = (o.name || '').trim();
      if(/^head$/i.test(n)) head++;
      else if(/^(left|right)[ _.-]?arm$/i.test(n)) arms++;
      else if(/^(left|right)[ _.-]?leg$/i.test(n)) legs++;
    });
    return head >= 1 && arms === 2 && legs === 2;
  }
  // the triangles of the shown model (a sample of them for huge models), in stage space, as
  // [lowest y, highest y, leftmost x, rightmost x] each
  function triSpans(display, max){
    display.updateMatrixWorld(true);
    let total = 0;
    display.traverse(o=>{ if(o.isMesh && o.visible && o.geometry && o.geometry.attributes.position){ const g = o.geometry; total += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
    const every = Math.max(1, Math.ceil(total / (max || 60000)));
    const out = [], a = new V3(), b = new V3(), c = new V3();
    display.traverse(o=>{
      if(!o.isMesh || !o.visible || !o.geometry || !o.geometry.attributes.position) return;
      const P = o.geometry.attributes.position, I = o.geometry.index, n = I ? I.count : P.count;
      for(let i = 0; i + 2 < n; i += 3 * every){
        a.fromBufferAttribute(P, I ? I.getX(i) : i).applyMatrix4(o.matrixWorld);
        b.fromBufferAttribute(P, I ? I.getX(i+1) : i+1).applyMatrix4(o.matrixWorld);
        c.fromBufferAttribute(P, I ? I.getX(i+2) : i+2).applyMatrix4(o.matrixWorld);
        out.push(Math.min(a.y, b.y, c.y), Math.max(a.y, b.y, c.y), Math.min(a.x, b.x, c.x), Math.max(a.x, b.x, c.x));
      }
    });
    return out;
  }
  // Good first guesses for a standing character: arms are the outermost parts at chest height,
  // legs the parts near the floor, in the box avatar's proportions.
  function guessMarks(display, box){
    const t = triSpans(display);
    const band = (y0, y1)=>{ let lo = Infinity, hi = -Infinity; for(let i = 0; i < t.length; i += 4){ if(t[i+1] >= y0 && t[i] <= y1){ if(t[i+2] < lo) lo = t[i+2]; if(t[i+3] > hi) hi = t[i+3]; } } return isFinite(lo) ? [lo, hi] : [box.min.x, box.max.x]; };
    const [ax0, ax1] = band(0.45*H, 0.70*H), [lx0, lx1] = band(0.05*H, 0.30*H);
    const aw = ax1 - ax0, lw = lx1 - lx0;
    const rsx = ax0 + 0.1215*aw, lsx = ax1 - 0.1215*aw;
    return {
      neck: { x:(rsx + lsx)/2, y:0.777*H },
      rs: { x:rsx, y:0.718*H }, ls: { x:lsx, y:0.718*H },
      rh: { x:lx0 + 0.25*lw, y:0.388*H }, lh: { x:lx1 - 0.25*lw, y:0.388*H },
    };
  }
  // Which part a triangle belongs to, from where its middle is (x, y) and which way it faces
  // (nx, ny). A face right on the line between two parts belongs to the part it is the outside
  // of: the head's underside goes with the head, the torso's sides stay on the torso while the
  // arms' inner sides go with the arms, and so on — so nothing is left behind when a limb moves.
  function partRule(m){
    const midX = (m.rs.x + m.ls.x)/2, shoulderY = (m.rs.y + m.ls.y)/2, hipY = (m.rh.y + m.lh.y)/2, neckY = m.neck.y;
    const rSide = Math.sign(m.rs.x - midX) || -1;
    const armIn = Math.abs(m.rs.x - m.ls.x)/2 * 0.667;       // nearer the middle than this is the body
    const armBottom = hipY - Math.max(0, shoulderY - hipY) * 0.35;
    const hipMid = (m.rh.x + m.lh.x)/2, legSide = Math.sign(m.rh.x - hipMid) || rSide;
    const eps = 0.02 * H;
    return (x, y, nx, ny)=>{
      if(y > neckY + eps || (y > neckY - eps && ny < -0.5)) return 'Head';
      const d = x - midX, ad = Math.abs(d);
      if(y >= armBottom){
        const onLine = Math.abs(ad - armIn) <= eps && Math.abs(nx) > 0.5;
        if(onLine ? nx * d < 0 : ad > armIn) return d * rSide > 0 ? 'RightArm' : 'LeftArm';
      }
      const legs = Math.abs(y - hipY) <= eps && Math.abs(ny) > 0.5 ? ny > 0 : y < hipY;
      if(legs){
        const dx = x - hipMid;
        const right = Math.abs(dx) <= eps && Math.abs(nx) > 0.5 ? nx * legSide < 0 : dx * legSide > 0;
        return right ? 'RightLeg' : 'LeftLeg';
      }
      return 'Torso';
    };
  }
  // Cut the shown model into parts around the marks and hang each part on its joint.
  // colorize: paint the parts (to check them) instead of keeping the model's own look.
  const colorMats = {};
  function partMat(p){ return colorMats[p] || (colorMats[p] = new THREE.MeshLambertMaterial({ color: PART_COLOR[p], side: THREE.DoubleSide })); }
  function cutIntoParts(display, marks, colorize){
    display.updateMatrixWorld(true);
    const rule = partRule(marks);
    const buckets = new Map(), zsum = {}, zn = {};
    const mw = new THREE.Matrix4(), a = new V3(), e1 = new V3(), e2 = new V3(), fn = new V3();
    display.traverse(o=>{
      if(!o.isMesh || !o.visible || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(mw.copy(o.matrixWorld));
      if(!g.attributes.normal) g.computeVertexNormals();
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const P = g.attributes.position, N = g.attributes.normal, T = g.attributes.uv, C = g.attributes.color;
      const groups = g.groups && g.groups.length ? g.groups : [{ start:0, count:P.count, materialIndex:0 }];
      groups.forEach(gr=>{
        const mat = mats[gr.materialIndex] || mats[0];
        const end = Math.min(P.count, gr.start + gr.count);
        for(let i = gr.start; i + 2 < end; i += 3){
          const cx = (P.getX(i) + P.getX(i+1) + P.getX(i+2))/3, cy = (P.getY(i) + P.getY(i+1) + P.getY(i+2))/3, cz = (P.getZ(i) + P.getZ(i+1) + P.getZ(i+2))/3;
          a.fromBufferAttribute(P, i); e1.fromBufferAttribute(P, i+1).sub(a); e2.fromBufferAttribute(P, i+2).sub(a);
          fn.crossVectors(e1, e2).normalize();
          const part = rule(cx, cy, fn.x, fn.y);
          zsum[part] = (zsum[part] || 0) + cz; zn[part] = (zn[part] || 0) + 1;
          const key = part + '|' + (colorize ? '' : (mat ? mat.uuid : '')) + '|' + (T ? 'u' : '') + (C ? 'c' : '');
          let b = buckets.get(key);
          if(!b){ b = { part, mat, pos:[], nor:[], uv: T ? [] : null, col: C ? [] : null, colSize: C ? C.itemSize : 0 }; buckets.set(key, b); }
          for(let k = i; k < i + 3; k++){
            b.pos.push(P.getX(k), P.getY(k), P.getZ(k));
            b.nor.push(N.getX(k), N.getY(k), N.getZ(k));
            if(b.uv) b.uv.push(T.getX(k), T.getY(k));
            if(b.col){ b.col.push(C.getX(k), C.getY(k), C.getZ(k)); if(b.colSize === 4) b.col.push(C.getW(k)); }
          }
        }
      });
      g.dispose();
    });
    const zOf = (p)=> zn[p] ? zsum[p] / zn[p] : 0;
    const midX = (marks.rs.x + marks.ls.x)/2;
    const at = {
      Head: new V3(midX, marks.neck.y, zOf('Head')),
      RightArm: new V3(marks.rs.x, marks.rs.y, zOf('RightArm')), LeftArm: new V3(marks.ls.x, marks.ls.y, zOf('LeftArm')),
      RightLeg: new V3(marks.rh.x, marks.rh.y, zOf('RightLeg')), LeftLeg: new V3(marks.lh.x, marks.lh.y, zOf('LeftLeg')),
    };
    const root = new THREE.Group(); root.name = 'NeobloxAvatar';
    const pivots = {};
    JOINTS.forEach(n=>{ const pv = new THREE.Group(); pv.name = n; pv.position.copy(at[n]); pivots[n] = pv; root.add(pv); });
    const counts = {};
    let k = 0;
    buckets.forEach(b=>{
      const off = b.part === 'Torso' ? null : at[b.part];
      const pos = new Float32Array(b.pos);
      if(off) for(let i = 0; i < pos.length; i += 3){ pos[i] -= off.x; pos[i+1] -= off.y; pos[i+2] -= off.z; }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(b.nor), 3));
      if(b.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(b.uv), 2));
      if(b.col) geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(b.col), b.colSize));
      const mesh = new THREE.Mesh(geo, colorize ? partMat(b.part) : b.mat);
      mesh.name = b.part + 'Mesh' + (k++);
      (off ? pivots[b.part] : root).add(mesh);
      counts[b.part] = (counts[b.part] || 0) + pos.length / 9;
    });
    return { root, counts };
  }
  function exportGlb(root){
    return new Promise((resolve, reject)=>{
      if(typeof THREE.GLTFExporter !== 'function') return reject(new Error('The exporter didn\'t load — refresh and try again.'));
      try{
        new THREE.GLTFExporter().parse(root, (res)=> resolve(new Blob([res], { type:'model/gltf-binary' })), { binary:true, onlyVisible:true, maxTextureSize:2048 });
      }catch(e){ reject(e); }
    });
  }
  function disposeTree(o){ o.traverse(x=>{ if(x.isMesh && x.geometry && !x.geometry.userData.keep) x.geometry.dispose(); }); }
  function loadGlbFromBuffer(buf){
    return new Promise((resolve, reject)=>{
      try{ new THREE.GLTFLoader().parse(buf, '', resolve, (e)=> reject(e || new Error('bad file'))); }catch(e){ reject(e); }
    });
  }
  U._cutIntoParts = cutIntoParts; U._guessMarks = guessMarks; U._st = ()=> st; // for tests

  // ------------------------------------------------------------------ the upload window
  let st = null; // the open window's state
  const $ = (q)=> st && st.el.querySelector(q);

  function fitDefaults(kind, size){
    const r = R_();
    if(kind === 'hat'){ const s = r.headS * 1.15; return { s, x:0, y: r.headS/2 + size.y*s/2 - 0.05, z:0, ry:0 }; }
    if(kind === 'face_acc'){ const s = r.headS; return { s, x:0, y:0.03, z: r.headS/2 + size.z*s/2 - 0.06, ry:0 }; }
    const s = r.torsoH; return { s, x:0, y:0.05, z: -(r.torsoD/2 + size.z*s/2 - 0.03), ry:0 };
  }

  U.openUploader = function(opts){
    opts = opts || {};
    if(typeof Session === 'undefined' || !Session.user){
      toast('Log in to upload');
      if(window.NeoHome && NeoHome.openLogin) NeoHome.openLogin('login');
      return;
    }
    if(st) close();
    const el = document.createElement('div');
    el.className = 'nu-modal';
    el.innerHTML = `<div class="nu-box" role="dialog" aria-modal="true">
      <button class="nu-x" aria-label="Close">✕</button>
      <div class="nu-head"><h3 id="nuTitle"></h3><div class="nu-sub" id="nuSub"></div></div>
      <div class="nu-main">
        <div class="nu-stage" id="nuStage" hidden><canvas id="nuCanvas"></canvas><div class="nu-hint" id="nuHint"></div><div class="nu-busy" id="nuBusy" hidden><div class="spin"></div><span id="nuBusyText">Working…</span></div></div>
        <div class="nu-side" id="nuSide"></div>
      </div>
      <div class="nu-foot"><span class="nu-err" id="nuErr"></span><button class="nu-btn" id="nuBack" hidden>Back</button><button class="nu-btn go" id="nuNext" hidden>Next</button></div>
      <input type="file" id="nuFile" accept=".glb" hidden>
    </div>`;
    document.body.appendChild(el);
    st = { el, mode: opts.mode === 'ugc' ? 'ugc' : 'avatar', kind: opts.mode === 'ugc' ? null : 'body', onDone: opts.onDone || null,
      step: null, view: 'mark', turn: 0, marks: null, active: 0, showParts: false, urls: [], t0: performance.now() };
    if(typeof App !== 'undefined'){ st.wasOverlay = App.overlayOpen; App.overlayOpen = true; }
    if(document.pointerLockElement) document.exitPointerLock();
    el.querySelector('.nu-x').addEventListener('click', close);
    el.addEventListener('keydown', (e)=>{ if(e.key === 'Escape') close(); });
    $('#nuFile').addEventListener('change', ()=>{ const f = $('#nuFile').files && $('#nuFile').files[0]; $('#nuFile').value = ''; if(f) useFile(f); });
    $('#nuNext').addEventListener('click', ()=> st && st.next && st.next());
    $('#nuBack').addEventListener('click', ()=> st && st.back && st.back());
    if(opts.file) useFile(opts.file);
    else if(st.mode === 'ugc') showKinds();
    else { showPick(); }
  };
  U.isOpen = ()=> !!st;

  function close(){
    if(!st) return;
    const s = st; st = null;
    if(s.raf) cancelAnimationFrame(s.raf);
    if(s.onResize) window.removeEventListener('resize', s.onResize);
    s.urls.forEach(u=>{ try{ URL.revokeObjectURL(u); }catch(e){} });
    if(s.renderer){ try{ s.renderer.dispose(); s.renderer.forceContextLoss(); }catch(e){} }
    if(s.cut) disposeTree(s.cut);
    s.el.remove();
    if(typeof App !== 'undefined') App.overlayOpen = !!s.wasOverlay || (typeof anyOtherOverlayOpen === 'function' && anyOtherOverlayOpen());
  }
  U.close = close;

  function setHead(title, sub){ $('#nuTitle').textContent = title; $('#nuSub').innerHTML = sub || ''; }
  function err(m){ if(st) $('#nuErr').textContent = m || ''; }
  function buttons(back, next, nextLabel){
    const b = $('#nuBack'), n = $('#nuNext');
    b.hidden = !back; st.back = back || null;
    n.hidden = !next; st.next = next || null; n.textContent = nextLabel || 'Next';
    n.disabled = false;
  }
  function busy(text){ const b = $('#nuBusy'); if(!b) return; b.hidden = !text; if(text) $('#nuBusyText').textContent = text; }

  // step: what kind of item (UGC)
  function showKinds(){
    st.step = 'kind'; err('');
    setHead('Make a UGC item', 'Upload a <b>.glb</b> you made. It goes in the Avatar Shop for everyone — you earn 70% of every sale.');
    $('#nuStage').hidden = true;
    $('#nuSide').innerHTML = `<div class="nu-kinds">${Object.keys(KINDS).map(k=> `<button class="nu-kind" data-kind="${k}"><span class="em">${KINDS[k].emoji}</span><b>${esc(KINDS[k].label)}</b><small>${esc(KINDS[k].tip)}</small></button>`).join('')}</div>
      <p class="nu-fine">Only upload things you made or are allowed to share. Items that break the rules get taken down.</p>`;
    st.el.querySelectorAll('[data-kind]').forEach(b=> b.addEventListener('click', ()=>{ st.kind = b.dataset.kind; $('#nuFile').click(); }));
    buttons(null, null);
  }
  // step: pick a file (your own avatar)
  function showPick(){
    st.step = 'pick'; err('');
    setHead('Upload your 3D avatar', 'Pick a <b>.glb</b> model (up to ' + U.LIMIT_MB.avatar + ' MB). Next you\'ll show where its joints are so it can walk and emote.');
    $('#nuStage').hidden = true;
    $('#nuSide').innerHTML = `<button class="nu-btn go big" id="nuPick">📦 Choose .glb file</button>`;
    $('#nuPick').addEventListener('click', ()=> $('#nuFile').click());
    buttons(null, null);
  }

  async function useFile(file){
    if(!st) return;
    err('');
    const limit = (st.mode === 'ugc' ? U.LIMIT_MB.ugc : U.LIMIT_MB.avatar) * 1024 * 1024;
    if(!/\.glb$/i.test(file.name || '')){ err('Only .glb files are supported — export it as glTF Binary (.glb).'); return; }
    if(file.size > limit){ err('That file is over ' + (limit / 1048576) + ' MB.'); return; }
    st.file = file;
    $('#nuStage').hidden = false;
    ensureStage();
    sizeStage();
    $('#nuSide').innerHTML = '';
    setHead('Opening…', esc(file.name));
    busy('Opening your model…');
    let gltf;
    try{ gltf = await loadGlbFromBuffer(await file.arrayBuffer()); }
    catch(e){ busy(''); err('Couldn\'t open that file — is it a working .glb?'); if(st.mode === 'ugc') showKinds(); else showPick(); return; }
    if(!st) return;
    busy('');
    st.src = gltf.scene;
    if(st.kind === 'body') setupJoints();
    else setupFit();
  }

  // ---- the 3D stage
  function ensureStage(){
    if(st.renderer) return;
    const canvas = $('#nuCanvas');
    const R = st.renderer = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:true, preserveDrawingBuffer:true });
    R.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    if(R.outputEncoding !== undefined && typeof THREE.sRGBEncoding !== 'undefined' && typeof App !== 'undefined' && App.renderer) R.outputEncoding = App.renderer.outputEncoding;
    const sc = st.scene = new THREE.Scene();
    sc.add(new THREE.HemisphereLight(0xffffff, 0x50586a, 1.05));
    const sun = new THREE.DirectionalLight(0xffffff, 0.8); sun.position.set(2, 5, 6); sc.add(sun);
    st.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 50);
    st.persp = new THREE.PerspectiveCamera(32, 1, 0.05, 60);
    st.markGroup = new THREE.Group(); sc.add(st.markGroup);
    st.onResize = ()=> sizeStage(); window.addEventListener('resize', st.onResize);
    canvas.addEventListener('pointerdown', onStageClick);
    sizeStage();
    const loop = ()=>{ if(!st) return; st.raf = requestAnimationFrame(loop); frame(); };
    loop();
  }
  function sizeStage(){
    if(!st || !st.renderer) return;
    const stage = $('#nuStage'); const w = Math.max(50, stage.clientWidth), h = Math.max(50, stage.clientHeight);
    st.renderer.setSize(w, h, false);
    st.aspect = w / h;
    st.persp.aspect = st.aspect; st.persp.updateProjectionMatrix();
    frameOrtho();
  }
  function frameOrtho(){
    if(!st) return;
    const box = st.box;
    const vh = 2.5, vw = Math.max(vh * st.aspect, box ? (box.max.x - box.min.x) * 1.15 : 0);
    const h2 = Math.max(vh, vw / st.aspect) / 2, w2 = h2 * st.aspect;
    Object.assign(st.ortho, { left:-w2, right:w2, top:h2, bottom:-h2 });
    st.ortho.position.set(0, H/2, 10); st.ortho.lookAt(0, H/2, 0); st.ortho.updateProjectionMatrix();
  }
  // the model, turned to face you, at avatar height, feet on the floor, in the middle
  function showModel(){
    if(!st.display){
      st.turnG = new THREE.Group(); st.turnG.add(st.src);
      st.display = new THREE.Group(); st.display.add(st.turnG);
      st.scene.add(st.display);
    }
    st.turnG.rotation.y = st.turn * Math.PI / 2;
    const d = st.display;
    d.scale.setScalar(1); d.position.set(0, 0, 0); d.updateMatrixWorld(true);
    let b = new THREE.Box3().setFromObject(d);
    const h = Math.max(1e-4, b.max.y - b.min.y);
    d.scale.setScalar(H / h); d.updateMatrixWorld(true);
    b = new THREE.Box3().setFromObject(d);
    d.position.set(-(b.min.x + b.max.x)/2, -b.min.y, -(b.min.z + b.max.z)/2); d.updateMatrixWorld(true);
    st.box = new THREE.Box3().setFromObject(d);
    frameOrtho();
  }

  // ---- joints (bodies)
  function setupJoints(){
    st.step = 'joints'; st.view = 'mark';
    st.jointed = hasJoints(st.src);
    showModel();
    if(!st.jointed){ st.marks = guessMarks(st.display, st.box); st.active = 0; }
    drawJointsSide();
    refreshMarks();
    const isUgc = st.mode === 'ugc';
    buttons(isUgc ? ()=>{ resetStage(); showKinds(); } : ()=>{ resetStage(); showPick(); },
      isUgc ? ()=> goDetails() : ()=> uploadAvatar(), isUgc ? 'Next' : 'Upload');
    if(st.jointed) startTest();
  }
  function drawJointsSide(){
    if(st.jointed){
      setHead('Joints: all set ✅', 'This model already has joints (Head, LeftArm, RightArm, LeftLeg, RightLeg), so it will walk and emote as it is.');
      $('#nuSide').innerHTML = `<div class="nu-tools"><button class="nu-btn" id="nuTest">${st.view === 'test' ? '⏸ Stop test' : '▶ Test it'}</button></div>
        <p class="nu-fine">The test plays walking, waving and jumping on the exact file that will be uploaded.</p>`;
      $('#nuTest').addEventListener('click', ()=>{ if(st.view === 'test') stopTest(); else startTest(); drawJointsSide(); });
      return;
    }
    setHead('Where are the joints?', 'Tap the model to show each joint. The dots are guesses — fix any that are off, then <b>Test it</b>.');
    const rows = MARKS.map((m, i)=> `<button class="nu-mark${i === st.active && st.view === 'mark' ? ' on' : ''}" data-i="${i}"><i style="background:${m.color}"></i><span><b>${m.label}</b><small>${m.note}</small></span></button>`).join('');
    $('#nuSide').innerHTML = `<div class="nu-marks">${rows}</div>
      <div class="nu-tools">
        <button class="nu-btn" id="nuTurn" title="Turn it until its face looks at you">↻ Turn</button>
        <button class="nu-btn" id="nuAuto">✨ Guess again</button>
        <label class="nu-check"><input type="checkbox" id="nuParts"${st.showParts ? ' checked' : ''}> Color the parts</label>
        <button class="nu-btn go" id="nuTest">${st.view === 'test' ? '✏️ Back to joints' : '▶ Test it'}</button>
      </div>
      <p class="nu-fine">The model should face you (its face toward you). Its right side is on your left.</p>`;
    st.el.querySelectorAll('[data-i]').forEach(b=> b.addEventListener('click', ()=>{ st.active = +b.dataset.i; if(st.view === 'test') stopTest(); drawJointsSide(); }));
    $('#nuTurn').addEventListener('click', ()=>{ if(st.view === 'test') stopTest(); st.turn = (st.turn + 1) % 4; showModel(); st.marks = guessMarks(st.display, st.box); st.active = 0; refreshMarks(); drawJointsSide(); });
    $('#nuAuto').addEventListener('click', ()=>{ if(st.view === 'test') stopTest(); st.marks = guessMarks(st.display, st.box); st.active = 0; refreshMarks(); drawJointsSide(); });
    $('#nuParts').addEventListener('change', (e)=>{ st.showParts = e.target.checked; if(st.view === 'test') stopTest(); refreshMarks(); drawJointsSide(); });
    $('#nuTest').addEventListener('click', ()=>{ if(st.view === 'test') stopTest(); else startTest(); drawJointsSide(); });
  }
  function onStageClick(e){
    if(!st || st.step !== 'joints' || st.jointed || st.view !== 'mark') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, st.ortho);
    const m = MARKS[st.active];
    st.marks[m.k] = { x: rc.ray.origin.x, y: rc.ray.origin.y };
    st.active = (st.active + 1) % MARKS.length;
    refreshMarks(); drawJointsSide();
  }
  // the dots, and the colored parts when asked
  function refreshMarks(){
    const g = st.markGroup;
    while(g.children.length){ const c = g.children.pop(); if(c.geometry) c.geometry.dispose(); }
    if(st.cut){ st.scene.remove(st.cut); disposeTree(st.cut); st.cut = null; }
    if(st.view !== 'mark' || !st.marks || st.jointed){ if(st.display) st.display.visible = st.view === 'mark'; return; }
    const zf = st.box ? st.box.max.z + 0.1 : 1;
    MARKS.forEach((m, i)=>{
      const p = st.marks[m.k];
      const dot = new THREE.Mesh(new THREE.SphereGeometry(i === st.active ? 0.055 : 0.042, 16, 12), new THREE.MeshBasicMaterial({ color: m.color, depthTest:false }));
      dot.position.set(p.x, p.y, zf); dot.renderOrder = 999; g.add(dot);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.075, 24), new THREE.MeshBasicMaterial({ color: i === st.active ? 0xffffff : 0x111111, depthTest:false }));
      ring.position.set(p.x, p.y, zf); ring.renderOrder = 998; g.add(ring);
    });
    if(st.showParts){
      st.cut = cutIntoParts(st.display, st.marks, true).root;
      st.scene.add(st.cut);
      st.display.visible = false;
    } else st.display.visible = true;
  }

  // "Test it": the real file it will upload, worn by an avatar walking, waving and jumping
  async function startTest(){
    if(!st) return;
    st.view = 'test';
    refreshMarks();
    busy('Building the joints…');
    try{
      const blob = await jointedBlob();
      if(!st) return;
      if(st.testRig){ st.scene.remove(st.testRig.group); disposeTree(st.testRig.group); st.testRig = null; }
      const url = URL.createObjectURL(blob); st.urls.push(url);
      const rig = buildAvatar({ skin:'#cfd4da', shirt:'#868e96', pants:'#495057', accessories:[] });
      st.scene.add(rig.group);
      attachUploadedAvatar(rig, url);
      st.testRig = rig; st.testStart = performance.now();
      if(st.display) st.display.visible = false;
    }catch(e){ err(e.message || 'Couldn\'t build it'); st.view = 'mark'; refreshMarks(); }
    busy('');
    if(st && st.step === 'joints') drawJointsSide();
  }
  function stopTest(){
    st.view = 'mark';
    if(st.testRig){ st.scene.remove(st.testRig.group); disposeTree(st.testRig.group); st.testRig = null; }
    refreshMarks();
  }
  // the file to upload: the original when it already has joints, else cut into jointed parts
  async function jointedBlob(){
    if(st.jointed) return st.file;
    const key = JSON.stringify([st.marks, st.turn]);
    if(st.lastBlob && st.lastKey === key) return st.lastBlob;
    const wasVisible = st.display.visible; st.display.visible = true;
    const { root } = cutIntoParts(st.display, st.marks, false);
    st.display.visible = wasVisible;
    const blob = await exportGlb(root);
    disposeTree(root);
    st.lastBlob = blob; st.lastKey = key;
    return blob;
  }
  function resetStage(){
    if(st.testRig){ st.scene.remove(st.testRig.group); st.testRig = null; }
    if(st.fitRig){ st.scene.remove(st.fitRig.group); st.fitRig = null; }
    if(st.cut){ st.scene.remove(st.cut); st.cut = null; }
    if(st.display){ st.scene.remove(st.display); st.display = null; }
    while(st.markGroup.children.length) st.markGroup.children.pop();
    st.src = null; st.marks = null; st.turn = 0; st.view = 'mark'; st.jointed = false; st.lastBlob = null; st.fit = null;
    $('#nuStage').hidden = true;
  }

  // ---- fit (accessories)
  function setupFit(){
    st.step = 'fit';
    const k = KINDS[st.kind];
    st.item = { scene: st.src, unit: unitOf(st.src) };
    st.fit = st.fit || fitDefaults(st.kind, st.item.unit.size);
    const rig = buildAvatar({ skin: Profile.skin, shirt: Profile.shirt, pants: Profile.pants, accessories:[] });
    st.scene.add(rig.group);
    st.fitRig = rig;
    st.fitItem = placed(st.item, st.fit);
    (k.on === 'torso' ? rig.torso : rig.headPivot).add(st.fitItem);
    st.fitView = st.kind === 'back' ? 2 : 0;
    st.view = 'fit';
    drawFitSide();
    buttons(()=>{ resetStage(); showKinds(); }, ()=> goDetails(), 'Next');
  }
  const SLIDERS = [
    { k:'s',  label:'Size',            min:0.05, max:2.5, step:0.01 },
    { k:'y',  label:'Up / down',       min:-1.2, max:1.2, step:0.005 },
    { k:'z',  label:'Forward / back',  min:-1.2, max:1.2, step:0.005 },
    { k:'x',  label:'Left / right',    min:-1,   max:1,   step:0.005 },
    { k:'ry', label:'Turn',            min:-Math.PI, max:Math.PI, step:Math.PI/36 },
  ];
  function drawFitSide(){
    setHead('Where does it go?', `It's a <b>${esc(KINDS[st.kind].label.toLowerCase())}</b> — move it until it sits right on the avatar.`);
    $('#nuSide').innerHTML = `<div class="nu-seg">${Object.keys(KINDS).filter(k=> k !== 'body').map(k=> `<button class="nu-btn${k === st.kind ? ' on' : ''}" data-kind="${k}">${KINDS[k].emoji} ${esc(KINDS[k].label)}</button>`).join('')}</div>
      ${SLIDERS.map(s=> `<label class="nu-range"><span>${s.label}</span><input type="range" data-k="${s.k}" min="${s.min}" max="${s.max}" step="${s.step}" value="${st.fit[s.k]}"></label>`).join('')}
      <div class="nu-seg"><button class="nu-btn" data-view="0">Front</button><button class="nu-btn" data-view="1">Side</button><button class="nu-btn" data-view="2">Back</button><button class="nu-btn" id="nuFitReset">Reset</button></div>`;
    st.el.querySelectorAll('input[type=range]').forEach(inp=> inp.addEventListener('input', ()=>{ st.fit[inp.dataset.k] = +inp.value; applyFit(st.fitItem, st.fit); }));
    st.el.querySelectorAll('[data-view]').forEach(b=> b.addEventListener('click', ()=>{ st.fitView = +b.dataset.view; }));
    st.el.querySelectorAll('.nu-seg [data-kind]').forEach(b=> b.addEventListener('click', ()=>{
      st.kind = b.dataset.kind; st.fit = fitDefaults(st.kind, st.item.unit.size);
      if(st.fitItem && st.fitItem.parent) st.fitItem.parent.remove(st.fitItem);
      st.fitItem = placed(st.item, st.fit);
      (KINDS[st.kind].on === 'torso' ? st.fitRig.torso : st.fitRig.headPivot).add(st.fitItem);
      st.fitView = st.kind === 'back' ? 2 : 0;
      drawFitSide();
    }));
    $('#nuFitReset').addEventListener('click', ()=>{ st.fit = fitDefaults(st.kind, st.item.unit.size); applyFit(st.fitItem, st.fit); drawFitSide(); });
  }

  // ---- name + price (UGC)
  function goDetails(){
    err('');
    const prevStep = st.step;
    st.step = 'details';
    if(prevStep === 'joints' && st.view !== 'test') startTest();
    const k = KINDS[st.kind];
    setHead('Name and price', `${k.emoji} ${esc(k.label)} · it goes in the Avatar Shop right away.`);
    const guess = (st.file && st.file.name || '').replace(/\.glb$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 40);
    $('#nuSide').innerHTML = `<label class="nu-field"><span>Name</span><input id="nuName" maxlength="40" value="${esc(st.name || guess)}" placeholder="Cool Hat"></label>
      <label class="nu-field"><span>Price in tokens (0 = free)</span><input id="nuPrice" type="number" min="0" max="10000" step="1" value="${st.price != null ? st.price : 50}"></label>
      <p class="nu-fine">You get <b>70%</b> of every sale. You can change the price or take it off sale later in <b>Create</b>.</p>
      <p class="nu-fine">Only upload things you made or are allowed to share. Items that break the rules get taken down.</p>`;
    buttons(()=>{ st.name = $('#nuName').value; st.price = +$('#nuPrice').value; if(st.kind === 'body'){ st.step = 'joints'; stopTest(); drawJointsSide(); buttons(()=>{ resetStage(); showKinds(); }, ()=> goDetails(), 'Next'); } else { st.step = 'fit'; st.view = 'fit'; drawFitSide(); buttons(()=>{ resetStage(); showKinds(); }, ()=> goDetails(), 'Next'); } },
      ()=> publish(), 'Publish');
  }

  // a picture of the item for the shop (transparent background, 256×256)
  function snapshot(){
    const R = st.renderer, size = R.getSize(new THREE.Vector2());
    const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 60);
    const hide = [st.markGroup];
    hide.forEach(o=> o.visible = false);
    let restore = ()=>{};
    if(st.kind === 'body'){
      const shown = st.testRig && st.testRig.uploadedAvatarMesh ? st.testRig.group : st.display;
      const others = [st.display, st.testRig && st.testRig.group, st.cut].filter(o=> o && o !== shown);
      const vis = others.map(o=> o.visible); others.forEach(o=> o.visible = false);
      const sv = shown.visible; shown.visible = true;
      if(st.testRig){ animateAvatar(st.testRig, 0.3, { speedFactor:0 }); st.testRig.group.rotation.y = 0.35; }
      const b = new THREE.Box3().setFromObject(shown), c = b.getCenter(new V3()), hgt = b.max.y - b.min.y;
      cam.position.set(c.x + hgt*0.55, c.y + hgt*0.12, c.z + hgt*1.9); cam.lookAt(c);
      restore = ()=>{ others.forEach((o, i)=> o.visible = vis[i]); shown.visible = sv; };
    } else {
      const rig = st.fitRig; rig.group.rotation.y = st.kind === 'back' ? Math.PI * 0.8 : 0.35;
      animateAvatar(rig, 0.3, { speedFactor:0 });
      const r = R_(), headY = r.legH + r.torsoH + r.headS/2;
      if(st.kind === 'back'){ cam.position.set(0.6, 1.5, 3.2); cam.lookAt(0, 1.25, 0); }
      else { cam.position.set(0.45, headY + 0.3, 2.1); cam.lookAt(0, headY + (st.kind === 'hat' ? 0.05 : -0.05), 0); }
    }
    R.setSize(256, 256, false);
    R.setClearColor(0x000000, 0);
    R.render(st.scene, cam);
    const url = R.domElement.toDataURL('image/png');
    restore(); hide.forEach(o=> o.visible = true);
    R.setSize(size.x, size.y, false);
    return url;
  }
  const dataUrlBlob = (u)=> fetch(u).then(r=> r.blob());

  async function publish(){
    err('');
    const name = ($('#nuName').value || '').trim(), price = Number($('#nuPrice').value);
    if(!name){ err('Give it a name.'); return; }
    if(!Number.isInteger(price) || price < 0 || price > 10000){ err('Prices are whole numbers from 0 to 10000.'); return; }
    st.name = name; st.price = price;
    $('#nuNext').disabled = true;
    busy(st.kind === 'body' ? 'Building the joints…' : 'Getting it ready…');
    try{
      const model = st.kind === 'body' ? await jointedBlob() : st.file;
      if(model.size > U.LIMIT_MB.ugc * 1048576) throw new Error('After setup it\'s over ' + U.LIMIT_MB.ugc + ' MB — try smaller textures.');
      const thumb = await dataUrlBlob(snapshot());
      busy('Publishing…');
      const form = new FormData();
      form.append('kind', st.kind); form.append('name', name); form.append('price', String(price));
      if(st.fit) form.append('fit', JSON.stringify(st.fit));
      form.append('model', model, 'item.glb'); form.append('thumb', thumb, 'thumb.png');
      const data = await apiFetch('/api/ugc', { method:'POST', body: form });
      Session.user = data.user;
      if(typeof refreshAccountUI === 'function') refreshAccountUI();
      await U.load(true);
      const done = st.onDone, item = data.item;
      close();
      toast('🎉 Published! "' + item.name + '" is in the Avatar Shop');
      if(done) done(item);
      if(window.NeoHome && NeoHome.refreshShop) NeoHome.refreshShop();
    }catch(e){
      busy(''); if(st){ $('#nuNext').disabled = false; err(e.message || 'Publishing failed — try again.'); }
    }
  }

  async function uploadAvatar(){
    err('');
    $('#nuNext').disabled = true;
    busy(st.jointed ? 'Uploading…' : 'Building the joints…');
    try{
      const model = await jointedBlob();
      if(model.size > U.LIMIT_MB.avatar * 1048576) throw new Error('After setup it\'s over ' + U.LIMIT_MB.avatar + ' MB — try smaller textures.');
      busy('Uploading…');
      const form = new FormData(); form.append('model', model, 'avatar.glb');
      const data = await apiFetch('/api/avatar', { method:'POST', body: form });
      Session.user = data.user;
      if(typeof refreshAccountUI === 'function') refreshAccountUI();
      trySetPersonalSkin('uploaded');
      if(typeof onProfileVisualChange === 'function') onProfileVisualChange();
      const done = st.onDone;
      close();
      toast('📦 Uploaded — you\'re wearing it now!');
      if(done) done();
    }catch(e){
      busy(''); if(st){ $('#nuNext').disabled = false; err(e.message || 'Upload failed — try again.'); }
    }
  }

  // ---- every frame
  function frame(){
    if(!st || !st.renderer || $('#nuStage').hidden) return;
    const R = st.renderer;
    R.setClearColor(0x15171c, 1);
    const t = (performance.now() - st.t0) / 1000;
    let cam = st.ortho;
    if(st.view === 'test' && st.testRig){
      const tt = (performance.now() - st.testStart) / 1000, c = tt % 6.5;
      const rig = st.testRig;
      rig.group.rotation.y = 0.45 * Math.sin(tt * 0.35);
      if(c < 2.6) animateAvatar(rig, tt, { speedFactor:1 });
      else if(c < 4.2) animateAvatar(rig, tt, { speedFactor:0, emote:{ type:'wave', startedAt: tt - (c - 2.6) } });
      else if(c < 5.2) animateAvatar(rig, tt, { speedFactor:0, jumping:true, falling: c > 4.7 });
      else animateAvatar(rig, tt, { speedFactor:0 });
      st.persp.position.set(1.4, 1.55, 4.4); st.persp.lookAt(0, 1.0, 0);
      cam = st.persp;
    } else if(st.view === 'fit' && st.fitRig){
      animateAvatar(st.fitRig, t, { speedFactor:0 });
      const want = [0.35, Math.PI/2, Math.PI - 0.35][st.fitView || 0];
      st.fitRig.group.rotation.y += (want - st.fitRig.group.rotation.y) * 0.15;
      const r = R_();
      if(st.kind === 'back'){ st.persp.position.set(0, 1.45, 3.6); st.persp.lookAt(0, 1.25, 0); }
      else { const hy = r.legH + r.torsoH + r.headS/2; st.persp.position.set(0, hy + 0.3, 3.2); st.persp.lookAt(0, hy + 0.08, 0); }
      cam = st.persp;
    }
    const hint = $('#nuHint');
    if(hint) hint.textContent = st.step === 'joints' && !st.jointed && st.view === 'mark' ? 'Tap to place: ' + MARKS[st.active].label : '';
    R.render(st.scene, cam);
  }
})();
