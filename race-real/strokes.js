// Single rowing strokes for race-real/: Space = one stroke, and the phone camera's strokes do the same (tracker/ on
// the phone → shared/stream.js, Supabase Realtime → here; this browser's room is the one tracker/pair.html shows).
// shared/input.js only gives a smoothed speed; here every stroke matters (it moves the near-side oars), so each
// stroke is an event.
//
// Also measures YOUR stroke rate (strokes/s), which steers the boat against the far side's steady rhythm. Between
// two phone strokes the interval comes from the phone's own clock (each stroke carries its time t), so network delay
// and the 100 ms batching don't wobble the rate; Space strokes use this computer's clock.
//
// opts (all read live, so the settings panel can change them while racing):
//   rateKeep(): 0..1, how much of the old rate each new stroke keeps (rate smoothing)
//   usePhone(): false = ignore the phone's strokes (Space only)
//   onPhone(m): every message from the phone (strokes, misses, heartbeats), for the settings panel
// onStroke(power, info): info = { source: 'key' | 'phone', swing, need } (swing/need: the phone's, in torso lengths)
import { joinRoom, getRoom } from '../shared/stream.js';

const RATE_MIN = 0.2, RATE_MAX = 2.0;              // 12..120 a minute (the broom camera's judges row up to ~110)
const MIN_INTERVAL_S = 0.25;            // closer than this: key bounce or a double message, ignored

export function createStrokes(onStroke, initialRate, { rateKeep = () => 0.5, usePhone = () => true, onPhone = () => {} } = {}) {
  let rate = initialRate, last = -1, lastPhoneT = -1, count = 0;
  const clamp = (r) => (r < RATE_MIN ? RATE_MIN : r > RATE_MAX ? RATE_MAX : r);
  const info = { source: 'key', swing: 0, need: 0 };

  function stroke(power, source, phoneT) {
    const now = performance.now() / 1000;
    if (last >= 0) {
      let iv = now - last;
      if (iv < MIN_INTERVAL_S) return;
      // both strokes from the phone: its own timing, unless the clocks disagree wildly (phone page reloaded)
      if (source === 'phone' && lastPhoneT >= 0 && phoneT > lastPhoneT) {
        const piv = phoneT - lastPhoneT;
        if (piv >= MIN_INTERVAL_S && Math.abs(piv - iv) < 1) iv = piv;
      }
      const k = Math.max(0, Math.min(0.95, rateKeep()));
      rate = k * rate + (1 - k) * clamp(1 / iv);
    }
    last = now; count++;
    lastPhoneT = source === 'phone' && Number.isFinite(phoneT) ? phoneT : -1;
    info.source = source;
    onStroke(power, info);
  }
  addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      info.swing = info.need = 0;
      stroke(0.7, 'key', NaN);
    }
  });
  // the phone camera: strokes, and its 1 Hz heartbeat {fps, seen, strokes, settings} for the start card
  let tracker = null, trackerAt = -1;
  const link = joinRoom(getRoom(), {
    role: 'race',
    onMessage(m) {
      if (m.type === 'stroke' && usePhone()) {
        info.swing = +m.swing || 0; info.need = +m.need || 0;
        stroke(Math.max(0, Math.min(1, +m.power || 0.7)), 'phone', +m.t);
      } else if (m.type === 'tracker') { tracker = m; trackerAt = performance.now(); }
      onPhone(m);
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
    get tracker() { return trackerAt >= 0 && performance.now() - trackerAt < 3000 ? tracker : null; },
    get link() { return link.status; },
    send(msg) { link.send(msg); },
    reset(r) { rate = r; last = -1; lastPhoneT = -1; count = 0; },
    // after a pause: keep the rate, but don't count the pause as a long gap between two strokes
    resume() { last = -1; lastPhoneT = -1; },
  };
}
