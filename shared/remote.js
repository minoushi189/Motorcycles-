// Messages from a tracker on ANOTHER device (the phone camera). The phone POSTs each stroke to race-real/server.py,
// which streams them to this page as Server-Sent Events (GET /api/events). Same message shapes as the
// BroadcastChannel ({type:'stroke', power, rateSpm}, {type:'tracker', fps, seen, strokes}), so a page handles both
// with the same function:  subscribe(h); subscribeRemote(h);
//
// Only this page gets them (they're not re-broadcast), so two open pages never see a stroke twice. Without
// server.py (python -m http.server, GitHub Pages) /api/events is a 404: EventSource gives up after that one request.
const handlers = new Set();
let es = null;

export const remoteStatus = {
  connected: false,           // the event stream to server.py is open
  trackerAt: -1,              // performance.now() of the phone's last heartbeat
  fps: 0, seen: false, strokes: 0,
  get phone() { return this.connected && this.trackerAt >= 0 && performance.now() - this.trackerAt < 3000; },
};

function connect(url) {
  if (es || typeof EventSource === 'undefined') return;
  es = new EventSource(url);
  es.onopen = () => { remoteStatus.connected = true; };
  es.onerror = () => { remoteStatus.connected = false; };    // it retries by itself unless the server said 404
  es.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === 'tracker') {
      remoteStatus.trackerAt = performance.now();
      remoteStatus.fps = m.fps; remoteStatus.seen = m.seen; remoteStatus.strokes = m.strokes;
    }
    for (const h of handlers) h(m);
  };
}

// url is relative to the page: pages live one folder down (race-real/, tracker/), the API at the site root.
export function subscribeRemote(handler, url = '../api/events') {
  handlers.add(handler);
  connect(url);
  return () => handlers.delete(handler);
}
