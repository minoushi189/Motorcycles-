# Plan v2: Towing Tank Boat Race
Flow: object on mat → camera measures → towing-tank test (speed and yaw step
response; stable / fin added / rejected) → 3D race on the Cam, rowing with arms.
Rules: timing sets speed (out of time with the crew = faster), power sets
direction (heavier than the crew = turn away from your side).

## Branches and owners (each touches only its own folders)
- race3d (Person A): race3d/. Rowing controls: virtual bow-side crew at 28 spm,
  timing bonus eta = 0.5 + 0.7·(1−cos φ)/2, turning moment N = (Fjudge−Fcrew)·d,
  sync meter, power bar, steering assist.
- physics (Person B): physics/, towtank/. Surge-sway-yaw equations, RK4 at 1/120 s,
  ITTC 1957 drag, Clarke derivatives, fin option, eigenvalue check, step
  response, smallest-fin search, reject if L/B<3 or B/T>6. Towing-tank screen
  with slow-motion graphs and verdict.
- camera (Person C): towtank/detect.js, tracker/. MediaPipe object detection
  and pose, model files downloaded into the repo (no CDN). A4/marker scale,
  size and mass lookup, stroke detection, power, One Euro filter,
  3-stroke calibration. Debug page showing the messages sent.

## Timeline
- Sat: build parts on their own with fake data, then join up for 1 h. Goal: a banana
  goes end to end.
- Sun 0:00–1:30 fix and tune · 1:30–2:30 polish · 2:30 code freeze ·
  3:00–4:00 set up and rehearse.
- Cut order: glasses mode → fin animation → camera measuring → arm tracking
  (Space fallback). Never cut: tank graphs and out-of-time rowing.

## Rules
No paid APIs, no CDNs, no secrets. Don't edit shared/ or race/ without asking.
PR to main only when a part works on its own. Credit all assets in CREDITS.md.
