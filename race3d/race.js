// Race logic. Positions: st.s = metres raced from the start line; the river position is START_S + st.s.
// lat = metres from the real centreline, clamped to the real banks (hull clearance). No per-frame allocation.
import { COURSE, START_S, bankLeft, bankRight } from './course.js';
import { subscribe } from '../shared/channel.js';

const HULL_CLEAR = 2.2;                      // keep the hull this far from the bank (oars may brush it, as on the Cam)
const OX_LANE = -0.42, PLAYER_LANE = 0.32;   // fraction of the bank distance (Oxford left, Cambridge right)
// Obstacles that narrow the lanes (set once at boot): bridge piers in the river and moored punt rafts.
let bridges = [], puntZones = [];
export function setObstacles(b, p) { bridges = b.filter((x) => x.pinch); puntZones = p; }
export const laneLimits = (s, out) => {
  const S = START_S + s;
  let left = bankLeft(S) - HULL_CLEAR, right = bankRight(S) - HULL_CLEAR;
  for (const z of puntZones) { // rafts of moored punts, ramped in over 10 m at each end
    const d = Math.max(z.s0 - s, s - z.s1, 0), k = Math.max(0, 1 - d / 10);
    if (k > 0) { if (z.side > 0) right -= z.depth * k; else left -= z.depth * k; }
  }
  for (const b of bridges) { // piers: funnel into the centre arch (cone over ~25 m)
    const half = b.pinch - 1.1 + Math.max(0, Math.abs(S - b.s) - 4) * 0.45;
    left = Math.min(left, half - b.center); right = Math.min(right, half + b.center);
  }
  out.min = -Math.max(0.4, left);
  out.max = Math.max(0.4, right);
  return out;
};
const lim = { min: 0, max: 0 };
const SPM_WINDOW = 10, SPM_SLOTS = 64;

const coxLines = {
  start: ['Sit ready… attention… GO!'],
  row: ['Long and strong, Cambridge!', 'Lovely rhythm. Keep it there.', 'Drive with the legs!', 'Past King\'s, keep it long!'],
  oxDown: ["Oxford's hoverboat has crashed again. GO GO GO!", 'They are dead in the water. Power ten, NOW!'],
  oxUp: ['They are back up. Do NOT let them through.', 'Rebooted. Typical Oxford.'],
  ahead: ['We are ahead! Eat our wake, Oxford!'],
  behind: ['Oxford are ahead. Unacceptable. Pull!'],
  winCam: ['We have won! Somebody throw me in the Cam!'],
  winOx: ['Oxford win. I need a moment.'],
};
const pick = (k) => { const a = coxLines[k]; return a[Math.floor(Math.random() * a.length)]; };

