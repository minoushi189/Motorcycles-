// Tests for tracker/broom-strokes.js on synthetic broomhead loops. Run: node tracker/test_broom_strokes.mjs
import { createBroomStrokes } from './broom-strokes.js';
import { BROOM, broomPower } from './broom-calibration.js';

const BW = 230, PX_PER_M = BW / BROOM.headM, FPS = 17;
// One loop per stroke: the drive sweeps `drive` way (-1 left) low in the frame with a sine speed profile peaking at
// `peak` m/s over length L; the recovery goes back high and slower. Returns tracker-like samples.
function rowing({ strokes = 30, spm = 60, peak = 2.17, L = 0.48, drive = -1, gapAt = -1, gapS = 0 }) {
  const out = [], T = 60 / spm;
  const Td = (Math.PI * L) / (2 * peak);                  // sine profile: mean = 2/pi x peak
  const Tr = Math.max(0.2, T - Td);
  const x0 = 640, half = (L * PX_PER_M) / 2;
  for (let t = 0; t < strokes * T; t += 1 / FPS) {
    const k = Math.floor(t / T), p = t - k * T;
    let x, y, v;
    if (p < Td) {                                         // drive: from the catch end to the finish end, low
      const f = (1 - Math.cos((Math.PI * p) / Td)) / 2;
      x = x0 - drive * half + drive * 2 * half * f; y = 420;
      v = drive * peak * PX_PER_M * Math.sin((Math.PI * p) / Td);
    } else {                                              // recovery: back, lifted
      const q = (p - Td) / Tr, f = (1 - Math.cos(Math.PI * q)) / 2;
      x = x0 + drive * half - drive * 2 * half * f; y = 220;
      v = -drive * ((Math.PI * 2 * half) / (2 * Tr)) * Math.sin(Math.PI * q);
    }
    const lost = gapAt >= 0 && t >= gapAt && t < gapAt + gapS;
    out.push(lost ? { t, st: 'lost', x: null, y: null, bw: null, vx: null } : { t, st: 'detected', x, y, bw: BW, vx: v });
  }
  return out;
}
function run(samples, cal) {
  const got = [], miss = [];
  const det = createBroomStrokes({ onStroke: (p, i) => got.push({ p, ...i }), onMiss: (r) => miss.push(r), cal });
  for (const s of samples) det.update(s);
  return { got, miss, det };
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
let failed = 0;
function check(name, ok, detail) { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) failed++; }

{ // a steady median session: one stroke per loop, the median power, the right rate
  const { got, det } = run(rowing({}));
  const rate = 60 / med(got.slice(1).map((g, i) => g.t - got[i].t));
  check('median strokes: one per loop', got.length >= 28 && got.length <= 30, `${got.length} of 30`);
  check('median strokes: rate', Math.abs(rate - 60) < 3, `${rate.toFixed(1)}/min`);
  check('median strokes: power about pMed', Math.abs(med(got.map((g) => g.p)) - BROOM.pMed) < 0.12, `median ${med(got.map((g) => g.p)).toFixed(2)}, pMed ${BROOM.pMed}`);
  check('drive direction learned: left', det.driveSign === -1);
}
{ // harder strokes give more power, softer ones less, within the limits
  const soft = med(run(rowing({ peak: 1.4 })).got.map((g) => g.p)), hard = med(run(rowing({ peak: 3.3 })).got.map((g) => g.p));
  check('power rises with drive speed', soft < BROOM.pMed && hard > BROOM.pMed && hard <= BROOM.maxPower, `${soft.toFixed(2)} < ${BROOM.pMed} < ${hard.toFixed(2)}`);
  check('broomPower clamps', broomPower(0.1) === BROOM.minPower && broomPower(10) === BROOM.maxPower);
}
{ // the camera on the other side: the drive moves right; it is learned from the heights
  const { got, det } = run(rowing({ drive: 1 }));
  check('mirrored setup: drive learned as rightward', det.driveSign === 1);
  check('mirrored setup: strokes counted once learned', got.length >= 20, `${got.length}`);
}
{ // fidgeting: small wiggles are not strokes
  const { got } = run(rowing({ L: 0.05, peak: 0.5 }));
  check('5 cm wiggles: no strokes', got.length === 0, `${got.length}`);
}
{ // slow sweeps are not strokes (below minPeak)
  const { got, miss } = run(rowing({ peak: 0.4, spm: 20 }));
  check('slow sweeps: rejected', got.length === 0 && miss.every((m) => m === 'slow') && miss.length > 0, `${got.length} strokes, ${miss.length} misses`);
}
{ // the head lost mid-session: the stroke in progress is dropped, counting carries on
  const { got } = run(rowing({ gapAt: 10.2, gapS: 1.0 }));
  check('1 s out of sight: no crash, strokes resume', got.length >= 26 && got.every((g) => g.t < 10.2 || g.t > 11.2), `${got.length}`);
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
