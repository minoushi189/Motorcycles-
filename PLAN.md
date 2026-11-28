# Pulfrich Arcade: team plan (3 people)

**Already working in the starter:** pendulum demo, depth maths (self-tested), smooth loop, cross-window messages,
race starter (3 test boats at +4 / 0 / −4 cm, Space to row), reveal screen starter. Run it first: `python3 -m http.server 8000`.

## First 30 minutes (everyone)
- [ ] Pull main, run locally, open pendulum/ fullscreen, hold the grey filter over one eye: everyone sees the ball swing in a circle. Swap eyes: it reverses.
- [ ] Open race/ and reveal/ (second window/screen): white boat floats in front, blue behind, green moves towards you when you press Space.
- [ ] Make 3 paddles (cardboard + 1-3 layers of smoke-grey report cover over one eyehole). Find the darkness that works best.

## Person A: Depth science (shared/, calibrate/, pendulum/)
1. **Calibrate page:** bank-card rectangle → pxPerCm; pen-tip-at-5-cm eye-delay test → eyeDelayMs; which eye has the filter; big result "Your left eye is 13 ms late". Save to config.
2. **Path planner** (shared/planner.js): desired depth over time → smooth on-screen path that stays visible (see CLAUDE.md). Test page plotting planned x(t) and resulting depth.
3. **Intro (30 s):** pendulum → objects floating out of the screen → title "Pulfrich Arcade". This is the judge's wow opener.
4. Own smoothness: test on the demo laptop/screen, keep slowFrames at 0.

## Person B: The race (race/)
1. Replace the starter with the real scene: side-view Thames, towpath, landmarks scrolling, player boat with rowing speed → depth.
2. Hazards at depths (swans, barge, Hammersmith Bridge piers) using A's planner (start with fixed speeds until it exists); depth-aware collisions.
3. Oxford hoverboat: 10 s running / 10 s down (flat, "REBOOTING"), overtakes.
4. Race flow: start, 60 s, finish line, "swap eyes" moment, results + leaderboard (localStorage, try/catch).
5. Publish 'race' messages for reveal/; trigger cox events.

## Person C: Input, reveal and show (tracker/, reveal/, cox/, pi/)
1. **Reveal screen:** polish the split view (flat vs top-down depth), live formula line ("your boat: 46 cm/s sideways → 4 cm in front"), Oxford status.
2. **Cox:** write 10+ lines per event in cox/lines.json; wire subtitles + voice with B.
3. **Arm tracker** (Sunday morning): MediaPipe Pose, right wrist vs shoulder, detect strokes, publish 'stroke' {power}. Keep Space fallback.
4. Paddles for the stage final (30-50), Devpost, backup video. Fan via Pi only if everything else is done (pi/README.md).

## Claude Code prompts (start each session with "Read CLAUDE.md and PLAN.md.")
- **A1:** "Build calibrate/ as described: bank-card pxPerCm, eye-delay test with a pen tip 5 cm from the screen, filter-eye choice; save via shared/config.js; show the result big."
- **A2:** "Build shared/planner.js: given a desired depth z(t) and constraints, return a smooth on-screen x(t) using velocityForDepth that stays on screen; add planner-test/ plotting the plan and resulting depth."
- **A3:** "Build intro/: a 30 s fullscreen sequence (pendulum, objects drifting out of and into the screen, title). Time-based, zero slow frames."
- **B1:** "Rewrite race/ as a side-view Thames race per CLAUDE.md: player speed → depth via shared/depth.js, scrolling landmarks, keep Space input and the 'race' publish."
- **B2:** "Add hazards at set depths with depth-aware collisions; use shared/planner.js if present, else fixed speeds."
- **B3:** "Add Oxford's hoverboat (10 s running at fixed depth, 10 s down: stops, goes flat, REBOOTING countdown), 60 s race, finish, swap-eyes prompt, results and leaderboard."
- **C1:** "Expand reveal/: split view flat vs top-down depth, live formula line, Oxford status, big readable labels."
- **C2:** "Write cox/lines.json (10+ lines per event, overexcited Cambridge cox, roast rowing not people) and hook cox.say() into race events with subtitles."
- **C3:** "Build tracker/: webcam + MediaPipe Pose (model saved locally), right wrist vs right shoulder, detect strokes, publish 'stroke' {power, rateSpm} on the 'pulfrich' channel; show the skeleton and stroke count."

## Milestones
- **M1 (now + 30 min):** everyone sees the pendulum circle.
- **M2 (end of today):** real race playable with Space: speed changes depth, hazards, Oxford breakdowns; reveal screen live.
- **M3 (Sunday +1.5 h):** calibration, intro, cox voice, arm tracker (or keep Space).
- **Sunday +2.5 h: FEATURE FREEZE.** Backup video, Devpost, rehearse twice.

## Demo (2 min)
Lens on → pendulum circle → swap eye, it reverses → "your left eye is 13 ms late" → race (speed is depth) → Oxford sinks into the screen when it breaks → swap eyes at the finish → turn to the reveal screen.
Pitch: "A 3D boat race that costs £1, needs one grey lens, and only works because your eyes are out of sync."
