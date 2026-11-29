// Cambridge's boat, moved by the boat physics engine (physics/: per-triangle hydrodynamics, rigid body, crew and
// oars). The race reads speed, heading and sideways position from here: nothing about the turning is scripted. Each
// blade catches, slips through the water and pushes on its pin; the hull's yaw comes from the torque of those forces
// (and the hull's own resistance to turning), so a stroke out of time turns the boat by as much as that stroke's
// blades push, a missed stroke lets the far side swing it round, and a hard stroke turns it more than a light one.
//
//   const pb = createPhysicsBoat();
//   pb.reset(drift);                  on the start line, still (drift: the boat's current, -10..10)
//   pb.stroke(power);                 one stroke of YOUR side (Space or a phone), power 0..1 (Space = 0.7)
//   pb.update(dt, mode);              mode: 'wait' (before the start), 'race', 'paddle' (after the finish)
//   pb.speedK, pb.yaw, pb.lateral     outputs, see update()
//   pb.phaseNear, pb.phaseFar         stroke phases for the drawn/3D oars, in eight.js's cycle
//   pb.collide(side, along)           an impact with the bank (+1) or the buoys (-1): restitution + friction
//   pb.scrape(dt, k)                  drag (scraping along a limit, touching Oxford)
//   pb.rateSpm, pb.farSpm, pb.turnResist   inputs read live (your measured rate, the far side's, the hull's grip)
//   pb.agility                         input read live: the Responsiveness dial, 0 = a real eight .. 1 = TUNE .. 1.5
//   pb.turnBoost                       input read live: the Angular acceleration dial, x TUNE.steerAcc
//   pb.farStrength                     input read live: the far side's blade force multiplier (TUNE.farStrength)
//   pb.straighten                      input read live: the Self-straightening dial, 0..1 (x TUNE.straightenK)
//   pb.straightSpm, pb.uRef            inputs read live: the rate x power that rows straight (steering's zero) and the
//                                      speed that counts as cruising (speedK 1); TUNE's by default, the broom's own in
//                                      broom mode (main.js: the broom is rowed at about twice a real eight's rate)
//
// Mapping to the race:
//  - Your side is the engine's player side (y < 0, towards the camera). Each stroke() starts one stroke cycle;
//    between strokes your rowers hold at frontstops (engine 'hold'), so one Space press = one stroke. A stroke asked
//    for during the recovery hurries the recovery and follows on at once.
//  - The far side is the engine's AI side at farSpm. The boat's current (drift) changes its power a little, so the
//    boat keeps turning unless you row a little faster or slower to hold your line.
//  - Heading: the engine's yaw (+ = bow away from the camera, as eight.yaw). The cox's rudder (a soft limit) keeps it
//    within about ±TUNE.maxYawDeg, so the race never shows the boat end-on to the camera.
//  - Speed: the engine's surge, averaged over about a stroke (a real eight surges ±20 % within every stroke, which
//    would make the river's depth wobble). speedK = that / TUNE.uRef, so a clean race cruises at speedK 1.
//  - Sideways: the engine's lateral position, scaled by TUNE.latScale into the race's river.
//  - Roll is locked: nobody falls in (the race can't draw a capsize).
//  - Agility (a game boat, livelier than a real eight; all scaled by pb.agility): TUNE.yawGain makes the heading answer a stroke ~6x sooner,
//    TUNE.turnAssist cancels part of the hull's yaw damping so an uneven stroke turns it about twice as far, and
//    TUNE.surgeGain gets it up to speed sooner after the start or a bump (only below cruise, so the speed, and the
//    river's depth, wobble no more than before).
// The engine steps at a fixed 1/480 s; this module makes no per-frame allocations.
import { Simulation, makeMesh, prepareCustomMesh } from '../physics/index.js';

