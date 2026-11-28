# 3D overrides (these win over docs/3d-lookdev.md)

## Camera: front-on, not side-on
Third-person chase camera behind and slightly above the player's eight (about 4 m up, 15 m back),
looking down the course, gentle sway, smoothed follow. Oxford must stay in shot (see Oxford).
Lens mode later: anything meant to pop out in 3D moves SIDEWAYS on screen at speeds from
shared/depth.js (velocityForDepth). Boat forward speed still comes from the rowing input.

## Setting: real Cambridge, the River Cam (not the Thames)
The course runs along the Cam through Cambridge. Build the landmarks in code (simplified but
recognisable), in this order along the course:
1. The Backs: green lawns sloping to the water, weeping willows leaning over the river,
   pale limestone college walls, moored wooden punts along the banks.
2. Mathematical Bridge (Queens'): a wooden arched truss footbridge.
3. King's College Chapel visible across the lawns: long Perpendicular Gothic chapel with tall
   windows and four tall corner pinnacles; Clare College beside it.
4. Clare Bridge: stone three-arch bridge with stone balls on the parapets.
5. Bridge of Sighs (St John's): covered stone bridge with Gothic windows.
6. Finish: college boathouses (brick, balconies, college-coloured flags) and Midsummer
   Common meadow on the far side.
The river is narrow (about 15-20 m wide on the Backs): scale everything to that.
Textures: Poly Haven/ambientCG CC0 pale stone/ashlar for colleges, brick for boathouses,
wood for the Mathematical Bridge and punts, grass for lawns. Willows: built in code
(trunk + drooping instanced strands) or a CC0 model; instance every repeat.

## Remove
No swans anywhere. Drop the swan from the asset manifest, credits and code.

## Keep
Keep the original race3d/index.html race logic, ported to the vendored three.js.

## Water (replaces "keep the current water look")
- Less reflective: murky Cam water, not a mirror. Lower sunColor intensity, raise/darken waterColor so the
  base colour dominates, and scale down the reflection term in the Water.js fragment shader if needed
  (keep the MIT header in any modified copy). Small sun glints only.
- More tiny waves, more turbulent: tile the water normals much finer (raise the `size` uniform), raise
  distortionScale moderately, speed up the time scroll a little, and add 2 extra small high-frequency
  Gerstner waves (short wavelength, low amplitude, varied directions) so the surface is choppy and textured
  right up to the camera. Subtle white flecks on crests are welcome.
- Lens mode (later): a gentle constant cross-current so the ripple texture drifts slowly SIDEWAYS across the
  river. Near water moves faster on screen than far water, so the lens turns it into a correct near-to-far
  depth gradient. Drift speed is one setting, 0 in flat mode.
- Budget: no new render targets; reflection target stays 512 (256 if frame time rises).

## Sky
Default: a daylight CC0 Poly Haven HDRI. Make the HDRI a single setting in assets.js so we can
swap to golden hour (Venice Sunset) in one line.

## Oxford: visible and cheating (hardcoded)
- Oxford's hoverboat stays in shot: rubber-band its speed so it is never more than ~60 m ahead,
  never off-screen behind, usually ahead-left of the player.
- Keep the breakdown cycle: 10 s running, 10 s down (stops, sinks low, smoke), then reboots.
- Cheats: a hardcoded list of scripted moves, each with visuals, an effect on the player,
  a cox line and an umpire line ("Umpire: no action taken."):
  1. Rocket boost (afterburner flare, speed burst)
  2. Corner cut (hovers over the towpath/lawn to cut a bend)
  3. Oil slick (player wobbles and slows crossing it)
  4. Decoy punt (inflatable punt launched into the player's lane, must steer round)
  5. Smoke screen (fog cloud over the player's lane for 4 s)
  6. Wash attack (swerves across the player's bow; wake rocks the player)
  7. Bribed umpire (umpire launch drifts into the player's line)
  8. Moved marker (shifts a course buoy so the player's line is wrong)
- No repeats in a session: pick from a shuffle bag; refill only on page reload.
- About one cheat every 15-20 s (3-4 per race), never during the first 8 s or the last 5 s.
- Each cheat lives in race3d/props/cheats.js as {id, name, start(), update(dt), end()} so
  new ones are easy to add. ?debug shows which cheats are left in the bag.
