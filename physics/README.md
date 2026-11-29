# physics/: object-boat physics engine

An everyday object (or any closed mesh) floats as the hull of a rowing boat. One side of the crew is AI, the other is
the player. Uneven or out-of-sync rowing makes it yaw and roll, and a big enough roll makes rowers slip off.

The engine is plain ES modules with **no dependencies, no DOM, no rendering, and no file or network access**. It runs
in Node (≥ 18) and in browsers. Your app supplies the geometry (or picks a built-in generator), the inputs, and all
rendering, scenery and controls.

## Imports

```js
import { Simulation } from './physics/index.js';          // or './physics/sim.js'
// optional: createScenario, runScript (scripted player), buildAssetMesh, box, meshFromGLB, prepareCustomMesh, weld, ...
```

Internal import graph (complete): `index.js` → `sim.js`, `scenario.js`, `assets.js`, `mesh.js`. `sim.js` → `mesh.js`,
`assets.js`, `hydro.js`. `assets.js` → `mesh.js`. The repo-root `package.json` sets `"type": "module"`. Copy that setting
if you vendor `physics/` elsewhere, or rename the files to `.mjs`.

## Units and frame

SI units: metres, kg, seconds, newtons, radians inside, degrees in config and telemetry fields named `*_deg`. The world
frame is **z-up, right-handed**: x = river direction (the boat moves +x), y = port/left, z = up. The still water
surface is z = 0. If your renderer is y-up (three.js, Unity, …), convert once at your boundary, e.g. (x, y, z) →
(x, z, −y). For three.js the pose matrix is `[[r00, r02, −r01, ox], [r20, r22, −r21, oz], [−r10, −r12, r11, −oy]]`.

Player side is **y < 0** (side −1, "near"), AI side is y > 0 (side +1).

## Inputs: the config object

Everything is optional except geometry. Unlisted fields take the defaults in `sim.js` (`DEFAULTS`).

| field | meaning |
|---|---|
| `mesh` | **caller-supplied hull**: `{ pos: [x,y,z, …], idx: [a,b,c, …] }`, a closed 2-manifold (each edge shared by exactly two triangles). Long axis +x, up +z. Units are whatever `scale` turns into metres. Validated, and it throws if not watertight. Weld first with `prepareCustomMesh(makeMesh(pos, idx))`. A binary glTF can be turned into one with `meshFromGLB(arrayBuffer)` (y-up → z-up handled). |
| `asset`, `asset_params` | built-in generator instead of `mesh`: `banana`, `cup`, `apple`, `ruler`, `phone`, `key`, `box` (real-world sizes) |
| `scale`, `target_length` | `"fit"` (default): scale uniformly so the longest side = `target_length` m (17). Or a number (1 = mesh is in metres) |
| `orientation_deg` | `[roll, pitch, yaw]` applied to the mesh at load |
| `mass_model` | `{type:'shell', areal_density kg/m²}`, `{type:'solid', density kg/m³}` or `{type:'mass', mass kg, distribution:'solid'|'shell'}` |
| `ballast` | `{ mass kg, pos [x,y,z] m in the body frame }` or null |
| `water` | **environment**: `{ rho kg/m³, g m/s², nu m²/s }` (default 1000, 9.81, 1.05e-6). Still water only, no waves or current |
| `hydro` | drag/damping coefficients (`CpFront`, `CpBack`, `formFactor`, `heaveZeta`, `rollZeta`, `clarkeScale`, …) |
| `dof` | `{yaw, pitch, roll}`, default pitch locked |
| `crew` | seating and oar parameters (`max_rowers` 8, `cox`, masses, `grip_deg` 20, …). `max_rowers: 0, cox: false` gives no crew |
| `stroke` | `{ ai_rate spm, ai_power }` |
| `initial` | `{ roll_deg, yaw_deg, speed m/s }` |
| `dt` | fixed step in s (default 1/480) |

`configs/*.json` are ready-made examples: `banana` (smile-up with keel ballast), `banana_side` (natural pose),
`phone` and `ruler`. Their `look`, `camera` and `render` blocks are hints for a renderer and the engine ignores them.
The only exception is `render.duration`, which `runScript` uses as its default end time. Load the JSON however your app
likes (`fetch`, `import … with { type: 'json' }`, `readFileSync`) and pass the object.

