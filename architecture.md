# Architecture: getting an external camera into the race

## Problem
The race needs rowing input from a camera that is not the demo laptop's built-in webcam: a phone, a USB webcam, a
second laptop or a Raspberry Pi pointed at the judge's arm. Everything here must be free, and the demo must not
depend on the internet (CLAUDE.md: no runtime network).

## What the app already expects
- The race (`race-real/strokes.js`, `shared/input.js`) listens for `{type:'stroke', power:0..1, rateSpm}` on
  BroadcastChannel `'pulfrich'` (`shared/channel.js`), with Space as the fallback.
- BroadcastChannel only reaches tabs **in the same browser on the same machine**. Nothing crosses devices yet.
- `tracker/` is a stub. The plan is MediaPipe Pose (tasks-vision) in the browser, tracking the right wrist against
  the right shoulder.
- `race-real/server.py` (Python standard library) serves the site and the leaderboard API on `127.0.0.1:8000`.

## Main decision: send strokes, not video
A stroke is about 60 bytes, once a second. Video is megabits per second. Run pose detection **on the device that
holds the camera** and send only stroke events. This also keeps MediaPipe off the demo laptop: the race must hold
`slowFrames` at 0, and running pose inference in the same browser competes with it for the CPU and GPU. Stream
video only when the camera device can't run MediaPipe (an IP camera, a weak Pi).

Input latency doesn't affect the 3D. Depth comes from the boat's eased speed, not from when the stroke arrives, so
50-150 ms of network delay is fine.

```
 CAMERA DEVICE (phone / Pi / 2nd laptop)          DEMO LAPTOP
 ┌───────────────────────────────┐   Wi-Fi LAN   ┌──────────────────────────────────────────────┐
 │ camera → MediaPipe Pose        │  POST stroke  │ server.py  https 0.0.0.0:8443 (phone side)    │
 │        → stroke detector       │ ────────────▶ │   POST /api/stroke  → fan out                 │
 │ tracker/?k=<key> (web page)    │   ~60 bytes   │   GET  /api/events  (Server-Sent Events) ──┐  │
 └───────────────────────────────┘               │                                            ▼  │
                                                 │ race-real/ page (http://localhost:8000):    │
                                                 │   shared/remote.js EventSource → same       │
                                                 │   handler as BroadcastChannel (strokes.js)  │
                                                 └──────────────────────────────────────────────┘
```

The game logic doesn't change: `race-real/strokes.js` feeds the phone's messages to the same handler as the
BroadcastChannel ones. They're delivered to that page only, not re-broadcast, so no window gets a stroke twice.

## Options

| # | Camera | How the data gets there | Laptop CPU | Setup | Works offline |
|---|---|---|---|---|---|
| 0 | USB webcam in the demo laptop | No network: `tracker/` in a second window, BroadcastChannel | High (MediaPipe on the laptop) | Lowest | Yes |
| **1** | **Phone (recommended)** | **Phone browser runs MediaPipe, POSTs strokes to server.py, race gets them by SSE** | **None** | **Low** | **Yes (local Wi-Fi or hotspot)** |
| 2 | Phone as a virtual webcam (DroidCam / Iriun, free tiers) | The app streams video; the laptop sees a normal webcam, then option 0 | High | Low | Yes (USB or Wi-Fi) |
| 3 | Raspberry Pi + camera | Python MediaPipe on the Pi (Pi 4/5) POSTs strokes, same API as option 1 | None | Medium | Yes |
| 4 | IP camera / Pi streaming video | MJPEG or RTSP → mediamtx (MIT) or a server.py proxy → `<img>`/`<video>` → MediaPipe on the laptop | High | Medium-high | Yes |
| 5 | Camera on another network | WebRTC data channel, signalling via PeerJS's free cloud server + public STUN | None | Medium | **No: breaks the no-runtime-network rule** |

### Option 1 in detail (recommended, built)
**Camera device:** the phone opens `https://<laptop-ip>:8443/tracker/?k=<key>` (QR code on `tracker/pair.html`). The page:
1. Gets the camera with `getUserMedia({video:{facingMode:'environment'}})`.
2. Runs MediaPipe Pose Landmarker (lite model) with the GPU delegate. Expect about 20-30 fps on a mid-range phone.
   Serve the model and wasm files from `tracker/models/` (no CDN).
3. Detects a stroke (`tracker/rowing.js`): it averages both wrists relative to the shoulders and measures them in
   torso lengths. The stroke line comes from the motion itself, so the phone can be side-on (best), diagonal or in
   front. A stroke is the hands coming back past the middle (hysteresis, at least 0.15 torso lengths of travel).
   Power comes from stroke length; rate comes from the gap between strokes. Synthetic tests: 20-40 spm counted
   correctly, 0 false strokes when standing still.
