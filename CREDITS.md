# Credits
Every open-source library, model and image used (CamHack rule).

## Libraries
- three.js r186 (vendor/three-r186/: three.module.js, three.core.js, GLTFLoader, SkeletonUtils, BufferGeometryUtils,
  LICENSE): MIT, (c) 2010-2026 three.js authors. Renders race-real's 3D boats and rowers.
- Google MediaPipe tasks-vision 1.2.3 (vendor/mediapipe-tasks-vision-1.2.3/: JS bundle + wasm) and the Pose
  Landmarker lite model (tracker/models/pose_landmarker_lite.task): Apache 2.0, (c) Google LLC. https://mediapipe.dev
  Pose tracking for the rowing camera (tracker/).
- onnxruntime-web 1.30.0 (vendor/onnxruntime-web-1.30.0/: ort.webgpu.bundle.min.mjs, ort-wasm-simd-threaded.asyncify
  .mjs/.wasm, LICENSE.txt): MIT, (c) Microsoft Corporation. https://onnxruntime.ai Runs the broomhead detector on the
  phone (tracker/broom-phone.js).
- qrcode-generator 2.0.4 (vendor/qrcode-generator-2.0.4/), for the phone pairing QR code: MIT, (c) 2009 Kazuhiko Arase.
  "QR Code" is a registered trademark of DENSO WAVE INCORPORATED.

## Images (assets/, used by race-real/ and pulfrich_towpath_v2/)
- Park2 cube map (assets/park2/), the far bank, sky and reflections: Emil Persson ("Humus"), CC BY 3.0, via the
  three.js examples (github.com/mrdoob/three.js, examples/textures/cube/Park2). Attribution required.
- waternormals.jpg (assets/textures/water/), the water ripples: from the three.js examples
  (examples/textures/waternormals.jpg); three.js is MIT. The texture's own licence is not confirmed.

## Models
- Broomhead detector (tracker/models/broomhead-320.onnx): Ultralytics YOLO11n (AGPL-3.0, (c) Ultralytics,
  https://github.com/ultralytics/ultralytics), fine-tuned by the team on our own broom footage (brooomstick branch,
  tracker/weights/broomhead_still) and exported to ONNX at 320 px.

## Made by the team
- 3D models of the coxed eight and the rower with its stroke animation (assets/models/eight.glb, rower.glb).
- Seagull, buoys, floating leaves and lily pads, and the drawn eight used when WebGL is unavailable: drawn in code
  (race-real/; gull, leaves and pads after pulfrich_canal/, buoy lines and water look from pulfrich_towpath_v2/).
- Race commentary lines (race-real/commentary.json) and their recordings (commentary_mp3/*.mp3).
  Recording source: TODO (which text-to-speech voice or tool, and its licence).
- Object-boat physics engine (physics/), the object scanner's outline finding and asymmetry test (scan/).
- Ready-made object boats' 3D models (assets/objects/pen.glb, candy_cane.glb; made in Blender)
  and their pictures (assets/objects/*.png, rendered from the models).
- Wooden fork model (assets/objects/fork.glb, birch textures; exported with trimesh), turned to metres and y-up for
  scan/preload.mjs. Source: TODO (who made it, licence).
- Banana model (assets/objects/banana.glb, peel textures; exported with trimesh), raced upright as modelled.
  Source: TODO (who made it, licence).
- Main menu background (assets/menu/race.jpg): a frame rendered by race-real/ (the Park2 photo above, and the team's
  3D boats).
- Varsity masthead lettering (assets/brand/varsity.png): Varsity's own logo, used with Varsity's permission; the
  letters were cut out of the logo (background removed, recoloured ink) for the main page and the race's cards.
