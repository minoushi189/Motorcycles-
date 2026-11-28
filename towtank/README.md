# towtank/ (Person B: tank screen; Person C: detect.js)
Towing-tank test: measures an object's boat parameters and shows the speed and yaw step response with
slow-motion graphs and a verdict (stable / fin added / rejected), then sends `{type:'boat', ...}` to the race.
Contracts: docs/CONTRACTS.md. Plan: docs/PLAN-v2.md.

- Until the camera part exists: a dropdown of fake objects (banana, spoon, remote, mug); keep it as a backup.
- `detect.js` (Person C, branch `camera`): MediaPipe object detection, A4/marker scale, size and mass lookup,
  sends `{type:'object', ...}`. Model files are saved in the repo (no CDN).