## Running it

```js
const sim = new Simulation(config);   // builds the hull, seats the crew, settles the initial draft
sim.user.external = true;             // your input layer sets the player's phase each step

let acc = 0;
function onFrame(frameDt) {           // your render loop, any frame rate
  acc += Math.min(frameDt, 0.1);
  while (acc >= sim.dt) {
    sim.user.phase = playerPhase;     // 0..1 stroke phase (0 = catch). Or set sim.user.hold = true to wait at frontstops
    sim.user.rate  = playerRateSpm;   // strokes per minute
    sim.user.power = playerPower;     // ~0..1.7 (1 = normal)
    sim.user.lean  = playerLeanM;     // lateral CoG offset of the player's rowers, m (+ = towards +y)
    // sim.user.blade / sim.ai.blade: x that side's blade drag (default 1). The water's drag usually limits the blade
    // force, not power, so this is what makes one side's strokes pull harder.
    sim.step();
    acc -= sim.dt;
  }
  updateMyObjects(sim);
}
```

- The AI side (`sim.ai = { phase, rate, power, blade }`) advances by itself. You may change `rate`/`power`/`blade`.
- If `sim.user.external` is false, the player's phase also advances by itself at `sim.user.rate`.
- Don't freeze `user.phase` mid-stroke. The slide would hold a constant acceleration. Use `user.hold` instead.
- The engine is deterministic: the same config and inputs give the same trajectory. Keep stepping at `sim.dt`.
- To start at cruising speed, step ~20–25 s off-screen first (see `createScenario` for a steering scripted player).

## Reading the state

| field | content |
|---|---|
| `sim.o` | hull reference point (mesh bounding-box centre) in world, m. Use as the object position |
| `sim.R` | row-major 3×3 rotation, body → world. World point = `o + R·p_body` |
| `sim.renderMesh` | the hull in the body frame after orientation and scale: `{pos, idx}`. Draw it with `o`, `R` |
| `sim.tel` (also returned by `step()`) | `t, speed, surge, sway` m/s, `heading_deg, yawrate_dps, roll_deg, rollrate_dps, heave` m, `crew, crewNear, crewFar, sync` (−1..1), `draft, maxSeatTilt, gripDeg` |
| `sim.crew[i]` | `role` ('rower'/'cox'), `side` (−1 player, +1 AI), `onboard`, `seat`, `normal`, `cg` (body frame); world `seatW, pinW, handleW, bladeW`; `theta` oar angle rad, `drive`, `tau` (0..1 within drive/recovery), `slide` m, `bladeIn`, `bladeForce` N |
| `sim.swimmers[]` | fallen crew in world: `id, pos, vel, inWater` |
| `sim.events[]` | `{type: 'catch'|'extract'|'fall'|'splash', t, pos, side, id}`. Read, then clear with `sim.events.length = 0` |
| `sim.ho` | last hydro output: `F, T, Ths, Fbuoy, Vsub, Awp, draft`, waterline segments `wl` (x1 y1 z1 x2 y2 z2 × `nwl`) |
| `sim.eul`, `sim.w`, `sim.v`, `sim.xc` | yaw/pitch/roll rad, angular velocity, COM velocity, COM position |

Analysis: `sim.gzCurve([0, 5, 10])` gives the righting lever vs roll, and `Simulation.findRestPose(config)` searches
for stable crewed poses.

## Example, tests and tools

```sh
npm run example                                   # physics/examples/minimal.mjs: custom mesh + built-in banana, no UI
npm test                                          # 13 acceptance tests (mass, hydrostatics, roll, stability, crew, force balance)
node physics/tools/force_balance.mjs              # player/AI force ratio needed to row straight
node physics/tools/restpose.mjs configs.json      # roll scan for stable crewed poses
node physics/tools/scenario_run.mjs configs.json  # headless scripted run, telemetry + falls
```

Performance (Node): 8 steps (one 60 fps frame) on a 5.4k-triangle hull take ~0.8–1.6 ms on average. Hulls above
`max_physics_tris` (6000) are decimated for the physics, and `renderMesh` keeps full detail.
