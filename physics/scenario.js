// Scripted player for tests and offline recordings. Pure module.
// Script: piecewise segments { t, rate, power, offset, offset_to, ramp, steer, steerD, lean, pump } (later keys hold
// until changed). Player phase = AI phase + offset (offset ramps to offset_to over `ramp` s from the segment start).
// Power = power − steer·ψ − steerD·r using ψ, r delayed by 0.35 s (human reaction lag), clamped to [0.35, 1.7].
// Lean = lean − pump·sign(roll rate) (a flailing player rocking the boat).

const DEFAULT_SEG = { rate: 30, power: 1, offset: 0, steer: 0, steerD: 0, lean: 0, pump: 0 };

export function createScenario(script, { lag = 0.35, dt = 1 / 480, powerMin = 0.35, powerMax = 1.7 } = {}) {
  const segs = [];
  let cur = { ...DEFAULT_SEG };
  for (const s of [...script].sort((a, b) => a.t - b.t)) {
    const start = s.offset ?? cur.offset_to ?? cur.offset;
    cur = { ...cur, ...s, offset: start };
    if (s.offset_to === undefined) delete cur.offset_to;
    segs.push({ ...cur });
  }
  const n = Math.max(1, Math.round(lag / dt));
  const bufPsi = new Float64Array(n), bufR = new Float64Array(n);
  let head = 0, filled = 0;
  const t0 = segs.length ? segs[0].t : 0;

  function segAt(t) {
    let s = segs[0];
    for (const q of segs) if (q.t <= t) s = q; else break;
    return s;
  }

  return {
    t0,
    segments: segs,
    // Call before each sim.step(): sets sim.ai/user from the script at the sim's current time.
    apply(sim) {
      const t = sim.t, s = segAt(t);
      if (!s) return;
      sim.ai.rate = s.rate; sim.user.rate = s.rate;
      if (s.ai_power !== undefined) sim.ai.power = s.ai_power;
      let off = s.offset;
      if (s.offset_to !== undefined) {
        const k = s.ramp > 0 ? Math.min(1, Math.max(0, (t - s.t) / s.ramp)) : 1;
        off = s.offset + (s.offset_to - s.offset) * k;
      }
      sim.user.external = true;
      sim.user.phase = (((sim.ai.phase + off) % 1) + 1) % 1;
      // delayed heading / yaw rate
      const psi = sim.eul[0], r = sim.w[2];
      const dPsi = filled >= n ? bufPsi[head] : (filled ? bufPsi[0] : psi), dR = filled >= n ? bufR[head] : (filled ? bufR[0] : r);
      bufPsi[head] = psi; bufR[head] = r; head = (head + 1) % n; if (filled < n) filled++;
      const p = s.power - (s.steer || 0) * dPsi - (s.steerD || 0) * dR;
      sim.user.power = Math.min(powerMax, Math.max(powerMin, p));
      const rr = sim.qd[2];
      sim.user.lean = (s.lean || 0) - (s.pump || 0) * (rr > 0 ? 1 : rr < 0 ? -1 : 0);
    },
  };
}

// Run a config's script headlessly. onSample(tel, sim) every `every` seconds of sim time.
export function runScript(sim, script, { until, every = 0.25, onSample } = {}) {
  const sc = createScenario(script, { dt: sim.dt });
  sim.t = sc.t0;
  const end = until ?? (sim.cfg.render ? sim.cfg.render.duration : 10);
  let next = sim.t;
  while (sim.t < end - 1e-9) {
    sc.apply(sim);
    const tel = sim.step();
    if (onSample && sim.t >= next - 1e-9) { onSample(tel, sim); next += every; }
  }
  return sim;
}