// The numbers to tune (exported so the console can change them; reset() picks up the hull and far-side ones).
export const TUNE = {
  farSpm: 30,            // the far side's stroke rate (the race sets pb.farSpm live from its settings)
  yawTrim: 0.004,        // rad/s²: constant yaw trim (rigging) so that rowing in time at 30/min goes straight
  uRef: 6.1,             // m/s: a clean race (in time with the far side at 30/min, normal strokes) cruises here -> speedK 1
  clarkeScale: 0.25,     // the hull's yaw resistance (1 = the engine's default): lower = turns more readily
  maxYawDeg: 30,         // the cox's rudder holds the heading inside this
  rudderK: 3.0, rudderC: 1.6,   // 1/s², 1/s: rudder stiffness and damping beyond the limit
  latScale: 2.5 / 5.85,  // race metres per engine metre sideways (2.5 m/s across the river at 90°, at cruise)
  speedTau: 1.6,         // s: averaging of the surge for speedK
  spacePower: 0.7,       // stroke() power that means a normal stroke (engine power 1)
  nearForce: 1.5,        // your side's blade force x this
  farStrength: 1.5,      // the far side's blade force x this: = a normal stroke of yours (Space = power 1 x nearForce),
                         // so both sides pull alike and rowing in time with the far side goes straight (pb.farStrength)
  farBlade: 1.15,        // x the far side's blade drag (pb.farBlade): what makes each of its strokes pull harder (the
                         // water's drag on the blade, not the crew's strength, sets the force at these rates). 1.15 at
                         // 30/min: a little more per stroke than yours (471 vs 462 N·s), which rows straight in time
  straightenK: 2,        // 1/s²: the self-straightening pull towards heading 0 at 100% (pb.straighten; the dial's 30%
                         // straightens a 15° turn to ~2° in about 15 s of rowing in time; 100% fights the steering hard)
  straightenC: 2,        // its damping, x sqrt(stiffness) (the hull's own yaw damping adds to it)
  minSpm: 16, maxSpm: 120,         // the broom camera's judges row at 40-110 a minute (calibration, 2026-11-29)
  paddleSpm: 20, paddlePower: 0.25,
  driftPower: 0.04,      // far-side power change per drift unit (-10..10); negative = stronger far side = towards you
                         // (drift 5 ≈ rowing 3 a minute off the far side's rate to hold your line)
  yawGain: 6,            // x the engine's yaw acceleration (and the trim): higher = the heading answers faster
  turnAssist: 0.6,       // 1/s: cancels this much of the hull's yaw damping (bigger turns from the same uneven stroke)
  steerAcc: 0.25,        // rad/s²: yaw acceleration per 100% of your rate x power above straightSpm, at Angular acceleration 1x
  steerAway: 2,          // x the steering when you row faster than straight (away from the camera)
  straightSpm: 30,       // your rate that goes straight: the far side's (main.js sets pb.straightSpm to its live rate)
  surgeGain: 2.5,        // x the engine's gain in forward speed while below boostBelow x uRef (fading in over the
  boostBelow: 0.85,      // last quarter of uRef): gets up to speed sooner after the start or a bump, cruise untouched
  restitution: 0.6,     // collisions with the bank / buoys: how much of the speed INTO the limit comes back out
  friction: 0.3,         // ... and the friction there: forward speed lost = friction x the normal impulse (Coulomb)
};
const TIP = 0.12;                        // fraction of the drive spent moving the blades from frontstops to the catch
const DRIVE = 0.36, WAIT = 0.93;         // eight.js's cycle: drive fraction, frontstops

// A racing shell as a closed mesh (the engine needs a watertight hull): 17.6 m long, 0.62 m beam, elliptic plan, a
// flat deck for the seats and a round bottom. +x = bow, +z = up, metres.
export function shellMesh({ L = 17.6, B = 0.62, D = 0.42, nx = 44, na = 14 } = {}) {
  const pos = [], idx = [];
  const ring = na + 1;                                      // bottom arc from starboard deck edge to port deck edge
  for (let i = 1; i < nx; i++) {
    const x = -L / 2 + (L * i) / nx, f = Math.sqrt(Math.max(0, 1 - ((2 * x) / L) ** 2));
    const hw = (B / 2) * f, d = D * Math.pow(f, 0.6);
    for (let k = 0; k <= na; k++) {
      const a = Math.PI * (k / na);                         // 0 = starboard edge, π = port edge
      pos.push(x, -hw * Math.cos(a), D - d * Math.sin(a));
    }
  }
  const nr = nx - 1, bow = pos.length / 3, stern = bow + 1;
  pos.push(L / 2, 0, D * 0.75, -L / 2, 0, D * 0.75);
  const v = (r, k) => r * ring + (k % ring);
  for (let r = 0; r < nr - 1; r++) {
    for (let k = 0; k < ring; k++) {                        // ring is closed: the deck joins the last and first point
      const a = v(r, k), b = v(r, k + 1), c = v(r + 1, k + 1), e = v(r + 1, k);
      idx.push(a, e, c, a, c, b);
    }
  }
  for (let k = 0; k < ring; k++) {
    idx.push(stern, v(0, k), v(0, k + 1));
    idx.push(bow, v(nr - 1, k + 1), v(nr - 1, k));
  }
  return prepareCustomMesh(makeMesh(pos, idx));         // welded, checked watertight, faces outward
}

