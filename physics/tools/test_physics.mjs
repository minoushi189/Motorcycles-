// Physics acceptance tests (spec §10). Run: npm test   (or node physics/tools/test_physics.mjs [--only 1,2,3])
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Simulation } from '../sim.js';
import { ASSETS, buildAssetMesh, gridBox, box } from '../assets.js';
import { massProperties, badEdges, signedVolume, triNormals } from '../mesh.js';
import { createHydro, computeHydro } from '../hydro.js';
import { runScript } from '../scenario.js';
import { forceBalance } from './force_balance.mjs';

const here = fileURLToPath(new URL('../configs/', import.meta.url));
const loadCfg = (n) => JSON.parse(readFileSync(here + n, 'utf8'));
const NO_CREW = { max_rowers: 0, cox: false };
const D2R = Math.PI / 180;
const onlyArg = process.argv.indexOf('--only');
const only = onlyArg >= 0 ? new Set(process.argv[onlyArg + 1].split(',').map(Number)) : null;

const results = [];
function test(id, name, target, fn) {
  if (only && !only.has(id)) return;
  const t0 = Date.now();
  let ok = false, got = '', err = null;
  try { [ok, got] = fn(); } catch (e) { err = e; got = String(e && e.stack || e); }
  results.push({ id, name, target, ok, got, ms: Date.now() - t0 });
  console.log(`${ok ? 'PASS' : 'FAIL'}  #${id} ${name}\n      target: ${target}\n      got:    ${got}  (${Date.now() - t0} ms)`);
  if (err && process.env.DEBUG) console.error(err);
}
const rel = (a, b) => Math.abs(a - b) / Math.abs(b);
const f = (x, d = 4) => Number(x).toFixed(d);

// 1 -------------------------------------------------------------------------------------------------------------
test(1, 'Box 4×2×1 mass properties (unit density)', 'V 8, Ixx 10/3, Izz 40/3, rel. err < 1e-9', () => {
  const mp = massProperties(box(4, 2, 1), 'solid');
  const e = [rel(mp.amount, 8), rel(mp.I[0], 10 / 3), rel(mp.I[8], 40 / 3)];
  return [e.every((x) => x < 1e-9), `V ${mp.amount}, Ixx ${mp.I[0]}, Izz ${mp.I[8]}, max rel err ${Math.max(...e).toExponential(2)}`];
});

// 2 -------------------------------------------------------------------------------------------------------------
test(2, 'Box 4×2×1 at draft 0.3 m', 'Fbuoy = ρgV exactly, Vsub 2.4, Awp 8, roll moment 0', () => {
  const sim = new Simulation({ asset: 'box', asset_params: { lx: 4, ly: 2, lz: 1 }, scale: 1, mass_model: { type: 'solid', density: 1000 }, crew: NO_CREW });
  sim.setAttitude(0, 0, 0); sim.o[0] = 0; sim.o[1] = 0; sim.o[2] = 0.5 - 0.3;
  const h = sim.hydroStatic();
  const rgV = 1000 * 9.81 * 2.4;
  const ok = rel(h.Fbuoy, rgV) < 1e-12 && rel(h.Vsub, 2.4) < 1e-12 && rel(h.Awp, 8) < 1e-12 && Math.abs(h.Ths[0]) < 1e-6 * rgV;
  return [ok, `Fbuoy ${h.Fbuoy} (ρgV ${rgV}), Vsub ${h.Vsub}, Awp ${h.Awp}, Mx ${h.Ths[0].toExponential(2)}`];
});

// 3 -------------------------------------------------------------------------------------------------------------
const barge = (hydro = {}) => ({ asset: 'box', asset_params: { lx: 10, ly: 3, lz: 2 }, scale: 1, mass_model: { type: 'mass', mass: 18000, distribution: 'solid' }, crew: NO_CREW, hydro });
let bargeGM = 0.55;
test(3, 'Barge 10×3×2 m, 18 t: GM from GZ at 3°', 'GM 0.55 m ± 1%', () => {
  const sim = new Simulation(barge());
  const [g] = sim.gzCurve([3]);
  bargeGM = g.GZ / Math.sin(3 * D2R);
  return [rel(bargeGM, 0.55) < 0.01, `GM ${f(bargeGM)} m (GZ ${f(g.GZ)} m, draft ${f(sim.ho.draft, 3)} m)`];
});

