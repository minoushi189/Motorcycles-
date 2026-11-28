// force_balance: how much harder must the player pull than the AI to hold a straight line?
// AI at fixed power, player phase = AI + 0.5, player power from a slow PID on heading with no strength cap:
//   p = max(0, a − 3ψ − 4r − 0.6∫ψ). 90 s, averages over the last 30 s.
// Usage: node physics/tools/force_balance.mjs [config.json ...] [--powers 0.4,0.7,1.0,1.3] [--time 90]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Simulation } from '../sim.js';

export function forceBalance(config, aiPower = 1.0, { time = 90, avg = 30, offset = 0.5 } = {}) {
  const sim = new Simulation(config);
  sim.ai.power = aiPower;
  sim.user.external = true;
  const dt = sim.dt, n = Math.round(time / dt), nAvg = Math.round(avg / dt);
  let I = 0;
  const acc = { speed: 0, drift: 0, psi: 0, psiMin: Infinity, psiMax: -Infinity, yawAI: 0, yawUser: 0, yawHull: 0, yawClarke: 0, k: 0,
    fAI: 0, fUser: 0, pkAI: 0, pkUser: 0, nAI: 0, nUser: 0, driveSteps: 0, slipSteps: 0, power: 0 };
  for (let i = 0; i < n; i++) {
    const psi = sim.eul[0], r = sim.w[2];
    I += psi * dt;
    sim.user.power = Math.max(0, aiPower - 3 * psi - 4 * r - 0.6 * I);
    sim.user.phase = (sim.ai.phase + (sim.ai.rate / 60) * dt + offset) % 1;   // phase this step will use
    const tel = sim.step();
    if (i >= n - nAvg) {
      acc.k++;
      acc.speed += tel.speed; acc.drift += Math.atan2(tel.sway, tel.surge);
      acc.psi += tel.heading_deg; acc.psiMin = Math.min(acc.psiMin, tel.heading_deg); acc.psiMax = Math.max(acc.psiMax, tel.heading_deg);
      acc.yawAI += sim.forces.yawAI; acc.yawUser += sim.forces.yawUser; acc.yawHull += sim.forces.yawHull + sim.forces.yawHullStatic; acc.yawClarke += sim.forces.yawClarke;
      acc.power += sim.user.power; acc.roll = (acc.roll || 0) + tel.roll_deg;
      for (const p of sim.crew) {
        if (!p.onboard || p.role !== 'rower') continue;
        if (p.side === -1) { acc.fUser += p.bladeForce; acc.nUser++; acc.pkUser = Math.max(acc.pkUser, p.bladeForce); }
        else { acc.fAI += p.bladeForce; acc.nAI++; acc.pkAI = Math.max(acc.pkAI, p.bladeForce); }
        if (p.bladeIn) { acc.driveSteps++; if (p.slipLimited) acc.slipSteps++; }
      }
    }
  }
  const k = acc.k, U = acc.speed / k;
  const out = {
    title: config.title || config.asset, aiPower, rowers: sim.crew.filter((p) => p.role === 'rower').length,
    speed: U, drift_deg: (acc.drift / k) * 180 / Math.PI,
    heading_mean: acc.psi / k, heading_p2p: acc.psiMax - acc.psiMin,
    ai_mean: acc.nAI ? acc.fAI / acc.nAI : 0, ai_peak: acc.pkAI, user_mean: acc.nUser ? acc.fUser / acc.nUser : 0, user_peak: acc.pkUser,
    user_power: acc.power / k, roll_mean: acc.roll / k, falls: sim.events.filter((e) => e.type === 'fall').map((e) => `${e.id}@${e.t.toFixed(2)}`),
    slip_pct: acc.driveSteps ? (100 * acc.slipSteps) / acc.driveSteps : 0,
    yaw: { ai: acc.yawAI / k, user: acc.yawUser / k, hull: acc.yawHull / k, clarke: acc.yawClarke / k },
  };
  out.ratio = out.ai_mean ? out.user_mean / out.ai_mean : NaN;
  out.handle_peak_ai = out.ai_peak / 0.36; out.handle_peak_user = out.user_peak / 0.36;
  out.hull_per_U2 = out.yaw.hull / (U * U);
  out.yaw.sum = out.yaw.ai + out.yaw.user + out.yaw.hull + out.yaw.clarke;
  return out;
}

export function printBalance(r) {
  const f = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : String(x));
  console.log(`${r.title}  AI power ${f(r.aiPower, 2)}  rowers ${r.rowers}`);
  console.log(`  speed ${f(r.speed, 2)} m/s  drift ${f(r.drift_deg, 2)}°  heading mean ${f(r.heading_mean, 2)}° p2p ${f(r.heading_p2p, 2)}°`);
  console.log(`  blade force per rower: AI mean ${f(r.ai_mean)} N peak ${f(r.ai_peak)} N | player mean ${f(r.user_mean)} N peak ${f(r.user_peak)} N`);
  console.log(`  peak handle force: AI ${f(r.handle_peak_ai, 0)} N, player ${f(r.handle_peak_user, 0)} N   player/AI ratio ${f(r.ratio, 3)}   player power ${f(r.user_power, 2)}`);
  console.log(`  drive slip-limited ${f(r.slip_pct)}%   mean roll ${f(r.roll_mean, 2)}°   falls [${r.falls.join(' ')}]`);
  console.log(`  yaw moments (N·m, cycle avg): AI ${f(r.yaw.ai, 0)}  player ${f(r.yaw.user, 0)}  hull ${f(r.yaw.hull, 0)} (${f(r.hull_per_U2)} U²)  Clarke ${f(r.yaw.clarke, 0)}  sum ${f(r.yaw.sum, 0)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const files = args.filter((a) => a.endsWith('.json'));
  const pi = args.indexOf('--powers'), ti = args.indexOf('--time');
  const powers = pi >= 0 ? args[pi + 1].split(',').map(Number) : [0.4, 0.7, 1.0, 1.3];
  const time = ti >= 0 ? Number(args[ti + 1]) : 90;
  const here = fileURLToPath(new URL('../configs/', import.meta.url));
  for (const file of files.length ? files : [here + 'banana_side.json', here + 'banana.json']) {
    const cfg = JSON.parse(readFileSync(file, 'utf8'));
    for (const a of powers) printBalance(forceBalance(cfg, a, { time }));
  }
}
