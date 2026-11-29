// The broom camera's calibration: how a broomhead stroke (tracker/broom-phone.js, YOLO on the phone) becomes a stroke
// of your rowers in the race (race-real/physics-boat.js). Shared by the phone (stroke detection and power) and the race
// (broom mode: the far side, steering and speed). No DOM; plain numbers.
//
// Measured 2026-11-29 in the judging setup: phone in landscape (frames turned 270 degrees), side-on, ~1.5 m from the
// broomhead's path; 212 s of a judge-style session, rowing faster and slower on purpose to steer (115 strokes, 96% of
// frames tracked; calibration/broom-live-20261129-115308.jsonl, not in git). Per stroke: rate median 64/min (p10 43, p90
// 87), time-averaged 56/min; drive 0.47 s and 0.48 m; peak drive speed median 2.17 m/s (p10 1.48, p90 3.28). The head
// traces a loop: low while it moves one way (the drive, blade in the water), lifted on the way back (115/115 strokes).
// Power ~ speed^2 (blade drag); its median and the race's far side, straight point and cruise speed were fitted by
// replaying the session through the physics engine (straight at the natural pace, normal river depth), and the steering
// gain chosen so a deliberate +-8/min turns the boat clearly within ~5 s while ordinary stroke-to-stroke scatter doesn't.
export const BROOM = Object.freeze({
  headM: 0.275,        // the broomhead's width (m): the ruler for metres and m/s (median width of recent full boxes)
  hystM: 0.10,         // m the head must come back before a turning point counts (a catch or the end of a drive)
  driveSign: 0,        // -1 = the drive moves left in the (turned) frame, +1 right, 0 = learn it: the lower-moving way
  learnSamples: 30,    // moving samples each way before the drive direction is learned (until then: left, as measured)
  sendAfterS: 0.20,    // the stroke is sent this long after the catch (or when the drive ends, if sooner)
  earlyRatio: 0.97,    // the fastest speed seen when the stroke is sent (~0.23 s in) is this fraction of the drive's peak (median)
  minPeak: 0.6,        // m/s: slower "drives" are not strokes (fidgeting); the slowest real one was 1.19
  lostResetS: 0.5,     // the head out of sight this long: forget the stroke in progress
  vMed: 2.17,          // m/s: the median drive peak
  pMed: 0.491,         // power sent for a median stroke (the race's scale: Space = 0.7); rows straight at farSpm
  exp: 2,              // power = pMed (peak / vMed)^exp, kept within [minPower, maxPower]
  minPower: 0.14, maxPower: 1.0,
  // the race in broom mode (race-real/main.js)
  farSpm: 56,          // the far side's rate: the session's time-averaged rate (a settings dial, S)
  uRef: 7.66,          // m/s that counts as cruising (speedK 1) at this pace (a real-eight pace cruises at 5.85)
  steerScale: 0.25,    // x the Angular acceleration dial (default 2x -> 0.5x for the broom: broom strokes vary more)
  rateKeep: 0.7,       // rate smoothing: how much of the old rate each stroke keeps
});

// power for a drive whose peak speed is v (m/s)
export const broomPower = (v) => Math.max(BROOM.minPower, Math.min(BROOM.maxPower, BROOM.pMed * (v / BROOM.vMed) ** BROOM.exp));
// the rate x power that rows straight for a far side at farSpm (physics-boat.js straightSpm; power 1 = Space's 0.7)
export const broomStraightSpm = (farSpm) => (farSpm * BROOM.pMed) / 0.7;
