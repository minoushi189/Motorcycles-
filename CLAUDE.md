# Pulfrich Arcade (CamHack 2026, theme: Mismatch)

A side-view boat race that looks 3D through one dark grey filter. The eye behind the filter sees ~10-15 ms late, so
anything moving SIDEWAYS on screen is seen in two places by the two eyes, and the brain reads that as depth (the
Pulfrich effect). Faster sideways motion = more depth; the direction decides in front of or behind the screen; still
objects sit at the screen plane. How to run: README.md.

## The game (race-real/)
- A coxed eight (Cambridge: white hull, light-blue accents, pink near-side rowers = yours) holds still at the screen
  plane while the photo bank, water, leaves, lily pads and buoys stream past behind it at a constant speed (far
  waterline at CRUISE_DEPTH, through shared/depth.js).
- Boats: the team's 3D models (assets/models/eight.glb, rower.glb) drawn by boats3d.js with three.js in a see-through
  WebGL layer between the 2D river and a 2D foreground layer, using the 2D camera's exact projection. Rowers play the
  model's Stroke clip at each side's stroke phase, oars follow the hands and feather, hulls wobble a little. Without
  WebGL the drawn eight (eight.js) is the fallback.
- Rowing steers: you row the near side (one stroke per Space or phone-camera stroke), the far side rows itself at
  30 a minute (a dial). Row slower and the boat turns towards the camera, faster and it turns away (up to 30°). A faint dotted line on the water marks your
  line. The blades bump the near bank or the buoy line at the limits and the boat slows. A DRIFT current (?drift=)
  pulls the boat off its line.
- Race Oxford (dark blue, further out, a little slower than a clean Cambridge) over 250 m; your first stroke starts it.
  Touching Oxford (hulls and inner oars only) shoves it aside and slows you a little. A map (top right) shows both
  boats.
- A seagull flies the other way every ~18 s and pops out in front of the screen.
- Finish: points 0-100 for how straight you held your starting line (RMS from it), a map of your path, then the
  leaderboard: the shared online board (names + scores, Supabase) when shared/supabase-config.js is filled in;
  otherwise, or when it can't be reached, the laptop board saved by server.py (with an optional webcam photo).
- Commentary: commentary.js reads commentary.json (a TV commentator, British speechSynthesis voice, offline) on 25
  events (start, bank/buoy hits, crashing into Oxford, lead changes, catching up, halfway, final stretch, close
  finish, result...). One line at a time: priorities, per-event cool-downs, waits for the voice to go quiet. H shows
  the line being spoken as a subtitle.
- Files: main.js (race loop), camera.js (projection, distances), scenery.js (photo bank, water, buoys, floaters),
  eight.js (boat state, stroke phases, drawn fallback), boats3d.js (3D boats), gull.js, course.js (start/finish
  lines, your line, map), strokes.js (Space + phone-camera strokes, stroke rate, the phone's status for the start
  card), settings.js (S: settings panel with the phone's detector dials and the game's rowing dials; test strokes
  while open before the start), commentary.js + commentary.json, leaderboard.js (form + board), online-board.js (Supabase REST with plain
  fetch), leaderboard.sql (table, checks, permissions), server.py (static files + laptop board API).

## Other pages
- tracker/: the phone camera. MediaPipe Pose → tracker/rowing.js stroke detector → strokes, sent to the race through
  shared/stream.js (Supabase Realtime), so it works with the race on GitHub Pages or on the laptop. The phone opens
  SITE_URL/tracker/?room=<room> from the QR code on tracker/pair.html (on the race computer, which also shows the
  phone's status). The race's start card says when the phone is connected. tracker/settings.js: the detector's tuning
  dials (on the phone's Settings and the race's S panel; the newest change wins). node tracker/test_rowing.mjs tests
  the detector. Design: architecture.md.
- pendulum/: a ball swinging flat left-right looks like it swings in a circle through the lens (arrows: size/speed, H).
- race/: early prototype: three test boats at +4 / 0 / -4 cm and a player boat whose speed (Space) sets its depth.
  Publishes 'race' for reveal/.
- reveal/: second screen: left, what's on screen (flat); right, a top-down view of the perceived depths from the
  'race' message.
- calibrate/: placeholder page only (describes a bank-card size check and an eye-delay test; not built).
- pulfrich_canal/, pulfrich_towpath_v2/: offline Python renderers for the demo videos (not used by the site).
- cox/: cox/cox.js + cox/lines.json, a cox voice (overexcited Cambridge cox). No page uses it now: race-real has its
  own commentary.

## Hard rules
- Plain JavaScript ES modules + HTML Canvas 2D. No build step, no frameworks, no paid APIs, no runtime network.
  Exceptions, both through the team's free Supabase project: the online leaderboard (falls back to server.py when
  offline) and the phone camera's strokes (shared/stream.js).
