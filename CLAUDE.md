# Pulfrich Arcade (CamHack 2026, theme: Mismatch)

A side-view boat race that looks 3D through one dark grey filter. The eye behind the filter sees ~10-15 ms late, so
anything moving SIDEWAYS on screen is seen in two places by the two eyes, and the brain reads that as depth (the
Pulfrich effect). Faster sideways motion = more depth; the direction decides in front of or behind the screen; still
objects sit at the screen plane. How to run: README.md.

## The game (race-real/)
- A coxed eight (Cambridge: white hull, light-blue accents, pink near-side rowers = yours) holds still at the screen
  plane while the photo bank, water (ripples and short wave crests that swell and fade in place), leaves, lily pads
  and buoys stream past behind it at a constant speed (far waterline at CRUISE_DEPTH, through shared/depth.js).
  Every boat leaves a wake (eight.js): V-shaped crests from the bow (Kelvin angle) and a foamy trail behind the stern,
  laid on the water every 0.4 m the boat runs and drifting with it, so a turning boat leaves a curved wake.
- Boats: the team's 3D models (assets/models/eight.glb, rower.glb) drawn by boats3d.js with three.js in a see-through
  WebGL layer between the 2D river and a 2D foreground layer, using the 2D camera's exact projection. Rowers play the
  model's Stroke clip at each side's stroke phase, oars follow the hands and feather, hulls wobble a little. Without
  WebGL the drawn eight (eight.js) is the fallback.
- Physics: Cambridge's speed, heading and sideways position come from the boat physics engine (physics/: per-triangle
  hydrodynamics, rigid body, crew and oars; each blade catches, slips through the water and pushes on its pin, and
  the yaw comes from the torque of those forces), adapted in race-real/physics-boat.js. The hull is a generated
  17.6 m shell (also for object boats, which keep their own drawing and limits); roll is locked. Tunables in
  physics-boat.js TUNE (nearForce 1.5, farStrength 1.5 and farBlade 1.15: the far side (30/min) pulls a little more per stroke than yours, so rowing in time with it goes straight (broom mode keeps its calibrated far side strength: 1, 1), uRef 6.1 (in time at 30/min), yawTrim, rudder limit, driftPower, restitution 0.6 + friction 0.3 for hits on the bank or buoys, agility: yawGain 6 + turnAssist 0.6 for a quick, bigger turn, surgeGain 2.5 below cruise...); raceDebug.pb in ?debug. Oxford keeps a
  simple steady model.
