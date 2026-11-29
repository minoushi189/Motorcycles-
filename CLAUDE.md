# Pulfrich Arcade (CamHack 2026, theme: Mismatch)

A side-view boat race that looks 3D through one dark grey filter. The eye behind the filter sees ~10-15 ms late, so
anything moving SIDEWAYS on screen is seen in two places by the two eyes, and the brain reads that as depth (the
Pulfrich effect). Faster sideways motion = more depth; the direction decides in front of or behind the screen; still
objects sit at the screen plane. How to run: README.md.

## The game (race-real/)
- A coxed eight (Cambridge, pink) holds still at the screen plane while the photo bank, water, leaves, lily pads and
  buoys stream past behind it at a constant speed (far waterline at CRUISE_DEPTH, through shared/depth.js).
- Rowing steers: you row the near side (one stroke per Space or tracker 'stroke'), the far side rows itself at 30 a
  minute. Row slower and the boat turns towards the camera, faster and it turns away (up to 30°). The blades bump the
  near bank or the buoy line at the limits and the boat slows. A DRIFT current (?drift=) pulls the boat off its line.
- Race Oxford (dark blue, further out, a little slower than a clean Cambridge) over 250 m; your first stroke starts it.
  Touching Oxford shoves it aside and slows you a little. A map (top right) shows both boats.
- A seagull flies the other way every ~18 s and pops out in front of the screen.
- Finish: points 0-100 for how straight you held your starting line (RMS from it), a map of your path, then
  leaderboard (optional webcam photo + name), saved by server.py.
- Cox: cox/cox.js speaks cox/lines.json lines (British speechSynthesis voice, subtitles, no repeats) on race_start,
  win, lose, overtake_us, overtake_them, drifting_in, drifting_out, bump_bank, bump_buoys, clash_oxford. Persona:
  overexcited Cambridge cox who despises Oxford; roast the rowing, never the person.
- Files: main.js (race loop), camera.js (projection, distances), scenery.js (photo bank, water, buoys, floaters),
  eight.js (boats and oars), gull.js, course.js (start/finish lines, map), strokes.js (Space + tracker strokes,
  stroke rate), leaderboard.js, server.py (static files + leaderboard + phone relay), selfsigned.py (HTTPS cert),
  watch.py (prints the live stroke stream), start-phone-camera.cmd (server with Windows Python).

## Other pages
- pendulum/: a ball swinging flat left-right looks like it swings in a circle through the lens (arrows: size/speed, H).
- tracker/: rowing camera. MediaPipe Pose → tracker/rowing.js stroke detector → strokes. On a phone (opened from the
  QR code on tracker/pair.html, ?k=<key>) it POSTs to server.py; on the laptop (no ?k=) it publishes on the
  BroadcastChannel. Design: architecture.md.
- race/: early prototype: three test boats at +4 / 0 / -4 cm and a player boat whose speed (Space) sets its depth.
  Publishes 'race' for reveal/.
- reveal/: second screen: left, what's on screen (flat); right, a top-down view of the perceived depths from the
  'race' message.
- calibrate/: placeholder page only (describes a bank-card size check and an eye-delay test; not built).
- pulfrich_canal/, pulfrich_towpath_v2/: offline Python renderers for the demo videos (not used by the site).

## Hard rules
- Plain JavaScript ES modules + HTML Canvas 2D. No build step, no frameworks, no paid APIs, no runtime network.
- Static files plus race-real/server.py (Python standard library only). Libraries and models are saved in the repo
  (vendor/, tracker/models/); credit them in CREDITS.md.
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
- shared/remote.js: subscribeRemote(handler): messages from the phone via server.py (Server-Sent Events), delivered
  to this page only; remoteStatus.phone = phone heartbeat in the last 3 s.
- shared/input.js: createRowingInput() → eased speed 0..1 from strokes or Space (used by race/).

## Messages
BroadcastChannel 'pulfrich' (same browser):
- tracker → race: {type:'stroke', power:0..1, rateSpm}; heartbeat {type:'tracker', fps, seen, strokes} at 1 Hz
- race-real → reveal: {type:'race', widthCm, objects:[{id, kind, xCm, zCm}] (player, boat-water, far-bank, oxford,
  gull), oxfordStatus, courseM, cambridgeM, oxfordM, playerZ, sceneryZ, boatDistM, yawDeg, bumps, drift, points,
  score} at 15 Hz. race/ sends the same type with only {widthCm, objects:[{id, xCm, zCm}]}.
- any page → all: {type:'config'} after saving config (pages reload it; race-real sends it when E switches the eye)

server.py HTTP API (http://localhost:8000; `--lan` adds https://0.0.0.0:8443 for the phone):
- POST /api/stroke: the 'stroke' / 'tracker' messages above. On :8443 only with ?k=<key> (new key each start).
- GET /api/events: Server-Sent Events, every message POSTed to /api/stroke (read by shared/remote.js).
- GET /api/pair: {lan, url, hint}: the phone's link for the QR code, looked up per request (localhost only).
- GET/POST /api/leaderboard: entries in leaderboard/leaderboard.csv, photos in leaderboard/photos/ (localhost only).
- :8443 serves only tracker/, vendor/, shared/; never leaderboard/ or dotfiles.
