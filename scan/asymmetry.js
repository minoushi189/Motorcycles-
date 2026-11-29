// How asymmetrical is an object? Float it as the hull of a rowing eight (the team's physics engine, physics/) and row
// it with both sides perfectly in time. A symmetrical hull keeps its line; a lopsided one turns and heels over.
//
//   const r = await scoreObject(polygon, thicknessRatio, { lengthM, onProgress })  ->
//     { score 0-100 (0 = perfectly symmetrical), drift -10..10 for race-real (+ = pulls away from the camera),
//       yawAsym °/s, rollAsym °, capsized, path: Float32Array [x0, y0, x1, y1, ...] (metres, every 0.25 s),
//       pathMirror (the same for the mirror image), speed m/s, seconds }
//
// polygon: the object's outline seen from above, long axis along x (scan/outline.js gives it, x spanning -1..1).
// thicknessRatio: its height over its length (from the side photo); the hull is the outline extruded that thick.
// An object laid on its long side rests on its broadest face, so it is never taller than it is wide: the thickness is
// capped at the outline's width (very tall, thin hulls would otherwise just tip over, symmetrical or not).
// lengthM: the hull's length in metres. scan/ uses the object's real size scaled up 50 times (1 cm -> 50 cm), so a
// 15 cm phone is a 7.5 m boat; without it the hull is stretched to the length of an eight (17 m).
// The engine seats as many rowers as fit (1.45 m apart, up to 8, where the top is wide and flat enough), rigs an oar
// beyond the edge for each, and settles the hull in the water. That crew layout is returned (crew) for the race.
//
// Why a mirror: an eight's rowers sit alternately left and right, so even a symmetrical hull turns slowly when rowed
// in sync (real eights steer it out with the rudder). Rowing the outline and its mirror image the same way and taking
// half the difference cancels the crew's bias and keeps only the object's own asymmetry: a symmetrical outline scores 0.
import { Simulation, extrude, prepareCustomMesh } from '../physics/index.js';

const SECONDS = 25;          // simulated time per run
const MEASURE_S = 12;        // averaged over the last this many seconds (the start is a sprint from standing)
const PATH_EVERY_S = 0.25;
const CHUNK = 1200;          // engine steps between yields to the page (keeps it responsive)
const YAW_SCALE = 3;         // °/s of turning at which the score reaches ~63
const ROLL_WEIGHT = 3;       // 1° of heel counts as much as 3 °/s... of turning
const DRIFT_PER_DPS = 1.6;   // race drift units per °/s of turning

// Difficulty from the asymmetry score: the more lopsided the object, the higher its score and the harder it is to
// keep straight in the race (its current pulls harder).
export const DIFFICULTY = [
  { name: 'Easy', max: 29, colour: '#7fd6a0', text: 'rows nearly straight on its own' },
  { name: 'Medium', max: 64, colour: '#f2c98d', text: 'pulls to one side: you will have to correct it' },
  { name: 'Hard', max: 100, colour: '#ff7a8a', text: 'pulls hard to one side: a real fight to keep straight' },
];
export const difficultyOf = (score) => DIFFICULTY.find((d) => score <= d.max) || DIFFICULTY[2];

export function hullThickness(polygon, thicknessRatio) {
  let lo = Infinity, hi = -Infinity, xl = Infinity, xh = -Infinity;
  for (const [x, y] of polygon) { lo = Math.min(lo, y); hi = Math.max(hi, y); xl = Math.min(xl, x); xh = Math.max(xh, x); }
  const width = (hi - lo) / (xh - xl);                                  // width over length, seen from above
  return Math.max(0.02, Math.min(width, thicknessRatio || 0.1));        // height over length
}
export function buildHull(polygon, thicknessRatio) {
  let xl = Infinity, xh = -Infinity;
  for (const [x] of polygon) { xl = Math.min(xl, x); xh = Math.max(xh, x); }
  const t = hullThickness(polygon, thicknessRatio) * (xh - xl);
  return prepareCustomMesh(extrude(polygon, t));
}

function simConfig(polygon, thicknessRatio, lengthM) {
  const mesh = buildHull(polygon, thicknessRatio);
  let xl = Infinity, xh = -Infinity;
  for (const [x] of polygon) { xl = Math.min(xl, x); xh = Math.max(xh, x); }
  const size = lengthM > 0 ? { scale: lengthM / (xh - xl) } : { scale: 'fit', target_length: 17 };
  return { mesh: { pos: Array.from(mesh.pos), idx: Array.from(mesh.idx) }, ...size };
}

// Where the engine puts the crew on this hull (body frame: x forward, y left, z up, metres, origin at the hull's
// bounding-box centre), and where the waterline settles. side -1 = the player's side (nearer the camera in the race).
function crewLayout(sim) {
  const r3 = (a) => [+a[0].toFixed(3), +a[1].toFixed(3), +a[2].toFixed(3)];
  const rowers = sim.crew.filter((p) => p.role === 'rower')
    .map((p) => ({ side: p.side, seat: r3(p.seat), pin: r3(p.pinB), outboard: +p.outboard.toFixed(3) }));
  const cox = sim.crew.find((p) => p.role === 'cox');
  return { rowers, cox: cox ? r3(cox.seat) : null, waterZ: +(-sim.o[2]).toFixed(3), scale: +sim.scale.toFixed(4) };
}

