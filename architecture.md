# Architecture: phone camera input

The phone films the rower, finds each stroke itself and sends only small messages (a stroke, and a status heartbeat
once a second) to the race through Supabase Realtime. No video crosses the network, and the race computer does no pose
detection, so it keeps `slowFrames` at 0. The race can run on GitHub Pages or on the laptop; the phone and the race
computer need internet, not the same Wi-Fi.

```
 PHONE: SITE_URL/tracker/?room=<room> (GitHub Pages)              RACE COMPUTER (GitHub Pages or localhost:8000)
 ┌───────────────────────────────────┐                           ┌──────────────────────────────────────────┐
 │ camera → MediaPipe Pose           │                           │ race-real/strokes.js: phone strokes go   │
 │   → tracker/rowing.js (strokes)   │   Supabase Realtime       │   to the same handler as Space           │
 │   → shared/stream.js ─────────────┼─▶ Broadcast, room ───────▶│ tracker/pair.html: QR code + phone status│
 └───────────────────────────────────┘   'rowing-<room>'         └──────────────────────────────────────────┘
```

## Phone: tracker/
- `tracker/index.html` + `tracker.js`: rear camera at 640×480 / 30 fps (Flip camera button), MediaPipe tasks-vision
  1.2.3 Pose Landmarker lite, GPU delegate with CPU fallback. Model and wasm are in the repo
  (`tracker/models/`, `vendor/mediapipe-tasks-vision-1.2.3/`). It shows the camera with the arm skeleton, the stroke
  count, rate, last stroke's power and the link state, and keeps the screen on (Screen Wake Lock). GitHub Pages is
  https, so the phone allows the camera without any certificate setup.
- `tracker/rowing.js` (pure, no DOM): both wrists relative to the shoulders, in torso lengths. The stroke line is the
  main direction of the recent hand motion, so the phone can be side-on (best), diagonal or in front. A stroke is the
  hands coming back past the middle towards the body (hysteresis; at least 0.15 torso lengths of travel; at most 100
  a minute, by default). Power = stroke length. It resets after 0.5 s without a rower instead of guessing.
- Tuning dials (`tracker/settings.js`): sensitivity (smallest stroke: 1-10, 7 = 0.15 torso lengths), jitter guard
  (hysteresis, % of the usual swing), fastest rate, smoothing and body confidence. They are on the phone (Settings,
  with a live meter of the hands against the two thresholds) and on the race (S). Each copy carries
  `rev` = Date.now() of its last change; the newer one wins (the phone's heartbeat carries its copy, the race answers
  with `{type:'tracker-settings', values, rev}` when its own is newer). `node tracker/test_rowing.mjs` checks the
  detector on synthetic rowing at the dials' ends.
- Sends `{type:'stroke', power, rateSpm, t, swing, need}` per stroke (t = the phone's clock, s), `{type:'miss',
  reason:'too-fast', swing}` for a stroke the fastest rate dropped, and `{type:'tracker', fps, seen, strokes,
  settings:{values, rev}}` every second.

## Transport: shared/stream.js
- Supabase Realtime Broadcast over a WebSocket (Phoenix protocol, vsn 1.0.0 JSON), no library. Nothing is stored.
- `joinRoom(room, {role, onMessage})` returns `{send(msg), status}`. Messages are batched every 100 ms into one
  broadcast `msgs` {role, m:[...]}. Each side sends `hello` once a second when idle (`status.peer`: the other side
  heard from in the last 3 s). The connection rejoins after 0.5-5 s if it drops. Messages that can't be sent are
  dropped, because an old stroke is useless.
- Project URL and publishable key (public by design): `shared/supabase-config.js`, the same project as the online
  leaderboard. `SITE_URL` there is the GitHub Pages address that the QR code points at.
- Rooms: `getRoom()` makes a random 10-character room once per browser and remembers it (localStorage). The race and
  `tracker/pair.html` on the same site share it, so the phone scans once. Anyone who knows a room can send to it.
- Measured against the team's project: 16 ms median one-way.
- Free plan: 100 messages/s and 2 million a month. A phone, a race and a pair page use about 3-5 messages/s while
  rowing (strokes are rare; hellos and heartbeats dominate).

## Race computer
- `race-real/strokes.js` joins the room as `race`. Phone strokes go to the same handler as Space (one stroke cycle of the
  simulated near side, physics-boat.js; its power sets that stroke's blade force). Between two phone strokes the rate uses the phone's own timestamps, so network delay
  doesn't wobble it. `strokes.phone` is 'seen' / 'not-seen' / '' from the heartbeat, which drives the start card's
  "Phone camera connected" line.
- `race-real/settings.js`: the settings panel (S, or the Settings button before the start and after the finish). The
  phone's detector dials, and the game's: far side rate (30 /min), turn resistance (the hull's yaw damping, 25%),
  rate smoothing (50%) and phone strokes on/off. While it is open before the start, strokes only show in it
  (size, misses, your rate) and don't start the race.
- `tracker/pair.html` shows the QR code (`SITE_URL/tracker/?room=<room>`) and the phone's status: connected, fps,
  rower in view, strokes, plus a dot that flashes on each stroke.

## Tested
- Headless Chrome against the real Supabase project: pair page, race page and tracker (fake camera) in one room.
  The tracker shows "Connected to the race", the pair page shows the phone's status, the start card picks it up, and
  strokes sent as the phone start the race and are counted. No errors.
- Detector on synthetic poses: 20/30/40 strokes a minute counted correctly side-on, diagonal and front-on; 0 false
  strokes standing still. A real phone ran MediaPipe at 26-30 fps (earlier LAN version of the same tracker).
