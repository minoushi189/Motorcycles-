OVERRIDES: see docs/3d-overrides.md (it wins on any conflict).
Pulfrich Arcade 3D look-dev spec
Nov 28, 2026 · @Jacob
Goal and art direction
Build race3d/: a side-on view of the Thames at golden hour that looks photoreal-lite. Use photoscanned CC0 textures and a real HDRI sky, three.js reflective water, and boats built in code. This pass ignores the Pulfrich glasses; keep the side-on camera and keep boat speeds coming from shared/depth.js, so it plugs back in later.
• Look: warm low sun behind the far bank and long reflections. Wet stone embankments, dark water with bright sun glints, crisp white wakes. Calm colours, high contrast.
• Rule exception: three.js r186 is vendored in vendor/three-r186/ and used only by race3d/. Add this to the hard rules in CLAUDE.md before starting.
• Who downloads what: Claude Code's sandbox usually cannot reach asset sites, and Sketchfab needs a login. A teammate downloads the files in the asset manifest below into assets/_incoming/. Claude Code then optimises them and wires them in.
Game references (techniques only; no game files are used):
Game
Take this
Sea of Thieves
Teal tint where light shines through wave crests, a big low-sun highlight, foam where objects cut the surface
Subnautica
Reflections carry most of the look; tune them first
Dredge
Limited palette, distance fog, moody dusk
BBC Boat Race footage
Camera height, splash rhythm and oar timing of a real eight on the Putney–Mortlake course
Asset manifest
Every asset below is CC0 or MIT except the swan, which is CC-BY and needs its licence checked before use. Download the stated resolution only; the optimised file goes to the repo path shown.
Scene element
Asset
Licence
Download
Repo path
Sky and lighting (primary)
Venice Sunset (Poly Haven): sunset, river, town
CC0
HDR, 2K
assets/hdri/venice_sunset_2k.hdr
Sky alternatives
Evening Field, Golf Course Sunrise (lake, mist), Near the River 01
CC0
HDR, 1K each for A/B tests
assets/hdri/
Water surface
three.js Water.js + waternormals.jpg
MIT
from the r186 package
vendor/three-r186/, assets/textures/water/
Embankment wall
Stone Brick Wall 001
CC0
1K, glTF or JPG (diffuse, normal GL, rough, AO)
assets/textures/embankment/
Waterline (wet, mossy)
Brick Moss 001 or Mossy Brick
CC0
1K
assets/textures/waterline/
Towpath
Cobblestone Floor 001 or Pavement 05
CC0
1K
assets/textures/towpath/
Bridge piers
Medieval Blocks 03
CC0
1K
assets/textures/piers/
Far-bank warehouses and boathouses
Geometry: Kenney City Kit (Industrial) and City Kit (Commercial). Textures: Medieval Red Brick or Mixed Brick Wall
CC0
glTF; textures 1K
assets/models/buildings/
Background boats, barge, launches
Kenney Watercraft Kit, 40+ models
CC0
glTF zip, 1.7 MB
assets/models/watercraft/
Trees (far bank)
Quaternius Textured LowPoly Trees, 45 models; or Poly Haven Tree Small 02 for realism (5M tris: bake to a billboard or simplify hard)
CC0
FBX/OBJ zip, 11 MB; Poly Haven glTF 1K
assets/models/trees/
Swans
Swan Cygnus by Stephengury, 17.9k tris
CC-BY in Sketchfab search; check on the page
Sketchfab login, glTF
assets/models/swan/
Hull, oars, rowers' kit
ambientCG PBR sets: pick a painted-plastic, a carbon-fibre-like and a fabric material
CC0
1K JPG
assets/textures/boats/
Rowing eights, Oxford hoverboat, Hammersmith Bridge
Built in code. No free racing shell or Hammersmith model exists; free bridge models are other bridges or paid
n/a
n/a
race3d/props/
Why these: Poly Haven textures are photoscanned and CC0, and their 1K sets are small enough for web. Venice Sunset already holds a river and buildings at sunset, so its reflections in the water look right without extra scenery.
Folder layout and vendoring
Everything loads from same-origin static files through one importmap; no CDN, no bundler.
race3d/
  index.html          importmap + canvas + HUD overlay canvas
  main.js             boot: load assets, warm up shaders, start shared/loop.js
  view3d.js           scene, camera, renderer; reads race state each frame
  water.js            Water.js setup + Gerstner waves + foam/wakes
  lighting.js         HDRI env, sun light matched to HDRI, fog, tone mapping
  post.js             EffectComposer: bloom, SMAA, output
  props/eight.js      procedural rowing eight + oar animation
  props/hoverboat.js  procedural Oxford hoverboat
  props/bridge.js     procedural Hammersmith Bridge
  env/banks.js        embankment, towpath, buildings, trees
  assets.js           single manifest of every file path + loader