export function createRace() {
  const st = {
    t: 0, s: 0, lat: 0, v: 0, power: 0, phase: 0,
    ox: { s: 0, lat: 0, v: 0, running: true, timer: 10, phase: 0.3 },
    leader: 'level', done: false, winner: '', coxText: '', coxChanged: true, umpText: '', lastSay: -10,
    auto: true, autoNext: 0, strokes: new Float64Array(SPM_SLOTS), strokeHead: 0, spm: 0,
  };
  const keys = { left: false, right: false };

  function say(k, force) {
    if (!force && st.t - st.lastSay < 3.5) return;
    st.lastSay = st.t; st.coxText = pick(k); st.coxChanged = true;
  }
  function stroke(power = 0.22) {
    if (st.done) return;
    st.power = Math.min(1, st.power + power);
    st.strokes[st.strokeHead] = st.t; st.strokeHead = (st.strokeHead + 1) % SPM_SLOTS;
  }
  function reset() {
    st.t = 0; st.s = 0; st.lat = bankRight(START_S) * PLAYER_LANE; st.v = 0; st.power = 0; st.phase = 0;
    st.ox.s = 0; st.ox.lat = -bankLeft(START_S) * Math.abs(OX_LANE); st.ox.v = 0; st.ox.running = true; st.ox.timer = 10;
    st.leader = 'level'; st.done = false; st.winner = ''; st.autoNext = 0; st.strokes.fill(-1e9); st.spm = 0;
    st.lastSay = -10; say('start', true);
  }

  addEventListener('keydown', (e) => {
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) stroke(); }
    else if (e.key === 'ArrowLeft') keys.left = true;
    else if (e.key === 'ArrowRight') keys.right = true;
    else if (e.key === 'a' || e.key === 'A') st.auto = !st.auto;
    else if (e.key === 'r' || e.key === 'R') reset();
  });
  addEventListener('keyup', (e) => {
    if (e.key === 'ArrowLeft') keys.left = false;
    else if (e.key === 'ArrowRight') keys.right = false;
  });
  // Arm tracker (tracker/ page) strokes, same browser.
  subscribe((m) => { if (m.type === 'stroke') stroke(0.22 * Math.max(0.3, Math.min(1.3, (m.power ?? 0.7) / 0.7))); });

  function update(dt) {
    st.t += dt;
    // Rowing: strokes raise power; power decays; speed eases towards power.
    if (st.auto && !st.done && st.t > st.autoNext) { stroke(); st.autoNext = st.t + 1.75; }
    st.power = Math.max(0, st.power - 0.12 * dt);
    const target = st.done ? 0 : 2 + st.power * 9; // m/s
    st.v += (target - st.v) * Math.min(1, dt * 0.8);
    st.s += st.v * dt;
    if (keys.left) st.lat -= 6 * dt;
    if (keys.right) st.lat += 6 * dt;
    // Stay inside the lane limits; if they narrow (bridge, punts) the boat eases across instead of jumping.
    laneLimits(st.s, lim);
    if (st.lat > lim.max) st.lat = Math.max(lim.max, st.lat - 2.5 * dt);
    else if (st.lat < lim.min) st.lat = Math.min(lim.min, st.lat + 2.5 * dt);
    st.phase += dt * (0.6 + st.power * 1.1); // strokes per second

    // Stroke rate over the last 10 s.
    let n = 0;
    for (let i = 0; i < SPM_SLOTS; i++) if (st.t - st.strokes[i] < SPM_WINDOW) n++;
    st.spm = n * (60 / SPM_WINDOW);

    // Oxford: perfect while running, breaks down every 10 s for 10 s.
    const o = st.ox;
    o.timer -= dt;
    if (o.timer <= 0) { o.running = !o.running; o.timer = 10; say(o.running ? 'oxUp' : 'oxDown', true); }
    const oxTarget = st.done ? 0 : (o.running ? 7.2 : 0);
    o.v += (oxTarget - o.v) * Math.min(1, dt * (o.running ? 0.6 : 1.5));
    o.s += o.v * dt;
    o.phase += dt * (o.running ? 1.4 : 0.2);
    // Oxford holds its line: a fixed share of the left bank distance, eased so bridges don't jerk it.
    laneLimits(o.s, lim);
    const want = Math.max(lim.min, Math.min(lim.max, -bankLeft(START_S + o.s) * Math.abs(OX_LANE)));
    o.lat += Math.max(-2.5 * dt, Math.min(2.5 * dt, want - o.lat));

    // Leader + finish.
    const lead = st.s > o.s + 2 ? 'cam' : st.s < o.s - 2 ? 'ox' : 'level';
    if (lead !== st.leader) { st.leader = lead; if (lead === 'cam') say('ahead'); if (lead === 'ox') say('behind'); }
    if (!st.done && (st.s >= COURSE || o.s >= COURSE)) {
      st.done = true; st.winner = st.s >= o.s ? 'cam' : 'ox';
      say(st.winner === 'cam' ? 'winCam' : 'winOx', true);
    }
    if (!st.done && st.t - st.lastSay > 6) say('row');
  }

  reset();
  return { state: st, update, reset, stroke };
}
