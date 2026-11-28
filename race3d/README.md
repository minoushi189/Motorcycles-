# race3d/: 3D Boat Race on the Cam

Spec: `docs/3d-lookdev.md`, with `docs/3d-overrides.md` winning on any conflict.
three.js r186 is vendored in `vendor/three-r186/` and only race3d/ imports it (see CLAUDE.md).
Run `python3 -m http.server 8000` in the repo root and open http://localhost:8000/race3d/ (add `?debug` for the overlay).

## Phases
- **Phase 0: vendor three.js r186.** `npm pack three@0.186.0`; copied `LICENSE`, the whole `build/` and only the
  add-ons the spec lists (Water, Sky, GLTF/KTX2/HDR/RGBE loaders, basis transcoder, meshopt decoder, EffectComposer,
  RenderPass, UnrealBloomPass, SMAAPass, OutputPass), plus everything they import (25 JS files). Every import
  resolves to a vendored file. `waternormals.jpg` is not in the npm package (it has no `examples/textures/`).

## Missing assets
Nothing has been downloaded into `assets/_incoming/` yet, so every manifest asset is missing; each uses a placeholder.
- `assets/textures/water/waternormals.jpg`: not in the npm package (normal map generated in code instead).
