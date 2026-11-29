// Minimal integration example: no demo UI, renderer, art or config files. Run: npm run example
// 1) a caller-supplied closed mesh (a 12 × 2.4 × 1.2 m pontoon, built here as plain arrays), 2) the built-in banana.
import { Simulation, box } from '../index.js';

function run(label, config, seconds = 30) {
  const sim = new Simulation(config);
  console.log(`${label}: ${sim.crew.filter((p) => p.role === 'rower').length} rowers, mass ${sim.mass.toFixed(0)} kg, draft ${sim.ho.draft.toFixed(3)} m`);
  sim.user.external = true;                       // the app drives the player's side
  const frame = 1 / 60;                           // the app's render frame
  let acc = 0;
  for (let f = 0; f < seconds * 60; f++) {
    acc += frame;
    while (acc >= sim.dt) {                       // fixed physics step, decoupled from the frame rate
      sim.user.phase = (sim.ai.phase + (sim.ai.rate / 60) * sim.dt) % 1;   // e.g. a player rowing in time
      sim.user.power = Math.max(0.35, 1.0 - 2.5 * sim.eul[0] - 3 * sim.w[2]);   // steer: heading ψ (rad), yaw rate (rad/s)
      sim.user.lean = 0;
      sim.step();
      acc -= sim.dt;
    }
    for (const e of sim.events) if (e.type === 'fall') console.log(`  rower ${e.id} fell in at t=${e.t.toFixed(2)} s`);
    sim.events.length = 0;                        // consume events once per frame
    if (f % 300 === 299) {
      const t = sim.tel;
      // app update: position = sim.o (hull reference point), rotation = sim.R (row-major 3×3), both z-up world
      console.log(`  t=${t.t.toFixed(1)} s  x=${sim.o[0].toFixed(1)} m  speed ${t.speed.toFixed(2)} m/s  heading ${t.heading_deg.toFixed(2)}°  roll ${t.roll_deg.toFixed(2)}°  crew ${t.crew}`);
    }
  }
  return sim;
}

const pontoon = box(12, 2.4, 1.2, [24, 6, 3]);    // { pos: Float64Array, idx: Uint32Array }
const a = run('custom mesh', {
  mesh: { pos: Array.from(pontoon.pos), idx: Array.from(pontoon.idx) },
  scale: 1,
  mass_model: { type: 'shell', areal_density: 60 },
  water: { rho: 1000, g: 9.81, nu: 1.05e-6 },
});
const b = run('built-in banana', { asset: 'banana', target_length: 17, ballast: { mass: 2300, pos: [0, 0, -1.58] } });
const ok = [a, b].every((s) => Number.isFinite(s.tel.speed) && s.tel.speed > 1 && Math.abs(s.tel.heading_deg) < 5);
console.log(ok ? 'example OK' : 'example FAILED');
process.exitCode = ok ? 0 : 1;
