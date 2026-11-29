// The test_broom_track.py cases, run against the JavaScript port. Run: node tracker/test_broom_track.mjs
import assert from 'node:assert/strict';
import { Box, Detection, Tracker } from './broom_track.js';

const FRAME = new Box(0, 0, 320, 180);
const detect = (x, y = 90, w = 80, h = 36, confidence = 0.9) => {
  const box = Box.centered(x, y, w, h).intersection(FRAME);
  return box.area ? [new Detection(box, confidence)] : [];
};
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-7, `${msg ?? ''} expected ${b}, got ${a}`);
const tests = {
  signed_velocity_zero_and_association() {
    const tr = new Tracker(), up = (t, d) => tr.update(t, 320, 180, d);
    const start = up(0, detect(130));
    assert.ok(tr.zero(start)); assert.equal(tr.zeroX, 130);
    let r;
    for (const [t, x] of [[0.04, 138], [0.10, 150], [0.15, 160]]) {
      r = up(t, [...detect(x), ...detect(269, 90, 80, 36, 0.99)]);
      near(r.velocity, 200); assert.equal(r.box.center[0] - tr.zeroX, x - 130);
    }
    for (const [t, x] of [[0.20, 150], [0.25, 140], [0.30, 130], [0.40, 110]]) r = up(t, detect(x));
    near(r.velocity, -200);
  },
  clipped_boxes_keep_adaptive_full_size() {
    const tr = new Tracker(), up = (t, d) => tr.update(t, 320, 180, d);
    [185, 200, 215, 230, 245, 260].forEach((x, i) => up(i / 20, detect(x, 90, 100)));
    let r = up(0.30, detect(305, 90, 100));
    assert.equal(r.state, 'clipped'); assert.deepEqual(r.box.size, [100, 36]); assert.equal(r.box.center[0], 305);
    near(r.visibility, 0.65); assert.equal(r.alert, false);
    for (let i = 7; i < 14; i++) { r = up(i / 20, detect(305, 90, 100)); assert.equal(r.alert, false); }
  },
  exit_prediction_latch_reentry_and_second_exit() {
    const tr = new Tracker(), up = (t, d) => tr.update(t, 320, 180, d);
    const approachRight = (start) => {
      let r;
      [250, 270, 290, 310, 330, 340].forEach((x, i) => { r = up(start + i * 0.05, detect(x)); assert.equal(r.alert, false); assert.ok(r.visibility <= 1); });
      near(r.visibility, 0.25);
    };
    approachRight(0);
    let r;
    for (const t of [0.30, 0.35, 0.40]) { r = up(t, []); assert.equal(r.state, 'predicted'); assert.ok(r.velocity > 0); assert.equal(r.alert, false); }
    r = up(0.45, []); assert.equal(r.newAlert, true);
    for (const t of [0.50, 0.55, 0.60, 0.65, 0.70]) { r = up(t, []); assert.equal(r.alert, true); assert.equal(r.newAlert, false); }
    assert.equal(r.state, 'lost'); assert.equal(r.velocity, null);
    assert.equal(up(0.75, detect(250)).alert, true);
    assert.equal(up(0.80, detect(250)).alert, false);
    approachRight(0.85);
    for (const t of [1.15, 1.20, 1.25, 1.30]) r = up(t, []);
    assert.equal(r.newAlert, true);
  },
  short_left_exit_does_not_trigger() {
    const tr = new Tracker(), up = (t, d) => tr.update(t, 320, 180, d);
    [90, 60, 30, 0, -20, 0, 30].forEach((x, i) => {
      const r = up(i * 0.05, detect(x)); assert.equal(r.alert, false);
      if (x === -20) { assert.equal(r.visibility, 0.25); assert.ok(r.velocity < 0); }
    });
  },
  middle_gap_and_reacquisition() {
    const tr = new Tracker(), up = (t, d) => tr.update(t, 320, 180, d);
    up(0, detect(100)); up(0.05, detect(120));
    let r = up(0.10, detect(140, 90, 80, 36, 0.1));
    assert.equal(r.state, 'lost'); assert.equal(r.velocity, null); assert.equal(r.alert, false);
    r = up(0.15, detect(240)); assert.equal(r.state, 'detected'); assert.equal(r.velocity, null);
    near(up(0.20, detect(245)).velocity, 100);
  },
};
let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n     ', e.message); }
}
console.log(failed ? `${failed} failed` : `all ${Object.keys(tests).length} passed`);
process.exit(failed ? 1 : 0);
