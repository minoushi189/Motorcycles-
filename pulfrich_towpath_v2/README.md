# Pulfrich towpath test, v2 (grey lens on the RIGHT eye)

Renders towpath_pulfrich_v2_right_eye_lens.mp4: 44 s, 1920x1080, 60 fps. Play fullscreen in a dim room. The video
isn't in git (too large).

## Assets
From the repo-root assets/ (credits: CREDITS.md):
| File | Used for |
|---|---|
| assets/park2/Park2_posx.jpg, Park2_negz.jpg, Park2_negx.jpg, Park2_posz.jpg | far bank + sky (joined in this order into a 360° strip) |
| assets/textures/water/waternormals.jpg | water ripples (two octaves) |

Generated in code (no asset): buoys, reflections, haze, bank shading, captions.

## Re-render
```
pip install numpy pillow      # ffmpeg must be on PATH
python3 render_v2.py preview 12 20      # still frames
python3 render_v2.py part 0 1           # full video -> v2part0.mp4 (or split: part 0 2 / part 1 2, then concat)
```
Key constants at the top of render_v2.py: VINF (orbit speed), EXPOSURE, YH/K (camera geometry), buoy line distances.

render_real.py is the earlier version that render_v2.py imports its helpers from. Run on its own it also needs
grasslight-big.jpg, which isn't in the repo.
