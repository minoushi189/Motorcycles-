# Pulfrich Arcade
A boat race that looks 3D through one grey lens, because the eye behind the lens sees a few milliseconds late.

## Run
Needs Python 3 and Chrome. Nothing to install or build.

```bash
python3 race-real/server.py
```
Open http://localhost:8000/race-real/ and press **F** for fullscreen. Hold the grey filter over one eye, keep
both eyes open. Stop the server with Ctrl+C.

**Controls:** Space = one stroke (the first stroke starts the race) · E = switch which eye has the lens (before the
start) · H = HUD · D = debug (fps, slow frames) · after the finish: N or Enter = leaderboard, R = race again.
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
