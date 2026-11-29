// Single rowing strokes for race-real/: Space = one stroke, and the phone camera's strokes do the same (tracker/ on
// the phone → shared/stream.js, Supabase Realtime → here; this browser's room is the one tracker/pair.html shows).
// shared/input.js only gives a smoothed speed; here every stroke matters (it moves the near-side oars), so each
// stroke is an event.
//
// Also measures YOUR stroke rate (strokes/s), which steers the boat against the far side's steady rhythm.
import { joinRoom, getRoom } from '../shared/stream.js';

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
  // the phone camera: strokes, and its 1 Hz heartbeat {fps, seen, strokes} for the start card
  let tracker = null, trackerAt = -1;
  joinRoom(getRoom(), {
    role: 'race',
    onMessage(m) {
      if (m.type === 'stroke') stroke(Math.max(0, Math.min(1, +m.power || 0.7)));
      else if (m.type === 'tracker') { tracker = m; trackerAt = performance.now(); }
    },
  });

  return {
    // Rate as seen right now: if the next stroke is overdue, the rate is already falling.
    get rate() {
      if (last < 0) return rate;
      const since = performance.now() / 1000 - last;
      return since > 1 / rate ? Math.max(0, 1 / since) : rate;
    },
    get count() { return count; },
    // 'seen' / 'not-seen' while the phone camera is connected, '' otherwise
    get phone() { return trackerAt >= 0 && performance.now() - trackerAt < 3000 ? (tracker.seen ? 'seen' : 'not-seen') : ''; },
    reset(r) { rate = r; last = -1; count = 0; },
  };
}