assets/
  _incoming/          raw downloads (git-ignored)
  hdri/ textures/ models/   optimised files only
vendor/three-r186/
  LICENSE
  build/              whole folder
  examples/jsm/       only the add-ons listed below
<script type="importmap">
{ "imports": {
    "three": "../vendor/three-r186/build/three.module.js",
    "three/addons/": "../vendor/three-r186/examples/jsm/"
} }
</script>
Add-ons to copy from the r186 package (npm pack three@0.186.0, unpacked outside the repo); check each path exists in r186:
• objects/Water.js, objects/Sky.js (Sky is the fallback if the HDRI is dropped)
• loaders/GLTFLoader.js, loaders/KTX2Loader.js, the HDR loader (HDRLoader.js or RGBELoader.js, whichever r186 ships)
• libs/basis/ (KTX2 transcoder) and libs/meshopt_decoder.module.js
• postprocessing/EffectComposer.js, RenderPass.js, UnrealBloomPass.js, SMAAPass.js, OutputPass.js and the shader files they import
• Run grep -h "^import" vendor/three-r186/examples/jsm/**/*.js: every import must resolve to a vendored file.
Also add .nojekyll at the repo root, and assets/_incoming/ to .gitignore.
Implementation phases
Build in this order. Lighting comes first because good light makes grey boxes look good; every later phase is judged under it. Each phase ends with a screenshot in race3d/README.md and a check that the debug overlay still shows zero slow frames.
1.  Scaffold and vendor. Importmap page, assets.js manifest, a loading screen with a progress bar, and the debug overlay (fps, slowFrames, worst frame ms, renderer.info.render.calls, triangles).
    ◦ Done when: an empty scene runs offline, and DevTools Network shows only same-origin requests.
2.  Lighting. Load the HDRI with PMREM as scene.environment and scene.background. Add one DirectionalLight at the HDRI's sun direction, warm colour, one 2048 shadow map fitted tightly to the race lane. Use AgX or ACES tone mapping, exposure about 0.8–1.0, and exponential fog coloured from the HDRI horizon.
    ◦ Done when: grey placeholder boxes on a grey plane already look like a sunset photo.
