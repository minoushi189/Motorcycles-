# Pulfrich towpath test, v2 (grey lens on the RIGHT eye)

towpath_pulfrich_v2_right_eye_lens.mp4 — 44 s, 1920x1080, 60 fps. Play fullscreen in a dim room.

## Assets (shared with the site, in the repo-root assets/: park2/ and textures/water/)
| File | Used for | Source |
|---|---|---|
| Park2_posx.jpg, Park2_negz.jpg, Park2_negx.jpg, Park2_posz.jpg | far bank + sky (joined in this order into a 360° strip) | https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/cube/Park2/ |
| waternormals.jpg | water ripples (two octaves) | https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/waternormals.jpg |

Credits/licences: three.js (MIT). Park2 cube map believed to be by Emil Persson ("Humus"), CC BY 3.0 — verify and credit before public use. Check the water-normal texture's licence before public use.

Generated in code (no asset): buoys, reflections, haze, bank shading, captions.

## Re-render
pip install numpy pillow ; ffmpeg must be on PATH
python3 render_v2.py preview 12 20      # still frames
python3 render_v2.py part 0 1           # full video -> v2part0.mp4 (or split: part 0 2 / part 1 2, then concat)
Key constants at the top of render_v2.py: VINF (orbit speed), EXPOSURE, YH/K (camera geometry), buoy line distances.