async function syncRun(config, onStep) {
  const sim = new Simulation(config);
  const crew = crewLayout(sim);
  sim.user.external = true;
  const steps = Math.round(SECONDS / sim.dt), every = Math.round(PATH_EVERY_S / sim.dt);
  const path = new Float32Array(2 * (Math.floor(steps / every) + 1));
  let yaw = 0, roll = 0, n = 0, falls = 0, maxRoll = 0, k = 0;
  for (let i = 0; i < steps; i++) {
    // the player's side copies the AI exactly: same phase, rate and power, no lean
    sim.user.phase = (sim.ai.phase + (sim.ai.rate / 60) * sim.dt) % 1;
    sim.user.rate = sim.ai.rate; sim.user.power = sim.ai.power; sim.user.lean = 0;
    const tel = sim.step();
    for (const e of sim.events) if (e.type === 'fall') falls++;
    sim.events.length = 0;
    if (!Number.isFinite(tel.roll_deg)) throw new Error('The simulation became unstable for this shape.');
    maxRoll = Math.max(maxRoll, Math.abs(tel.roll_deg));
    if (tel.t > SECONDS - MEASURE_S) { yaw += tel.yawrate_dps; roll += tel.roll_deg; n++; }
    if (i % every === 0) { path[k++] = sim.o[0]; path[k++] = sim.o[1]; }
    if (i % CHUNK === CHUNK - 1) await onStep(i / steps);
  }
  return { yaw: yaw / n, roll: roll / n, falls, maxRoll, path: path.subarray(0, k), speed: sim.tel.speed,
    rowers: crew.rowers.length, crew };
}

export async function scoreObject(polygon, thicknessRatio, { lengthM = 0, onProgress = () => {} } = {}) {
  const mirror = polygon.map(([x, y]) => [x, -y]).reverse();          // reversed to keep it counter-clockwise
  const tick = (base) => (f) => { onProgress(base + f / 2); return new Promise((r) => setTimeout(r, 0)); };
  const a = await syncRun(simConfig(polygon, thicknessRatio, lengthM), tick(0));
  if (!a.rowers) throw new Error('Too small: not even one rower fits on it. Use a longer object (or check its length).');
  const b = await syncRun(simConfig(mirror, thicknessRatio, lengthM), tick(0.5));
  onProgress(1);
  return { ...combine(a, b), thickness: hullThickness(polygon, thicknessRatio), lengthM: lengthM > 0 ? lengthM : 17 };
}

// The same score for a real 3D object (race-real/objects.js, made by scan/preload.mjs from a .glb): mesh = { pos, idx }
// in metres, already in the engine's body frame (long axis +x, z up, centred on its bounding box), so the crew layout
// returned fits the model as drawn. Its mirror image is the mesh reflected across y (winding reversed).
export async function scoreMesh(mesh, { onProgress = () => {} } = {}) {
  const pos = Array.from(mesh.pos), idx = Array.from(mesh.idx);
  const mpos = pos.map((v, i) => (i % 3 === 1 ? -v : v)), midx = idx.slice();
  for (let i = 0; i < midx.length; i += 3) { const t = midx[i + 1]; midx[i + 1] = midx[i + 2]; midx[i + 2] = t; }
  const tick = (base) => (f) => { onProgress(base + f / 2); return new Promise((r) => setTimeout(r, 0)); };
  const run = async (dof, t0, t1) => {
    const a = await syncRun({ mesh: { pos, idx }, scale: 1, ...dof }, tick(t0));
    if (!a.rowers) throw new Error('Too small: not even one rower fits on it.');
    return combine(a, await syncRun({ mesh: { pos: mpos, idx: midx }, scale: 1, ...dof }, tick(t1)));
  };
  let res = await run({}, 0, 0.5);
  // A round or narrow object (a pen) tips over whichever way round it is: its heel then says nothing about its
  // asymmetry, only that it is unstable. Row it again held level (roll locked) and score its turning alone.
  if (res.unstable) res = { ...(await run({ dof: { yaw: true, pitch: false, roll: false } }, 0.5, 0.75)), rollLocked: true };
  onProgress(1);
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); }
  const L = hi[0] - lo[0];
  return { ...res, thickness: (hi[2] - lo[2]) / L, lengthM: L };
}

// A run of the object and one of its mirror image -> the score
function combine(a, b) {
  const yawAsym = (a.yaw - b.yaw) / 2, rollAsym = (a.roll - b.roll) / 2;
  // tipping over counts as asymmetry only when the mirror image stays upright (both tipping = just unstable)
  const capA = a.falls > 0 || a.maxRoll > 25, capB = b.falls > 0 || b.maxRoll > 25;
  const capsized = capA && !capB;
  const s = Math.hypot(yawAsym, ROLL_WEIGHT * rollAsym);
  const score = capsized ? 100 : Math.round(100 * (1 - Math.exp(-s / YAW_SCALE)));
  const drift = Math.max(-10, Math.min(10, Math.round(yawAsym * DRIFT_PER_DPS)));
  return { score, difficulty: difficultyOf(score).name, drift, yawAsym, rollAsym, capsized, unstable: capA && capB,
    path: a.path, pathMirror: b.path, speed: a.speed, rowers: a.rowers, falls: a.falls, seconds: SECONDS, crew: a.crew };
}
