# Pulfrich Arcade (CamHack 2026, theme: Mismatch)
A 3D boat race that costs £1, needs one grey lens, and only works because your eyes are out of sync.

## Run
- Local: `python3 -m http.server 8000` in this folder, open http://localhost:8000 in Chrome.
- Public: GitHub repo Settings → Pages → deploy from `main`, root. Make a QR code of the Pages URL.
- Plain HTML + JS modules. No build step, no installs.

## Pages
- `pendulum/` Milestone 1 demo (works now). `race/` the game (starter works now). `reveal/` second screen (starter works now).
- `calibrate/`, `tracker/` stubs. `cox/` voice + lines. `pi/` fan notes. `shared/` maths and helpers used by everything.

- [YOLO broomhead tracker](tracker/README.md) for webcam and video input.

## Glasses
Cardboard paddle with smoke-grey plastic (report cover) over ONE eyehole, 1-3 layers. Grey only; red/blue or cinema 3D glasses do not work.