// 4 -------------------------------------------------------------------------------------------------------------
test(4, 'Barge free roll period, no roll damping or drag', 'T = 2π√(Ixx/(m g GM)) ± 2%', () => {
  const sim = new Simulation({ ...barge({ CpFront: 0, CpBack: 0, friction: false, rollZeta: 0, clarkeScale: 0, rollAddedFrac: 0 }), initial: { roll_deg: 2 } });
  const Ixx = sim.Ib[0], m = sim.mass;
  const Tth = 2 * Math.PI * Math.sqrt(Ixx / (m * 9.81 * bargeGM));
  const ups = [];
  let prev = sim.eul[2];
  for (let i = 0; i < 480 * 30; i++) {
    sim.step();
    const r = sim.eul[2];
    if (prev < 0 && r >= 0) ups.push(sim.t - (r / (r - prev)) * sim.dt);
    prev = r;
  }
  const T = (ups[ups.length - 1] - ups[0]) / (ups.length - 1);
  return [rel(T, Tth) < 0.02, `T ${f(T, 3)} s vs theory ${f(Tth, 3)} s (${f(100 * (T / Tth - 1), 2)}%), ${ups.length - 1} cycles`];
});

// 5, 6 ----------------------------------------------------------------------------------------------------------
const log = (rho, deg) => ({ asset: 'box', asset_params: { lx: 6, ly: 1, lz: 1 }, scale: 1, mass_model: { type: 'solid', density: rho }, crew: NO_CREW,
  hydro: { rollZeta: 0.15 }, initial: { roll_deg: deg } });
function settle(cfg, secs) {
  const sim = new Simulation(cfg);
  let peak = 0;
  for (let i = 0; i < 480 * secs; i++) { sim.step(); if (i > 480 * (secs - 5)) peak = Math.max(peak, Math.abs(sim.eul[2] / D2R - (sim.tel.roll_deg))); }
  return sim;
}
test(5, 'Square log 6×1×1, ρ 500, released at 1°, 40 s', 'settles at 45° (±1°)', () => {
  const sim = settle(log(500, 1), 40);
  const r = Math.abs(sim.eul[2] / D2R);
  return [Math.abs(r - 45) <= 1 && Math.abs(sim.qd[2] / D2R) < 0.5, `roll ${f(sim.eul[2] / D2R, 2)}°, roll rate ${f(sim.qd[2] / D2R, 3)}°/s`];
});
test(6, 'Square log, ρ 150, released at 5°, 40 s', 'returns to 0° (±0.5°)', () => {
  const sim = settle(log(150, 5), 40);
  const r = sim.eul[2] / D2R;
  return [Math.abs(r) <= 0.5, `roll ${f(r, 3)}°`];
});

// 7 -------------------------------------------------------------------------------------------------------------
test(7, 'Every built-in asset watertight, positive volume', '0 bad edges, V > 0', () => {
  const rows = [];
  let ok = true;
  for (const name of Object.keys(ASSETS)) {
    const m = buildAssetMesh(name);
    const bad = badEdges(m), V = signedVolume(m);
    if (bad !== 0 || !(V > 0)) ok = false;
    rows.push(`${name} ${m.idx.length / 3}t bad ${bad} V ${V.toExponential(2)}`);
  }
  for (const c of ['banana', 'banana_side', 'phone', 'ruler']) {
    const sim = new Simulation(loadCfg(c + '.json'));
    if (badEdges(sim.mesh) !== 0) { ok = false; rows.push(`${c} physics mesh not closed`); }
  }
  return [ok, rows.join('; ')];
});