- Exception: race-real/ (its 3D boats and rowers, race-real/boats3d.js) may use three.js r186, of which only the files
  it needs are vendored in vendor/three-r186/ (MIT). Nothing else imports it.
- Static files plus race-real/server.py (Python standard library only). Any library, model or image is saved in the
  repo (vendor/, tracker/models/, assets/) and credited in CREDITS.md.
- SMOOTH MOTION IS EVERYTHING: requestAnimationFrame, time-based motion via shared/loop.js, no per-frame allocations in
  hot paths, no heavy effects. Any dropped frame breaks the 3D. stats.slowFrames must stay at 0 in normal play. Never
  teleport an object mid-screen; wrap off-screen only. Pose detection runs on the phone, not the race laptop.
- Depth is ONLY produced through shared/depth.js (velocityForDepth / depthForVelocity). Never hand-tune pixel speeds.
- Sideways speed must change gradually (eased), otherwise depth jitters.
- Keyboard fallback always works (Space = one stroke).
- No text on the scene during the race (static text competes with the depth); HUD only on H.

## Shared modules (used by every page; ask before changing)
- shared/config.js: eyeDelayMs, viewDistCm, eyeGapCm, pxPerCm, filterEye; loadConfig/saveConfig (localStorage, try/catch).
- shared/depth.js: gap/velocity/depth conversions, cm↔px. In front: gap = e·z/(D−z); behind: gap = e·|z|/(D+|z|);
  speed = gap/delay. Filter on LEFT eye → leftward motion appears in front. rightwardInFrontSign(cfg), selfTest(cfg).
- shared/loop.js: startLoop(update(dt, t, stats)) with fps and slowFrames.
- shared/canvas.js: fullscreenCanvas() (DPR-aware, F = fullscreen).
- shared/channel.js: BroadcastChannel 'pulfrich' publish/subscribe between windows of the same browser.
- shared/supabase-config.js: SUPABASE {url, publishable key} (public by design) and SITE_URL (the GitHub Pages
  address). Used by the online leaderboard and shared/stream.js. Never put the secret key here.
- shared/stream.js: joinRoom(room, {role, onMessage}) → {send(msg), status}: Supabase Realtime Broadcast over a raw
  WebSocket; batches every 100 ms, 'hello' each second when idle, reconnects. getRoom(): this browser's room
  (localStorage), shared by the race and tracker/pair.html.
- shared/input.js: createRowingInput() → eased speed 0..1 from Space strokes (used by race/).

## Messages
BroadcastChannel 'pulfrich' (same browser):
- race-real → reveal: {type:'race', widthCm, objects:[{id, kind, xCm, zCm}] (player, boat-water, far-bank, oxford,
  gull), oxfordStatus, courseM, cambridgeM, oxfordM, playerZ, sceneryZ, boatDistM, yawDeg, bumps, drift, points,
  score} at 15 Hz. race/ sends the same type with only {widthCm, objects:[{id, xCm, zCm}]}.
- any page → all: {type:'config'} after saving config (pages reload it; race-real sends it when E switches the eye)

Supabase Realtime (shared/stream.js), channel 'rowing-<room>', broadcast event 'msgs' {role, m:[...]}:
- tracker (role 'phone') → race: {type:'stroke', power:0..1, rateSpm, t (phone clock, s), swing, need (torso
  lengths)}; {type:'miss', reason:'too-fast', swing}; heartbeat {type:'tracker', fps, seen, strokes,
  settings:{values, rev}} at 1 Hz.
- race → tracker: {type:'tracker-settings', values, rev} when the race's detector dials are newer than the phone's. 'hello' {role} once a second when a side has nothing to send (phone, race, race-monitor =
  tracker/pair.html).

server.py HTTP API (http://localhost:8000, this computer only):
- GET/POST /api/leaderboard: entries in leaderboard/leaderboard.csv, photos in leaderboard/photos/.

Online leaderboard (Supabase project in shared/supabase-config.js; table and grants in race-real/leaderboard.sql):
- POST {url}/rest/v1/leaderboard {name, score}; GET ...?order=score.desc,id.asc&limit=10; HEAD with
  Prefer: count=exact for ranks. Publishable key in the apikey header only (a legacy 'eyJ' anon key also as Bearer).
- The public key can only read and add (name, score); the database checks score 0-100 and name 1-30 characters.