- Rowing steers: you row the near side (each Space or phone-camera stroke is one stroke cycle; between strokes your
  rowers hold at frontstops), the far side rows itself at 30 a minute (a dial; the broom's own dial is 30 too), each stroke pulling a little harder than yours, so rowing in
  time with it goes straight. Row
  slower, lighter or late and the boat turns towards the camera; faster or harder and it turns away; the cox's rudder caps the heading at about 30°.
  Turn resistance (a dial) is the hull's yaw damping; Self-straightening (a dial, 20%) pulls the heading back to 0
  (pb.straighten x TUNE.straightenK, damped), so a turned boat levels out with no leftover angle. A faint dotted line on the water marks your line. The blades
  bump the near bank or the buoy line at the limits: a rigid-body impact at the touching point (bow, stern or end
  blade) bounces the hull off with 60% of its speed into the limit and swings it away; friction takes forward speed
  in proportion to the hit; a little drag while scraping. A DRIFT current (?drift=) makes the far side row a little harder or softer.
- Race Oxford (dark blue, further out) over 131.25 m; your first stroke starts it. Oxford rows at 2.8 m/s and paces
  itself on you (eased): down to 65% when well ahead, up to 135% when well behind, still slower than a clean
  Cambridge (4.5 m/s). Touching Oxford (hulls and inner oars only) shoves it aside and slows you a little; the first
  touch is a crash (crash.js): a synthesized crunch (Web Audio, after the first key press or click), a starburst,
  splinters and spray where the boats meet, blade splashes and a red edge flash. A map (top right) shows both boats.
- Your boat (main page's Choose your boat, fleet.js): the eight, a ready-made object (objects.js: banana, fork, pen,
  candy cane, their 3D models in assets/objects/ drawn as the hull) or an object scanned on scan/ (outline extruded).
  Object rowers hold their oar handles: each oar points at its rower's hands, and its pin height is set so the blade
  is buried mid-drive (boats3d.js seatOar).
- A seagull flies the other way every ~18 s and pops out in front of the screen.
- Finish: points 0-100 = how straight you held your starting line (100 / (1 + (RMS from it / 3.5 m)²): lenient, never 0) x the boat's
  asymmetry (x0.5 at asymmetry 0 up to x1 at 100, ASYM_BASE in main.js), a map of your path, then the
  leaderboard: the shared online board (names + scores, Supabase) when shared/supabase-config.js is filled in;
  otherwise, or when it can't be reached, the laptop board saved by server.py (with an optional webcam photo).
- Commentary: commentary.js plays recorded clips (commentary_mp3/*.mp3, listed with their text in
  commentary_mp3/manifest.json; the lines of commentary.json) of a TV commentator on 25 events; a clip that can't
  play, or every line without the manifest, is read by the British speechSynthesis voice instead. On 25
  events (start, bank/buoy hits, crashing into Oxford, lead changes, catching up, halfway, final stretch, close
  finish, result...). One line at a time: priorities, per-event cool-downs, waits for the voice to go quiet. H shows
  the line being spoken as a subtitle.
- Files: main.js (race loop), physics-boat.js (the physics engine as Cambridge's boat), camera.js (projection, distances), scenery.js (photo bank, water, waves, buoys, floaters),
  eight.js (boat state, stroke phases, wake, drawn fallback), boats3d.js (3D boats), gull.js, course.js (start/finish
  lines, your line, map), strokes.js (Space + phone-camera strokes, stroke rate, the phone's status for the start
  card), pause.js (P or the icon button top left while racing: freezes the race (dt = 0) and shows the Angular acceleration, Self-straightening and Responsiveness sliders, Resume and Exit game (to the main menu)), settings.js (S: settings panel with the phone's detector dials and the game's rowing dials, Angular acceleration = pb.turnBoost (steering by your stroke rate x power against the far side's rate, TUNE.steerAcc; the measured rate starts there) and Responsiveness = pb.agility among them; test strokes
  while open before the start), crash.js (crash sound and effects), fleet.js (the boats you can race), objects.js
  (ready-made object boats, GENERATED by node scan/preload.mjs), commentary.js + commentary.json (+ commentary_mp3/ at the repo root), leaderboard.js (form + board), online-board.js (Supabase REST with plain
  fetch), leaderboard.sql (table, checks, permissions), server.py (static files + laptop board API).

## Other pages
- tracker/: the phone camera. MediaPipe Pose → tracker/rowing.js stroke detector → strokes, sent to the race through
  shared/stream.js (Supabase Realtime), so it works with the race on GitHub Pages or on the laptop. The phone opens
  SITE_URL/tracker/?room=<room> from the QR code on tracker/pair.html (on the race computer, which also shows the
  phone's status). The race's start card says when the phone is connected. tracker/settings.js: the detector's tuning
  dials (on the phone's Settings and the race's S panel; the newest change wins). node tracker/test_rowing.mjs tests
  the detector. Design: architecture.md.
  Broom mode (pair.html: Broom, link adds &mode=broom; index.html then loads tracker/broom-phone.js): the team's YOLO11n
  broomhead detector (tracker/models/broomhead-320.onnx, exported from the brooomstick branch's
  weights/broomhead_still) runs ON THE PHONE with onnxruntime-web (CPU/wasm by default; WebGPU with &ep=webgpu, which crashed Safari on an iPhone), tracked by
  tracker/broom_track.js (port of broom_track.py; node tracker/test_broom_track.mjs). It streams every frame's box
  ({type:'broom'}); pair.html draws it live and logs it through server.py for calibration. tracker/broom-strokes.js
  turns the track into strokes (the head loops: low drive, lifted recovery; the drive direction is learned from that;
  a catch = the turning point before a drive; sent ~0.2 s after it with power = pMed (peak speed / vMed)^2) and sends
  the same {type:'stroke'} as the pose camera (node tracker/test_broom_strokes.mjs). The numbers are in
  tracker/broom-calibration.js (BROOM), measured on 2026-11-29 in the judging setup and fitted by replaying that
  session through the physics. The race switches to broom mode while the phone's heartbeat says mode 'broom': the far
  side at BROOM.farSpm (dial: Far side rate (broom)), the physics' straightSpm and uRef from the calibration, steering x
  BROOM.steerScale, rate smoothing BROOM.rateKeep (main.js applyBoatSettings); Space keeps the normal tuning.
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
- Exception: the phone pages use vendored ML runtimes: MediaPipe tasks-vision (tracker.js) and onnxruntime-web 1.30.0
  (vendor/onnxruntime-web-1.30.0/: WebGPU bundle + its wasm, MIT; tracker/broom-phone.js only).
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
- broom camera (role 'phone', tracker/broom-phone.js) → race and pair.html: {type:'broom', t (phone clock, s), st
  ('lost'|'detected'|'clipped'|'predicted'), x, y, bw, bh (tracked box, px), c (YOLO confidence), vx (px/s, + right),
  W, H (frame px), rot} every processed frame, all in the frame turned rot degrees clockwise (portrait frames from a
  sideways phone are turned upright; 90 or 270 picked by YOLO confidence, Rotate button overrides); heartbeat
  {type:'tracker', mode:'broom', fps, inferMs, backend, seen, strokes, rot, probing, settings} at 1 Hz; and per stroke
  {type:'stroke', power, rateSpm, t (the catch, phone clock), swing (drive peak, m/s), need:0}, {type:'miss',
  reason:'slow', swing}.
- race → tracker: {type:'tracker-settings', values, rev} when the race's detector dials are newer than the phone's. 'hello' {role} once a second when a side has nothing to send (phone, race, race-monitor =
  tracker/pair.html).

server.py HTTP API (http://localhost:8000, this computer only):
- GET/POST /api/leaderboard: entries in leaderboard/leaderboard.csv, photos in leaderboard/photos/.
- POST /api/broom-log {session, lines}: tracker/pair.html forwards the broom camera's messages; appended to
  calibration/broom-<session>.jsonl (git-ignored).

Online leaderboard (Supabase project in shared/supabase-config.js; table and grants in race-real/leaderboard.sql):
- POST {url}/rest/v1/leaderboard {name, score}; GET ...?order=score.desc,id.asc&limit=10; HEAD with
  Prefer: count=exact for ranks. Publishable key in the apikey header only (a legacy 'eyJ' anon key also as Bearer).
- The public key can only read and add (name, score); the database checks score 0-100 and name 1-30 characters.
