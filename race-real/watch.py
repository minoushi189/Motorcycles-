#!/usr/bin/env python3
"""Print what the phone camera sends, live: every stroke and the 1 Hz tracker heartbeat.

    python race-real/watch.py            # server on http://localhost:8000
    python race-real/watch.py 8010       # another port
    python race-real/watch.py --csv      # also save everything to strokes-<time>.csv in the current folder

Reads GET /api/events (Server-Sent Events) from race-real/server.py, the same stream the race page uses.
Run it on the same computer as the server, with the same Python (Windows Python if the server runs on Windows).
Standard library only. Ctrl+C to stop.
"""
import csv
import json
import sys
import time
import urllib.request

args = sys.argv[1:]
port = next((int(a) for a in args if a.isdigit()), 8000)
url = f'http://localhost:{port}/api/events'
writer = None
if '--csv' in args:
    path = time.strftime('strokes-%Y%m%d-%H%M%S.csv')
    f = open(path, 'w', newline='', encoding='utf-8')
    writer = csv.writer(f)
    writer.writerow(['time', 'type', 'power', 'rateSpm', 'fps', 'seen', 'strokes'])
    print(f'Saving to {path}')

t0, n, last_stroke = time.time(), 0, None
print(f'Listening to {url} (Ctrl+C to stop)\n')
while True:
    try:
        with urllib.request.urlopen(url, timeout=30) as r:
            for raw in r:
                line = raw.decode('utf-8').strip()
                if not line.startswith('data: '):
                    continue
                m = json.loads(line[6:])
                now = time.time()
                ts = time.strftime('%H:%M:%S', time.localtime(now)) + f'.{int(now * 1000) % 1000:03d}'
                if m['type'] == 'stroke':
                    n += 1
                    gap = f'{now - last_stroke:5.2f} s since last' if last_stroke else '   first stroke'
                    last_stroke = now
                    bar = '#' * round(m['power'] * 20)
                    print(f'{ts}  STROKE {n:3d}  power {m["power"]:.2f} {bar:<20}  rate {m["rateSpm"]:5.1f}/min  {gap}', flush=True)
                elif m['type'] == 'tracker':
                    seen = 'rower in view' if m['seen'] else 'NO ROWER IN VIEW'
                    print(f'{ts}  phone   {m["fps"]:3d} fps  {seen:<16}  {m["strokes"]} strokes counted on the phone', flush=True)
                if writer:
                    writer.writerow([f'{now - t0:.3f}', m['type'], m.get('power', ''), m.get('rateSpm', ''),
                                     m.get('fps', ''), m.get('seen', ''), m.get('strokes', '')])
                    f.flush()
    except KeyboardInterrupt:
        break
    except OSError as e:
        print(f'(no server at {url}: {e}; retrying in 2 s)', flush=True)
        time.sleep(2)
