// Messages from a phone to the race, through Supabase Realtime Broadcast (free; project in shared/supabase-config.js).
// The pipe for the phone's rowing measurements (no phone page uses it yet). Works wherever both pages have internet:
// the race on GitHub Pages or on the laptop, the phone on any network. Nothing is stored: Broadcast only relays
// messages between pages joined to the same room.
//
//   const link = joinRoom(room, { role: 'phone' });   link.send({ type: 'stroke', power, rateSpm });
//   const link = joinRoom(room, { role: 'race', onMessage(m) {...} });
//   link.status: { joined, peer (the other side heard from in the last 3 s), error }
//
// Messages are batched every FLUSH_MS (at most 10 network messages a second, well inside the free plan's 100/s and
// 2 million a month). Each side says 'hello' once a second when idle, so either end can show whether the other is
// there. Messages that can't be sent (connection down) are dropped, not queued: an old stroke is useless.
//
// Protocol: Phoenix channels over a WebSocket (vsn 1.0.0 JSON), the one supabase-js uses; no library needed.
// A room is a channel name ('rowing-<room>'). Anyone who knows it can join, so rooms are random (getRoom).
import { SUPABASE } from './supabase-config.js';

const FLUSH_MS = 100, HELLO_MS = 1000, HEARTBEAT_MS = 25000, PEER_TIMEOUT_MS = 3000, MAX_BATCH = 50;
const ROOM_KEY = 'pulfrich-room';
export const ROOM_RE = /^[a-z0-9]{4,32}$/;
export const streamConfigured = !!(SUPABASE.url && SUPABASE.key);

// This browser's room: one made once and remembered (localStorage), so every page of the site in this browser shares
// it; a phone joins it with the room in its link.
export function getRoom() {
  try {
    let r = localStorage.getItem(ROOM_KEY);
    if (!r || !ROOM_RE.test(r)) { r = randomRoom(); localStorage.setItem(ROOM_KEY, r); }
    return r;
  } catch {
    return randomRoom();                                  // storage blocked: a new room for this page load
  }
}

function randomRoom() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789', b = crypto.getRandomValues(new Uint8Array(10));
  let s = '';
  for (let i = 0; i < b.length; i++) s += abc[b[i] % abc.length];
  return s;
}

export function joinRoom(room, { role, onMessage = () => {} }) {
  const status = {
    joined: false, error: '', peerAt: -1,
    get peer() { return this.joined && this.peerAt >= 0 && performance.now() - this.peerAt < PEER_TIMEOUT_MS; },
  };
  if (!streamConfigured) { status.error = 'Supabase is not set up (shared/supabase-config.js)'; return { status, send() {} }; }

  const topic = `realtime:rowing-${room}`;
  const url = `${SUPABASE.url.replace(/^http/, 'ws').replace(/\/+$/, '')}/realtime/v1/websocket?apikey=${encodeURIComponent(SUPABASE.key)}&vsn=1.0.0`;
  let ws = null, ref = 0, joinRef = '', retries = 0, queue = [], lastPush = 0;

  const frame = (event, payload) => JSON.stringify({ topic, event, payload, ref: String(++ref), join_ref: joinRef });
  function push(event, payload) {
    if (!ws || ws.readyState !== 1 || !status.joined) return;
    ws.send(frame('broadcast', { type: 'broadcast', event, payload }));
    lastPush = performance.now();
  }

  function connect() {
    ws = new WebSocket(url);
    ws.onopen = () => {
      joinRef = String(ref + 1);
      ws.send(frame('phx_join', { config: { broadcast: { self: false, ack: false }, presence: { key: '' }, private: false } }));
    };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.topic !== topic) return;
      if (m.event === 'phx_reply' && m.ref === joinRef) {
        status.joined = m.payload?.status === 'ok';
        status.error = status.joined ? '' : 'the room refused the connection';
        if (status.joined) { retries = 0; push('hello', { role }); }
        return;
      }
      if (m.event === 'phx_error' || m.event === 'phx_close') { status.joined = false; ws.close(); return; }
      const p = m.event === 'broadcast' ? m.payload?.payload : null;
      if (!p || p.role === role) return;                  // ignore pages with the same role
      status.peerAt = performance.now();
      if (Array.isArray(p.m)) for (const msg of p.m) onMessage(msg);
    };
    ws.onclose = () => {
      status.joined = false; ws = null;
      setTimeout(connect, Math.min(5000, 500 * 2 ** retries++));   // 0.5, 1, 2, 4, 5, 5... s
    };
    ws.onerror = () => { status.error = navigator.onLine === false ? 'no internet' : 'connection failed (retrying)'; };
  }
  connect();

  setInterval(() => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++ref) })); }, HEARTBEAT_MS);
  setInterval(() => {
    if (queue.length) { push('msgs', { role, m: queue }); queue = []; }
    else if (performance.now() - lastPush >= HELLO_MS) push('hello', { role });
  }, FLUSH_MS);

  return { status, send(msg) { if (queue.length < MAX_BATCH) queue.push(msg); } };
}
