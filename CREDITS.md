# Credits
Every open-source library, model and image used (CamHack rule).

## Libraries
- three.js r186 (vendor/three-r186/: three.module.js, three.core.js, GLTFLoader, SkeletonUtils, BufferGeometryUtils,
  LICENSE): MIT, (c) 2010-2026 three.js authors. Renders race-real's 3D boats and rowers.

## Images (assets/, used by race-real/ and pulfrich_towpath_v2/)
- Park2 cube map (assets/park2/), the far bank, sky and reflections: Emil Persson ("Humus"), CC BY 3.0, via the
  three.js examples (github.com/mrdoob/three.js, examples/textures/cube/Park2). Attribution required.
- waternormals.jpg (assets/textures/water/), the water ripples: from the three.js examples
  (examples/textures/waternormals.jpg); three.js is MIT. The texture's own licence is not confirmed.

## Made by the team
- Boat physics engine (physics/): hydrodynamics, rigid-body sim, crew and oars.
- 3D models of the coxed eight and the rower with its stroke animation (assets/models/eight.glb, rower.glb).
- Seagull, buoys, floating leaves and lily pads, and the drawn eight used when WebGL is unavailable: drawn in code
  (race-real/; gull, leaves and pads after pulfrich_canal/, buoy lines and water look from pulfrich_towpath_v2/).
- Race commentary lines (race-real/commentary.json), read by the browser's own speech voice.
