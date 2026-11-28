# Pulfrich Arcade (CamHack 2026, theme: Mismatch)

A side-view 3D boat race. The judge holds a dark grey filter over ONE eye; that eye sees ~10-15 ms late, so anything
moving SIDEWAYS on screen is seen in two places by the two eyes and the brain reads it as depth (the Pulfrich effect).
Faster sideways motion = more depth; direction decides in front of or behind the screen; still objects look flat.
Game mechanic: SPEED IS DEPTH. The judge rows (arm tracked by webcam, or Space key) to change their boat's speed and
therefore its depth, to dodge hazards at different depths and beat Oxford's hoverboat, which breaks down every 10 s
(stops moving → goes flat and sinks into the screen). A second screen shows "what's on screen" vs "what your brain builds".

## Hard rules
- Plain JavaScript ES modules + HTML Canvas 2D. No build step, no frameworks, no paid APIs, no runtime network.
- Hosted as static files (GitHub Pages or python3 -m http.server). Libraries/models saved in the repo.
- SMOOTH MOTION IS EVERYTHING: requestAnimationFrame, time-based motion via shared/loop.js, no per-frame allocations in hot paths,
  no heavy effects. Any dropped frame breaks the 3D. stats.slowFrames must stay at 0 in normal play. Never teleport an
  object mid-screen; wrap off-screen only.
- Depth is ONLY produced through shared/depth.js (velocityForDepth / depthForVelocity). Never hand-tune pixel speeds.
- Sideways speed must change gradually (eased), otherwise depth jitters. Rowing input sets a target speed (shared/input.js).
- Keyboard fallback always works (Space = one stroke).
- Credit open source in CREDITS.md.

## Shared modules (Person A owns; others import, don't edit without asking)
- shared/config.js: eyeDelayMs, viewDistCm, eyeGapCm, pxPerCm, filterEye; loadConfig/saveConfig (localStorage, try/catch).
- shared/depth.js: gap/velocity/depth conversions, cm↔px. In front: gap = e·z/(D−z); behind: gap = e·|z|/(D+|z|); speed = gap/delay.
  Filter on LEFT eye → leftward motion appears in front.
- shared/loop.js: startLoop(update(dt, t, stats)) with fps and slowFrames.
- shared/canvas.js: fullscreenCanvas() (DPR-aware, F = fullscreen).
- shared/channel.js: BroadcastChannel 'pulfrich' publish/subscribe between windows of the same browser.
- shared/input.js: createRowingInput() → smoothed speed 0..1 from 'stroke' messages or Space.
- shared/planner.js (to build): the "3D-to-2D motion compiler" (see below).

## Messages (BroadcastChannel 'pulfrich')
- tracker → race: {type:'stroke', power:0..1, rateSpm}
- race → reveal: {type:'race', widthCm, objects:[{id, kind, xCm, zCm}], playerZ, oxfordStatus:'running'|'down', score} at 15 Hz
- calibrate → all: {type:'config'} after saving (pages reload config)
- race → cox (same page): call cox.say(event) directly

## Path planner (the clever algorithm, Person A)
Input: an object's desired depth over time z(t) plus constraints (stay on screen, max acceleration, smoothness).
Output: an on-screen x(t) whose velocity gives that depth via velocityForDepth, choosing direction and wrap points so the
object stays visible and moves smoothly. Use it for hazards (swans, barges, bridge piers), so their motion is mixed and
depth is only readable with the lens. Optimise by sampling candidate paths and scoring smoothness + on-screen time.

## Race design (Person B)
- Side view from the towpath. Player boat: speed 0..1 → depth -3 cm (slow, behind) to +6 cm (fast, towards you).
- Hazards at set depths (swan near, barge middle, bridge piers behind); collision only if depths overlap (±1 cm) and x overlaps.
- Oxford hoverboat: perfect constant speed (fixed depth) 10 s running; 10 s down (stops → flat, sinks into screen, "REBOOTING 7").
- 60 s race; score = distance × (1 − hits × 0.1) + 100 if ahead of Oxford. Finish: prompt "swap eyes" → everything flips.
- Calm colours, high contrast bright objects on a dark background (the effect is strongest there).

## Cox
- cox/cox.js + cox/lines.json: pre-written lines by event, British speechSynthesis voice, subtitles, no repeats.
- Persona: overexcited Cambridge cox, despises Oxford's hoverboat. Roast the rowing, never the person.

## Commentator (separate from the cox)
- commentator/commentator.js + commentator/script.json: dry BBC-style race commentator, 50 hardcoded lines.
- script.json `oxford` is THE fixed Oxford sequence (same every race: 10 s running / 10 s down ×3, each breakdown has a
  reason). race/ must drive the hoverboat from it (oxfordSegment(comm.oxford, t)) so commentary always matches.
- Timeline lines fire from comm.update(raceT, playerAhead) each frame; race events via comm.say(event) (pre_race,
  player_fast/slow, hit_swan/barge/pier/repeat, near_miss, overtake_us/them, swap_eyes, win/lose with {score}).
  Lines about Oxford breaking down or restarting always go first; a race event can wait up to 3.5 s, and filler lines give way to events.
