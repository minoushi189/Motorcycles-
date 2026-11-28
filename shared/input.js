// Rowing input for the race: a smoothed target speed 0..1.
// Sources: arm tracker (tracker/ publishes 'stroke'), or keyboard fallback (Space = one stroke).
// Each stroke ADDS to a target that decays, and the output eases towards it, so the boat's speed (and
// therefore its Pulfrich depth) changes smoothly instead of jerking on every stroke.
import { subscribe } from './channel.js';

export function createRowingInput({ decayPerSec = 0.35, easePerSec = 2.5 } = {}) {
  let target = 0, value = 0, lastSource = 'none';
  const stroke = (power, source) => {
    target = Math.min(1, target + 0.18 * Math.max(0, Math.min(1, power)));
    lastSource = source;
  };
  subscribe((m) => { if (m.type === 'stroke') stroke(m.power ?? 0.7, 'tracker'); });
  addEventListener('keydown', (e) => { if (e.code === 'Space' && !e.repeat) { e.preventDefault(); stroke(0.7, 'keys'); } });
  return {
    update(dt) {
      target = Math.max(0, target - decayPerSec * dt);
      value += (target - value) * Math.min(1, easePerSec * dt);
      return value;
    },
    get value() { return value; },
    get source() { return lastSource; },
  };
}
