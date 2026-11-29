// Cambridge's eight, moved by the boat physics engine (physics/: hydrodynamics, rigid body, crew and oars).
// The race reads speed, heading and sideways position from here instead of its own simple rules.
//
//   const pb = createPhysicsBoat();
//   pb.reset();                       on the start line, still
//   pb.stroke(power);                 one stroke of YOUR side (Space or a phone), power 0..1 (Space = 0.7)
//   pb.update(dt, mode);              mode: 'wait' (before the start), 'race', 'paddle' (after the finish)
//   pb.speedK, pb.yaw, pb.lateral     outputs, see update()
//   pb.phaseNear, pb.phaseFar         stroke phases for the drawn/3D oars, in eight.js's cycle
//   pb.push(side), pb.scrape(dt, k)   contact with the bank (+1) or the buoys (-1)
//
// Mapping to the race:
//  - Your side is the engine's player side (y < 0, starboard = towards the camera). Each stroke() starts one stroke
//    cycle; between strokes your rowers hold at frontstops (engine 'hold'), so one Space press = one stroke. A stroke
//    asked for during the recovery hurries the recovery and follows on at once (like eight.js did).
//  - The far side is the engine's AI side, at FAR_SPM. The drift setting changes its power a little, so the boat
//    keeps turning unless you row faster or slower to hold your line.
//  - Heading: the engine's yaw (+ = bow away from the camera, as eight.yaw). The cox's rudder (soft limit) keeps it
//    within about ±TUNE.maxYawDeg, so the race view never shows the boat side-on to the camera.
//  - Speed: the engine's surge, averaged over about a stroke (a real eight surges ±20 % within every stroke, which
//    would make the scenery's depth wobble). speedK = that / TUNE.uRef, so a clean race cruises at speedK 1 like before.
//  - Sideways: the engine's lateral position, scaled by TUNE.latScale into the race's river.
//  - Roll is locked: nobody falls in (the race can't draw a capsize).
// The engine steps at a fixed 1/480 s; this module keeps no per-frame allocations.
import { Simulation, makeMesh, prepareCustomMesh } from '../physics/index.js';

// The numbers to tune (exported so a test page or the console can change them; reset() picks up hull/far-side ones).
export const TUNE = {
  farSpm: 30,            // the far side's stroke rate
  farBalance: 1.0,       // far-side power (1 = normal); the far side's own strength
  yawTrim: 0.004,        // rad/s²: constant yaw trim (rigging) so that rowing in time at 30/min goes straight
  uRef: 5.85,            // m/s: a clean race (in time at 30/min, normal strokes) cruises here -> speedK 1
  clarkeScale: 0.25,     // engine's hull yaw resistance (1 = the engine's default): lower = turns more readily on uneven rowing
  maxYawDeg: 30,         // the cox's rudder holds the heading inside this
  rudderK: 3.0, rudderC: 1.6,   // 1/s², 1/s: rudder stiffness and damping beyond the limit
  latScale: 2.5 / 5.85,  // race metres per engine metre sideways (keeps the race's old sideways pace: 2.5 at cruise)
  speedTau: 1.6,         // s: averaging of the surge for speedK
  spacePower: 0.7,       // stroke() power that means a normal stroke (engine power 1)
  minSpm: 16, maxSpm: 44,
  paddleSpm: 20, paddlePower: 0.25,
  driftPower: 0.02,      // far-side power change per drift unit (-10..10); negative drift = stronger far side = towards the bank
  bumpKeep: 0.25,        // fraction of the forward speed kept after a bump
};
export const FAR_SPM = TUNE.farSpm;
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
  stroke: { ai_rate: FAR_SPM, ai_power: 1 },
};

// engine stroke phase -> eight.js's phase (drive 0..DRIVE, recovery DRIVE..WAIT, frontstops WAIT..1 then catch)
function toEightPhase(phase, rate) {
  const D = Math.min(0.5, Math.max(0.3, 0.82 / (60 / Math.max(1, rate))));
  if (phase >= D) return DRIVE + ((phase - D) / (1 - D)) * (WAIT - DRIVE);
  const c = phase / D;
  return c < TIP ? WAIT + (1 - WAIT) * (c / TIP) : (DRIVE * (c - TIP)) / (1 - TIP);
}