// 8 -------------------------------------------------------------------------------------------------------------
test(8, 'Box with vertices exactly on z = 0', 'finite forces, no NaN, buoyancy exact', () => {
  const lin = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
  const zs = Array.from({ length: 11 }, (_, k) => (k - 3) / 10);    // a vertex layer at exactly 0
  const m = gridBox([lin(-2, 2, 8), lin(-1, 1, 4), zs]);
  const nrm = triNormals(m), H = createHydro(m.idx.length / 3);
  const s = { cx: 0, cy: 0, cz: 0.2, vx: 2, vy: 0.3, vz: 0.1, wx: 0.1, wy: 0, wz: 0.2, rho: 1000, g: 9.81, CpF: 0.75, CpB: 0.75, Cf: 0.003, dyn: true };
  computeHydro(m.pos, m.idx, nrm, s, H);
  const finite = [...H.F, ...H.T, H.Vsub, H.Awp].every(Number.isFinite);
  // also a single tilted triangle fan with one vertex on the waterline
  const tri = { pos: Float64Array.from([0, 0, -1, 1, 0, 0, 0, 1, 1, 0, 0, 0]), idx: Uint32Array.from([0, 1, 2, 0, 2, 3, 0, 3, 1, 1, 3, 2]) };
  const H2 = createHydro(4); computeHydro(tri.pos, tri.idx, triNormals(tri), s, H2);
  const finite2 = [...H2.F, ...H2.T].every(Number.isFinite);
  return [finite && finite2 && rel(H.Vsub, 2.4) < 1e-9, `F (${[...H.F].map((x) => x.toFixed(1)).join(', ')}), Vsub ${H.Vsub}, Awp ${H.Awp}, waterline segs ${H.nwl}; tetra finite ${finite2}`];
});

// 9 -------------------------------------------------------------------------------------------------------------
test(9, 'Coasting from 3 m/s, powers 0, phases advancing', 'speed decays monotonically (per stroke cycle), never reverses', () => {
  const sim = new Simulation({ ...loadCfg('banana.json'), initial: { speed: 3 } });
  sim.ai.power = 0; sim.user.power = 0; sim.user.external = false;
  const period = 60 / sim.ai.rate, perCycle = Math.round(period / sim.dt);
  const cyc = [];
  let minSurge = Infinity, acc = 0;
  for (let i = 1; i <= perCycle * 12; i++) {
    const tel = sim.step();
    minSurge = Math.min(minSurge, tel.surge); acc += tel.surge;
    if (i % perCycle === 0) { cyc.push(acc / perCycle); acc = 0; }
  }
  const mono = cyc.every((v, i) => i === 0 || v < cyc[i - 1]);
  return [mono && minSurge > 0, `cycle means ${cyc.map((v) => v.toFixed(3)).join(' ')}, min surge ${f(minSurge, 3)} m/s`];
});

// 10 ------------------------------------------------------------------------------------------------------------
// Read as: the 25 s pre-roll (render.preroll) in sync with a steering player, then the demo clip (render.duration):
// the speed over the clip must be in 3.5–4.0 m/s (every stroke-cycle mean), heading within ±3°, 8 rowers aboard.
test(10, 'Demo banana, in sync, steering player, 25 s pre-roll + clip', 'steady speed 3.5–4.0 m/s, heading ±3°, 8 rowers', () => {
  const cfg = loadCfg('banana.json');
  const sim = new Simulation(cfg);
  const script = [cfg.script[0]], t0 = script[0].t, pre = cfg.render.preroll, clip = cfg.render.duration;
  const perCycle = Math.round(60 / script[0].rate / sim.dt);
  const cyc = []; let acc = 0, k = 0, maxHead = 0;
  runScript(sim, script, {
    until: t0 + pre + clip, every: sim.dt,
    onSample: (tel) => {
      if (tel.t - t0 <= pre + 1e-9) return;
      acc += tel.speed; k++; maxHead = Math.max(maxHead, Math.abs(tel.heading_deg));
      if (k === perCycle) { cyc.push(acc / k); acc = 0; k = 0; }
    },
  });
  const lo = Math.min(...cyc), hi = Math.max(...cyc);
  return [lo >= 3.5 && hi <= 4.0 && maxHead <= 3 && sim.tel.crew === 8,
    `clip stroke-cycle mean speeds ${cyc.map((v) => v.toFixed(2)).join(' ')} m/s, |heading| ≤ ${f(maxHead, 2)}°, rowers ${sim.tel.crew}`];
});

