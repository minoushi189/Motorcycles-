# race3d/: 3D Boat Race on the Cam

Spec: `docs/3d-lookdev.md`, with `docs/3d-overrides.md` winning on any conflict.
three.js r186 is vendored in `vendor/three-r186/` and only race3d/ imports it (see CLAUDE.md).
Run `python3 -m http.server 8000` in the repo root and open http://localhost:8000/race3d/ (add `?debug` for the overlay).

## Phases
- **Phase 0: vendor three.js r186.** `npm pack three@0.186.0`; copied `LICENSE`, the whole `build/` and only the
  add-ons the spec lists (Water, Sky, GLTF/KTX2/HDR/RGBE loaders, basis transcoder, meshopt decoder, EffectComposer,
  RenderPass, UnrealBloomPass, SMAAPass, OutputPass), plus everything they import (25 JS files). Every import
  resolves to a vendored file. `waternormals.jpg` is not in the npm package (it has no `examples/textures/`).

- **Phase 1: scaffold.** Importmap page on vendored r186 (no CDN, system fonts), `assets.js` manifest + loader
  (only requests files listed in `assets/index.json`, so missing files never 404; regenerate with
  `python3 tools/scan_assets.py`), loading screen with progress bar, `?debug` overlay (fps, slow frames, worst frame
  ms, draw calls and triangles summed over every pass), front-on chase camera (15 m back, 4 m up, sway, smoothed).
  The approved page's water, Sky lighting, boats and race logic are ported into `main.js`, `view3d.js`,
  `lighting.js`, `water.js`, `race.js`, `hud.js`, `props/`, `env/banks.js`. Course on the Cam: 1000 m, 18 m wide,
  gentle bends (`course.js`). Swans removed. Banks merged per 150 m chunk and rowers/oars instanced to stay in
  the draw-call budget; every shader (including hidden smoke) is compiled before the start.
  Headless Chrome check (1600×900, this laptop): 60 fps, 0 slow frames, worst frame 21.7 ms over 25 s,
  69 draw calls (93 with breakdown smoke), 139k triangles, only same-origin requests, no console errors.

## Missing assets
Nothing has been downloaded into `assets/_incoming/` yet, so every manifest asset is missing; each uses a placeholder.
- `assets/textures/water/waternormals.jpg`: not in the npm package (normal map generated in code instead).
- `assets/hdri/kloofendal_48d_partly_cloudy_puresky_2k.hdr` (daylight, the default `SKY`): Sky.js daylight used instead.
- `assets/hdri/venice_sunset_2k.hdr` (golden hour): Sky.js used instead.
