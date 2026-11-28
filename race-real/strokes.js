// Single rowing strokes for race-real/: Space = one stroke, and the arm tracker's {type:'stroke'} messages
// do the same: from tracker/ in this browser (BroadcastChannel 'pulfrich') or from the phone camera
// (tracker/ on the phone → race-real/server.py → shared/remote.js).
// shared/input.js only gives a smoothed speed; here every stroke matters (it moves the near-side oars), so the
// events are taken directly from the same two sources.
//
// Also measures YOUR stroke rate (strokes/s), which steers the boat against the far side's steady rhythm.
import { subscribe } from '../shared/channel.js';
import { subscribeRemote } from '../shared/remote.js';

const RATE_MIN = 0.2, RATE_MAX = 1.2;

export function createStrokes(onStroke, initialRate) {
  let rate = initialRate, last = -1, count = 0;
  const clamp = (r) => (r < RATE_MIN ? RATE_MIN : r > RATE_MAX ? RATE_MAX : r);

  function stroke(power) {
    const now = performance.now() / 1000;
    if (last >= 0) {
      const iv = now - last;
      if (iv < 0.25) return;                    // key bounce / double message: ignore
      rate = 0.5 * rate + 0.5 * clamp(1 / iv);
    }
    last = now; count++;
    onStroke(power);
  }
  addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !e.repeat) { e.preventDefault(); stroke(0.7); }
  });
  const onMessage = (m) => { if (m.type === 'stroke') stroke(m.power ?? 0.7); };
  subscribe(onMessage);
  subscribeRemote(onMessage);

  return {
    // Rate as seen right now: if the next stroke is overdue, the rate is already falling.
    get rate() {
      if (last < 0) return rate;
      const since = performance.now() / 1000 - last;
      return since > 1 / rate ? Math.max(0, 1 / since) : rate;
    },
    get count() { return count; },
    reset(r) { rate = r; last = -1; count = 0; },
  };
}
