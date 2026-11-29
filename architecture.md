# Architecture: rowing camera input

A phone films the rower, finds each stroke itself and sends only the stroke event (about 60 bytes) to the race
laptop over the local network. No video crosses the network, and the race laptop does no pose detection, so it keeps
`slowFrames` at 0. Everything runs offline on a local Wi-Fi or hotspot; nothing is installed on the phone.

```
 PHONE (Chrome / Safari)                          RACE LAPTOP: race-real/server.py
 ┌───────────────────────────────┐   Wi-Fi LAN   ┌──────────────────────────────────────────────┐
 │ tracker/?k=<key>               │  POST stroke  │ https 0.0.0.0:8443 (--lan, phone side)        │
 │ camera → MediaPipe Pose        │ ────────────▶ │   POST /api/stroke?k=<key> → relay            │
 │        → tracker/rowing.js     │   ~60 bytes   │ http 127.0.0.1:8000 (laptop side)             │
 └───────────────────────────────┘               │   GET /api/events (Server-Sent Events)  ──┐   │
                                                 │                                           ▼   │
                                                 │ race-real/ page: shared/remote.js → the same  │
                                                 │ stroke handler as Space (race-real/strokes.js)│
                                                 └──────────────────────────────────────────────┘
```

## Phone: tracker/
- `tracker/index.html` + `tracker.js`: rear camera at 640×480 / 30 fps (Flip camera button), MediaPipe tasks-vision
  1.2.3 Pose Landmarker lite, GPU delegate with CPU fallback, VIDEO mode, one pose. Model and wasm are served from
  the repo (`tracker/models/`, `vendor/mediapipe-tasks-vision-1.2.3/`). Shows the camera with the arm skeleton, the
  stroke count, rate, last stroke's power and the link state. Screen Wake Lock keeps the screen on.
- `tracker/rowing.js` (pure, no DOM): both wrists relative to the shoulders, averaged over the visible arms, in torso
  lengths. The stroke line is the principal axis of the recent hand motion, so the phone can be side-on (best),
  diagonal or in front. A stroke is the hands coming back past the middle towards the body (hysteresis; at least
  0.15 torso lengths of travel; at most 100 a minute). Power = stroke length (0.8 torso lengths = 1, minimum 0.15).
  It resets after 0.5 s without a rower instead of guessing.
- Sends `{type:'stroke', power, rateSpm}` per stroke and `{type:'tracker', fps, seen, strokes}` every second.
  With `?k=` it POSTs to `/api/stroke?k=<key>`; without it (opened on the laptop) it publishes on the
  BroadcastChannel instead, using the laptop's webcam.

## Laptop: race-real/server.py (Python standard library)
- `127.0.0.1:8000`: the site, the leaderboard API, `GET /api/events`, `GET /api/pair`, and `POST /api/stroke`
  without a key (localhost is trusted).
- `--lan` adds `0.0.0.0:8443` over HTTPS (phones only give a page the camera over https). It serves only
  `tracker/`, `vendor/`, `shared/` (never `leaderboard/`, players' photos or dotfiles), and accepts `POST /api/stroke`
  only with the key from the QR code (403 otherwise; a new key each start). Messages are checked and clamped
  (power 0..1, rate 0..80).
- Relay: each `/api/events` connection has its own queue (100 messages; a stalled tab drops strokes rather than
  delaying them). Keep-alive comment every 10 s; clients reconnect after 1 s.
- Certificate: `race-real/selfsigned.py` makes a self-signed RSA-2048 certificate in pure Python on first run
  (`.certs/`, git-ignored), so no openssl or mkcert. The phone shows a warning once and the user taps through.
- `GET /api/pair` returns the phone link (`https://<laptop-ip>:8443/tracker/?k=<key>`), looked up per request, so
  moving the laptop to a hotspot needs no restart. It warns when the server runs inside WSL.

## Laptop: race page
- `shared/remote.js`: `subscribeRemote(handler)` opens `EventSource('../api/events')` and calls the handler for
  this page only (not re-broadcast, so no window gets a stroke twice). It reconnects by itself and stops after a 404
  (no server.py, e.g. GitHub Pages). `remoteStatus.phone` is true while heartbeats arrive.
- `race-real/strokes.js` sends Space, BroadcastChannel and remote strokes to one handler. The start card shows
  "Phone camera connected" (and whether it sees the rower).
- `tracker/pair.html` shows the QR code and the phone's state (connected, fps, rower in view, strokes), refreshed
  every 5 s.
- `race-real/watch.py` prints the live `/api/events` stream (`--csv` saves it).

## Network requirements
- Phone and laptop on the same network, with devices allowed to reach each other. Networks like eduroam block that;
  a phone hotspot works (no internet needed).
- WSL2 (NAT) can't be reached from the phone: run server.py with Windows Python (`race-real/start-phone-camera.cmd`).
  Windows Firewall must allow inbound TCP 8443 for that Python (commands in README).
- GitHub Pages serves the static site only: no relay, so only the same-browser webcam path works there.

## Tested
- Detector on synthetic poses: 20/30/40 strokes a minute counted correctly side-on, diagonal and front-on, at 15 and
  30 fps; 0 false strokes standing still, even with heavy jitter.
- Server: key check, the phone port serving only tracker files, TLS handshake verified against the certificate.
- Headless Chrome end to end with a fake camera: pairing, MediaPipe on GPU, a phone stroke starts the race.
- Real phone: 26-30 fps, rower tracked, strokes reach the laptop. Thresholds have not been tuned with real rowers.
