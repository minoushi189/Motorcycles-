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

## Rebuild: realistic Cambridge (stages)
- **Stage 1: map data and river.** OpenStreetMap downloaded once (`tools/fetch_osm.sh`, Overpass, ODbL) and
  projected to metres by `tools/build_osm.py` into `race3d/data/cambridge.json` (1.0 MB): the real River Cam
  centreline from Silver Street to the Midsummer Common boathouses (2684 m; race 26 m → 2450 m), real bank
  distances every 2 m, 13 water polygons, 28 real bank lines, 2440 buildings, 412 green spaces, 2542 roads/paths,
  954 trees, landmark positions. The river is cut out of the ground with a stencil mask of the OSM water polygons;
  lawns/meadows/woods/roads are merged per material; mossy stone walls follow the real bank lines. Boats steer
  inside the real banks. Autumn HDRI (Poly Haven, CC0) for sky, light and haze; AgX tone mapping. Water patched
  (at runtime, vendored file untouched) to murky green-brown with limited reflection. CC0 Poly Haven textures
  fetched by `tools/fetch_polyhaven.py`, stored as WebP (17 MB incl. HDRI). `?debug` now shows GPU frame time
  (WebGL timer query); `?exp=noreflect,noshadow,nobg,noground,nowater` switch features off for profiling;
  `?at=<m>` jumps along the course.

- **Stage 2: buildings and landmarks.** 2,440 OSM buildings extruded from real footprints and heights
  (`env/buildings.js`): limestone (colleges/chapels), Cambridge brick, red-brick boathouses; hipped slate roofs on
  rectangular footprints, flat lead elsewhere; procedural windows in the wall shader; merged per material in 520 m
  tiles (layer 1: skipped by the water reflection pass). Hand-modelled at their real OSM positions
  (`env/bridges.js`, `env/landmarks.js`): Mathematical Bridge (timber tangent/radial truss), King's Bridge, Clare
  Bridge (3 arches, stone balls), Garret Hostel Bridge (concrete hump), Trinity Bridge (3 arches), Kitchen Bridge,
  Bridge of Sighs (covered Gothic gallery), Magdalene and Victoria Avenue (cast iron), plus a plain footbridge for
  every other OSM bridge over the course (Silver Street, Jesus Green, Fort St George, Cutter Ferry, Elizabeth Way);
  King's College Chapel on its OSM footprint (12 bays, buttresses, pinnacles, 4 corner turrets, great windows);
  boathouse balconies and club flags; moored punt rafts at the Mill Pond, King's, Trinity Hall and Quayside.
  Lanes funnel into the centre arch at bridges with river piers and around punt rafts; the chase camera dips
  under each bridge's real clearance. `?look=x,z,h` aims the camera at a point (screenshots); `?bench` and
  `?bench=move` time GPU cost per feature in one page load.

## Missing assets
- Water normal map: generated in code (the three.js `waternormals.jpg` from a teammate has unclear authorship).
- Teammate assets not used (licence): Park2 cube map (Humus, custom non-CC licence), waternormals.jpg (unknown).
