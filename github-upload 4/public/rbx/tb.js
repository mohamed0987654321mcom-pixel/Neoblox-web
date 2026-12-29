// rbx/tb.js — Thunder Battle: a battle royale in the style of the big build-and-shoot games,
// played as YOUR Neoblox avatar (your uploaded model, skin or box avatar) against 23 bots.
//
//  - Lobby (the scene is in tb-lobby.js): tabs PLAY · SHOP · LOCKER · PASSES · QUESTS · CAREER, the
//    mode card + PLAY, your party on the pads beside you, XP, levels and daily quests
//  - ULTIMATE ROYALE's start: a live event in the lobby and then in the game (tb-event.js)
//  - The Thunder Bus flies over the island: jump, skydive, the glider opens by itself
//  - Land, open chests, pick up floor loot: Assault Rifle, SMG, Pistol, Pump Shotgun, Sniper,
//    Rocket Launcher in Common / Uncommon / Rare / Epic / Legendary, ammo, Bandages, Med Kits,
//    Small and Big Shields; 100 health + 100 shield
//  - Pickaxe trees, rocks, cars and houses for wood, brick and metal; BUILD walls, floors, ramps
//    and roofs on the grid (they build up over time, can be shot down)
//  - The storm closes in over six phases; last one standing wins
//  - Third-person over-the-shoulder camera or FIRST PERSON (T), aim down sights, sniper scope, reload, bloom, headshots,
//    fall damage, damage numbers, kill feed, minimap + full map, results, spectating
// Keys: WASD move · Space jump · Shift walk · mouse aim · left click fire/use/place · right click
// aim (in build mode: change material) · R reload · E open/pick up · 1 pickaxe · 2-6 slots ·
// wheel cycle · Q build (Q wall, X floor, C ramp, V roof, also F1-F4) · T first/third person ·
// M map · Esc pause.
// THUNDER BATTLEGROUNDS (an endless war on a 9,000 km world, any number of players) is tb-bg.js: it uses this file's
// player, weapons, building and HUD; `M.bg` marks the few places where it does something of its own.
// Phones: joystick, drag to look, on-screen buttons. VR (Meta Quest browser): tb-vr.js, tb-vr-reload.js.
'use strict';
(function(){
  const TB = window.NeoTB = window.NeoTB || {};
  const W = TB.World, B = TB.Build, I = TB.Items;
  const C = W.CELL, L = W.LEVEL;
  const TAU = Math.PI * 2;
  const clamp = (v, a, b)=> v < a ? a : v > b ? b : v;
  const lerp = (a, b, t)=> a + (b - a) * t;
  const angDiff = (a, b)=>{ let d = a - b; while(d > Math.PI) d -= TAU; while(d < -Math.PI) d += TAU; return d; };
  const $ = (q, r)=> (r || document).querySelector(q);
  const $$ = (q, r)=> Array.from((r || document).querySelectorAll(q));
  const esc = (t)=> String(t == null ? '' : t).replace(/[&<>"']/g, c=>({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const V3 = THREE.Vector3;
  const GRAV = 26, JUMP = 9.4, RUN = 7.4, WALK = 4.4, USE_SPEED = 3.0, RAD = 0.42, HEIGHT = 2.06, STEP = 0.7;
  const BOTS = 23, BUS_Y = 150, BUS_SPEED = 30, PIECE_COST = 10, MAT_MAX = 999;
  // ULTIMATE: everyone falls in a purple meteor that bursts open this high above the ground
  const MET_Y = 330, MET_BURST = 46, MET_SPEED = 30;
  // THUNDER+: a pass bought once with tokens (the server keeps it on your account)
  const PLUS_PRICE = 100000, PLUS_REWARD = 20000;
  const fmtN = (n)=> Math.round(n).toLocaleString('en-US');
  const acct = ()=> (typeof Session !== 'undefined' && Session.user) || null;
  const plusOwned = ()=>{ const u = acct(); return !!(u && Array.isArray(u.inventory) && u.inventory.includes('thunder_plus')); };
  // not in play yet: on the bus, waiting for their meteor, or inside one
  const offPlay = (ch)=> ch.state === 'pod' || ch.state === 'bus' || ch.state === 'wait' || ch.state === 'meteor';
  const BOT_NAMES = ['PixelPanda', 'NeoNinja', 'BlockBuster99', 'ZapQueen', 'CubeCrusher', 'Thunderling', 'SkyBuilder', 'RampRusher', 'LootLlama', 'BoltBoy', 'NovaStrike', 'TurboTaco',
    'GlitchGamer', 'CrispyCube', 'StormChaser', 'MintMango', 'VoxelViper', 'ShieldSlurp', 'PogoPrime', 'EpicEmu', 'LagLord', 'ChestHunter', 'WallWizard', 'DuneDasher', 'Sneaky_Sam', 'BananaBlast'];
  // storm phases: shown at `show`, shrinks from `start` over `dur` seconds to radius r; damage per second outside
  // the storm over the whole world: the first circle takes in most of it, then it closes on one country
  const PHASES = [
    { show: 60,  start: 110, dur: 80, r: 520, dmg: 1 },
    { show: 220, start: 270, dur: 65, r: 260, dmg: 1 },
    { show: 360, start: 400, dur: 50, r: 130, dmg: 2 },
    { show: 470, start: 500, dur: 40, r: 60,  dmg: 4 },
    { show: 560, start: 580, dur: 30, r: 24,  dmg: 7 },
    { show: 630, start: 645, dur: 25, r: 8,   dmg: 9 },
    { show: 680, start: 690, dur: 25, r: 0,   dmg: 11 },
  ];
  const R0 = 1060;

  let S = null;
  TB.active = ()=> !!S;
  TB._s = ()=> S;
  const inVR = ()=> TB.VR && TB.VR.active() ? TB.VR : null;   // (tb-vr.js, while you're wearing the headset)
  const ls = { get(k, d){ try{ const v = localStorage.getItem(k); return v == null ? d : v; }catch(e){ return d; } }, set(k, v){ try{ localStorage.setItem(k, v); }catch(e){} } };

  // ------------------------------------------------------------------ UI
  function buildUI(){
    const el = document.createElement('div');
    el.className = 'tb'; el.id = 'tbRoot';
    el.innerHTML = `
      <canvas id="tbCanvas"></canvas>
      <div class="tb-lobby" id="tbLobby">
        <div class="tl-top">
          <button class="tl-back" id="tbExit" title="Back to Neoblox" aria-label="Back to Neoblox">‹</button>
          <kbd class="tl-key">Q</kbd>
          <nav class="tl-tabs" id="tbTabs"><button data-tab="play">PLAY</button><button data-tab="shop">SHOP</button><button data-tab="locker">LOCKER</button><button data-tab="passes">PASSES<i class="dot"></i></button><button data-tab="quests">QUESTS<i class="dot"></i></button><button data-tab="career">CAREER</button></nav>
          <kbd class="tl-key">E</kbd>
          <span class="tl-coins" id="tbCoins"></span>
          <span class="tl-grow"></span>
          <button class="tb-admintag" id="tbAdminTag" hidden title="Admin: live events" aria-label="Admin">🛡️<span> ADMIN</span></button>
          <button class="tl-partybtn" id="tbMusicBtn" title="Lobby music" aria-label="Lobby music"></button>
          <button class="tl-partybtn" id="tbPartyBtn" title="Party">👥<b id="tbPartyN"></b></button>
          <button class="tl-me" id="tbMeChip" title="Locker"><i id="tbMeAv"></i><span class="on"></span></button>
        </div>
        <div class="tl-play" id="tbPlayPage">
          <button class="tl-news" id="tbNews"></button>
          <div class="tl-name" id="tbNameTag"><span class="lv" id="tbNameLv"></span><b id="tbMe"></b><span class="cr" id="tbNameCr" hidden>👑</span></div>
          <div class="tl-clock" id="tbClock"></div>
          <div class="tl-slots" id="tbSlots"></div>
          <div class="tl-mode">
            <button class="tb-royale" id="tbRoyale" hidden></button>
            <div class="tl-card">
              <div class="tb-tag"></div>
              <button class="tl-opts" id="tbOpts"><span class="ic">⚙</span><b id="tbOptsT"></b><span class="ch">▾</span></button>
              <button class="tb-play" id="tbPlay">PLAY</button>
            </div>
            <div class="tb-pmsg" id="tbPMsg" hidden></div>
            <button class="tb-vrbtn tb-vronly" id="tbVrBtn" hidden>🥽 PLAY IN VR</button>
            <div class="tb-onmsg" id="tbOnMsg" hidden></div>
          </div>
          <div class="tl-br">
            <button class="tl-qcard" id="tbQCard"></button>
            <button class="tl-lv" id="tbLvRing"></button>
          </div>
        </div>
        <div class="tl-page" data-page="shop" hidden><div class="tl-in">
          <h1>SHOP</h1><p class="tl-lead">Spend your Neoblox tokens on Thunder Battle extras.</p>
          <div class="tl-shop"><div class="tb-plus" id="tbPlus"></div>
            <div class="tl-shopside"><div class="tl-tile"><b>🪙 YOUR TOKENS</b><span id="tbShopTok"></span><small>Earn tokens all over Neoblox — and Thunder+ pays more for every win.</small></div>
            <div class="tl-tile"><b>🏆 WIN REWARDS</b><small>With Thunder+, every win pays 🪙 +${fmtN(PLUS_REWARD)} (up to 20 wins a day, matches of at least 3 minutes). The server checks each win before it pays.</small></div></div></div>
        </div></div>
        <div class="tl-page side" data-page="locker" hidden><div class="tl-in">
          <h1>LOCKER</h1><p class="tl-lead">You play Thunder Battle as your Neoblox avatar.</p>
          <div class="tl-sec">LOBBY EMOTE <small>press <kbd>B</kbd> in the lobby</small></div>
          <div class="tl-emotes" id="tbEmotes"></div>
          <div class="tl-sec">OUTFIT</div>
          <button class="tl-wide" id="tbOutfit">👕 Change your outfit, skin or avatar</button>
          <p class="tl-note">Drag your character to turn it round.</p>
        </div></div>
        <div class="tl-page" data-page="passes" hidden><div class="tl-in">
          <h1>PASSES</h1><p class="tl-lead">Win an Ultimate match to earn an Ultimate Royale pass.</p>
          <div class="tl-passes" id="tbPasses"></div>
        </div></div>
        <div class="tl-page" data-page="quests" hidden><div class="tl-in">
          <h1>DAILY QUESTS</h1><p class="tl-lead" id="tbQReset"></p>
          <div class="tl-lvbar" id="tbLvBar"></div>
          <div class="tl-quests" id="tbQuests"></div>
        </div></div>
        <div class="tl-page" data-page="career" hidden><div class="tl-in">
          <h1>CAREER</h1>
          <div class="tl-career" id="tbCareer"></div>
          <div class="tb-world" id="tbWorld"></div>
          <div class="tl-sec">CONTROLS</div>
          <div class="tb-help">
            <div><b>WASD</b> move · <b>Space</b> jump · <b>Shift</b> walk</div>
            <div><b>T</b> first / third person (👁 on a phone)</div>
            <div><b>Click</b> shoot / place · <b>Right click</b> aim</div>
            <div><b>R</b> reload · <b>E</b> open / pick up · <b>M</b> map · <b>Tab</b> players</div>
            <div><b>Q</b> build · <b>Q X C V</b> wall floor ramp roof</div>
            <div><b>1</b> pickaxe · <b>2–6</b> items · <b>Esc</b> menu</div>
            <div><b>Landing</b>: hold <b>W</b> or <b>Shift</b> to come down faster · in deep water, <b>Space</b> rides a wave back to land</div>
          </div>
        </div></div>
        <div class="tl-hints" id="tbHints"><button data-h="play"><kbd>Enter</kbd>Play</button><button data-h="emote"><kbd>B</kbd>Emote</button><button data-h="party"><kbd>P</kbd>Party</button><button data-h="back"><kbd>Esc</kbd>Back</button></div>
        <div class="tl-toast" id="tbToast" hidden></div>
        <div class="tl-flash" id="tbFlash"></div>
        <div class="tl-royale" id="tbRoyaleBox" hidden><div class="in">
          <small>☄️ LIVE EVENT</small><h2>ULTIMATE ROYALE</h2>
          <p>A meteor just hit the lobby — and out at sea, the island is splitting apart. Be there for it!</p>
          <div class="row"><button class="tb-play" data-ry="join">☄️ JOIN THE EVENT</button><button class="tb-btn ghost" data-ry="stay">Stay here</button></div>
        </div></div>
        <div class="tl-pop" id="tbAdminPop" hidden><div class="tl-popin" id="tbAdminIn"></div></div>
        <div class="tl-pop" id="tbModePop" hidden><div class="tl-popin">
          <div class="hd"><b>CHOOSE A MODE</b><button class="x" data-x aria-label="Close">✕</button></div>
          <label class="tb-ult tb-bgm"><input type="checkbox" id="tbBgm"><span class="sw"><i></i></span><span class="tx"><b>⚡ THUNDER BATTLEGROUNDS</b><small>Endless war · a world bigger than Asia · any number of players · drop in, drop out</small></span></label>
          <div class="tb-seg tb-mode tl-modes" id="tbModeSel"><button data-m="solo"><i>👤</i><b>SOLO</b><small>You + 23 bots</small></button><button data-m="online"><i>🌐</i><b>ONLINE</b><small>Real players (+ bots if you like)</small></button></div>
          <div class="tb-sub"></div>
          <label class="tb-ult tb-duo"><input type="checkbox" id="tbDuo"><span class="sw"><i></i></span><span class="tx"><b>📱 THE iPHONE DUO EVENT</b><small>Fight on a giant iPhone Duo in space · win and it sucks you in</small></span></label>
          <label class="tb-ult"><input type="checkbox" id="tbUlt"><span class="sw"><i></i></span><span class="tx"><b>THUNDER BATTLE ULTIMATE</b><small>Drop in by purple meteor · ultra-realistic island</small></span></label>
          <div class="tb-seg tb-botlv" id="tbBotLv"><span>BOTS</span><button data-b="none" class="onlyon">🚫 None</button><button data-b="easy">😴 Easy</button><button data-b="normal">🙂 Normal</button><button data-b="hard">😤 Hard</button><button data-b="insane">💀 Insane</button></div>
          <div class="tb-gfx tb-view"><span>View</span><button data-view="third">Third person</button><button data-view="first">First person</button></div>
          <div class="tb-gfx"><span>Graphics</span><button data-gfx="high">High</button><button data-gfx="low">Fast</button></div>
          <button class="tb-play small" data-x>DONE</button>
        </div></div>
        <div class="tl-pop" id="tbPartyPop" hidden><div class="tl-popin" id="tbPartyIn"></div></div>
      </div>
      <div class="tb-wait" id="tbWait" hidden></div>
      <div class="tb-loading" id="tbLoading" hidden><div class="tb-spin"></div><div id="tbLoadingText">Finding a match…</div></div>
      <div class="tb-hud" id="tbHud" hidden>
        <div class="tb-tr">
          <canvas class="tb-mini" id="tbMini" width="220" height="220"></canvas>
          <div class="tb-stats"><span class="st"><i>⏱</i><b id="tbStorm">0:00</b></span><span class="st"><i>👤</i><b id="tbAlive">24</b></span><span class="st"><i>🎯</i><b id="tbKills">0</b></span><button class="st who" id="tbWho" hidden title="Who's in this match (Tab)"><i>👥</i><b id="tbWhoN"></b></button></div>
        </div>
        <div class="tb-mates" id="tbMates" hidden></div>
        <div class="tb-land" id="tbLand" hidden></div>
        <div class="tb-roster" id="tbRoster" hidden></div>
        <div class="tb-stormmsg" id="tbStormMsg"></div>
        <div class="tb-pluschip" id="tbPlusChip" hidden></div>
        <div class="tb-ultchip" id="tbUltChip" hidden></div>
        <button class="tb-adminchip" id="tbAdminChip" hidden aria-label="Admin tools">🛡️<span> ADMIN <small>P</small></span></button>
        <div class="tb-feed" id="tbFeed"></div>
        <div class="tb-cross" id="tbCross"><i></i><i></i><i></i><i></i><b></b></div>
        <div class="tb-hit" id="tbHit"></div>
        <svg class="tb-ring" id="tbRing" viewBox="0 0 60 60"><circle cx="30" cy="30" r="24"/><circle class="p" id="tbRingP" cx="30" cy="30" r="24"/></svg>
        <div class="tb-msg" id="tbMsg"></div>
        <div class="tb-prompt" id="tbPrompt" hidden></div>
        <div class="tb-use" id="tbUse" hidden><div class="t" id="tbUseT"></div><div class="bar"><b id="tbUseB"></b></div></div>
        <div class="tb-bus" id="tbBus" hidden></div>
        <div class="tb-bl">
          <div class="tb-bar sh"><span class="ic">🛡</span><div class="b"><b id="tbShB"></b></div><span class="n" id="tbShN">0</span></div>
          <div class="tb-bar hp"><span class="ic">✚</span><div class="b"><b id="tbHpB"></b></div><span class="n" id="tbHpN">100</span></div>
        </div>
        <div class="tb-br">
          <div class="tb-wname" id="tbWName"></div>
          <div class="tb-ammo" id="tbAmmo"></div>
          <div class="tb-hotbar" id="tbHotbar"></div>
        </div>
        <div class="tb-mats" id="tbMats"></div>
        <div class="tb-buildbar" id="tbBuildBar" hidden></div>
        <div class="tb-dmgs" id="tbDmgs"></div>
        <div class="tb-scope" id="tbScope" hidden></div>
        <div class="tb-stormfx" id="tbStormFx"></div>
        <div class="tb-hurt" id="tbHurt"></div>
        <div class="tb-spec" id="tbSpec" hidden></div>
        <div class="tb-touch" id="tbTouch" hidden>
          <div class="tb-stick" id="tbStick"><b></b></div>
          <button class="tb-tb fire" data-t="fire">🔥</button>
          <button class="tb-tb aim" data-t="aim">◎</button>
          <button class="tb-tb jump" data-t="jump">⤒</button>
          <button class="tb-tb build" data-t="build">🧱</button>
          <button class="tb-tb down" data-t="down" hidden aria-label="Fly down">⤓</button>
          <button class="tb-tb reload" data-t="reload">↻</button>
          <button class="tb-tb use" data-t="use">E</button>
          <button class="tb-tb map" data-t="map">🗺</button>
          <button class="tb-tb view" data-t="view" aria-label="First or third person">👁</button>
          <button class="tb-tb pause" data-t="pause">❚❚</button>
        </div>
      </div>
      <div class="tb-map" id="tbMap" hidden><canvas id="tbMapC" width="900" height="900"></canvas><div class="tb-maphint">M / tap to close</div></div>
      <div class="tb-pause" id="tbPause" hidden><div class="tb-panel"><h2>MENU</h2><div class="tb-pmode" id="tbPMode"></div><div class="tb-pwho" id="tbPWho"></div>
        <button data-a="resume">Resume</button>
        <label>Look sensitivity <input type="range" id="tbSens" min="2" max="40"></label>
        <label>Volume <input type="range" id="tbVol" min="0" max="100"></label>
        <button data-a="view">👁 View: Third person</button>
        <button data-a="gfx">Graphics: High</button>
        <button data-a="vr" class="tb-vronly" hidden>🥽 Play in VR</button>
        <button data-a="aa" class="plusonly">⚡ Auto aim: On</button>
        <button data-a="as" class="plusonly">⚡ Auto shoot: On</button>
        <button data-a="tel" class="bgonly" hidden>📡 Telemetry: Off</button>
        <button data-a="admin" class="adminonly" hidden>🛡️ Admin tools</button>
        <button data-a="leave">Leave match</button></div></div>
      <div class="tb-admin" id="tbAdmin" hidden></div>
      <div class="tb-results" id="tbResults" hidden></div>`;
    document.body.appendChild(el);
    return el;
  }

  // new here? (your first five matches: Easy bots unless you pick, and Normal ones go easier on you)
  const ROOKIE_MATCHES = 5;
  function isRookie(){ try{ return PG().stats().matches < ROOKIE_MATCHES; }catch(e){ return false; } }

  // ------------------------------------------------------------------ open / close
  TB.open = function(opts){
    if(S) return;
    opts = opts || {};
    W.init();
    const el = buildUI();
    const canvas = $('#tbCanvas', el);
    const touch = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
    const gfx = ls.get('tb_gfx', touch ? 'low' : 'high');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: (!touch && gfx === 'high') || !!(TB.VR && TB.VR.supported()), powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, gfx === 'high' ? 1.5 : 1));
    // same colour handling as the rest of Neoblox, so avatars and colours look the way they're picked
    renderer.outputEncoding = THREE.LinearEncoding;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = gfx === 'high'; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    S = {
      el, canvas, renderer, touch, gfx, mode: 'lobby', t: 0, keys: {}, mouse: { l: false, r: false }, tin: { mx: 0, mz: 0, fire: false, aim: false },
      sens: +ls.get('tb_sens', '12'), vol: +ls.get('tb_vol', '80'), onClose: opts.onClose || null, from: opts.from || 'home',
      bgm: ls.get('tb_bgm', '0') === '1' && !!TB.BG, ult: ls.get('tb_ult', '0') === '1', duo: ls.get('tb_duo', '0') === '1',
      fp: ls.get('tb_fp', '0') === '1', fpK: 0, music: ls.get('tb_music', '1') === '1', rosterOn: false, mine: null,
      autoAim: ls.get('tb_aa', '1') === '1', autoShoot: ls.get('tb_as', '1') === '1',
      online: ls.get('tb_online', '0') === '1', botLevel: ls.get('tb_bots', '') || (isRookie() ? 'easy' : 'normal'), netBots: ls.get('tb_bots_online', 'none'), net: null,
    };
    // (solo always has bots; online can be real players only — that's the default there)
    if(!TB.Bots.LEVELS[S.botLevel]) S.botLevel = 'normal';
    if(S.netBots !== 'none' && !TB.Bots.LEVELS[S.netBots]) S.netBots = 'none';
    if(!TB._netHooked && typeof netOn === 'function'){ TB._netHooked = true; netOn('tb', (msg)=> onNetMsg(msg)); netOn('bin', (b)=>{ if(TB.BG) TB.BG.onBin(b); }); }
    document.body.classList.add('tb-on');
    try{ if(document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); }catch(e){}   // (a chat box underneath would keep eating your keys)
    el.classList.toggle('touch', touch);
    try{ if(document.pointerLockElement) document.exitPointerLock(); }catch(e){}
    resize(); window.addEventListener('resize', resize);
    installInput();
    Audio.init(); Audio.resume();
    wireLobby();
    enterLobby();
    if(TB.VR) TB.VR.buttons();
    S.last = performance.now();
    const loop = ()=>{ if(!S) return; S.raf = requestAnimationFrame(loop); if(!inVR()) frame(); };   // (in VR the headset asks for the frames)
    S.raf = requestAnimationFrame(loop);
    if(opts.quick) startMatch(opts.quick);
  };
  // ---- /ultimate in the Neoblox chat (also /ultamite, /ult… — any spelling that starts with "ult"):
  // ULTIMATE ROYALE's cutscene whenever you want it.
  //   /ultimate        → opens Thunder Battle and plays it: the orb bursts, meteors, one hits the lobby,
  //                      then JOIN (the island splits in the game) or STAY
  //   /ultimate game   → straight to the in-game part (the island splitting)
  //   /ultimate start [seconds] · /ultimate skip · /ultimate reset → (admin) the live event for everyone
  // Admins can play it any time; everyone else can once the live event has happened (before that it
  // tells them when it starts, so the surprise isn't spoiled).
  TB.command = function(raw){
    const words = String(raw || '').trim().split(/\s+/).slice(1).map(w=> w.toLowerCase());
    const a = words[0] || '', admin = isAdmin(), R = royaleNow();
    const say = (txt)=>{ if(S) toast(txt); else if(typeof showToast === 'function') showToast(txt); };
    const online = typeof Net !== 'undefined' && Net.connected;
    if(a === 'help' || a === '?'){ say('☄️ /ultimate — play the Ultimate Royale cutscene · /ultimate game — just the island splitting' + (admin ? ' · /ultimate start [seconds] · skip · reset — for everyone' : '')); return true; }
    // admin: the live event for everyone
    if(a === 'start' || a === 'skip' || a === 'reset' || /^\d+$/.test(a)){
      if(!admin){ say('🔒 Only admins can start Ultimate Royale for everyone'); return true; }
      if(!online){ say('⚠️ Not connected to the server — /ultimate on its own still plays it just for you'); return true; }
      if(a === 'skip' || a === 'reset'){ netSend({ t: 'royale_admin', action: a }); say(a === 'skip' ? 'Skipped to after' : 'Reset: the old island is back'); return true; }
      const secs = Math.max(5, Math.min(7 * 86400, +(a === 'start' ? (words[1] || 15) : a) || 15));
      netSend({ t: 'royale_admin', action: 'schedule', seconds: secs });
      if(!S) TB.open({ from: 'lobby' });
      say('☄️ Ultimate Royale starts for everyone in ' + fmtLeft(secs));
      return true;
    }
    // you: play it now
    const game = a === 'game' || a === 'join' || a === 'split';
    if(!admin && R.state !== 'done' && R.state !== 'live'){
      say(R.state === 'countdown' ? '☄️ Ultimate Royale starts in ' + fmtLeft(R.left) + ' — be in the Thunder Battle lobby!' : "☄️ Ultimate Royale hasn't happened yet — watch the Thunder Battle lobby!");
      return true;
    }
    if(!TB.Event){ say("Couldn't load the Ultimate Royale cutscene"); return true; }
    if(!S) TB.open({ from: 'lobby' });
    if(S.mode !== 'lobby'){ toast('Leave your match first, then type /ultimate'); return true; }
    if(R.state === 'live' && !S.royaleLocal){ toast('☄️ Ultimate Royale is happening right now — watch!'); return true; }
    if(game || (!admin && R.state === 'done')){ startEvent(); return true; }
    // the whole thing, just for you (the same as the admin panel's preview)
    S.royaleLocal = { t: -3 }; S.royaleChose = null; closePop(); setTab('play');
    toast('☄️ ULTIMATE ROYALE — look at the sky!');
    return true;
  };
  TB.close = function(){
    if(!S) return;
    if(TB.VR) TB.VR.close();
    cancelAnimationFrame(S.raf);
    netLeave();
    window.removeEventListener('resize', resize);
    removeInput();
    window.removeEventListener('pointermove', S.onDrag); window.removeEventListener('pointerup', S.onDragEnd);
    document.body.classList.remove('tb-outfit'); clearTimeout(S.toastT);
    Audio.stop();
    if(S.ev){ S.ev.dispose(); S.ev = null; }
    disposeMatch(); disposeLobby();
    if(S.post) S.post.dispose();
    if(S.envTex) S.envTex.dispose();
    S.renderer.dispose();
    try{ S.renderer.forceContextLoss(); }catch(e){}
    S.el.remove();
    document.body.classList.remove('tb-on');
    try{ if(document.pointerLockElement) document.exitPointerLock(); }catch(e){}
    const cb = S.onClose; S = null;
    if(cb) try{ cb(); }catch(e){}
  };
  function resize(){
    if(!S) return;
    const w = window.innerWidth, h = window.innerHeight;
    if(!S.renderer.xr.isPresenting) S.renderer.setSize(w, h, false);   // (the headset has its own size)
    S.canvas.style.width = w + 'px'; S.canvas.style.height = h + 'px';
    [S.camera, S.lobby && S.lobby.camera, S.ev && S.ev.camera].forEach(c=>{ if(c){ c.aspect = w / h; c.updateProjectionMatrix(); } });
    if(S.post){ const pr = S.renderer.getPixelRatio(); S.post.setSize(w * pr, h * pr); }
  }
  // (pics: the pictures on it too, when a match ends; one that's shared goes back up by itself the next time it's drawn)
  function disposeTree(o, pics){ o.traverse(n=>{ if(n.geometry) n.geometry.dispose(); if(n.material) (Array.isArray(n.material) ? n.material : [n.material]).forEach(m=>{ if(pics){ for(const k in m) if(m[k] && m[k].isTexture) m[k].dispose(); if(m.uniforms) for(const k in m.uniforms){ const t = m.uniforms[k] && m.uniforms[k].value; if(t && t.isTexture) t.dispose(); } } m.dispose(); }); }); }

  // ------------------------------------------------------------------ avatars
  const randOf = (r, a)=> a[(r() * a.length) | 0];
  function botProfile(r){
    const skins = typeof SKIN_TONES !== 'undefined' ? SKIN_TONES : ['#f0c08a', '#c68642', '#8d5524', '#ffdbac'];
    const shirts = typeof OUTFIT_COLORS !== 'undefined' ? OUTFIT_COLORS : ['#e74c3c', '#3498db', '#2ecc71', '#f1c40f', '#9b59b6'];
    const pants = typeof TRIM_COLORS !== 'undefined' ? TRIM_COLORS : ['#2c3e50', '#34495e', '#7f8c8d'];
    const acc = typeof ACCESSORY_BUILDERS !== 'undefined' ? Object.keys(ACCESSORY_BUILDERS) : [];
    return { skin: randOf(r, skins), shirt: randOf(r, shirts), pants: randOf(r, pants), accessories: acc.length && r() < 0.55 ? [randOf(r, acc)] : [] };
  }
  function makeRig(isBot, r){
    const rig = buildAvatar(isBot ? botProfile(r) : myAvatarProfile());
    if(!isBot) applyEquippedSkin(rig);
    rig.group.rotation.order = 'YXZ';
    return rig;
  }
  // where the hand that holds things is (the arm on the character's right: the rig's -x side)
  const _m4 = new THREE.Matrix4(), _bx = new THREE.Box3(), _v = new V3(), _v2 = new V3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const _UP = new V3(0, 1, 0), _fogC = new THREE.Color();
  // Which arm holds things: the one on the character's right (the rig's -x side). The box avatar
  // and uploaded models drive their -x arm from rig.leftArm; named skins drive theirs from
  // rig.rightArm — so look where each arm really is.
  function arms(rig){
    const pv = rig.customSkinPivots || null;
    if(rig._tbArms && rig._tbArms.pv === pv) return rig._tbArms;
    const visOf = (drv)=> pv ? (drv === rig.leftArm ? pv.leftArm : pv.rightArm) || drv : drv;
    rig.group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(rig.group.matrixWorld).invert();
    const xOf = (o)=>{ const v = new V3(); o.getWorldPosition(v); return v.applyMatrix4(inv).x; };
    const a = { drv: rig.leftArm, vis: visOf(rig.leftArm) }, b = { drv: rig.rightArm, vis: visOf(rig.rightArm) };
    const gunIsA = xOf(a.vis) <= xOf(b.vis);
    const g = gunIsA ? a : b, o = gunIsA ? b : a;
    return (rig._tbArms = { pv, gun: g.drv, gunVis: g.vis, sup: o.drv, supVis: o.vis });
  }
  function gunArm(rig){ return arms(rig).gunVis; }
  // A skin model may be turned inside the rig (many face the other way), so a pose given in rig
  // space (arm straight forward…) has to be turned into each joint's own space — and each driver
  // goes to the joint on its own side.
  const _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _er = new THREE.Euler();
  function legs(rig){
    const pv = rig.customSkinPivots;
    if(rig._tbLegs && rig._tbLegs.pv === pv) return rig._tbLegs;
    rig.group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(rig.group.matrixWorld).invert();
    const xOf = (o)=>{ const v = new V3(); o.getWorldPosition(v); return v.applyMatrix4(inv).x; };
    const lowFirst = xOf(pv.leftLeg) <= xOf(pv.rightLeg);
    const lo = lowFirst ? pv.leftLeg : pv.rightLeg, hi = lowFirst ? pv.rightLeg : pv.leftLeg;
    const lDrvLow = xOf(rig.leftLeg) <= xOf(rig.rightLeg);
    return (rig._tbLegs = { pv, pairs: [[lDrvLow ? rig.leftLeg : rig.rightLeg, lo], [lDrvLow ? rig.rightLeg : rig.leftLeg, hi]] });
  }
  function skinPose(rig){
    const pv = rig.customSkinPivots, sm = rig.customSkinMesh;
    if(!pv || !sm || !pv.leftArm || !pv.rightArm) return;
    _q3.copy(sm.quaternion); _qi.copy(_q3).invert();
    const A = arms(rig);
    const pairs = [[A.gun, A.gunVis], [A.sup, A.supVis], [rig.headPivot, pv.head]];
    if(pv.leftLeg && pv.rightLeg) pairs.push(...legs(rig).pairs);
    for(const [drv, vis] of pairs){
      if(!drv || !vis || vis === drv) continue;
      _q2.setFromEuler(drv.rotation);
      vis.quaternion.copy(_qi).multiply(_q2).multiply(_q3);
      const r = vis.userData.nbRest; if(r){ _er.set(0, r.y, r.z); vis.quaternion.multiply(_q2.setFromEuler(_er)); }
    }
  }
  function handWorld(rig, out){
    const arm = gunArm(rig);
    if(!arm) return out.copy(rig.group.position);
    if(arm.userData.tbHand === undefined){
      arm.updateWorldMatrix(true, true);
      _m4.copy(arm.matrixWorld).invert(); _bx.makeEmpty();
      arm.traverse(o=>{ if(o.isMesh && o.geometry){ if(!o.geometry.boundingBox) o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(_m4, o.matrixWorld)); _bx.union(b); } });
      arm.userData.tbHand = _bx.isEmpty() ? new V3(0, -0.7, 0) : new V3((_bx.min.x + _bx.max.x) / 2, _bx.min.y + (_bx.max.y - _bx.min.y) * 0.08, (_bx.min.z + _bx.max.z) / 2);
    }
    arm.updateWorldMatrix(true, false);
    return out.copy(arm.userData.tbHand).applyMatrix4(arm.matrixWorld);
  }
  function makeGlider(){
    const g = new THREE.Group();
    const shape = new THREE.Shape(); shape.moveTo(0, 1.6); shape.lineTo(2.3, -0.6); shape.lineTo(0, -0.1); shape.lineTo(-2.3, -0.6); shape.closePath();
    const geo = new THREE.ShapeGeometry(shape); geo.rotateX(-Math.PI / 2);
    const top = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xc8ff4d, side: THREE.DoubleSide }));
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.06, 1.8), new THREE.MeshLambertMaterial({ color: 0x7b3fd0 })); stripe.position.set(0, 0.03, -0.45);
    const tips = [-1, 1].map(s=>{ const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.35), new THREE.MeshLambertMaterial({ color: 0x29c4e6 })); m.position.set(s * 2.05, 0.02, 0.5); return m; });
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.3, 6), new THREE.MeshLambertMaterial({ color: 0x333333 })); bar.position.set(0, -0.62, 0.1);
    g.add(top, stripe, ...tips, bar);
    g.position.set(0, 3.05, 0.05);
    g.traverse(o=>{ if(o.isMesh) o.castShadow = true; });
    return g;
  }
  function makeBus(){
    const g = new THREE.Group();
    const lam = (c, e)=> new THREE.MeshLambertMaterial({ color: c, emissive: e || 0 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.2, 9), lam(0x2f8fe8)); body.position.y = 0.4;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.45, 0.55, 9.05), lam(0xc8ff4d)); stripe.position.y = -0.4;
    const win = new THREE.Mesh(new THREE.BoxGeometry(3.46, 0.9, 7.6), lam(0x1a2a3a, 0x0a1622)); win.position.set(0, 1.0, -0.2);
    const front = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.2, 0.1), lam(0x1a2a3a)); front.position.set(0, 1.0, 4.52);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.4, 8), lam(0xeeeeee)); roof.position.y = 2.2;
    g.add(body, stripe, win, front, roof);
    const wg = new THREE.CylinderGeometry(0.62, 0.62, 0.5, 14); wg.rotateZ(Math.PI / 2);
    [[1.6, 3], [-1.6, 3], [1.6, -3], [-1.6, -3]].forEach(([x, z])=>{ const w = new THREE.Mesh(wg, lam(0x1b1b1b)); w.position.set(x, -1.2, z); g.add(w); });
    // thrusters with flames
    const flameM = new THREE.SpriteMaterial({ map: I.glowTex(), color: 0x66d9ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    [-1.2, 1.2].forEach((x)=>{
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.65, 1.6, 12), lam(0x555b66)); t.rotation.x = Math.PI / 2; t.position.set(x, -0.2, -5.0); g.add(t);
      const f = new THREE.Sprite(flameM); f.scale.set(2.6, 2.6, 1); f.position.set(x, -0.2, -6.2); g.add(f); (g.userData.flames = g.userData.flames || []).push(f);
    });
    // a lightning-bolt flag on the roof
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6), lam(0x333333)); pole.position.set(0, 3.4, -3.2); g.add(pole);
    const bolt = new THREE.Shape(); bolt.moveTo(0, 0); bolt.lineTo(0.9, 0); bolt.lineTo(0.4, -0.55); bolt.lineTo(1.1, -0.55); bolt.lineTo(-0.1, -1.4); bolt.lineTo(0.3, -0.7); bolt.lineTo(-0.3, -0.7); bolt.closePath();
    const flag = new THREE.Mesh(new THREE.ShapeGeometry(bolt), new THREE.MeshLambertMaterial({ color: 0xffd23f, emissive: 0x664400, side: THREE.DoubleSide })); flag.position.set(0.05, 4.4, -3.2); flag.rotation.y = Math.PI / 2; g.add(flag);
    g.traverse(o=>{ if(o.isMesh) o.castShadow = true; });
    return g;
  }

  // ------------------------------------------------------------------ lobby: the menu (PLAY · SHOP · LOCKER · PASSES · QUESTS · CAREER)
  const TABS = ['play', 'shop', 'locker', 'passes', 'quests', 'career'];
  const EMOTES = [['wave', '👋', 'Wave'], ['dance', '💃', 'Dance'], ['cheer', '🙌', 'Cheer'], ['spin', '🌀', 'Spin']];
  const PG = ()=> TB.Progress;
  function wireLobby(){
    const el = S.el;
    S.tab = 'play'; S.newsI = 0; S.newsT = 0; S.emoteKind = ls.get('tb_emote', 'dance'); if(!EMOTES.some(e=> e[0] === S.emoteKind)) S.emoteKind = 'dance';
    $('#tbExit', el).addEventListener('click', ()=> TB.close());
    $('#tbPlay', el).addEventListener('click', ()=> playNow());
    $$('#tbTabs [data-tab]', el).forEach(b=> b.addEventListener('click', ()=>{ Audio.resume(); Audio.ui(); setTab(b.dataset.tab); }));
    $$('#tbBotLv [data-b]', el).forEach(b=> b.addEventListener('click', ()=>{
      const v = b.dataset.b;
      if(S.online){ S.netBots = v; ls.set('tb_bots_online', v); }
      else if(v !== 'none'){ S.botLevel = v; ls.set('tb_bots', v); }
      Audio.resume(); Audio.ui(); refreshLobby();
    }));
    $$('#tbModeSel [data-m]', el).forEach(b=> b.addEventListener('click', ()=>{ S.online = b.dataset.m === 'online'; ls.set('tb_online', S.online ? '1' : '0'); Audio.resume(); Audio.ui(); $('#tbOnMsg', S.el).hidden = true; refreshLobby(); }));
    $('#tbUlt', el).addEventListener('change', (e)=> setUlt(!!e.target.checked));
    $('#tbBgm', el).addEventListener('change', (e)=> setBgm(!!e.target.checked));
    $('#tbDuo', el).addEventListener('change', (e)=> setDuo(!!e.target.checked));
    $('#tbRoyale', el).addEventListener('click', ()=>{ if(!royalePasses().length) return; Audio.resume(); Audio.ui(); continueRun(); });
    $$('[data-view]', el).forEach(b=> b.addEventListener('click', ()=>{ Audio.resume(); Audio.ui(); setView(b.dataset.view === 'first'); }));
    $$('[data-gfx]', el).forEach(b=> b.addEventListener('click', ()=>{ ls.set('tb_gfx', b.dataset.gfx); S.gfx = b.dataset.gfx; refreshLobby(); applyGfx(); }));
    $('#tbVrBtn', el).addEventListener('click', ()=>{ TB.VR.enter(); Audio.resume(); });
    $('#tbOpts', el).addEventListener('click', ()=>{ Audio.resume(); Audio.ui(); openPop('mode'); });
    $$('.tl-pop', el).forEach(p=> p.addEventListener('click', (e)=>{ if(e.target === p || e.target.closest('[data-x]')) closePop(); }));
    $('#tbMusicBtn', el).addEventListener('click', ()=>{ S.music = !S.music; ls.set('tb_music', S.music ? '1' : '0'); Audio.resume(); Audio.lobby(S.music); renderMusic(); });
    renderMusic();
    $('#tbWho', el).addEventListener('pointerdown', (e)=>{ e.stopPropagation(); e.preventDefault(); showRoster(!S.rosterOn); });
    $('#tbRoster', el).addEventListener('pointerdown', (e)=>{ e.stopPropagation(); showRoster(false); });
    $('#tbPartyBtn', el).addEventListener('click', ()=>{ Audio.resume(); Audio.ui(); openPop('party'); });
    $('#tbMeChip', el).addEventListener('click', ()=>{ Audio.resume(); Audio.ui(); setTab('locker'); });
    $('#tbLvRing', el).addEventListener('click', ()=>{ Audio.resume(); Audio.ui(); setTab('career'); });
    $('#tbQCard', el).addEventListener('click', ()=>{ Audio.resume(); Audio.ui(); setTab('quests'); });
    $('#tbNews', el).addEventListener('click', ()=>{ Audio.resume(); Audio.ui(); newsAction(); });
    $('#tbOutfit', el).addEventListener('click', ()=> openOutfit());
    $('#tbAdminTag', el).addEventListener('click', ()=>{ Audio.resume(); Audio.ui(); openPop('admin'); });
    $$('#tbRoyaleBox [data-ry]', el).forEach(b=> b.addEventListener('click', ()=>{ Audio.resume(); Audio.ui(); $('#tbRoyaleBox', S.el).hidden = true; if(b.dataset.ry === 'join') startEvent(); else toast('☄️ Watch the island out at sea…'); }));
    S.royaleCb = { hit: ()=> lobbyHit(), choose: ()=> royaleChoice(), sound: (k, v)=> royaleSound(k, v), say: (t)=>{ if($('#tbRoyaleBox', S.el).hidden) toast(esc(t)); } };
    $('#tbSlots', el).addEventListener('click', (e)=>{ if(e.target.closest('[data-slot]')){ Audio.resume(); Audio.ui(); openPop('party'); } });
    $$('#tbHints [data-h]', el).forEach(b=> b.addEventListener('click', ()=> hint(b.dataset.h)));
    // drag your character round (on the scene, not on the menu)
    let drag = null;
    S.canvas.addEventListener('pointerdown', (e)=>{ if(S.mode === 'lobby' && (S.tab === 'play' || S.tab === 'locker')) drag = { x: e.clientX, id: e.pointerId }; });
    window.addEventListener('pointermove', S.onDrag = (e)=>{ if(drag && S && S.lobby && e.pointerId === drag.id){ S.lobby.spin(e.clientX - drag.x); drag.x = e.clientX; } });
    window.addEventListener('pointerup', S.onDragEnd = ()=>{ drag = null; });
    $$('#tbPause [data-a]', el).forEach(b=> b.addEventListener('click', ()=> pauseAction(b.dataset.a)));
    $('#tbAdminChip', el).addEventListener('click', (e)=>{ e.stopPropagation(); toggleAdmin(true); });
    const sens = $('#tbSens', el), vol = $('#tbVol', el);
    sens.value = S.sens; vol.value = S.vol;
    sens.addEventListener('input', ()=>{ S.sens = +sens.value; ls.set('tb_sens', S.sens); });
    vol.addEventListener('input', ()=>{ S.vol = +vol.value; ls.set('tb_vol', S.vol); Audio.volume(); });
    $('#tbMap', el).addEventListener('click', ()=> toggleMap(false));
    // your party (the Neoblox party): who's on the pads next to you; invites
    if(!TB._partyHooked && typeof netOn === 'function'){
      TB._partyHooked = true;
      netOn('party', ()=>{ if(S && S.mode === 'lobby') refreshLobby(); });
      netOn('royale', ()=> onRoyale());
      // (invites, codes and being called into a match: rbx/party.js, the same everywhere in Neoblox)
      if(window.NeoParty) NeoParty.onChange(()=>{ if(S && S.mode === 'lobby') refreshLobby(); });
    }
  }
  function applyGfx(){
    S.renderer.shadowMap.enabled = S.gfx === 'high';
    S.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, S.gfx === 'high' ? 1.5 : 1));
    resize();
    if(S.sun){ S.sun.castShadow = S.gfx === 'high'; }
    S.scene && S.scene.traverse(o=>{ if(o.material) o.material.needsUpdate = true; });
    S.lobby && S.lobby.scene.traverse(o=>{ if(o.material) o.material.needsUpdate = true; });
  }
  // ---- playing with your party: it always goes online, together, and the leader says when
  const partyN = ()=>{ const p = myParty(); return p ? p.members.length : 0; };
  const inParty = ()=> partyN() > 1;
  const iLead = ()=>{ const p = myParty(); return !p || p.leader === myNetId(); };
  const leadName = ()=>{ const p = myParty(), m = p && p.members.find(m=> m.id === p.leader); return (m && m.name) || 'the leader'; };
  const goesOnline = ()=> !!S.online || inParty();
  const pickedBots = ()=> S.online ? S.netBots : S.botLevel;
  const pickedMode = ()=> S.duo && TB.Duo ? 'duo' : S.ult ? 'ult' : 'classic';
  const MODE_NAME = { duo: '📱 iPhone Duo · Ultimate', ult: '☄️ Ultimate', classic: '⚡ Classic', bg: '⚡ Battlegrounds' };
  const botsName = (b)=> b === 'none' ? 'No bots' : (TB.Bots.LEVELS[b] || TB.Bots.LEVELS.normal).name + ' bots';
  function soloMatch(){ if(S.duo && TB.Duo) launchThen(()=> startMatch({ duo: true })); else startMatch({}); }
  function playNow(){
    Audio.resume(); Audio.ui(); closePop(); if(S.launch) return;
    if(S.bgm && TB.BG){ if(inParty() && iLead()) netSendNow({ t: 'tb_party_bg' }); startBG(); return; }
    if(inParty() && !iLead()){ const r = !NeoParty.ready(); NeoParty.setReady(r); toast(r ? `✅ Ready! When 👑 <b>${esc(leadName())}</b> presses PLAY, you're in the same match` : 'Not ready'); return; }
    if(goesOnline()) goOnline(); else soloMatch();
  }
  // for rbx/party.js: can you be called into a match right now — and in you go
  TB.partyState = ()=> !S ? null : S.mode === 'lobby' && !S.launch ? 'lobby' : !S.cine && !S.cineNext && (S.mode === 'over' || (S.mode === 'match' && S.M && !S.M.bg && !S.M.me.alive)) ? 'results' : 'busy';
  TB.toast = (html)=> toast(html);
  TB.partyJoin = function(msg){
    if(!S || S.launch) return;
    if(S.mode !== 'lobby'){ netLeave(); enterLobby(); } else if(S.net) netLeave();
    partyGo(msg);
  };
  // (their settings are for that match only: yours are back when you're back in the lobby)
  function ownSettings(){ if(S && S.mine){ Object.assign(S, S.mine); S.mine = null; } }
  function setBgm(on){ S.bgm = !!on && !!TB.BG; ls.set('tb_bgm', S.bgm ? '1' : '0'); Audio.resume(); Audio.ui(); refreshLobby(); }
  // THUNDER BATTLEGROUNDS (tb-bg.js): what it may use of this file
  function startBG(){
    if(!S.renderer.capabilities.isWebGL2){ toast('⚠️ Thunder Battlegrounds needs a newer browser or graphics card (WebGL 2)'); return; }
    $('#tbLobby', S.el).hidden = true; $('#tbResults', S.el).hidden = true; $('#tbLoading', S.el).hidden = false; $('#tbLoadingText', S.el).textContent = 'Joining the war…'; S.mode = 'loading';
    setTimeout(()=>{ if(!S) return; disposeLobby(); TB.BG.start({ S, V3, Audio, makeChar, makeRig, makeGlider, makeFx, remoteRig, addNameTag, addPickup, removePickup, give, message, banner, pushFeed, dmgNumber, hitMarker, hurtFlash, tracer, fireRocket, M_fx, select, setBuild, hotbarDirty, updateHud, resize, botApi, enterLobby, endLaunch, disposeTree, esc, ls, held, curWeapon, fmtN, groundY, renderPlusChip, renderPauseAssist, setPaused, pauseAction, plusOwned, acct, clearDmgs: ()=>{ dmgs.length = 0; }, toast, $: (q)=> $(q, S.el), $$: (q)=> $$(q, S.el), PG }); }, 30);
  }
  function setDuo(on){ S.duo = !!on && !!TB.Duo; ls.set('tb_duo', S.duo ? '1' : '0'); Audio.resume(); Audio.ui(); if(S.duo) TB.Duo.load().catch(()=>{}); refreshLobby(); }
  function setUlt(on){ S.ult = !!on; ls.set('tb_ult', S.ult ? '1' : '0'); Audio.resume(); Audio.ui(); refreshLobby(); }
  function setTab(tab){
    if(!S || TABS.indexOf(tab) < 0) return;
    S.tab = tab;
    $$('#tbTabs [data-tab]', S.el).forEach(b=> b.classList.toggle('on', b.dataset.tab === tab));
    $('#tbPlayPage', S.el).hidden = tab !== 'play';
    $$('.tl-page', S.el).forEach(p=> p.hidden = p.dataset.page !== tab);
    S.el.classList.toggle('tl-paged', tab !== 'play' && tab !== 'locker');
    closePop();
    refreshLobby();
  }
  function renderTab(){
    const t = S.tab;
    if(t === 'shop'){ const u = acct(); $('#tbShopTok', S.el).textContent = u ? (u.unlimited ? '∞ unlimited' : '🪙 ' + fmtN(u.tokens || 0)) : 'Log in to use your tokens'; }
    else if(t === 'locker') renderLocker();
    else if(t === 'passes') renderPasses();
    else if(t === 'quests') renderQuests();
    else if(t === 'career') renderCareer();
  }
  function openPop(which){
    closePop();
    const p = $(which === 'party' ? '#tbPartyPop' : which === 'admin' ? '#tbAdminPop' : '#tbModePop', S.el);
    p.hidden = false; S.pop = which;
    if(which === 'party') renderPartyPop();
    if(which === 'admin') renderAdminPop();
  }
  function closePop(){ if(!S) return; $$('.tl-pop', S.el).forEach(p=> p.hidden = true); S.pop = null; }
  function hint(h){
    Audio.resume(); Audio.ui();
    if(h === 'play') playNow();
    else if(h === 'emote') emote();
    else if(h === 'party') openPop('party');
    else if(h === 'back') back();
  }
  function back(){ if(S.pop) closePop(); else if(S.tab !== 'play') setTab('play'); else TB.close(); }
  // the lobby's own keys: Q / E switch tabs, Enter plays, B emotes, P party, Esc goes back
  function lobbyKey(e){
    if(S.outfit) return;
    const rb = $('#tbRoyaleBox', S.el);
    if(!rb.hidden){ if(e.code === 'Escape') $('[data-ry=stay]', rb).click(); else if(e.code === 'Enter') $('[data-ry=join]', rb).click(); return; }
    if(e.code === 'Escape'){ back(); return; }
    if(S.pop){ if(e.code === 'Enter' && S.pop === 'mode') closePop(); return; }
    const i = TABS.indexOf(S.tab);
    if(e.code === 'KeyQ'){ Audio.ui(); setTab(TABS[(i + TABS.length - 1) % TABS.length]); }
    else if(e.code === 'KeyE'){ Audio.ui(); setTab(TABS[(i + 1) % TABS.length]); }
    else if(e.code === 'Enter' && S.tab === 'play') playNow();
    else if(e.code === 'KeyB') emote();
    else if(e.code === 'KeyP') openPop('party');
  }
  function emote(kind){
    kind = kind || S.emoteKind;
    if(S.emote && S.emote.type === kind && !arguments.length){ S.emote = null; return; }
    S.emote = { type: kind, startedAt: S.lobby ? S.lobby.t : 0 };
  }
  function toast(html, act){
    if(!S) return;
    const el = $('#tbToast', S.el);
    el.innerHTML = `<span>${html}</span>${act ? `<button>${esc(act.label)}</button>` : ''}`;
    el.hidden = false; el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');
    if(act) $('button', el).addEventListener('click', ()=>{ el.hidden = true; act.fn(); });
    clearTimeout(S.toastT); S.toastT = setTimeout(()=>{ if(S) el.hidden = true; }, act ? 9000 : 3500);
  }
  function refreshLobby(){
    if(!S) return;
    const el = S.el, u = acct(), pr = PG().level();
    $$('[data-gfx]', el).forEach(b=> b.classList.toggle('on', b.dataset.gfx === S.gfx));
    renderView();
    $('#tbAdminTag', el).hidden = !isAdmin();
    el.classList.toggle('ult', !!S.ult); el.classList.toggle('duo', !!S.duo); el.classList.toggle('bgm', !!S.bgm);
    // the top bar
    const coins = $('#tbCoins', el); coins.hidden = !u; if(u) coins.innerHTML = `<i>🪙</i>${u.unlimited ? '∞' : fmtN(u.tokens || 0)}`;
    const name = (typeof Profile !== 'undefined' && (Session.user ? Session.user.username : Profile.name)) || 'You';
    $('#tbMe', el).textContent = name;
    $('#tbNameLv', el).textContent = pr.lv;
    const av = typeof myAvatarProfile === 'function' ? myAvatarProfile() : {};
    const meAv = $('#tbMeAv', el); meAv.textContent = (name[0] || '?').toUpperCase(); meAv.style.background = av.shirt || '#4dabf7';
    const party = myParty();
    const inv = window.NeoParty ? NeoParty.invites().length : 0; $('#tbPartyN', el).textContent = inv ? '💌' : party ? party.members.length : ''; $('#tbPartyBtn', el).classList.toggle('inv', inv > 0);
    $('#tbNameCr', el).hidden = !(party && party.members.length > 1 && party.leader === myNetId());
    // passes / quests: a dot when there's something new
    $('#tbTabs [data-tab=passes]', el).classList.toggle('new', royalePasses().length > 0);
    const qs = PG().quests(), qDone = qs.filter(q=> q.done).length;
    $('#tbTabs [data-tab=quests]', el).classList.toggle('new', qDone < qs.length && +ls.get('tb_qseen', '0') !== new Date().getDate());
    // the mode card
    const online = goesOnline(), together = inParty() && !S.bgm, lvNow = pickedBots(), lvName = botsName(lvNow);
    $('.tb-tag', el).innerHTML = S.duo ? '<small>📱 LIMITED-TIME EVENT · ULTIMATE</small>THE iPHONE DUO' : `<small>${S.ult ? '☄️ THUNDER BATTLE ULTIMATE' : '⚡ THUNDER BATTLE'}</small>BATTLE ROYALE`;
    $('#tbOptsT', el).textContent = (together ? 'Party of ' + partyN() : online ? 'Online' : 'Solo') + ', ' + lvName;
    $$('#tbBotLv [data-b]', el).forEach(b=>{ b.classList.toggle('on', b.dataset.b === lvNow); if(b.dataset.b === 'none') b.hidden = !S.online; });
    $$('#tbModeSel [data-m]', el).forEach(b=> { b.classList.toggle('on', (b.dataset.m === 'online') === online); if(b.dataset.m === 'solo'){ b.disabled = together; $('small', b).textContent = together ? 'Not while you\'re in a party' : 'You + 23 bots'; } });
    const rdy = together && !iLead() && NeoParty.ready(), play = together ? iLead() ? 'PLAY TOGETHER' : rdy ? '✓ READY' : 'READY UP' : online ? 'PLAY ONLINE' : 'PLAY';
    $('#tbPlay', el).textContent = play;
    $('#tbPlay', el).classList.toggle('on', online); $('#tbPlay', el).classList.toggle('rdy', rdy);
    // who's coming along, and where they are now
    const pm = $('#tbPMsg', el); pm.hidden = !together;
    if(together){ const ot = party.members.filter(m=> m.id !== myNetId()), st = (m)=> m.tb === 'match' ? 'in a match' : m.ready ? 'ready ✅' : m.world === 'tb' ? 'here' : 'called when you press PLAY'; pm.innerHTML = iLead() ? '👥 ' + ot.slice(0, 3).map(m=> `<b>${esc(m.name)}</b> ${st(m)}`).join(' · ') + (ot.length > 3 ? ` · +${ot.length - 3}` : '') : `👑 <b>${esc(leadName())}</b> starts the match — you're taken along`; }
    $('.tb-sub', el).textContent = online ? (lvNow === 'none' ? 'Real players only · no bots · last one standing wins' : 'Real players + bots up to 24 · last one standing wins') : 'You + 23 bots · last one standing wins';
    $('#tbUlt', el).checked = !!S.ult || !!S.duo; $('#tbUlt', el).disabled = !!S.duo; $('#tbDuo', el).checked = !!S.duo;   // (the iPhone Duo is always Ultimate)
    if(online && typeof Net !== 'undefined' && Net.connected) $('#tbOnMsg', el).hidden = true;
    if(S.duo) $('.tb-sub', el).textContent = 'A giant iPhone Duo in space · ' + $('.tb-sub', el).textContent;
    $('#tbBgm', el).checked = !!S.bgm;
    if(S.bgm){
      $('.tb-tag', el).innerHTML = '<small>⚡ ENDLESS WAR · BIGGER THAN ASIA</small>THUNDER BATTLEGROUNDS';
      $('#tbOptsT', el).textContent = 'Drop in any time'; $('#tbPlay', el).textContent = 'DROP IN'; $('#tbPlay', el).classList.add('on'); $('#tbPlay', el).classList.remove('rdy');
      $('.tb-sub', el).textContent = 'No timer, no rounds, no storm circle, no player limit: pick a front, drop in, and leave whenever you like';
    }
    { const h = $('#tbHints [data-h=play]', el), t = $('#tbPlay', el).textContent; if(h && h.lastChild) h.lastChild.textContent = t[0] + t.slice(1).toLowerCase(); }
    // Ultimate Royale: a winner's pass to crash into a match that's already going, with the winning loot
    const passes = royalePasses(), rb = $('#tbRoyale', el);
    rb.hidden = !passes.length;
    if(passes.length){
      const p = passes[passes.length - 1];
      rb.innerHTML = `<span class="cr">👑</span><span class="tx"><b>CONTINUE RUN · LV ${runLvOf(p)}</b><small>You're an Ultimate: crash into a match in progress with your loot</small></span><span class="loot">${loadoutIcons(p)}</span>`;
    }
    // bottom right: today's quests and your level
    const left = PG().resetIn(), hh = Math.floor(left / 3600000), mm = Math.floor(left / 60000) % 60;
    $('#tbQCard', el).innerHTML = `<b>📜 DAILY QUESTS</b><span><i>${qDone}/${qs.length}</i> done · new in ${hh}h ${mm}m</span>`;
    const frac = pr.into / pr.need, C2 = 2 * Math.PI * 26;
    $('#tbLvRing', el).innerHTML = `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="26"/><circle class="p" cx="32" cy="32" r="26" style="stroke-dasharray:${C2};stroke-dashoffset:${C2 * (1 - frac)}"/></svg><span><small>LVL</small><b>${pr.lv}</b></span>`;
    renderPlus();
    if(S.lobby){ S.lobby.setUlt(S.ult); }
    syncParty();
    renderNews();
    renderTab();
  }
  // ---- the news card (top left): a few things, one after another
  function newsSlides(){
    const a = [], qs = PG().quests(), R = royaleNow();
    if(R.state === 'countdown') a.push({ k: 'event', t: 'ULTIMATE ROYALE', s: 'Live event · starts in ' + fmtLeft(R.left) + ' — be here!', ic: '☄️' });
    if(R.state === 'live') a.push({ k: 'event', t: 'ULTIMATE ROYALE', s: 'Live now — watch the island!', ic: '☄️' });
    if(R.state === 'done') a.push({ k: 'split', t: 'ULTIMATE ROYALE', s: 'Watch the island split again', ic: '☄️' });
    if(TB.Duo) a.push({ k: 'duo', t: S.duo ? '📱 iPHONE DUO EVENT · ON' : '📱 THE iPHONE DUO EVENT', s: S.duo ? 'Press PLAY: blast off to a giant iPhone Duo in space' : 'Fight on a giant iPhone Duo in space — tap to join', ic: '📱' });
    if(TB.BG) a.splice(R.state === 'countdown' || R.state === 'live' ? 1 : 0, 0, { k: 'bgm', t: S.bgm ? '⚡ BATTLEGROUNDS IS ON' : '⚡ NEW: THUNDER BATTLEGROUNDS', s: S.bgm ? 'Press DROP IN: the war never stops' : 'An endless war on a world bigger than Asia — tap to choose it', ic: '⚡' });
    if(royalePasses().length) a.push({ k: 'royale', t: 'YOUR RUN IS PAUSED · LV ' + runLvOf(runPass()), s: 'Continue it: crash into a match in progress with your loot', ic: '👑' });
    a.push({ k: 'world', t: 'WORLD UPDATE ' + W.UPDATE, s: W.COUNTRIES.map(c=> c.flag).join(' ') + ' · ' + W.COUNTRIES.length + ' islands', ic: '' });
    a.push({ k: 'ult', t: S.ult ? 'ULTIMATE IS ON' : 'TRY ULTIMATE', s: S.ult ? 'Meteor drop · ultra-realistic island' : 'Tap to drop in by purple meteor', ic: '☄️' });
    a.push({ k: 'plus', t: plusOwned() ? 'THUNDER+ ACTIVE' : 'THUNDER+', s: 'More Mythic loot · auto aim · 🪙 +' + fmtN(PLUS_REWARD) + ' a win', ic: '⚡' });
    a.push({ k: 'quests', t: 'DAILY QUESTS', s: qs.filter(q=> q.done).length + '/' + qs.length + ' done · new ones at midnight', ic: '📜' });
    return a;
  }
  function mapUrl(){
    if(TB._mapUrl === undefined){ try{ TB._mapUrl = W.mapImage(200).toDataURL('image/jpeg', 0.8); }catch(e){ TB._mapUrl = null; } }
    return TB._mapUrl;
  }
  function renderNews(){
    const sl = newsSlides(); S.newsI = S.newsI % sl.length;
    const n = sl[S.newsI], el = $('#tbNews', S.el);
    const art = n.k === 'world' && mapUrl() ? `<span class="art map" style="background-image:url(${mapUrl()})"></span>` : `<span class="art ${n.k}"><em>${n.ic}</em></span>`;
    el.innerHTML = `${art}<span class="ov"><b>${esc(n.t)}</b><small>${esc(n.s)}</small></span><span class="dots">${sl.map((x, i)=> `<i class="${i === S.newsI ? 'on' : ''}"></i>`).join('')}</span>`;
    el.dataset.k = n.k;
  }
  function newsAction(){
    const k = $('#tbNews', S.el).dataset.k;
    if(k === 'royale') continueRun();
    else if(k === 'split') startEvent();
    else if(k === 'event'){ const R = royaleNow(); toast(R.state === 'live' ? '☄️ Look out across the sea!' : '☄️ Ultimate Royale starts in ' + fmtLeft(R.left) + ' — stay in the lobby to see it'); }
    else if(k === 'world') setTab('career');
    else if(k === 'ult') setUlt(!S.ult);
    else if(k === 'duo') setDuo(!S.duo);
    else if(k === 'bgm') setBgm(!S.bgm);
    else if(k === 'plus') setTab('shop');
    else if(k === 'quests') setTab('quests');
  }
  // ---- the party: the Neoblox party you're in (party members stand on the pads beside you)
  const myNetId = ()=> (typeof Net !== 'undefined' && Net.id) || null;
  function myParty(){ const p = typeof Net !== 'undefined' && Net.party; return p && Array.isArray(p.members) ? p : null; }
  function syncParty(){
    if(!S || !S.lobby) return;
    const p = myParty(), me = myNetId();
    const mates = p ? p.members.filter(m=> m.id !== me).slice(0, 3).map(m=> Object.assign({}, m, { leader: m.id === p.leader })) : [];
    const key = (p ? p.code + ':' + p.members.length + ':' : '') + mates.map(m=> m.id + (m.leader ? '*' : '')).join(',');
    if(key === S.partyKey) return;
    S.partyKey = key;
    S.lobby.setParty(mates);
    $('#tbSlots', S.el).innerHTML = [0, 1, 2].map(i=>{
      const m = mates[i];
      return m ? `<div class="tl-mate" data-i="${i}">${m.leader ? '<span class="cr">👑</span>' : ''}<b>${esc(m.name || 'Player')}</b></div>` : `<button class="tl-plus" data-slot="${i}" data-i="${i}" title="Invite to your party">+</button>`;
    }).join('');
  }
  // (the window itself is rbx/party.js's: the same one as in the 💬 panel)
  function renderPartyPop(){
    const box = $('#tbPartyIn', S.el); if(box.firstChild) return;
    box.innerHTML = `<div class="hd"><b>👥 PARTY</b><button class="x" data-x aria-label="Close">✕</button></div><div id="tbNpBox"></div>`;
    if(window.NeoParty) NeoParty.mount($('#tbNpBox', box), 'tbPartyCode');
  }
  // the party leader pressed PLAY ONLINE: come along (if you're here in the lobby)
  function partyGo(msg){
    if(!S || S.mode !== 'lobby' || S.net) return;
    closePop(); if(!S.mine) S.mine = { online: S.online, ult: S.ult, duo: S.duo, bgm: S.bgm, netBots: S.netBots };
    if(msg.mode === 'bg'){ if(!TB.BG) return; S.bgm = true; refreshLobby(); toast(`Dropping in with <b>${esc(msg.by || 'your party leader')}</b>…`); startBG(); return; }
    S.bgm = false; S.online = true; S.ult = msg.mode === 'ult'; S.duo = msg.mode === 'duo' && !!TB.Duo; S.netBots = TB.Bots.LEVELS[msg.bots] || msg.bots === 'none' ? msg.bots : 'none';
    refreshLobby();
    toast(`Joining <b>${esc(msg.by || 'your party leader')}</b>'s match…`);
    goOnline();
  }
  // ---- ULTIMATE ROYALE's start: the live event (tb-event.js). The server says when (the same moment for
  // everyone); an admin can also preview it just for themselves.
  function royaleNow(){
    const END = TB.Event ? TB.Event.LOBBY.end : 90;
    if(S && S.royaleLocal){ const t = S.royaleLocal.t; return t < 0 ? { state: 'countdown', T: t, left: -t } : t < END ? { state: 'live', T: t } : { state: 'done', T: t }; }
    const r = typeof Net !== 'undefined' && Net.royale;
    if(!r || r.phase === 'idle' || !TB.Event) return { state: 'idle', T: 0 };
    if(r.phase === 'done') return { state: 'done', T: 999 };
    const T = (Date.now() + (r.off || 0) - r.at) / 1000;
    if(T < 0) return { state: 'countdown', T, left: -T };
    return T < END ? { state: 'live', T } : { state: 'done', T };
  }
  function fmtLeft(s){ s = Math.max(0, Math.ceil(s)); const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60, x = s % 60; return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + String(m).padStart(2, '0') + 'm' : m + ':' + String(x).padStart(2, '0'); }
  function onRoyale(){
    if(!S) return;
    const r = Net.royale || {};
    if(r.at !== S.royaleAt){ S.royaleAt = r.at; S.royaleChose = null; }
    if(S.pop === 'admin') renderAdminPop();
    if(S.mode === 'lobby') refreshLobby();
    else royaleMatchNote(true);
  }
  // (in a match when it's on: a note in the feed, once)
  function royaleMatchNote(force){
    if(!S || S.mode !== 'match' || !S.M) return;
    const R = royaleNow(), key = R.state + ':' + (Net.royale ? Net.royale.at : 0);
    if((R.state !== 'live' && R.state !== 'countdown') || (S.royaleNoted === key && !force)) return;
    if(R.state === 'countdown' && R.left > 3600) return;
    S.royaleNoted = key;
    pushFeed(R.state === 'live' ? '☄️ <b>ULTIMATE ROYALE</b> is happening now — head to the lobby!' : '☄️ <b>ULTIMATE ROYALE</b> starts in ' + esc(fmtLeft(R.left)) + ' — be in the lobby!', true);
  }
  function lobbyHit(){
    Audio.meteor(false); Audio.meteorBurst(null, true); Audio.rumble(1, 3);
    S.emote = { type: 'cheer', startedAt: S.lobby ? S.lobby.t : 0 };
    S.royaleHitAt = royaleNow().T;
  }
  function royaleSound(k, v){
    if(k === 'burst') Audio.meteorBurst(null, true);
    else if(k === 'far') Audio.rumble((v || 0.4) * 0.7, 2.6);
    else if(k === 'rumble') Audio.rumble(v || 0.6, 5);
    else if(k === 'incoming') Audio.meteor(true);
  }
  function royaleChoice(){
    if(!S || S.mode !== 'lobby') return;
    const key = S.royaleLocal ? 'local' : (Net.royale ? Net.royale.at : 0);
    if(S.royaleChose === key) return;
    S.royaleChose = key;
    closePop();
    $('#tbRoyaleBox', S.el).hidden = false;
  }
  function renderAdminPop(){
    const box = $('#tbAdminIn', S.el), R = royaleNow(), r = (typeof Net !== 'undefined' && Net.royale) || { phase: 'idle' };
    const now = S.royaleLocal ? 'Previewing it (just you)' : r.phase === 'idle' ? 'Not scheduled — the old island is still in one piece' : R.state === 'countdown' ? 'Starts in <b>' + esc(fmtLeft(R.left)) + '</b> for everyone' : R.state === 'live' ? '<b>Live now</b> for everyone' : 'Done — the new world is here';
    box.innerHTML = `<div class="hd"><b>☄️ ULTIMATE ROYALE · LIVE EVENT</b><button class="x" data-x aria-label="Close">✕</button></div>
      <p class="tl-note">Everyone in the Thunder Battle lobby sees it at the same moment: the orb bursts, meteors hit the island and circle it, one hits the lobby, then each player chooses to join the event (the island splits into the new world) or stay. Afterwards the new world stays.</p>
      <div class="tl-code"><span>NOW</span><b style="font-size:14px;letter-spacing:0">${now}</b></div>
      <div class="tl-sec">START IT FOR EVERYONE</div>
      <div class="tl-admrow"><button class="tb-btn" data-ra="15">In 15 seconds</button><button class="tb-btn" data-ra="300">In 5 minutes</button><button class="tb-btn" data-ra="3600">In 1 hour</button><button class="tb-btn" data-ra="86400">Tomorrow</button></div>
      <div class="tl-admrow"><button class="tb-btn" data-ra="preview">👁️ Preview (just me)</button><button class="tb-btn" data-ra="game">🎬 Play the in-game part</button></div>
      <div class="tl-admrow"><button class="tb-btn ghost" data-ra="skip">Skip to after</button><button class="tb-btn ghost" data-ra="reset">Reset (old island again)</button></div>
      <p class="tl-note">Or type <b>/ultimate</b> in the Neoblox chat to play it any time (<b>/ultimate game</b> for just the island splitting, <b>/ultimate start 60</b> for everyone).</p>
      ${typeof Net !== 'undefined' && Net.connected ? '' : '<p class="tl-note">⚠️ Not connected to the server — only the preview works.</p>'}`;
    $$('[data-ra]', box).forEach(b=> b.addEventListener('click', ()=>{
      Audio.ui(); const a = b.dataset.ra;
      if(a === 'preview'){ S.royaleLocal = { t: -3 }; S.royaleChose = null; closePop(); refreshLobby(); return; }
      if(a === 'game'){ closePop(); startEvent(); return; }
      if(a === 'skip' || a === 'reset') netSend({ t: 'royale_admin', action: a });
      else netSend({ t: 'royale_admin', action: 'schedule', seconds: +a });
      toast(a === 'skip' ? 'Skipped to after' : a === 'reset' ? 'Reset: the old island is back' : '☄️ Scheduled — everyone sees the countdown');
    }));
  }
  // JOIN: the event in the game — then into an Ultimate match on the new world (or back to the lobby)
  function startEvent(){
    if(!S || !TB.Event || (S.mode !== 'lobby')) return;
    closePop(); $('#tbRoyaleBox', S.el).hidden = true;
    Audio.resume(); Audio.meteor(false);
    S.mode = 'loading';
    $('#tbLobby', S.el).hidden = true; $('#tbLoading', S.el).hidden = false; $('#tbLoadingText', S.el).textContent = '☄️ Going to the island…';
    setTimeout(()=>{
      if(!S || S.mode !== 'loading') return;
      try{
        const RL = TB.Real;
        disposeLobby();
        if(S.gfx === 'high' && !S.post) S.post = RL.post(S.renderer);
        if(!S.envTex) S.envTex = RL.envMap(S.renderer);
        S.ev = TB.Event.create({ renderer: S.renderer, el: S.el, post: ()=> S.gfx === 'high' ? S.post : null, envTex: S.envTex, gfx: ()=> S.gfx,
          makeRig: ()=> makeRig(false), animate: animateAvatar,
          audio: { burst: (pos, mine)=> Audio.meteorBurst(pos, mine), rumble: (k, d)=> Audio.rumble(k, d), ui: ()=> Audio.ui() },
          onEnd: (c)=> setTimeout(()=> endEvent(c), 0) });
        S.camera = S.ev.camera; S.mode = 'event';
        $('#tbLoading', S.el).hidden = true;
        resize();
      }catch(e){ console.warn('Ultimate Royale event', e); if(S.ev){ S.ev.dispose(); S.ev = null; } S.camera = null; enterLobby(); toast("Couldn't start the event"); }
    }, 60);
  }
  function endEvent(choice){
    if(!S) return;
    const ev = S.ev; S.ev = null; S.camera = null;
    if(ev) ev.dispose();
    if(choice === 'drop'){
      S.ult = true; ls.set('tb_ult', '1');
      if(S.online){ enterLobby(); goOnline(); } else startMatch({ ult: true });
    } else enterLobby();
  }

  // ---- tabs
  function renderLocker(){
    const box = $('#tbEmotes', S.el);
    box.innerHTML = EMOTES.map(([k, ic, n])=> `<button data-em="${k}" class="${k === S.emoteKind ? 'on' : ''}"><i>${ic}</i>${n}</button>`).join('');
    $$('[data-em]', box).forEach(b=> b.addEventListener('click', ()=>{ Audio.ui(); S.emoteKind = b.dataset.em; ls.set('tb_emote', S.emoteKind); emote(S.emoteKind); renderLocker(); }));
  }
  function openOutfit(){
    if(typeof openLocker !== 'function') return;
    Audio.ui();
    S.outfit = true;
    document.body.classList.add('tb-outfit');
    try{ openLocker(); }catch(e){ document.body.classList.remove('tb-outfit'); S.outfit = false; return; }
    const ov = document.getElementById('lockerOverlay');
    const done = ()=>{ if(!S) return; S.outfit = false; document.body.classList.remove('tb-outfit'); if(S.lobby) S.lobby.rebuildMe(); refreshLobby(); };
    if(!ov){ done(); return; }
    const mo = new MutationObserver(()=>{ if(ov.hidden){ mo.disconnect(); done(); } });
    mo.observe(ov, { attributes: true, attributeFilter: ['hidden'] });
  }
  function renderPasses(){
    const box = $('#tbPasses', S.el), passes = royalePasses(), own = plusOwned();
    let h = `<div class="tl-pass plus${own ? ' own' : ''}"><div class="ic">⚡</div><div class="tx"><b>THUNDER+</b><small>${own ? 'Active on your account — auto aim and auto shoot are in the Shop.' : 'More Mythic loot, auto aim, auto shoot and 🪙 +' + fmtN(PLUS_REWARD) + ' every win.'}</small></div><button class="tb-btn" data-go="shop">${own ? 'Settings' : 'Shop'}</button></div>`;
    if(!passes.length) h += `<div class="tl-empty">👑 No Ultimate run yet.<small>Win a match and you become an Ultimate: your run lets you crash into a match that's already going with your winning loot (+${ULT_SHIELD} shield), and your arrival opens the Ultimate Vaults. Every win is a level up — get eliminated and the run is over.</small></div>`;
    else h += passes.slice(-1).map((p)=> `<div class="tl-pass royale"><div class="ic">👑</div><div class="tx"><b>YOUR ULTIMATE RUN <i>LV ${runLvOf(p)}</i></b><small>Paused${p.kills != null ? ' · ' + p.kills + ' eliminations last match' : ''} · your arrival opens ${vaultsFor(runLvOf(p))} Ultimate Vaults</small><span class="loot">${loadoutIcons(p)}</span></div><button class="tb-play small royal" data-go="royale">CONTINUE RUN</button></div>`).join('');
    box.innerHTML = h;
    $$('[data-go]', box).forEach(b=> b.addEventListener('click', ()=>{ Audio.ui(); if(b.dataset.go === 'royale') continueRun(); else setTab('shop'); }));
  }
  function renderQuests(){
    ls.set('tb_qseen', String(new Date().getDate())); $('#tbTabs [data-tab=quests]', S.el).classList.remove('new');
    const pr = PG().level(), qs = PG().quests();
    $('#tbLvBar', S.el).innerHTML = `<span class="lv">LVL ${pr.lv}</span><span class="bar"><b style="width:${(100 * pr.into / pr.need).toFixed(1)}%"></b></span><span class="n">${fmtN(pr.into)} / ${fmtN(pr.need)} XP</span>`;
    $('#tbQuests', S.el).innerHTML = qs.map(q=>{
      const v = q.time ? `${Math.floor(q.p / 60)}:${String(q.p % 60).padStart(2, '0')} / ${q.n / 60}:00` : `${fmtN(q.p)} / ${fmtN(q.n)}`;
      return `<div class="tl-q${q.done ? ' done' : ''}"><div class="tx"><b>${esc(q.t)}</b><span class="bar"><i style="width:${(100 * Math.min(1, q.p / q.n)).toFixed(1)}%"></i></span><small>${q.done ? '✅ Done' : v}</small></div><div class="xp">${q.done ? '✓' : '+' + fmtN(q.xp)}<small>XP</small></div></div>`;
    }).join('') + `<p class="tl-note">You also get XP for every match: for playing it, your eliminations, the damage you deal and how high you place. Saved on this device.</p>`;
    renderClockText();
  }
  function renderClockText(){
    const left = PG().resetIn(), s = Math.floor(left / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = s % 60, two = (v)=> String(v).padStart(2, '0');
    const q = $('#tbQReset', S.el); if(q) q.innerHTML = `New quests in <b>${h}h ${two(m)}m ${two(sec)}s</b> — the same ones for everyone today.`;
    const R = royaleNow();
    if(R.state === 'countdown'){
      const L2 = Math.ceil(R.left), d = Math.floor(L2 / 86400), hh = Math.floor(L2 / 3600) % 24, mm = Math.floor(L2 / 60) % 60, ss = L2 % 60;
      $('#tbClock', S.el).innerHTML = `<small>☄️ ULTIMATE ROYALE IN</small><div class="dg">${d ? `<span><b>${two(d)}</b><i>DAY</i></span><em>:</em>` : ''}<span><b>${two(hh)}</b><i>HRS</i></span><em>:</em><span><b>${two(mm)}</b><i>MIN</i></span><em>:</em><span><b>${two(ss)}</b><i>SEC</i></span></div>`;
      $('#tbClock', S.el).classList.add('ev');
      return;
    }
    $('#tbClock', S.el).classList.remove('ev');
    $('#tbClock', S.el).innerHTML = `<small>NEW QUESTS IN</small><div class="dg"><span><b>${two(h)}</b><i>HRS</i></span><em>:</em><span><b>${two(m)}</b><i>MIN</i></span><em>:</em><span><b>${two(sec)}</b><i>SEC</i></span></div>`;
  }
  function renderCareer(){
    const pr = PG().level(), stt = PG().stats(), wins = +ls.get('tb_wins', '0'), kills = +ls.get('tb_kills', '0'), best = +ls.get('tb_best', '0');
    const hrs = stt.time / 3600;
    const cell = (ic, n, l)=> `<div><i>${ic}</i><b>${n}</b><span>${l}</span></div>`;
    $('#tbCareer', S.el).innerHTML = `<div class="tl-lvbar"><span class="lv">LVL ${pr.lv}</span><span class="bar"><b style="width:${(100 * pr.into / pr.need).toFixed(1)}%"></b></span><span class="n">${fmtN(pr.xp)} XP in all</span></div>
      <div class="tl-stats">${cell('🏆', fmtN(wins), 'Wins')}${cell('🎯', fmtN(kills), 'Eliminations')}${cell('⭐', best ? '#' + best : '—', 'Best place')}${cell('🎮', fmtN(stt.matches), 'Matches')}${cell('🔟', fmtN(stt.top10), 'Top 10s')}${cell('💥', fmtN(stt.dmg), 'Damage dealt')}${cell('🧰', fmtN(stt.chests), 'Chests opened')}${cell('🧱', fmtN(stt.builds), 'Builds')}${cell('⏱', hrs >= 1 ? hrs.toFixed(1) + ' h' : Math.round(stt.time / 60) + ' min', 'Time alive')}${cell('👑', +ls.get('tb_bestrun', '0') ? 'LV ' + ls.get('tb_bestrun', '0') : '—', 'Best Ultimate run')}${cell('💔', fmtN(stt.ended || 0), 'Runs you ended')}</div>`;
    $('#tbWorld', S.el).innerHTML = `<b>🌍 WORLD UPDATE ${W.UPDATE}</b><span>${W.COUNTRIES.map(c=> `<i title="${esc(c.name)}">${c.flag} ${esc(c.name)}</i>`).join('')}</span>`;
  }
  // ------------------------------------------------------------------ THUNDER+ (lobby card: buy it, or switch its helpers)
  function renderPlus(){
    const el = $('#tbPlus', S.el); if(!el) return;
    const u = acct(), own = plusOwned();
    el.classList.toggle('own', own);
    const perks = `<ul><li>🌟 Way more <b>Mythic</b> loot</li><li>🎯 Auto aim</li><li>🔫 Auto shoot</li><li>🪙 <b>+${fmtN(PLUS_REWARD)}</b> tokens every win</li></ul>`;
    if(own){
      el.innerHTML = `<div class="hd"><b>⚡ THUNDER+</b><span class="act">ACTIVE</span></div>
        <div class="sw2"><button data-p="aa" class="${S.autoAim ? 'on' : ''}">🎯 Auto aim <i>${S.autoAim ? 'ON' : 'OFF'}</i></button><button data-p="as" class="${S.autoShoot ? 'on' : ''}">🔫 Auto shoot <i>${S.autoShoot ? 'ON' : 'OFF'}</i></button></div>
        <div class="ft">🌟 More Mythic loot · 🪙 +${fmtN(PLUS_REWARD)} tokens every win</div>`;
    } else if(!u){
      el.innerHTML = `<div class="hd"><b>⚡ THUNDER+</b><span class="pr">🪙 ${fmtN(PLUS_PRICE)}</span></div>${perks}<button class="buy" data-p="login">Log in to get Thunder+</button>`;
    } else {
      const have = u.unlimited ? Infinity : (u.tokens || 0), short = Math.max(0, PLUS_PRICE - have);
      const confirm = S.plusConfirm && !short;
      el.innerHTML = `<div class="hd"><b>⚡ THUNDER+</b><span class="pr">🪙 ${fmtN(PLUS_PRICE)}</span></div>${perks}
        ${confirm ? `<div class="cf">Spend <b>🪙 ${fmtN(PLUS_PRICE)}</b> on Thunder+?<div class="row"><button class="buy" data-p="yes">YES, GET IT</button><button class="no" data-p="no">Cancel</button></div></div>`
          : short ? `<button class="buy" disabled>Need 🪙 ${fmtN(short)} more</button><div class="ft">You have 🪙 ${fmtN(have)}</div>`
          : `<button class="buy" data-p="buy">GET THUNDER+</button>`}
        ${S.plusMsg ? `<div class="err">${esc(S.plusMsg)}</div>` : ''}`;
    }
    $$('[data-p]', el).forEach(b=> b.addEventListener('click', ()=> plusAction(b.dataset.p)));
  }
  async function plusAction(a){
    Audio.resume(); Audio.ui();
    S.plusMsg = '';
    if(a === 'aa' || a === 'as'){ setAssist(a); return; }
    if(a === 'login'){ TB.close(); if(window.NeoHome && NeoHome.openLogin) NeoHome.openLogin('login', 'Log in to get Thunder+ in Thunder Battle'); return; }
    if(a === 'buy'){ S.plusConfirm = true; renderPlus(); return; }
    if(a === 'no'){ S.plusConfirm = false; renderPlus(); return; }
    if(a === 'yes'){
      const btn = $('#tbPlus [data-p=yes]', S.el); if(btn){ btn.disabled = true; btn.textContent = 'Getting it…'; }
      try{
        const d = await apiFetch('/api/tb/plus', { method: 'POST' });
        Session.user = d.user; if(typeof refreshAccountUI === 'function') refreshAccountUI();
        S.plusConfirm = false;
        if(S && S.mode === 'lobby'){ refreshLobby(); const el = $('#tbPlus', S.el); el.classList.add('pop'); setTimeout(()=> el && el.classList.remove('pop'), 900); }
        Audio.chestOpen();
      }catch(e){ if(!S) return; S.plusConfirm = false; S.plusMsg = e.message || 'Could not get Thunder+ right now'; renderPlus(); }
    }
  }
  function setAssist(a){
    if(a === 'aa'){ S.autoAim = !S.autoAim; ls.set('tb_aa', S.autoAim ? '1' : '0'); }
    else { S.autoShoot = !S.autoShoot; ls.set('tb_as', S.autoShoot ? '1' : '0'); }
    renderPlus(); renderPauseAssist(); renderPlusChip();
  }
  function renderPauseAssist(){
    const own = !!(S.M && S.M.plus);
    $$('#tbPause .adminonly', S.el).forEach(b=> b.hidden = !isAdmin());
    $$('#tbPause .plusonly', S.el).forEach(b=> b.hidden = !own);
    const aa = $('#tbPause [data-a=aa]', S.el), as = $('#tbPause [data-a=as]', S.el);
    if(aa) aa.textContent = '⚡ Auto aim: ' + (S.autoAim ? 'On' : 'Off'); [['aa', S.autoAim], ['as', S.autoShoot]].forEach(([k, on])=>{ const b = $('#tbPause [data-a=' + k + ']', S.el); if(b){ b.classList.toggle('sw-on', !!on); b.classList.toggle('sw-off', !on); } });
    if(as) as.textContent = '⚡ Auto shoot: ' + (S.autoShoot ? 'On' : 'Off');
  }
  function renderPlusChip(){
    const el = $('#tbPlusChip', S.el); if(!el) return;
    const M = S.M;
    el.hidden = !(M && M.plus);
    if(!el.hidden) el.innerHTML = `⚡ THUNDER+${S.autoAim ? ' · 🎯 AIM' : ''}${S.autoShoot ? ' · 🔫 SHOOT' : ''}`;
    const ac = $('#tbAdminChip', S.el); if(ac) ac.hidden = !(M && isAdmin());
    $('#tbTouch .down', S.el).hidden = !(S.fly && adminOK());
    renderUltChip();
  }
  // the win reward: the server checks this match's ticket and pays it once
  function claimWinReward(){
    const M = S.M;
    if(!M.plus || !M.ticket || M.reward || M.adminUsed) return;
    M.reward = { state: 'claiming' };
    apiFetch('/api/tb/win', { method: 'POST', body: JSON.stringify({ ticket: M.ticket }) }).then((d)=>{
      M.reward = { state: 'paid', n: d.reward, left: d.winsLeft };
      Session.user = d.user; if(typeof refreshAccountUI === 'function') refreshAccountUI();
      if(S && S.M === M){ Audio.healDone(true); renderReward(); }
    }).catch((e)=>{ M.reward = { state: 'error', msg: e.message || 'Could not add the tokens' }; if(S && S.M === M) renderReward(); });
  }
  function rewardHtml(M){
    const r = M.reward;
    if(!M.plus || !r) return '';
    if(r.state === 'claiming') return `<div class="tb-tokwin" id="tbReward">🪙 Adding your +${fmtN(PLUS_REWARD)} tokens…</div>`;
    if(r.state === 'paid') return `<div class="tb-tokwin paid" id="tbReward">🪙 <b>+${fmtN(r.n)} TOKENS</b><small>Thunder+ win reward${r.left != null ? ' · ' + r.left + ' more today' : ''}</small></div>`;
    return `<div class="tb-tokwin err" id="tbReward">🪙 ${esc(r.msg)}</div>`;
  }
  function renderReward(){ const el = $('#tbReward', S.el); if(el) el.outerHTML = rewardHtml(S.M); }

  // ------------------------------------------------------------------ your ULTIMATE RUN (kept on this device)
  // Win a match and you become an ULTIMATE: your run starts at Ultimate Level 1 with your winning
  // loot. Every win after that is a level up (the loot you won it with comes along). Carry on and you
  // crash into a match that's already going; pause and it waits for you. Eliminated on a run: it's
  // over (unless you hold the Ultimate Anchor). One run at a time.
  function royalePasses(){ try{ const a = JSON.parse(ls.get('tb_royale', '[]')); return Array.isArray(a) ? a.slice(-1) : []; }catch(e){ return []; } }
  function saveRoyale(a){ ls.set('tb_royale', JSON.stringify(a.slice(-1))); }
  const runPass = ()=> royalePasses()[0] || null;
  const runLvOf = (p)=> p ? Math.max(1, Math.floor(p.lv) || 1) : 0;
  function loadoutIcons(p){
    return (p.slots || []).filter(Boolean).map(it=>{ const rar = I.RAR[I.itemRar(it)]; return `<i style="--c:${rar.color}"><img src="${I.icon(it.kind === 'weapon' ? it.w : it.c)}" alt=""></i>`; }).join('');
  }
  function grantRoyale(){
    const M = S.M, me = M.me;
    // a win on a run (or with a paused one) is a level up; otherwise a run starts at level 1
    const prev = M.pass || runPass();
    const p = { slots: me.slots.map(it=> it ? Object.assign({}, it) : null), ammo: Object.assign({}, me.ammo), mats: Object.assign({}, me.mats), sh: Math.round(me.sh), kills: M.kills, at: Date.now(), lv: runLvOf(prev) + 1, duo: !!M.duo };
    saveRoyale([p]);
    M.gotRoyale = p;
    if(p.lv > +ls.get('tb_bestrun', '0')) ls.set('tb_bestrun', String(p.lv));
  }
  function enterLobby(){
    endLaunch();
    if(S.cine){ S.cine.dispose(); S.cine = null; }
    S.cineNext = null; S.presim = false; S.silent = false;
    if(S.arrive){ S.arrive.el.remove(); S.arrive = null; }
    S.mode = 'lobby'; ownSettings(); showRoster(false);
    disposeMatch();
    $('#tbLobby', S.el).hidden = false; $('#tbHud', S.el).hidden = true; $('#tbResults', S.el).hidden = true; $('#tbLoading', S.el).hidden = true;
    if(!S.lobby){
      S.lobby = TB.Lobby({ myRig: ()=> makeRig(false), remoteRig: (m)=> remoteRig(m), animate: animateAvatar, shadows: ()=> S && S.gfx === 'high' });
      S.lobbySnap = true; S.partyKey = null;
    }
    S.emote = null; Audio.lobby(S.music);
    setTab(S.tab || 'play');   // (refreshes everything)
    resize();
  }
  function disposeLobby(){ Audio.lobby(false); if(S && S.lobbyDuo){ S.lobbyDuo.dispose(); S.lobbyDuo = null; } if(S && S.lobby){ S.lobby.dispose(); S.lobby = null; S.partyKey = null; } }
  // ---- THE iPHONE DUO: you blast off out of the lobby, up into space — then the match
  function launchThen(fn){
    if(S.launch) return;   // (already on the way)
    if(!S.lobby || S.mode !== 'lobby' || !S.lobby.rig){ fn(); return; }
    closePop();
    const el = document.createElement('div'); el.className = 'tb-launch'; el.innerHTML = '<i class="st"></i><b>📱 TO THE iPHONE DUO</b><small>Heading up into space…</small>';
    S.el.appendChild(el); S.el.classList.add('tl-launch');
    const g = S.lobby.rig.group, mk = (c, sx, sy, op)=>{ const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: I.glowTex(), color: c, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false })); f.scale.set(sx, sy, 1); f.position.y = -0.5; g.add(f); return f; };
    const flame = [mk(0xffffff, 1.2, 1.6, 0), mk(0xffa24a, 2.4, 4.2, 0), mk(0x9fd0ff, 4, 6, 0)];
    S.launch = { t: 0, fn, el, flame, fog0: S.lobby.scene.fog ? S.lobby.scene.fog.color.clone() : null };
    Audio.cine('rise'); Audio.boom(new V3(0, 0, 0));
    if(TB.Duo) TB.Duo.load().catch(()=>{});
  }
  function launchFrame(dt){
    const L = S.launch, lb = S.lobby, g = lb.rig.group; L.t += dt;
    const t = L.t, up = t < 0.4 ? 0 : Math.pow(t - 0.4, 2.2) * 30;
    g.position.set(0, up, 0);
    L.flame.forEach((f, i)=>{ f.material.opacity = Math.min(1, t / 0.3) * [1, 0.9, 0.45][i]; f.scale.y = [1.6, 4.2, 6][i] * (0.9 + Math.random() * 0.3) * (1 + Math.min(1, up / 30)); f.position.y = -0.5 - f.scale.y * 0.3; });
    lb.camera.position.y += Math.min(up * 0.25, 30); lb.camera.lookAt(0, 1.2 + up, 0);
    if(lb.scene.fog && L.fog0) lb.scene.fog.color.copy(L.fog0).lerp(_fogC.set(0x060a1c), clamp((t - 0.8) / 1.6, 0, 1));
    L.el.style.opacity = clamp((t - 1.6) / 0.9, 0, 1).toFixed(3);
    if(t >= 2.7 && !L.done){ L.done = true; L.fn(); }
  }
  function endLaunch(){ const L = S.launch; if(!L) return; S.launch = null; S.el.classList.remove('tl-launch'); L.el.classList.add('out'); setTimeout(()=> L.el.remove(), 900); }
  // each frame in the lobby: the scene, then the menu bits that sit on it (name tag, + buttons, clock)
  function lobbyFrame(dt, draw){
    const lb = S.lobby, w = innerWidth, h = innerHeight;
    if(S.emote && lb.t - S.emote.startedAt > (S.emote.type === 'dance' ? 8 : 3.2)) S.emote = null;
    // Ultimate Royale's start (the live event): its part in the lobby (the camera goes up to watch the
    // island split — unless you're still choosing whether to join)
    if(S.royaleLocal){ S.royaleLocal.t += dt; if(S.royaleLocal.t > TB.Event.LOBBY.end + 1){ S.royaleLocal = null; toast('Preview over'); refreshLobby(); } }
    const R = royaleNow();
    const watch = R.state === 'live' && TB.Event && $('#tbRoyaleBox', S.el).hidden && S.tab !== 'locker' ? TB.Event.watchK(R.T) : 0;
    S.el.classList.toggle('tl-watch', watch > 0.05);
    lb.frame(dt, { view: S.tab === 'locker' ? 'locker' : 'play', emote: S.emote, w, h, snap: S.lobbySnap, watch });
    S.lobbySnap = false;
    // the iPhone Duo event: the phone up in the sky; blasting off to it
    if(TB.Duo){
      if(S.duo && !S.lobbyDuo) S.lobbyDuo = TB.Duo.lobbyPhone(lb.scene);
      else if(!S.duo && S.lobbyDuo){ S.lobbyDuo.dispose(); S.lobbyDuo = null; }
      if(S.lobbyDuo) S.lobbyDuo.update(dt);
    }
    if(S.launch) launchFrame(dt);
    if(lb.royale) lb.royale(R.state, R.T, dt, S.royaleCb);
    const shw = lb.show && lb.show();
    $('#tbFlash', S.el).style.opacity = shw ? Math.min(1, shw.F.flash).toFixed(3) : '0';
    if(R.state !== S.royaleWas){ S.royaleWas = R.state; refreshLobby(); }
    if(draw) S.renderer.render(lb.scene, lb.camera);
    // (every second: the clock; every 6 s: the next news card)
    const sec = Math.floor(Date.now() / 1000);
    if(sec !== S.clockSec){ S.clockSec = sec; renderClockText(); if(sec % 30 === 0) refreshLobby(); }
    S.newsT += dt; if(S.newsT > 6 && S.tab === 'play'){ S.newsT = 0; S.newsI++; renderNews(); }
    if(!draw || S.tab !== 'play') return;
    const A = lb.anchors, put = (el, a, dy)=>{ if(!el) return; el.style.visibility = a && a.on ? '' : 'hidden'; if(a) el.style.transform = `translate(${a.x.toFixed(1)}px, ${(a.y + (dy || 0)).toFixed(1)}px)`; };
    put($('#tbNameTag', S.el), A.me, -6);
    if(A.orb) put($('#tbClock', S.el), { x: clamp(A.orb.x, 170, w - 170), y: clamp(A.orb.y, 120, h * 0.42), on: A.orb.on && w > 560 && R.state !== 'live' }, 0);
    $$('#tbSlots [data-i]', S.el).forEach(e=>{ const i = +e.dataset.i; put(e, e.classList.contains('tl-mate') ? A.heads[i] : A.pads[i], 0); });
  }

  // ------------------------------------------------------------------ a match
  function startMatch(opts){
    $('#tbLobby', S.el).hidden = true; $('#tbResults', S.el).hidden = true;
    $('#tbLoading', S.el).hidden = false;
    $('#tbLoadingText', S.el).textContent = opts && opts.royale ? '👑 Finding a match in progress…' : 'Finding a match…';
    S.mode = 'loading';
    setTimeout(()=>{
      if(!S) return;
      $('#tbLoadingText', S.el).textContent = opts && (opts.duo || (opts.net && opts.net.settings.mode === 'duo')) ? 'Unfolding the giant iPhone Duo…' : (opts && (opts.royale || (opts.ult != null ? opts.ult : S.ult))) ? 'Building the ultra-realistic island…' : 'Building the island…';
      setTimeout(()=>{ if(!S) return; buildMatch(opts || {}); }, 30);
    }, opts && opts.instant ? 0 : 400);
  }
  function disposeMatch(){
    if(S && S.arrive){ S.arrive.el.remove(); S.arrive = null; }
    if(S && S.M && S.M.bg) S.M.bg.stop();
    if(TB.Duo) TB.Duo.use(false);   // (the island is the World again)
    if(!S || !S.scene) return;
    disposeTree(S.scene, true);
    S.scene = null; S.M = null; S.camera = null;
    $('#tbHud', S.el).hidden = true;
  }
  function buildMatch(opts){
    disposeLobby();   // (the lobby's scene isn't needed in a match: made again when you're back)
    // THE iPHONE DUO EVENT: the match is on a giant iPhone Duo in space (tb-duo.js) — the World is
    // swapped for its arena until the match is over. It plays like Ultimate (meteor drops, runs).
    const duo = !!(TB.Duo && (opts.duo || (opts.net && opts.net.settings && opts.net.settings.mode === 'duo')));
    if(TB.Duo) TB.Duo.use(duo);
    // ULTIMATE (or an Ultimate Royale join): meteors instead of the bus, and the ultra-realistic island
    const ult = duo || !!(opts.royale || (opts.ult != null ? opts.ult : S.ult)), real = ult;
    const RL = TB.Real;
    const sc = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(78, innerWidth / innerHeight, 0.1, 3000);
    let sun;
    if(real){
      sc.fog = new THREE.FogExp2(duo ? 0x060a1c : RL.horizon.getHex(), 0.0021);
      // (the iPhone Duo's screen lights everyone from below; on the island, enough light in the shade to see who's in it)
      sc.add(duo ? new THREE.HemisphereLight(0xdfe8ff, 0xa79be0, 0.62) : new THREE.HemisphereLight(0xd6e6ff, 0x7a7052, 0.62));
      sun = new THREE.DirectionalLight(0xfff0d6, 1.12);
      if(!S.envTex) S.envTex = RL.envMap(S.renderer);
      sc.environment = S.envTex;
    } else {
      sc.fog = new THREE.Fog(0xcfe6fb, 170, 560);
      sc.add(new THREE.HemisphereLight(0xe2f0ff, 0x6f7a4a, 0.78));
      sun = new THREE.DirectionalLight(0xfff1d8, 1.15);
    }
    sun.position.set(60, 120, 40); sun.castShadow = S.gfx === 'high';
    const big = real && S.gfx === 'high' && S.renderer.capabilities.maxTextureSize >= 4096;
    sun.shadow.mapSize.set(big ? 4096 : 2048, big ? 4096 : 2048);
    const SR = real ? 80 : 70;
    Object.assign(sun.shadow.camera, { left: -SR, right: SR, top: SR, bottom: -SR, near: 1, far: 400 });
    sun.shadow.bias = real ? -0.0004 : -0.0006; sun.shadow.normalBias = real ? 0.05 : 0.04;
    sc.add(sun, sun.target);
    S.sun = sun;
    const seaG = W.buildSea({ real });
    const skyG = W.buildSky({ real });
    const terrainG = W.buildTerrain({ real }), natureG = W.buildNature({ real });
    sc.add(skyG); sc.add(seaG); sc.add(terrainG); sc.add(natureG);
    // a light for muzzle flashes (always there, so turning it on doesn't rebuild every shader)
    const flashL = new THREE.PointLight(0xffd59a, 0, 14, 2); sc.add(flashL);
    const net = opts.net || null;
    const seed = (net ? net.seed : opts.seed || Date.now()) >>> 0;
    const r = W.rng(seed);
    const M = {
      t: 0, r, phase: 'bus', chars: [], pickups: [], chests: [], boxes: [], rockets: [], fx: null, tracers: [],
      feed: [], alive: 0, place: 0, ended: false, kills: 0, later: [],
      ult, real, duo, arena: duo, phases: duo ? TB.Duo.PHASES : null, royale: !!opts.royale, sea: seaG, flashL, sky: skyG, terrain: terrainG, nature: natureG, plus: plusOwned(), ticket: null, reward: null,
      botLevel: net ? (net.settings.bots === 'none' ? 'normal' : net.settings.bots) : S.botLevel, rookie: !net && isRookie(), stormR: W.rng((seed ^ 0x5bd1e995) >>> 0), pseq: 0, pick: new Map(),
      net: net ? { host: net.host === Net.id, hostId: net.host, ids: new Map(), claims: new Map(), out: [], sendT: 0, seq: 0, goAt: net.goAt } : null,
    };
    if(M.plus && acct()) apiFetch('/api/tb/match', { method: 'POST' }).then((d)=>{ M.ticket = d.ticket; }).catch(()=>{});
    S.scene = sc; S.camera = cam; S.M = M;
    // build system: the island's houses
    M.sys = B.create(sc, { onDestroy: (p)=> onPieceBroken(p), real });
    W.pieces.forEach(p=> M.sys.add(Object.assign({ house: true }, p)));
    // the iPhone Duo itself (a plain slab until the model has loaded), and a copy for the winner's cutscene
    if(duo) buildDuo(M, sc);
    // grass that sways in the wind, all around you (not on sand, roads, or inside houses)
    if(real && !duo){
      const GW = Math.ceil(W.HALF), free = new Uint8Array(GW * GW);
      const isFree = (x, z)=>{
        const i = Math.floor((x + W.HALF) / 2), k = Math.floor((z + W.HALF) / 2);
        if(i < 0 || k < 0 || i >= GW || k >= GW) return false;
        const c = k * GW + i;
        if(!free[c]){
          const cx = i * 2 - W.HALF + 1, cz = k * 2 - W.HALF + 1, h = W.height(cx, cz), ct = W.countryAt(cx, cz);
          // (no grass on beaches, roads, inside houses, on the snow or in the deserts)
          const ok = W.inside(cx, cz) > 24 && W.roadDist(cx, cz) > 3.6 && M.sys.groundAt(cx, cz, h + 3, 8, 1.5).y < h - 0.8
            && ct && ct.id !== 'uae' && ct.id !== 'egypt' && !(ct.pal.snowLine && h > ct.pal.snowLine - 3);
          free[c] = ok ? 1 : 2;
        }
        return free[c] === 1;
      };
      M.grass = RL.grass(sc, { count: S.gfx === 'high' ? 12000 : 4000, radius: S.gfx === 'high' ? 42 : 26, isFree });
    }
    M.objs = B.objects((ob)=> onObjectGone(ob));
    M.ghost = B.ghost(sc);
    M.fx = makeFx(sc);
    // chests, floor loot, ammo boxes
    W.chestSpots.forEach(sp=>{ const m = I.chestMesh(); m.position.set(sp.x, sp.y, sp.z); m.rotation.y = sp.yaw; sc.add(m); M.chests.push({ pos: new V3(sp.x, sp.y, sp.z), mesh: m, open: false, good: !!sp.good, t: 0 }); });
    buildVaults(M, sc);
    const outdoor = [];
    for(let n = 0; n < 1200 && outdoor.length < 220; n++){
      const sp = W.randomLand(r), x = sp.x, z = sp.z, h = W.height(x, z);
      if(h < 0.5 || M.objs.near(x, z).some(o=> Math.hypot(o.x - x, o.z - z) < o.r + 1.5)) continue;
      if(M.sys.groundAt(x, z, h + 3, 6, 1).y > h + 0.5) continue;
      outdoor.push({ x, y: h + 0.05, z });
    }
    let fid = 0;
    W.lootSpots.concat(outdoor.slice(0, 160)).forEach(sp=> I.floor(r, M.plus && !M.net).forEach((it, n)=> addPickup(it, new V3(sp.x + (n ? 0.9 : 0), sp.y, sp.z + (n ? 0.5 : 0)), null, 'f' + (fid++))));
    W.ammoSpots.concat(outdoor.slice(160)).forEach(sp=>{ const m = I.ammoBoxMesh(); m.position.set(sp.x, sp.y, sp.z); m.rotation.y = r() * 6; sc.add(m); M.boxes.push({ pos: new V3(sp.x, sp.y, sp.z), mesh: m, open: false }); });
    // the storm
    const r0 = duo ? TB.Duo.R0 : R0;
    M.storm = { idx: -1, cx: 0, cz: 0, r: r0, from: { cx: 0, cz: 0, r: r0 }, next: null, dmg: 0 };
    M.stormMesh = makeStormMesh(); sc.add(M.stormMesh);
    // the bus: a straight line over the island (ULTIMATE: no bus — a hidden stand-in)
    const a = r() * TAU, off = (r() * 2 - 1) * 260, dx = Math.cos(a), dz = Math.sin(a), BL = W.WORLD_R + 120;
    M.bus = { from: new V3(-dx * BL - dz * off, BUS_Y, -dz * BL + dx * off), to: new V3(dx * BL - dz * off, BUS_Y, dz * BL + dx * off), t: 0, mesh: ult ? new THREE.Group() : makeBus(), dir: new V3(dx, 0, dz), speed: BUS_SPEED };
    M.bus.len = M.bus.from.distanceTo(M.bus.to);
    M.bus.mesh.position.copy(M.bus.from); M.bus.mesh.rotation.y = Math.atan2(dx, dz);
    if(ult) M.bus.mesh.visible = false; else sc.add(M.bus.mesh);
    // everyone
    const myName = (Session && Session.user && Session.user.username) || (typeof Profile !== 'undefined' ? Profile.name : 'You');
    let me = null;
    if(net){
      // online: everyone in the same order on every screen, then the bots (the host runs them)
      net.roster.forEach((e)=>{
        const ch = e.id === Net.id ? (me = makeChar('me', e.name || myName, false, r)) : makeChar('n' + e.id, e.name || 'Player', false, r, remoteRig(e));
        ch.netId = e.id; ch.puppet = e.id !== Net.id; ch.human = true;
        if(ch.puppet) addNameTag(ch);
        M.chars.push(ch); M.net.ids.set(ch.netId, ch);
      });
      if(!me){ me = makeChar('me', myName, false, r); me.netId = Net.id; M.chars.push(me); M.net.ids.set(me.netId, me); }
    } else { me = makeChar('me', myName, false, r); M.chars.push(me); }
    M.me = me;
    const names = BOT_NAMES.slice().sort(()=> r() - 0.5);
    const nBots = net ? (net.settings.bots === 'none' ? 0 : Math.max(0, BOTS + 1 - (opts.invade ? net.roster.length : M.chars.length))) : BOTS;
    for(let n = 0; n < nBots; n++){
      const b = makeChar('b' + n, names[n % names.length], true, r); M.chars.push(b); TB.Bots.init(b, M, r);
      if(net){ b.netId = 'b' + n; b.puppet = !M.net.host; M.net.ids.set(b.netId, b); }
    }
    M.alive = M.chars.length;
    M.chars.forEach(ch=>{ ch.state = 'bus'; ch.rig.group.visible = false; ch.pos.copy(M.bus.from); });
    // the player's camera starts behind the bus
    S.yaw = Math.atan2(dx, dz); S.pitch = -0.25;
    if(ult){
      // meteors: each one starts high up, off to one side of where it's headed, at its own moment
      M.chars.forEach(ch=>{
        ch.state = 'wait';
        let tx = 0, tz = 0;
        if(ch.isBot){ tx = ch.bot.target.x; tz = ch.bot.target.z; }
        else { const sp = W.randomLand(r); tx = sp.x; tz = sp.z; }
        const aa = r() * TAU, d = ch.isBot ? 40 + r() * 90 : 0;
        ch.pos.set(tx + Math.cos(aa) * d, MET_Y + r() * 70, tz + Math.sin(aa) * d);
        ch.meteorAt = ch.isBot ? 0.4 + r() * 9 : opts.royale ? Infinity : 2.2;
      });
      S.yaw = Math.atan2(-M.me.pos.x, -M.me.pos.z) || 0; S.pitch = -0.6;
    }
    S.build = { on: false, piece: 'wall', mat: 'wood', last: null, cd: 0 };
    S.ads = false; S.mapOn = false; S.celebrate = 0; S.spectate = null; S.paused = false; S.camTarget = null;
    M.api = botApi();
    $('#tbLoading', S.el).hidden = true;
    $('#tbFeed', S.el).innerHTML = ''; $('#tbDmgs', S.el).innerHTML = ''; dmgs.length = 0; $('#tbMsg', S.el).className = 'tb-msg'; $('#tbSpec', S.el).hidden = true;
    freshHud();
    $('#tbHud', S.el).hidden = false;
    $('#tbTouch', S.el).hidden = !S.touch;
    $('#tbResults', S.el).hidden = true;
    S.mode = 'match';
    S.mini = W.mapImage(1400);
    S.country = null; S.countryT = 0;
    hotbarDirty(); updateHud(0, true);
    renderPlusChip(); renderPauseAssist(); S.lock = null;
    // the picture pass (bloom, colour grade, vignette) for the realistic island
    if(real && S.gfx === 'high' && !S.post) S.post = RL.post(S.renderer);
    S.flash = 0; S.stormK = 0; S.shake = 0;
    endLaunch();
    if(duo && !opts.royale) banner('📱 THE iPHONE DUO EVENT', "Your meteor's heading for a giant iPhone Duo in space — don't fall off the edge!", 3.2);
    else if(ult && !opts.royale) banner('THUNDER BATTLE ULTIMATE', 'Your meteor launches in a moment — steer it with ' + (S.touch ? 'the stick' : 'WASD'), 2.6);
    else if(!ult) banner('THE THUNDER BUS IS LEAVING', 'Press SPACE to jump out' + (S.touch ? ' (⤒)' : ''), 2.6);
    resize();
    if(!ult) Audio.bus(true);
    if(opts.drop) dropNow(me, opts.drop);
    if(opts.royale) joinInProgress();
    // online: everyone's clock counts from the moment the match was started, not from when this screen finished building it
    if(M.net && opts.invade){ M.t = Math.max(0, (performance.now() - M.net.goAt) / 1000); M.bus.t = M.t; invadeCatchUp(M, opts.invade); return; }
    if(M.net){ M.t = Math.max(0, (performance.now() - M.net.goAt) / 1000); M.bus.t = M.t; banner(M.ult ? 'THUNDER BATTLE ULTIMATE · ONLINE' : 'ONLINE MATCH', M.chars.some(c=> c.isBot) ? `${M.chars.filter(c=> c.human).length} players + ${M.chars.filter(c=> c.isBot).length} ${TB.Bots.LEVELS[M.botLevel].name} bots` : `${M.chars.length} real players · no bots`, 3); const pm = M.chars.filter(c=> isMate(c.netId)); if(pm.length) later(3.4, ()=> message('', '👥 ' + pm.map(c=> c.name).join(', ') + (pm.length > 1 ? ' are' : ' is') + ' in this match — the green name', 4)); }
  }

  // ------------------------------------------------------------------ ULTIMATE ROYALE: crash into a match that's already going
  const ULT_SHIELD = 50;
  function joinInProgress(){
    const M = S.M, passes = royalePasses(), pass = passes.pop();
    const bg = !!S.cineNext;
    if(!pass){ M.royale = false; M.me.meteorAt = M.t + 1; if(bg) S.cineNext.failed = true; return; }
    if(bg) S.cineNext.passes = passes; else saveRoyale(passes);   // the pass is used up (in the cutscene: once you carry on)
    M.pass = pass;
    S.presim = true; S.silent = true;
    $('#tbHud', S.el).hidden = true; $('#tbLoading', S.el).hidden = bg;
    if(bg) S.mode = 'over';
    const target = 150 + M.r() * 70, txt = $('#tbLoadingText', S.el);
    const going = ()=> M.t < target && M.alive > 7;
    const step = ()=>{
      if(!S || S.M !== M) return;
      const t0 = performance.now();
      // (little by little while the cutscene plays, so it stays smooth)
      while(performance.now() - t0 < (bg ? 9 : 28) && going()) tick(1 / 20, false);
      const pct = Math.min(99, Math.round(M.t / target * 100));
      txt.textContent = `👑 Joining a match in progress… ${pct}%`;
      if(bg && S.cineNext) S.cineNext.pct = pct;
      if(going()) setTimeout(step, bg ? 4 : 0); else finishJoin(M, pass);
    };
    if(S.manual){ while(going()) tick(1 / 20, false); finishJoin(M, pass); }
    else setTimeout(step, 0);
  }
  function finishJoin(M, pass){
    if(!S || S.M !== M) return;
    S.presim = false; S.silent = false;
    const me = M.me;
    // the winning loadout comes back — and as an Ultimate you crash in with +50 extra shield
    me.hp = 100; me.sh = clamp((pass.sh || 0) + ULT_SHIELD, 0, 100);
    me.slots = (pass.slots || []).slice(0, 5).map(it=> it ? Object.assign({}, it) : null); while(me.slots.length < 5) me.slots.push(null);
    Object.keys(me.ammo).forEach(k=> me.ammo[k] = (pass.ammo && pass.ammo[k]) || 0);
    Object.keys(me.mats).forEach(k=> me.mats[k] = Math.min(MAT_MAX, (pass.mats && pass.mats[k]) || 0));
    const w = me.slots.findIndex(it=> it && it.kind === 'weapon'); me.sel = w >= 0 ? w + 1 : 0;
    if(pass.duo) duoSkin(me);
    // drop in somewhere safe from the storm
    const st = M.storm, c = st.next || st;
    let x = c.cx, z = c.cz;
    for(let n = 0; n < 50; n++){ const a = M.r() * TAU, d = Math.sqrt(M.r()) * Math.min(c.r, st.r) * 0.55; const tx = c.cx + Math.cos(a) * d, tz = c.cz + Math.sin(a) * d; if(W.onLand(tx, tz) && Math.hypot(tx - st.cx, tz - st.cz) < st.r * 0.8){ x = tx; z = tz; break; } }
    me.pos.set(x, W.height(x, z) + 250, z);
    me.meteorAt = M.t + 0.6;
    if(S.cineNext){
      // built during the cutscene: wait there (out of sight) until the white lifts
      me.meteorAt = 1e9; me.state = 'wait';
      Object.assign(S.cineNext, { ready: true, pct: 100, x, z });
      S.yaw = M.r() * TAU; S.pitch = -0.2;
      $('#tbFeed', S.el).innerHTML = ''; $('#tbDmgs', S.el).innerHTML = ''; dmgs.length = 0; $('#tbMsg', S.el).className = 'tb-msg'; S.msgT = 0;
      M.kills = 0; M.joinedAt = M.t;
      $('#tbLoading', S.el).hidden = true; $('#tbHud', S.el).hidden = true;
      return;
    }
    S.yaw = M.r() * TAU; S.pitch = -0.7;
    // a clean screen: what happened before you arrived isn't yours
    $('#tbFeed', S.el).innerHTML = ''; $('#tbDmgs', S.el).innerHTML = ''; dmgs.length = 0; $('#tbMsg', S.el).className = 'tb-msg'; S.msgT = 0;
    M.kills = 0;
    $('#tbLoading', S.el).hidden = true; $('#tbHud', S.el).hidden = false;
    hotbarDirty(); updateHud(0, true);
    banner('👑 ULTIMATE ROYALE', `You crashed into a match in progress · ${M.alive - 1} players left`, 3.2);
    M.joinedAt = M.t;
    ultimateArrives(new V3(x, W.height(x, z), z), runLvOf(pass), me);
    renderUltChip();
  }

  // ------------------------------------------------------------------ ULTIMATE VAULTS + the Ultimate's arrival
  // Every match has eight sealed Ultimate Vaults across the five lands (the same spots on every
  // screen). When an Ultimate crashes in, the ground shakes with a shockwave where they land and the
  // vaults open — 3 at Ultimate Level 1, one more per level, up to all 8 — with Ultimate weapons for
  // whoever gets there first. From then on every chest holds better loot too. Vault #0 is the
  // Anchor Vault: whoever opens it takes the Ultimate Anchor (an Ultimate holding it keeps their
  // run if they're eliminated this match).
  const VAULT_N = 8, SHOCK_R = 26;
  const vaultsFor = (lv)=> Math.min(VAULT_N, 2 + Math.max(1, lv | 0));
  function buildVaults(M, sc){
    M.vaults = [];
    const rr = W.rng(90211), order = ['home', 'uae', 'japan', 'egypt', 'norway', 'home', 'uae', 'japan'];
    order.forEach((cid, n)=>{
      const c = W.COUNTRIES.find(k=> k.id === cid) || W.COUNTRIES[0];
      let spot = null;
      for(let t = 0; t < 400 && !spot; t++){
        const a = rr() * TAU, d = Math.sqrt(rr()) * c.R * (n === 0 ? 0.45 : M.arena ? 1.1 : 0.78), x = c.cx + Math.cos(a) * d, z = c.cz + Math.sin(a) * d;
        if(!W.onLand(x, z)) continue;
        const h = W.height(x, z);
        if(h < W.SEA + 1.2 || Math.abs(W.height(x + 2.5, z) - h) + Math.abs(W.height(x, z + 2.5) - h) > 1.1) continue;
        if(M.objs.near(x, z).some(o=> Math.hypot(o.x - x, o.z - z) < o.r + 3.5)) continue;
        if(M.sys.groundAt(x, z, h + 3, 6, 2.2).y > h + 0.5 || M.sys.raycast(new V3(x, h + 40, z), new V3(0, -1, 0), 44)) continue;
        if(M.vaults.some(v=> Math.hypot(v.pos.x - x, v.pos.z - z) < (M.arena ? 38 : 110))) continue;
        spot = { x, y: h + 0.02, z, yaw: ((rr() * 4) | 0) * Math.PI / 2 };
      }
      if(!spot) return;
      const anchor = M.vaults.length === 0;
      const m = I.vaultMesh(anchor); m.position.set(spot.x, spot.y, spot.z); m.rotation.y = spot.yaw; m.scale.setScalar(1.3); sc.add(m);
      m.userData.glow.material.opacity = 0.25;
      const v = { pos: new V3(spot.x, spot.y, spot.z), mesh: m, open: false, good: true, t: 0, vault: M.vaults.length, sealed: true, anchor };
      M.chests.push(v); M.vaults.push(v);
    });
  }
  function unseal(v){
    const M = S.M;
    if(!v.sealed || v.open) return;
    v.sealed = false;
    if(v.mesh.userData.lock) v.mesh.userData.lock.visible = false;
    v.beam = I.vaultBeam(v.anchor); v.beam.position.copy(v.pos); S.scene.add(v.beam);
    M.fx.emit('despawn', v.pos.clone().add(new V3(0, 1, 0)), 1);
  }
  function ultimateArrives(at, lv, who){
    const M = S.M; if(!M || M.ultIn) return;
    lv = clamp(Math.floor(lv) || 1, 1, 99);
    const n = vaultsFor(lv);
    M.ultIn = { lv, vaults: n, by: who, t: M.t }; M.lootUp = true;
    M.vaults.slice(0, n).forEach(unseal);
    shockwave(at, who);
    if(!S.silent){
      if(who !== M.me){
        message('👑 THE ULTIMATE HAS LANDED', `${who ? who.name : 'An Ultimate'} · LV ${lv} — ${n} Ultimate Vaults just opened. Grab the loot, or end their run!`, 3.6, 'elim');
      }
      pushFeed(`🔓 <b>${n} Ultimate Vaults</b> are open — Ultimate loot inside! Every chest is better now`, who === M.me);
    }
    M.mapDirty = true;
  }
  // the shockwave: a ring of light across the ground; anyone close is knocked off their feet
  function shockwave(at, who){
    const M = S.M;
    const g = new THREE.Mesh(new THREE.RingGeometry(0.7, 1, 48), new THREE.MeshBasicMaterial({ color: 0xff7ae6, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    g.rotation.x = -Math.PI / 2; g.position.set(at.x, Math.max(W.SEA, W.height(at.x, at.z)) + 0.25, at.z); S.scene.add(g);
    const g2 = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12, 0, TAU, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9fe4ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    g2.position.copy(g.position); S.scene.add(g2);
    (M.shock = M.shock || []).push({ g, g2, t: 0 });
    // (each screen moves only what it runs: you, and — solo or as the host — the bots)
    M.chars.forEach(ch=>{
      if(!ch.alive || ch === who || ch.puppet || offPlay(ch) || ch.state !== 'ground') return;
      if(ch.isBot && M.net && !M.net.host) return;
      const dx = ch.pos.x - at.x, dz = ch.pos.z - at.z, d = Math.hypot(dx, dz);
      if(d > SHOCK_R) return;
      const k = 1 - d / SHOCK_R, ux = d > 0.1 ? dx / d : 1, uz = d > 0.1 ? dz / d : 0;
      ch.vel.x += ux * 16 * k; ch.vel.z += uz * 16 * k; ch.vel.y = 5 + 6 * k; ch.onGround = false; ch.fallTop = ch.pos.y + 3;
      if(ch === M.me){ S.shake = Math.max(S.shake || 0, 0.6 * k + 0.2); }
    });
    if(who !== M.me && M.me.pos.distanceTo(at) < 160){ S.shake = Math.max(S.shake || 0, 0.25); Audio.boom(at); }
  }
  function updateUlt(dt){
    const M = S.M;
    if(M.shock) for(let n = M.shock.length - 1; n >= 0; n--){
      const w = M.shock[n]; w.t += dt;
      const k = Math.min(1, w.t / 0.9), r = 1 + k * SHOCK_R * 1.15;
      w.g.scale.set(r, r, 1); w.g.material.opacity = 0.9 * (1 - k);
      w.g2.scale.set(r * 0.8, r * 0.35, r * 0.8); w.g2.material.opacity = 0.35 * (1 - k);
      if(k >= 1){ [w.g, w.g2].forEach(o=>{ S.scene.remove(o); o.geometry.dispose(); o.material.dispose(); }); M.shock.splice(n, 1); }
    }
    // open vaults: the beam pulses; opened, it fades away
    if(M.vaults) M.vaults.forEach(v=>{
      if(!v.beam) return;
      if(v.beamFade != null){ v.beamFade -= dt / 1.5; v.beam.children.forEach(m=> m.material.opacity = m.userData.op * Math.max(0, v.beamFade)); if(v.beamFade <= 0){ S.scene.remove(v.beam); disposeTree(v.beam); v.beam = null; } return; }
      const p = 0.8 + Math.sin(S.t * 2.4 + v.vault) * 0.2;
      v.beam.children.forEach(m=> m.material.opacity = m.userData.op * p);
      if(!v.open) v.mesh.userData.glow.material.opacity = 0.7 + Math.sin(S.t * 5 + v.vault) * 0.2;
    });
  }
  // a vault has been opened (by you, a bot, or — online — someone else)
  function vaultOpened(v, who){
    const M = S.M;
    M.mapDirty = true;
    if(v.anchor){
      M.anchorTaken = true;
      if(who === M.me){
        M.anchor = true;
        message('⚓ ULTIMATE ANCHOR', M.pass ? "Your run is safe this match — if you're eliminated you keep your level and your loot" : "You took it — so the Ultimate can't. (It protects an Ultimate's run.)", 3.6);
        renderUltChip();
      } else if(!S.silent) pushFeed(`⚓ <b>${who ? esc(who.name) : 'Someone'}</b> took the Ultimate Anchor`, false);
    } else if(who === M.me) message('🔓 ULTIMATE VAULT', 'Ultimate weapons inside!', 2.2);
  }
  // an Ultimate's run ends when they're eliminated — whoever does it is rewarded (on every screen,
  // each sees it happen; the reward is the eliminator's own)
  function runEnded(ch, by){
    const M = S.M;
    const mine = ch === M.me, lv = mine ? runLvOf(M.pass) : (ch.ultLv || 1);
    if(mine){
      if(M.anchor){ saveRoyale([M.pass]); M.runSaved = true; }
      else M.runOver = true;
      renderUltChip();
      return;
    }
    if(by === M.me){
      const xp = Math.min(1500, 300 + 100 * lv);
      M.runsEnded = (M.runsEnded || 0) + 1; M.endedXp = (M.endedXp || 0) + xp;
      later(0.6, ()=> banner('🏆 RUN ENDED!', `You ended ${ch.name}'s Ultimate run · LV ${lv} · +${fmtN(xp)} XP`, 3.6));
    }
    pushFeed(`👑 ${by && by !== ch ? `<b>${esc(by.name)}</b> ended` : 'That ends'} <b>${esc(ch.name)}</b>'s Ultimate run (LV ${lv})`, by === M.me);
  }
  // the HUD chip while you're on a run
  function renderUltChip(){
    const el = $('#tbUltChip', S.el); if(!el) return;
    const M = S.M, on = !!(M && M.pass && M.me && (M.me.alive || M.runSaved));
    el.hidden = !on;
    if(on) el.innerHTML = `👑 ULTIMATE LV ${runLvOf(M.pass)}${M.anchor ? ' · ⚓ ANCHORED' : ''}`;
    el.classList.toggle('plus', !!(M && M.plus));
  }
  // on the minimap and the big map: the open vaults (a pink diamond; the Anchor Vault gold)
  function drawVaultsOn(x, toPx, big){
    const M = S.M; if(!M.vaults) return;
    M.vaults.forEach(v=>{
      if(v.sealed || v.open) return;
      const [px, py] = toPx(v.pos.x, v.pos.z), r = big ? 12 : 9;
      x.save(); x.translate(px, py); x.rotate(Math.PI / 4);
      x.fillStyle = v.anchor ? '#ffd25a' : '#ff5ce1'; x.strokeStyle = '#1a0630'; x.lineWidth = 2;
      x.fillRect(-r / 2, -r / 2, r, r); x.strokeRect(-r / 2, -r / 2, r, r);
      x.restore();
    });
  }

  // ------------------------------------------------------------------ THE iPHONE DUO EVENT (the arena: tb-duo.js)
  function buildDuo(M, sc){
    const D = TB.Duo;
    M.phoneSlab = D.placeholder(); sc.add(M.phoneSlab); sc.add(D.floor(S.gfx !== 'high'));
    D.instance().then((inst)=>{ if(!S || S.M !== M) return; M.phone = D.arenaPhone(inst); sc.add(M.phone); M.phoneSlab.visible = false; M.phoneInst = inst; }).catch((e)=> console.warn('iPhone Duo model', e));
    // (one more, for the winner's cutscene: the phone that sucks you in)
    D.instance().then((inst)=>{ if(S && S.M === M) M.cinePhone = inst; }).catch(()=>{});
  }
  // off the edge of the phone: lost in space. (Bots keep away from the edge.)
  function duoTick(){
    const M = S.M;
    M.chars.forEach(ch=>{
      if(!ch.alive || ch.puppet) return;
      if(ch.pos.y < -60 && !offPlay(ch)){ eliminate(ch, ch.lastHitBy && ch.lastHitBy !== ch && ch.lastHitBy.alive ? ch.lastHitBy : null, 'space'); return; }
      if(ch.isBot && ch.state === 'ground' && ch.onGround){
        const d = W.inside(ch.pos.x, ch.pos.z);
        if(d < 7){ const l = Math.hypot(ch.pos.x, ch.pos.z) || 1, k = (7 - d) * 0.06; ch.pos.x -= ch.pos.x / l * k; ch.pos.z -= ch.pos.z / l * k; ch.vel.x *= 0.6; ch.vel.z *= 0.6; }
      }
    });
  }
  // playing AS an iPhone Duo (after it sucked you in): the phone replaces your character's body
  function duoSkin(ch){
    if(!TB.Duo || ch.rig.duoSkin || ch.duoWant) return;
    ch.duoWant = true;
    TB.Duo.instance().then((inst)=>{ if(!S || !S.M || S.M.chars.indexOf(ch) < 0) return; TB.Duo.skin(ch.rig, inst); }).catch(()=>{});
  }

  // ------------------------------------------------------------------ ONLINE: real players + bots
  // Everyone runs their own character; the host also runs the bots. About 15 times a second each
  // screen sends where its characters are (and what they just did); the server passes it on.
  const rnd = (v, k)=> Math.round(v * (k || 100)) / (k || 100);
  const ST = ['bus', 'sky', 'glide', 'ground', 'wait', 'meteor', 'dead'];
  function netEv(e){ const M = S.M; if(M && M.net) M.net.out.push(e); }
  function netSendNow(msg){ if(typeof netSend === 'function') netSend(msg); }
  function netClaim(k, ch, ok, no){
    const M = S.M;
    M.net.claims.set(k, { ok, no });
    netSendNow({ t: 'tb_claim', k, who: ch.netId || '' });
  }
  function hurtPiece(p, amount){
    const M = S.M;
    if(M.net && p.hp > 0) netEv(['pd', M.sys.keyOf(p), rnd(amount)]);
    M.sys.damage(p, amount);
  }
  function hurtObj(o, amount){
    const M = S.M;
    if(M.net && !o.gone) netEv(['od', M.objs.list.indexOf(o), rnd(amount)]);
    M.objs.damage(o, amount);
  }
  function spawnNet(a){
    const M = S.M;
    if(!a || M.pick.has(a[0])) return;
    const vel = a[5] || a[6] || a[7] ? new V3(a[5], a[6], a[7]) : null;
    addPickup(a[1], new V3(a[2], a[3], a[4]), vel, a[0]);
  }
  function heldKey(ch){ const it = held(ch); return !it ? '' : it.kind === 'weapon' ? 'w' + it.w + ':' + it.r : it.kind === 'cons' ? 'c' + it.c : ''; }
  function snap(ch){
    const f = (ch.onGround ? 1 : 0) | (ch.reload || (ch === S.M.me && inVR() && inVR().reloading()) ? 2 : 0) | (ch.using ? 4 : 0) | ((ch === S.M.me && S.build.on) ? 8 : 0) | (ch.swing > 0.3 ? 16 : 0) | (ch.swim ? 32 : 0);
    return [ch.netId, rnd(ch.pos.x), rnd(ch.pos.y), rnd(ch.pos.z), rnd(ch.vel.x), rnd(ch.vel.y), rnd(ch.vel.z), rnd(ch.yaw, 1000), rnd(ch === S.M.me ? S.pitch : ch.pitch || 0, 1000), ST.indexOf(ch.state), heldKey(ch), Math.round(ch.hp), Math.round(ch.sh), f];
  }
  function applySnap(ch, a){
    if(!ch || !ch.puppet || !ch.alive) return;
    const st = ST[a[9]] || 'ground', was = ch.state;
    ch.netT = ch.netT || new V3(); ch.netT.set(a[1], a[2], a[3]);
    ch.vel.set(a[4], a[5], a[6]); ch.yaw = a[7]; ch.pitch = a[8];
    if(!ch.netSeen || ch.pos.distanceTo(ch.netT) > 12){ ch.pos.copy(ch.netT); ch.netSeen = true; }
    if(st !== was){
      if(was === 'meteor' && st !== 'meteor'){ if(ch.met){ S.scene.remove(ch.met); disposeTree(ch.met); ch.met = null; } S.M.fx.emit('meteor', ch.netT.clone().add(new V3(0, 1, 0)), 1); Audio.meteorBurst(ch.netT, false); }
      ch.glider.visible = st === 'glide';
      if(st === 'ground') ch.rig.group.rotation.x = 0;
      if(ch.invader && was === 'wait' && st !== 'wait'){ S.M.fx.emit('despawn', ch.netT.clone().add(new V3(0, 1, 0)), 1); Audio.cine('land'); ultimateArrives(ch.netT.clone(), ch.ultLv || 1, ch); }
      ch.state = st;
    }
    // what they're holding (shown in their hands)
    const k = a[10];
    if(k !== ch.netHeld){
      ch.netHeld = k;
      if(!k){ ch.slots[0] = null; ch.sel = 0; }
      else if(k[0] === 'w'){ const [w, r] = k.slice(1).split(':'); if(I.WEAPONS[w]){ ch.slots[0] = { kind: 'weapon', w, r: +r || 0, mag: I.WEAPONS[w].mag }; ch.sel = 1; } }
      else if(k[0] === 'c' && I.CONS[k.slice(1)]){ ch.slots[0] = { kind: 'cons', c: k.slice(1), n: 1 }; ch.sel = 1; }
    }
    ch.hp = a[11]; ch.sh = a[12];
    const f = a[13] | 0;
    ch.onGround = !!(f & 1); ch.reload = f & 2 ? (ch.reload || { fake: true }) : null; ch.using = f & 4 ? (ch.using || { fake: true }) : null; ch.netBuild = !!(f & 8);
    if((f & 16) && ch.swing <= 0) ch.swing = 0.52;
    ch.swim = !!(f & 32);
    ch.speed = Math.hypot(a[4], a[6]);
  }
  function netTick(dt){
    const M = S.M, N = M.net;
    // puppets glide toward where they were last seen, moving the way they were moving
    for(const ch of M.chars){
      if(ch.puppet && ch.human && ch.alive && ch.heardT != null && M.t - ch.heardT > 15){ eliminate(ch, null, 'gone', []); continue; }
      if(!ch.puppet || !ch.alive || !ch.netT) continue;
      if(ch.state !== 'bus') ch.netT.addScaledVector(ch.vel, Math.min(dt, 0.05));
      ch.pos.lerp(ch.netT, 1 - Math.exp(-dt * 14));
    }
    N.sendT -= dt;
    if(N.sendT > 0) return;
    N.sendT = 1 / 15;
    const d = {};
    if(M.me.alive) d.m = snap(M.me);
    if(N.host) d.b = M.chars.filter(c=> c.isBot && c.alive && !c.puppet).map(snap);
    // every couple of seconds the host says who's still in (so a lost message can't leave a ghost behind)
    if(N.host){ N.alT = (N.alT || 0) - 1 / 15; if(N.alT <= 0){ N.alT = 2; d.al = M.chars.filter(c=> c.alive).map(c=> c.netId); d.tm = rnd(M.t, 10); } }
    if(N.out.length){ d.e = N.out; N.out = []; }
    if(d.m || (d.b && d.b.length) || d.e) netSendNow({ t: 'tb_s', d });
  }
  function onNetMsg(msg){
    if(msg.t.slice(0, 5) === 'tb_bg'){ if(TB.BG) TB.BG.onMsg(msg); return; }
    if(msg.t === 'tb_party_go') return;   // (rbx/party.js)
    if(!S || !S.net) return;
    const M = S.M;
    if(msg.t === 'tb_room' || msg.t === 'tb_tick'){ if(msg.t === 'tb_room') S.net.room = msg; else if(S.net.room){ S.net.room.startsIn = msg.startsIn; } renderWait(); return; }
    if(msg.t === 'tb_go'){
      S.net.phase = 'live'; S.net.go = Object.assign({ goAt: performance.now() }, msg);
      $('#tbWait', S.el).hidden = true;
      if(msg.settings.mode !== 'duo') S.ult = msg.settings.mode === 'ult';
      if(!S.mine && msg.settings.mode !== 'duo') S.duo = false;
      // (the iPhone Duo: you blast off out of the lobby first)
      if(msg.settings.mode === 'duo') launchThen(()=> startMatch({ net: S.net.go, instant: true }));
      else startMatch({ net: S.net.go, instant: true });
      return;
    }
    if(msg.t === 'tb_inv_go'){ if(S.net.phase === 'invade') invadeRun(msg); return; }
    if(msg.t === 'tb_inv_none'){ if(S.cineNext) soloRun(S.cineNext); return; }
    if(!M || !M.net || S.net.phase !== 'live') return;
    const N = M.net;
    if(msg.t === 'tb_invader'){ if(msg.p && msg.p.id) invaderComing(msg.p); return; }
    if(msg.t === 'tb_claim'){
      const c = N.claims.get(msg.k);
      if(msg.ok && msg.by === Net.id){ N.claims.delete(msg.k); if(c) c.ok(); return; }
      if(!msg.ok){ N.claims.delete(msg.k); if(c && c.no) c.no(); return; }
      // someone else got it
      N.claims.delete(msg.k);
      takenBy(msg.k);
      return;
    }
    if(msg.t === 'tb_left'){ const ch = N.ids.get(msg.id); if(ch && ch.alive){ ch.puppet = true; eliminate(ch, null, 'left', []); } return; }
    if(msg.t === 'tb_host'){
      N.hostId = msg.id;
      if(msg.id === Net.id && !N.host){
        // the host left: you run the bots now
        N.host = true;
        M.chars.forEach(b=>{
          if(!b.isBot || !b.alive) return;
          b.puppet = false; b.vel.set(0, 0, 0);
          const it = b.slots[0];
          if(it && it.kind === 'weapon'){ b.ammo[I.WEAPONS[it.w].ammo] = Math.max(b.ammo[I.WEAPONS[it.w].ammo], 60); }
          b.mats.wood = Math.max(b.mats.wood, 40);
          if(b.bot){ b.bot.enemy = null; b.bot.goal = null; }
        });
        pushFeed('You are now running the bots', true);
      }
      return;
    }
    if(msg.t !== 'tb_s') return;
    const d = msg.d || {};
    if(d.m && d.m[0] === msg.from){ const ch = N.ids.get(d.m[0]); if(ch) ch.heardT = M.t; applySnap(ch, d.m); }
    if(d.al && msg.from === N.hostId){ const inn = new Set(d.al); M.chars.forEach(ch=>{ if(ch.alive && ch.puppet && !inn.has(ch.netId) && !(ch.addedT != null && M.t - ch.addedT < 8)) eliminate(ch, null, 'gone', []); }); }
    if(d.b && msg.from === N.hostId) d.b.forEach(a=> applySnap(N.ids.get(a[0]), a));
    (d.e || []).forEach(e=>{ try{ netEvent(e, msg.from); }catch(err){} });
  }
  // (anti-cheat, on every screen: a hit only counts from someone who's really in the match, alive,
  // in range, as themselves — or the host's bots — and no harder or faster than a weapon can)
  function speaksFor(from, id){ const N = S.M.net, ch = N.ids.get(id); return !!ch && (id === from || (ch.isBot && from === N.hostId)) ? ch : null; }
  function hitOk(e, from){
    const M = S.M, by = from === '' ? M.net.ids.get(e[5]) : speaksFor(from, e[5]), target = M.net.ids.get(e[1]), dmg = +e[2];
    if(!by || !target || !by.alive || offPlay(by) || !(dmg > 0 && dmg <= 380)) return false;
    if(by.pos.distanceTo(target.pos) > 700) return false;
    const b = by.acDmg = by.acDmg || { t: 1100, at: M.t };
    b.t = Math.min(1100, b.t + (M.t - b.at) * 700); b.at = M.t;
    if(b.t < dmg) return false;
    b.t -= dmg; return true;
  }
  function netEvent(e, from){
    const M = S.M, N = M.net, who = (id)=> N.ids.get(id) || null;
    switch(e[0]){
      case 'hit': { const ch = who(e[1]); if(ch && !ch.puppet && ch.alive && hitOk(e, from)) damage(ch, +e[2] || 0, who(e[5]), e[4] || '', !!e[3]); break; }
      case 'el': { const ch = who(e[1]); if(ch && ch.puppet && ch.alive && (from === '' || speaksFor(from, e[1]))) eliminate(ch, who(e[2]), e[3], e[4] || []); break; }
      case 'pk': spawnNet(e[1]); break;
      case 'ch': { const c = M.chests[e[1]]; if(c){ const was = c.open; if(!c.open) chestLid(c); (e[2] || []).forEach(spawnNet); if(c.pos.distanceTo(M.me.pos) < 30) Audio.chestOpen(); if(c.vault != null && !was && !S.silent) vaultOpened(c, null); } break; }
      case 'bx': { const b = M.boxes[e[1]]; if(b){ if(!b.open){ b.open = true; S.scene.remove(b.mesh); } (e[2] || []).forEach(spawnNet); } break; }
      case 'bd': { const sp = e[1]; if(sp && MATS_OK[sp.mat] && !M.sys.pieces.has(M.sys.keyOf(sp))){ M.sys.add(sp, true, 'net'); Audio.build(sp.mat, new V3((sp.i + 0.5) * C, sp.j * L + 1, (sp.k + 0.5) * C), false); } break; }
      case 'pd': { const p = M.sys.pieces.get(e[1]); if(p) M.sys.damage(p, +e[2] || 0); break; }
      case 'od': { const o = M.objs.list[e[1]]; if(o && !o.gone) M.objs.damage(o, +e[2] || 0); break; }
      case 'sh': {
        if(!speaksFor(from, e[1])) break;
        const ch = who(e[1]), mz = new V3(e[4], e[5], e[6]), ends = e[7] || [];
        for(let n = 0; n + 2 < ends.length; n += 3) tracer(mz, new V3(ends[n], ends[n + 1], ends[n + 2]), e[3] | 0);
        M_fx('flash', mz); if(I.WEAPONS[e[2]]) Audio.shot(e[2], mz, false);
        if(ch) ch.fireCd = 0.1;
        break;
      }
      case 'iv': { const ch = N.ids.get(from); if(ch && ch.alive){ invaderBeam(ch, +e[1] || 0, +e[2] || 0); if(e[3] === 1){ duoSkin(ch); pushFeed(`📱 <b>${esc(ch.name)}</b> is coming as an <b>iPhone Duo</b>!`, false); } } break; }
      case 'rk': {
        const ch = speaksFor(from, e[1]); if(!ch) break;
        const wk = I.WEAPONS[e[9]] && I.WEAPONS[e[9]].projectile ? e[9] : 'rocket', def = I.WEAPONS[wk], mz = new V3(e[3], e[4], e[5]), dir = new V3(e[6], e[7], e[8]).normalize();
        fireRocket(ch, mz, dir, def, { r: e[2] | 0 }, wk); Audio.shot(wk, mz, false);
        break;
      }
    }
  }
  const MATS_OK = { wood: 1, brick: 1, metal: 1 };
  // a real player's look, from what the server says about them
  function remoteRig(e){
    const av = e.avatar || {};
    const skins = typeof SKIN_TONES !== 'undefined' ? SKIN_TONES : ['#f0c08a'], shirts = typeof OUTFIT_COLORS !== 'undefined' ? OUTFIT_COLORS : ['#3498db'], pants = typeof TRIM_COLORS !== 'undefined' ? TRIM_COLORS : ['#2c3e50'];
    const rig = buildAvatar({ skin: av.skin || skins[1] || skins[0], shirt: av.shirt || shirts[0], pants: av.pants || pants[0], accessories: av.accessories || [], face: av.face || null, animPack: av.animPack || null });
    try{
      if((av.customSkin === 'uploaded' || /^ugc_\d+$/.test(av.customSkin || '')) && av.uploadedAvatarUrl) attachUploadedAvatar(rig, av.uploadedAvatarUrl);
      else if(av.customSkin && av.customSkin !== 'admin' && av.customSkin !== 'uploaded' && typeof attachSkin === 'function') attachSkin(rig, av.customSkin);
      else if(e.isAdmin && typeof attachAdminSkin === 'function') attachAdminSkin(rig);
    }catch(err){}
    rig.group.rotation.order = 'YXZ';
    return rig;
  }
  // Real players have their name over them: big enough to read, up to 130 m away, when there's nothing in
  // between. Your party's names are green, with how far away they are, and show through walls.
  const isMate = (id)=> !!id && !!(window.NeoParty && NeoParty.has(id)) && id !== myNetId();
  function addNameTag(ch){
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, fog: false }));
    sp.scale.set(3.2, 0.6, 1); sp.position.y = 2.85; sp.renderOrder = 9;
    ch.rig.group.add(sp); ch.tag = sp; ch.tagCv = cv; ch.tagKey = null; drawTag(ch, false, 0);
  }
  function drawTag(ch, mate, d){
    const key = ch.name + '|' + mate + '|' + (mate ? d : ''); if(ch.tagKey === key) return; ch.tagKey = key;
    const cv = ch.tagCv, x = cv.getContext('2d'); x.clearRect(0, 0, 512, 96); x.font = '900 46px "Nunito Sans", sans-serif'; x.textBaseline = 'middle';
    let n = String(ch.name); while(n.length > 3 && x.measureText(n).width > (mate ? 300 : 420)) n = n.slice(0, -2) + '…';
    const a = (mate ? '👥 ' : '') + n, b = mate ? '  ' + d + ' m' : '', wa = x.measureText(a).width, wb = b ? x.measureText(b).width : 0, w = Math.min(508, wa + wb + 44), l = 256 - w / 2;
    x.fillStyle = mate ? 'rgba(18,92,44,0.88)' : 'rgba(10,12,30,0.78)'; x.strokeStyle = mate ? '#7dff9b' : 'rgba(255,255,255,0.55)'; x.lineWidth = 4; x.beginPath(); if(x.roundRect) x.roundRect(l, 12, w, 72, 24); else x.rect(l, 12, w, 72); x.fill(); x.stroke();
    x.textAlign = 'left'; x.fillStyle = '#ffffff'; x.fillText(a, l + 22, 50); if(b){ x.fillStyle = '#b6ffc6'; x.fillText(b, l + 22 + wa, 50); }
    ch.tag.material.map.needsUpdate = true;
  }
  function tagsTick(){
    const M = S.M, cam = S.camera; if(!M.net || M.bg) return;
    for(const ch of M.chars){
      if(!ch.tag) continue; const mate = isMate(ch.netId), d = ch.pos.distanceTo(cam.position), sp = ch.tag, m = sp.material;
      sp.visible = ch.alive && (mate || d < 130); if(!sp.visible) continue;
      if(m.depthTest === mate){ m.depthTest = !mate; m.needsUpdate = true; sp.renderOrder = mate ? 12 : 9; }
      drawTag(ch, mate, Math.max(1, d < 30 ? Math.round(d) : Math.round(d / 5) * 5));
      // (the same size on your screen from about 9 m out, so it can be read)
      const k = Math.max(0.9, Math.min(mate ? 60 : 13, d / (mate ? 8 : 9.5))); sp.scale.set(3.2 * k, 0.6 * k, 1); sp.position.y = 2.5 + 0.38 * k; m.opacity = mate ? 1 : clamp((130 - d) / 30, 0, 1);
    }
  }
  // ---- who's in this match (hold Tab, or tap 👥): real players first, your party on top
  const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], dirTo = (a, b)=> COMPASS[((Math.round(Math.atan2(b.x - a.x, -(b.z - a.z)) / (Math.PI / 4)) % 8) + 8) % 8];
  function matchName(){ const M = S.M; if(!M) return ''; if(M.bg) return MODE_NAME.bg; const mode = M.duo ? 'duo' : M.ult ? 'ult' : 'classic', bots = M.net ? S.net && S.net.go ? S.net.go.settings.bots : M.botLevel : M.botLevel; return MODE_NAME[mode] + ' · ' + (M.net ? 'Online' : 'Solo') + ' · ' + botsName(bots); }
  function rosterHtml(full){
    const M = S.M, me = M.me, hum = M.chars.filter(c=> !c.isBot), bots = M.chars.filter(c=> c.isBot), rank = (c)=> c === me ? 0 : isMate(c.netId) ? 1 : 2;
    hum.sort((a, b)=> rank(a) - rank(b) || (b.alive - a.alive) || b.kills - a.kills);
    const row = (c)=>{ const mate = isMate(c.netId), k = c === me ? M.kills : c.kills; return `<div class="rw${c === me ? ' me' : mate ? ' mate' : ''}${c.alive ? '' : ' out'}"><i>${c.alive ? '●' : '✕'}</i><b>${mate ? '👥 ' : ''}${esc(c.name)}${c === me ? ' <small>(you)</small>' : ''}</b><span>${c.alive ? mate ? Math.round(c.pos.distanceTo(me.pos)) + ' m ' + dirTo(me.pos, c.pos) : 'in' : c.place ? 'out · #' + c.place : 'out'}</span><em>🎯 ${k}</em></div>`; };
    return `${full ? `<h3>${esc(matchName())}</h3>` : ''}<div class="hd">${hum.length} real player${hum.length === 1 ? '' : 's'}${bots.length ? ` · ${bots.length} bots` : ''} · <b>${M.alive}</b> still in</div>${hum.map(row).join('')}${bots.length ? `<div class="rw bots"><i>🤖</i><b>${esc(botsName(M.botLevel))}</b><span>${bots.filter(c=> c.alive).length} still in</span><em></em></div>` : ''}`;
  }
  // every match starts with a clean screen: nothing the last one was saying is left on it
  function freshHud(){
    const q = (s)=> $(s, S.el); ['#tbBus', '#tbLand', '#tbMates', '#tbUse', '#tbPrompt', '#tbScope', '#tbSpec', '#tbBuildBar', '#tbUltChip', '#tbPluschip', '#tbRoster'].forEach(s=>{ const e = q(s); if(e){ e.hidden = true; e._h = null; } });
    ['#tbBus', '#tbLand', '#tbMates', '#tbStormMsg', '#tbMsg', '#tbWName', '#tbAmmo', '#tbPrompt', '#tbFeed', '#tbDmgs'].forEach(s=>{ const e = q(s); if(e) e.innerHTML = ''; }); q('#tbBus').className = 'tb-bus'; q('#tbMsg').className = 'tb-msg'; q('#tbHit').className = 'tb-hit'; q('#tbHurt').className = 'tb-hurt'; q('#tbStormFx').classList.remove('on');
    S.msgT = 0; S.scoped = false; S.rosterOn = false; S.whoT = 0;
  }
  function showRoster(on){ if(!S) return; on = !!on && S.mode === 'match' && !!S.M && !S.M.bg; S.rosterOn = on; const el = $('#tbRoster', S.el); el.hidden = !on; if(on) el.innerHTML = rosterHtml(true); }
  function whoTick(dt){
    const M = S.M; S.whoT = (S.whoT || 0) - dt; if(S.whoT > 0) return; S.whoT = 0.25;
    const w = $('#tbWho', S.el); w.hidden = !!M.bg || (!M.net && !S.touch); if(!w.hidden) $('#tbWhoN', S.el).textContent = M.chars.filter(c=> !c.isBot && c.alive).length;
    if(S.rosterOn){ const el = $('#tbRoster', S.el), h = rosterHtml(true); if(el._h !== h){ el._h = h; el.innerHTML = h; } }
    // your party, always in the corner of your eye
    const mates = M.net && !M.bg ? M.chars.filter(c=> c !== M.me && isMate(c.netId)) : [], el = $('#tbMates', S.el); el.hidden = !mates.length; if(!mates.length) return;
    const c = M.me.pos, h = mates.map(m=>{ const a = -(Math.atan2(m.pos.x - c.x, m.pos.z - c.z) - S.yaw); return `<div class="${m.alive ? '' : 'out'}"><i style="transform:rotate(${Math.round(a * 57.3)}deg)">▲</i><b>${esc(m.name)}</b><span>${m.alive ? m.state === 'bus' || m.state === 'wait' ? 'dropping' : Math.round(m.pos.distanceTo(c)) + ' m' : 'out'}</span></div>`; }).join(''); if(el._h !== h){ el._h = h; el.innerHTML = h; }
  }
  function drawMatesOn(x, toPx, big, size){
    const M = S.M; if(!M.net) return; for(const m of M.chars){ if(m === M.me || !m.alive || !isMate(m.netId)) continue; let [a, b] = toPx(m.pos.x, m.pos.z); if(!big){ a = clamp(a, 9, size - 9); b = clamp(b, 9, size - 9); }
      x.fillStyle = '#3fe070'; x.strokeStyle = '#06240f'; x.lineWidth = big ? 3 : 2; x.beginPath(); x.arc(a, b, big ? 10 : 7, 0, TAU); x.fill(); x.stroke(); if(big){ x.font = '900 18px "Nunito Sans", sans-serif'; x.textAlign = 'center'; x.lineWidth = 5; x.strokeStyle = 'rgba(0,0,0,0.75)'; x.strokeText(m.name, a, b - 16); x.fillStyle = '#b6ffc6'; x.fillText(m.name, a, b - 16); } }
  }
  function renderMusic(){ const b = $('#tbMusicBtn', S.el); b.textContent = S.music ? '🎵' : '🔇'; b.classList.toggle('off', !S.music); b.title = 'Lobby music: ' + (S.music ? 'on' : 'off'); }
  // matchmaking: find (or open) an online match and wait for it to start
  function goOnline(){
    $('#tbOnMsg', S.el).hidden = true;
    if(typeof Net === 'undefined' || !Net.connected || typeof netSend !== 'function'){
      const m = $('#tbOnMsg', S.el); m.hidden = false; m.textContent = "Can't reach the Neoblox server right now — try again in a moment, or play Solo.";
      return;
    }
    S.net = { phase: 'queue', room: null };
    netSendNow({ t: 'tb_queue', mode: pickedMode(), bots: pickedBots() });
    renderWait();
  }
  function netLeave(){
    if(!S || !S.net) return;
    netSendNow({ t: 'tb_leave' });
    S.net = null;
    const w = $('#tbWait', S.el); if(w){ w.hidden = true; w._h = null; }
  }
  // (drawn again only when something in it changed — the seconds tick on their own — so a button is never
  // swapped for a new one while you're pressing it)
  function renderWait(){
    const el = $('#tbWait', S.el); if(!el || !S.net || S.net.phase === 'live') return;
    if(!el._w){ el._w = true; el.addEventListener('click', (e)=>{ const b = e.target.closest('[data-w]'); if(!b || b.disabled || !S.net) return; Audio.ui(); if(b.dataset.w === 'start'){ netSendNow({ t: 'tb_start' }); b.textContent = 'STARTING…'; } else { netLeave(); ownSettings(); refreshLobby(); } }); }
    el.hidden = false;
    const room = S.net.room; let h, secs = 0;
    if(!room){ h = `<div class="tb-wpanel"><h2>🌐 ONLINE</h2><div class="tb-spin"></div><p>Finding a match…</p><div class="row"><button class="tb-btn ghost" data-w="leave">Cancel</button></div></div>`; }
    else {
      const host = room.host === Net.id, n = room.players.length; secs = Math.ceil((room.startsIn || 0) / 1000);
      const none = room.settings.bots === 'none', lv = TB.Bots.LEVELS[room.settings.bots] || TB.Bots.LEVELS.normal, canGo = !none || n >= 2;
      h = `<div class="tb-wpanel"><h2>${inParty() ? '👥 PARTY MATCH' : '🌐 ONLINE MATCH'}</h2>
        <div class="set"><span>${MODE_NAME[room.settings.mode] || MODE_NAME.classic}</span><span>${none ? '🚫 No bots · real players only' : '🤖 ' + esc(lv.name) + ' bots'}</span></div>
        <div class="who">${room.players.map(p=> `<div class="pl${p.id === Net.id ? ' me' : isMate(p.id) ? ' mate' : ''}">${p.id === room.host ? '👑 ' : ''}${esc(p.name)}${p.id === Net.id ? ' <small>(you)</small>' : isMate(p.id) ? ' <small>(party)</small>' : ''}</div>`).join('')}${(room.coming || []).map(p=> `<div class="pl soon">⏳ ${esc(p.name)} <small>on the way…</small></div>`).join('')}</div>
        <div class="cnt">${none ? (n < 2 ? `<b>${n}</b> player · waiting for someone else to join…` : `<b>${n}</b> players · starting in <b class="secs"></b>`) : `<b>${n}</b> player${n === 1 ? '' : 's'} + <b>${Math.max(0, 24 - n)}</b> bots · starting in <b class="secs"></b>`}</div>
        <div class="row">${host ? `<button class="tb-play small" data-w="start"${canGo ? '' : ' disabled'}>START NOW</button>` : '<span class="hint">The host can start early</span>'}<button class="tb-btn ghost" data-w="leave">Leave</button></div></div>`;
    }
    if(el._h !== h){ el._h = h; el.innerHTML = h; } const q = $('.secs', el); if(q) q.textContent = secs + 's';
  }

  // ------------------------------------------------------------------ ULTIMATE: the purple meteor drop
  function launchMeteor(ch){
    const M = S.M;
    ch.state = 'meteor';
    ch.met = TB.Real.meteor(); S.scene.add(ch.met);
    if(ch === M.me) ch.met.userData.trail.scale.set(0.7, 0.25, 0.7);
    // a little sideways momentum toward where it's headed
    const tx = ch.isBot ? ch.bot.target.x : ch.pos.x, tz = ch.isBot ? ch.bot.target.z : ch.pos.z;
    const dx = tx - ch.pos.x, dz = tz - ch.pos.z, d = Math.hypot(dx, dz) || 1;
    ch.vel.set(dx / d * MET_SPEED * 0.6, -36, dz / d * MET_SPEED * 0.6);
    ch.rig.group.visible = false;
    if(ch === M.me){ Audio.meteor(true); S.shake = 0.5; }
  }
  function moveMeteor(ch, dt, wx, wz, boost){
    const v = ch.vel;
    v.x = lerp(v.x, wx * MET_SPEED, 1 - Math.exp(-dt * 1.5)); v.z = lerp(v.z, wz * MET_SPEED, 1 - Math.exp(-dt * 1.5));
    v.y = lerp(v.y, boost ? -72 : -46, 1 - Math.exp(-dt * 1.8));
    ch.pos.addScaledVector(v, dt);
    const rr = Math.hypot(ch.pos.x, ch.pos.z); if(rr > W.WORLD_R){ ch.pos.x *= W.WORLD_R / rr; ch.pos.z *= W.WORLD_R / rr; }
    const g = Math.max(W.SEA, groundY(ch.pos.x, ch.pos.z, ch.pos.y));
    if(ch.pos.y - g < MET_BURST) burstMeteor(ch);
    ch.speed = Math.hypot(v.x, v.z);
  }
  function burstMeteor(ch){
    const M = S.M, at = ch.pos.clone().add(new V3(0, 1, 0));
    M.fx.emit('meteor', at, 1);
    Audio.meteorBurst(at, ch === M.me);
    if(ch.met){ S.scene.remove(ch.met); disposeTree(ch.met); ch.met = null; }
    ch.state = 'glide'; ch.glider.visible = true; ch.rig.group.visible = true;
    ch.vel.x *= 0.45; ch.vel.z *= 0.45; ch.vel.y = 4;
    if(ch === M.me){ Audio.meteor(false); Audio.glider(); Audio.sky(true); S.shake = 0.9; S.flash = 0.4; $('#tbBus', S.el).hidden = true; }
    else if(S.camera && at.distanceTo(S.camera.position) < 120) S.shake = Math.max(S.shake || 0, 0.25);
  }
  function updateMeteors(dt){
    const M = S.M;
    for(const ch of M.chars){
      if(ch.state === 'wait' && M.t >= ch.meteorAt && !ch.puppet) launchMeteor(ch);
      if(ch.puppet && ch.state === 'meteor' && !ch.met && ch.alive){ ch.met = TB.Real.meteor(); S.scene.add(ch.met); }
      const m = ch.met; if(!m) continue;
      if(ch.state !== 'meteor' || !ch.alive){ S.scene.remove(m); disposeTree(m); ch.met = null; continue; }
      const u = m.userData;
      m.position.copy(ch.pos).add(_v.set(0, 1, 0));
      u.rock.rotation.x += dt * 2.3; u.rock.rotation.z += dt * 1.7;
      _v.copy(ch.vel).negate(); if(_v.lengthSq() > 0.01) u.trail.quaternion.setFromUnitVectors(_UP, _v.normalize());
      u.glow.material.opacity = 0.8 + Math.random() * 0.2; u.core.scale.setScalar(3.8 + Math.random() * 0.8);
      ch.metFx = (ch.metFx || 0) - dt;
      if(ch.metFx <= 0){ ch.metFx = ch === M.me ? 0.03 : 0.09; M.fx.emit('mtrail', ch.pos.clone().add(_v2.set(0, 1, 0)), 1); }
    }
  }

  function makeChar(id, name, isBot, r, rigIn){
    const rig = rigIn || makeRig(isBot, r);
    S.scene.add(rig.group);
    rig.group.traverse(o=>{ if(o.isMesh) o.castShadow = true; });
    const ch = {
      id, name, isBot, rig, pos: new V3(), vel: new V3(), yaw: 0, pitch: 0, onGround: false, hp: 100, sh: 0, alive: true, state: 'bus',
      slots: [null, null, null, null, null], sel: 0, ammo: { light: 0, medium: 0, heavy: 0, shells: 0, rockets: 0 }, mats: { wood: 0, brick: 0, metal: 0 },
      fireCd: 0, reload: null, bloom: 0, ads: false, using: null, kills: 0, dmgDealt: 0, swing: 0, speed: 0, fallTop: 0, airT: 0, hurtT: -9, lastHitBy: null, place: 0,
      gun: null, gunKey: '', aimPt: new V3(), met: null, meteorAt: 0,
    };
    ch.pick = I.pickaxeMesh(); S.scene.add(ch.pick); ch.pick.visible = false;
    ch.glider = makeGlider(); ch.glider.visible = false; rig.group.add(ch.glider);
    return ch;
  }
  function dropNow(ch, at){
    ch.state = 'ground'; ch.pos.set(at.x, W.height(at.x, at.z) + 0.1, at.z); ch.rig.group.visible = true;
  }
  function later(sec, fn){ const M = S.M; M.later.push({ at: M.t + sec, fn: ()=>{ if(S && S.M === M) fn(); } }); }
  function held(ch){ return ch.sel > 0 ? ch.slots[ch.sel - 1] : null; }
  function curWeapon(ch){ const it = held(ch); return it && it.kind === 'weapon' ? it : null; }

  // ------------------------------------------------------------------ moving: walking, falling, skydiving, gliding
  function groundY(x, z, feet){
    const M = S.M;
    let g = W.height(x, z);
    // (the iPhone Duo: once you've fallen past its edge, it's not under your feet any more)
    if(M.arena && feet < -1) g = -5000;
    const b = M.sys.groundAt(x, z, feet, STEP, RAD); if(b.y > g) g = b.y;
    const o = M.objs.groundAt(x, z, feet, STEP, RAD); if(o > g) g = o;
    return g;
  }
  // wish: {x, z} world direction scaled 0..1
  // deep water: you swim along the top (slower, no jumping, no weapons or building)
  const SWIM_Y = W.SEA - 1.3;
  function moveGround(ch, dt, wx, wz, speed, jump){
    const M = S.M, v = ch.vel;
    const acc = ch.onGround ? 70 : 14;
    if(ch.swim){ speed = Math.min(speed, 4.2); jump = false; }
    const tx = wx * speed, tz = wz * speed;
    let dx = tx - v.x, dz = tz - v.z; const dl = Math.hypot(dx, dz), mx = acc * dt;
    if(dl > mx){ dx *= mx / dl; dz *= mx / dl; }
    v.x += dx; v.z += dz;
    if(jump && ch.onGround){ v.y = JUMP; ch.onGround = false; ch.fallTop = ch.pos.y; }
    if(!ch.onGround) v.y = Math.max(-60, v.y - GRAV * dt);
    const steps = Math.max(1, Math.ceil(Math.hypot(v.x, v.z, v.y) * dt / 0.3));
    const h = dt / steps;
    const wasGround = ch.onGround;
    for(let s = 0; s < steps; s++){
      const ox = ch.pos.x, oz = ch.pos.z;
      ch.pos.x += v.x * h; ch.pos.z += v.z * h; ch.pos.y += v.y * h;
      // walls, trees, rocks, cars
      M.sys.pushOut(ch.pos, RAD, ch.pos.y, ch.pos.y + HEIGHT);
      M.objs.pushOut(ch.pos, RAD, ch.pos.y);
      // the edge of the world
      const er = Math.hypot(ch.pos.x, ch.pos.z); if(er > W.WORLD_R + 40){ ch.pos.x = ox; ch.pos.z = oz; v.x *= -0.2; v.z *= -0.2; }
      // the sea: deep water is swum on top of
      const g0 = groundY(ch.pos.x, ch.pos.z, ch.pos.y), deep = g0 < SWIM_Y && !M.arena, g = deep ? SWIM_Y : g0;
      ch.swim = deep && ch.pos.y <= SWIM_Y + 0.6;
      if(ch.pos.y <= g + 0.001 || (wasGround && v.y <= 0 && ch.pos.y - g < 0.45)){
        if(!ch.onGround && !deep) land(ch, -v.y);
        if(!ch.onGround && deep && -v.y > 6) S.M.fx.emit('hit', ch.pos.clone().add(new V3(0, 1.1, 0)), 1, 0xdff4ff);
        ch.pos.y = g; if(v.y < 0) v.y = 0; ch.onGround = true;
      } else if(ch.onGround && v.y <= 0){ ch.onGround = false; ch.fallTop = ch.pos.y; }
      const ceil = M.sys.ceilingAt(ch.pos.x, ch.pos.z, ch.pos.y, ch.pos.y + HEIGHT, RAD);
      if(ch.pos.y + HEIGHT > ceil && v.y > 0){ ch.pos.y = ceil - HEIGHT; v.y = 0; }
    }
    if(!ch.onGround) ch.fallTop = Math.max(ch.fallTop, ch.pos.y);
    ch.speed = Math.hypot(v.x, v.z);
  }
  function land(ch, impact){
    if(impact > 22){ const d = Math.round((impact - 22) * 5); damage(ch, d, null, 'fall', false, true); }
    if(!ch.isBot && impact > 8) Audio.land(Math.min(1, impact / 25));
  }
  function moveSky(ch, dt, wx, wz, dive, deploy){
    const v = ch.vel, gy = W.height(ch.pos.x, ch.pos.z), above = ch.pos.y - Math.max(gy, W.SEA);
    if(ch.state === 'sky'){
      const hs = dive ? 22 : 11, vy = dive ? -30 : -19;
      v.x = lerp(v.x, wx * hs, 1 - Math.exp(-dt * 1.8)); v.z = lerp(v.z, wz * hs, 1 - Math.exp(-dt * 1.8)); v.y = lerp(v.y, vy, 1 - Math.exp(-dt * 2.2));
      if(above < 28 || (deploy && above < 60)){ ch.state = 'glide'; ch.glider.visible = true; if(!ch.isBot) Audio.glider(); }
    } else {
      // (a wave throwing you out of the sea: up first, then down like any glide)
      const hs = ch.waveV || 17, vy = ch.boost > 0 ? 22 : -10 - (dive ? 7 : 0); if(ch.boost > 0) ch.boost -= dt;
      v.x = lerp(v.x, wx * hs, 1 - Math.exp(-dt * 1.3)); v.z = lerp(v.z, wz * hs, 1 - Math.exp(-dt * 1.3)); v.y = lerp(v.y, vy, 1 - Math.exp(-dt * 2));
    }
    ch.pos.addScaledVector(v, dt);
    // gliders don't go through walls or trees either
    S.M.sys.pushOut(ch.pos, RAD, ch.pos.y, ch.pos.y + HEIGHT); S.M.objs.pushOut(ch.pos, RAD, ch.pos.y);
    // stay over the world
    const rr = Math.hypot(ch.pos.x, ch.pos.z); if(rr > W.WORLD_R){ ch.pos.x *= W.WORLD_R / rr; ch.pos.z *= W.WORLD_R / rr; }
    const g = groundY(ch.pos.x, ch.pos.z, ch.pos.y);
    if(ch.pos.y <= g + 0.05){
      ch.pos.y = g; ch.state = 'ground'; ch.onGround = true; ch.glider.visible = false; ch.waveV = 0; v.set(0, 0, 0); ch.rig.group.rotation.x = 0;
      if(!ch.isBot){ Audio.land(0.5); Audio.sky(false); }
    }
    ch.speed = Math.hypot(v.x, v.z);
  }

  // ---- where you're going to land: on land, or in the sea — and which way the nearest land is
  function nearestLand(x, z){ const ok = S.M.arena ? (a, b)=> W.inside(a, b) > 8 : (a, b)=> W.onLand(a, b) && W.inside(a, b) > 14 && W.height(a, b) > W.SEA + 0.3;   // (well up the beach, not the waterline)
    for(let r = 0; r <= 900; r += r < 120 ? 12 : 30) for(let n = 0; n < 24; n++){ const a = n * TAU / 24, q = x + Math.sin(a) * r, w = z + Math.cos(a) * r; if(ok(q, w)) return { x: q, z: w, d: r }; if(!r) break; } return null; }
  function landing(me, dt){
    const M = S.M; if(M.bg) return null; const L = M.land = M.land || { t: 0 }; L.t -= dt; if(L.t > 0) return L; L.t = 0.15;
    const gy = Math.max(W.height(me.pos.x, me.pos.z), W.SEA, M.arena ? 0 : -1e9), T = Math.max(0, me.pos.y - gy) / Math.max(9, -me.vel.y), x = me.pos.x + me.vel.x * T, z = me.pos.z + me.vel.z * T;
    L.x = x; L.z = z; L.wet = M.arena ? W.inside(x, z) < 3 : !W.onLand(x, z) || W.height(x, z) < W.SEA - 0.9; L.over = M.arena ? W.inside(me.pos.x, me.pos.z) < 8 : !W.onLand(me.pos.x, me.pos.z); L.near = L.wet || L.over ? nearestLand(me.pos.x, me.pos.z) : null;
    if(L.near){ const dx = L.near.x - me.pos.x, dz = L.near.z - me.pos.z, d = Math.hypot(dx, dz) || 1; L.to = { x: dx / d, z: dz / d }; L.d = Math.round(d); } else L.to = null;
    return L;
  }
  // a ring on the ground under you: green, or red over the sea
  function landTick(){
    const M = S.M, me = M.me, el = $('#tbLand', S.el), air = me.alive && !M.bg && (me.state === 'sky' || me.state === 'glide' || me.state === 'meteor'), L = air ? me.state === 'meteor' ? landing(me, 0.02) : M.land : null; let h = '';
    if(L && L.x !== undefined){
      if(!M.ring){ M.ring = new THREE.Group(); const g = new THREE.RingGeometry(1.7, 2.3, 40), d = new THREE.CircleGeometry(0.35, 16); g.rotateX(-Math.PI / 2); d.rotateX(-Math.PI / 2); const m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false }); M.ring.add(new THREE.Mesh(g, m), new THREE.Mesh(d, m)); M.ring.children.forEach(q=> q.renderOrder = 11); S.scene.add(M.ring); }
      M.ring.visible = true; M.ring.children[0].material.color.setHex(L.wet ? 0xff4d4d : 0x7dff9b); M.ring.position.set(L.x, (M.arena ? 0 : Math.max(W.height(L.x, L.z), W.SEA)) + 0.25, L.z); M.ring.scale.setScalar(clamp(S.camera.position.distanceTo(M.ring.position) / 26, 1, 9) * (1 + Math.sin(S.t * 6) * 0.06));
      if(L.wet && L.to){ const a = -(Math.atan2(L.to.x, L.to.z) - S.yaw); h = `<i style="transform:rotate(${Math.round(a * 57.3)}deg)">▲</i><b>${M.arena ? 'Off the edge!' : 'You\'re heading for the sea'}</b><small>${M.arena ? 'Steer back' : 'Land is ' + L.d + ' m this way'}</small>`; }
    } else if(M.ring) M.ring.visible = false;
    if(!h && me.alive && me.swim && !M.bg){ const w = Math.ceil((me.waveAt || 0) - M.t); h = `<i>🌊</i><b>${w > 0 ? 'Next wave in ' + w + 's' : S.touch ? 'Tap ⤒ to ride a wave' : 'Press SPACE to ride a wave'}</b><small>It throws you back towards land</small>`; }
    if(el._h !== h){ el._h = h; el.innerHTML = h; el.hidden = !h; el.classList.toggle('warn', /edge|sea</.test(h)); }
  }
  function rideWave(me){
    const M = S.M, n = nearestLand(me.pos.x, me.pos.z), a = n ? Math.atan2(n.x - me.pos.x, n.z - me.pos.z) : S.yaw; S.jumpPressed = false; me.waveAt = M.t + 4;
    me.swim = false; me.onGround = false; me.state = 'glide'; me.glider.visible = true; me.boost = 1.7; me.pos.y += 0.6; const v = me.waveV = n ? clamp((Math.hypot(n.x - me.pos.x, n.z - me.pos.z) + 8) / 6, 10, 26) : 17; me.vel.set(Math.sin(a) * v, 16, Math.cos(a) * v); if(M.land) M.land.t = 0;
    for(let i = 0; i < 5; i++) M.fx.emit('hit', me.pos.clone().add(new V3((Math.random() - 0.5) * 2, 0.6, (Math.random() - 0.5) * 2)), 1, 0xdff4ff); Audio.wave();
  }

  // ------------------------------------------------------------------ the storm
  function makeStormMesh(){
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      uniforms: { t: { value: 0 } },
      vertexShader: 'varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float t; varying vec2 vUv; varying vec3 vP;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main(){
          vec2 p = vec2(vUv.x * 60.0, vUv.y * 8.0 - t * 0.35);
          float c = n(p) * 0.6 + n(p * 2.3 + t * 0.2) * 0.4;
          float streak = smoothstep(0.55, 0.9, n(vec2(vUv.x * 140.0, vUv.y * 2.0 - t * 1.4)));
          vec3 col = mix(vec3(0.35, 0.12, 0.65), vec3(0.75, 0.45, 1.0), c) + streak * 0.35;
          float a = (0.32 + c * 0.28 + streak * 0.2) * smoothstep(0.0, 0.05, vUv.y) * (1.0 - smoothstep(0.85, 1.0, vUv.y));
          gl_FragColor = vec4(col, a);
        }`,
    });
    const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 420, 96, 1, true), mat);
    m.position.y = 190; m.renderOrder = 5;
    return m;
  }
  function pickNextCenter(st, rNext){
    const M = S.M;
    for(let n = 0; n < 60; n++){
      // (its own dice, so the storm goes to the same places on everyone's screen in an online match)
      const a = M.stormR() * TAU, d = M.stormR() * Math.max(0, st.r - rNext) * 0.9;
      const x = st.cx + Math.cos(a) * d, z = st.cz + Math.sin(a) * d;
      if(W.onLand(x, z) || n > 50) return { cx: x, cz: z };
    }
    return { cx: st.cx, cz: st.cz };
  }
  function updateStorm(dt){
    const M = S.M, st = M.storm, t = M.t;
    const PH = M.phases || PHASES, next = PH[st.idx + 1];
    if(next && t >= next.show && !st.next){
      st.next = Object.assign({ r: next.r }, pickNextCenter(st, next.r));
      if(st.idx >= 0) message('STORM EYE FORMING', '', 3); else banner('THE STORM IS COMING', 'Get inside the white circle on the map', 3);
      Audio.stormWarn();
    }
    if(next && t >= next.start){
      const k = clamp((t - next.start) / next.dur, 0, 1);
      if(!st.shrinking){ st.shrinking = true; st.from = { cx: st.cx, cz: st.cz, r: st.r }; message('THE STORM EYE IS SHRINKING', '', 3); Audio.stormWarn(); }
      st.cx = lerp(st.from.cx, st.next.cx, k); st.cz = lerp(st.from.cz, st.next.cz, k); st.r = lerp(st.from.r, st.next.r, k);
      st.dmg = next.dmg;
      if(k >= 1){ st.idx++; st.shrinking = false; st.next = null; }
    }
    st.formed = t >= PH[0].start;
    M.stormMesh.visible = st.formed;
    M.stormMesh.position.x = st.cx; M.stormMesh.position.z = st.cz;
    M.stormMesh.scale.set(Math.max(0.5, st.r), 1, Math.max(0.5, st.r));
    M.stormMesh.material.uniforms.t.value = t;
    // storm damage, once a second
    st.tick = (st.tick || 0) + dt;
    if(st.tick >= 1 && st.formed){
      st.tick -= 1;
      M.chars.forEach(ch=>{
        if(!ch.alive || ch.puppet || ch.state !== 'ground' && ch.state !== 'glide') return;
        if(Math.hypot(ch.pos.x - st.cx, ch.pos.z - st.cz) > st.r) damage(ch, Math.max(1, st.dmg), null, 'storm', false, true);
      });
    }
  }
  function inStorm(p){ const st = S.M.storm; return !!st.formed && Math.hypot(p.x - st.cx, p.z - st.cz) > st.r; }
  function stormTimer(){
    const M = S.M, st = M.storm, next = (M.phases || PHASES)[st.idx + 1];
    if(!next) return { label: 'Final', secs: 0 };
    if(M.t < next.start) return { label: st.next ? 'Shrinks in' : 'Storm in', secs: next.start - M.t };
    return { label: 'Shrinking', secs: next.start + next.dur - M.t };
  }

  // ------------------------------------------------------------------ loot on the ground, chests, inventory
  function addPickup(it, pos, vel, id){
    const M = S.M;
    const m = I.pickupMesh(it); m.position.copy(pos); S.scene.add(m);
    const p = { it, pos: pos.clone(), mesh: m, vel: vel ? vel.clone() : null, t: 0, id: id || ('l' + (++M.pseq)) };
    M.pickups.push(p); M.pick.set(p.id, p);
    return p;
  }
  function removePickup(p){ S.scene.remove(p.mesh); disposeTree(p.mesh); const a = S.M.pickups, n = a.indexOf(p); if(n >= 0) a.splice(n, 1); S.M.pick.delete(p.id); }
  // drop items in a ring; returns where each one went (so an online match can tell everyone)
  function spill(items, at, spread, prefix){
    const out = [];
    items.forEach((it, n)=>{
      const a = (n / Math.max(1, items.length)) * TAU + S.M.r() * 0.6, s = (spread || 2.2) * (0.6 + S.M.r() * 0.4);
      const pos = at.clone().add(new V3(0, 0.6, 0)), vel = new V3(Math.cos(a) * s, 5.5, Math.sin(a) * s);
      const p = addPickup(it, pos, vel, prefix ? prefix + n : null);
      out.push([p.id, it, rnd(pos.x), rnd(pos.y), rnd(pos.z), rnd(vel.x), rnd(vel.y), rnd(vel.z)]);
    });
    return out;
  }
  function updatePickups(dt){
    for(const p of S.M.pickups){
      p.t += dt;
      if(p.vel){
        p.vel.y -= 18 * dt; p.pos.addScaledVector(p.vel, dt);
        const g = groundY(p.pos.x, p.pos.z, p.pos.y + 0.3);
        if(p.pos.y <= g){ p.pos.y = g + 0.02; p.vel = null; }
      }
      p.mesh.position.copy(p.pos);
      const sp = p.mesh.userData.spin; if(sp){ sp.rotation.y += dt * 1.2; sp.position.y = 0.55 + Math.sin(p.t * 2) * 0.08; }
      const my = p.mesh.userData.mythic; if(my) my.material.opacity = 0.62 + Math.sin(p.t * 5) * 0.2;
    }
  }
  // put an item in someone's inventory; returns what's left (null = all taken)
  function give(ch, it){
    if(it.kind === 'ammo'){ ch.ammo[it.a] = Math.max(ch.ammo[it.a], Math.min(I.AMMO[it.a].max, ch.ammo[it.a] + it.n)); return null; }
    if(it.kind === 'mats'){ ch.mats[it.m] = Math.min(MAT_MAX, ch.mats[it.m] + it.n); return null; }
    if(it.kind === 'cons'){
      const def = I.CONS[it.c];
      for(const s of ch.slots) if(s && s.kind === 'cons' && s.c === it.c && s.n < def.stack){ const k = Math.min(def.stack - s.n, it.n); s.n += k; it.n -= k; if(!it.n) return null; }
    }
    const free = ch.slots.indexOf(null);
    if(free < 0) return it;
    ch.slots[free] = Object.assign({}, it);
    if(!ch.isBot) hotbarDirty();
    return null;
  }
  function tryPickup(ch, p, swap){
    if(S.M.bg) return S.M.bg.pick(p, swap);
    // online: ask the server first (two people can grab the same thing)
    if(S.M.net){
      if(p.pending || !S.M.pick.has(p.id)) return false;
      p.pending = true;
      netClaim('p:' + p.id, ch, ()=>{ if(S.M.pick.has(p.id)) takePickup(ch, p, swap); }, ()=>{ p.pending = false; });
      return true;
    }
    return takePickup(ch, p, swap);
  }
  function takePickup(ch, p, swap){
    let left = give(ch, p.it);
    if(left && swap && ch.sel > 0){
      // full: swap with what's in your hands
      const out = ch.slots[ch.sel - 1]; ch.slots[ch.sel - 1] = Object.assign({}, p.it); left = null;
      if(out){
        const v = new V3((S.M.r() - 0.5) * 2, 3, (S.M.r() - 0.5) * 2), q = addPickup(out, ch.pos.clone(), v, S.M.net ? 'd' + (ch.netId || ch.id) + '.' + (++S.M.net.seq) : null);
        if(S.M.net) netEv(['pk', [q.id, out, rnd(q.pos.x), rnd(q.pos.y), rnd(q.pos.z), rnd(v.x), rnd(v.y), rnd(v.z)]]);
      }
      ch.reload = null;
    }
    if(!left){ removePickup(p); if(!ch.isBot){ Audio.pickup(); hotbarDirty(); } return true; }
    if(S.M.net){
      // (online, what's left goes back down as a new item, since the old one was claimed)
      removePickup(p);
      const q = addPickup(left, p.pos, null, 'd' + (ch.netId || ch.id) + '.' + (++S.M.net.seq));
      netEv(['pk', [q.id, left, rnd(q.pos.x), rnd(q.pos.y), rnd(q.pos.z), 0, 0, 0]]);
      return false;
    }
    p.it = left;
    return false;
  }
  function openChest(ch, c){
    const M = S.M;
    if(c.open || c.pending || c.sealed) return;
    if(M.bg){ M.bg.open(c); return; }
    if(M.net){ c.pending = true; const k = M.chests.indexOf(c); netClaim('c:' + k, ch, ()=> chestOpened(ch, c, k), ()=>{ c.pending = false; }); return; }
    chestOpened(ch, c, -1);
  }
  function chestLid(c){ c.open = true; c.t = 0; c.mesh.userData.glow.visible = false; if(c.vault != null){ c.sealed = false; if(c.mesh.userData.lock) c.mesh.userData.lock.visible = false; if(c.beam) c.beamFade = 1; } }
  function chestOpened(ch, c, k){
    const M = S.M;
    if(c.open) return;
    chestLid(c);
    if(ch === M.me) M.myChests = (M.myChests || 0) + 1;
    // (Thunder+: what YOU open is much better — lots of Mythic. An Ultimate Vault is the same for
    // everyone. Once an Ultimate has crashed in, every chest holds better loot.)
    const vault = c.vault != null;
    const loot = vault ? I.vault(M.r, M.ultIn ? M.ultIn.lv : 1) : I.chest(M.r, c.good || !!M.lootUp, M.plus && ch === M.me);
    const sp = spill(loot, c.pos.clone().add(new V3(0, vault ? 0.9 : 0.5, 0)), vault ? 3.4 : 2.6, k >= 0 ? 'c' + k + '.' : null);
    if(k >= 0) netEv(['ch', k, sp]);
    if(vault) vaultOpened(c, ch);
    if(!ch.isBot) Audio.chestOpen();
  }
  function openBox(ch, b){
    const M = S.M;
    if(b.open || b.pending) return;
    if(M.net){ b.pending = true; const k = M.boxes.indexOf(b); netClaim('x:' + k, ch, ()=> boxOpened(ch, b, k), ()=>{ b.pending = false; }); return; }
    boxOpened(ch, b, -1);
  }
  function boxOpened(ch, b, k){
    if(b.open) return;
    b.open = true; S.scene.remove(b.mesh);
    const sp = spill(I.ammoBox(S.M.r), b.pos.clone(), 1.6, k >= 0 ? 'x' + k + '.' : null);
    if(k >= 0) netEv(['bx', k, sp]);
    if(!ch.isBot) Audio.pickup();
  }

  // ------------------------------------------------------------------ shooting
  const _o = new V3(), _d = new V3(), _hp = new V3();
  function rayBoxT(o, d, x0, y0, z0, x1, y1, z1, tmax){
    let t0 = 0, t1 = tmax;
    const lo = [x0, y0, z0], hi = [x1, y1, z1], oo = [o.x, o.y, o.z], dd = [d.x, d.y, d.z];
    for(let a = 0; a < 3; a++){
      if(Math.abs(dd[a]) < 1e-9){ if(oo[a] < lo[a] || oo[a] > hi[a]) return -1; continue; }
      let ta = (lo[a] - oo[a]) / dd[a], tb = (hi[a] - oo[a]) / dd[a]; if(ta > tb){ const q = ta; ta = tb; tb = q; }
      if(ta > t0) t0 = ta; if(tb < t1) t1 = tb; if(t0 > t1) return -1;
    }
    return t0;
  }
  // what a ray hits first: a character (body or head), a build, a tree/rock/car, or the ground
  function trace(o, d, range, shooter){
    const M = S.M;
    let best = null;
    for(const ch of M.chars){
      if(ch === shooter || !ch.alive || offPlay(ch)) continue;
      const p = ch.pos;
      if(Math.abs(p.x - o.x) > range + 3 && Math.abs(p.z - o.z) > range + 3) continue;
      const sky = ch.state !== 'ground';
      const tb = rayBoxT(o, d, p.x - 0.4, p.y, p.z - 0.4, p.x + 0.4, p.y + (sky ? 1.5 : 1.62), p.z + 0.4, best ? best.dist : range);
      const th = sky ? -1 : rayBoxT(o, d, p.x - 0.28, p.y + 1.6, p.z - 0.28, p.x + 0.28, p.y + 2.14, p.z + 0.28, best ? best.dist : range);
      if(th >= 0 && (tb < 0 || th <= tb + 0.05)) best = { ch, dist: th, head: true };
      else if(tb >= 0) best = { ch, dist: tb, head: false };
    }
    const bp = M.sys.raycast(o, d, best ? best.dist : range);
    if(bp && (!best || bp.dist < best.dist)) best = { piece: bp.piece, dist: bp.dist, normal: bp.normal };
    const ob = M.objs.raycast(o, d, best ? best.dist : range);
    if(ob && (!best || ob.dist < best.dist)) best = { obj: ob.obj, dist: ob.dist };
    const tr = M.sys.rayTerrain(o, d, best ? best.dist : range);
    if(tr && (!best || tr.dist < best.dist)) best = { ground: true, dist: tr.dist };
    if(best) best.point = o.clone().addScaledVector(d, best.dist);
    return best;
  }
  // aim origin/direction for a character: the player aims from the camera; bots from their eyes
  function spreadDir(base, spread, r){
    if(spread <= 0) return base.clone();
    const a = r() * TAU, s = Math.sqrt(r()) * spread;
    const up = Math.abs(base.y) < 0.99 ? new V3(0, 1, 0) : new V3(1, 0, 0);
    const x = new V3().crossVectors(base, up).normalize(), y = new V3().crossVectors(x, base);
    return base.clone().addScaledVector(x, Math.cos(a) * s).addScaledVector(y, Math.sin(a) * s).normalize();
  }
  function curSpread(ch, def){
    let s = (ch.ads ? def.ads : def.hip) + ch.bloom;
    if(!ch.onGround) s += 0.05; else if(ch.speed > 1) s += ch.ads ? 0.01 : 0.025;
    return s;
  }
  // fire whatever is in hand; o/dir = the aim ray. Returns true if a shot went off.
  function fire(ch, o, dir, cont){
    const it = curWeapon(ch);
    if(!it || (ch.fireCd > 0 && !cont) || ch.using || ch.swim) return false;
    const def = I.WEAPONS[it.w];
    if(ch.reload){ if(def.perShell && it.mag > 0) ch.reload = null; else return false; }
    if(ch === S.M.me && inVR() && !inVR().ready(it)){ ch.burstLeft = 0; return false; }
    if(it.mag <= 0){ ch.burstLeft = 0; startReload(ch); if(!ch.isBot) Audio.empty(); return false; }
    it.mag--;
    if(ch === S.M.me && S.infAmmo && adminOK()) it.mag++;   // (admin: infinite ammo)
    let rate = def.rate;
    // the minigun spins up the longer you hold it
    if(def.spin){ ch.spin = Math.min(1, (ch.spin || 0) + 1.1 / (def.rate * (0.25 + 0.75 * (ch.spin || 0)))); rate = def.rate * (0.25 + 0.75 * ch.spin); ch.spinT = S.M.t; }
    ch.fireCd = 1 / rate;
    // a burst rifle fires the rest of its burst by itself
    if(def.burst && !cont){ ch.burstLeft = def.burst - 1; ch.burstT = def.burstGap; ch.burstO = o.clone(); ch.burstD = dir.clone(); }
    const muzzle = muzzleOf(ch, dir);
    if(def.projectile){
      fireRocket(ch, muzzle, dir, def, it, it.w);
    } else {
      const n = def.pellets || 1, spread = curSpread(ch, def);
      let hits = [];
      const ends = [];
      for(let k = 0; k < n; k++){
        const d = spreadDir(dir, n > 1 ? def.hip * (ch.ads ? 0.8 : 1) : spread, S.M.r);
        const h = trace(o, d, def.range, ch);
        const end = h ? h.point : o.clone().addScaledVector(d, def.range);
        if(k < 3 || n === 1){ tracer(muzzle, end, it.r); ends.push(rnd(end.x), rnd(end.y), rnd(end.z)); }
        if(h) hits.push(h);
      }
      // gather pellet damage per target
      const per = new Map();
      hits.forEach(h=>{
        if(h.ch){
          let dmg = def.dmg[it.r] / (def.pellets || 1);
          if(def.falloff){ const k = clamp((h.dist - def.falloff[0]) / (def.falloff[1] - def.falloff[0]), 0, 1); dmg *= lerp(1, 0.3, k); }
          if(h.head) dmg *= def.head;
          const e = per.get(h.ch) || { dmg: 0, head: false, pt: h.point }; e.dmg += dmg; e.head = e.head || h.head; per.set(h.ch, e);
          M_fx('hit', h.point, h.ch.sh > 0 ? 0x6fd3ff : 0xffffff);
        } else if(h.piece){ hurtPiece(h.piece, def.struct / (def.pellets || 1)); M_fx(h.piece.mat, h.point); if(!ch.isBot) Audio.impact(h.piece.mat, h.point); }
        else if(h.obj){ hurtObj(h.obj, def.struct / (def.pellets || 1)); M_fx(h.obj.mat, h.point); }
        else M_fx('dirt', h.point);
      });
      per.forEach((e, victim)=>{ let d = e.dmg; if(def.headCap) d = Math.min(def.headCap, d); damage(victim, Math.round(d), ch, def.name, e.head); });
      if(S.M.net && !ch.puppet) netEv(['sh', ch.netId, it.w, it.r, rnd(muzzle.x), rnd(muzzle.y), rnd(muzzle.z), ends]);
    }
    ch.bloom = Math.min(def.maxBloom || 0.08, ch.bloom + (def.bloom || 0.01));
    M_fx(ch === S.M.me && (inVR() || fpShown()) ? 'flashfp' : 'flash', muzzle); flashAt(ch, muzzle);
    if(ch === S.M.me && inVR()) TB.VR.kick(def);
    Audio.shot(it.w, muzzle, ch === S.M.me);
    if(!ch.isBot){ S.pitch += def.kick * (ch.ads ? 0.6 : 1); S.kickT = 0.08; }
    if(it.mag <= 0 && hasAmmo(ch, it)) later(0.25, ()=>{ if(curWeapon(ch) === it && it.mag <= 0) startReload(ch); });
    return true;
  }
  function flashAt(ch, at){ const M = S.M; if(M.real && ch === M.me){ M.flashL.position.copy(at); S.mflash = 0.05; } }
  function muzzleOf(ch, dir){
    if(ch === S.M.me && inVR()) return TB.VR.muzzle();
    if(ch === S.M.me && fpShown()) return fpMuzzle();
    const g = ch.gun;
    if(g && g.visible){ g.updateMatrixWorld(); return new V3(0, 0.05, 0.75).applyMatrix4(g.matrixWorld); }
    return ch.pos.clone().add(new V3(0, 1.45, 0)).addScaledVector(dir, 0.6);
  }
  function hasAmmo(ch, it){ return ch.ammo[I.WEAPONS[it.w].ammo] > 0; }
  function startReload(ch){
    const it = curWeapon(ch); if(!it || ch.reload) return;
    if(ch === S.M.me && inVR() && inVR().byHand()) return;   // (in the headset you do it yourself)
    const def = I.WEAPONS[it.w];
    if(it.mag >= def.mag || !hasAmmo(ch, it)) return;
    ch.reload = { it, t: def.reload[it.r], total: def.reload[it.r] };
    if(!ch.isBot) Audio.reload();
  }
  function updateReload(ch, dt){
    const rl = ch.reload; if(!rl) return;
    if(curWeapon(ch) !== rl.it){ ch.reload = null; return; }
    rl.t -= dt;
    if(rl.t > 0) return;
    const def = I.WEAPONS[rl.it.w], a = def.ammo;
    if(def.perShell){
      if(ch.ammo[a] > 0 && rl.it.mag < def.mag){ rl.it.mag++; ch.ammo[a]--; if(!ch.isBot) Audio.shell(); }
      if(rl.it.mag < def.mag && ch.ammo[a] > 0){ rl.t = rl.total; return; }
    } else {
      const need = def.mag - rl.it.mag, got = Math.min(need, ch.ammo[a]);
      rl.it.mag += got; ch.ammo[a] -= got;
    }
    ch.reload = null;
    if(!ch.isBot) hotbarDirty();
  }
  function fireRocket(ch, muzzle, dir, def, it, w){
    const m = new THREE.Group(), gren = !!def.gravity;
    if(gren){
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshLambertMaterial({ color: 0x3d4a2c })); m.add(ball);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: I.glowTex(), color: 0xff5a3a, blending: THREE.AdditiveBlending, depthWrite: false })); glow.scale.set(0.7, 0.7, 1); m.add(glow);
    } else {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.7, 8), new THREE.MeshLambertMaterial({ color: 0x777777 })); body.rotation.x = Math.PI / 2;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: I.glowTex(), color: 0xffa040, blending: THREE.AdditiveBlending, depthWrite: false })); glow.scale.set(1.6, 1.6, 1); glow.position.z = -0.5;
      m.add(body, glow);
    }
    m.position.copy(muzzle); m.lookAt(muzzle.clone().add(dir)); S.scene.add(m);
    S.M.rockets.push({ pos: muzzle.clone(), dir: dir.clone(), vel: dir.clone().multiplyScalar(def.projectile), speed: def.projectile, owner: ch, def, r: it.r, mesh: m, life: def.fuse || 6, visual: !!ch.puppet });
    if(S.M.net && !ch.puppet){ netEv(['rk', ch.netId, it.r, rnd(muzzle.x), rnd(muzzle.y), rnd(muzzle.z), rnd(dir.x, 1000), rnd(dir.y, 1000), rnd(dir.z, 1000), w || 'rocket']); }
  }
  function updateRockets(dt){
    const M = S.M;
    for(let n = M.rockets.length - 1; n >= 0; n--){
      const rk = M.rockets[n];
      // (grenades fly in an arc and bounce off things until their fuse runs out — or they hit someone)
      if(rk.def.gravity){ rk.vel.y -= rk.def.gravity * dt; rk.dir.copy(rk.vel).normalize(); }
      const step = rk.vel.length() * dt;
      let h = trace(rk.pos, rk.dir, step, rk.owner);
      rk.life -= dt;
      if(h && rk.def.bounce && !h.ch && rk.life > 0){
        rk.pos.copy(h.point).addScaledVector(rk.dir, -0.2);
        if(h.ground) rk.vel.y = Math.abs(rk.vel.y) * rk.def.bounce; else { rk.vel.x *= -rk.def.bounce; rk.vel.z *= -rk.def.bounce; }
        rk.vel.multiplyScalar(0.7); rk.mesh.position.copy(rk.pos);
        h = null; continue;
      }
      if(h || rk.life <= 0){
        // (someone else's rocket: just the bang — their screen works out the damage)
        if(rk.visual){ M.fx.emit('boom', h ? h.point : rk.pos, 1); Audio.boom(h ? h.point : rk.pos); }
        else explode(h ? h.point : rk.pos, rk.owner, rk.def, rk.r);
        S.scene.remove(rk.mesh); disposeTree(rk.mesh); M.rockets.splice(n, 1);
        continue;
      }
      rk.pos.addScaledVector(rk.dir, step); rk.mesh.position.copy(rk.pos);
      if(M.r() < (rk.def.gravity ? 0.25 : 0.6)) M.fx.emit('smoke', rk.pos, 1);
    }
  }
  function explode(at, owner, def, r){
    const M = S.M, R = def.splash;
    M.fx.emit('boom', at, 1);
    Audio.boom(at);
    M.chars.forEach(ch=>{
      if(!ch.alive || offPlay(ch) || ch === owner) return;   // your own rockets don't hurt you
      const d = ch.pos.clone().add(new V3(0, 1, 0)).distanceTo(at);
      if(d < R) damage(ch, Math.round(def.dmg[r] * (1 - d / R * 0.65)), owner, def.name, false);
    });
    // builds and things nearby
    const near = [];
    for(const p of M.sys.pieces.values()){
      const b = p.boxes[0] || [p.i * C, p.j * L, p.k * C, (p.i + 1) * C, (p.j + 1) * L, (p.k + 1) * C];
      const cx = clamp(at.x, b[0], b[3]), cy = clamp(at.y, b[1], b[4]), cz = clamp(at.z, b[2], b[5]);
      if(Math.hypot(at.x - cx, at.y - cy, at.z - cz) < R * 0.75) near.push(p);
    }
    near.forEach(p=> hurtPiece(p, def.struct));
    M.objs.near(at.x, at.z).forEach(o=>{ if(!o.gone && Math.hypot(o.x - at.x, o.z - at.z) < R) hurtObj(o, def.struct * 0.5); });
  }

  // ------------------------------------------------------------------ damage + eliminations
  function damage(ch, amount, by, how, head, quiet){
    if(!ch.alive || amount <= 0) return;
    if(S.M.bg && S.M.bg.damage(ch, amount, by, how, head)) return;   // (there the server keeps everyone's health)
    if(ch === S.M.me && (S.cine || (S.god && adminOK()))) return;   // (your cutscene; admin god mode)
    if(ch.puppet){
      // online: tell whoever runs them; show your own hit right away
      if(!S.M.net) return;
      netEv(['hit', ch.netId, Math.round(amount), head ? 1 : 0, how || '', by ? by.netId || '' : '']);
      if(by && by === S.M.me){ dmgNumber(ch.pos.clone().add(new V3(0, head ? 2.3 : 1.6, 0)), amount, ch.sh > 0 && how !== 'storm', head); hitMarker(false); Audio.hit(ch.sh > 0, head); by.dmgDealt += amount; }
      return;
    }
    const S_ = ch.sh;
    let left = amount;
    if(how !== 'storm' && how !== 'fall' && ch.sh > 0){ const k = Math.min(ch.sh, left); ch.sh -= k; left -= k; }
    ch.hp -= left;
    ch.hurtT = S.M.t; ch.lastHitBy = by || ch.lastHitBy;
    if(by) by.dmgDealt += amount;
    if(by && by.isBot === false) { dmgNumber(ch.pos.clone().add(new V3(0, head ? 2.3 : 1.6, 0)), amount, S_ > 0 && how !== 'storm', head); hitMarker(false); Audio.hit(S_ > 0, head); }
    if(ch === S.M.me){ hurtFlash(how === 'storm' ? 'storm' : S_ > 0 && how !== 'storm' && how !== 'fall' ? 'shield' : 'hp'); if(by) S.lastAttacker = { who: by, t: S.M.t }; }
    if(ch.isBot && by) TB.Bots.onHit(ch, by, S.M);
    if(ch.hp <= 0){ ch.hp = 0; eliminate(ch, by, how); }
  }
  function eliminate(ch, by, how, netLoot){
    const M = S.M;
    if(!ch.alive) return;
    ch.alive = false; ch.state = 'dead';
    if(ch.met){ S.scene.remove(ch.met); disposeTree(ch.met); ch.met = null; }
    ch.place = M.alive; M.alive--;
    if(by && by !== ch) by.kills++;
    // the "digital" despawn: a burst of light, then gone; their loot spills out
    if(how !== 'gone') M.fx.emit('despawn', ch.pos.clone().add(new V3(0, 1, 0)), 1);
    ch.rig.group.visible = false; if(ch.gun) ch.gun.visible = false; ch.pick.visible = false;
    const loot = ch.slots.filter(Boolean).map(it=> Object.assign({}, it));
    Object.keys(ch.ammo).forEach(a=>{ if(ch.ammo[a] > 0) loot.push({ kind: 'ammo', a, n: ch.ammo[a] }); });
    Object.keys(ch.mats).forEach(m=>{ if(ch.mats[m] > 0) loot.push({ kind: 'mats', m, n: Math.min(ch.mats[m], 200) }); });
    // online: whoever ran this character drops the loot and tells everyone where it went
    if(netLoot) netLoot.forEach(spawnNet);
    else if(how !== 'left' && how !== 'admin'){
      const sp = spill(loot, ch.pos.clone(), 2.8, M.net ? 'e' + ch.netId + '.' : null);
      if(M.net) netEv(['el', ch.netId, by ? by.netId || '' : '', how || '', sp]);
    }
    const wn = how === 'storm' ? 'the storm' : how === 'fall' ? 'a fall' : how === 'space' ? 'space' : null;
    if(how !== 'gone' && how !== 'admin') pushFeed(how === 'left' ? `<b>${esc(ch.name)}</b> left the match` : by && by !== ch ? `<b>${esc(by.name)}</b> eliminated <b>${esc(ch.name)}</b> <i>${esc(how || '')}</i>` : `<b>${esc(ch.name)}</b> was taken by ${wn || 'the storm'}`, by === M.me || ch === M.me);
    if(by === M.me && ch !== M.me){ M.kills++; message('ELIMINATED', ch.name, 2.2, 'elim'); hitMarker(true); Audio.elim(); }
    // an Ultimate eliminated: their run is over
    if((ch.invader || (ch === M.me && M.pass)) && how !== 'left' && how !== 'admin' && how !== 'gone') runEnded(ch, by);
    if(how !== 'gone') Audio.despawn(ch.pos);
    if(ch === M.me){ playerDied(by, how); }
    if(M.alive <= 1) endMatch();
  }

  // ------------------------------------------------------------------ building + harvesting
  const DIRV = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  // where a piece would go for someone at `ch` looking (yaw, pitch)
  function buildSpec(ch, type, yaw, pitch, mat){
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const dir = Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 1 : 3) : (fz > 0 ? 0 : 2);
    const [dx, dz] = DIRV[dir];
    const x = ch.pos.x, z = ch.pos.z, feet = ch.pos.y;
    const pi = Math.floor(x / C), pk = Math.floor(z / C);
    const g = S.M.sys.groundAt(x, z, feet + 0.05, 0.4, RAD);
    const onRamp = g.piece && g.piece.t === 'ramp' && g.piece.dir === dir;
    const lvl = Math.floor((feet + 0.3) / L);   // the grid level you're standing on (on a hill: the one below you)
    const edgeDist = dx > 0 ? (pi + 1) * C - x : dx < 0 ? x - pi * C : dz > 0 ? (pk + 1) * C - z : z - pk * C;
    const ahead = (d)=>{ const ax = x + dx * d, az = z + dz * d; return [Math.floor(ax / C), Math.floor(az / C)]; };
    let i, k, j;
    if(type === 'wall'){
      [i, k] = edgeDist >= 0.35 ? [pi, pk] : ahead(edgeDist + 0.5);
      j = Math.floor((feet + 0.4) / L);
      // on a hillside that level can be nearly all underground: if it wouldn't even reach your chest, go one up
      if(!g.piece && (j + 1) * L - feet < 1.3) j++;
      if(pitch > 0.55) j++;
      // a wall sits on an edge: the far edge of that cell in the facing direction
      if(dir === 0) return { t: 'wall', i, j, k: k + 1, axis: 'x', mat };
      if(dir === 2) return { t: 'wall', i, j, k, axis: 'x', mat };
      if(dir === 1) return { t: 'wall', i: i + 1, j, k, axis: 'z', mat };
      return { t: 'wall', i, j, k, axis: 'z', mat };
    }
    if(type === 'floor'){
      if(pitch < -0.8){ [i, k] = [pi, pk]; j = lvl; }
      else { [i, k] = ahead(Math.min(C * 0.75, edgeDist + 0.5)); j = lvl + (pitch > 0.45 ? 1 : 0); }
      return { t: 'floor', i, j, k, mat };
    }
    if(type === 'ramp'){
      [i, k] = ahead(Math.min(C * 0.55, edgeDist + 0.4));
      const same = i === pi && k === pk;
      // the height where the ramp would start, if you keep going the way you're facing
      const entry = same ? 0 : edgeDist;
      const proj = feet + (onRamp ? entry * (L / C) : 0) - (same && onRamp ? (C - edgeDist) * (L / C) : 0);
      j = onRamp ? Math.round(proj / L) : lvl;
      return { t: 'ramp', i, j, k, dir, mat };
    }
    if(pitch > 0.6){ [i, k] = [pi, pk]; j = lvl + 1; }
    else { [i, k] = ahead(Math.min(C * 0.55, edgeDist + 0.4)); j = lvl + (pitch > 0.2 ? 1 : 0); }
    return { t: 'cone', i, j, k, mat };
  }
  function canPlace(ch, spec){
    if(!spec || spec.j < -1 || spec.j > (S.M.bg ? 1500 : 40) || ch.swim) return false;
    if(ch.mats[spec.mat] < PIECE_COST) return false;
    if(S.M.sys.pieces.has(S.M.sys.keyOf(spec))) return false;
    return Math.hypot(ch.pos.x - (spec.i + 0.5) * C, ch.pos.z - (spec.k + 0.5) * C) < C * 1.9;
  }
  function placePiece(ch, spec){
    if(!canPlace(ch, spec)) return null;
    const p = S.M.sys.add(spec, true, ch.id);
    if(!p) return null;
    if(S.M.net && !ch.puppet) netEv(['bd', { t: spec.t, i: spec.i, j: spec.j, k: spec.k, axis: spec.axis, dir: spec.dir, mat: spec.mat }]);
    ch.mats[spec.mat] -= PIECE_COST;
    ch.built = (ch.built || 0) + 1;
    Audio.build(spec.mat, new V3((spec.i + 0.5) * C, spec.j * L + 1, (spec.k + 0.5) * C), ch === S.M.me);
    return p;
  }
  function onPieceBroken(p){
    const at = new V3((p.i + 0.5) * C, p.j * L + L / 2, (p.k + 0.5) * C);
    if(p.t === 'wall' || p.t === 'door' || p.t === 'window'){ if(p.axis === 'x') at.z = p.k * C; else at.x = p.i * C; }
    S.M.fx.emit('break', at, 1, p.mat === 'wood' ? 0xb07a43 : p.mat === 'brick' ? 0xb85a40 : 0x8fa3b5);
    Audio.breakPiece(p.mat, at);
  }
  function onObjectGone(ob){ S.M.fx.emit('break', new V3(ob.x, ob.y + 1.5, ob.z), 1, ob.mat === 'wood' ? 0x6aa84f : ob.mat === 'brick' ? 0x9a978f : 0x9aa); }
  // one swing of the pickaxe from o along d
  function swingPickaxe(ch, o, d){
    if(ch.fireCd > 0 || ch.swim) return false;
    ch.fireCd = 0.52; ch.swing = 0.52;
    const h = trace(o, d, 4.2 + (ch.isBot ? 0 : 3.2), ch);
    const reach = h && h.point.distanceTo(ch.pos.clone().add(new V3(0, 1.2, 0))) < 3.6;
    if(!h || !reach){ if(!ch.isBot) Audio.swing(); return true; }
    if(h.ch){ damage(h.ch, 20, ch, 'Pickaxe', false); }
    else if(h.obj){
      const ob = h.obj; hurtObj(ob, 50);
      ch.mats[ob.mat] = Math.min(MAT_MAX, ch.mats[ob.mat] + ob.per);
      if(!ch.isBot){ matPop(ob.mat, ob.per); Audio.harvest(ob.mat); }
      M_fx(ob.mat, h.point);
    } else if(h.piece){
      const p = h.piece; hurtPiece(p, 50);
      if(p.house){ ch.mats[p.mat] = Math.min(MAT_MAX, ch.mats[p.mat] + 5); if(!ch.isBot) matPop(p.mat, 5); }
      if(!ch.isBot) Audio.harvest(p.mat);
      M_fx(p.mat, h.point);
    } else if(!ch.isBot) Audio.harvest('dirt');
    return true;
  }
  function useItem(ch){
    const it = held(ch);
    if(!it || it.kind !== 'cons' || ch.using) return false;
    const def = I.CONS[it.c];
    if(def.hp && ch.hp >= def.hpMax){ if(!ch.isBot) message('', def.hpMax < 100 ? 'Bandages only heal to ' + def.hpMax : 'Health is full', 1.4); return false; }
    if(def.sh && ch.sh >= def.shMax){ if(!ch.isBot) message('', ch.sh >= 100 ? 'Shield is full' : 'Small Shields only go to 50', 1.4); return false; }
    ch.using = { it, t: def.use, total: def.use };
    if(!ch.isBot) Audio.useStart(it.c);
    return true;
  }
  function updateUse(ch, dt){
    const u = ch.using; if(!u) return;
    if(held(ch) !== u.it){ ch.using = null; return; }
    u.t -= dt;
    if(u.t > 0) return;
    const def = I.CONS[u.it.c];
    if(def.hp) ch.hp = Math.max(ch.hp, Math.min(def.hpMax, ch.hp + def.hp));
    if(def.sh) ch.sh = Math.max(ch.sh, Math.min(def.shMax, ch.sh + def.sh));
    u.it.n--;
    if(u.it.n <= 0){ ch.slots[ch.slots.indexOf(u.it)] = null; }
    ch.using = null;
    if(S.M.bg) S.M.bg.healed(u.it.c);
    if(!ch.isBot){ hotbarDirty(); Audio.healDone(!!def.sh); }
    if(S.M && ch === S.M.me) S.M.myHeals = (S.M.myHeals || 0) + 1;
  }
  function select(ch, n){
    // (the one you already have, while building: back to it)
    if(n === ch.sel){ if(!ch.isBot && S.build.on){ setBuild(false); hotbarDirty(); } return; }
    ch.sel = n; ch.reload = null; ch.using = null; ch.fireCd = Math.max(ch.fireCd, 0.18);
    if(!ch.isBot){ hotbarDirty(); if(S.build.on) setBuild(false); }
  }

  // ------------------------------------------------------------------ what bots may do (rbx/tb-bots.js)
  function botApi(){
    return { jumpOut, moveMeteor, trace, fire, swingPickaxe, startReload, buildSpec, placePiece, canPlace, give, tryPickup, openChest, openBox, useItem, select, held, curWeapon,
      moveGround, moveSky, groundY, inStorm, curSpread, spreadDir, hasAmmo, RAD, HEIGHT, RUN, PHASES: (S.M && S.M.phases) || PHASES };
  }

  // ------------------------------------------------------------------ the player's controls
  function setBuild(on, piece){
    const b = S.build, me = S.M.me;
    if(on && (me.state !== 'ground' || me.swim)) return;
    b.on = !!on;
    if(piece) b.piece = piece;
    if(on){ me.reload = null; me.using = null; S.ads = false; }
    $('#tbBuildBar', S.el).hidden = !b.on;
    renderBuildBar(); hotbarDirty();
  }
  function cycleMat(){
    const order = ['wood', 'brick', 'metal'], b = S.build;
    b.mat = order[(order.indexOf(b.mat) + 1) % 3];
    renderBuildBar(); Audio.ui();
  }
  function aimRay(){
    if(inVR()) return TB.VR.aimRay();   // (the gun in your hand)
    const cam = S.camera, o = cam.position.clone(), d = new V3(); cam.getWorldDirection(d);
    // start the ray level with the player so things between the camera and you don't count
    const me = S.M.me, chest = me.pos.clone().add(new V3(0, 1.4, 0));
    const t = Math.max(0, chest.clone().sub(o).dot(d) - 0.6);
    o.addScaledVector(d, t);
    return { o, d };
  }
  function playerControl(dt){
    const M = S.M, me = M.me, k = S.keys, tin = S.tin;
    const fwd = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) + tin.mz;
    const side = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) + tin.mx;
    const sy = Math.sin(S.yaw), cy = Math.cos(S.yaw);
    // forward = (sin yaw, cos yaw); right = (-cos yaw, sin yaw)
    let wx = sy * fwd - cy * side, wz = cy * fwd + sy * side;
    const wl = Math.hypot(wx, wz); if(wl > 1){ wx /= wl; wz /= wl; }
    let firing = S.mouse.l || tin.fire;
    S.lock = null;
    if(M.bg && M.bg.control(dt, wx, wz, fwd)){ S.jumpPressed = false; return; }
    if(me.state === 'bus'){
      if(S.jumpPressed && M.bus.t > 1.5){ jumpOut(me); }
      S.jumpPressed = false;
      return;
    }
    if(me.state === 'wait'){ S.jumpPressed = false; return; }
    if(me.state === 'meteor'){
      me.yaw = S.yaw;
      moveMeteor(me, dt, wx, wz, !!(k.Space || tin.jump));
      S.jumpPressed = false;
      return;
    }
    if(me.state === 'sky' || me.state === 'glide'){
      me.yaw = S.yaw;
      // heading for the sea (or off the edge of the phone) with your hands off? It turns for the nearest land
      const L = landing(me, dt); if(L && (L.wet || L.over) && L.to && wl < 0.15){ wx = L.to.x; wz = L.to.z; }
      moveSky(me, dt, wx, wz, fwd > 0.3 || !!(k.ShiftLeft || k.ShiftRight || tin.down), S.jumpPressed);
      S.jumpPressed = false;
      return;
    }
    if(me.state !== 'ground') return;
    if(me.swim && !M.bg && (S.jumpPressed || k.Space) && M.t > (me.waveAt || 0)) return rideWave(me);
    me.ads = (S.mouse.r || tin.aim) && !S.build.on && !!curWeapon(me) && !me.reload;
    S.ads = me.ads;
    const speed = me.using ? USE_SPEED : me.ads || k.ShiftLeft || k.ShiftRight ? WALK : RUN;
    if(S.fly && adminOK()){
      // (admin: flying — no gravity, Space up, Shift down, fast)
      const fs = RUN * 2.4, up = ((k.Space || tin.jump) ? 1 : 0) - ((k.ShiftLeft || k.ShiftRight || tin.down) ? 1 : 0);
      me.pos.x += wx * fs * dt; me.pos.z += wz * fs * dt;
      me.pos.y = Math.min(400, Math.max(groundY(me.pos.x, me.pos.z, me.pos.y + 0.5), me.pos.y + up * fs * dt));
      me.vel.set(wx * fs, up * fs, wz * fs); me.onGround = false; me.fallTop = me.pos.y; me.airT = 0;
      me.speed = Math.hypot(wx, wz) * fs;
    } else moveGround(me, dt, wx, wz, speed, S.jumpPressed || k.Space);
    S.jumpPressed = false;
    const vr = inVR();
    me.yaw = vr ? vr.aimYaw() : S.yaw; me.pitch = vr ? vr.aimPitch() : S.pitch;
    // build mode
    const b = S.build;
    if(b.on){
      const spec = buildSpec(me, b.piece, me.yaw, me.pitch, b.mat);
      const ok = canPlace(me, spec);
      M.ghost.show(spec, ok);
      b.cd -= dt;
      if(firing && b.cd <= 0 && ok && (!b.last || M.sys.keyOf(spec) !== b.last)){ if(placePiece(me, spec)){ b.last = M.sys.keyOf(spec); b.cd = 0.06; } }
      if(!firing) b.last = null;
      return;
    }
    M.ghost.show(null);
    const it = held(me);
    // THUNDER+: auto aim turns you onto the closest enemy you can see; auto shoot pulls the trigger
    // whenever your crosshair is on one
    let autoFire = false;
    S.lock = null;
    if(M.plus && it && it.kind === 'weapon' && !me.reload && !me.using && (S.autoAim || S.autoShoot)){
      const def = I.WEAPONS[it.w], tgt = assistTarget(me, def);
      if(tgt){
        S.lock = tgt.ch;
        if(S.autoAim && vr) vr.bend(tgt.ch);
        else if(S.autoAim){
          const k = 1 - Math.exp(-dt * (S.ads ? 16 : 11));
          S.yaw += angDiff(tgt.yaw, S.yaw) * k; S.pitch += (tgt.pitch - S.pitch) * k;
          me.yaw = S.yaw; me.pitch = S.pitch;
        }
        if(S.autoShoot && !firing){
          const { o, d } = aimRay(), h = trace(o, d, Math.min(def.range, tgt.reach), me);
          if(h && h.ch && h.ch.alive) autoFire = true;
        }
      }
    }
    if(autoFire){
      const { o, d } = aimRay();
      if(fire(me, o, d) || it.mag <= 0) S.fireLatch = true;
    } else if(firing){
      const { o, d } = aimRay();
      if(me.sel === 0) swingPickaxe(me, o, d);
      else if(it && it.kind === 'weapon'){
        const def = I.WEAPONS[it.w];
        if(def.auto || !S.fireLatch){ if(fire(me, o, d) || it.mag <= 0) S.fireLatch = true; }
      } else if(it && it.kind === 'cons' && !S.fireLatch){ useItem(me); S.fireLatch = true; }
    } else S.fireLatch = false;
  }
  // who auto aim goes for: the enemy you can actually see that's closest to your crosshair
  function assistTarget(me, def){
    const M = S.M, vr = inVR(), cam = vr ? vr.eye() : S.camera.position, Y = me.yaw, P = me.pitch;
    const f = new V3(Math.sin(Y) * Math.cos(P), Math.sin(P), Math.cos(Y) * Math.cos(P));
    const reach = def.pellets ? 34 : def.scope ? 320 : def.name === 'SMG' ? 75 : Math.min(def.range, 150);
    const cone = S.ads ? 0.42 : 0.62;   // how far off the crosshair (radians) it'll still turn to
    let best = null, bs = 1e9;
    for(const c of M.chars){
      if(c === me || !c.alive || offPlay(c) || (M.net && c.human) || (M.bg && c.team === me.team)) continue;
      const aim = c.pos.clone().add(_v.set(0, c.state === 'ground' ? 1.35 : 1.0, 0));
      const dv = aim.clone().sub(cam), dist = dv.length();
      if(dist > reach + 3 || dist < 0.5) continue;
      const ang = Math.acos(clamp(dv.dot(f) / dist, -1, 1));
      if(ang > cone) continue;
      const score = ang + dist / 900;
      if(score >= bs) continue;
      // only someone you can see (not behind a wall, a tree or a hill)
      const dir = dv.clone().divideScalar(dist), from = cam.clone().addScaledVector(dir, vr ? 0 : Math.max(0, me.pos.distanceTo(cam) - 0.6));
      const h = trace(from, dir, dist + 1, me);
      if(!h || h.ch !== c) continue;
      bs = score; best = { ch: c, yaw: Math.atan2(dv.x, dv.z), pitch: Math.atan2(dv.y, Math.hypot(dv.x, dv.z)), reach };
    }
    return best;
  }
  function jumpOut(ch){
    if(ch.state !== 'bus') return;
    const bus = S.M.bus;
    ch.state = 'sky'; ch.pos.copy(bus.mesh.position).add(new V3(0, -2.5, 0));
    ch.vel.copy(bus.dir).multiplyScalar(BUS_SPEED * 0.5); ch.vel.y = -4;
    ch.rig.group.visible = true;
    if(!ch.isBot){ Audio.jump(); Audio.sky(true); $('#tbBus', S.el).hidden = true; }
  }
  // interact: chests, ammo boxes, items on the ground (closest one you're looking at)
  function nearestInteract(me){
    const M = S.M; let best = null, bd = 1e9;
    const f = new V3(Math.sin(S.yaw), 0, Math.cos(S.yaw));
    const consider = (pos, kind, obj, reach)=>{
      const d = pos.clone().sub(me.pos); const dist = Math.hypot(d.x, d.z);
      if(dist > reach || Math.abs(d.y) > 2.4) return;
      const facing = dist < 0.9 ? 1 : (d.x * f.x + d.z * f.z) / dist;
      const score = dist - facing * 1.2;
      if(facing > -0.2 && score < bd){ bd = score; best = { kind, obj }; }
    };
    M.chests.forEach(c=>{ if(!c.open && !c.pending) consider(c.pos, 'chest', c, c.vault != null ? 3.4 : 2.6); });
    M.boxes.forEach(b=>{ if(!b.open && !b.pending) consider(b.pos, 'box', b, 2.4); });
    M.pickups.forEach(p=>{ if(!p.vel && !p.pending) consider(p.pos, 'item', p, 2.2); });
    return best;
  }
  function updateInteract(dt){
    const M = S.M, me = M.me;
    const el = $('#tbPrompt', S.el);
    if(me.state !== 'ground' || !me.alive){ el.hidden = true; S.holdE = 0; return; }
    // ammo + materials: picked up just by walking over them; weapons and items into empty slots too
    for(let n = M.pickups.length - 1; n >= 0; n--){
      const p = M.pickups[n]; if(p.vel || p.pending) continue;
      if(Math.hypot(p.pos.x - me.pos.x, p.pos.z - me.pos.z) < 1.1 && Math.abs(p.pos.y - me.pos.y) < 1.5){
        const it = p.it;
        if(it.kind === 'ammo' || it.kind === 'mats'){ tryPickup(me, p, false); if(it.kind === 'mats') matPop(it.m, it.n); }
        else if(me.slots.indexOf(null) >= 0) tryPickup(me, p, false);
      }
    }
    const t = nearestInteract(me);
    const holding = S.keys.KeyE || S.tin.use;
    if(!t){ el.hidden = true; S.holdE = 0; return; }
    el.hidden = false;
    const need = t.kind === 'chest' ? (t.obj.vault != null ? 1.1 : 0.45) : t.kind === 'box' ? 0.3 : 0;
    if(t.kind === 'chest' && t.obj.sealed){
      el.innerHTML = `<span class="key lock">🔒</span><span class="it" style="--c:#ff5ce1"><b>${t.obj.anchor ? 'Anchor Vault' : 'Ultimate Vault'}</b><small>Sealed — opens when an Ultimate crashes into the match</small></span>`;
      S.holdE = 0; if(!holding) S.eLatch = false;
      return;
    }
    if(t.kind === 'item'){
      const it = t.obj.it, rar = I.RAR[I.itemRar(it)];
      const full = me.slots.indexOf(null) < 0 && !(it.kind === 'cons' && me.slots.some(s=> s && s.kind === 'cons' && s.c === it.c && s.n < I.CONS[it.c].stack));
      el.innerHTML = `<span class="key">E</span><span class="it" style="--c:${rar.color}"><b>${esc(I.itemName(it))}</b><small>${rar.name}${it.kind === 'weapon' ? ' · ' + I.dmg(it) + ' DMG' : it.n > 1 ? ' · ×' + it.n : ''}</small></span>${full ? '<em>Swap</em>' : '<em>Pick up</em>'}`;
      if(holding && !S.eLatch){ S.eLatch = true; tryPickup(me, t.obj, true); }
    } else {
      el.innerHTML = `<span class="key">E</span><span class="it"${t.obj.vault != null ? ' style="--c:#ff5ce1"' : ''}><b>${t.kind === 'chest' ? (t.obj.vault != null ? (t.obj.anchor ? '⚓ Anchor Vault' : '🔓 Ultimate Vault') : 'Chest') : 'Ammo Box'}</b><small>${t.obj.vault != null ? 'Hold to open · Ultimate loot' : 'Hold to search'}</small></span><svg class="hold" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15"/><circle class="p" cx="18" cy="18" r="15" style="stroke-dashoffset:${94.2 * (1 - clamp(S.holdE / need, 0, 1))}"/></svg>`;
      if(holding){ S.holdE += dt; if(S.holdE >= need){ S.holdE = 0; if(t.kind === 'chest') openChest(me, t.obj); else openBox(me, t.obj); } }
      else S.holdE = 0;
    }
    if(!holding) S.eLatch = false;
  }

  // ------------------------------------------------------------------ every frame
  function frame(){
    const now = performance.now();
    let dt = Math.min(0.05, (now - S.last) / 1000); S.last = now;
    if(S.cine && S.cine.stage === 2){ if(!S.manual){ S.cine.frame(dt, true); if(bgLive()) tick(dt, false); } return; }
    if(S.manual || S.presim) return;
    if(S.paused && !(S.M && S.M.net)) dt = 0;
    tick(dt, true);
  }
  function tick(dt, draw){
    S.t += dt;
    if(S.mode === 'event'){ if(S.ev) S.ev.frame(dt, draw); return; }
    if(S.mode === 'lobby'){ lobbyFrame(dt, draw); return; }
    if(S.mode === 'match' && (S.royChk = (S.royChk || 0) - dt) <= 0){ S.royChk = 1; royaleMatchNote(); }
    if(S.mode !== 'match' && S.mode !== 'over') return;
    const M = S.M;
    M.t += dt;
    // things that happen a moment later (in game time, so pausing waits too)
    for(let n = M.later.length - 1; n >= 0; n--) if(M.t >= M.later[n].at){ const f = M.later[n].fn; M.later.splice(n, 1); f(); }
    // the bus
    const bus = M.bus;
    if(bus.mesh.visible){
      bus.t += dt;
      const k = Math.min(1, bus.t * BUS_SPEED / bus.len);
      bus.mesh.position.lerpVectors(bus.from, bus.to, k);
      if(!inVR()) bus.mesh.position.y += Math.sin(bus.t * 1.3) * 0.5;   // (in VR you stand on it)
      (bus.mesh.userData.flames || []).forEach((f, n)=> f.scale.setScalar(2.2 + Math.sin(S.t * 30 + n) * 0.4));
      // everyone still on board is pushed off near the end
      if(k > 0.93) M.chars.forEach(ch=>{ if(ch.state === 'bus' && !ch.puppet) jumpOut(ch); });
      if(k >= 1){ bus.mesh.visible = false; Audio.bus(false); }
      M.chars.forEach(ch=>{ if(ch.state === 'bus') ch.pos.copy(bus.mesh.position); });
      if(M.me.state === 'bus'){ const el = $('#tbBus', S.el); el.hidden = false; el.innerHTML = bus.t > 1.5 ? `<b>${S.touch ? 'TAP ⤒' : 'PRESS SPACE'}</b> TO JUMP<small>${Math.max(0, Math.ceil((0.93 * bus.len / BUS_SPEED) - bus.t))}s until everyone is dropped</small>` : '<b>DOORS OPENING…</b>'; }
    }
    if(M.ult) updateMeteors(dt);
    if(S.arrive && !S.presim) updateArrive(dt);
    updateUlt(dt);
    if(M.me.alive && !S.paused && !S.presim && !(S.cine && S.cine.stage === 2)) playerControl(dt);
    if(M.ult && !S.presim){
      const el = $('#tbBus', S.el), me = M.me;
      if(me.state === 'wait' && me.meteorAt < 1e9){ el.hidden = false; el.className = 'tb-bus met'; el.innerHTML = `<b>METEOR LAUNCH IN ${Math.max(1, Math.ceil(me.meteorAt - M.t))}</b><small>You'll fall to ${M.arena ? 'the iPhone Duo' : 'the island'} in a purple meteor</small>`; }
      else if(me.state === 'meteor'){ el.hidden = false; el.className = 'tb-bus met'; el.innerHTML = `<b>STEER YOUR METEOR</b><small>${S.touch ? 'Stick to steer · hold ⤒ to fall faster' : 'WASD to steer · hold SPACE to fall faster'} · ${Math.max(0, Math.round(me.pos.y - W.height(me.pos.x, me.pos.z)))} m</small>`; }
      else if(!el.hidden && el.classList.contains('met')) el.hidden = true;
    }
    // bots
    M.chars.forEach(ch=>{ if(ch.isBot && ch.alive && !ch.puppet) TB.Bots.update(ch, M, dt, M.api); });
    M.chars.forEach(ch=>{
      if(!ch.alive) return;
      ch.fireCd = Math.max(0, ch.fireCd - dt); ch.swing = Math.max(0, ch.swing - dt);
      ch.bloom = Math.max(0, ch.bloom - dt * 0.12);
      if(!ch.puppet){
        updateReload(ch, dt); updateUse(ch, dt);
        if(ch.burstLeft > 0){ ch.burstT -= dt; if(ch.burstT <= 0){ ch.burstT += 0.075; ch.burstLeft--; const a = ch === M.me ? aimRay() : { o: ch.burstO, d: ch.burstD }; fire(ch, a.o, a.d, true); } }
        if(ch.spin > 0 && M.t - (ch.spinT || 0) > 0.3) ch.spin = Math.max(0, ch.spin - dt * 0.9);
      }
    });
    if(M.arena) duoTick();
    if(M.bg) M.bg.tick(dt); else if(M.net) netTick(dt);
    if(M.net) M.chars.forEach(ch=>{ if(ch.beam){ const k = (M.t - ch.beamT) / 11; if(k >= 1 || !ch.alive){ S.scene.remove(ch.beam); disposeTree(ch.beam); ch.beam = null; } else ch.beam.children.forEach(m=> m.material.opacity = m.userData.op * (1 - k * k)); } });
    M.sys.update(dt); M.objs.update(dt);
    if(!M.bg) updateStorm(dt);
    updatePickups(dt);
    updateRockets(dt);
    M.chests.forEach(c=>{ if(c.open && c.t < 1){ c.t += dt; c.mesh.userData.lid.rotation.x = -Math.min(1, c.t * 3) * 1.9; } else if(!c.open) c.mesh.userData.glow.material.opacity = 0.45 + Math.sin(S.t * 4 + c.pos.x) * 0.15; });
    if(M.me.alive) updateInteract(dt);
    if(draw) landTick();
    M.fx.update(dt);
    updateTracers(dt);
    Audio.update(dt);
    updateCamera(dt);
    if(S.msgT > 0){ S.msgT -= dt; if(S.msgT <= 0) $('#tbMsg', S.el).classList.remove('on'); }
    S.flash = Math.max(0, (S.flash || 0) - dt * 1.6); S.mflash = (S.mflash || 0) - dt;
    if(S.cine && S.cine.stage === 1 && !S.presim) S.cine.frame(dt, draw);
    if(!draw) return;
    cullFar(dt);
    if(!M.bg) countrySign(dt);
    poseAll(dt); tagsTick();
    if(inVR()) TB.VR.hud(dt); else updateHud(dt);
    if(M.bg){ M.bg.render(dt); return; }
    // keep the shadows around where you are
    // (high up in a meteor or the sky, the shadows that matter are on the ground below)
    M.sky.children[0].position.set(S.camera.position.x, 0, S.camera.position.z);
    const f0 = S.camTarget || M.me.pos, focus = _v2.set(f0.x, Math.min(f0.y, Math.max(W.SEA, W.height(f0.x, f0.z)) + 20), f0.z);
    S.sun.position.set(focus.x + 60, focus.y + 120, focus.z + 40); S.sun.target.position.copy(focus);
    if(M.real){
      if(M.grass) M.grass.update(S.t, S.camera.position);
      if(M.sea && M.sea.update) M.sea.update(S.t);
      M.flashL.intensity = S.mflash > 0 ? 2.2 : 0;
    }
    if(S.post && M.real && S.gfx === 'high') S.post.render(S.scene, S.camera, { bloom: 0.28, threshold: 0.97, time: S.t, storm: S.stormK || 0, flash: S.flash });
    else { S.renderer.setRenderTarget(null); S.renderer.render(S.scene, S.camera); }
  }

  // landing in (or swimming to) another country: its name and flag
  function countrySign(dt){
    S.countryT -= dt; if(S.countryT > 0 || S.cine || S.arrive) return; S.countryT = 0.5;
    const me = S.M.me;
    if(!me.alive || (me.state !== 'ground' && me.state !== 'glide')) return;
    const c = W.countryAt(me.pos.x, me.pos.z);
    if(!c || c.id === S.country || W.inside(me.pos.x, me.pos.z) < 8) return;
    S.country = c.id;
    const poi = W.poiAt(me.pos.x, me.pos.z);
    message(c.flag + ' ' + c.name.toUpperCase(), poi ? poi.name : S.M.arena ? 'Limited-time event · in space' : 'World Update ' + W.UPDATE, 2.6, 'country');
  }
  // small things far away aren't drawn (hundreds of loot items would be hundreds of draw calls)
  function cullFar(dt){
    S.cullT = (S.cullT || 0) - dt;
    if(S.cullT > 0) return;
    S.cullT = 0.25;
    const M = S.M, c = S.camera.position;
    const near = (p, r)=>{ const dx = p.x - c.x, dz = p.z - c.z; return dx * dx + dz * dz < r * r; };
    M.pickups.forEach(p=>{ p.mesh.visible = near(p.pos, 75); });
    M.chests.forEach(ch=>{ ch.mesh.visible = near(ch.pos, ch.sid ? 900 : ch.vault != null ? 220 : 95); });
    M.boxes.forEach(b=>{ if(!b.open) b.mesh.visible = near(b.pos, 70); });
    W.cars.forEach(car=>{ if(car.mesh && !M.objs.list.find(o=> o.src === car && o.gone)) car.mesh.visible = near(car, 170); });
    // far-off parts of the world (lost in the haze anyway) aren't drawn: ground tiles, and whole countries' trees
    // (in VR, with everything drawn for two eyes, less far — the haze is thicker to match — and nothing behind you)
    const vr = !!inVR(), far = (vr ? 400 : M.real ? 900 : 720) + Math.max(0, c.y) * 2.5;
    M.terrain.children.forEach(t=>{ const bs = t.geometry.boundingSphere; t.visible = Math.hypot(bs.center.x - c.x, bs.center.z - c.z) - bs.radius < far; });
    M.nature.children.forEach(n=>{ if(n.isInstancedMesh) n.frustumCulled = vr; if(n.isInstancedMesh) n.visible = Math.hypot(n.position.x - c.x, n.position.z - c.z) - n.geometry.boundingSphere.radius < far; });
  }

  // ------------------------------------------------------------------ poses: walking, aiming, skydiving, gliding
  function poseAll(dt){
    const M = S.M, vr = inVR(), fp = vr || fpShown();
    if(M.fpArms) M.fpArms.visible = false;
    M.chars.forEach(ch=>{
      if(!ch.rig) return;   // (Battlegrounds: far away, drawn as part of a crowd)
      const rig = ch.rig, g = rig.group;
      if(!ch.alive || offPlay(ch)){ g.visible = false; if(ch.gun) ch.gun.visible = false; ch.pick.visible = false; return; }
      const far = ch !== M.me && ch.pos.distanceTo(S.camera.position) > (M.bg ? 700 : 260);
      g.visible = !far && !(ch === M.me && (S.scoped || fp));
      g.position.copy(ch.pos);
      g.rotation.y = ch.yaw;
      if(rig.duoSkin && !far) rig.duoSkin.update(dt, ch);
      if(far){ if(ch.gun) ch.gun.visible = false; ch.pick.visible = false; return; }
      const t = S.t + (ch.id.length * 1.7);
      if(ch.state === 'sky' || ch.state === 'glide'){
        animateAvatar(rig, t, { speedFactor: 0 });
        const sky = ch.state === 'sky';
        g.rotation.x = lerp(g.rotation.x, sky ? 1.15 : 0.18, 1 - Math.exp(-dt * 6));
        if(sky){ rig.leftArm.rotation.set(0.2, 0, -1.25 + Math.sin(t * 8) * 0.08); rig.rightArm.rotation.set(0.2, 0, 1.25 - Math.sin(t * 8) * 0.08); rig.leftLeg.rotation.set(0.35, 0, -0.25); rig.rightLeg.rotation.set(0.35, 0, 0.25); }
        else { rig.leftArm.rotation.set(-2.85, 0, 0.18); rig.rightArm.rotation.set(-2.85, 0, -0.18); rig.leftLeg.rotation.x = Math.sin(t * 2) * 0.12; rig.rightLeg.rotation.x = -Math.sin(t * 2) * 0.12; }
        syncSkinPose(rig, t, {}); skinPose(rig);
        if(ch.gun) ch.gun.visible = false; ch.pick.visible = false;
        return;
      }
      g.rotation.x = 0;
      if(ch.swim && ch.alive){
        animateAvatar(rig, t, { speedFactor: 0 });
        const k = Math.min(1, ch.speed / 3);
        rig.leftArm.rotation.set(-1.6 + Math.sin(t * 5) * 1.4 * k, 0, 0.2); rig.rightArm.rotation.set(-1.6 - Math.sin(t * 5) * 1.4 * k, 0, -0.2);
        rig.leftLeg.rotation.x = Math.sin(t * 7) * 0.4 * k; rig.rightLeg.rotation.x = -Math.sin(t * 7) * 0.4 * k;
        syncSkinPose(rig, t, {}); skinPose(rig);
        if(ch.gun) ch.gun.visible = false; ch.pick.visible = false;
        ch.splashT = (ch.splashT || 0) - dt;
        if(k > 0.3 && ch.splashT <= 0 && ch.pos.distanceTo(S.camera.position) < 60){ ch.splashT = 0.22; M.fx.emit('hit', ch.pos.clone().add(new V3(0, 1.3, 0)), 1, 0xe8f8ff); }
        return;
      }
      if(ch === M.me && S.celebrate){ animateAvatar(rig, S.t, { emote: { type: 'dance', startedAt: S.celebrate } }); if(ch.gun) ch.gun.visible = false; ch.pick.visible = false; return; }
      const moving = clamp(ch.speed / RUN, 0, 1);
      animateAvatar(rig, t, { speedFactor: ch.onGround ? moving : 0, jumping: !ch.onGround && ch.vel.y > 2 });
      // arms: hold the weapon up toward where you aim; swing the pickaxe; build with both hands
      const it = held(ch), pitch = ch === M.me ? S.pitch : ch.pitch || 0;
      rig.headPivot.rotation.x = -pitch * 0.55;
      const building = (ch === M.me && S.build.on) || !!ch.netBuild;
      if(ch.using){
        const k = Math.sin(S.t * 8) * 0.15;
        rig.leftArm.rotation.set(-1.2 + k, 0, 0.35); rig.rightArm.rotation.set(-1.2 - k, 0, -0.35);
      } else if(building){
        rig.leftArm.rotation.set(-1.1, 0, 0.1); rig.rightArm.rotation.set(-1.1, 0, -0.1);
      } else if(ch.sel === 0){
        const s = ch.swing > 0 ? 1 - ch.swing / 0.52 : -1, A = arms(rig);
        A.gun.rotation.set(s >= 0 ? -2.6 + Math.sin(Math.min(1, s * 1.6) * Math.PI / 2) * 2.4 : -0.55 + A.gun.rotation.x * 0.3, 0, 0);
      } else if(it && it.kind === 'weapon'){
        const reloading = !!ch.reload, A = arms(rig);
        // the support hand reaches across to the gun (inward is -z for an arm on the +x side)
        A.gun.rotation.set(-Math.PI / 2 - pitch * 0.9 + (reloading ? 0.6 : 0), 0, 0.05);
        A.sup.rotation.set(-Math.PI / 2 - pitch * 0.9 + (reloading ? 0.9 : 0.05), 0, -0.62);
      }
      syncSkinPose(rig, t, {}); skinPose(rig);
      placeHeld(ch, it, building, pitch);
      if(ch === M.me && fp) (vr ? vr.held : fpHeld)(ch, it, building, dt);
    });
  }
  function placeHeld(ch, it, building, pitch){
    const rig = ch.rig;
    const key = it && it.kind !== 'mats' && it.kind !== 'ammo' ? (it.kind === 'weapon' ? it.w + it.r : 'c' + it.c) : '';
    if(ch.gunKey !== key){
      if(ch.gun){ S.scene.remove(ch.gun); disposeTree(ch.gun); ch.gun = null; }
      if(key){ ch.gun = it.kind === 'weapon' ? I.weaponMesh(it.w, it.r) : I.consMesh(it.c); S.scene.add(ch.gun); }
      ch.gunKey = key;
    }
    if(ch.gun && ch.gun.userData.fp){ ch.gun.userData.fp = false; ch.gun.scale.setScalar(1); }
    if(ch.pick.userData.fp){ ch.pick.userData.fp = false; ch.pick.scale.setScalar(1); }
    const hand = handWorld(rig, _v);
    if(ch.sel === 0 && !building){
      ch.pick.visible = true; if(ch.gun) ch.gun.visible = false;
      const arm = gunArm(rig);
      ch.pick.position.copy(hand);
      arm.getWorldQuaternion(_q); ch.pick.quaternion.copy(_q);
      ch.pick.rotateX(Math.PI / 2);   // handle across the hand, head forward
      ch.pick.translateY(-0.12);
      return;
    }
    ch.pick.visible = false;
    if(!ch.gun) return;
    ch.gun.visible = !building;
    ch.gun.position.copy(hand);
    if(it.kind === 'weapon'){
      _e.set(-pitch, ch.yaw, 0, 'YXZ'); ch.gun.quaternion.setFromEuler(_e);
      ch.gun.translateY(-0.02); ch.gun.translateZ(-0.12);
      if(ch.reload) ch.gun.rotateZ(0.6);
    } else { _e.set(0, ch.yaw, 0, 'YXZ'); ch.gun.quaternion.setFromEuler(_e); }
  }

  // ------------------------------------------------------------------ FIRST PERSON (T · the 👁 button · the menus; remembered on this device)
  // While you're on your feet the camera sits at your eyes, and you see your arms and what you're
  // holding. Falling, gliding, the winner's cutscene and spectating stay in third person. It's only
  // your own picture: everyone else sees you as always, and aiming and damage work the same.
  const FP_EYE = 1.74, FP_FOV = 74, FP_S = 0.5;   // (FP_S: what you hold is drawn half as big and half as far — it looks the same, but doesn't poke into walls)
  function setView(first){
    S.fp = !!first; ls.set('tb_fp', S.fp ? '1' : '0');
    renderView();
  }
  function toggleView(){
    setView(!S.fp); Audio.ui();
    const me = S.M && S.M.me, back = S.touch ? 'Tap 👁 to switch back' : 'Press T to switch back';
    if(me && me.alive) message(S.fp ? '👁 FIRST PERSON' : '👁 THIRD PERSON', S.fp && me.state !== 'ground' ? 'From the moment you land' : back, 1.4);
  }
  function renderView(){
    $$('[data-view]', S.el).forEach(b=> b.classList.toggle('on', (b.dataset.view === 'first') === !!S.fp));
    $('#tbPause [data-a=view]', S.el).textContent = '👁 View: ' + (S.fp ? 'First person' : 'Third person');
    $('#tbTouch [data-t=view]', S.el).classList.toggle('on', !!S.fp);
  }
  function fpWant(){
    const me = S.M && S.M.me;
    return !!(S.fp && me && me.alive && me.state === 'ground' && S.mode === 'match' && !S.celebrate && !S.cine && !(S.arrive && !S.arrive.landed));
  }
  const fpShown = ()=> S.fpK > 0.5 && !!S.M && S.M.me.alive && S.M.me.state === 'ground';
  // your arms, in your avatar's colours (gloves if you wear a skin; none if you're an iPhone Duo)
  function fpArms(){
    const M = S.M;
    if(M.fpArms) return M.fpArms;
    const av = typeof myAvatarProfile === 'function' ? myAvatarProfile() : {}, gl = !!av.customSkin;
    const sleeve = new THREE.MeshStandardMaterial({ color: gl ? 0x232a38 : new THREE.Color(av.shirt || '#4dabf7'), roughness: 0.8 }), skin = new THREE.MeshStandardMaterial({ color: gl ? 0x3d4860 : new THREE.Color(av.skin || '#f0b98d'), roughness: 0.75 });
    const arm = ()=>{
      const a = new THREE.Group();   // (the hand at the origin, the arm running back from it)
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.2), skin), s = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.17, 0.75), sleeve);
      h.position.z = -0.06; s.position.z = -0.53; a.add(h, s); return a;
    };
    const g = M.fpArms = new THREE.Group(); g.userData.r = arm(); g.userData.l = arm();
    g.add(g.userData.r, g.userData.l); g.scale.setScalar(FP_S); S.scene.add(g);
    return g;
  }
  const _vmQ = new THREE.Quaternion(), _turn = new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), Math.PI), _lq = new THREE.Quaternion(), _le = new THREE.Euler(), _FWD = new V3(0, 0, 1);
  // what you hold, placed from the camera. (In this space +z is ahead, +y up, and your right is -x.)
  function fpHeld(me, it, building, dt){
    const M = S.M, cam = S.camera, st = M.fpSt || (M.fpSt = { ads: 0, bob: 0, amp: 0, sx: 0, sy: 0, yaw: S.yaw, pitch: S.pitch, off: new V3(-0.27, -0.27, 0.62) });
    const A = fpArms(), duo = !!me.rig.duoSkin, ease = (k)=> 1 - Math.exp(-dt * k);
    // a bob as you run, a little lag as you turn, a kick when you fire
    st.amp = lerp(st.amp, me.onGround ? clamp(me.speed / RUN, 0, 1) : 0, ease(10)); st.bob += dt * 10.5 * (0.4 + st.amp);
    st.sx = lerp(st.sx, clamp(angDiff(S.yaw, st.yaw) * 1.6, -0.09, 0.09), ease(14)); st.sy = lerp(st.sy, clamp((S.pitch - st.pitch) * 1.6, -0.07, 0.07), ease(14)); st.yaw = S.yaw; st.pitch = S.pitch;
    st.ads = lerp(st.ads, me.ads ? 1 : 0, ease(18));
    const nw = clamp(cam.aspect / 1.35, 0.4, 1);   // (a phone held upright: closer to the middle)
    const calm = 1 - st.ads * 0.85, kick = S.kickT > 0 ? S.kickT / 0.08 : 0;
    const bx = (Math.sin(st.bob) * 0.022 * st.amp - st.sx) * calm, by = (-Math.abs(Math.cos(st.bob)) * 0.026 * st.amp - st.sy) * calm;
    _vmQ.copy(cam.quaternion).multiply(_turn);
    const put = (o, x, y, z, rx, ry, rz)=>{ o.position.set(x, y, z).multiplyScalar(FP_S).applyQuaternion(_vmQ).add(cam.position); o.quaternion.copy(_vmQ).multiply(_lq.setFromEuler(_le.set(rx || 0, ry || 0, rz || 0))); o.scale.setScalar(FP_S); o.userData.fp = true; o.visible = true; };
    const reach = (arm, x, y, z, ex, ey, ez)=>{ arm.visible = true; arm.position.set(x, y, z); arm.quaternion.setFromUnitVectors(_FWD, new V3(x - ex, y - ey, z - ez).normalize()); };
    A.position.copy(cam.position); A.quaternion.copy(_vmQ);
    const R = A.userData.r, L = A.userData.l; R.visible = L.visible = false;
    if(S.scoped || building){ if(me.gun) me.gun.visible = false; me.pick.visible = false; return; }
    if(me.sel === 0){
      // the pickaxe: up at your side; a swing brings it over and down in front of you
      const s = me.swing > 0 ? 1 - me.swing / 0.52 : 1, w = me.swing > 0 ? Math.sin(Math.min(1, s * 1.5) * Math.PI) : 0;
      const x = (-0.5 + w * 0.3) * nw + bx, y = -0.62 + w * 0.16 + by, z = 1.02 + w * 0.1;
      put(me.pick, x, y, z, 0.15 + w * 1.15, 0.5 - w * 0.4, -0.3 + w * 0.15);
      reach(R, x, y, z, -0.8, -1.15, 0.2); A.visible = !duo;
      return;
    }
    if(!me.gun || !it){ return; }
    if(it.kind === 'weapon'){
      // (aiming: every gun just below the crosshair, however tall its sights are, so you see what you aim at)
      if(me.gun.userData.top === undefined){ const q0 = me.gun.quaternion.clone(), p0 = me.gun.position.clone(), s0 = me.gun.scale.x; me.gun.position.set(0, 0, 0); me.gun.quaternion.identity(); me.gun.scale.setScalar(1); me.gun.updateMatrixWorld(true); me.gun.userData.top = new THREE.Box3().setFromObject(me.gun).max.y; me.gun.position.copy(p0); me.gun.quaternion.copy(q0); me.gun.scale.setScalar(s0); }
      const rl = me.reload ? Math.sin(clamp(1 - me.reload.t / me.reload.total, 0, 1) * Math.PI) : 0;
      const x = lerp(-0.27 * nw, 0, st.ads) + bx, y = lerp(-0.27, -me.gun.userData.top - 0.035, st.ads) + by - rl * 0.16, z = lerp(0.62, 0.56, st.ads) - kick * 0.07;
      st.off.set(x, y, z);
      put(me.gun, x, y, z, -kick * 0.05 + rl * 0.35, 0, rl * 0.6);
      reach(R, x, y - 0.17, z + 0.02, -0.55, -0.85, 0.0);
      reach(L, x + 0.02, y - 0.1 - rl * 0.12, z + 0.34 - rl * 0.2, 0.42, -0.8, 0.15);
    } else {
      // a heal or shield: held up in front of you, and brought closer while you use it
      const u = me.using ? 1 : 0, sh = u * Math.sin(S.t * 8) * 0.02, x = lerp(-0.42, -0.1, u) * nw + bx, y = -0.52 + u * 0.12 + by + sh, z = 1.25 - u * 0.2;
      put(me.gun, x, y, z, 0.1, 0.3, 0);
      reach(R, x - 0.06, y + 0.02, z - 0.16, -0.75, -1.1, 0.2); if(u) reach(L, x + 0.22, y + 0.06, z - 0.04, 0.6, -1.05, 0.2);
    }
    A.visible = !duo;
  }
  // the end of the barrel you see (never on the far side of a wall you're up against)
  function fpMuzzle(){
    const M = S.M, cam = S.camera, off = M.fpSt ? M.fpSt.off : new V3(-0.27, -0.27, 0.62);
    _vmQ.copy(cam.quaternion).multiply(_turn);
    const v = new V3(off.x, off.y + 0.05, off.z + 0.75).applyQuaternion(_vmQ), len = v.length(), d = v.clone().divideScalar(len), h = trace(cam.position.clone(), d, len, M.me);
    return cam.position.clone().addScaledVector(d, h ? Math.max(0.1, h.dist - 0.15) : len);
  }

  // ------------------------------------------------------------------ camera
  function updateCamera(dt){
    const M = S.M, cam = S.camera, me = M.me;
    // in VR your head is the camera (no shaking, no zooming)
    if(inVR()){ S.scoped = false; S.fpK = 0; S.shake = 0; if(S.kickT > 0) S.kickT -= dt; TB.VR.camera(dt); haze(dt); return; }
    if(M.bg && M.bg.camera(dt)) return;
    let target = me, mode = me.state;
    if(!me.alive){ target = S.spectate && S.spectate.alive ? S.spectate : null; mode = target ? target.state : 'orbit'; }
    if(S.kickT > 0){ S.kickT -= dt; }
    S.pitch = clamp(S.pitch, -1.35, 1.25);
    const yaw = S.yaw, pitch = S.pitch;
    const f = new V3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const right = new V3(-Math.cos(yaw), 0, Math.sin(yaw));
    let fov = 78, want;
    S.scoped = false;
    // first person: in and out over a fifth of a second
    S.fpK = clamp((S.fpK || 0) + (fpWant() ? dt : -dt) / 0.2, 0, 1);
    if(S.arrive && !S.arrive.landed && target === me){
      const a = S.arrive;
      // (a little ahead of the beam, so it runs up from the bottom of the screen to where you'll land)
      const fwd = new V3(-a.dir.x, 0, -a.dir.z).normalize();
      want = me.pos.clone().addScaledVector(a.dir, 5 + a.dist * 0.04).addScaledVector(fwd, 3.5 + a.dist * 0.01);
      cam.position.copy(want); cam.lookAt(a.at);
      fov = 72; S.camTarget = a.at;
    } else if(target && mode === 'wait'){
      // waiting for your meteor (or a royale drop): high above, looking down at where you'll come in
      const c = target.pos;
      want = new V3(c.x - Math.sin(yaw) * 40, c.y + 30, c.z - Math.cos(yaw) * 40);
      cam.position.lerp(want, 1 - Math.exp(-dt * 6)); cam.lookAt(c.x + Math.sin(yaw) * 60, c.y - 90, c.z + Math.cos(yaw) * 60);
      fov = 80; S.camTarget = c;
    } else if(target && mode === 'meteor'){
      const c = target.pos.clone().add(new V3(0, 1, 0));
      want = c.clone().addScaledVector(f, -13).add(new V3(0, 4.5, 0));
      cam.position.lerp(want, 1 - Math.exp(-dt * 9)); cam.lookAt(c.clone().addScaledVector(f, 16).add(new V3(0, -4, 0)));
      fov = 90; S.camTarget = target.pos;
      if(target === me) S.shake = Math.max(S.shake || 0, 0.12);
    } else if(mode === 'bus' && M.bus.mesh.visible){
      const c = M.bus.mesh.position;
      want = c.clone().addScaledVector(f, -24).add(new V3(0, 6, 0));
      cam.position.lerp(want, 1 - Math.exp(-dt * 8)); cam.lookAt(c.clone().add(new V3(0, 2, 0)).addScaledVector(f, 10));
      S.camTarget = c;
    } else if(target && (mode === 'sky' || mode === 'glide')){
      const c = target.pos.clone().add(new V3(0, 1.5, 0));
      want = c.clone().addScaledVector(f, -(mode === 'sky' ? 8 : 6.5)).add(new V3(0, 1.8, 0));
      cam.position.lerp(want, 1 - Math.exp(-dt * 10)); cam.lookAt(c.clone().addScaledVector(f, 12));
      fov = mode === 'sky' ? 84 : 80;
      S.camTarget = target.pos;
    } else if(target && target.alive){
      const it = curWeapon(target), def = it && I.WEAPONS[it.w];
      const ads = target === me && S.ads && def;
      S.scoped = !!(ads && def.scope);
      const pivot = target.pos.clone().add(new V3(0, 1.85, 0));
      const dist = ads ? 2.7 : 3.9, sh = ads ? 0.85 : 0.95;
      const shoulder = pivot.clone().addScaledVector(right, sh).add(new V3(0, 0.25, 0));
      want = shoulder.clone().addScaledVector(f, -dist);
      // don't go through walls or the ground
      const dir = want.clone().sub(shoulder), len = dir.length(); dir.divideScalar(len);
      const hb = M.sys.raycast(shoulder, dir, len), ht = M.sys.rayTerrain(shoulder, dir, len);
      let cut = len; if(hb) cut = Math.min(cut, hb.dist - 0.3); if(M.bg){ const hs = M.objs.raycast(shoulder, dir, len); if(hs) cut = Math.min(cut, hs.dist - 0.3); } if(ht) cut = Math.min(cut, ht.dist - 0.4);
      want = shoulder.clone().addScaledVector(dir, Math.max(0.3, cut));
      cam.position.copy(want);
      if(target !== me){ cam.position.lerp(target.pos.clone().add(new V3(0, 3, 0)).addScaledVector(f, -6), 0.5); }
      fov = ads ? 78 / def.zoom : 78;
      if(target === me){
        // (your eyes glide up steps and ramps instead of jumping)
        const ey = S.fpY != null && Math.abs(me.pos.y - S.fpY) < 1 && me.onGround ? lerp(S.fpY, me.pos.y, 1 - Math.exp(-dt * 20)) : me.pos.y; S.fpY = ey;
        if(S.fpK > 0){ const k = S.fpK * S.fpK * (3 - 2 * S.fpK); cam.position.lerp(_v2.set(me.pos.x, ey + FP_EYE, me.pos.z), k); fov = lerp(fov, ads ? FP_FOV / def.zoom : FP_FOV, k); }
      }
      cam.lookAt(cam.position.clone().add(f));
      S.camTarget = target.pos;
    } else {
      // nobody to watch: slowly circle the last place
      const c = S.camTarget || new V3();
      S.yaw += dt * 0.15;
      cam.position.set(c.x - Math.sin(S.yaw) * 14, c.y + 8, c.z - Math.cos(S.yaw) * 14); cam.lookAt(c);
    }
    if(S.shake > 0){ const k = S.shake * S.shake * 0.35; cam.position.x += (Math.random() - 0.5) * k; cam.position.y += (Math.random() - 0.5) * k; cam.position.z += (Math.random() - 0.5) * k; S.shake = Math.max(0, S.shake - dt * 1.5); }
    if(Math.abs(cam.fov - fov) > 0.01){ cam.fov = lerp(cam.fov, fov, 1 - Math.exp(-dt * 14)); cam.updateProjectionMatrix(); }
    $('#tbScope', S.el).hidden = !S.scoped;
    haze(dt);
  }
  // the haze in the distance — purple, and all around you, when you're in the storm
  function haze(dt){
    if(S.M.bg) return;   // (it has a sky of its own: tb-bg-sky.js)
    const M = S.M, cam = S.camera, vr = inVR(), storm = inStorm(cam.position);
    const fog = S.scene.fog, fk = 1 - Math.exp(-dt * 4);
    S.stormK = lerp(S.stormK || 0, storm ? 1 : 0, fk);
    if(fog.isFogExp2){
      fog.color.lerp(_fogC.setHex(storm ? 0x5a3896 : M.arena ? 0x060a1c : TB.Real.horizon.getHex()), fk);
      // (thinner haze when you're high up, so you can see where you're falling)
      fog.density = lerp(fog.density, storm ? 0.024 : (vr ? 0.0032 : 0.0021) * clamp(1.15 - cam.position.y / 320, 0.35, 1), fk);
    } else {
      fog.color.lerp(_fogC.setHex(storm ? 0x6a3fb0 : 0xcfe6fb), fk);
      const up = vr ? Math.max(0, cam.position.y) * 2 : 0;
      fog.near = lerp(fog.near, storm ? 4 : vr ? 130 + up : 170, fk);
      fog.far = lerp(fog.far, storm ? 95 : vr ? 400 + up : 560, fk);
    }
    $('#tbStormFx', S.el).classList.toggle('on', storm);
  }

  // ------------------------------------------------------------------ effects: hits, chips, explosions, despawns, tracers
  function M_fx(kind, at, color){ S.M.fx.emit(kind, at, 1, color); }
  function makeFx(scene){
    const MAX = 1400;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(MAX * 3), col = new Float32Array(MAX * 3), size = new Float32Array(MAX), alpha = new Float32Array(MAX);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(size, 1)); geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, vertexColors: true, uniforms: { map: { value: I.glowTex() }, scale: { value: innerHeight } },
      vertexShader: 'attribute float size; attribute float alpha; varying vec3 vC; varying float vA; uniform float scale; void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = min(220.0, size * scale / -mv.z); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform sampler2D map; varying vec3 vC; varying float vA; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC, t.a * vA); }',
    });
    const pts = new THREE.Points(geo, mat), org = pts.position; pts.frustumCulled = false; pts.renderOrder = 8; scene.add(pts);
    const P = []; for(let n = 0; n < MAX; n++) P.push({ life: 0 });
    let head = 0;
    const cl = new THREE.Color();
    function spawn(at, v, life, sz, color, grav, grow){ const p = P[head]; head = (head + 1) % MAX; p.x = at.x; p.y = at.y; p.z = at.z; p.vx = v.x; p.vy = v.y; p.vz = v.z; p.life = p.max = life; p.size = sz; p.grav = grav; p.grow = grow || 0; cl.set(color); p.r = cl.r; p.g = cl.g; p.b = cl.b; }
    const rv = (s)=> new V3((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
    const api = {
      emit(kind, at, n, color){
        if(kind === 'hit'){ for(let k = 0; k < 6; k++) spawn(at, rv(4), 0.25, 0.25, color || 0xffffff, 0); }
        else if(kind === 'flashfp'){ spawn(at, new V3(), 0.05, 0.3, 0xffe08a, 0); spawn(at, new V3(), 0.04, 0.16, 0xffffff, 0); }   // (right in front of your eyes: a small one)
        else if(kind === 'flash'){ spawn(at, new V3(), 0.06, 0.9, 0xffe08a, 0); spawn(at, new V3(), 0.05, 0.5, 0xffffff, 0); }
        else if(kind === 'wood' || kind === 'brick' || kind === 'metal' || kind === 'dirt'){
          const c = color || (kind === 'wood' ? 0xb07a43 : kind === 'brick' ? 0xb85a40 : kind === 'metal' ? 0xffe39a : 0x9c8461);
          for(let k = 0; k < 7; k++){ const v = rv(5); v.y = Math.abs(v.y) + 1.5; spawn(at, v, 0.5, kind === 'metal' ? 0.18 : 0.28, c, 12); }
        } else if(kind === 'break'){ for(let k = 0; k < 40; k++){ const v = rv(9); v.y = Math.abs(v.y) * 0.8 + 2; spawn(at.clone().add(rv(4)), v, 0.9 + Math.random() * 0.5, 0.45, color || 0xcccccc, 14); } }
        else if(kind === 'smoke'){ spawn(at, rv(0.6), 0.9, 0.8, 0xd8d8d8, -0.5, 1.4); }
        else if(kind === 'boom'){ for(let k = 0; k < 40; k++) spawn(at, rv(16), 0.55, 1.6, k % 3 ? 0xffa23a : 0xfff1a0, 0, 1.5); for(let k = 0; k < 24; k++) spawn(at, rv(5), 1.6, 2.2, 0x6b6b6b, -1, 2.0); }
        else if(kind === 'despawn'){ for(let k = 0; k < 60; k++){ const v = rv(2); v.y = 2 + Math.random() * 6; spawn(at.clone().add(rv(1.2)), v, 1.1 + Math.random() * 0.6, 0.35, k % 2 ? 0x6fe0ff : 0xffffff, -1); } }
        else if(kind === 'meteor'){
          for(let k = 0; k < 70; k++){ const v = rv(30); v.y = Math.abs(v.y) * 0.5 + 2; spawn(at, v, 0.9 + Math.random() * 0.4, 1.3, k % 3 ? 0xb24dff : 0xffd6ff, 3, 1.2); }
          for(let k = 0; k < 26; k++) spawn(at.clone().add(rv(3)), rv(6), 1.8, 3.0, 0x4a2a6e, -0.8, 1.6);
          spawn(at, new V3(), 0.25, 9, 0xffffff, 0, 1.5);
        }
        else if(kind === 'mtrail'){ spawn(at.clone().add(rv(1.2)), rv(2), 0.75, 1.5, Math.random() < 0.5 ? 0xa64dff : 0xe0a6ff, -0.5, 1.4); }
        else if(kind === 'confetti'){ const cs = [0xc8ff4d, 0x4de3ff, 0xff5c72, 0xffd23f, 0xb06bff]; for(let k = 0; k < 120; k++){ const v = rv(10); v.y = 6 + Math.random() * 8; spawn(at, v, 2.5, 0.3, cs[k % 5], 6); } }
      },
      // (Battlegrounds: thousands of km from the middle, positions are given from a point near you)
      from(x, z){ org.set(x, 0, z); },
      update(dt){
        let n = 0;
        for(const p of P){
          if(p.life <= 0){ alpha[n] = 0; size[n] = 0; n++; continue; }
          p.life -= dt; p.vy -= p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
          const k = Math.max(0, p.life / p.max);
          pos[n * 3] = p.x - org.x; pos[n * 3 + 1] = p.y; pos[n * 3 + 2] = p.z - org.z;
          col[n * 3] = p.r; col[n * 3 + 1] = p.g; col[n * 3 + 2] = p.b;
          size[n] = p.size * (1 + (1 - k) * p.grow); alpha[n] = Math.min(1, k * 2);
          n++;
        }
        geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true; geo.attributes.size.needsUpdate = true; geo.attributes.alpha.needsUpdate = true;
        mat.uniforms.scale.value = innerHeight * 0.5;
      },
    };
    return api;
  }
  function tracer(a, b, r){
    const M = S.M;
    const g = new THREE.BufferGeometry().setFromPoints([new V3(), b.clone().sub(a)]);
    const m = new THREE.Line(g, new THREE.LineBasicMaterial({ color: r >= 3 ? I.RAR[r].hex : 0xfff2b0, transparent: true, opacity: 0.85 }));
    m.position.copy(a); S.scene.add(m); M.tracers.push({ m, t: 0.07 });
  }
  function updateTracers(dt){
    const a = S.M.tracers;
    for(let n = a.length - 1; n >= 0; n--){ const tr = a[n]; tr.t -= dt; tr.m.material.opacity = Math.max(0, tr.t / 0.07) * 0.85; if(tr.t <= 0){ S.scene.remove(tr.m); tr.m.geometry.dispose(); tr.m.material.dispose(); a.splice(n, 1); } }
  }

  // ------------------------------------------------------------------ HUD
  let hudDirty = true;
  function hotbarDirty(){ hudDirty = true; }
  const fmtT = (s)=>{ s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function updateHud(dt, force){
    const M = S.M, me = M.me, el = S.el;
    // health + shield
    $('#tbHpB', el).style.width = me.hp + '%'; $('#tbHpN', el).textContent = Math.ceil(me.hp);
    $('#tbShB', el).style.width = me.sh + '%'; $('#tbShN', el).textContent = Math.ceil(me.sh);
    $('#tbAlive', el).textContent = M.alive; $('#tbKills', el).textContent = M.kills;
    const uk = (M.pass ? runLvOf(M.pass) : 0) + '|' + !!M.anchor + '|' + me.alive + '|' + !!M.runSaved;
    if(uk !== M.ultKey){ M.ultKey = uk; renderUltChip(); }
    const st = stormTimer(); $('#tbStorm', el).textContent = fmtT(st.secs);
    $('#tbStorm', el).parentNode.classList.toggle('shrink', st.label === 'Shrinking');
    // ammo + weapon name
    const it = held(me), wn = $('#tbWName', el), am = $('#tbAmmo', el);
    if(S.build.on){ wn.textContent = 'BUILDING'; am.innerHTML = `<b>${me.mats[S.build.mat]}</b><small>${S.build.mat.toUpperCase()}</small>`; }
    else if(it && it.kind === 'weapon'){ const def = I.WEAPONS[it.w]; wn.innerHTML = `<span style="color:${I.RAR[it.r].color}">${esc(I.itemName(it))}</span>`; am.innerHTML = `<b>${it.mag}</b><small>/ ${me.ammo[def.ammo]}</small>`; }
    else if(it && it.kind === 'cons'){ wn.textContent = I.CONS[it.c].name; am.innerHTML = `<b>×${it.n}</b>`; }
    else { wn.textContent = me.sel === 0 ? 'Pickaxe' : ''; am.innerHTML = ''; }
    if(hudDirty || force){ hudDirty = false; renderHotbar(); renderMats(); }
    // crosshair: spread grows with bloom
    const cross = $('#tbCross', el), wpn = curWeapon(me);
    const spread = wpn ? curSpread(me, I.WEAPONS[wpn.w]) : 0.01;
    const px = clamp(spread * innerHeight * 0.9, 3, 60);
    cross.style.setProperty('--g', px + 'px');
    cross.className = 'tb-cross' + (S.build.on ? ' build' : me.sel === 0 ? ' dot' : wpn && wpn.w === 'pump' ? ' circle' : '') + (S.scoped ? ' hide' : '') + (me.state !== 'ground' ? ' hide' : '') + (S.lock && S.lock.alive ? ' lock' : '');
    // reload / use progress
    const ring = $('#tbRing', el), rl = me.reload;
    ring.style.display = rl ? 'block' : 'none';
    if(rl) $('#tbRingP', el).style.strokeDashoffset = 150.8 * (rl.t / rl.total);
    const use = $('#tbUse', el);
    use.hidden = !me.using;
    if(me.using){ $('#tbUseT', el).textContent = 'Using ' + I.CONS[me.using.it.c].name + ' · ' + me.using.t.toFixed(1) + 's'; $('#tbUseB', el).style.width = (100 * (1 - me.using.t / me.using.total)) + '%'; }
    // the storm message
    $('#tbStormMsg', el).textContent = st.label === 'Shrinking' ? 'Storm eye shrinking' : st.label === 'Final' ? '' : M.storm.next ? 'Storm eye shrinks in ' + fmtT(st.secs) : 'Storm forms in ' + fmtT(st.secs);
    // minimap (a few times a second is plenty)
    S.miniT = (S.miniT || 0) - dt;
    if(S.miniT <= 0 || force){ S.miniT = 0.12; drawMini(); }
    if(S.mapOn && !M.bg) drawMap();
    if(M.bg) M.bg.hud(dt);
    updateDmgNumbers(dt); whoTick(dt);
  }
  function renderHotbar(){
    const me = S.M.me, el = $('#tbHotbar', S.el);
    const slot = (n, it, sel)=>{
      const rar = it ? I.RAR[I.itemRar(it)] : null;
      const icon = n === 0 ? I.icon('pickaxe') : it ? I.icon(it.kind === 'weapon' ? it.w : it.c) : '';
      const count = it ? (it.kind === 'weapon' ? it.mag : '×' + it.n) : '';
      return `<div class="sl${sel ? ' on' : ''}${n === 0 ? ' pick' : ''}${it && I.itemRar(it) === I.MYTHIC ? ' my' : ''}${it && I.itemRar(it) === I.ULT ? ' ul' : ''}" data-s="${n}" style="${rar ? `--a:${rar.bg[0]};--b:${rar.bg[1]}` : ''}">${icon ? `<img src="${icon}" alt="">` : ''}<span class="k">${n + 1}</span>${count !== '' ? `<span class="c">${count}</span>` : ''}</div>`;
    };
    el.innerHTML = slot(0, null, me.sel === 0 && !S.build.on) + me.slots.map((it, n)=> slot(n + 1, it, me.sel === n + 1 && !S.build.on)).join('');
    $$('.sl', el).forEach(s=> s.addEventListener('pointerdown', (e)=>{ e.stopPropagation(); select(me, +s.dataset.s); }));
  }
  function renderMats(){
    const me = S.M.me;
    $('#tbMats', S.el).innerHTML = ['wood', 'brick', 'metal'].map(m=> `<div class="m${S.build.on && S.build.mat === m ? ' on' : ''}"><img src="${I.icon(m)}" alt=""><b>${me.mats[m]}</b></div>`).join('');
  }
  function renderBuildBar(){
    const b = S.build, keys = { wall: S.touch ? '' : 'Q', floor: S.touch ? '' : 'X', ramp: S.touch ? '' : 'C', cone: S.touch ? '' : 'V' };
    const names = { wall: 'Wall', floor: 'Floor', ramp: 'Ramp', cone: 'Roof' };
    $('#tbBuildBar', S.el).innerHTML = ['wall', 'floor', 'ramp', 'cone'].map(p=> `<button class="${b.piece === p ? 'on' : ''}" data-p="${p}"><i class="pc ${p}"></i><span>${names[p]}</span>${keys[p] ? `<em>${keys[p]}</em>` : ''}</button>`).join('') +
      `<button class="mat" data-p="mat"><img src="${I.icon(b.mat)}" alt=""><span>${b.mat}</span>${S.touch ? '' : '<em>RMB</em>'}</button>`;
    $$('#tbBuildBar button', S.el).forEach(btn=> btn.addEventListener('pointerdown', (e)=>{ e.stopPropagation(); if(btn.dataset.p === 'mat') cycleMat(); else setBuild(true, btn.dataset.p); }));
    renderMats();
  }
  function matPop(m, n){ const el = $('#tbMats', S.el); if(!el) return; const d = document.createElement('div'); d.className = 'tb-matpop'; d.innerHTML = `+${n} <img src="${I.icon(m)}" alt="">`; el.appendChild(d); setTimeout(()=> d.remove(), 900); hotbarDirty(); }
  function message(big, small, secs, cls){
    const el = $('#tbMsg', S.el);
    el.className = 'tb-msg on' + (cls ? ' ' + cls : '');
    el.innerHTML = (big ? `<b>${esc(big)}</b>` : '') + (small ? `<span>${esc(small)}</span>` : '');
    S.msgT = secs || 2;
  }
  function banner(big, small, secs){ message(big, small, secs, 'banner'); }
  function pushFeed(html, mine){
    const el = $('#tbFeed', S.el);
    const d = document.createElement('div'); d.className = 'ln' + (mine ? ' me' : ''); d.innerHTML = html;
    el.appendChild(d); while(el.children.length > 5) el.firstChild.remove();
    setTimeout(()=>{ d.classList.add('out'); setTimeout(()=> d.remove(), 400); }, 6000);
  }
  const dmgs = [];
  function dmgNumber(at, n, shield, head){
    if(inVR()){ TB.VR.dmg(at, n, shield, head); return; }
    const d = document.createElement('div'); d.className = 'tb-dn' + (shield ? ' sh' : '') + (head ? ' hd' : '');
    d.textContent = n; $('#tbDmgs', S.el).appendChild(d);
    dmgs.push({ d, at: at.clone().add(new V3((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8)), t: 0 });
  }
  function updateDmgNumbers(dt){
    for(let n = dmgs.length - 1; n >= 0; n--){
      const e = dmgs[n]; e.t += dt;
      const p = e.at.clone().add(new V3(0, e.t * 1.2, 0)).project(S.camera);
      if(e.t > 0.9 || p.z > 1){ e.d.remove(); dmgs.splice(n, 1); continue; }
      e.d.style.transform = `translate(${(p.x * 0.5 + 0.5) * innerWidth}px, ${(-p.y * 0.5 + 0.5) * innerHeight}px) translate(-50%,-50%) scale(${1 + Math.max(0, 0.25 - e.t) * 2})`;
      e.d.style.opacity = String(Math.min(1, (0.9 - e.t) * 4));
    }
  }
  function hitMarker(kill){ if(inVR()) TB.VR.hit(kill); const el = $('#tbHit', S.el); el.className = 'tb-hit on' + (kill ? ' kill' : ''); clearTimeout(S.hitT); S.hitT = setTimeout(()=> el.className = 'tb-hit', kill ? 380 : 140); }
  function hurtFlash(kind){ if(inVR()) TB.VR.hurt(kind); const el = $('#tbHurt', S.el); el.className = 'tb-hurt on ' + kind; clearTimeout(S.hurtT); S.hurtT = setTimeout(()=> el.className = 'tb-hurt', 260); if(kind !== 'storm') Audio.hurt(kind === 'shield'); }
  // minimap: north up, centred on you
  function drawMini(){
    if(S.M.bg){ S.M.bg.mini(); return; }
    const cv = $('#tbMini', S.el), x = cv.getContext('2d'), M = S.M, me = M.me;
    const size = cv.width, span = 170, img = S.mini, MAPR = W.MAPR;
    const c = S.camTarget || me.pos;
    const toPx = (wx, wz)=> [size / 2 + (wx - c.x) / span * size, size / 2 + (wz - c.z) / span * size];
    x.save(); x.clearRect(0, 0, size, size);
    x.beginPath(); x.rect(0, 0, size, size); x.clip();
    const sx = (c.x - span / 2 + MAPR) / (2 * MAPR) * img.width, sz = (c.z - span / 2 + MAPR) / (2 * MAPR) * img.height, sw = span / (2 * MAPR) * img.width;
    x.fillStyle = M.arena ? '#050816' : '#2b8ec0'; x.fillRect(0, 0, size, size);
    x.drawImage(img, sx, sz, sw, sw, 0, 0, size, size);
    drawStormOn(x, toPx, size / span);
    drawVaultsOn(x, toPx, false); drawMatesOn(x, toPx, false, size);
    if(M.bus.mesh.visible){ x.strokeStyle = 'rgba(255,255,255,0.8)'; x.setLineDash([6, 5]); x.lineWidth = 2; x.beginPath(); const a = toPx(M.bus.from.x, M.bus.from.z), b = toPx(M.bus.to.x, M.bus.to.z); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); x.setLineDash([]); const p = toPx(M.bus.mesh.position.x, M.bus.mesh.position.z); x.fillStyle = '#ffd23f'; x.beginPath(); x.arc(p[0], p[1], 5, 0, 7); x.fill(); }
    // you: an arrow the way you face
    const p = toPx(me.pos.x, me.pos.z);
    x.translate(p[0], p[1]); x.rotate(-S.yaw + Math.PI);
    x.fillStyle = '#fff'; x.strokeStyle = '#111'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, -8); x.lineTo(6, 7); x.lineTo(0, 3); x.lineTo(-6, 7); x.closePath(); x.fill(); x.stroke();
    x.restore();
  }
  function drawStormOn(x, toPx, scale){
    const st = S.M.storm;
    const c = toPx(st.cx, st.cz);
    x.save();
    if(!st.formed){ if(st.next){ const n = toPx(st.next.cx, st.next.cz); x.strokeStyle = '#fff'; x.lineWidth = 2.2; x.beginPath(); x.arc(n[0], n[1], Math.max(1, st.next.r * scale), 0, TAU); x.stroke(); } x.restore(); return; }
    x.fillStyle = 'rgba(120,50,200,0.45)';
    x.beginPath(); x.rect(-2000, -2000, 6000, 6000); x.arc(c[0], c[1], Math.max(0.5, st.r * scale), 0, TAU, true); x.fill('evenodd');
    x.strokeStyle = 'rgba(200,140,255,0.9)'; x.lineWidth = 2; x.beginPath(); x.arc(c[0], c[1], st.r * scale, 0, TAU); x.stroke();
    if(st.next){ const n = toPx(st.next.cx, st.next.cz); x.strokeStyle = '#fff'; x.lineWidth = 2.2; x.beginPath(); x.arc(n[0], n[1], Math.max(1, st.next.r * scale), 0, TAU); x.stroke(); }
    x.restore();
  }
  function toggleMap(on){
    if(S.M && S.M.bg){ S.M.bg.map(on); return; }
    S.mapOn = on === undefined ? !S.mapOn : on;
    $('#tbMap', S.el).hidden = !S.mapOn;
    if(S.mapOn){ if(document.pointerLockElement) document.exitPointerLock(); drawMap(); }
  }
  function drawMap(){
    const cv = $('#tbMapC', S.el), x = cv.getContext('2d'), M = S.M, size = cv.width, MAPR = W.MAPR;
    const toPx = (wx, wz)=> [(wx / MAPR * 0.5 + 0.5) * size, (wz / MAPR * 0.5 + 0.5) * size];
    x.fillStyle = M.arena ? '#050816' : '#2b8ec0'; x.fillRect(0, 0, size, size);
    x.drawImage(S.mini, 0, 0, size, size);
    drawStormOn(x, toPx, size / (2 * MAPR));
    drawVaultsOn(x, toPx, true); drawMatesOn(x, toPx, true, size);
    x.textAlign = 'center';
    x.font = '800 12px "Nunito Sans", sans-serif';
    W.POIS.forEach(p=>{ const [px, py] = toPx(p.x, p.z); x.lineWidth = 3; x.strokeStyle = 'rgba(0,0,0,0.6)'; x.strokeText(p.name.toUpperCase(), px, py); x.fillStyle = '#fff'; x.fillText(p.name.toUpperCase(), px, py); });
    x.font = '900 26px "Nunito Sans", sans-serif';
    W.COUNTRIES.forEach(c=>{ const [px, py] = toPx(c.cx, c.cz - c.R - 22); x.lineWidth = 6; x.strokeStyle = 'rgba(0,0,0,0.7)'; x.strokeText(c.flag + ' ' + c.name.toUpperCase(), px, py); x.fillStyle = '#ffd23f'; x.fillText(c.flag + ' ' + c.name.toUpperCase(), px, py); });
    if(M.bus.mesh.visible){ x.strokeStyle = '#fff'; x.setLineDash([12, 9]); x.lineWidth = 3; x.beginPath(); const a = toPx(M.bus.from.x, M.bus.from.z), b = toPx(M.bus.to.x, M.bus.to.z); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); x.setLineDash([]); }
    const me = M.me, p = toPx(me.pos.x, me.pos.z);
    x.save(); x.translate(p[0], p[1]); x.rotate(-S.yaw + Math.PI); x.fillStyle = '#ffd23f'; x.strokeStyle = '#111'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, -14); x.lineTo(10, 12); x.lineTo(0, 5); x.lineTo(-10, 12); x.closePath(); x.fill(); x.stroke(); x.restore();
  }

  // ------------------------------------------------------------------ input
  function onTop(t){ if(S.el.contains(t)) return true; const q = t.getBoundingClientRect(); if(!q.width) return false; const e = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!e && (e === t || t.contains(e) || e.contains(t) && !e.contains(S.el)); }
  const BUILD_KEYS = { KeyQ: 'wall', KeyX: 'floor', KeyC: 'ramp', KeyV: 'cone', F1: 'wall', F2: 'floor', F3: 'ramp', F4: 'cone' };
  function onKey(e){
    if(!S || S.outfit) return;   // (the Neoblox locker is open on top: its keys are its own)
    // typing? Only if you can see the box you're typing in: one that's underneath the game lets go of the keyboard
    const t = e.target; if(t && (t.tagName === 'INPUT' && t.type !== 'range' || t.tagName === 'TEXTAREA' || t.isContentEditable)){ if(onTop(t)) return; try{ t.blur(); }catch(err){} e.preventDefault(); }
    e.stopImmediatePropagation();
    const down = e.type === 'keydown';
    if(down && ['Space', 'Tab', 'F1', 'F2', 'F3', 'F4', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    S.keys[e.code] = down;
    if(e.code === 'Tab' && !down && S.rosterOn && S.mode === 'match') showRoster(false);
    if(!down || e.repeat) return;
    Audio.resume();
    if(S.cine && S.cine.stage === 2){ if(e.code === 'Enter' || e.code === 'Space') S.cine.skip(); else if(e.code === 'Escape') S.cine.end(); return; }
    if(S.mode === 'event'){ if(S.ev) S.ev.key(e.code); return; }
    if(S.mode !== 'match' || S.presim) { if(S.mode === 'lobby') lobbyKey(e); return; }
    if(S.adminOn){ if(e.code === 'Escape' || e.code === 'KeyP') toggleAdmin(false); return; }
    if(S.M.bg && !S.paused && S.M.bg.key(e)) return;
    if(e.code === 'KeyP' && isAdmin() && !S.paused){ toggleAdmin(true); return; }
    if(e.code === 'Escape'){ if(S.mapOn) toggleMap(false); else setPaused(!S.paused); return; }
    if(S.paused) return;
    const me = S.M.me;
    if(e.code === 'KeyM'){ toggleMap(); return; }
    if(e.code === 'Tab'){ showRoster(true); return; }
    if(e.code === 'KeyT'){ toggleView(); return; }
    if(e.code === 'Space') S.jumpPressed = true;
    if(!me.alive) return;
    if(BUILD_KEYS[e.code]){
      const p = BUILD_KEYS[e.code];
      if(e.code === 'KeyQ' && S.build.on && S.build.piece === 'wall') setBuild(false);
      else setBuild(true, p);
      return;
    }
    if(e.code === 'KeyG' && S.build.on){ cycleMat(); return; }
    if(e.code === 'KeyR'){ if(S.build.on) cycleMat(); else startReload(me); return; }
    if(e.code.startsWith('Digit')){ const n = +e.code.slice(5) - 1; if(n >= 0 && n <= 5) select(me, n); return; }
  }
  function onMouseDown(e){
    if(!S || S.mode !== 'match' || S.paused || S.presim) return;
    if(e.target !== S.canvas && !e.target.closest('.tb-hud') || e.target.closest('.tb-adminchip, .tb-stats .who, .tb-roster')) return;
    Audio.resume();
    if(!S.touch && document.pointerLockElement !== S.canvas){ try{ S.canvas.requestPointerLock(); }catch(err){} if(S.M.me.state !== 'bus') return; }
    if(e.button === 0) S.mouse.l = true;
    if(e.button === 2){ if(S.build.on) cycleMat(); else S.mouse.r = true; }
  }
  function onMouseUp(e){ if(!S) return; if(e.button === 0) S.mouse.l = false; if(e.button === 2) S.mouse.r = false; }
  function onMouseMove(e){
    if(!S || S.mode !== 'match' || S.paused || document.pointerLockElement !== S.canvas) return;
    // (some browsers send one huge jump just as the mouse is locked: that's not you)
    if(S.newLock){ S.newLock = false; if(Math.abs(e.movementX) + Math.abs(e.movementY) > 80) return; }
    const k = S.sens * 0.00012 * (S.ads ? 0.6 / Math.max(1, (curWeapon(S.M.me) ? I.WEAPONS[curWeapon(S.M.me).w].zoom * 0.6 : 1)) : 1);
    S.yaw -= e.movementX * k; S.pitch -= e.movementY * k;
  }
  function onWheel(e){
    if(!S || S.mode !== 'match' || !S.M.me.alive) return;
    const me = S.M.me; select(me, (me.sel + (e.deltaY > 0 ? 1 : 5)) % 6);
  }
  function onLockChange(){
    if(S && document.pointerLockElement === S.canvas) S.newLock = true;
    // (a lock that arrives late — during the cutscene, or after the match — is let go straight away)
    if(S && document.pointerLockElement === S.canvas && ((S.cine && S.cine.stage === 2) || S.mode !== 'match' || S.adminOn)){ document.exitPointerLock(); return; }
    if(S && S.mode === 'match' && !S.touch && document.pointerLockElement !== S.canvas && !S.mapOn && !S.paused && !S.adminOn && S.M && S.M.me.alive && !S.manual) setPaused(true);
  }
  const ctx = (e)=>{ if(S) e.preventDefault(); };
  // touch: a joystick on the left, drag anywhere else to look, buttons on the right.
  // (touches on a menu belong to the menu: cancelling them would kill its taps, sliders and scrolling)
  const TOUCH_MENUS = '.tb-stats .who, .tb-roster, .tb-bgmap, .tb-bgtelb, .tb-pause, .tb-admin, .tb-adminchip, .tb-map, .tb-results, .tb-spec';
  const onMenu = (t)=> !!(t.target.closest && t.target.closest(TOUCH_MENUS));
  function onTouchStart(e){
    if(!S || S.mode !== 'match') return;
    Audio.resume();
    if([...e.changedTouches].every(onMenu)) return;
    for(const t of e.changedTouches){
      const btn = t.target.closest && t.target.closest('.tb-tb');
      if(btn){ touchButton(btn.dataset.t, true, t.identifier); if(btn.dataset.t === 'fire' || btn.dataset.t === 'aim') S.lookId = S.lookId == null ? t.identifier : S.lookId; S.lastLook = { x: t.clientX, y: t.clientY, id: t.identifier }; continue; }
      // a hotbar slot: switch to it right here too (some phones' browsers are slow to send the tap on)
      const sl = t.target.closest && t.target.closest('#tbHotbar .sl');
      if(sl && S.M && S.M.me.alive){ select(S.M.me, +sl.dataset.s); continue; }
      if(t.target.closest && (t.target.closest('.tb-hotbar') || t.target.closest('.tb-buildbar') || onMenu(t))) continue;
      if(t.clientX < innerWidth * 0.42 && S.stickId == null){ S.stickId = t.identifier; S.stick0 = { x: t.clientX, y: t.clientY }; const st = $('#tbStick', S.el); st.style.left = t.clientX + 'px'; st.style.top = t.clientY + 'px'; st.classList.add('on'); }
      else if(S.lookId == null){ S.lookId = t.identifier; S.lastLook = { x: t.clientX, y: t.clientY, id: t.identifier }; }
    }
    e.preventDefault();
  }
  function onTouchMove(e){
    if(!S || S.mode !== 'match' || [...e.changedTouches].every(onMenu)) return;
    for(const t of e.changedTouches){
      if(t.identifier === S.stickId){
        const dx = t.clientX - S.stick0.x, dy = t.clientY - S.stick0.y, d = Math.hypot(dx, dy), m = 55, k = Math.min(1, d / m);
        S.tin.mx = d > 6 ? dx / d * k : 0; S.tin.mz = d > 6 ? -dy / d * k : 0;
        $('#tbStick b', S.el).style.transform = `translate(${dx / Math.max(d, 1) * Math.min(d, m)}px, ${dy / Math.max(d, 1) * Math.min(d, m)}px)`;
      } else if(S.lastLook && t.identifier === S.lastLook.id){
        const k = S.sens * 0.00032 * (S.ads ? 0.55 : 1);
        S.yaw -= (t.clientX - S.lastLook.x) * k; S.pitch -= (t.clientY - S.lastLook.y) * k;
        S.lastLook.x = t.clientX; S.lastLook.y = t.clientY;
      }
    }
    e.preventDefault();
  }
  function onTouchEnd(e){
    if(!S) return;
    for(const t of e.changedTouches){
      if(t.identifier === S.stickId){ S.stickId = null; S.tin.mx = S.tin.mz = 0; $('#tbStick', S.el).classList.remove('on'); $('#tbStick b', S.el).style.transform = ''; }
      if(S.lastLook && t.identifier === S.lastLook.id){ S.lastLook = null; S.lookId = null; }
      Object.keys(S.touchBtn || {}).forEach(k=>{ if(S.touchBtn[k] === t.identifier){ touchButton(k, false); } });
    }
  }
  function touchButton(kind, down, id){
    S.touchBtn = S.touchBtn || {};
    if(down) S.touchBtn[kind] = id; else delete S.touchBtn[kind];
    const me = S.M && S.M.me;
    if(kind === 'jump') S.tin.jump = down;
    if(kind === 'fire') S.tin.fire = down;
    else if(kind === 'aim'){ if(down) S.tin.aim = !S.tin.aim; }
    else if(kind === 'use') S.tin.use = down;
    else if(kind === 'down') S.tin.down = down;
    else if(!down) return;
    else if(kind === 'jump') S.jumpPressed = true;
    else if(kind === 'build') setBuild(!S.build.on);
    else if(kind === 'reload' && me) startReload(me);
    else if(kind === 'map') toggleMap();
    else if(kind === 'view') toggleView();
    else if(kind === 'pause') setPaused(true);
  }
  function installInput(){
    window.addEventListener('keydown', onKey, true); window.addEventListener('keyup', onKey, true);
    window.addEventListener('mousedown', onMouseDown, true); window.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('mousemove', onMouseMove, true); window.addEventListener('wheel', onWheel, { passive: true });
    document.addEventListener('pointerlockchange', onLockChange);
    S.el.addEventListener('contextmenu', ctx);
    S.el.addEventListener('touchstart', onTouchStart, { passive: false }); S.el.addEventListener('touchmove', onTouchMove, { passive: false });
    S.el.addEventListener('touchend', onTouchEnd); S.el.addEventListener('touchcancel', onTouchEnd);
  }
  function removeInput(){
    window.removeEventListener('keydown', onKey, true); window.removeEventListener('keyup', onKey, true);
    window.removeEventListener('mousedown', onMouseDown, true); window.removeEventListener('mouseup', onMouseUp, true);
    window.removeEventListener('mousemove', onMouseMove, true); window.removeEventListener('wheel', onWheel);
    document.removeEventListener('pointerlockchange', onLockChange);
  }
  function setPaused(on){
    if(S.mode !== 'match') return;
    S.paused = on;
    showRoster(false); if(on){ $('#tbPMode', S.el).textContent = matchName(); $('#tbPWho', S.el).innerHTML = S.M.bg ? '' : rosterHtml(false); renderPauseAssist(); renderView(); const b = $('#tbPause [data-a=tel]', S.el); b.hidden = !S.M.bg; if(S.M.bg){ b.textContent = '📡 Telemetry: ' + (S.M.bg.telOn() ? 'On' : 'Off'); b.classList.toggle('sw-on', !!S.M.bg.telOn()); b.classList.toggle('sw-off', !S.M.bg.telOn()); } }
    $('#tbPause', S.el).hidden = !on;
    $('#tbPause [data-a=gfx]', S.el).textContent = 'Graphics: ' + (S.gfx === 'high' ? 'High' : 'Fast');
    S.mouse.l = S.mouse.r = false; S.keys = {};
    if(on && document.pointerLockElement) document.exitPointerLock();
    if(!(S.M && S.M.net)) Audio.pause(on);
  }
  function pauseAction(a){
    if(a === 'resume'){ setPaused(false); if(!S.touch) try{ S.canvas.requestPointerLock(); }catch(e){} }
    else if(a === 'aa' || a === 'as') setAssist(a);
    else if(a === 'view'){ Audio.ui(); setView(!S.fp); }
    else if(a === 'admin'){ $('#tbPause', S.el).hidden = true; toggleAdmin(true); }
    else if(a === 'vr') TB.VR.enter();
    else if(a === 'tel'){ if(S.M && S.M.bg) S.M.bg.telemetry(); }
    else if(a === 'gfx'){ S.gfx = S.gfx === 'high' ? 'low' : 'high'; ls.set('tb_gfx', S.gfx); applyGfx(); $('#tbPause [data-a=gfx]', S.el).textContent = 'Graphics: ' + (S.gfx === 'high' ? 'High' : 'Fast'); }
    else if(a === 'leave'){ if(S.M && !S.M.recorded && S.M.me){ S.M.recorded = true; progressFor(S.M, { left: true }); } S.paused = false; $('#tbPause', S.el).hidden = true; ls.set('tb_streak', '0'); Audio.pause(false); Audio.bus(false); Audio.sky(false); Audio.meteor(false); netLeave(); enterLobby(); }
  }

  // ------------------------------------------------------------------ the end: you're out, or you won
  function playerDied(by, how){
    const M = S.M;
    S.build.on = false; $('#tbBuildBar', S.el).hidden = true; M.ghost.show(null);
    S.spectate = by && by !== M.me && by.alive ? by : null;
    Audio.sky(false);
    later(1.6, ()=>{ if(!M.ended || M.chars.find(c=> c.alive) !== M.me) showResults(false); });
  }
  function endMatch(){
    const M = S.M; if(M.ended || M.bg) return;   // (the endless war has no end)
    M.ended = true;
    const winner = M.chars.find(c=> c.alive);
    M.winner = winner ? winner.name : null;
    if(S.cineNext || (S.cine && S.cine.stage === 2)) return;
    if(winner === M.me){
      M.me.place = 1;
      grantRoyale();
      claimWinReward();
      Audio.victory();
      // ULTIMATE: your run carries on — the winner's cutscene starts right away (you keep running),
      // then straight into the next match
      if(M.ult && TB.Cine){ recordStats(true); if(startCine()) return; }
      setBuild(false);
      banner('#1 VICTORY', 'Last one standing! 👑 Ultimate Royale unlocked' + (M.plus ? ` · 🪙 +${fmtN(PLUS_REWARD)}` : ''), 4);
      M.fx.emit('confetti', M.me.pos.clone().add(new V3(0, 2, 0)), 1);
      S.celebrate = S.t;
      later(2.6, ()=> showResults(true));
    } else if(winner && !M.me.alive){
      pushFeed(`<b>${esc(winner.name)}</b> won the match`, false);
      S.spectate = winner;
    }
  }
  // your stats on this device (once per match) — and your streak: wins in a row
  function recordStats(won){
    const M = S.M, me = M.me;
    if(M.recorded) return; M.recorded = true;
    const place = won ? 1 : me.place || M.alive + 1;
    const best = +ls.get('tb_best', '0'); if(!best || place < best) ls.set('tb_best', place);
    if(won) ls.set('tb_wins', +ls.get('tb_wins', '0') + 1);
    ls.set('tb_kills', +ls.get('tb_kills', '0') + M.kills);
    ls.set('tb_streak', won ? +ls.get('tb_streak', '0') + 1 : 0);
    M.prog = progressFor(M, { place, won });
  }
  // XP, daily quests and career stats (TB.Progress; kept on this device). Leaving early still
  // counts what you did — just not the match itself or a place.
  function progressFor(M, o){
    const me = M.me;
    try{ return PG().match({ ended: M.runsEnded || 0, endedXp: M.endedXp || 0, kills: M.kills, place: o.place || 24, won: !!o.won, left: !!o.left, dmg: me.dmgDealt || 0, chests: M.myChests || 0, builds: me.built || 0, heals: M.myHeals || 0, alive: Math.max(0, M.t - (M.joinedAt || 0)), ult: !!M.ult, online: !!M.net, noXp: !!M.adminUsed }); }catch(e){ return null; }
  }
  function xpHtml(M){
    const r = M.prog; if(!r) return '';
    if(M.adminUsed) return `<div class="tb-xpwin"><span>🛡️ Admin tools used — no XP this match</span></div>`;
    return `<div class="tb-xpwin"><span class="tot">⭐ <b>+${fmtN(r.xp)} XP</b>${r.lv > r.lv0 ? ` <em>LEVEL UP! ${r.lv}</em>` : ''}</span>${r.quests.map(q=> `<span class="q">📜 ${esc(q.t)} <b>+${fmtN(q.xp)}</b></span>`).join('')}</div>`;
  }

  // ------------------------------------------------------------------ the winner's cutscene (ULTIMATE): beamed up, through space, into the next match
  // carrying on a run (the 👑 Ultimate Royale button in the lobby, or JOIN IN PROGRESS after a win):
  // the cutscene from the space part, then down the beam into the match — built while it plays
  function continueRun(){
    if(S.cine) return;
    if(!TB.Cine){ netLeave(); disposeMatch(); startMatch({ royale: true }); return; }
    try{
      S.cine = TB.Cine.create({
        from: 'space', renderer: S.renderer, scene: null, el: S.el, me: null, level: Math.max(1, runLvOf(runPass())),
        camera: ()=> S.camera, makeRig: ()=> makeRig(false), pose: cinePose,
        audio: { ui: ()=> Audio.ui(), cue: (shot)=> Audio.cine(shot), say: (txt)=> Audio.say(txt) },
        onStage2: cineStage2, prepare: cinePrepare,
        ready: ()=>{ const n = S.cineNext; return { done: !!(n && (n.ready || n.failed)), pct: n ? n.pct : 0 }; },
        onChoice: (choice, cine)=> cineChoice(choice, cine),
      });
    }catch(e){ console.warn('cutscene', e); S.cine = null; netLeave(); disposeMatch(); startMatch({ royale: true }); }
  }
  function startCine(){
    const M = S.M, me = M.me;
    if(!TB.Cine || S.cine) return false;
    try{
      S.cine = TB.Cine.create({
        renderer: S.renderer, scene: S.scene, el: S.el, me, level: Math.max(1, runLvOf(M.gotRoyale || runPass())), duo: M.duo ? M.cinePhone : null, envTex: S.envTex,
        camera: ()=> S.camera,
        makeRig: ()=> makeRig(false), pose: cinePose,
        burst: ()=>{ if(S.M === M) M.fx.emit('despawn', me.pos.clone().add(new V3(0, 1, 0)), 1); },
        audio: { ui: ()=> Audio.ui(), cue: (shot)=> Audio.cine(shot), say: (txt)=> Audio.say(txt) },
        onStage2: cineStage2,
        prepare: cinePrepare,
        ready: ()=>{ const n = S.cineNext; return { done: !!(n && (n.ready || n.failed)), pct: n ? n.pct : 0 }; },
        onChoice: (choice, cine)=> cineChoice(choice, cine),
      });
    }catch(e){ console.warn('cutscene', e); S.cine = null; return false; }
    return true;
  }
  // the white flash: the match's picture hands over to the cutscene's
  function cineStage2(){
    S.mode = 'over'; S.paused = false; S.adminOn = false; S.mouse.l = S.mouse.r = false; S.keys = {};
    if(S.M && S.build) setBuild(false);
    S.ads = false; S.scoped = false;
    if(document.pointerLockElement) document.exitPointerLock();
    ['#tbHud', '#tbPause', '#tbAdmin', '#tbMap', '#tbResults', '#tbBus', '#tbLobby', '#tbSpec', '#tbWait'].forEach(k=>{ const e = $(k, S.el); if(e) e.hidden = true; });
    Audio.bus(false); Audio.sky(false); Audio.meteor(false);
  }
  // halfway through, the next match is built (out of sight) so it's ready when the white lifts
  function cinePrepare(){
    const nx = S.cineNext = { ready: false, pct: 0 };
    netLeave(); disposeMatch();
    // first: is there an online match going that you could invade? (if not, a match with bots)
    if(typeof Net !== 'undefined' && Net.connected && typeof netSend === 'function' && royalePasses().length){
      S.net = { phase: 'invade' };
      nx.waitInv = setTimeout(()=> soloRun(nx), 4000);
      netSendNow({ t: 'tb_invade', mode: 'ult', lv: runLvOf(runPass()) });
    } else soloRun(nx);
  }
  function bgLive(){ return !!(S && S.cine && S.M && S.M.net && S.cineNext && S.cineNext.live && S.cineNext.ready); }
  function soloRun(nx){
    if(!S || S.cineNext !== nx || nx.started) return;
    nx.started = true; clearTimeout(nx.waitInv);
    if(S.net && S.net.phase === 'invade'){ netSendNow({ t: 'tb_leave' }); S.net = null; }
    try{ buildMatch({ royale: true }); }catch(e){ console.warn('next match', e); nx.failed = true; }
  }
  // the server found a match to invade: build it as it is right now
  function invadeRun(msg){
    const nx = S.cineNext;
    if(!nx || nx.started){ netSendNow({ t: 'tb_leave' }); S.net = null; return; }
    nx.started = true; clearTimeout(nx.waitInv);
    S.net.phase = 'live';
    S.net.go = Object.assign({}, msg, { goAt: performance.now() - (msg.elapsed || 0), invade: true });
    try{ buildMatch({ net: S.net.go, ult: msg.settings.mode === 'ult', invade: msg }); }
    catch(e){ console.warn('invade', e); netSendNow({ t: 'tb_leave' }); S.net = null; nx.started = false; soloRun(nx); }
  }
  // catching up with everything that happened before you got there
  function invadeCatchUp(M, inv){
    const me = M.me, passes = royalePasses(), pass = passes.pop(), nx = S.cineNext;
    S.silent = true;
    (inv.log || []).forEach(e=>{ try{ netEvent(e, ''); }catch(err){} });
    (inv.taken || []).forEach(k=> takenBy(k));
    const inn = new Set(inv.al || []);
    M.chars.forEach(ch=>{ if(ch !== me && ch.alive && inv.al && !inn.has(ch.netId)) eliminate(ch, null, 'gone', []); });
    (inv.snaps || []).forEach(a=> applySnap(M.net.ids.get(a[0]), a));
    for(let n = 0; n < 40; n++) updateStorm(0);
    M.chars.forEach(ch=>{ if(ch.puppet) ch.heardT = M.t; });
    S.silent = false;
    // you, with your winning loot (and +50 extra shield), out of sight until you come down the beam
    M.pass = pass || null;
    me.hp = 100; me.sh = clamp(((pass && pass.sh) || 0) + ULT_SHIELD, 0, 100);
    if(pass){
      me.slots = (pass.slots || []).slice(0, 5).map(it=> it ? Object.assign({}, it) : null); while(me.slots.length < 5) me.slots.push(null);
      Object.keys(me.ammo).forEach(k=> me.ammo[k] = (pass.ammo && pass.ammo[k]) || 0);
      Object.keys(me.mats).forEach(k=> me.mats[k] = Math.min(MAT_MAX, (pass.mats && pass.mats[k]) || 0));
      const w = me.slots.findIndex(it=> it && it.kind === 'weapon'); me.sel = w >= 0 ? w + 1 : 0;
      if(pass.duo) duoSkin(me);
    }
    me.state = 'wait'; me.meteorAt = 1e9; me.rig.group.visible = false;
    // somewhere safe from the storm, not right on top of anybody
    const st = M.storm, c = st.next || st;
    let x = c.cx, z = c.cz, best = -1;
    for(let n = 0; n < 60; n++){
      const a = M.r() * TAU, d = Math.sqrt(M.r()) * Math.min(c.r, st.r) * 0.6, tx = c.cx + Math.cos(a) * d, tz = c.cz + Math.sin(a) * d;
      if(!W.onLand(tx, tz) || Math.hypot(tx - st.cx, tz - st.cz) > st.r * 0.8) continue;
      let near = 1e9; M.chars.forEach(ch=>{ if(ch !== me && ch.alive) near = Math.min(near, Math.hypot(ch.pos.x - tx, ch.pos.z - tz)); });
      const score = Math.min(near, 90); if(score > best){ best = score; x = tx; z = tz; }
      if(best >= 90) break;
    }
    me.pos.set(x, W.height(x, z) + 250, z);
    S.yaw = M.r() * TAU; S.pitch = -0.2;
    $('#tbFeed', S.el).innerHTML = ''; $('#tbDmgs', S.el).innerHTML = ''; dmgs.length = 0; $('#tbMsg', S.el).className = 'tb-msg'; S.msgT = 0;
    M.kills = 0; M.joinedAt = M.t; M.invading = { humans: (inv.humans || []).length };
    $('#tbLoading', S.el).hidden = true; $('#tbHud', S.el).hidden = true;
    S.mode = 'over';
    if(nx) Object.assign(nx, { ready: true, pct: 100, x, z, passes, live: true });
  }
  // someone else grabbed it (a claim), or it was grabbed before you arrived
  function takenBy(k){
    const M = S.M, kind = k[0], id = k.slice(2);
    if(kind === 'p'){ const p = M.pick.get(id); if(p) removePickup(p); }
    else if(kind === 'c'){ const ch = M.chests[+id]; if(ch && !ch.open) chestLid(ch); }
    else if(kind === 'x'){ const b = M.boxes[+id]; if(b && !b.open){ b.open = true; S.scene.remove(b.mesh); } }
  }
  // the players already in a match: an invader is coming (a pillar of light where they'll land)
  function invaderComing(p){
    const M = S.M, N = M.net;
    if(N.ids.has(p.id)) return;
    const ch = makeChar('n' + p.id, p.name || 'Invader', false, M.r, remoteRig(p));
    ch.netId = p.id; ch.puppet = true; ch.human = true; ch.invader = true; ch.addedT = M.t; ch.ultLv = Math.max(1, Math.min(99, Math.floor(p.lv) || 1));
    ch.state = 'wait'; ch.meteorAt = 1e9; ch.rig.group.visible = false;
    addNameTag(ch);
    M.chars.push(ch); N.ids.set(ch.netId, ch); M.alive++;
    banner('⚠️ AN ULTIMATE IS COMING!', `${p.name || 'Someone'} · Ultimate Level ${ch.ultLv} — crashing into your match. Their arrival opens the Ultimate Vaults!`, 3.6);
    pushFeed(`⚠️ <b>${esc(p.name || 'An Ultimate')}</b> (👑 LV ${ch.ultLv}) is invading!`, true);
    Audio.stormWarn();
  }
  function invaderBeam(ch, x, z){
    const g = new THREE.Group(), y = Math.max(W.SEA, W.height(x, z));
    [[0.4, 0xffffff, 0.8], [1.4, 0x7fd8ff, 0.35], [3.2, 0xff7ae0, 0.15]].forEach(([r, col, op])=>{
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 400, 20, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      m.position.y = 200; m.userData.op = op; g.add(m);
    });
    g.position.set(x, y, z); S.scene.add(g);
    if(ch.beam){ S.scene.remove(ch.beam); disposeTree(ch.beam); }
    ch.beam = g; ch.beamT = S.M.t;
  }
  function cineChoice(choice, cine){
    S.cine = null;
    const nx = S.cineNext;
    if(choice === 'continue' && nx && nx.ready && S.M && S.M.ended){
      // the match you were invading finished while you were on your way
      cine.dispose(); S.cineNext = null; netLeave(); disposeMatch(); enterLobby();
      const m = $('#tbOnMsg', S.el); if(m){ m.hidden = false; m.textContent = 'The match you were invading just ended — your run is saved. Press 👑 to carry on.'; }
      return;
    }
    if(choice === 'continue' && nx && nx.ready && S.M){
      // carry on: the pass is used now, the white fades, and you come down a beam of light
      S.cineNext = null;
      saveRoyale(nx.passes || []);
      cine.fadeOut();
      S.mode = 'match';
      $('#tbLoading', S.el).hidden = true; $('#tbHud', S.el).hidden = false; $('#tbTouch', S.el).hidden = !S.touch;
      hotbarDirty(); updateHud(0, true); renderPlusChip();
      startArrival(nx.x, nx.z);
      if(S.M.net && S.arrive) netEv(['iv', rnd(S.arrive.at.x), rnd(S.arrive.at.z), S.M.pass && S.M.pass.duo ? 1 : 0]);
      S.last = performance.now();
      return;
    }
    // PAUSE RUN (or something went wrong): back to the lobby — your Ultimate Royale pass is kept
    cine.dispose();
    S.cineNext = null; S.presim = false; S.silent = false;
    netLeave(); disposeMatch(); enterLobby();
  }
  // the poses in the cutscene: the close-up (arms loose at your sides), falling through the comet
  function cinePose(rig, t, kind){
    animateAvatar(rig, t, { speedFactor: 0 });
    const A = arms(rig), w = Math.sin(t * 1.6);
    if(kind === 'hero'){
      A.gun.rotation.set(0.08 + w * 0.02, 0, -0.26); A.sup.rotation.set(0.08 - w * 0.02, 0, 0.26);
      rig.headPivot.rotation.x = 0.1; rig.headPivot.rotation.y = -0.12;
    } else {
      const k = Math.sin(t * 2.2), j = Math.sin(t * 1.7);
      A.gun.rotation.set(-1.5 + k * 0.25, 0, -0.75); A.sup.rotation.set(-0.5 - k * 0.2, 0, 1.1);
      rig.leftLeg.rotation.set(0.8 + j * 0.25, 0, 0); rig.rightLeg.rotation.set(-0.25 - j * 0.25, 0, 0);
      rig.headPivot.rotation.x = -0.2;
    }
    syncSkinPose(rig, t, {}); skinPose(rig);
  }

  // ------------------------------------------------------------------ coming down a beam of light (straight out of the cutscene)
  function startArrival(x, z){
    const M = S.M, me = M.me;
    // come down on open ground, not through a roof
    const open = (px, pz)=> W.onLand(px, pz) && W.height(px, pz) > W.SEA + 0.3 && !M.sys.raycast(new V3(px, W.height(px, pz) + 40, pz), new V3(0, -1, 0), 44);
    if(!open(x, z)) for(let n = 0; n < 60; n++){ const a = n * 2.4, d = 4 + n * 1.6, tx = x + Math.cos(a) * d, tz = z + Math.sin(a) * d; if(open(tx, tz)){ x = tx; z = tz; break; } }
    const gy = Math.max(W.SEA, groundY(x, z, W.height(x, z) + 60));
    const at = new V3(x, gy, z), yaw = S.yaw;
    const dir = new V3(-Math.sin(yaw) * 0.42, 1, -Math.cos(yaw) * 0.42).normalize();   // you come in from behind where you'll face
    const g = new THREE.Group();
    [[0.12, 0xffffff, 0.95], [0.4, 0x7fd8ff, 0.45], [0.9, 0xff7ae0, 0.18]].forEach(([r, col, op])=>{
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 20, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      m.geometry.translate(0, 0.5, 0); m.userData.op = op; g.add(m);
    });
    g.quaternion.setFromUnitVectors(_UP, dir); g.position.copy(at);
    const mk = (col, sz, op)=>{ const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: I.glowTex(), color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); sp.scale.set(sz, sz, 1); sp.userData.op = op; sp.userData.sz = sz; return sp; };
    const spot = [mk(0xffffff, 9, 0.95), mk(0x7fd8ff, 20, 0.5), mk(0xff7ae0, 34, 0.22)], head = [mk(0xffffff, 1.2, 1), mk(0xff9ae6, 3, 0.7), mk(0x7fd8ff, 6, 0.3)];
    spot.forEach(sp=>{ sp.position.copy(at).add(new V3(0, 0.6, 0)); S.scene.add(sp); });
    head.forEach(sp=> S.scene.add(sp));
    S.scene.add(g);
    const el = document.createElement('div'); el.className = 'tb-arrive'; el.innerHTML = '<div class="tb-pill" hidden></div><div class="cap" hidden></div><div class="flash"></div>';
    S.el.appendChild(el);
    S.arrive = { t: 0, dur: 7.6, at, dir, g, spot, head, el, dist: 230, landed: false, lt: 0 };
    me.state = 'wait'; me.meteorAt = 1e9;
    $('#tbBus', S.el).hidden = true;
  }
  function arrivePill(html, on){ const p = S.arrive.el.querySelector('.tb-pill'); if(on){ p.innerHTML = html; p.hidden = false; p.classList.remove('pop'); void p.offsetWidth; p.classList.add('pop'); } else p.hidden = true; }
  function arriveCap(txt){ const c = S.arrive.el.querySelector('.cap'); if(txt){ c.innerHTML = '<b>Announcer:</b> ' + esc(txt); c.hidden = false; } else c.hidden = true; }
  function updateArrive(dt){
    const a = S.arrive, M = S.M, me = M.me;
    a.t += dt;
    const once = (k, at, fn)=>{ if(!a[k] && (a.landed ? a.lt : a.t) >= at){ a[k] = true; fn(); } };
    if(!a.landed){
      const k = clamp(a.t / a.dur, 0, 1), e = k * k * (3 - 2 * k);
      a.dist = lerp(230, 2.5, e);
      me.pos.copy(a.at).addScaledVector(a.dir, a.dist);
      const wd = 1 + a.dist * 0.012;
      a.g.scale.set(wd, a.dist, wd);
      // (the glow where you'll land shrinks as you get close, so it doesn't fill the screen)
      const sk = clamp(a.dist / 230, 0.1, 1);
      a.spot.forEach(sp=>{ sp.scale.setScalar(sp.userData.sz * (0.35 + sk * 0.65)); sp.material.opacity = sp.userData.op * (0.3 + sk * 0.7); });
      a.head.forEach(sp=> sp.position.copy(me.pos));
      once('s1', 1.3, ()=>{ arrivePill('<i class="inf">∞</i><b>ULTIMATE<br>SHOWDOWN</b>', true); arriveCap('Ultimate Showdown.'); Audio.say('Ultimate Showdown.'); Audio.cine('showdown'); });
      once('s2', 3.6, ()=>{ arriveCap('Your domination continues.'); Audio.say('Your domination continues.'); });
      once('s3', 6.2, ()=> arriveCap(''));
      if(a.t >= a.dur){
        // touch down: a burst of pink light, and you're in
        a.landed = true; a.lt = 0;
        dropNow(me, a.at); me.vel.set(0, 0, 0); me.onGround = true;
        S.yaw = Math.atan2(-a.dir.x, -a.dir.z); S.pitch = -0.12;
        M.fx.emit('despawn', a.at.clone().add(new V3(0, 1, 0)), 1);
        a.el.querySelector('.flash').classList.add('on');
        S.shake = 0.5; Audio.cine('land');
        ultimateArrives(a.at, runLvOf(M.pass), me);
        arrivePill('', false);
        if(M.invading) later(0.8, ()=> message('⚔️ INVASION', `${M.invading.humans} real player${M.invading.humans === 1 ? '' : 's'} here · ${M.alive - 1} left to beat`, 3));
      }
      return;
    }
    a.lt += dt;
    const f = 1 - clamp(a.lt / 1.2, 0, 1);
    a.g.children.forEach(m=> m.material.opacity = m.userData.op * f);
    a.spot.concat(a.head).forEach(sp=> sp.material.opacity = sp.userData.op * f * (a.head.includes(sp) ? 0 : 1));
    const lvl = Math.max(1, runLvOf(M.pass)), nv = M.ultIn ? M.ultIn.vaults : vaultsFor(lvl);
    once('p1', 0.6, ()=>{ arrivePill(`<i class="num">${lvl}</i><b>ULTIMATE LEVEL</b>`, true); Audio.say('Level ' + lvl + '.'); });
    once('p2', 3.0, ()=>{ if(M.pass && M.pass.duo){ arrivePill('<i class="num">📱</i><b>YOU ARE THE<br>iPHONE DUO</b>', true); Audio.say('You are the iPhone Duo.'); } else arrivePill('<i class="inf big">∞</i>', true); });
    once('p3', 3.6, ()=>{ arrivePill(`<i class="num">${lvl}</i><b>LOOT IS BACK!<br>+${ULT_SHIELD} SHIELD</b>`, true); });
    once('p4', 5.6, ()=>{ arrivePill(`<i class="num">${nv}</i><b>ULTIMATE VAULTS<br>OPEN</b>`, true); Audio.say('The vaults are open.'); });
    once('p5', 7.6, ()=> arrivePill('', false));
    if(a.lt > 8.0){
      [a.g].concat(a.spot, a.head).forEach(o=>{ S.scene.remove(o); disposeTree(o); });
      a.el.remove(); S.arrive = null;
    }
  }

  // ------------------------------------------------------------------ ADMIN tools (admins only, Solo matches only — online stays fair)
  function isAdmin(){ return typeof Admin !== 'undefined' && !!Admin.isAdmin; }
  function adminOK(){ return isAdmin() && !!(S && S.M && !S.M.net); }
  function toggleAdmin(on, noLock){
    if(!S || S.mode !== 'match' || !isAdmin()) return;
    S.adminOn = on;
    const el = $('#tbAdmin', S.el);
    el.hidden = !on;
    if(on){
      $('#tbPause', S.el).hidden = true;
      if(!S.M.net){ S.paused = true; Audio.pause(true); }
      S.mouse.l = S.mouse.r = false; S.keys = {};
      if(document.pointerLockElement) document.exitPointerLock();
      renderAdmin();
    } else {
      if(!S.M.net){ S.paused = false; Audio.pause(false); }
      if(!S.touch && !noLock) try{ S.canvas.requestPointerLock(); }catch(e){}
    }
  }
  function renderAdmin(note){
    const el = $('#tbAdmin', S.el), M = S.M, solo = !M.net;
    const r = S.adminRar == null ? 5 : S.adminRar;
    const guns = Object.keys(I.WEAPONS).map(w=> `<button data-g="${w}" title="${esc(I.WEAPONS[w].name)}" style="--c:${I.RAR[r].color}"><img src="${I.icon(w)}" alt=""><span>${esc(I.WEAPONS[w].name)}</span></button>`).join('');
    const at = el.firstElementChild ? el.firstElementChild.scrollTop : 0;
    el.innerHTML = `<div class="tb-apanel">
      <div class="hd"><b>🛡️ ADMIN TOOLS</b><button data-ad="close" aria-label="Close">✕</button></div>
      ${solo ? '' : '<div class="off">Admin tools only work in <b>Solo</b> matches, so online matches stay fair for everyone.</div>'}
      <div class="sec"><span>WEAPONS</span><div class="rar">${I.RAR.map((x, n)=> `<button data-r="${n}" class="${n === r ? 'on' : ''}" style="--c:${x.color}">${x.name}</button>`).join('')}</div><div class="guns">${guns}</div></div>
      <div class="sec"><span>ITEMS</span><div class="row"><button data-ad="heal">✚ Full health + shield</button><button data-ad="items">💊 Med kits + shields</button><button data-ad="mats">🧱 999 materials</button><button data-ad="ammo">🎒 Max ammo</button></div></div>
      <div class="sec"><span>POWERS</span><div class="row"><button data-ad="fly" class="${S.fly ? 'on' : ''}">✈️ Fly <i>${S.fly ? 'ON' : 'OFF'}</i></button><button data-ad="god" class="${S.god ? 'on' : ''}">🛡️ God mode <i>${S.god ? 'ON' : 'OFF'}</i></button><button data-ad="inf" class="${S.infAmmo ? 'on' : ''}">♾️ Infinite ammo <i>${S.infAmmo ? 'ON' : 'OFF'}</i></button><button data-ad="storm">🌀 Skip storm phase</button><button data-ad="royale">👑 Ultimate run +1 level</button><button data-ad="vaults">🔓 Open the vaults</button><button data-ad="win" class="win">🏆 Win now</button></div></div>
      <div class="sec"><span>TELEPORT</span><div class="row">${W.COUNTRIES.map(c=> `<button data-tp="${c.id}">${c.flag} ${esc(c.name)}</button>`).join('')}</div></div>
      <div class="ft">${note ? '✅ ' + esc(note) : (S.touch ? '✕ to close' : 'P or Esc to close') + ' · admin matches don\'t pay Thunder+ tokens'}</div></div>`;
    el.firstElementChild.scrollTop = at;   // (a tap doesn't throw you back to the top)
    el.classList.toggle('locked', !solo);
    $$('button', el).forEach(b=> b.addEventListener('click', (e)=>{ e.stopPropagation(); adminAction(b.dataset); }));
  }
  function adminAction(d){
    const M = S.M, me = M.me;
    Audio.ui();
    if(d.ad === 'close'){ toggleAdmin(false); return; }
    if(d.r != null){ S.adminRar = +d.r; renderAdmin(); return; }
    if(!adminOK()) return;
    M.adminUsed = true;
    let note = '';
    if(d.g){
      const w = d.g, def = I.WEAPONS[w], r = S.adminRar == null ? 5 : S.adminRar, it = { kind: 'weapon', w, r, mag: def.mag };
      if(give(me, it)){ const n = me.sel > 0 ? me.sel - 1 : 0; me.slots[n] = Object.assign({}, it); }
      me.ammo[def.ammo] = I.AMMO[def.ammo].max;
      const n = me.slots.findIndex(s=> s && s.kind === 'weapon' && s.w === w && s.r === r); if(n >= 0) select(me, n + 1);
      note = `Got: ${I.RAR[r].name} ${def.name}`;
    }
    else if(d.ad === 'heal'){ me.hp = 100; me.sh = 100; note = 'Full health and shield'; }
    else if(d.ad === 'items'){ give(me, { kind: 'cons', c: 'medkit', n: 3 }); give(me, { kind: 'cons', c: 'big', n: 3 }); note = 'Med kits and shields'; }
    else if(d.ad === 'mats'){ Object.keys(me.mats).forEach(k=> me.mats[k] = MAT_MAX); note = '999 wood, brick and metal'; }
    else if(d.ad === 'ammo'){ Object.keys(me.ammo).forEach(k=> me.ammo[k] = I.AMMO[k].max); note = 'All ammo full'; }
    else if(d.ad === 'god'){ S.god = !S.god; note = 'God mode ' + (S.god ? 'on' : 'off'); }
    else if(d.ad === 'fly'){ S.fly = !S.fly; note = !S.fly ? 'Flying off' : S.touch ? 'Flying: hold ⤒ to go up, ⤓ to go down' : 'Flying: Space up · Shift down'; S.tin.down = false; if(!S.fly) me.vel.set(0, 0, 0); renderPlusChip(); }
    else if(d.ad === 'inf'){ S.infAmmo = !S.infAmmo; note = 'Infinite ammo ' + (S.infAmmo ? 'on' : 'off'); }
    else if(d.ad === 'storm'){ note = skipStorm(); }
    else if(d.ad === 'royale'){ const p0 = runPass(); saveRoyale([{ slots: me.slots.map(it=> it ? Object.assign({}, it) : null), ammo: Object.assign({}, me.ammo), mats: Object.assign({}, me.mats), sh: Math.round(me.sh), kills: 0, at: Date.now(), lv: runLvOf(p0) + 1 }]); note = 'Ultimate run: level ' + (runLvOf(p0) + 1) + ' (with what you have now)'; }
    else if(d.ad === 'vaults'){ if(M.ultIn) note = 'The Ultimate Vaults are already open'; else { ultimateArrives(me.pos.clone(), 6, null); note = 'An Ultimate (level 6) arrived where you stand: all the vaults are open'; } }
    else if(d.ad === 'win'){
      toggleAdmin(false, true);
      if(me.state !== 'ground') teleport(W.COUNTRIES[0]);
      M.chars.forEach(c=>{ if(c !== me && c.alive) eliminate(c, null, 'admin'); });
      return;
    }
    else if(d.tp){ const c = W.COUNTRIES.find(x=> x.id === d.tp); if(c){ teleport(c); note = 'Teleported to ' + c.flag + ' ' + c.name; } }
    hotbarDirty(); updateHud(0, true);
    renderAdmin(note);
  }
  function teleport(c){
    const me = S.M.me;
    let x = c.cx + 12, z = c.cz + 12;
    for(let n = 0; n < 60; n++){ const a = n * 2.4, d = 14 + n * 2; const tx = c.cx + Math.cos(a) * d, tz = c.cz + Math.sin(a) * d; if(W.onLand(tx, tz) && W.countryAt(tx, tz) === c && W.height(tx, tz) > W.SEA + 0.5){ x = tx; z = tz; break; } }
    if(me.met){ S.scene.remove(me.met); disposeTree(me.met); me.met = null; }
    me.glider.visible = false; me.vel.set(0, 0, 0); me.meteorAt = 1e9;
    dropNow(me, new V3(x, 0, z));
    me.pos.y = groundY(x, z, W.height(x, z) + 60) + 0.05;
    S.country = null;
    const b = $('#tbBus', S.el); if(b) b.hidden = true;
  }
  function skipStorm(){
    const M = S.M, st = M.storm, next = (M.phases || PHASES)[st.idx + 1];
    if(!next) return 'Already the final circle';
    if(!st.next) st.next = Object.assign({ r: next.r }, pickNextCenter(st, next.r));
    st.cx = st.next.cx; st.cz = st.next.cz; st.r = st.next.r; st.dmg = next.dmg;
    st.idx++; st.shrinking = false; st.next = null;
    return 'Storm moved on to phase ' + (st.idx + 1);
  }

  function showResults(won){
    const M = S.M, me = M.me;
    S.mode = 'over';
    if(document.pointerLockElement) document.exitPointerLock();
    const place = won ? 1 : me.place || M.alive + 1;
    recordStats(won);
    const el = $('#tbResults', S.el);
    el.hidden = false;
    el.innerHTML = `<div class="tb-res ${won ? 'win' : ''}">
      <div class="place">#${place}</div>
      <div class="title">${won ? 'VICTORY!' : 'ELIMINATED'}</div>
      ${!won && me.lastHitBy ? `<div class="by">by ${esc(me.lastHitBy.name)}</div>` : ''}
      <div class="grid"><div><b>${M.kills}</b><span>Eliminations</span></div><div><b>${Math.round(me.dmgDealt)}</b><span>Damage dealt</span></div><div><b>${me.built || 0}</b><span>Builds</span></div><div><b>${fmtT(M.t - (M.joinedAt || 0))}</b><span>Time</span></div></div>
      ${xpHtml(M)}
      ${won ? rewardHtml(M) : ''}
      ${won && M.gotRoyale ? `<div class="tb-unlock"><div class="cr">👑</div><div class="tx"><b>${runLvOf(M.gotRoyale) > 1 ? 'RUN CONTINUED · ULTIMATE LV ' + runLvOf(M.gotRoyale) : "YOU'RE AN ULTIMATE · LV 1"}</b><small>Continue your run: crash into a match that's already going, with all of this loot and +${ULT_SHIELD} shield</small></div><div class="loot">${loadoutIcons(M.gotRoyale)}</div></div>` : ''}
      ${!won && M.runSaved ? `<div class="tb-unlock anchor"><div class="cr">⚓</div><div class="tx"><b>RUN SAVED · ULTIMATE LV ${runLvOf(M.pass)}</b><small>The Ultimate Anchor kept your run, your level and the loot you came in with</small></div></div>` : ''}
      ${!won && M.runOver ? `<div class="tb-unlock over"><div class="cr">💔</div><div class="tx"><b>RUN OVER · ULTIMATE LV ${runLvOf(M.pass)}</b><small>Win a match to start a new run</small></div></div>` : ''}
      <div class="btns">${won && M.gotRoyale ? '<button class="tb-play small royal" data-r="royale">👑 CONTINUE RUN</button>' : ''}${!won && M.runSaved ? '<button class="tb-play small royal" data-r="royale">⚓ CONTINUE RUN</button>' : ''}<button class="tb-play small${won && M.gotRoyale ? ' alt' : ''}" data-r="again">${inParty() ? iLead() ? 'PLAY TOGETHER AGAIN' : 'READY FOR THE NEXT ONE' : 'PLAY AGAIN'}</button>${!won && S.spectate ? '<button class="tb-btn" data-r="watch">Spectate</button>' : ''}<button class="tb-btn ghost" data-r="lobby">Lobby</button></div></div>`;
    $$('[data-r]', el).forEach(b=> b.addEventListener('click', ()=>{
      const r = b.dataset.r;
      if(r === 'again'){
        Audio.ui(); const wasNet = !!M.net, duo = !!M.duo; netLeave();
        if(inParty()){ enterLobby(); playNow(); return; }
        if(wasNet){ enterLobby(); goOnline(); return; }
        disposeMatch(); startMatch(duo ? { duo: true } : {});
      }
      else if(r === 'royale'){ Audio.ui(); continueRun(); }
      else if(r === 'lobby'){ netLeave(); enterLobby(); }
      else if(r === 'watch'){ el.hidden = true; const sp = $('#tbSpec', S.el); sp.hidden = false; sp.innerHTML = `SPECTATING <b>${esc(S.spectate.name)}</b> <button class="tb-btn" id="tbSpecBack">Results</button>`; $('#tbSpecBack', S.el).addEventListener('click', ()=>{ sp.hidden = true; el.hidden = false; }); }
    }));
  }

  // ------------------------------------------------------------------ sound: all made on the fly
  const Audio = (function(){
    let ac = null, master = null, nb = null, busN = null, skyN = null, stormN = null, shimmerT = 0;
    const A = {};
    function noiseBuf(){ if(nb) return nb; nb = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = nb.getChannelData(0); for(let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return nb; }
    function nsrc(loop){ const s = ac.createBufferSource(); s.buffer = noiseBuf(); s.loop = !!loop; return s; }
    function env(g, t, a, d, peak){ g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
    // how loud something at `pos` is for you
    function near(pos){ if(!pos || !S || !S.camera) return 1; const d = S.camera.position.distanceTo(pos); return Math.pow(clamp(1 - d / 230, 0, 1), 1.6); }
    function out(vol, pos){ const g = ac.createGain(); g.gain.value = vol; if(pos && S && S.camera){ const d = S.camera.position.distanceTo(pos); if(d > 25){ const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.max(500, 9000 - d * 40); g.connect(f); f.connect(master); return g; } } g.connect(master); return g; }
    function noise(t, dur, type, freq, q, vol, dest, a){ const s = nsrc(), f = ac.createBiquadFilter(), g = ac.createGain(); f.type = type; f.frequency.value = freq; f.Q.value = q || 1; env(g, t, a || 0.003, dur, vol); s.connect(f); f.connect(g); g.connect(dest); s.start(t); s.stop(t + dur + 0.05); return f; }
    function tone(t, f0, f1, dur, type, vol, dest, a){ const o = ac.createOscillator(), g = ac.createGain(); o.type = type || 'sine'; o.frequency.setValueAtTime(f0, t); if(f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); env(g, t, a || 0.004, dur, vol); o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05); }
    A.init = function(){};
    A.resume = function(){
      if(!ac){ try{ ac = new (window.AudioContext || window.webkitAudioContext)(); }catch(e){ ac = null; return; }
        master = ac.createGain(); const comp = ac.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 6; master.connect(comp); comp.connect(ac.destination); A.volume(); }
      if(ac.state === 'suspended' && !(S && S.paused)) ac.resume().catch(()=>{});
      if(musWant && !mus) A.lobby(true);
    };
    A.volume = ()=>{ if(master && S) master.gain.value = (S.vol / 100) * 0.7; };
    A.pause = (p)=>{ if(ac){ p ? ac.suspend() : ac.resume(); } };
    A.stop = ()=>{ if(mus){ clearInterval(mus.iv); mus = null; } if(ac){ try{ ac.close(); }catch(e){} } ac = null; busN = skyN = stormN = metN = null; };
    // ---- the lobby: a slow stormy tune made on the fly (nobody else's song), wind over the headland, and
    // thunder far away now and then. It fades out when a match starts, and gives way to your own lobby music.
    let mus = null, musWant = false; const hz = (m)=> 440 * Math.pow(2, (m - 69) / 12);
    const CHORDS = [[45, 57, 60, 64, 71], [41, 57, 60, 65, 67], [48, 55, 60, 64, 71], [43, 55, 59, 62, 69], [45, 57, 60, 64, 72], [41, 53, 57, 60, 67], [38, 53, 57, 62, 65], [40, 56, 59, 62, 68]];
    const TUNE = [76, 0, 74, 72, 0, 71, 72, 0, 74, 0, 72, 69, 0, 67, 69, 0, 71, 0, 72, 74, 0, 76, 74, 0, 72, 71, 69, 0, 68, 0, 71, 0];
    function voice(t, f, dur, type, vol, cut, dest, a){ const o = ac.createOscillator(), g = ac.createGain(), q = ac.createBiquadFilter(); o.type = type; o.frequency.value = f; q.type = 'lowpass'; q.frequency.value = cut; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.setValueAtTime(vol, t + Math.max(a, dur * 0.6)); g.gain.linearRampToValueAtTime(0.0001, t + dur); o.connect(q); q.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05); }
    function step(n, t){
      const m = mus, bar = Math.floor(n / 16), s = n % 16, C = CHORDS[bar % 8], full = bar % 16 >= 4, lead = bar % 16 >= 8, L = 60 / 88 / 4;
      if(s === 0){ C.slice(1).forEach((k, i)=>{ voice(t + i * 0.02, hz(k), L * 16.6, 'sawtooth', 0.020, 620 + (bar % 4) * 130, m.g, 1.1); voice(t, hz(k) * 1.004, L * 16.6, 'triangle', 0.028, 1500, m.g, 0.9); }); }
      if(s === 0 || s === 6 || s === 10) voice(t, hz(C[0] - 12 + 12), L * (s ? 3 : 5), 'triangle', 0.13, 420, m.g, 0.02);
      if(s % 2 === 0){ const k = C[1 + [0, 2, 3, 1, 2, 3, 1, 2][s / 2]] + 12; voice(t, hz(k), L * 2.4, 'triangle', s % 4 ? 0.020 : 0.030, 2600, m.echo, 0.005); }
      if(full && s % 8 === 0){ tone(t, 105, 42, 0.22, 'sine', 0.30, m.g, 0.003); } if(full && s % 4 === 2) noise(t, 0.05, 'highpass', 7000, 1, 0.028, m.g, 0.002); if(full && s === 12) noise(t, 0.16, 'bandpass', 1800, 0.8, 0.055, m.g, 0.003);
      if(lead && s % 4 === 0){ const k = TUNE[(bar % 8) * 4 + s / 4]; if(k) voice(t, hz(k), L * 4.4, 'sine', 0.055, 3200, m.echo, 0.03); }
    }
    A.lobby = (on)=>{
      musWant = !!on; const mine = typeof LobbyMusic !== 'undefined' && LobbyMusic.audio && !LobbyMusic.audio.paused;
      if(on && ac && ac.state !== 'closed' && !mus && !mine && S && S.mode === 'lobby'){
        const g = ac.createGain(), e = ac.createDelay(1), fb = ac.createGain(), eg = ac.createGain(); g.gain.setValueAtTime(0.0001, ac.currentTime); g.gain.linearRampToValueAtTime(0.85, ac.currentTime + 2.5); g.connect(master); e.delayTime.value = 60 / 88 * 0.75; fb.gain.value = 0.34; eg.gain.value = 1; eg.connect(g); eg.connect(e); e.connect(fb); fb.connect(e); e.connect(g);
        const w = nsrc(true), wf = ac.createBiquadFilter(), wg = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain(); wf.type = 'bandpass'; wf.frequency.value = 380; wf.Q.value = 0.7; wg.gain.value = 0.05; lfo.frequency.value = 0.07; lg.gain.value = 170; lfo.connect(lg); lg.connect(wf.frequency); w.connect(wf); wf.connect(wg); wg.connect(g); w.start(); lfo.start();
        mus = { g, echo: eg, n: 0, t: ac.currentTime + 0.1, src: [w, lfo], th: ac.currentTime + 9, iv: setInterval(()=>{ if(!mus || !ac || ac.state !== 'running') return; if(mus.t < ac.currentTime) mus.t = ac.currentTime + 0.05; while(mus.t < ac.currentTime + 0.35){ step(mus.n++, mus.t); mus.t += 60 / 88 / 4; } if(ac.currentTime > mus.th){ mus.th = ac.currentTime + 14 + Math.random() * 16; const t = ac.currentTime; noise(t, 2.6, 'lowpass', 190, 0.6, 0.20 + Math.random() * 0.12, mus.g, 0.25); } }, 90) };
      } else if(!on && mus){ const m = mus; mus = null; clearInterval(m.iv); if(ac && ac.state !== 'closed'){ const t = ac.currentTime; m.g.gain.cancelScheduledValues(t); m.g.gain.setValueAtTime(m.g.gain.value, t); m.g.gain.linearRampToValueAtTime(0.0001, t + 0.7); setTimeout(()=>{ try{ m.src.forEach(q=> q.stop()); m.g.disconnect(); }catch(e){} }, 900); } }
    };
    A.lobbyOn = ()=> !!mus;
    A.wave = ()=>{ if(!ok()) return; const t = ac.currentTime, f = noise(t, 1.5, 'bandpass', 420, 0.8, 0.7, master, 0.05); f.frequency.exponentialRampToValueAtTime(2600, t + 1.1); tone(t, 90, 220, 0.9, 'sine', 0.35, master, 0.05); };
    let metN = null;
    const ok = ()=> !!ac && ac.state !== 'closed' && !(S && S.silent);
    A.ui = ()=>{ if(!ok()) return; const t = ac.currentTime; tone(t, 880, 1320, 0.08, 'triangle', 0.15, master); };
    // the winner's cutscene: a rising shimmer, a chord, whooshes, and a boom through the portal
    A.cine = (shot)=>{
      if(!ok()) return; const t = ac.currentTime, d = master;
      const chord = (fs, at, dur, vol, type)=> fs.forEach((f, n)=> tone(t + at + n * 0.03, f, f, dur, type || 'sine', vol, d, 0.06));
      if(shot === 'logo'){ const f = noise(t, 0.6, 'bandpass', 600, 1, 0.35, d, 0.02); f.frequency.exponentialRampToValueAtTime(5000, t + 0.5); chord([523, 784, 1047], 0.35, 1.2, 0.1, 'triangle'); }
      else if(shot === 'continued'){ chord([659, 988, 1319, 1568], 0, 1.4, 0.09); noise(t, 0.4, 'highpass', 5000, 1, 0.12, d, 0.01); }
      else if(shot === 'glow'){ tone(t, 200, 1600, 0.9, 'sine', 0.2, d, 0.05); noise(t, 0.9, 'highpass', 3000, 1, 0.2, d, 0.3); }
      else if(shot === 'rise'){ const f = noise(t, 1.5, 'bandpass', 300, 1.2, 0.45, d, 0.9); f.frequency.exponentialRampToValueAtTime(4000, t + 1.4); tone(t, 110, 880, 1.5, 'sawtooth', 0.06, d, 1.0); }
      else if(shot === 'hero'){ noise(t, 0.5, 'lowpass', 900, 0.5, 0.5, d, 0.005); chord([262, 392, 523, 659], 0.05, 2.4, 0.09); }
      else if(shot === 'ring'){ for(let n = 0; n < 8; n++) noise(t + n * 0.13, 0.08, 'highpass', 2500, 1, 0.35, d, 0.002); tone(t, 1200, 300, 0.6, 'sawtooth', 0.05, d); }
      else if(shot === 'clouds'){ noise(t, 0.4, 'lowpass', 700, 0.5, 0.6, d, 0.005); const f = noise(t, 0.6, 'bandpass', 400, 1, 0.4, d, 0.05); f.frequency.exponentialRampToValueAtTime(3000, t + 0.6); }
      else if(shot === 'burst'){ tone(t, 140, 40, 0.8, 'sine', 0.7, d); noise(t, 0.8, 'lowpass', 1500, 0.5, 0.5, d, 0.005); }
      else if(shot === 'above' || shot === 'comet'){ const f = noise(t, 1.0, 'bandpass', 250, 1.2, 0.45, d, 0.1); f.frequency.exponentialRampToValueAtTime(3500, t + 0.9); }
      else if(shot === 'plunge'){ const f = noise(t, 0.6, 'bandpass', 800, 1, 0.5, d, 0.2); f.frequency.exponentialRampToValueAtTime(6000, t + 0.6); }
      else if(shot === 'tunnel'){ noise(t, 5.6, 'lowpass', 420, 0.7, 0.3, d, 0.4); [392, 494, 587, 784, 988].forEach((f, n)=> tone(t + n * 1.0, f, f, 1.8, 'triangle', 0.06, d, 0.25)); }
      else if(shot === 'portal'){ chord([196, 294, 392], 0, 3.2, 0.07, 'triangle'); noise(t, 3.0, 'lowpass', 300, 0.7, 0.2, d, 0.8); }
      else if(shot === 'star'){ tone(t, 2400, 2400, 1.0, 'sine', 0.12, d, 0.01); noise(t, 0.4, 'highpass', 6000, 1, 0.15, d); }
      else if(shot === 'galaxy'){ chord([330, 415, 494, 659, 831], 0, 2.6, 0.08); }
      else if(shot === 'rays'){ const f = noise(t, 2.0, 'bandpass', 200, 1, 0.5, d, 1.5); f.frequency.exponentialRampToValueAtTime(5000, t + 1.9); }
      else if(shot === 'white'){ tone(t + 0.2, 110, 30, 1.2, 'sine', 0.85, d); noise(t + 0.2, 1.0, 'lowpass', 900, 0.5, 0.6, d); chord([262, 330, 392, 523, 659], 0.25, 1.6, 0.08); }
      else if(shot === 'vortex'){ const f = noise(t, 1.3, 'bandpass', 500, 0.8, 0.45, d, 0.2); f.frequency.exponentialRampToValueAtTime(2500, t + 1.2); }
      else if(shot === 'flare'){ tone(t, 300, 2000, 0.5, 'sine', 0.2, d, 0.05); }
      else if(shot === 'showdown'){ chord([392, 494, 587, 784], 0, 1.6, 0.09, 'triangle'); }
      else if(shot === 'land'){ tone(t, 120, 35, 0.9, 'sine', 0.9, d); noise(t, 0.7, 'lowpass', 1200, 0.5, 0.6, d, 0.005); chord([523, 659, 784, 1047], 0.05, 1.2, 0.08); }
    };
    // the announcer (the browser's own voice, if it has one)
    A.say = (txt)=>{
      try{
        if(!ok() || !S || S.vol <= 0 || !window.speechSynthesis) return;
        const u = new SpeechSynthesisUtterance(txt); u.rate = 0.92; u.pitch = 0.55; u.volume = Math.min(1, S.vol / 100);
        speechSynthesis.cancel(); speechSynthesis.speak(u);
      }catch(e){}
    };
    const SOUND = { burst: 'ar', lmg: 'ar', minigun: 'smg', tac: 'pump', hunting: 'sniper', dmr: 'sniper', revolver: 'pistol', grenade: 'grenade' };
    A.shot = (w, pos, mine)=>{
      if(!ok()) return; const v = mine ? 1 : near(pos) * 0.8; if(v < 0.01) return;
      if(w === 'grenade'){ const t = ac.currentTime, d = out(v, mine ? null : pos); tone(t, 140, 60, 0.18, 'sine', 0.8, d); noise(t, 0.12, 'lowpass', 600, 1, 0.6, d); return; }
      w = SOUND[w] || w;
      const t = ac.currentTime, d = out(v, mine ? null : pos);
      if(w === 'ar'){ noise(t, 0.12, 'bandpass', 1500, 0.7, 0.9, d); tone(t, 140, 55, 0.09, 'sine', 0.7, d); noise(t, 0.35, 'lowpass', 700, 0.5, 0.18, d, 0.01); }
      else if(w === 'smg'){ noise(t, 0.06, 'bandpass', 2200, 0.8, 0.7, d); tone(t, 180, 80, 0.05, 'sine', 0.4, d); }
      else if(w === 'pistol'){ noise(t, 0.08, 'bandpass', 2600, 0.9, 0.8, d); tone(t, 220, 90, 0.07, 'triangle', 0.4, d); }
      else if(w === 'pump'){ noise(t, 0.4, 'lowpass', 1100, 0.6, 1.0, d); tone(t, 95, 40, 0.25, 'sine', 0.9, d); if(mine){ noise(t + 0.42, 0.04, 'highpass', 3000, 1, 0.35, d); noise(t + 0.56, 0.05, 'highpass', 2200, 1, 0.4, d); } }
      else if(w === 'sniper'){ noise(t, 0.16, 'bandpass', 2000, 0.5, 1.0, d); tone(t, 160, 40, 0.3, 'sine', 0.9, d); noise(t + 0.05, 1.4, 'lowpass', 500, 0.5, 0.35, d, 0.05); }
      else if(w === 'rocket'){ const f = noise(t, 0.7, 'bandpass', 400, 1.5, 0.7, d, 0.02); f.frequency.exponentialRampToValueAtTime(2400, t + 0.6); tone(t, 70, 40, 0.3, 'sawtooth', 0.25, d); }
    };
    A.boom = (pos)=>{ if(!ok()) return; const v = near(pos) * 1.2 + 0.1; const t = ac.currentTime, d = out(v, pos); noise(t, 1.2, 'lowpass', 900, 0.5, 1.0, d, 0.005); tone(t, 110, 28, 1.0, 'sine', 1.0, d); };
    A.impact = (mat, pos)=>{ if(!ok()) return; const t = ac.currentTime, d = out(near(pos) * 0.5, pos); if(mat === 'metal') tone(t, 1900, 1700, 0.12, 'triangle', 0.25, d); else noise(t, 0.06, 'bandpass', mat === 'wood' ? 700 : 1600, 1.2, 0.4, d); };
    A.harvest = (mat)=>{
      if(!ok()) return; const t = ac.currentTime, d = out(0.8);
      if(mat === 'wood'){ tone(t, 190, 110, 0.12, 'sine', 0.7, d); noise(t, 0.08, 'bandpass', 650, 1.5, 0.5, d); }
      else if(mat === 'brick'){ noise(t, 0.09, 'bandpass', 2400, 2, 0.6, d); tone(t, 900, 700, 0.08, 'triangle', 0.25, d); }
      else if(mat === 'metal'){ [880, 1320, 2080].forEach((f, n)=> tone(t, f, f * 0.98, 0.45 - n * 0.1, 'sine', 0.22, d)); }
      else noise(t, 0.1, 'lowpass', 500, 1, 0.5, d);
    };
    A.swing = ()=>{ if(!ok()) return; const t = ac.currentTime; const f = noise(t, 0.18, 'bandpass', 500, 1.2, 0.25, out(1), 0.04); f.frequency.exponentialRampToValueAtTime(1600, t + 0.16); };
    A.build = (mat, pos, mine)=>{ if(!ok()) return; const t = ac.currentTime, d = out(mine ? 0.7 : near(pos) * 0.5, pos); noise(t, 0.12, 'bandpass', mat === 'wood' ? 500 : mat === 'brick' ? 1200 : 2200, 1, 0.5, d); tone(t, mat === 'metal' ? 600 : 260, mat === 'metal' ? 500 : 200, 0.1, 'triangle', 0.25, d); };
    A.breakPiece = (mat, pos)=>{ if(!ok()) return; const t = ac.currentTime, d = out(near(pos) * 0.8, pos); noise(t, 0.45, 'lowpass', mat === 'metal' ? 2500 : 1200, 0.7, 0.8, d); tone(t, 120, 50, 0.3, 'sine', 0.5, d); };
    A.pickup = ()=>{ if(!ok()) return; const t = ac.currentTime; tone(t, 520, 900, 0.09, 'triangle', 0.3, master); };
    A.chestOpen = ()=>{ if(!ok()) return; const t = ac.currentTime; [784, 988, 1175, 1568, 1976].forEach((f, n)=> tone(t + n * 0.05, f, f, 0.35, 'sine', 0.18, master)); noise(t, 0.2, 'highpass', 4000, 1, 0.15, master); };
    A.reload = ()=>{ if(!ok()) return; const t = ac.currentTime; noise(t + 0.05, 0.04, 'highpass', 2500, 1, 0.35, master); noise(t + 0.35, 0.05, 'highpass', 1800, 1, 0.4, master); };
    A.shell = ()=>{ if(!ok()) return; noise(ac.currentTime, 0.05, 'bandpass', 1600, 2, 0.35, master); };
    A.empty = ()=>{ if(!ok()) return; noise(ac.currentTime, 0.03, 'highpass', 3000, 1, 0.3, master); };
    // THUNDER BATTLEGROUNDS: thunder (d metres away: a crack close by, a long low roll far off), rain, the drop pod, a sector taken
    A.thunder = (d)=>{ if(!ok()) return; const t = ac.currentTime, v = Math.exp(-d / 7500) * 1.1, dest = master; if(d < 1800){ noise(t, 0.10, 'highpass', 1600, 0.7, v * 0.9, dest); noise(t + 0.05, 0.35, 'bandpass', 900, 0.6, v * 0.8, dest); } const long = 1.6 + Math.min(5, d / 1800); const f = noise(t + 0.02, long, 'lowpass', Math.max(90, 620 - d / 16), 0.8, v, dest, 0.03 + Math.min(0.6, d / 14000)); f.frequency.exponentialRampToValueAtTime(60, t + long); for(let k = 0; k < 3; k++) noise(t + 0.35 + k * (0.5 + Math.random() * 0.6), 0.9, 'lowpass', 150 + Math.random() * 120, 0.8, v * (0.55 - k * 0.12), dest, 0.12); };
    let rainN = null; A.rain = (k)=>{ if(!ok()) return; if(k > 0.02 && !rainN){ const s = nsrc(true), f = ac.createBiquadFilter(), g = ac.createGain(); f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 0.35; g.gain.value = 0; s.connect(f); f.connect(g); g.connect(master); s.start(); rainN = { s, g }; } if(rainN){ rainN.g.gain.setTargetAtTime(k * 0.22, ac.currentTime, 0.4); if(k <= 0.02){ const r = rainN; rainN = null; r.g.gain.setTargetAtTime(0, ac.currentTime, 0.2); r.s.stop(ac.currentTime + 1.2); } } };
    let podN = null; A.pod = (on, v)=>{ if(!ok()) return; if(on && !podN){ const s = nsrc(true), f = ac.createBiquadFilter(), g = ac.createGain(); f.type = 'lowpass'; f.frequency.value = 420; g.gain.value = 0; s.connect(f); f.connect(g); g.connect(master); s.start(); podN = { s, f, g }; } if(podN){ if(on){ podN.g.gain.setTargetAtTime(0.5 * (v || 1), ac.currentTime, 0.15); podN.f.frequency.setTargetAtTime(260 + 500 * (v || 1), ac.currentTime, 0.2); } else { const p = podN; podN = null; p.g.gain.setTargetAtTime(0, ac.currentTime, 0.05); p.s.stop(ac.currentTime + 0.5); } } };
    A.sector = (good)=>{ if(!ok()) return; const t = ac.currentTime; (good ? [523, 659, 784, 1047] : [392, 330, 262]).forEach((f, n)=> tone(t + n * 0.09, f, f, 0.35, 'triangle', 0.2, master)); };
    A.far = (d)=>{ if(!ok()) return; const v = Math.exp(-d / 2200) * 0.5; noise(ac.currentTime, 0.7, 'lowpass', 190, 0.8, v, master, 0.02); };
    // reloading by hand in VR: a magazine out / in, a slide back / home, a hand on it
    A.gun = (k)=>{
      if(!ok()) return; const t = ac.currentTime, d = master;
      if(k === 'out'){ noise(t, 0.035, 'highpass', 2600, 1, 0.35, d); noise(t + 0.04, 0.12, 'bandpass', 900, 1.5, 0.3, d); }
      else if(k === 'in'){ noise(t, 0.05, 'bandpass', 700, 1.2, 0.5, d); noise(t + 0.05, 0.03, 'highpass', 2400, 1, 0.5, d); tone(t + 0.05, 210, 120, 0.06, 'square', 0.12, d); }
      else if(k === 'back'){ noise(t, 0.09, 'bandpass', 1900, 2, 0.45, d); noise(t + 0.07, 0.03, 'highpass', 3200, 1, 0.35, d); }
      else if(k === 'rack'){ noise(t, 0.04, 'bandpass', 1500, 1.5, 0.55, d); noise(t + 0.035, 0.05, 'highpass', 2000, 1, 0.5, d); tone(t + 0.035, 320, 170, 0.07, 'square', 0.14, d); }
      else noise(t, 0.05, 'bandpass', k === 'grab' ? 500 : 1400, 1, 0.25, d);
    };
    A.hit = (shield, head)=>{ if(!ok()) return; const t = ac.currentTime; if(head) tone(t, 1800, 2400, 0.12, 'sine', 0.3, master); else if(shield) tone(t, 2600, 2200, 0.08, 'sine', 0.2, master); else tone(t, 900, 700, 0.06, 'triangle', 0.22, master); };
    A.hurt = (shield)=>{ if(!ok()) return; const t = ac.currentTime; if(shield){ tone(t, 1500, 900, 0.12, 'sine', 0.2, master); noise(t, 0.1, 'highpass', 3500, 1, 0.12, master); } else tone(t, 160, 70, 0.18, 'sine', 0.5, master); };
    A.elim = ()=>{ if(!ok()) return; const t = ac.currentTime; tone(t, 988, 988, 0.12, 'triangle', 0.3, master); tone(t + 0.1, 1480, 1480, 0.3, 'triangle', 0.3, master); };
    A.despawn = (pos)=>{ if(!ok()) return; const t = ac.currentTime, d = out(near(pos) * 0.6, pos); tone(t, 300, 2400, 0.6, 'sine', 0.3, d); noise(t, 0.5, 'highpass', 3000, 1, 0.15, d, 0.05); };
    A.stormWarn = ()=>{ if(!ok()) return; const t = ac.currentTime; [65, 98, 78].forEach((f, n)=> tone(t + n * 0.02, f, f * 0.97, 2.2, 'sawtooth', 0.12, master, 0.4)); };
    A.jump = ()=>{ if(!ok()) return; const t = ac.currentTime; const f = noise(t, 0.5, 'bandpass', 300, 1, 0.4, master, 0.05); f.frequency.exponentialRampToValueAtTime(1500, t + 0.45); };
    A.glider = ()=>{ if(!ok()) return; const t = ac.currentTime; noise(t, 0.3, 'lowpass', 900, 1, 0.5, master, 0.01); tone(t, 220, 330, 0.2, 'triangle', 0.15, master); };
    A.land = (k)=>{ if(!ok()) return; const t = ac.currentTime; tone(t, 120, 50, 0.15, 'sine', 0.4 * k + 0.1, master); noise(t, 0.12, 'lowpass', 500, 1, 0.3 * k, master); };
    A.useStart = (c)=>{ if(!ok()) return; const t = ac.currentTime; if(c === 'small' || c === 'big') [440, 554, 660].forEach((f, n)=> tone(t + n * 0.08, f, f, 0.2, 'sine', 0.12, master)); else noise(t, 0.5, 'bandpass', 1800, 2, 0.15, master, 0.1); };
    A.healDone = (sh)=>{ if(!ok()) return; const t = ac.currentTime; (sh ? [880, 1108, 1320, 1760] : [523, 659, 784]).forEach((f, n)=> tone(t + n * 0.06, f, f, 0.3, 'sine', 0.16, master)); };
    A.victory = ()=>{ if(!ok()) return; const t = ac.currentTime; [523, 659, 784, 1047].forEach((f, n)=> tone(t + n * 0.14, f, f, 0.5, 'triangle', 0.3, master)); [523, 659, 784, 1047].forEach((f)=> tone(t + 0.7, f, f, 1.6, 'triangle', 0.18, master, 0.02)); };
    function loop(make){ const s = nsrc(true), f = ac.createBiquadFilter(), g = ac.createGain(); g.gain.value = 0; make(f); s.connect(f); f.connect(g); g.connect(master); s.start(); return { s, f, g }; }
    A.bus = (on)=>{
      if(!ok()) return;
      if(on && !busN){ busN = loop((f)=>{ f.type = 'lowpass'; f.frequency.value = 380; }); busN.o = ac.createOscillator(); busN.o.type = 'sawtooth'; busN.o.frequency.value = 52; const og = ac.createGain(); og.gain.value = 0.06; busN.o.connect(og); og.connect(busN.g); busN.o.start(); busN.g.gain.setTargetAtTime(0.5, ac.currentTime, 0.4); }
      if(!on && busN){ const n = busN; busN = null; n.g.gain.setTargetAtTime(0, ac.currentTime, 0.4); setTimeout(()=>{ try{ n.s.stop(); n.o.stop(); }catch(e){} }, 1500); }
    };
    A.meteor = (on)=>{
      if(!ok()) return;
      if(on && !metN){ metN = loop((f)=>{ f.type = 'lowpass'; f.frequency.value = 420; f.Q.value = 1.4; }); metN.o = ac.createOscillator(); metN.o.type = 'sawtooth'; metN.o.frequency.value = 38; const og = ac.createGain(); og.gain.value = 0.12; metN.o.connect(og); og.connect(metN.g); metN.o.start(); metN.g.gain.setTargetAtTime(0.7, ac.currentTime, 0.3); }
      if(!on && metN){ const n = metN; metN = null; n.g.gain.setTargetAtTime(0, ac.currentTime, 0.15); setTimeout(()=>{ try{ n.s.stop(); n.o.stop(); }catch(e){} }, 900); }
    };
    // a deep rumble (the ground shaking, something huge far away): k = how loud
    A.rumble = (k, dur)=>{ if(!ok() || !(k > 0.01)) return; const t = ac.currentTime, d = out(Math.min(1.2, k)); dur = dur || 2.2; noise(t, dur, 'lowpass', 260, 0.6, 1, d, 0.08); tone(t, 52, 26, dur, 'sine', 0.9, d); };
    A.meteorBurst = (pos, mine)=>{
      if(!ok()) return; const v = mine ? 1.2 : near(pos) * 0.9; if(v < 0.02) return;
      const t = ac.currentTime, d = out(v, mine ? null : pos);
      noise(t, 1.4, 'lowpass', 1400, 0.6, 1.0, d, 0.004); tone(t, 90, 24, 1.1, 'sine', 1.0, d);
      tone(t, 1400, 300, 0.5, 'triangle', 0.25, d); noise(t + 0.05, 0.9, 'highpass', 3500, 0.8, 0.25, d, 0.02);
    };
    A.sky = (on)=>{
      if(!ok()) return;
      if(on && !skyN){ skyN = loop((f)=>{ f.type = 'bandpass'; f.frequency.value = 700; f.Q.value = 0.6; }); }
      if(!on && skyN){ const n = skyN; skyN = null; n.g.gain.setTargetAtTime(0, ac.currentTime, 0.3); setTimeout(()=>{ try{ n.s.stop(); }catch(e){} }, 1200); }
    };
    A.update = (dt)=>{
      if(!ok() || !S || !S.M) return;
      const M = S.M, me = M.me;
      if(metN){ const sp = me.vel.length(); metN.f.frequency.setTargetAtTime(300 + sp * 9, ac.currentTime, 0.2); if(me.state !== 'meteor') A.meteor(false); }
      if(skyN){ const sp = me.vel.length(); skyN.g.gain.setTargetAtTime(me.state === 'sky' ? clamp(sp / 35, 0.1, 0.6) : me.state === 'glide' ? 0.18 : 0, ac.currentTime, 0.2); skyN.f.frequency.setTargetAtTime(me.state === 'sky' ? 500 + sp * 30 : 600, ac.currentTime, 0.2); }
      // the storm rumbles while you're in it
      const storm = me.alive && me.state === 'ground' && inStorm(me.pos);
      if(storm && !stormN){ stormN = loop((f)=>{ f.type = 'lowpass'; f.frequency.value = 260; }); }
      if(stormN) stormN.g.gain.setTargetAtTime(storm ? 0.45 : 0, ac.currentTime, 0.4);
      // chests shimmer when you're near one
      shimmerT -= dt;
      if(shimmerT <= 0 && me.alive){
        shimmerT = 0.14;
        let d = 99; for(const c of M.chests) if(!c.open && !c.sealed){ const dd = c.pos.distanceTo(me.pos); if(dd < d) d = dd; }
        if(d < 16){ const notes = [1568, 1760, 2093, 2349, 2637, 3136]; tone(ac.currentTime, notes[(Math.random() * 6) | 0], 0, 0.25, 'sine', 0.06 * (1 - d / 16), master); }
      }
    };
    return A;
  })();
  TB.Audio = Audio;

  // you came here from Neoblox's own VR: it ends, and this says how to carry on
  TB._vrHint = ()=>{ if(S) toast('🥽 Press <b>PLAY IN VR</b> to jump into the battle'); };
  // VR (tb-vr.js): what it may use
  if(TB.VR) TB.VR.init({ S: ()=> S, frame, applyGfx, resize, toast, trace, curWeapon, curSpread, select, setBuild, cycleMat, startReload, swingPickaxe, setPaused, pauseAction, toggleAdmin, toggleMap, updateHud, stormTimer, fmtT, isAdmin, adminOK, audio: Audio, dirty: hotbarDirty });

  // ------------------------------------------------------------------ test hooks
  TB._manual = (on)=>{ if(S) S.manual = !!on; };
  TB._step = (sec, dt, draw)=>{ if(!S) return; dt = dt || 1 / 30; const n = Math.max(1, Math.round(sec / dt)); for(let i = 0; i < n; i++){ if(S.cine && S.cine.stage === 2){ S.cine.frame(dt, draw && i === n - 1); if(bgLive()) tick(dt, false); } else tick(dt, draw && i === n - 1); } };
  TB._keys = (k)=>{ if(S) Object.assign(S.keys, k); };
  TB._mouse = (m)=>{ if(S) Object.assign(S.mouse, m); };
  TB._look = (yaw, pitch)=>{ if(S){ if(yaw != null) S.yaw = yaw; if(pitch != null) S.pitch = pitch; } };
  TB._go = (opts)=>{ if(!S) TB.open({}); if(S.cine){ S.cine.dispose(); S.cine = null; } S.cineNext = null; if(S.arrive){ S.arrive.el.remove(); S.arrive = null; } disposeMatch(); startMatch(Object.assign({ instant: true }, opts || {})); };
  TB._give = (it)=>{ if(S && S.M) { give(S.M.me, it); hotbarDirty(); } };
  TB._select = (n)=>{ if(S && S.M) select(S.M.me, n); };
  TB._build = (on, piece)=> setBuild(on, piece);
  TB._jump = ()=>{ if(S && S.M) jumpOut(S.M.me); };
  TB._fire = ()=>{ if(S && S.M){ const { o, d } = aimRay(); return fire(S.M.me, o, d); } };
  TB._damage = (ch, n, by)=> damage(ch, n, by, 'test', false);
  TB._spec = (type)=> buildSpec(S.M.me, type, S.yaw, S.pitch, S.build.mat);
  TB._ult = (on)=>{ if(S){ S.ult = !!on; refreshLobby(); } };
  TB._open = (c)=>{ if(S && S.M) openChest(S.M.me, c); };
  TB._online = ()=>{ if(S){ S.online = true; goOnline(); } };
  TB._net = ()=> S && S.net;
  TB._assist = (aa, as)=>{ if(S){ S.autoAim = !!aa; S.autoShoot = !!as; renderPlusChip(); } };
  TB._royalePasses = ()=> royalePasses();
  TB._cine = ()=> S && S.cine;
  TB._fp = ()=> S && { on: S.fp, k: S.fpK, shown: fpShown(), muzzle: S.M ? fpMuzzle() : null };
  TB._duoSkin = (ch)=> S && S.M && duoSkin(ch || S.M.me);
  TB._urun = {
    arrive: (lv, at)=>{ if(S && S.M) ultimateArrives(at || S.M.me.pos.clone(), lv || 1, null); },
    open: (k, who)=>{ if(S && S.M) openChest(who || S.M.me, S.M.chests[k]); },
    vault: (n, who)=>{ if(S && S.M) openChest(who || S.M.me, S.M.vaults[n]); },
    vaultsFor: (lv)=> vaultsFor(lv), runLv: ()=> runLvOf(runPass()), runPass: ()=> runPass(),
    grant: ()=> grantRoyale(), interact: ()=> S && S.M ? nearestInteract(S.M.me) : null,
  };
  TB._admin = (d)=>{ if(d) adminAction(d); else toggleAdmin(!S.adminOn); };
  TB._s = TB._s || (()=> S);
  TB._royaleLocal = (t)=>{ if(S){ S.royaleLocal = t == null ? null : { t }; S.royaleChose = null; } };
  TB._ev = ()=> S && S.ev;
  TB._event = ()=> startEvent();
  TB._royaleNow = ()=> S ? royaleNow() : null;
  TB._addRoyale = (pass)=>{ const a = royalePasses(); a.push(pass); saveRoyale(a); if(S && S.mode === 'lobby') refreshLobby(); };
})();