const CONFIG = {
  scale: 1,
  mass_model: { type: 'mass', mass: 96, distribution: 'shell' },
  dof: { yaw: true, pitch: false, roll: false },
};

// the engine's drive fraction at a stroke rate (as its strokeState)
const driveFrac = (rate) => Math.min(0.5, Math.max(0.3, 0.82 / (60 / Math.max(1, rate))));

// engine stroke phase -> eight.js's phase (drive 0..DRIVE, recovery DRIVE..WAIT, frontstops WAIT..1 then catch)
function toEightPhase(phase, rate) {
  const D = driveFrac(rate);
  if (phase >= D) return DRIVE + ((phase - D) / (1 - D)) * (WAIT - DRIVE);
  const c = phase / D;
  return c < TIP ? WAIT + (1 - WAIT) * (c / TIP) : (DRIVE * (c - TIP)) / (1 - TIP);
}

export function createPhysicsBoat() {
  const shell = shellMesh(), mesh = { pos: Array.from(shell.pos), idx: Array.from(shell.idx) };
  let sim = null, lat0 = 0, acc = 0, farPower = 1;
  let holding = true, phase = 0, pending = false, power = 1;
  const out = {
    sim: null, speedK: 0, surge: 0, yaw: 0, yawRate: 0, lateral: 0, phaseNear: WAIT, phaseFar: WAIT,
    nearForce: 0, farForce: 0,                              // N: the blades' push on each side right now (HUD)
    rateSpm: TUNE.farSpm,                                   // inputs, read every update
    farSpm: TUNE.farSpm,
    turnResist: TUNE.clarkeScale,
    agility: 1,                                             // the Responsiveness dial: 0 = a real eight, 1 = TUNE's gains
    turnBoost: 1,                                           // the Angular acceleration dial: x TUNE.steerAcc
    straightSpm: TUNE.straightSpm,                          // rate x power (strokes/min, power 1 = normal) that rows straight
    farStrength: TUNE.farStrength,                          // the far side's crew strength (caps its blade force)
    farBlade: TUNE.farBlade,                                // the far side's blade drag: how hard each of its strokes pulls
    straighten: 0,                                          // the Self-straightening dial, 0..1 (x TUNE.straightenK)
    uRef: TUNE.uRef,                                        // m/s that counts as cruising (speedK 1)
    reset(drift = 0) {
      farPower = 1 - drift * TUNE.driftPower;
      sim = new Simulation({ ...CONFIG, mesh, hydro: { clarkeScale: out.turnResist }, stroke: { ai_rate: out.farSpm, ai_power: farPower * out.farStrength } });
      sim.user.external = true;
      sim.ai.phase = 0;
      lat0 = sim.xc[1]; acc = 0;
      holding = true; phase = 0; pending = false; power = 1;
      out.sim = sim; out.speedK = 0; out.surge = 0; out.yaw = 0; out.yawRate = 0; out.lateral = 0;
      out.nearForce = out.farForce = 0;
      out.phaseNear = out.phaseFar = WAIT;
    },
    stroke(p = TUNE.spacePower) {
      power = Math.max(0.2, Math.min(1.5, p / TUNE.spacePower));
      if (holding) { holding = false; phase = 0; } else pending = true;
    },
    update(dt, mode) {
      if (mode === 'wait') return;                          // on the start line: nothing moves
      const rateSpm = Math.max(TUNE.minSpm, Math.min(TUNE.maxSpm, out.rateSpm));
      const paddling = mode === 'paddle';
      sim.cfg.hydro.clarkeScale = out.turnResist;
      sim.user.external = !paddling;                        // after the finish both sides paddle on their own
      if (paddling) {
        sim.user.hold = false; sim.user.rate = TUNE.paddleSpm; sim.user.power = TUNE.paddlePower;
        sim.ai.rate = TUNE.paddleSpm; sim.ai.power = TUNE.paddlePower;
      } else { sim.ai.rate = out.farSpm; sim.ai.power = farPower * out.farStrength; }
      sim.ai.blade = paddling ? 1 : out.farBlade;
      const D = driveFrac(rateSpm);
      // agility gains for this frame, scaled by the Responsiveness dial (0 = none, 1 = TUNE's values)
      const ag = Math.max(0, out.agility);
      const yawGain = 1 + (TUNE.yawGain - 1) * ag, turnAssist = TUNE.turnAssist * ag, surgeGain = 1 + (TUNE.surgeGain - 1) * ag;
      // steering by your strokes (the Angular acceleration dial): a yaw acceleration in proportion to how far your
      // stroke rate x power is above (turn away from the camera) or below (towards) pb.straightSpm. Your rate is the
      // race's measured one, which changes at every stroke and falls while a stroke is overdue, so one extra, late or
      // missed stroke turns the boat at once, with no swing within each stroke. The engine's crew is power-limited
      // (above ~23/min more strokes hardly add push), so without this rowing faster barely turns the boat away.
      // The current (drift) moves the balance as it moves the far side's power.
      // Turning away gets TUNE.steerAway x as much: rowing slower already turns the engine's boat towards you.
      const rel = (out.rateSpm * power) / (out.straightSpm * farPower) - 1;
      // self-straightening (the dial): a spring pulling the heading back to 0 (level on the screen, along the course)
      // with critical damping, so a turned boat swings back without overshooting and keeps no leftover angle
      const kS = paddling ? 0 : TUNE.straightenK * Math.max(0, out.straighten), cS = TUNE.straightenC * Math.sqrt(kS);
      const steer = paddling ? 0 : TUNE.steerAcc * Math.max(0, out.turnBoost) * (rel > 0 ? TUNE.steerAway * rel : rel);
      acc += Math.min(dt, 0.1);
      while (acc >= sim.dt) {
        if (!paddling) {
          if (!holding) {
            const hurry = pending && phase >= D ? 1.35 : 1;
            phase += ((rateSpm * hurry) / 60) * sim.dt;
            if (phase >= 1) {
              if (pending) { phase -= 1; pending = false; } else { holding = true; phase = 0; }
            }
          }
          sim.user.hold = holding; sim.user.phase = phase; sim.user.rate = rateSpm; sim.user.power = power * TUNE.nearForce;
        }
        const q0 = sim.qd[0], c0 = Math.cos(sim.eul[0]), s0 = Math.sin(sim.eul[0]);
        const u0 = sim.v[0] * c0 + sim.v[1] * s0;
        sim.step();
        // agility: the step's change of yaw rate and of forward speed, x the gains (a game hull that answers faster
        // than a real one; the speed and turn rate it settles at are the same)
        const psi = sim.eul[0], cps = Math.cos(psi), sps = Math.sin(psi);
        const dU = sim.v[0] * cps + sim.v[1] * sps - u0;
        if (dU > 0 && u0 < TUNE.boostBelow * out.uRef) {    // speeding up while still slow: the start, after a bump
          const g = Math.min(1, (TUNE.boostBelow * out.uRef - u0) / (0.25 * out.uRef));
          const du = (surgeGain - 1) * g * dU;
          sim.v[0] += du * cps; sim.v[1] += du * sps;
        }
        // yaw trim (rigging), and the cox's rudder beyond the heading limit: a spring-damper on the yaw rate
        const lim = (TUNE.maxYawDeg * Math.PI) / 180;
        const over = psi > lim ? psi - lim : psi < -lim ? psi + lim : 0;
        const rudder = (over ? -TUNE.rudderK * over - TUNE.rudderC * sim.qd[0] : 0) + turnAssist * sim.qd[0] - kS * psi - cS * sim.qd[0];
        const steerNow = over * steer > 0 ? 0 : steer;      // the cox holds the limit: steering can't push past it
        sim.qd[0] = q0 + yawGain * (sim.qd[0] - q0 + TUNE.yawTrim * sim.dt) + (rudder + steerNow) * sim.dt;
        sim.updateOmega();
        acc -= sim.dt;
      }
      sim.events.length = 0;
      const psi = sim.eul[0], u = sim.v[0] * Math.cos(psi) + sim.v[1] * Math.sin(psi);
      out.surge = u;
      out.speedK += (Math.max(0, u) / out.uRef - out.speedK) * Math.min(1, dt / TUNE.speedTau);
      out.yaw = psi; out.yawRate = sim.qd[0];
      out.lateral = (sim.xc[1] - lat0) * TUNE.latScale;
      let fn = 0, ff = 0;
      for (let i = 0; i < sim.crew.length; i++) {
        const p = sim.crew[i];
        if (p.side < 0) fn += p.bladeForce; else ff += p.bladeForce;
      }
      out.nearForce = fn; out.farForce = ff;
      out.phaseNear = holding && !paddling ? WAIT : toEightPhase(sim.user.phase, sim.user.rate);
      out.phaseFar = toEightPhase(sim.ai.phase, sim.ai.rate);
    },
    // The race keeps the boat inside its river: at a limit it moves the lateral origin so the engine's position and
    // the race's agree.
    clampLateral(raceLateral) { lat0 = sim.xc[1] - raceLateral / TUNE.latScale; out.lateral = raceLateral; },
    // A collision with a limit, resolved as a rigid-body impact at the point that touches. side +1 = the near bank
    // (its face points +y, away from the camera), -1 = the buoys (face -y). along = where the touching point is, m
    // from the centre along the hull (+ = towards the bow). If that point is moving into the limit, an impulse along
    // the face's normal sends it back out at TUNE.restitution of its speed; because it acts off-centre it also swings
    // the hull away (a bow that hits is pushed back off). Friction at the contact takes forward speed in proportion
    // to that impulse (Coulomb), so a glancing touch costs little and a head-on hit a lot. Uses the engine's own mass,
    // added mass and yaw inertia (pitch and roll are locked, so only sway, surge and yaw respond). No allocations.
    // Returns the normal impulse (N·s), 0 if the point was already moving away.
    collide(side, along) {
      const psi = sim.eul[0], cps = Math.cos(psi), sps = Math.sin(psi);
      const rx = along * cps;                               // contact point from the centre of mass, world x
      const vn = side * (sim.v[1] + sim.w[2] * rx);         // its speed along the face's normal (< 0: into the limit)
      if (vn >= 0) return 0;
      const MA = sim._MA, m = sim.mass, Izz = sim._Iw[8];
      const a = m + MA[0], b = MA[1], d = m + MA[4], det = a * d - b * b;
      const kYY = a / det, kXY = -b / det, kXX = d / det;   // inverse of the translational mass (with added mass)
      const J = (-(1 + TUNE.restitution) * vn) / (kYY + (rx * rx) / Izz);
      const Jy = side * J;
      // friction: along the limit's face (world x), against the motion there, at most enough to stop it; applied at
      // the centre (no yaw from it)
      const u = sim.v[0];
      const Jx = -Math.sign(u) * Math.min(TUNE.friction * J, Math.abs(u) / kXX);
      sim.v[0] += kXX * Jx + kXY * Jy;
      sim.v[1] += kXY * Jx + kYY * Jy;
      sim.qd[0] += (rx * Jy) / Izz;
      sim.updateOmega();
      return J;
    },
    // Scraping along a limit (or touching Oxford): extra drag, k = fraction of the speed lost per second.
    scrape(dt, k) {
      const f = Math.max(0, 1 - k * dt);
      sim.v[0] *= f; sim.v[1] *= f;
    },
  };
  return out;
}
