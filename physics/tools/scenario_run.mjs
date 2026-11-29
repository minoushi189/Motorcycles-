// scenario_run: headless run of a config's script, printing telemetry every 0.25 s and the fall events.
// Usage: node physics/tools/scenario_run.mjs physics/configs/banana.json [--until 10] [--every 0.25]
import { readFileSync } from 'node:fs';
import { Simulation } from '../sim.js';
import { runScript } from '../scenario.js';

const args = process.argv.slice(2);
const file = args.find((a) => a.endsWith('.json')) || new URL('../configs/banana.json', import.meta.url).pathname;
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : d; };
const cfg = JSON.parse(readFileSync(file, 'utf8'));
const sim = new Simulation(cfg);
const until = opt('--until', cfg.render?.duration ?? 10), every = opt('--every', 0.25);
const quiet = args.includes('--quiet');
console.log(`${cfg.title || cfg.asset}: ${sim.crew.filter((p) => p.role === 'rower').length} rowers, mass ${sim.mass.toFixed(0)} kg, draft ${sim.ho.draft.toFixed(3)} m`);
console.log('    t   speed  head°  yaw°/s  roll°  maxTilt°  crew near/far  sync  power  lean');
let seen = 0;
runScript(sim, cfg.script || [{ t: 0 }], {
  until, every,
  onSample: (tel, s) => {
    for (; seen < s.events.length; seen++) {
      const e = s.events[seen];
      if (e.type === 'fall' || e.type === 'splash') console.log(`  ** ${e.type} rower ${e.id} (side ${e.side}) at t=${e.t.toFixed(3)}`);
    }
    if (quiet && tel.t < until - 2) return;
    console.log(`${tel.t.toFixed(2).padStart(6)} ${tel.speed.toFixed(3).padStart(6)} ${tel.heading_deg.toFixed(2).padStart(6)} ${tel.yawrate_dps.toFixed(2).padStart(6)} ${tel.roll_deg.toFixed(2).padStart(6)} ${tel.maxSeatTilt.toFixed(1).padStart(8)}  ${String(tel.crew).padStart(4)} ${tel.crewNear}/${tel.crewFar}   ${tel.sync.toFixed(2)}  ${s.user.power.toFixed(2)}  ${s.user.lean.toFixed(2)}`);
  },
});
