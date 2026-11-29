# Architecture: phone → race pipe

The pipe for the phone's rowing measurements. No phone page uses it yet: the team's measurement module (the broom
tracker) will send through it. It carries small JSON messages, never video.

```
 PHONE (any network, internet)              Supabase Realtime              RACE (GitHub Pages or localhost)
 measurement module → joinRoom(room,   ──▶  Broadcast, channel        ──▶ race-real/strokes.js:
   {role:'phone'}).send(msg)                'rowing-<room>'                 joinRoom(getRoom(), {role:'race'})
```

- `shared/stream.js`: Supabase Realtime Broadcast over a WebSocket (Phoenix protocol, vsn 1.0.0 JSON), no library,
  nothing stored. `joinRoom(room, {role, onMessage})` returns `{send(msg), status}`. Messages are batched every
  100 ms into one broadcast `msgs` {role, m:[...]}. Each side sends `hello` once a second when idle (`status.peer`:
  the other side heard from in the last 3 s). The connection rejoins after 0.5-5 s if it drops. Messages that can't
  be sent are dropped, not queued.
- `shared/supabase-config.js`: project URL and publishable key (public by design), the same project as the online
  leaderboard.
- Rooms: `getRoom()` makes a random 10-character room once per browser (localStorage). A phone joins with the room
  in its link (`?room=`). Anyone who knows a room can send to it.
- The race (`race-real/strokes.js`) accepts `{type:'stroke', power}` (one stroke, like Space) and a heartbeat
  `{type:'tracker', seen}`, which drives the start card's "Phone connected" line.
- Measured against the team's project: 16 ms median one-way. Tested with a phone streaming strokes and heartbeats
  from GitHub Pages into a live room. Free plan: 100 messages/s, 2 million a month.