// 11 ------------------------------------------------------------------------------------------------------------
test(11, 'banana.json scripted clip', '2–3 rowers fall between t ≈ 4–5 s, end seats first', () => {
  const cfg = loadCfg('banana.json');
  const sim = new Simulation(cfg);
  runScript(sim, cfg.script, { until: cfg.render.duration });
  const falls = sim.events.filter((e) => e.type === 'fall');
  const rowerFalls = falls.filter((e) => sim.crew[e.id].role === 'rower');
  const inWindow = rowerFalls.filter((e) => e.t >= 4 && e.t <= 5);
  const seatsX = sim.crew.filter((p) => p.role === 'rower').map((p) => p.seat[0]);
  const rank = (id) => { const x = sim.crew[id].seat[0]; return seatsX.filter((y) => Math.abs(y) > Math.abs(x) + 1e-6).length; };   // 0 = an end seat
  const endFirst = rowerFalls.length > 0 && rank(rowerFalls[0].id) <= 1 && rowerFalls.every((e) => rank(e.id) <= rowerFalls.length);
  const ok = inWindow.length >= 2 && inWindow.length <= 3 && rowerFalls.length === inWindow.length && endFirst;
  return [ok, `falls: ${falls.map((e) => `${sim.crew[e.id].role}${e.id}(x ${sim.crew[e.id].seat[0].toFixed(1)})@${e.t.toFixed(2)}`).join(', ')}; splashes ${sim.events.filter((e) => e.type === 'splash').length}`];
});

// 12 ------------------------------------------------------------------------------------------------------------
test(12, 'Force balance player/AI', 'banana_side 1.3–1.6 (≈1.4), demo 1.0–1.08 (≈1.03)', () => {
  const s = forceBalance(loadCfg('banana_side.json'), 1.0);
  const d = forceBalance(loadCfg('banana.json'), 1.0);
  const ok = s.ratio >= 1.3 && s.ratio <= 1.6 && d.ratio >= 1.0 && d.ratio <= 1.08;
  return [ok, `side ${f(s.ratio, 3)} (U ${f(s.speed, 2)}, AI ${f(s.ai_mean, 1)}/${f(s.ai_peak, 0)} N, player ${f(s.user_mean, 1)}/${f(s.user_peak, 0)} N, hull ${f(s.hull_per_U2, 1)} U²); demo ${f(d.ratio, 3)} (U ${f(d.speed, 2)})`];
});

// 13 ------------------------------------------------------------------------------------------------------------
test(13, 'Rest-pose scan, banana', 'smile-up (no ballast) GZ < 0 at all angles; a stable crewed pose exists on its side', () => {
  const side = loadCfg('banana_side.json');
  const up = { ...side, orientation_deg: [0, 0, 0] };
  const sim = new Simulation(up);
  const angles = Array.from({ length: 45 }, (_, i) => 2 + 2 * i);       // 2°..90°
  const gz = sim.gzCurve(angles);
  const allNeg = gz.every((g) => g.GZ < 0);
  const rp = Simulation.findRestPose(up, { from: 90, to: 150, step: 5 });
  const b = rp.best;
  return [allNeg && !!b && b.rowers > 0, `smile-up max GZ ${f(Math.max(...gz.map((g) => g.GZ)), 4)} m over 2–90°; side pose ${b ? `roll ${f(b.roll, 1)}°, ${b.rowers} rowers, GM ${f(b.GM, 3)} m` : 'none'}`];
});

const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} passed`);
process.exitCode = pass === results.length ? 0 : 1;