4. Sends `fetch('/api/stroke', {method:'POST', body: JSON.stringify({power, rateSpm})})` with keep-alive.
5. Sends a heartbeat `{type:'tracker', fps, ok}` every second, so the race can show "tracker connected".

**Laptop, server.py** (standard library only):
- `POST /api/stroke` checks the token and JSON, then pushes it to every open event stream.
- `GET /api/events` is Server-Sent Events (`text/event-stream`). Each connection keeps a `queue.Queue`.
  `ThreadingHTTPServer` already runs each request in its own thread.
- The main server stays on `127.0.0.1:8000`. `--lan` adds a second HTTPS server on `0.0.0.0:8443` that serves only
  `tracker/`, `vendor/`, `shared/` and takes strokes only with the key (new each start). Leaderboard, photos and
  dotfiles are never served to the network.
- `GET /api/pair` (localhost only) gives the current phone link. It's looked up per request, so joining a hotspot
  needs no restart.

**Laptop, race page:** `shared/remote.js`: `subscribeRemote(handler)` opens `EventSource('../api/events')` and
calls the handler. It reconnects on its own, and gives up after one 404 when there's no server.py (GitHub Pages).
`remoteStatus.phone` is true while heartbeats arrive (shown on the race start card and the pair page).

We use SSE + POST rather than WebSockets: about 40 lines of standard-library Python, with no handshake or framing
code, and EventSource reconnects automatically. Strokes only flow from the phone to the race, so we don't need a
two-way socket.

### Option 0 (zero-network fallback)
`tracker/` in a second Chrome window on the laptop, publishing straight to BroadcastChannel. Use it if the Wi-Fi
fails. Watch `slowFrames` with `?debug`. If it goes above 0, lower MediaPipe's input size or frame rate.

### Option 2 (fastest to try)
Install DroidCam or Iriun on the phone and laptop, and the phone becomes a webcam (`getUserMedia` lists it). This
needs no new code beyond option 0. It costs laptop CPU, and the free tiers limit resolution or add a watermark,
which doesn't matter for pose tracking. Check the current free limits before relying on one.

## Deployment

| Where | Serves | External camera |
|---|---|---|
| **Demo laptop: `race-real/server.py --lan` (Windows Python on WSL laptops)** | Site, leaderboard, stroke relay | Options 0-4 |
| GitHub Pages (public link / QR code) | Static site only | Option 0 only (each visitor's own webcam + Space) |

GitHub Pages can't relay strokes (static files only). An https Pages tracker also can't POST to an http laptop
(mixed content). Keep the relay on the demo laptop.

## Gotchas (check these before the demo)
1. **The phone camera needs HTTPS.** `getUserMedia` only works in a secure context, and `http://192.168.x.x` is not
   one. Built: `race-real/selfsigned.py` makes a self-signed certificate with the standard library on first run
   (`.certs/`, git-ignored; no openssl or mkcert needed). The phone taps through the warning once. The laptop keeps
   using `http://localhost:8000`.
2. **Venue Wi-Fi often blocks device-to-device traffic** (client isolation; eduroam does this). Fix: run a hotspot
   from the laptop or a spare phone and put both devices on it. No internet is needed.
3. **WSL2:** server.py inside WSL is behind NAT and the phone can't reach it (the server warns). Run it with Windows
   Python (`race-real/start-phone-camera.cmd`), or set `networkingMode=mirrored` in `%UserProfile%\.wslconfig`.
   Allow port 8443 in Windows Firewall, and remove any old "block Python" rules (exact commands in README).
4. **Opening the server to the LAN:** built as above. The key is in the QR link, `/api/stroke` returns 403
   without it, and the leaderboard stays localhost-only.
5. **The phone's screen must stay on:** use the Screen Wake Lock API in `tracker/?remote`, and plug the phone in.
6. **Credits:** add MediaPipe's model + wasm (Apache 2.0) and any tool we use (mkcert, mediamtx, DroidCam) to CREDITS.md.

## Status
- Built: options 0 and 1 (`tracker/`, `tracker/pair.html`, `shared/remote.js`, server.py `--lan`). Tested in headless
  Chrome with a fake camera: secure context, MediaPipe GPU start, pairing, stroke → race start.
- Still to test: a real phone and a real rower, so the detector thresholds in `tracker/rowing.js` can be tuned.
- Fallbacks on the day: option 2 (DroidCam) and Space.
