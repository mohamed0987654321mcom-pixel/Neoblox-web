# Neoblox server — real online multiplayer, party & voice chat

## What's in Neoblox

- **Home** — a game platform front page: who's online (and what they're playing), Continue
  and Recommended rows with live 3D thumbnails, Discover (Popular / Top Rated / New / Most
  Visited + search), a page for every experience with a big Play button, thumbs up/down,
  visits and active players.
- **Start screen** — Neoblox opens on a title screen: the Neoblox cube drops in over a neon
  floor with floating blocks while the site loads, then *Tap to start* / *Press any key* takes
  you to the home page.
- **Thunder Battle** — a battle royale across a whole world of islands, played as YOUR avatar (your uploaded
  model, skin or box avatar) in third person, against 23 bots (the lobby is described below);
  the **Thunder Bus** flies over the island — jump, skydive, and your glider opens
  by itself. Land in Thunder Town, Pixel Pines, Brickton, Scrap Yard, Sunny Shores, Bolt Peak or
  Lucky Ranch, open glowing chests and grab floor loot: Assault Rifle, SMG, Pistol, Pump Shotgun,
  Sniper Rifle and Rocket Launcher in Common / Uncommon / Rare / Epic / Legendary, ammo, Bandages,
  Med Kits, Small and Big Shields (100 health + 100 shield). Pickaxe trees, rocks, cars and
  houses for wood, brick and metal and **build** walls, floors, ramps and roofs on the grid (they
  build up over a moment and can be shot down — houses are made of the same pieces). Aim down
  sights, sniper scope, reload, bloom, headshots, fall damage, damage numbers, kill feed, a
  minimap and full map (M). The storm closes in over six phases; bots drop, loot, fight each other
  and you, throw up walls when shot, heal and run from the storm. Last one standing gets the
  **#1 VICTORY**; results, spectating, Play Again. Touch controls on phones.
  - **First person** — press **T** (👁 on a phone), or pick it in the lobby's mode pop-up or the
    match menu; it's remembered on your device. The camera sits at your eyes and you see your arms
    (in your avatar's colours) and what you're holding: every gun, the pickaxe, heals and shields,
    with a run bob, recoil, reloading and aiming down sights. Falling, gliding, the winner's
    cutscene and spectating stay in third person. It only changes your own picture: others see you
    as always, and aiming and damage are the same in both views.
  - **Thunder Battlegrounds** (the ⚡ card at the top of the mode list) — an endless war, not a battle royale: no
    timer, no rounds, no storm circle, no winner, and no player limit. You join onto the live **Warfront Map**, press
    **INSTANT DROP** (or pick a front, a squadmate, or tap anywhere in the world), fall from 820 m in a drop pod, and
    drop again 3 seconds after you go down. Two sides, Volt and Ember; sectors A–D to hold; five kits. **F3** (📡 on a
    phone) shows where you are to the millimetre, the biome, chunks, FPS and how many people are playing.
    - `tb-bg-gen.js` — the world: 9,000 × 9,000 km (81 million km², about 60.6 million of it land), made by maths from
      one seed, so the page, its workers and the server all have the same mountains, cities, trees and walls.
    - `tb-bg-terrain.js` + `tb-bg-worker.js` — the land you see: chunks at 12 levels of detail, made in Web Workers.
      `tb-bg-sky.js` — sun, moon, haze, clouds, thunderstorms (lightning, late thunder, rain, wet ground).
      **Floating origin:** everything is kept in 64-bit world coordinates; only while drawing is the picture moved so
      that you're near (0, 0). Never put a world position into a mesh without going through `V.ox`/`V.oz`.
    - `tb-bg-war.js` — the war itself (soldiers, fronts, loot, hits, the Director that brings a fight to anyone on
      their own). The same file runs on the server (`tbground.js`), in its worker threads, and in the page when
      there's no connection. The world is split into 65 km **regions** that only talk in messages, so they can run in
      other threads (or, later, on other machines); walking over a border hands you over without a blink.
    - `tb-bg.js`/`tb-bg.css` — the mode: map, pods, HUD, telemetry. It uses `tb.js`'s player, weapons and HUD.
    - Only what's within ~620 m of you is sent to you, 15 times a second; far battles are blips on the map.
      `TB_BG_THREADS` (default: processors − 1) and `TB_BG_PER_THREAD` (250) set the threads. `GET /api/tb/ground`
      says how it's doing. The score of the war is kept in `data/bg_war.json`. `node test/war.test.js` checks it.
    - Not in VR yet.
  - **In VR** (`public/rbx/tb-vr.js`, Meta Quest browser) — **🥽 PLAY IN VR** in the lobby, or in the
    match menu. You're in your character's shoes and the gun is in your hand: left stick moves, right
    stick turns (up/down: next weapon), right trigger shoots, left grip on the barrel steadies it (snipers
    have a working scope), A jumps, B builds, Y is the menu; swing the pickaxe for real. Your
    stats float over your free hand, cutscenes play on a big screen. Left-handed, smooth turning and the
    dark edges while moving are in its settings. `tb.js` asks `tb-vr.js` only where a headset differs
    (`inVR()`); a new on-screen button or message isn't seen in VR until its `spec()` or `drawNote()` shows it.
  - **Reloading by hand in VR** (`public/rbx/tb-vr-reload.js`) — nothing reloads by itself. Your ammo is in a
    pouch on the hip of your free hand (reach down, hold the grip). *Magazine guns*: X drops the old
    magazine, push a new one in, and if it had run dry pull the slide / handle back and let go. *Shotguns*:
    push shells in from below, then pump if it was empty. *Sniper, hunting rifle*: a bullet, then the bolt.
    *Revolver*: X opens it, bullets in, flick it shut. *Rocket*: into the front. A ring and a few words on
    the gun show the next step. Ammo counts are the normal ones, and online it's never ready sooner than
    that gun's normal reload. Settings → **Reload with X** brings the one-button reload back. A new gun
    needs a line in its `GUNS` table (where the magazine or port and the slide are).
  - **On a phone** — the match menu and the admin tools answer to touch and scroll (a new menu over
    the match goes in `TOUCH_MENUS` in `tb.js`, or its taps are lost); admins fly with ⤒ and ⤓.
  - **The world (World Update 2)** — Thunder Isle in the middle and four whole countries round it,
    each its own island joined to Thunder Isle by a long metal bridge (or swim — deep water is swum
    across, slower, with no weapons or building): 🇦🇪 **Emirates** (desert dunes, the 117 m Sky Spire
    you can climb inside with the best chest at the top, Palm Bay villas, a Desert Fort, an oasis,
    the Gold Souk, the Marina), 🇯🇵 **Japan** (Mt. Fuji with snow and a crater, Sakura Village under
    cherry blossom, a five-storey Pagoda Temple, Neon City towers, Onsen Springs, the Harbor),
    🇪🇬 **Egypt** (the Giza Pyramids you can climb — chests on top — the Nile running through it with
    two bridges, the Sun Temple colonnades, Cairo Market, the Valley of Kings, Port Said) and
    🇳🇴 **Norway** (snowy mountains and snowy pines, a Viking Village, the Ski Lodge up a mountain,
    Fjord Harbor, Lighthouse Point). A sign shows the country and place as you arrive; the big map
    (M) shows every country. The bus and the storm cover the whole world (about 10-minute matches).
    **Adding a country** is one entry in `COUNTRIES` in `public/rbx/tb-world.js`: where it is and
    how big, its coastline, the shape of its land, its colours, its places, what's built there and
    what grows there — every World Update can add more.
  - **Thunder Battle ULTIMATE** (the switch in the lobby's mode pop-up or the Ultimate news card, remembered on your device) — no bus:
    everyone falls to the island inside a glowing **purple meteor** you steer (WASD / the stick,
    hold Space / ⤒ to fall faster) that bursts open about 46 m up and your glider takes over;
    bots come down the same way. The island is ultra-realistic: a sky with a sun and soft clouds
    that also lights and reflects on everything, haze, grass that sways in the wind around you,
    leafy trees and pines, lumpy mossy rocks, glossy cars, deep water with moving waves, builds
    that look like real wood planks, brick and corrugated metal, sharper shadows, muzzle flashes
    that light things up, and a picture pass (bloom, colour grade, vignette) on High graphics.
  - **Ultimate Royale: your run** — win a match and you become an **Ultimate**: your *run*
    starts at **Ultimate Level 1** and saves your winning loot (weapons, items, ammo, materials,
    shield; kept on your device). Every win after that is a level up. *Continue run* (on the
    results screen or the lobby) crashes you into a match that has already been going for a few
    minutes — bots landed, looted and fought, the storm is closing — with all of it and **+50
    extra shield**. *Pause run* keeps it for later. Eliminated on a run: it's over (back to
    starting a new one). One run at a time; 👑 ULTIMATE LV on your HUD while you're on one.
  - **The Ultimate's arrival changes the match** — every match has 8 sealed **Ultimate Vaults**
    across the five lands (the same spots on every screen). When an Ultimate lands, a
    **shockwave** knocks back anyone close and the vaults open: 3 at level 1, one more per level,
    up to all 8 (beams of light, pink diamonds on the map). Inside: an **ULTIMATE**-rarity weapon
    (a new rarity above Mythic, vault-only, the same for everyone — Thunder+ doesn't change it),
    plus a Mythic/Legendary one from level 3. Every chest holds better loot after the arrival.
    Vault #0 is the **Anchor Vault**: whoever opens it takes the **Ultimate Anchor** — an Ultimate
    holding it keeps their run (level and the loot they came in with) if they're eliminated.
  - **Ending a run** — eliminate an Ultimate and their run is over: *🏆 RUN ENDED!* and bonus XP
    (300 + 100 per level, up to 1,500). Career shows your best run and the runs you've ended.
  - **The winner's cutscene** (win an ULTIMATE match) — your run carries on. Right away, while you
    keep running, the **#1 ULTIMATE ROYALE** badge swooshes in, the screen flushes pink, *RUN
    CONTINUED!* and your **Ultimate Level** ticks up, you light up and the announcer calls it; then
    streaks of light rise round you and everything goes white. A close-up of you in a blue void
    with a ring of light and lightning behind you; a beam shoots up through purple clouds, bursts,
    and rises out of them as a comet; inside the comet you fall through streaks of light
    (*CONTINUE RUN* / *PAUSE RUN*); the comet flies at a star that bursts into a swirling ∞ galaxy,
    its tail turns to rays and it dives in — white — a whirl of cloud — and you come down a beam
    of light, seen from above, into the **Ultimate Showdown**: a match already going, with all
    your loot. *Pause run* (Esc) goes back to the lobby and keeps your run (the Ultimate Royale
    pass) for later; carrying it on (the 👑 button in the lobby, or *Join in progress* on the
    results) replays the cutscene from the space part and brings you down the beam again.
  - **Invasions** — carrying on a run first looks for a real **online** match that's already
    going: if there is one, you invade it (with your loot) instead of a match with bots. The
    players in it get a warning — *⚠️ AN ULTIMATE IS COMING!* (with their level) — and see a pillar of light where
    you'll land. To keep it fair: one invader per match, only after the drop is over and not in
    the last few minutes (40 s to 6:40 in), only while at least 4 are still in, and auto aim never
    locks onto real players. If nobody's playing online, it's a match with bots as before. The
    server (`tbmatch.js`) remembers what has happened in each match — chests opened, loot
    dropped, builds, who's out, where everyone is, the match clock — so the invader's screen
    catches up the moment they arrive. The next match is built while the cutscene plays. Your Ultimate Level
    is your run's (kept on your device) and ends with the run. All drawn with three.js in
    `tb-cine.js`; the announcer uses the browser's own voice.
  - **Weapons** — Assault Rifle, Burst Rifle (3-round bursts), SMG, Light Machine Gun (100-round
    mag), Minigun (spins up the longer you hold it), Pump and Tactical Shotguns, Pistol, Revolver,
    Hunting Rifle (no scope), Marksman Rifle and Sniper Rifle (scoped), Rocket Launcher and
    Grenade Launcher (grenades fly in an arc, bounce, and go off after 1.6 s or when they hit
    someone). Each comes in its own rarities, and the bots know which one suits the distance.
  - **Online** (in the lobby's mode card) — play with real people. Matchmaking
    puts everyone who picked the same mode (Classic, Ultimate or iPhone Duo) into the same match; it starts after 30 seconds, when
    it's full (24), or when the host taps *Start now*. Pick **No bots** for real players only (the
    default online — it waits until at least two people are in), or fill the rest of the 24 with
    bots. Everyone sees each other move, shoot, build, open chests and get eliminated; the server
    decides who gets an item when two grab it at once, and if the host leaves, someone else takes
    over the bots. Auto aim (Thunder+) only works on bots online, never on real players.
  - **The lobby** — you stand on a glowing pad on a headland at dusk: woods on both sides, and
    behind you the meadow runs down to the sea, with the island out across it and a storm orb
    crackling with lightning in the sky above it (Ultimate: a purple night and the meteor);
    fireflies. Drag to turn yourself round. Tabs along the top (**Q / E** to switch):
    **PLAY** (a news card that changes every few seconds, your name and level over your head, the
    mode card — *Battle Royale*, the mode/bots/Ultimate/graphics pop-up, and PLAY — your level
    ring and today's quests, a clock in the sky to the next quests), **SHOP** (Thunder+),
    **LOCKER** (your lobby emote — Wave, Dance, Cheer or Spin on **B** — and the Neoblox locker
    for your outfit), **PASSES** (Thunder+ and your Ultimate Royale passes), **QUESTS** and
    **CAREER** (stats, World Update, controls). 🎵 turns the lobby's music on and off (a slow stormy tune, wind and
    far-off thunder, all made on the fly). **Enter** plays, **P** opens the party, **Esc** goes
    back.
  - **📱 THE iPHONE DUO EVENT** (a limited-time mode: the switch in the mode pop-up, or the news
    card). The iPhone Duo floats up in the lobby sky; press PLAY and you **blast off out of the
    lobby** into space, then come down by meteor onto a **giant iPhone Duo** (240 m, open, screen
    up, the Earth far below). Its home screen is the map: 21 giant app icons for cover (they block
    you, you can stand on them and smash them for bricks), chests, loot, ammo boxes and the
    Ultimate Vaults on the glass, a faster storm sized for the phone. Walk off the edge and you're
    **lost in space** (bots keep away from it). Online, the event has its own rooms. **Win**, and
    in the Ultimate cutscene the iPhone Duo appears out in space, unfolds and **sucks you into its
    screen** — and you play the **next match as an iPhone Duo** (the phone walks, hops and flaps
    open as you go; other players see it too). The model is `public/rbx/models/iphone-duo.glb`
    (meshopt-compressed, 1.6 MB; `vendor/meshopt_decoder.js` decodes it); the arena, the phone
    body and the lobby phone are `public/rbx/tb-duo.js`, which swaps the World for the arena for
    the match and back afterwards.
  - **ULTIMATE ROYALE's start — a live event**, the same moment for everyone. An admin schedules
    it with the 🛡️ ADMIN button in the Thunder Battle lobby (in 15 seconds, 5 minutes, 1 hour or
    tomorrow — or *preview* it just for yourself, *skip* to after, *reset*); everyone's told in
    chat and the lobby's sky counts down. Then: the storm orb bursts, meteors rain down on the
    island out at sea and circle it, and one comes straight at the lobby and hits it (it stays
    there, glowing) — **ULTIMATE ROYALE** — *Join the event* or *Stay here*. **Join**: you're on
    Thunder Isle as meteors strike all round you; they gather and circle the island; the ground
    cracks — and the island splits: the four lands pressed up against it drift out across the sea,
    growing into Emirates, Japan, Egypt and Norway, the bridges build themselves, and you **drop
    in** to an Ultimate match on the new world (Space skips, Esc leaves). **Stay**: the camera
    rises up over the sea and you watch the island crack and split apart, then it comes back down. Afterwards the new world stays: the lobby shows it, and a news card lets anyone
    watch the in-game part again. **/ultimate** in the Neoblox chat (any spelling, /ultamite works too) plays the
    cutscene any time: it opens Thunder Battle and runs the whole thing (`/ultimate game` = just the
    island splitting; admins: `/ultimate start [seconds]`, `skip`, `reset` for everyone). Admins can
    play it whenever; other players can once the live event has happened. (`public/rbx/tb-event.js`; the server keeps it in
    `data/tb_event.json`.)
  - **Parties** — there's one party system in Neoblox (`public/rbx/party.js` draws it, `server.js` keeps it), and
    Thunder Battle's 👥 (or a **+** pad, or **P**) opens the same window as the 💬 panel: invite whoever's
    online, share the code, see where everyone is. An **invite is a card on top of everything** — any
    window, any game — that stays until they answer it. **JOIN** puts them in your party and, if you're in
    Thunder Battle, brings them there. The others can press *READY UP*; when the 👑 leader presses **PLAY
    TOGETHER** everyone is called into that match wherever they are (the home page, the lobby, last
    match's results: a six-second card they can refuse), with seats kept for them, and *START NOW* waits
    for whoever's on the way. A party always plays online. Refresh the page or lose your connection
    and you're back in your place, as the leader if you were. Up to 8.
  - **Finding each other** — real players have their name over them (white, up to 130 m, hidden by
    walls); your party's names are green, with the distance, and show through walls, on both maps and in
    the corner of the screen. Hold **Tab** (👥 on a phone, or the pause menu) for the player list: who's
    real, who's in your party, who's still in, eliminations, and which mode this is.
  - **Bot intensity** — 😴 Easy, 🙂 Normal, 😤 Hard or 💀 Insane (how well bots aim, how fast they
    react, how far away they pick fights and how often they build), for Solo and Online.
    Bots are fair to real players: nobody picks a fight with you for your first seconds on the ground (20 on
    Easy, 12 on Normal, 4 on Hard) unless you start it, only so many go after you at once (1, 2, 3), and
    their first shots are wild while they get their aim in. New players start on Easy, and Normal goes
    easier still on your first five matches. Insane is as unfair as it sounds.
  - **Building on hills** — walls sit on a 4.5 m grid; where that would leave a wall nearly all
    underground, it goes one level up, so a wall always covers you.
  - **Landing** — hold **W** or **Shift** to come down faster. A ring on the ground shows where you'll land:
    green on land, red over the sea with an arrow to the nearest land — let go of the controls and the
    glider heads there by itself. In deep water, **Space** (⤒) **rides a wave** that throws you back towards
    the beach.
  - **Thunder+** — bought once in the Thunder Battle lobby for **100,000 tokens** (the server
    takes the tokens and keeps it on your account). Loot gets a new top rarity, **Mythic** (gold,
    shining, a bit stronger than Legendary). Without Thunder+, a weapon on the ground is Legendary
    2% of the time and Mythic 1%; with Thunder+ the chests you open give Mythic about a third of
    the time and floor loot is better too. **Auto aim** turns you
    onto the closest enemy you can actually see (not through walls or hills) and **auto shoot**
    fires whenever your crosshair is on one — both can be switched off in the Shop or the
    pause menu. Every win pays **+20,000 tokens**: the server gives each match a ticket when it
    starts and pays it once, only after the match has lasted at least 3 minutes, up to 20 wins a
    day (the numbers are at the top of the Thunder+ section in `accounts.js`).
- **NeoNitro: Dubai Nights** — a street racer in the style of the big mobile racing games, with
  real supercars: Lamborghini Aventador SVJ (Mansory), McLaren Ultimate Vision GT, Ferrari F40
  (Liberty Walk), Ferrari GTC4Lusso and Lexus LC 500 (WALD). Open it from its tile on the home
  page or its island in Lobby Avenue Ultimate. A **garage** turntable shows each car with its
  class, top speed, acceleration, handling and nitro, and lets you pick a paint colour, Night or
  Sunset, Manual or Auto-steer, Ultra or Fast graphics. Then race five rivals over two laps of the
  **Dubai Night Circuit** (4.2 km): a marina straight, an elevated highway, a tunnel, a hairpin,
  a jump and a twisted ramp you barrel-roll off. It accelerates by itself — you steer, tap
  **drift** in corners (drifting fills your nitro) and hit **nitro**. A full bar turns purple:
  that's a **SHOCKWAVE**, and anything you touch gets taken down. Ram rivals into the wall for
  **TAKEDOWNS** (slow-motion camera), get nitro for near misses and big air, and don't hit a
  wall head-on at full speed. The cars' wheels really spin and steer, bodies lean and squat,
  tyres smoke and leave skid marks, sparks fly off the barriers. Picture: HDR bloom, speed blur,
  real reflections on the paint; sound: engines with gear changes, tyres, wind, nitro and a
  synthwave track, all made in the browser. Keys: ←/→ steer · ↓ drift · Space nitro · C camera
  · R reset · M music · Esc pause; touch buttons on phones; gamepads work too.
- **NeoConnect** — chat and call anyone on Neoblox, right from the home menu (💬 NeoConnect in
  the sidebar, top bar and phone tab bar). Your chats on the left — with everyone online one
  tab over, and search to find anyone by username, even when they're offline — and one
  conversation on the right: ✓ sent / ✓✓ seen, typing dots, emoji, big emoji-only messages
  and your call history ("Video call · 2:31", "Missed voice call" — tap to call back).
  **Voice and video calls** are 1:1 WebRTC straight between the two browsers: they ring
  wherever the other person is (the home, a game, NeoStudio) with a ringtone, Accept /
  Decline, mute, camera on/off, a call timer and a minimise button that shrinks the call to
  a small bar you can drag around (a voice call picked up mid-game shrinks by itself so you
  keep playing). New messages pop up anywhere; in a game you can reply right in the pop-up.
  Logged-in accounts' chats are saved and messages wait for people who are offline; guests
  can chat while they're online. Block anyone from the ⋯ menu. Unread counts show on the
  NeoConnect link.
- **Avatar** — blocky characters with a smiley face, body colors, your owned items, the
  Ender skin or your own uploaded `.glb`. Uploading opens a setup window that asks **where the
  joints are**: tap the neck, both shoulders and both hips on the model (good guesses are
  filled in, "Color the parts" shows the cut, "Test it" walks, waves and jumps the real file).
  The model is cut into head / arms / legs / torso around those points and saved with empty
  joint nodes named `Head`, `LeftArm`, `RightArm`, `LeftLeg` and `RightLeg`, so it walks,
  jumps and does every emote, animation pack and script animation like the built-in avatar.
  A model that already has those joints (facing +Z) is kept as it is. Jointed uploads keep
  their own one-sided faces, so Roblox-style inside-out outlines look right.
- **Avatar Shop** — hats, faces, glasses, backpacks, capes and wings bought with tokens.
  Tokens come from **Quests** (new accounts get a 50-token welcome gift).
- **Animation packs** — Toy, Zombie, Cartoony, Robot, Stylish, Ninja, Superhero and
  Levitation, in the Avatar Shop. Each changes how you idle, walk, jump and fall, on any body
  (classic, skins, uploads, UGC bodies); wear one from Avatar → Accessories. Everyone sees
  the pack you wear (the server checks you own it). Emotes still play over a pack.
- **UGC** — players make avatar items and sell them in the Avatar Shop: Create → **Make UGC**
  → hat or hair / face item / back item / full body → upload a `.glb` → place it (accessories:
  size, up/down, forward/back, left/right, turn on your own avatar; bodies: the joint setup
  above) → name and price (0 = free). Buyers pay tokens and the creator earns 70%. Creators
  change the price, take items off sale or delete unsold ones from Create; an admin can take
  any item down for everyone (🗑 in the shop). Only real, self-contained `.glb` files are
  accepted (no links to outside files), up to 15 MB, 30 items per account.
- **The Storm → Lobby Avenue Ultimate** — a live lobby event, the same moment for everyone.
  An admin schedules it in chat: `/event 10` (in 10 minutes) or `/event start` (in 15 seconds);
  everyone sees a countdown in the lobby, then storm clouds, rain, a giant vortex, lightning
  all over the island, an energy column charging at the plaza — and one huge bolt ZAPS the
  lobby. Out of the white flash comes **Lobby Avenue Ultimate**, and it stays that way (the
  server remembers; people who join later get it straight away). `/event skip` jumps straight
  to it, `/event reset` brings back the old lobby, `/event preview` shows it only on your own
  device, `/event` says when it is.
- **Lobby Avenue, on a continent** — the Ultimate lobby is a city street on **one unbroken land,
  9,000 × 9,000 km** (67 million km²: bigger than Asia, and not an island in sight). Nothing of it
  is stored: every metre is worked out from its coordinates, streamed in round you by a background
  worker, and drawn round a floating origin, so it's as steady 4,000 km out as at the plaza.
  - **The avenue grows by itself** — every game, ours and everything people publish, gets a
    district: a plaza with its gate, name, creator and picture, new towers, palms, benches and
    lamps. Publish a world and the street is one block longer. Walk into a gate to play.
  - **And so does the land** — the more games there are, the bigger the continent. Every published game raises a
    new piece of coast **bigger than the UAE** (84,000 km² or more), with a country of its own (desert, mountains, forest or
    coast), an airfield, and that game's gate on the apron. It happens live: everyone in the lobby feels a rumble
    and sees who brought it, with **See it** to find it on the map. A game keeps its land for good (its number is
    saved with the game in `worlds.json`), and it stays one land without a single island, up to 400 games
    (`G.grow` in `lobby-avenue-gen.js`, `GET /api/lands` and `land_new` in `server.js`). The edge of the world
    moves out with it. Changing a game you've already published doesn't add more.
  - **Countries** (`countries.js`, `public/rbx/lobby-countries.js`) — a creator spends tokens to claim one of 75 parcels
    of land (or a continent) for a game, and the game becomes a nation there:
    - **Three sizes**: 🏳️ Regional Territory (5,000 tokens, border 300 km out, a plaza and an airstrip), 🏛️ Sovereign Nation
      (20,000, 800 km, a skyline and a 4 km runway) and 👑 Superpower Empire (50,000, 1,500 km, a mega-capital with a
      signature tower, two runways and a beam of light you can see from the edge of space). An upgrade costs only
      the difference. The 300 km round a capital are always its own; bigger borders go round other countries, never
      over them, so an upgrade is never in anyone's way.
    - **And a fourth: 🌍 a Continent** (1,000,000 tokens, one for each player). It isn't on the map until somebody buys it: a whole
      new continent as big as Asia (about 45 million km²) comes up out of the sea, live, for everyone, of the kind you pick (coast,
      alps, desert or highlands). Your capital, with your game and the tallest tower there is, stands in the middle.
      There are eight places next to the Neoblox continent, and sixteen further out for when those are taken.
      - **Your countries on it are free**, any size, one for each of your games. On *new land* the continent grows with every one: about 500,000 km² comes up on
        its coast, with the new country in the middle (25 to 40 times, then it's as big as it can be). Or use one of its
        twenty spots, which other players can claim too, for the usual price. Countries you have elsewhere can move there, free.
      - **On its own, or joined**: keep it out in the ocean, or join it to the Neoblox continent, or to the continent next to it,
        by a bridge of land 2,000 km wide. You choose when you buy it, or once, later, for nothing.
      - A country you already have can become one (My Countries): you pay the difference, its name, flag and visits come along, and its old
        parcel is free again. A continent never sinks, what's joined stays joined, and the main land's own places don't move a metre.
      - The land is `G.raise`, `G.extend` and `G.link` in `lobby-avenue-gen.js`; the rules are in `countries.js`.
    - **Yours**: name, capital, motto, a flag (six patterns, three colours) and the colour of the city lights. Changing them is
      free once a day, otherwise 1,000 tokens. One country for each game; admins can place Neoblox's own games too.
    - **The game is there** (`public/rbx/lobby-country-games.js`): it stands in the middle of its capital, and you're playing the
      moment you walk in. No key, no portal, no loading, and everyone in the lobby sees you where you are. Walk out and the lobby is as it was.
      - **Games made of blocks** (and Sky Rush) are the real thing: the same play engine takes one step with you moved into the game's
        own numbers, so columns, kill bricks, jump pads, checkpoints, scripts, `world.ui` and the finish all work. A game you can fall out of
        stands over a pool of night sky, with a stair up to its start if it needs one. Finishing shows your time and best; nobody's sent anywhere.
      - **NeoNitro** (`lobby-country-race.js`): the whole 4.2 km circuit round its capital. Press **E** at a car on the grid (or pull
        onto the grid in your own): two laps against five rivals, boost strips, gates, a podium. Leave the track or the car and it ends there.
        The sun goes down as you arrive. Stands to watch from; a boulevard that goes under the raised track.
      - **Thunder Battle** (`lobby-country-war.js`): a War Arena. Over the glowing line you have 100 health, 100 shield, five slots and
        materials (weapons and loot are `tb-items.js`'s own); houses with stairs, forts, bridges, chests, racks, supply drops, Thunder Bots that
        hunt, hide, build and fight each other. **Q X C V** build, **G** material, **R** reload, **1–5** slots. Out of health: a glider back in.
      - Rivals and bots are worked out on each player's own device; people (and their cars) are on everyone's. In VR you can walk
        round all of it, but the games, races and fights themselves need a screen for now.
      - From the home page every game still opens on its own, as before.
    - Every capital has streets with kerbs, crossings, lamps and trees, a skyline, a boulevard wide enough to taxi a jet all the way in, and
      jet parking outside the game. Crossing a border shows whose country it is; borders have markers, highways have archways.
    - **A country can be a biome** (`worldMode`, `biomeStyle`): in *Your world* when you claim one, and switched for nothing in My Countries. It
      changes for everybody at once, without a reload.
      - *Capital City + Game Zone* (`capital`): as above. *Custom Biome Country* (`biome_country`): the whole country is one landscape, with its
        own hills, ground, plants, props, sky and weather: Volcanic, Cyber Neon, Frost Crystal, Golden Dunes, Emerald Wilds, Thunder Storm or Sky
        Islands (*Auto* picks one from the game's light and the flag). The border is soft; runways, highways and other countries stay as they are.
      - *Entire Biome IS the Game* (`full_biome_game`): cross the border and you're playing, until you cross back. No arena, no join screen, no city.
        **Block games and Sky Rush** (`lobby-country-wild.js`): the game's own blocks in the middle, and everywhere else courses made of them (seven
        kinds), skyways, stars, beams that show the way and checkpoints. **Thunder Battle** (`lobby-country-war.js`): a warzone with forts, villages,
        watchtowers, depots and twin towers, bots, chests and supply drops wherever you are; planes take off from pads, and **E** in the air is a
        parachute jump. **NeoNitro** (`lobby-country-nation.js`): a net of glowing roads from border to border with boosts and ramps, rivals out
        for a drive (pull up beside one: **E** challenges it), and circuits, sprints, cross-country races and duels from most crossings.
      - **Biome Sovereign** (75,000 tokens, free for admins): one of the six big biomes, 1,900 to 2,100 km wide, all of it. One ruler each.
      - The land is `G.setCountryBiomes(list)` in `lobby-avenue-gen.js` (the same on every computer and in the worker), what's on it `lobby-biomes.js`.
    - **Claim a Country**: 🏳️ in the lobby, in the map's header, at the sign on any free parcel, or on your own game's page.
    - The server decides ownership, prices and what's free (`GET /api/countries`, `GET /api/countries/games`, `POST /api/countries/claim`,
      `/:parcelId/update`, `/:parcelId/visit`, which also counts finishes; everyone in the lobby gets `country_update`). A payment leaves a
      receipt with the account until the country is saved too, so a crash in between gives the tokens back. Kept in
      `data/countries.json`.
  - **Five kinds of country** — Lobby Avenue Metropolis, the Sunspire Deserts (dunes, canyons), Frostcrest
    Alpine (peaks of about 5,000 m), the Emerald Highlands (redwoods) and the Golden Coastlines —
    joined by 19,000 km of real highways, with **Neoblox International** next to the plaza and eight
    outpost airfields.
  - **One ground** — `NeoAvenue.getSurfaceHeight(x, z, y)` is how high the world is, for feet, wheels, roads, pads and the
    camera (which stays 1.2 m or more above it on every frame, and above whatever coarser ground is still on screen). Floors, roofs,
    bridges and stairs are `AV.kit.deck`, walls are `AV.kit.solid`, and `AV.ray` finds the first of either along a line.
    Ranges of 800 to 4,000 m, foothills and river valleys stand on every horizon; trees are 8 to 18 m tall.
  - **The map** — **M** (🗺️ on a phone): the whole land, airfields, districts, everyone who's
    online and what they're flying; tap a spot for a waypoint, an airfield or a district to
    fast-travel, and **Fast Return to Lobby Avenue** from anywhere.
  - **The look** (`lobby-avenue-fx.js`) — an HDR picture with ACES colour and bloom, a sky worked
    out from how air scatters light (it turns black and starry as you climb), clouds you fly
    through, reflections of that sky, an ocean with Fresnel, foam and shallows, a city that lights
    up at night, and **weather**: Clear Sun, Golden Hour, Coastal Fog, Rainstorm (wet streets, puddles, lightning with the
    thunder after it) and Night — *Live* is the same for everyone, or pick your own (☀️).
    **✨ Ultra / High / Low** switches how much of it your device draws (remembered; phones start on Low, and the
    resolution adapts to keep it smooth). Browsers without WebGL2 get the islands below.
  - **Five planes** — walk up to one at any airfield and press **E**: NeoCruiser P-1 (a prop, 280 km/h),
    SkyLiner NB-200 (an airliner, Mach 0.85), AeroPulse X-9 (aerobatics and coloured smoke, Mach 1.8),
    ApexDart M-2 (Mach 2.4) and **HyperNova M-30**, which climbs past 20 km and does **Mach 30** at the edge of
    space — watch the hull temperature. **W/S** throttle · **arrows or mouse** steer · **A/D** yaw · **Shift** burner ·
    **B** brake (the M-30's retro-airbrake: Mach 30 to landing speed in about four seconds) · **V** Auto-Vector (flies to
    your waypoint, lines up with the runway and lands — mountain airfields lie in valleys so it can get in) · **C** camera · **G** smoke · **L** lights · **E** exit. Phones: stick, THR
    slider and buttons. AI planes come and go at the airport (not on Low).
  - **Three cars** — the 🚗 button or a car pad: VoltApex GT, SolCoast Spyder and TerraRidge 4×4 (goes anywhere).
    **WASD** drive · **Space** handbrake drift · **Shift** nitro · **C** camera · **L** lights · **H** horn ·
    **R** back on the road · **E** exit.
  - **Everyone sees everyone** — planes and cars go to all players in the lobby about 12 times a second and move
    smoothly between; the server (`vehicles.js`) holds each one to its own top speed and to the
    continent, and drops made-up ones.
  - The marina's boats, swimming, seagulls, dolphins, chat, voice, parties and the Storm are all still
    there. Leaving the lobby hands everything back: the worker, the sound, the graphics memory.
- **Lobby Avenue Ultimate's islands** (older browsers) — a golden-hour sky and a real ocean (rolling waves, sky
  reflections, sun glints, turquoise lagoons and surf at every beach). Avenue Island is the hub
  (plaza, NEOBLOX sign, Locker, NeoStudio, a boat pier and a seaplane pier) and **every game has
  its own island** with a glowing portal, its name, a picture of the game and a dock. A new UI:
  glassy bars, an **Islands** panel (pick a game → directions: a glowing path on the water, a
  light beam over the island, a compass with the distance, and a map you can tap), and three
  ways to get there: drive a **motor boat** (W/S speed, A/D steer, E get off, T auto-drive —
  it can drive itself to the island), catch a **seaplane** (a short flight that lands at the
  island's dock), or **swim**. Walk into an island's portal to play. Everyone arrives in the
  lobby through a portal; others see you swimming, boating and flying.
  **Realistic graphics:** clear water you can see the sand through in the shallows (it goes
  turquoise, then deep blue, with moving caustics on the sea floor and a drop-off to the deep),
  choppy ripples from every direction, sunlit clouds with dark undersides and a puffy storm cloud
  over Thunder Battle, swaying grass and wildflowers that bend away from your feet, paving stones
  on the plaza and paths, and camera effects — HDR glow, sun glare with lens ghosts, a film-like
  highlight roll-off and colour grade. Seagulls circle overhead, dolphins leap out at sea, and you
  hear surf on the beaches, wind on open water and gulls calling. **Splashes:** jump into the
  sea for a crown of spray and a sploosh; every swimming stroke splashes in time with your arms
  (kicks churn white water, wading kicks up drops); boats throw spray off the bow, white water
  off the hull and prop, sheets of it when they slam a wave or carve a turn, and leave a real
  V-shaped wake; seaplanes spray off their floats when they touch down; dolphins splash too —
  for everyone, other players' boats and swimming included. Settings → **Realistic Graphics** turns the camera effects and grass off for more speed.
- **Meteor Drop** — walking into a game's portal (an island portal in Lobby Avenue Ultimate, or
  a portal in the old lobby) blasts you up into the sky in a beam of light. The loading screen
  is deep space: your own avatar dives head-first toward a giant swirling portal in the game's
  colour (a blazing rim, a white-hot heart, streams of light spiralling in), glowing with its
  energy as it pulls you in — no fire in empty space — then you shoot through a tunnel of
  light. It shows the game's name and picture, the distance to the portal, your speed, the
  portal's pull, and a progress bar (tap / click / Space to skip). In the game a portal tears
  open in the sky, you burst out of it as a fireball (now there's air to burn) and slam into
  the spawn: a white flash, a shockwave, flying rubble, dust, a glowing scorched crater,
  the camera shakes, a boom — and you rise from a superhero landing (the obby timer starts
  then). Thunder Battle gets the space trip and then its battle bus. Not in VR (that has its
  own portal tunnel).
- **Experiences** — Neoblox Lobby (the Fortnite-style hub), Sky Rush (a checkpoint obby),
  Thunder Battle, and every world people publish. In-game: menu (Players / Settings /
  Help, Reset Character, Leave), chat with bubble chat, a player list with leaderstats,
  health, falling apart and respawning at your checkpoint, an orbit camera (right-drag,
  wheel zoom, Shift for shift-lock).
- **NeoStudio** — a game-studio editor: Toolbox, Explorer, Properties, Output; Select /
  Move / Rotate / Build / Delete; block, wedge, sphere and cylinder parts with any color
  and material; kill bricks, checkpoints, jump pads; day/sunset/night lighting; Play test
  with F5; Publish.
- **Scripting (JavaScript, Roblox-style)** — insert a Script into a part, into
  ServerScriptService, or into an on-screen button, and write JavaScript against the same
  API Roblox uses (see below). NeoStudio opens scripts as tabs with syntax highlighting,
  autocomplete, live error checking, an Examples menu and a Help sheet; errors show in
  Output (click one to jump to the line). In published games, F9 opens the Developer Console.
- **Pictures** — logged-in builders upload pictures ("My Pictures") and use them as a game's
  **cover** (shown on Home and the game page instead of the 3D snapshot), as **decals** on any
  side of a part (posters, signs, logos), or as on-screen **ImageLabels**. Scripts can use them
  too: `Instance.new("Decal")` with `Texture`/`Face`, `Instance.new("ImageLabel")` with `Image`.
  The browser shrinks each picture to 1024px and re-encodes it before upload (which also
  strips photo metadata like GPS location); the server only keeps real PNG/JPEG/WebP/GIF data
  (2 MB max, 150 per account) and serves them at `/img/<id>` as plain images. The uploader can
  delete a picture; so can an admin (`DELETE /api/images/<id>` with an `X-Admin-Password`
  header) if something inappropriate gets uploaded.

- **Game saves, paid items and avatar animations** — games can save each player's progress to
  their account (`DataStoreService`), creators can sell game passes and developer products for
  tokens, earning 70% of each sale (`MarketplaceService`, NeoStudio ▸ Test ▸ 🛒 Paid Items), and
  scripts can animate avatars with ready-made or their own keyframe animations that everyone
  sees (`Animator.LoadAnimation`). See below.
- **VR** — play games and walk the lobby in VR in the Meta Quest browser (🥽 VR button): thumbstick
  walking, snap turning, first or third person, laser pointers, a wrist menu, chat with a floating
  keyboard and quick messages, hand tracking (pinch, teleport, palm menu), real Quest
  controllers in Neoblox's colours while you use a menu, a blocky VR Home room with the games all
  around you, and a tunnel-of-blocks portal when you join a game. See below.

- **UAE Flag Day** — every November 3 (UAE time) Home wears the flag's colours with a waving flag
  banner, and goes back to normal by itself the next day. Players can **Keep it after today** or go
  **Back to normal** any time (the banner, or the 🇦🇪 switch in the sidebar) — remembered on
  their device (`public/rbx/flagday.js/css`). The lobby and games aren't changed.

Run the server checks with `npm test`.

## Scripting

Scripts are JavaScript, shaped like Roblox Lua:

```js
// a kill brick — a Script inside a part
const part = script.Parent;

part.Touched.Connect((hit) => {
  const humanoid = hit.Parent.FindFirstChild("Humanoid");
  if (humanoid) humanoid.Health = 0;
});
```

| Roblox Lua | Neoblox JavaScript |
| --- | --- |
| `part.Touched:Connect(function(hit) … end)` | `part.Touched.Connect((hit) => { … })` |
| `wait(1)` | `await wait(1)` |
| `Vector3.new(0, 5, 0)` | `new Vector3(0, 5, 0)` (or `Vector3.new(…)`) |
| `part:Destroy()` | `part.Destroy()` |

What's there: `game`, `workspace`, `script`, `Instance.new` (Part, Model, Folder,
Int/Number/String/BoolValue, ClickDetector, PointLight, Sound, TextLabel/TextButton,
BindableEvent, RemoteEvent…), parts (Position, Size, Orientation, CFrame, Color, Material,
Transparency, CanCollide, Anchored, Shape, Touched/TouchEnded), `Players` (LocalPlayer,
PlayerAdded, GetPlayerFromCharacter, Character, Humanoid with Health/WalkSpeed/JumpPower,
leaderstats on the leaderboard), `TweenService`, `RunService` (Heartbeat), `Debris`,
`Lighting.ClockTime`, `UserInputService`, `StarterGui:SetCore("SendNotification")`,
`workspace.Raycast`, `wait` / `task.*`, `Vector3`, `Color3`, `CFrame`, `UDim2`, `TweenInfo`,
`BrickColor`, `Enum`. Neoblox extras: `part.Gameplay = "KillBrick" | "Checkpoint" | "JumpPad"`
and `player.GiveXP(n)`.

**Game saves (DataStoreService)** — games can remember each player's progress (coins, levels,
items) for next time, like Roblox:

```js
const store = game.GetService("DataStoreService").GetDataStore("PlayerData");

game.Players.PlayerAdded.Connect(async (player) => {
  const key = "Player_" + player.UserId;
  const saved = (await store.GetAsync(key)) || { Coins: 0 };
  // … later, whenever it changes:
  store.SetAsync(key, { Coins: saved.Coins + 1 });
});
```

`GetAsync`, `SetAsync`, `UpdateAsync(key, (old) => new)`, `IncrementAsync(key, n)`,
`RemoveAsync`, plus `Players.PlayerRemoving` and `game.BindToClose` when a player leaves.
Values can be numbers, text, true/false, lists and tables (up to 50 KB per player per game).
Logged in, a player's save is kept on their account (`/api/saves/<game id>`, stored in
`data/saves/u<account id>/<game id>.json`) and follows them to every device; logged out, it
stays in that browser. Changes are written a couple of seconds after a script makes them and
right away when the player leaves, with a copy kept in the browser in case the tab closes or
the internet drops first. Scripts run on each player's own device, so each device saves only
its own player: a key with *another* player's UserId in it is skipped there. That also means a
player could edit their own save with browser tools, so don't use saves for anything that
must be cheat-proof. NeoStudio playtests save in the browser only, apart from the real game
(Test ▸ Clear Saves resets them). The Examples menu has "Save coins" and "Visit counter".

**Paid items (MarketplaceService)** — a game's creator can sell **game passes** (bought once,
kept forever: VIP, a special tool) and **developer products** (bought again and again: 100
coins, a revive) for tokens. In NeoStudio: publish the game while logged in, then **Test ▸ 🛒
Paid Items** to make items (name, description, price 1–10,000 tokens, picture), copy their
ids, take them off sale, and see sales and earnings; "Add a script for it" inserts a ready-made
script with the id filled in. Scripts use the Roblox API:

