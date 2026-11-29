# Credits
List every open-source library, model, sound and image used (CamHack rule).
- Google MediaPipe (tasks-vision, Pose Landmarker): Apache 2.0

## Realistic race (race-real/)
- Park2 cube map (assets/park2/), used as the far bank, sky and reflections: Emil Persson ("Humus"), CC BY 3.0,
  via the three.js examples (github.com/mrdoob/three.js, examples/textures/cube/Park2). Attribution required.
- waternormals.jpg (assets/textures/water/), used for the ripples: from the three.js examples
  (examples/textures/waternormals.jpg), three.js is MIT. Licence of the texture itself to be confirmed before public use.
- 3D models of the coxed eight and the rower with its stroke animation (assets/models/eight.glb, rower.glb): made by
  the team. Rendered with three.js r186 (MIT, vendor/three-r186/): GLTFLoader and SkeletonUtils.
- Seagull, buoys, floating leaves and lily pads, and the drawn eight used when WebGL is unavailable: drawn in code by
  the team (gull, leaves and pads after pulfrich_canal/, buoy lines and water look from pulfrich_towpath_v2/).
- Race commentary lines (race-real/commentary.json): written by the team, read by the browser's own speech voice.

## Scan (scan/) and physics (physics/)
- Object-boat physics engine (physics/): written by the team.
- Outline finding (scan/outline.js) and the asymmetry test (scan/asymmetry.js): written by the team.
- Main menu background (assets/menu/race.jpg): a frame rendered by race-real/ (the Park2 photo above, credited there,
  and the team's 3D boats).
