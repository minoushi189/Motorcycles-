# Pulfrich Arcade
A boat race that looks 3D through one grey lens, because the eye behind the lens sees a few milliseconds late.

## Run
Needs Python 3 and Chrome. Nothing to install or build.

```bash
python3 race-real/server.py
```
Open http://localhost:8000/race-real/ and press **F** for fullscreen. Hold the grey filter over one eye, keep
both eyes open. Stop the server with Ctrl+C.

**Controls:** Space = one stroke (the first stroke starts the race) · S = settings (phone camera and rowing dials) ·
P = pause (or the button top left while racing), with the Angular acceleration and Responsiveness sliders ·
E = switch which eye has the lens (before the start) · H = HUD · D = debug (fps, slow frames) · after the finish: N
or Enter = leaderboard, R = race again.
`?drift=-4` in the URL adds a current (-10..10).

**Port 8000 busy:** `python3 race-real/server.py 8010`.

**Leaderboard:** with the online board set up (below), scores go to it, names and scores only. Without it, or when
there's no internet, they're saved on this laptop in `leaderboard/` (git-ignored, with optional photos); delete the
folder to clear it.

## Online leaderboard (shared, works on GitHub Pages)
One-time setup, free:
1. Create an account and a new project at https://supabase.com.
2. In the project: **SQL Editor → New query**, paste all of `race-real/leaderboard.sql`, **Run**.
3. Click **Connect** (top of the project page) or open **Project Settings → API Keys**. Copy the **Project URL** and
   the **publishable key** (`sb_publishable_...`) into `shared/supabase-config.js`. Both are public by design.
   Never use the secret key.
4. Commit and push. The site and the demo laptop both use it.

- Remove an entry: **Table Editor → leaderboard**, delete the row.
- Free projects pause after 7 days without use. Resume them in the Supabase dashboard. While a project is paused,
  the laptop saves locally and the GitHub Pages site can't save.
- Anyone can add a score of up to 100 with any name. The database only checks the format.

## Phone camera (row with your arms)
The phone films the rower, finds each stroke itself (MediaPipe Pose, in the phone's browser) and sends it to the race
over the internet (Supabase Realtime). Works with the race on GitHub Pages or on the laptop. The phone and the race
computer need internet, not the same Wi-Fi. Nothing to install on the phone.

1. In the browser that will show the race, open `tracker/pair.html` (on the laptop:
   http://localhost:8000/tracker/pair.html).
2. Scan the QR code with the phone. It opens the tracker from GitHub Pages, so Pages must be live with this code. Tap
   **Start camera** and allow it.
3. Stand the phone side-on to the rower, 2-3 m away, head to hips in view, plugged in.
4. Open the race (`race-real/`) in the same browser. It joins the same room by itself; the start card says
   "Phone camera connected". Space keeps working.

**Tuning:** press **S** in the race (or tap **Settings** on the phone). While the panel is open before the start, row
to test: each stroke flashes with its size against what's needed, without starting the race. Close it (S) to race.
- Phone camera: **Sensitivity** (lower if it counts wobbles, higher if it misses strokes), **Jitter guard** (how far
  past the middle the hands must come), **Fastest rate** (stops double counts), **Smoothing**, **Body confidence**
  (lower in poor light). The phone's Settings also shows a live meter of the hands against the two thresholds. Both
  sides keep the same values: the last change wins, and the phone picks them up when it connects.
- Rowing in the game: **Far side rate** (30 a minute, the broom's own dial too; each of its strokes pulls a little harder than yours: row in time with it to go straight), **Turn resistance** (how hard the water holds the
  hull on its heading: lower turns more), **Self-straightening** (how strongly the boat levels back out to point down the course), **Rate smoothing**, and **Phone camera strokes** on/off.

The phone runs the tracker from GitHub Pages, so changes to `tracker/` reach it only once they are on the live site.

## Main menu and choosing your boat
The main page (http://localhost:8000/) is a newspaper-style front page: **Race**, **Scan an object**, and a
**Choose your boat** strip with the Cambridge eight (asymmetry 20, Easy), four ready-made objects and every object
you have scanned, each with its asymmetry score and difficulty. The chosen boat is the one raced. Scanned boats are
kept in this browser (`race-real/fleet.js`, up to 12).

The ready-made objects are 3D models (`assets/objects/*.glb`), raced as the model itself at 50 times its real size:
Banana (97, Hard), Fork (0, Easy, raced upside down so the crew sits on it), Pen (0, Easy) and Candy cane (92, Hard).
`node scan/preload.mjs` scores them with the physics engine (the model and its mirror image rowed in perfect time;
objects that tip over either way are scored held level) and writes `race-real/objects.js`. To add one, put its .glb
in `assets/objects/`, add it to the list in `scan/preload.mjs`, run it, and add a top-view picture
`assets/objects/<id>.png`.

## Scan an object (scan/)
Upload a photo of an everyday object from above (put a bank card beside it to measure its real size) and, optionally,
one from the side. Its outline becomes a boat hull at 50 times its real size (12 m long without a card), and the
team's physics engine (`physics/`, plain ES modules: `npm test`, `npm run example`) seats as many rowers as fit and
rows it in perfect time, together with its mirror image. How much it turns and heels gives its **asymmetry score**
(0-100): Easy (0-29), Medium (30-64) or Hard (65-100). The more asymmetrical the object, the higher it scores and the
harder it is to control. **Race with this object** races the object itself as Cambridge's boat (top photo on its deck,
side photo along its sides) with its current. The scoring is `scan/analyse.js` (`analyseObject(topImage, sideImage)`).