```js
const MarketplaceService = game.GetService("MarketplaceService");
if (await MarketplaceService.UserOwnsGamePassAsync(player.UserId, 12)) { /* give the perk */ }
MarketplaceService.PromptGamePassPurchase(player, 12);   // or PromptProductPurchase
MarketplaceService.PromptGamePassPurchaseFinished.Connect((player, id, bought) => { … });
MarketplaceService.ProcessReceipt = (receipt) => {        // every developer product purchase
  // …give it…
  return Enum.ProductPurchaseDecision.PurchaseGranted;      // anything else: delivered again next visit
};
```

Buying always happens in Neoblox's own buy window, which scripts can open but never press
(its Buy button only works after a short moment, so a window popping up under a click isn't
bought by accident). The server (`market.js`, saved in `data/market.json`) sets the prices,
takes the tokens and keeps track of what each player owns; if the creator changed the price
since the window opened, nothing is charged. The creator earns **70%** of each sale — the
other 30% just disappears, which slows down farming tokens with extra accounts. Creators get
their own items free, and `UNLIMITED_TOKENS` accounts buy for free but earn the creator
nothing (otherwise they could print real tokens). Items nobody has bought can be deleted;
after that they can only go off sale, and buyers keep them. A player can have at most 5
developer product purchases a game hasn't handed out yet. A game's passes also show on its
page on Home. Playtest purchases in NeoStudio are pretend (nothing charged or kept). As with
saves, scripts run on the player's own device, so a player could unlock a perk for themselves
with browser tools — but nobody can spend someone else's tokens or get items without paying.

