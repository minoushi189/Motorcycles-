# Pulfrich Arcade (CamHack 2026, theme: Mismatch)
A 3D boat race that costs £1, needs one grey lens, and only works because your eyes are out of sync.

## Run
Plain HTML + JS modules: no build step, no installs. Use Chrome.

**Demo laptop (with the race leaderboard):** needs Python 3 only. In this folder run:
```bash
python3 race-real/server.py
```
then open http://localhost:8000 (the race is http://localhost:8000/race-real/). It serves the whole site like
`python3 -m http.server`, and also saves the leaderboard. Stop it with Ctrl+C.
- Another port: `python3 race-real/server.py 8010` (if 8000 is busy, e.g. an old `http.server` is still running).
- After a race, **Next** asks for an optional photo (allow the camera when Chrome asks) and a name, then shows the
  leaderboard. Entries go to `leaderboard/leaderboard.csv` (columns `name,score,photo`, photo = path of the photo
  file or empty) and the photos to `leaderboard/photos/`. The `leaderboard/` folder is git-ignored: players' names
  and photos stay on the demo laptop. Delete it to clear the board.

**Phone camera (row with your arms instead of Space):** a phone films the rower, works out each stroke itself
(MediaPipe Pose, in the phone's browser) and sends it to the race over Wi-Fi. Nothing to install on either device.
1. Laptop and phone on the **same Wi-Fi**. Venue Wi-Fi like eduroam usually blocks phone-to-laptop traffic: turn on
   the phone's **hotspot** and join it from the laptop (no internet needed).
2. Start the server with **Windows Python** (a server inside WSL can't be reached from the phone): double-click
   `race-real\start-phone-camera.cmd`, or from WSL:
   `"/mnt/c/Program Files/Python313/python.exe" "$(wslpath -w race-real/server.py)" --lan`.
   On a Mac or plain Linux: `python3 race-real/server.py --lan`.
3. Once per laptop: allow the phone through Windows Firewall. In **PowerShell as Administrator**:
   ```powershell
   Get-NetFirewallRule -Direction Inbound -Action Block | Where-Object { ($_ | Get-NetFirewallApplicationFilter).Program -eq 'C:\Program Files\Python313\python.exe' } | Remove-NetFirewallRule
   New-NetFirewallRule -DisplayName 'Pulfrich phone camera' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8443 -Program 'C:\Program Files\Python313\python.exe' -Profile Any
   ```
   (The first line removes old "block Python" rules from a dismissed firewall prompt; the second lets only port 8443 in.)
4. On the laptop open http://localhost:8000/tracker/pair.html and scan the QR code with the phone. The phone warns
   that the connection isn't private (it's the laptop's own certificate): Chrome **Advanced → Proceed**, Safari
   **Show Details → visit this website**. Tap **Start camera**, allow it.
5. Stand the phone side-on to the rower, 2-3 m away, head to hips in view, plugged in. The pair page shows
   "Phone: connected", the fps and whether it sees the rower; the race's start card says "Phone camera connected".
   Space still works alongside.
- No phone? Open http://localhost:8000/tracker/ in a second Chrome window on the laptop: it uses the laptop's
  webcam and sends strokes to the race in the same browser (no `--lan` needed; costs laptop CPU, watch `?debug`).
- Phone-side server: port 8443, serves only `tracker/`, `vendor/`, `shared/`; strokes need the key in the QR link
  (new each start). Details: `architecture.md`.

**Without the leaderboard:** `python3 -m http.server 8000` also works; everything plays, but Save on the
leaderboard says to start `race-real/server.py` instead.

**Public:** GitHub repo Settings → Pages → deploy from `main`, root. Make a QR code of the Pages URL. (No
leaderboard there: GitHub Pages only serves static files.)

## Pages
- `pendulum/` Milestone 1 demo (works now). `race/` the game (starter works now). `reveal/` second screen (starter works now).
- `race-real/` realistic race framed like the 30° seagull video: the eight holds still on the screen plane while
  the photo bank, rippled water, leaves and buoys stream past at a constant speed. You row the near side (Space,
  or the arm tracker's `stroke` messages: one stroke each); the far side rows itself at 30 a minute. Match its
  rhythm to row straight: slower and the boat turns in towards you, faster and it turns away; the blades bump the
  bank or the buoys at the limits and the boat slows down. Race Oxford (dark blue, further out, slightly slower than a
  clean Cambridge) from the start line to the finish 250 m away; running into Oxford shoves it aside but costs you a
  little speed. The map at the top right shows both boats.
  A drift setting (`DRIFT` in `race-real/main.js`, -10..10, or `?drift=-4` in the URL; negative pulls towards the
  bank) makes the boat wander even when you row in time, so you must row faster or slower to hold your line. The
  finish screen gives points (0-100) for how straight you held your starting line and maps the path you rowed.
  E switches the lens eye, H shows a small HUD, `?debug` fps.
- `pulfrich_canal/`, `pulfrich_towpath_v2/` offline Python renderers for the demo videos (not loaded by the site).
- `tracker/` rowing camera (MediaPipe Pose → strokes, `rowing.js`), `tracker/pair.html` phone pairing QR.
- `calibrate/` stub. `cox/` voice + lines. `shared/` maths and helpers used by everything.

## Glasses
Cardboard paddle with smoke-grey plastic (report cover) over ONE eyehole, 1-3 layers. Grey only; red/blue or cinema 3D glasses do not work.
