// restpose: scan the mesh roll 0–360° (or a sub-range), seat the crew at each, print rowers, GZ(0) and GM.
// Stable = GM > 0 and GZ(0) ≈ 0. Usage: node physics/tools/restpose.mjs [config.json] [--from 0 --to 360 --step 5]
import { readFileSync } from 'node:fs';
import { Simulation } from '../sim.js';

const args = process.argv.slice(2);
const file = args.find((a) => a.endsWith('.json')) || new URL('../configs/banana_side.json', import.meta.url).pathname;
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : d; };
const cfg = JSON.parse(readFileSync(file, 'utf8'));
// scan from the object's own frame (orientation 0) so the angles read as absolute poses
const base = { ...cfg, orientation_deg: [0, cfg.orientation_deg?.[1] || 0, cfg.orientation_deg?.[2] || 0] };
const r = Simulation.findRestPose(base, { from: opt('--from', 0), to: opt('--to', 360), step: opt('--step', 5) });
console.log(`${cfg.title || cfg.asset}: roll scan (mesh roll, crew re-seated at each)`);
console.log(' roll°  rowers   GZ(0) m    GM m');
for (const row of r.rows) console.log(`${row.roll.toFixed(0).padStart(5)}  ${String(row.rowers).padStart(6)}  ${row.GZ0.toFixed(4).padStart(8)}  ${row.GM.toFixed(3).padStart(7)}`);
console.log('\nstable equilibria (GZ(0) = 0, GM > 0):');
for (const p of r.poses) console.log(`  roll ${p.roll.toFixed(1)}°  rowers ${p.rowers}  GM ${p.GM.toFixed(3)} m  ${p.stable ? 'STABLE' : 'unstable'}`);
console.log(r.best ? `best crewed pose: roll ${r.best.roll.toFixed(1)}° (${r.best.rowers} rowers, GM ${r.best.GM.toFixed(3)} m)` : 'no stable crewed pose found');
