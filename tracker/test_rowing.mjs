// node tracker/test_rowing.mjs: the stroke detector (rowing.js) on synthetic side-on rowing, at the tuning dials'
// settings (settings.js). No camera, no browser.
import assert from 'node:assert/strict';
import { createStrokeDetector } from './rowing.js';
import { DETECTOR_DIALS, detectorOptions, minSwingFor } from './settings.js';

const defaults = Object.fromEntries(DETECTOR_DIALS.map((d) => [d.key, d.def]));

// 33 landmarks; shoulders at (0.5, 0.35), hips 0.3 below (torso = 0.3 image heights, aspect 1), wrists swinging
// sideways by `amp` torso lengths end to end at `spm`, plus a little noise. Returns strokes and misses counted.
function row({ amp, spm, seconds = 20, noise = 0.01, fps = 30, vis = 0.9, ...dials }) {
  let strokes = 0, misses = 0, seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const det = createStrokeDetector({ ...detectorOptions({ ...defaults, ...dials }), onStroke() { strokes++; }, onMiss() { misses++; } });
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: vis }));
  const torso = 0.3;
  for (let i = 0; i < seconds * fps; i++) {
    const t = i / fps;
    const handX = 0.5 + 0.35 * torso + (amp / 2) * torso * Math.cos((2 * Math.PI * spm * t) / 60);
    for (const k of [11, 12]) Object.assign(lm[k], { x: 0.5 + rnd() * noise * 0.2, y: 0.35 });
    for (const k of [23, 24]) Object.assign(lm[k], { x: 0.5, y: 0.35 + torso });
    for (const k of [15, 16]) Object.assign(lm[k], { x: handX + rnd() * noise, y: 0.45 + rnd() * noise });
    det.update(t, lm, 1);
  }
  return { strokes, misses };
}

// ~20 s at 30 /min = 10 strokes; the first one or two go on learning which end is the body
const normal = row({ amp: 0.5, spm: 30 });
assert.ok(normal.strokes >= 8 && normal.strokes <= 10, `normal rowing: ${normal.strokes} strokes`);

// small arm movements: counted at high sensitivity, ignored at low
const small = 0.18;
assert.ok(row({ amp: small, spm: 30, sensitivity: 10 }).strokes >= 8, 'sensitivity 10 counts small strokes');
assert.equal(row({ amp: small, spm: 30, sensitivity: 3 }).strokes, 0, 'sensitivity 3 ignores small strokes');
assert.ok(Math.abs(minSwingFor(7) - 0.15) < 1e-9, 'default sensitivity = rowing.js default min swing');

// sitting still: never a stroke with shaky hands (±0.07 torso lengths) up to the default sensitivity, nor with
// ordinary pose-model jitter (±0.03) at the top one; very shaky hands at 10 do count, which is what turning it down is for
for (const sensitivity of [1, 4, 7]) assert.equal(row({ amp: 0, spm: 30, noise: 0.02, sensitivity }).strokes, 0, `still, sensitivity ${sensitivity}`);
assert.equal(row({ amp: 0, spm: 30, noise: 0.008, sensitivity: 10 }).strokes, 0, 'still, normal jitter, sensitivity 10');

// fastest rate: 60 /min rowing counts at 100 /min, but is cut to misses when the fastest rate is 40
const fast = row({ amp: 0.5, spm: 60 });
assert.ok(fast.strokes >= 17, `60 /min: ${fast.strokes} strokes`);
const capped = row({ amp: 0.5, spm: 60, maxRate: 40 });
assert.ok(capped.strokes <= 14 && capped.misses >= 5, `fastest rate 40: ${capped.strokes} strokes, ${capped.misses} misses`);

// body confidence: landmarks at visibility 0.4 are ignored at 50%, used at 30%
assert.equal(row({ amp: 0.5, spm: 30, vis: 0.4 }).strokes, 0, 'low visibility ignored at 50%');
assert.ok(row({ amp: 0.5, spm: 30, vis: 0.4, confidence: 0.3 }).strokes >= 8, 'low visibility used at 30%');

// smoothing and jitter guard at their extremes still count clean rowing
for (const d of [{ smoothingMs: 0 }, { smoothingMs: 250 }, { jitterGuard: 20 }, { jitterGuard: 70 }]) {
  const r = row({ amp: 0.5, spm: 30, ...d });
  assert.ok(r.strokes >= 8 && r.strokes <= 10, `${JSON.stringify(d)}: ${r.strokes} strokes`);
}
console.log('rowing.js: all tuning-dial cases pass');
