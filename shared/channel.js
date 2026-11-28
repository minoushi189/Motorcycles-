// Messages between windows/tabs of the same site (no server needed). Message types: see CLAUDE.md.
const ch = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('pulfrich') : null;

export function publish(type, data = {}) {
  ch?.postMessage({ type, t: performance.now(), ...data });
}

export function subscribe(handler) {
  if (!ch) return () => {};
  const f = (e) => handler(e.data);
  ch.addEventListener('message', f);
  return () => ch.removeEventListener('message', f);
}