export function createPhysicsBoat({ drift = 0 } = {}) {
  const mesh = shellMesh();
  let sim = null, lat0 = 0, acc = 0;
  let holding = true, phase = 0, pending = false, power = 1, rateSpm = TUNE.farSpm;
  const out = {
    sim: null, speedK: 0, surge: 0, yaw: 0, lateral: 0, phaseNear: WAIT, phaseFar: WAIT,
    rateSpm: TUNE.farSpm,                                   // your measured stroke rate (set by the race)
    reset() {
      sim = new Simulation({ ...CONFIG, mesh: { pos: mesh.pos, idx: mesh.idx }, hydro: { clarkeScale: TUNE.clarkeScale }, stroke: { ai_rate: TUNE.farSpm, ai_power: TUNE.farBalance - drift * TUNE.driftPower } });
      sim.user.external = true;
      sim.ai.phase = 0;
      lat0 = sim.xc[1]; acc = 0;
      holding = true; phase = 0; pending = false; power = 1;
      out.sim = sim; out.speedK = 0; out.surge = 0; out.yaw = 0; out.lateral = 0;
      out.phaseNear = out.phaseFar = WAIT;
    },
    stroke(p = TUNE.spacePower) {
      power = Math.max(0.2, Math.min(1.5, p / TUNE.spacePower));
      if (holding) { holding = false; phase = 0; } else pending = true;
    },
    update(dt, mode) {
      if (mode === 'wait') return;                          // on the start line: nothing moves
      rateSpm = Math.max(TUNE.minSpm, Math.min(TUNE.maxSpm, out.rateSpm));
      const paddling = mode === 'paddle';
      sim.user.external = !paddling;                        // after the finish both sides paddle on their own
      if (paddling) { sim.user.hold = false; sim.user.rate = TUNE.paddleSpm; sim.user.power = TUNE.paddlePower; sim.ai.rate = TUNE.paddleSpm; sim.ai.power = TUNE.paddlePower; }
      acc += Math.min(dt, 0.1);
      while (acc >= sim.dt) {
        if (!paddling) {
          const D = Math.min(0.5, Math.max(0.3, 0.82 / (60 / rateSpm)));
          if (!holding) {
            const hurry = pending && phase >= D ? 1.35 : 1;
            phase += ((rateSpm * hurry) / 60) * sim.dt;
            if (phase >= 1) {
              if (pending) { phase -= 1; pending = false; } else { holding = true; phase = 0; }
            }
          }
          sim.user.hold = holding; sim.user.phase = phase; sim.user.rate = rateSpm; sim.user.power = power;
        }
        sim.step();
        // yaw trim (rigging), and the cox's rudder beyond the heading limit: a spring-damper on the yaw rate
        const psi = sim.eul[0], lim = (TUNE.maxYawDeg * Math.PI) / 180;
        const over = psi > lim ? psi - lim : psi < -lim ? psi + lim : 0;
        const yawAcc = TUNE.yawTrim + (over ? -TUNE.rudderK * over - TUNE.rudderC * sim.qd[0] : 0);
        if (yawAcc) { sim.qd[0] += yawAcc * sim.dt; sim.updateOmega(); }
        acc -= sim.dt;
      }
      sim.events.length = 0;
      const psi = sim.eul[0], u = sim.v[0] * Math.cos(psi) + sim.v[1] * Math.sin(psi);
      out.surge = u;
      out.speedK += (Math.max(0, u) / TUNE.uRef - out.speedK) * Math.min(1, dt / TUNE.speedTau);
      out.yaw = psi;
      out.lateral = (sim.xc[1] - lat0) * TUNE.latScale;
      out.phaseNear = holding && !paddling ? WAIT : toEightPhase(sim.user.phase, sim.user.rate);
      out.phaseFar = toEightPhase(sim.ai.phase, sim.ai.rate);
    },
    // Contact with a limit: side +1 = the near bank, -1 = the buoys (far). The race keeps the boat inside its river by
    // shifting the lateral origin, and the hull loses most of its speed (a real knock, through the engine).
    clampLateral(raceLateral) { lat0 = sim.xc[1] - raceLateral / TUNE.latScale; out.lateral = raceLateral; },
    bump(side) {
      const psi = sim.eul[0], cps = Math.cos(psi), sps = Math.sin(psi);
      const u = sim.v[0] * cps + sim.v[1] * sps;
      const m = sim.mass;
      // lose most of the forward speed; the lateral knock at the bow pushes it away from the limit (side +1 = near
      // bank on the -y side, so the push is +y)
      sim.applyImpulse(sim.xc[0], sim.xc[1], sim.xc[2], -m * u * (1 - TUNE.bumpKeep) * cps, -m * u * (1 - TUNE.bumpKeep) * sps, 0);
      sim.applyImpulse(sim.xc[0] + 6 * cps, sim.xc[1] + 6 * sps, sim.xc[2], 0, side * m * 0.25, 0);
    },
    // Scraping along a limit (or touching Oxford): extra drag, k = fraction of the forward speed lost per second.
    scrape(dt, k) {
      const f = Math.max(0, 1 - k * dt);
      sim.v[0] *= f; sim.v[1] *= f;
    },
  };
  out.reset();
  return out;
}