**Avatar animations (Animation / Animator / AnimationTrack)** — games can animate the
player's character, Roblox-style:

```js
const anim = Instance.new("Animation");
anim.AnimationId = "wave";                       // a ready-made one…
const track = character.Humanoid.Animator.LoadAnimation(anim);
track.Play();                                    // Play(fadeTime, weight, speed), Stop(fadeTime)

anim.Keyframes = [                               // …or your own (a Neoblox extra)
  { Time: 0 },
  { Time: 0.4, RightArm: new Vector3(170, 0, 20), Lift: 0.5, EasingStyle: Enum.EasingStyle.Sine },
  { Time: 0.8, Body: new Vector3(0, 360, 0), Name: "Spun" },
];
```

Ready-made: wave, point, cheer, clap, dance, dance2, dance3, sit, bow, salute, nod, shake,
shrug, laugh, kick, punch, spin, flip, jumpingjacks, zombie. Own animations move `Head`,
`Torso` (bends at the hips), `Body` (the whole character), `LeftArm`, `RightArm`, `LeftLeg`,
`RightLeg` by angles in degrees — arms/legs: X swings forward (90 = straight ahead, 180 = up), Z
out to the side; Head/Torso/Body: X forward, Y turns left, Z tilts right — plus `Lift` in studs,
up to 200 keyframes and 60 seconds. Tracks have `Looped`, `Priority` (Core/Idle give way while
walking; Movement and Action play over it — arms-only animations like "zombie" keep the legs
walking), `Speed`/`AdjustSpeed`, `AdjustWeight`, `TimePosition`, `Length`, `IsPlaying`, and
`Stopped`, `Ended`, `DidLoop`, `KeyframeReached` and `GetMarkerReachedSignal(name)` for named
keyframes. Each device animates its own player and sends it (`anim` over the WebSocket — checked,
size-capped and rate-limited by the server, and again by every receiver), so everyone in the
game sees it, including people who join later. The pose is drawn by `public/rbx/animate.js` on
top of walking and emotes, on the classic avatar and on glTF skins (skins can't bend at the
hips, so `Torso` doesn't show on them).

**VR (Meta Quest browser)** — on a headset whose browser supports WebXR (the Meta Quest browser
does), games and the lobby show a **🥽 VR** button; tap it and the headset becomes the camera
(`public/rbx/vr.js`). Left thumbstick walks (where you look is forward; half-way is slower),
right thumbstick turns (30° snap turns, or smooth turning from the wrist menu), **A** jumps,
**B** switches between first person (you see through your avatar's eyes, blocky hands follow your
controllers, walking around your room moves your avatar but walls stop it) and third person (the
view floats behind your avatar), **X** shows/hides the wrist menu on your left hand (health,
leaderboard, jump/turn buttons, 💬 Chat, view, turning, Recenter, Leave game, Exit VR). Your eye height is measured when VR
starts (and on Recenter) so the avatar's eyes are where yours are, standing or sitting. Anything
a game shows on the screen floats in a panel in front of you — its labels, buttons and pictures,
notifications, and Neoblox's buy window — and the triggers are laser pointers for those buttons
and for ClickDetector parts. Scripts get `UserInputService.VREnabled` and the controller buttons
as `Enum.KeyCode.ButtonA/B/X/Y`, `ButtonL1/R1` (grips), `ButtonL2/R2` (triggers). In VR there are
no shadows and the edges are drawn with less detail (foveation) to keep the frame rate up. Thunder
Battle has its own VR (`tb-vr.js`): this one ends when you go there, and its lobby has **🥽 PLAY IN VR**.
NeoStudio and the menus stay on the screen.

*VR Home room:* Home has a 🥽 VR button too. In the headset, Home is a place: you stand on a
floating island of grass blocks in the sky with block clouds and colourful blocks drifting around,
and the games float all the way around you in a circle — each on a big screen framed with blocks,
showing its picture, name and creator (9 at a time, plus a "More games ▶" screen). Point at one
(it lights up and comes closer) and click — trigger, pinch or poke. *Portal:* joining a game in VR
(from the Home room, or walking into a lobby portal) builds a tunnel of blocks in the logo's
colours around you, with the game's picture and name ahead; you zoom through while the game
loads behind it, then the blocks break apart and you're in. **Leave game** in VR goes back to the
Home room through a portal — you stay in the headset (✖ Exit VR leaves VR). The flat screen
loads games like before.

*Chat in VR:* 💬 Chat opens a panel just below your eyes with the latest messages, what you're
typing, quick messages (Hi! · GG · Follow me! · Yes · No · Thanks! — one press sends) and a
keyboard you point and click at or poke with a finger. It sends like the chat box (game scripts
hear it as `player.Chatted`; in the lobby it goes to Everyone, or your party). While it's closed,
new messages float up in front of you. *Hand tracking:* put the controllers down and your hands
show up as blocky hands with fingers. Pinch (thumb + pointer finger) clicks whatever you point at;
point at the floor, hold the pinch and let go to teleport there (a cyan ring shows where — red
means you can't stand there); poke buttons and keys with a finger; turn your left palm toward your
face for the hand menu (jump, turn, chat and the wrist menu's buttons). *Controllers* look like
blocky hands, and turn into real Quest controllers — Quest 3/3S, Quest Pro or Quest 2, painted in
the logo's cyan/purple with lime buttons, and their buttons and sticks move — while you point at a
menu or have the chat or the buy window open (models: `public/vendor/xr-controllers`, from the
MIT-licensed WebXR Input Profiles, textures removed).

How it runs: scripts run on each player's own device while they're in a game (or in a
NeoStudio playtest). They never run in the page itself — `public/rbx/neoscript.js` runs
them inside QuickJS, a separate JavaScript engine compiled to WebAssembly
(`public/vendor/quickjs`, MIT), so a script has no `window`, DOM, network, cookies or
storage — only the game API in `public/rbx/neoscript-runtime.js`, and every call from it
into the game is checked and clamped. A CPU deadline stops endless loops ("Script
timeout"), and there are caps on memory, new parts, lights, on-screen labels, sounds and
notifications. Worlds made with the old one-line commands (`say "hi"`, `color #ff0000`…)
are converted to JavaScript automatically when they load.

This is what makes Neoblox *actually* online: a small Node.js server that the game
connects to automatically once you deploy it. It gives you:

- **Real multiplayer** — everyone who opens your domain sees each other, in the lobby
  and inside any world, not just people viewing the same claude.ai tab.
- **Party system** (see *Parties* above) — create a party, share the 6-letter code (or invite from the
  player list), see who's in it.
- **Chat that persists across the site** — a "Party & chat" bubble in the bottom-right
  corner, on every screen (name entry, lobby, a course, NeoStudio) — not just inside
  the 3D view. Party-only or site-wide ("Global") tabs. Every message also flashes briefly
  near the top of the screen as a fading live feed, so you catch what's being said even
  with the chat panel closed.
- **Voice chat** — a mic button in the party panel opens a peer-to-peer voice call
  between everyone in your party (WebRTC), no phone numbers or third-party app needed.
  Whenever someone's mic actually picks up speech, a small 🎙️ icon lights up over their
  head in the 3D world (for both party voice and the global voice room), so you can tell
  who's talking at a glance.
- **Global voice room** — a separate, site-wide voice channel (🌐 in the party panel) that
  anyone online can join, independent of parties. Capped at 12 people at once (mesh WebRTC —
  every extra person adds a connection to everyone else already in, so this keeps it sane).
- **Lobby music** — a 🎵 button next to the party dock lets you upload your own audio file
  and play it as personal background music while you're in the lobby. Plays only for you
  (nothing is sent to the server or other players), pauses automatically when you head into
  a world/battle, and resumes when you're back.
- **World publishing** — "Publish to Neoblox" in NeoStudio saves to this server (a
  `data/worlds.json` file) instead of needing claude.ai at all.
- **Touch controls on phone/tablet** — a virtual joystick (bottom-left) drives movement, a
  jump button (bottom-right) handles jumping, and dragging anywhere else on the scene looks
  around — the touch equivalent of mouse-look. These only appear once you're actually inside
  a world or NeoStudio (not in the lobby hub, to leave room for the world-select card), and
  only on touch devices — desktop mouse/keyboard is untouched.
- **PWA install on iPhone/iPad** — the site detects iOS/iPadOS itself and shows its own
  "Add to Home Screen" instructions overlay (Safari has no install-prompt API, so this is a
  custom in-page card, not the browser's UI). Until it's installed, the page stays a normal,
  network-light tab. Once it's opened from the actual Home Screen icon (standalone mode), a
  service worker (`public/sw.js`) precaches the full game — three.js, icons, everything —
  into real on-device storage, so from that point on it behaves like a proper offline-capable
  app instead of just a bookmark. Nothing extra to configure — this all just works once the
  server is deployed.

The game client (`public/index.html`) already knows how to find this server: it looks
for a WebSocket at `wss://yourdomain.com/ws` (same domain, automatically — no config).
If it can't connect (e.g. viewed on claude.ai, or before you've deployed this), it just
falls back to solo/offline mode. Nothing breaks either way.

## What you need

Any place that can run a **persistent Node.js process** and keep a **WebSocket
connection open**. That rules out old-school shared/cPanel hosting (it only serves
static files/PHP) — but covers almost everything else:

- A VPS (DigitalOcean, Linode, Hetzner, a cheap AWS/GCP box, etc.) — full control, cheap.
- A PaaS (Railway, Render, Fly.io, Heroku-style) — push your code, it just runs.

If what you already have is shared/static hosting only, the easiest fix is: keep your
static hosting for anything else you use it for, and run **this folder** on a small
free/cheap VPS or PaaS instance, then point a subdomain (e.g. `play.yourdomain.com`)
at it. Either way you end up with one URL that serves the whole game.

## Option A — a VPS (DigitalOcean/Linode/Hetzner/etc., full SSH access)

1. **Get Node onto the server** (Ubuntu example):
   ```
   curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
   sudo apt-get install -y nodejs
   ```
2. **Upload this folder** (`neoblox-server/`) to the server, e.g. with `scp` or `git`:
   ```
   scp -r neoblox-server you@your-server-ip:/home/you/neoblox-server
   ```
3. **Install & run it**:
   ```
   cd /home/you/neoblox-server
   npm install
   npm start
   ```
   You should see `Neoblox server listening on :8080`. Ctrl-C stops it — for a real
   deployment you want it to survive reboots and reconnects, so use PM2:
   ```
   sudo npm install -g pm2
   pm2 start server.js --name neoblox
   pm2 save
   pm2 startup   # follow the one printed command to enable on-boot start
   ```
4. **Put it behind Nginx with a real domain + HTTPS** (needed for `wss://` and for
   iPhone's "Add to Home Screen" to work). Point your domain's DNS `A` record at the
   server's IP first, then:
   ```
   sudo apt-get install -y nginx certbot python3-certbot-nginx
   ```
   Create `/etc/nginx/sites-available/neoblox`:
   ```
   server {
     listen 80;
     server_name yourdomain.com;
     location / {
       proxy_pass http://127.0.0.1:8080;
       proxy_http_version 1.1;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection "upgrade";
       proxy_set_header Host $host;
       proxy_set_header X-Real-IP $remote_addr;
     }
   }
   ```
   Then:
   ```
   sudo ln -s /etc/nginx/sites-available/neoblox /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d yourdomain.com   # free SSL cert, auto-configures https + wss
   ```
   That's it — `https://yourdomain.com` now serves the live game.

## Option B — a PaaS (Railway, Render, Fly.io, etc.)

These all work the same basic way: connect the repo/folder, they detect
`package.json`, run `npm install && npm start`, and give you a public HTTPS URL with
WebSockets already working (no Nginx/certbot needed). Steps are almost identical
across providers:

1. Push this `neoblox-server/` folder to its own Git repo (or use the provider's CLI
   to deploy a folder directly, if it offers that).
2. Create a new "Web Service" and point it at that repo.
3. Leave build command as `npm install` and start command as `npm start` (most
   providers auto-detect this from `package.json`).
4. Once it's live, add your custom domain in the provider's dashboard and follow
   their instructions for the DNS record (usually a `CNAME`).

Cost note: most of these have a free or few-dollars-a-month tier, which is plenty for
a game like this with a handful of concurrent players.

## Option C — Neoblox Pocket (no server at all, for one player)

`pocket/` packs the whole game into plain files that run on the phone itself: the real
`server.js` runs inside the page (in a Web Worker), so there's no hosting, no computer
and no bill. It's for playing on your own.

```bash
cd pocket && npm install && node build.js     # makes pocket/dist
```

`pocket/dist` is a normal static site (open it over `https://` or `http://localhost`, not
as a file). Whoever opens it picks a name and gets their own private world: they're the
admin with unlimited tokens, and everything they make is saved in that browser. When the
page is a claude.ai artifact with the `db` capability, a copy also follows their account.

What's missing on purpose: other players, voice chat, the camera and VR. The game files
themselves aren't changed, so after editing the game just run `node build.js` again.

## The Backup Edition (Cloudflare)

A second Neoblox at **https://nblx.backup.mparadiseplatrforms.com**, on Cloudflare instead of Railway, for when the main
one is away. It's the same page and the *same server* (`server.js`, packed by `worker/build.js`), so it can do all the main one can:

| | |
| --- | --- |
| the page and its files | Cloudflare's static assets, close to the player |
| `/api`, `/img`, `/ws`, `/healthz` | `LobbyHubDO`: one Durable Object with everybody in it — the lobby, parties, Thunder Battle's matches, Battlegrounds. Its files are in its own SQLite (`worker/disk.js`) |
| D1 (`DB`) | a second copy of all that (`kv_state`, and `blobs` for pictures and models), written a minute after a change at most, and read back if the object ever starts with nothing |

One object, not one for each match: on Cloudflare's free plan you get 13,000 GB-s a day, and one object that's awake all day
uses 11,059 of them, so a second one could stop the game in the evening. The other free limit is 100,000 requests a day
(20 live messages count as one): about 50 hours of play a day, everybody together. The $5 plan lifts both.

The first time, on a computer with Node 20 or newer (in this folder):

```bash
npm install && npm run backup:setup
alias wr=worker/node_modules/.bin/wrangler
wr login                          # opens Cloudflare in your browser
wr secret put ADMIN_PASSWORD      # 10 characters or more. "Create a new Worker?" → yes
wr secret put ADMIN_USERS         # your username(s), the same as on Railway
npm run backup:deploy             # makes the database, the DNS record and the certificate too
npm run backup:sync -- --from-url https://neoblox.mparadiseplatrforms.com
```

(The secrets go first, so that nobody can sign up with your name while it's still empty. If it asks for a workers.dev
name, any name will do. The certificate can take a few minutes.) After that, `npm run backup:deploy` puts a new version live
and `npm run backup:sync -- …` brings the data up to date; `--source ./data` takes it from a data folder and `--file` from a saved backup.

**Backup & Sync** (Admin panel, on both): *Download Full Backup* saves everything in one file on your device, *Import Backup
Snapshot* puts such a file in. Accounts and countries in the file replace the same ones there; games and saved games keep
whichever is newest; whatever is only there stays. The server keeps what it had before in `data/before-import.json`. The Backup Edition numbers
new accounts and games from a billion up, so what people make on both sides can always be put together again: when the main server is back,
download from the backup and import on the main one. Two *different* accounts with the same name: the older keeps it. The file has everybody's
(scrambled) passwords in it, so keep it to yourself. People log in with the same name and password on both.

The orange-and-blue **BACKUP EDITION** badge (`public/rbx/edition.js`) shows only there: on the start screen, in the top bar and in the pause menu.
`NEOBLOX_EDITION=backup` is what makes a server the backup; without it nothing of this shows.

## Custom domain, either way

Once the server is reachable at your domain over HTTPS, that domain *is* the game —
share that link with anyone; the game plus all its assets (three.js, icons, etc.)
serve straight from `public/`. Mobile Safari on iPhone/iPad works the same as
desktop, and **Share → Add to Home Screen** installs it with a proper app icon and
no address bar.

## A note on voice chat reliability

Voice chat and NeoConnect calls use WebRTC with a free public STUN server, which works for
most networks. It does **not** include a TURN relay (that typically needs a paid service
like Twilio's or a self-hosted `coturn`), so a call can fail to connect for players on strict
corporate/school networks or behind certain routers ("Couldn't connect — try again"). If that
becomes a real problem, get a TURN provider and set **`TURN_URL`** (one or more `turn:` /
`turns:` URLs, comma-separated), **`TURN_USERNAME`** and **`TURN_CREDENTIAL`** on your host —
NeoConnect calls pick them up from `/api/ice` automatically.

## Security

The game runs in players' browsers, so the server never trusts them. Everything that matters —
accounts, tokens, purchases, Thunder+ rewards, bans, admin — is decided on the server, and
everything a player sends is checked, size-capped and rate-limited (`security.js`).

- **Accounts:** passwords hashed with scrypt; at least 8 characters, not a common one, not
  containing the username; reserved names (admin, neoblox, staff…) can't be registered. 8 wrong
  passwords lock an account for 15 minutes (from anywhere); 100 login tries per 10 minutes and 20
  new accounts per hour per address. Logins take the same time whether or not the username
  exists. Sessions are 256-bit random tokens (only a SHA-256 of each is kept), end after 30 days unused (15 per account at most),
  and logging out ends them on the server too.
- **Admin:** the admin password is never stored on the device; 8 wrong guesses from one address
  lock it for an hour (over the WebSocket and HTTP alike). Admin accounts (`ADMIN_USERS`) need no
  password. Every ban, unban and kick is logged.
- **Names and text:** guests can't use an account's name (they become "Guest name") or call
  themselves Admin/Neoblox/staff; invisible characters, text-direction tricks and `<>` are
  stripped from names; avatar colours must be real colours (nothing hidden in them); chat is
  limited to 6 messages per 5 seconds (spammers are muted for 30 s) and the same message can't be
  repeated over and over.
- **Published games:** only the parts a game is made of are kept (sizes capped, markup stripped);
  a game published from an account can only be changed by that account, and one published as a
  guest only from the device that published it (a secret edit key kept there). 20 publishes an hour.
- **The live server:** messages up to 256 KB, 150 a second per connection (a flood gets cut off),
  50 connections per address, connections only from this site's own pages.
- **Thunder Battle online anti-cheat:** you can only move yourself, report your own elimination,
  and hit as yourself (the host: as its bots); no hit over 340 damage or more than ~700 damage a
  second; only real items can be dropped; builds, grabs and damage to builds are rate-limited.
  The server drops anything impossible, and every player's own screen double-checks hits on them
  (is the shooter really in the match, alive, within 700 m?). After 25 blocked actions the
  anti-cheat files a report for admins. Thunder+ wins pay only after 3 minutes of match.
- **Headers:** a Content-Security-Policy (scripts and connections only from this site), no
  framing by other sites, no MIME sniffing, HSTS on HTTPS, a Permissions-Policy (the mic, camera
  and VR for this site only); errors never show stack traces.
- **Security log:** `data/security.log` (and the admin panel's 🛡️ Security tab): wrong passwords,
  floods, blocked cheats, admin actions. Addresses are never kept — only a short tag.

What can't be stopped: anything that happens only on a player's own device (their own solo
match, their own save data in a game, what their screen shows them). That's true of every
browser game — so nothing that matters is decided there.

## Admin password

There is no built-in admin password (the code is public, so one would be public too). Admin —
kicking people, taking down pictures and UGC, running the Storm event — only exists once you set **`ADMIN_PASSWORD`** (10+
characters) as an environment variable on your host (Railway → your service → Variables).
Without it, nobody can become admin. Change it any time you think it may have leaked.

**Moderation (admins):**
- **Fly** — `/fly` (or Esc → Admin → Fly in a game): fly anywhere in games and the lobby, through
  walls too — Space up, Shift down. In Thunder Battle it's in the admin tools (P), Solo matches only.
- **Reports** — anyone can report a player: Esc → Players → 🚩 Report in a game, or `/report name`
  anywhere. They pick what for (cheating, bullying, bad language, an inappropriate name or avatar,
  scamming, something else) and add a few words; the report keeps the last things that player
  said in chat, so admins can see for themselves. Admins get a 📣 notice for each new report and
  review them in the admin panel (`/reports`, or Esc → Admin): ban (1 day to for good), kick if
  they're here, mark handled, or dismiss. Reports are kept in `data/reports.json` (`moderation.js`).
  One report per player per 20 seconds, and no piling up reports on the same person.
- **Bans** — `/ban name [days | forever] [why]`, the Ban button on a report, or Esc → Players → 🔨
  Ban (asks twice). A banned account is logged out on the spot (it sees why, who did it and when it
  ends), can't log in until the ban ends, and every session it had stops working. Bans are
  announced in chat, like kicks. `/bans` lists them, `/unban name` lifts one. Admin accounts can't
  be banned. Guests have no account to ban — kick them.

**Admin accounts:** set **`ADMIN_USERS`** to a comma-separated list of usernames (Railway →
Variables) and logging in to one of those accounts makes you admin straight away — no password.
If `ADMIN_USERS` isn't set, the `UNLIMITED_TOKENS` accounts are the admins. In Thunder Battle an
admin gets **admin tools** (P, the 🛡️ ADMIN chip, or the pause menu): any weapon at any rarity,
heal + shield, items, 999 materials, max ammo, god mode, infinite ammo, skip a storm phase, an
Ultimate Royale pass, teleport to any country, and *Win now*. They only work in **Solo** matches
(online stays fair), and a match where they were used doesn't pay Thunder+ tokens.

## Data

Everything the server keeps lives in `data/` (created automatically): published worlds
(`worlds.json`), accounts with tokens, quests and Avatar Shop items (`users.json`),
uploaded avatars (`avatars/`), uploaded pictures (`images/` + `images.json`), players' game
saves (`saves/`), paid items with who owns what (`market.json`), UGC items (`ugc.json` +
`ugc/`), NeoConnect chats between accounts and who blocked whom (`neoconnect.json`), the
Storm event (`lobby_event.json`), Thunder Battle's Ultimate Royale event (`tb_event.json`) and game stats — visits and
thumbs up/down (`gamestats.json`), and who's logged in (`sessions.json`: only a fingerprint of each
login, never the login itself), so a redeploy doesn't log everyone out. Files are saved all-or-nothing
(`store.js`): a crash in the middle of a save leaves the old one. Put `data/`
on a persistent volume (a Railway Volume) or it resets on every redeploy.

## Files

- `server.js` — the whole server: static file serving, the WebSocket realtime layer
  (presence, party, chat, voice signaling), and the REST endpoints (`/api/worlds`,
  `/api/images`, `/api/saves`…).
- `public/` — the game client itself (same file the Electron app and claude.ai
  artifact use), plus `manifest.json` and app icons for PWA install.
- `public/battle-assets/` — 3D model assets used by Thunder Battle.
- `public/rbx/` — the home page (`home.js/css`), the in-game UI + camera (`hud.js/css`),
  NeoStudio's editor (`studio.js/css`), its script editor (`codeeditor.js/css`) and the
  scripting runtime (`neoscript.js` + `neoscript-runtime.js`), the picture picker
  (`pictures.js/css`), paid items — the buy window and 🛒 Paid Items (`market.js/css`) — and
  the avatar animation player (`animate.js`), animation packs (`animpacks.js`), UGC and the
  avatar upload window with the joint setup (`ugc.js/css`), Lobby Avenue Ultimate — the world
  (`ultimate-world.js`), its camera effects, seagulls, dolphins and ocean sounds
  (`ultimate-fx.js`) and the Storm event, boats, flights, directions and its UI
  (`ultimate.js/css`), the continent under it — the land itself (`lobby-avenue-gen.js`), the worker that
  builds it (`lobby-avenue-worker.js`), its graphics (`lobby-avenue-fx.js`), the city, airports, map and
  travel (`lobby-avenue.js/css`), the planes (`lobby-planes.js`) and the cars (`lobby-cars.js`) — the Meteor Drop into games (`meteor.js/css`), the party window and invite cards (`party.js/css`), NeoConnect chats and
  calls (`connect.js/css`), NeoNitro — the game (`race.js/css`) and its circuit, city and
  picture effects (`race-world.js`) — Thunder Battle: the game (`tb.js/css`; online matches are
  run by `tbmatch.js` on the server), the island
  (`tb-world.js`), the Ultimate island's realistic look and the meteors (`tb-real.js`), the
  winner's cutscene (`tb-cine.js`), building + physics (`tb-build.js`), weapons and loot (`tb-items.js`) and the
  bots (`tb-bots.js`), the lobby and your XP/quests (`tb-lobby.js`), the Ultimate Royale live event (`tb-event.js`), the iPhone Duo event (`tb-duo.js`), VR (`tb-vr.js`, reloading by hand `tb-vr-reload.js`) — the start screen (`start.js/css`) and VR for the Meta Quest browser
  (`vr.js`).
- `public/race/cars/` — the NeoNitro cars (`.glb`, compressed with meshopt; the decoder is
  `public/vendor/meshopt_decoder.js`) and `public/race/thumb.jpg`.
- `tools/race-cars/` — the script that turned the downloaded car models into those files:
  it finds the four wheels and cuts them out so they spin and steer, turns the car to face
  forward on the road at its real size, and shrinks it to a few MB (`npm install` there, then
  `node prep.mjs <car>`; settings per car in `cars.json`). Not used by the server.
- `public/vendor/quickjs/` — the QuickJS engine (WebAssembly) that runs scripts.
- `public/vendor/xr-controllers/` — the Meta Quest controller models VR shows while you use a menu.
- `accounts.js` — accounts, tokens, quests and the Avatar Shop catalog.
- `market.js` — paid items in games (game passes, developer products, receipts, earnings).
- `ugc.js` — UGC items: uploads (with the `.glb` check), the shop list, buying, creator
  controls and admin take-downs.
- `neoconnect.js` — NeoConnect on the server: direct messages (saved for accounts, waiting
  for people who are offline), read receipts, typing, blocking, and calls — ringing every tab
  the other person has open, relaying the WebRTC offer/answer/ICE only between the two people
  in the call, and logging calls into the chat.
- `countries.js` — countries on the continent. `store.js` — saving JSON files all-or-nothing. `vehicles.js` — Lobby Avenue's planes and cars, as the
  server checks them.
- `edition.js`, `snapshot.js` — which Neoblox this is, and everything in one file, out and in. `headers.js` — the security headers.
- `worker/`, `wrangler.jsonc`, `tools/migrate-to-cloudflare.js` — the Backup Edition on Cloudflare.
- `test/` — `npm test`: the server (`api.test.js`), the continent (`avenue.test.js`: one land, dry
  and gentle roads, level runways), the Battlegrounds war (`war.test.js`) and the Backup Edition (`cloudflare.test.js`: in Cloudflare's
  own runtime on your computer, after `npm run backup:setup`).

## Credits

The NeoNitro car models are third-party 3D models (downloaded from Sketchfab). Check each
model's licence on its page and credit its author here if it asks for attribution (most
Sketchfab models are CC BY). The car names are their makers' trademarks.


- `public/vendor/quickjs/` is QuickJS (© Fabrice Bellard and Charlie Gordon) built for the
  web by quickjs-emscripten (© Jake Teton-Landis), both MIT-licensed — see its `LICENSE`.
- `public/battle-assets/thunderbot.glb` is "RobotExpressive" by Tomás Laulhé
  (assets by Quaternius), CC0-licensed (public domain), sourced via the three.js
  project's example assets (github.com/mrdoob/three.js). Used as Thunder Battle's
  player character model.
- `public/vendor/xr-controllers/` are the Meta Quest controller models from the WebXR Input
  Profiles assets (© Amazon, MIT-licensed — see its `LICENSE.md`), with their textures removed.
- `public/vendor/GLTFLoader.js` and `public/vendor/GLTFExporter.js` are from three.js r128
  (© three.js authors, MIT-licensed).
