# Fan (Sunday stretch, Person C)
Raspberry Pi switches a USB fan on/off as the boat speeds up.
- Easiest: a Pi 4 can cut power to its USB ports in software with `uhubctl` (check your model supports it), so a USB fan needs no wiring.
- Pi runs a tiny HTTP server (Python, e.g. `/fan?on=1`). The race calls it with fetch().
- The browser blocks http calls from an https page: run the demo from `python3 -m http.server` on the laptop (http://localhost:8000), not GitHub Pages, when using the fan.