3.  Water. Water.js plane covering the river, reflection target 512, waternormals.jpg tiled small, sunDirection and sunColor from the lighting module, deep teal-brown waterColor (the Thames is murky), distortionScale around 2–3.
    ◦ Add 4–6 Gerstner waves in the vertex shader (small amplitude; it's a river). Brighten wave crests facing the sun with a teal tint, the Sea of Thieves trick.
    ◦ Foam: white rings where hulls and piers cut the surface (depth-texture comparison), plus a V-shaped wake trail mesh behind each boat whose UVs scroll with distance travelled and fade with age.
    ◦ Done when: the sun's reflection streaks across the water toward the camera and boats leave visible wakes.
4.  Hero boats (in code). Eight: a long, very narrow hull (lathe or extruded shape), riggers, 8 rowers from capsules with a cox, 16 oars. Oars follow a stroke cycle (catch, drive, finish, recovery) driven by the rowing input's stroke rate. Blades feather flat on recovery. Splash particles at each catch.
    ◦ Hull materials from the ambientCG sets: glossy painted plastic, Cambridge blue for the player, contrasting colours for the rivals.
    ◦ Oxford hoverboat: sleek hull, emissive underside strip for bloom, hover-skirt spray particles, and a visible stop and sink animation when it breaks down.
    ◦ Done when: a close-up of the player's eight reads instantly as a rowing eight.
5.  Environment. Near side: towpath strip in cobblestone and an embankment wall, with wet moss texture at the waterline. Far side: embankment, a row of Kenney buildings retextured with Poly Haven brick, and trees behind.
    ◦ Hammersmith Bridge in code: two towers, chains as tube geometry hanging in curves, hangers and a deck. Painted green with gold trim; piers in Medieval Blocks 03.
    ◦ Kenney barge and launches moored or drifting; 2–3 swans bobbing near the bank.
    ◦ Instance every repeated mesh (trees, windows, hangers).
    ◦ Done when: a wide shot reads as a London riverside.
6.  Post-processing. RenderPass, then UnrealBloomPass (threshold high, so only the sun, glints and hoverboat glow), then SMAA, then OutputPass. Optional light vignette. No motion blur, no SSAO.
    ◦ Done when: bloom on/off is a clear upgrade and the frame budget still holds.
7.  Polish and warm-up. renderer.compile(scene, camera) plus 3 hidden frames before the start gun. Camera gently tracks the player's boat, side-on. Toggle ?debug for the overlay.
    ◦ Done when: a 2-minute race shows zero slow frames on the demo laptop.
Performance budget and asset pipeline
Target 60 fps with zero slow frames at 1080p on the demo laptop's integrated GPU, so a frame must finish well inside 16.7 ms. The numbers below are starting budgets to tune on the real machine.
Item
Budget
Total download for race3d/
< 25 MB
HDRI
one 2K .hdr (1K if load time hurts)
PBR textures
1K, converted to KTX2 (ETC1S for colour, UASTC for normals)
Triangles on screen
< 300k
Draw calls
< 150 (instancing for repeats)
Shadow maps
one, 2048, tight frustum
Water reflection target
512 (drop to 256 if over budget)
Pixel ratio
Math.min(devicePixelRatio, 1); try 1.25 only if budget allows
GPU frame time
< 10 ms, leaving headroom for GC and the OS
Asset pipeline (Claude Code runs this on assets/_incoming/; the tools are MIT and installed at dev time only):
• FBX/OBJ to glTF in Blender (manual step by the teammate if needed).
• npx @gltf-transform/cli optimize in.glb out.glb --texture-compress ktx2 --compress meshopt --texture-size 1024. KTX2 encoding needs KTX-Software installed; if it is missing, fall back to --texture-compress webp.
• simplify the Poly Haven tree and the swan to the triangle budget, or render the tree to a billboard texture.
• Allocation rules from CLAUDE.md still apply: no per-frame new, module-scope scratch vectors, all materials and textures created before the race starts.
Credits and licence checklist
CC0 needs no credit, but credit everything anyway; CC-BY (the swan) legally requires it. Only list what actually ships.
[ ] Swan: open the Sketchfab page logged in and confirm the licence is CC-BY and the model is downloadable. If not, use a different CC0/CC-BY swan or build a simple one in code.
[ ] Each Poly Haven and ambientCG page: note the exact asset name for credits.
[ ] Kenney and Quaternius zips: keep their licence text files in assets/models/<pack>/.
[ ] vendor/three-r186/LICENSE present; MIT headers kept in any modified add-on.
[ ] No game assets, game screenshots or Shadertoy code in the repo.
## 3D view (race3d/)
- three.js r186: MIT, (c) 2010-2026 three.js authors. Includes Water.js, Sky.js, loaders, post-processing add-ons and waternormals.jpg.
- HDRI: <name> by <author>, Poly Haven (polyhaven.com), CC0.
- Textures: Stone Brick Wall 001, Brick Moss 001, Cobblestone Floor 001, Medieval Blocks 03, Medieval Red Brick, Poly Haven, CC0.
- Boat materials: <names>, ambientCG (ambientcg.com), CC0.
- Watercraft Kit and City Kits by Kenney (kenney.nl), CC0.
- Textured LowPoly Trees by Quaternius (quaternius.com), CC0.
- Swan Cygnus by Stephengury (Sketchfab), CC BY 4.0 (link to the model page).
- Rowing eights, Oxford hoverboat and Hammersmith Bridge: built in code by the team.
- Look inspired by public talks on Sea of Thieves (Rare) and Subnautica (Unknown Worlds). No game assets used.
Sources: Poly Haven licence, Kenney Watercraft Kit, Quaternius Textured LowPoly Trees, ambientCG licence summary, three.js LICENSE.
Claude Code prompt
Export this doc as Markdown to docs/3d-lookdev.md in the repo, drop the downloaded files into assets/_incoming/, then paste this. Run one phase per session so each can be reviewed.
Read CLAUDE.md, PLAN.md and docs/3d-lookdev.md.

We are building race3d/: a side-on 3D view of the Thames race that looks photoreal-lite at golden hour. Ignore the Pulfrich glasses for this pass, but keep the side-on camera and keep boat speeds coming from shared/depth.js.

First, add this line under Hard rules in CLAUDE.md:
"Exception: race3d/ may use three.js r186 vendored in vendor/three-r186/ (MIT). Nothing else imports it."

Then do PHASE <N> of "Implementation phases" in docs/3d-lookdev.md, and only that phase:
- Use the asset paths in "Asset manifest". Raw downloads are in assets/_incoming/; optimise them with the pipeline in "Performance budget and asset pipeline" and write results to the listed repo paths. If a file I need is missing, list it and stub it with a placeholder rather than fetching from the internet.
- Follow the folder layout and importmap in "Folder layout and vendoring" exactly. Relative paths only, so it works on GitHub Pages.
- Stay inside the budgets table. Zero per-frame allocations. Create every material and texture before the race starts.
- Do not edit shared/ or race/ without asking me.
- When done: run it with python3 -m http.server, confirm DevTools Network shows only same-origin requests, report fps, worst frame ms, draw calls and triangles from the debug overlay, add a screenshot note to race3d/README.md, and update CREDITS.md for any asset now shipped.
Phase 0 (scaffold and vendor) needs network access for npm pack three@0.186.0; if the sandbox blocks npm, a teammate runs that one command and commits the vendor/ folder.