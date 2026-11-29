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

**Without the leaderboard:** `python3 -m http.server 8000` also works; everything plays, but Save on the
leaderboard says to start `race-real/server.py` instead.

**Public:** GitHub repo Settings → Pages → deploy from `main`, root. Make a QR code of the Pages URL. (No
leaderboard there: GitHub Pages only serves static files.)

## Pages
- `pendulum/` Milestone 1 demo (works now). `race/` the game (starter works now). `reveal/` second screen (starter works now).
- `race-real/` realistic race framed like the 30° seagull video, with the team's 3D eight and animated rowers
  (`assets/models/`, drawn with the vendored three.js): the eight holds still on the screen plane while
  the photo bank, rippled water, leaves and buoys stream past at a constant speed. You row the near side (Space,
  or the arm tracker's `stroke` messages: one stroke each); the far side rows itself at 30 a minute. Keep the boat
  pointing straight along the faint dotted line on the water: row slower than the far side and the boat turns in
  towards you, faster and it turns away; the blades bump the
  bank or the buoys at the limits and the boat slows down. Race Oxford (dark blue, further out, slightly slower than a
  clean Cambridge) from the start line to the finish 250 m away; running into Oxford shoves it aside but costs you a
  little speed. The map at the top right shows both boats.
  A drift setting (`DRIFT` in `race-real/main.js`, -10..10, or `?drift=-4` in the URL; negative pulls towards the
  bank) makes the boat wander even when you row in time, so you must row faster or slower to hold your line. The
  finish screen gives points (0-100) for how straight you held your starting line and maps the path you rowed.
  A live TV-style commentary (British voice, offline) calls the race from pre-written lines in
  `race-real/commentary.json`: the start, hitting the bank or the buoys, crashing into Oxford, lead changes,
  catching up, pulling away, halfway, the final stretch, a close finish, the result and more.
  E switches the lens eye, H shows a small HUD (with the commentary as subtitles), `?debug` fps.
- `scan/` scan an object: upload a photo from above (scored; put a bank card beside the object to measure it) and one
  from the side (sets the height, shown as its picture). Its outline is laid on its long side and floated at 50 times
  its real size (or made 12 m long without a card); the physics engine (`physics/`) seats as many rowers as fit and
  rows it in perfect sync together with its mirror image. How much it turns and heels gives an asymmetry score 0-100:
  Easy (0-29), Medium (30-64) or Hard (65-100). The more asymmetrical the object, the higher it scores and the harder
  it is to control. Every scanned object joins your fleet (kept in this browser, `race-real/fleet.js`, up to 12): the
  main page's "Choose your boat" strip shows the Cambridge eight (asymmetry 20, Easy) and every scanned boat with its
  score and difficulty, and the chosen one is raced. "Race with this object" opens `race-real/` with the object itself as Cambridge's boat: its
  outline as the hull (top photo on top, side photo along the sides) with the engine's crew, so a short object has
  fewer rowers, plus its current, picture and difficulty (`?object=none` races the eight instead). The scoring
  is `scan/analyse.js` (`analyseObject(topImage, sideImage)`), usable from any capture flow.
- `physics/` the object-boat physics engine (plain ES modules, no DOM; `npm test`, `npm run example`). See its README.
- `pulfrich_canal/`, `pulfrich_towpath_v2/` offline Python renderers for the demo videos (not loaded by the site).
- `calibrate/`, `tracker/` stubs. `cox/` voice + lines (the other pages; race-real has its own commentary). `shared/` maths and helpers used by everything.

## Glasses
Cardboard paddle with smoke-grey plastic (report cover) over ONE eyehole, 1-3 layers. Grey only; red/blue or cinema 3D glasses do not work.
