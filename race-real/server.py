#!/usr/bin/env python3
"""Serve the Pulfrich Arcade site locally, plus a small leaderboard for race-real/.

    python3 race-real/server.py          # then open http://localhost:8000/race-real/
    python3 race-real/server.py 8010     # another port

It serves the repo as plain static files, exactly like `python3 -m http.server`, and adds two endpoints:
    GET  /api/leaderboard   -> JSON list of entries: [{"name", "score", "photo"}] in file order
    POST /api/leaderboard   <- JSON {"name": str, "score": 0-100, "photo": "data:image/jpeg;base64,..." or null}
    POST /api/broom-log     <- JSON {"session": "a-z0-9-", "lines": [{...}, ...]}: the broom camera's samples, forwarded
                               by tracker/pair.html, appended to calibration/broom-<session>.jsonl (one JSON per line)

The leaderboard stays on this computer, in leaderboard/ at the repo root (git-ignored):
    leaderboard/leaderboard.csv   columns: name,score,photo   (photo = path of the photo file, or empty)
    leaderboard/photos/*.jpg

Standard library only; it listens on 127.0.0.1, so only this computer can reach it.
"""
import base64
import binascii
import csv
import json
import os
import re
import sys
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, 'leaderboard')
PHOTO_DIR = os.path.join(DATA_DIR, 'photos')
CSV_PATH = os.path.join(DATA_DIR, 'leaderboard.csv')
CAL_DIR = os.path.join(ROOT, 'calibration')    # broom camera logs (git-ignored)
SESSION_RE = re.compile(r'^[a-z0-9-]{1,40}$')
FIELDS = ['name', 'score', 'photo']
MAX_BODY = 3_000_000          # bytes: a webcam JPEG is ~20-60 KB
MAX_NAME = 30
JPEG_PREFIX = 'data:image/jpeg;base64,'
lock = threading.Lock()


def clean_name(value):
    name = re.sub(r'[\x00-\x1f\x7f]', '', str(value)).strip()[:MAX_NAME]
    if name[:1] in ('=', '+', '-', '@'):
        name = "'" + name     # keep spreadsheet apps from reading it as a formula
    return name


def read_rows():
    if not os.path.exists(CSV_PATH):
        return []
    with open(CSV_PATH, newline='', encoding='utf-8') as f:
        rows = []
        for r in csv.DictReader(f):
            try:
                rows.append({'name': r.get('name', ''), 'score': int(r.get('score') or 0), 'photo': r.get('photo') or ''})
            except ValueError:
                continue
        return rows


def save_photo(data_url, name):
    if not isinstance(data_url, str) or not data_url.startswith(JPEG_PREFIX):
        raise ValueError('photo must be a JPEG data URL')
    raw = base64.b64decode(data_url[len(JPEG_PREFIX):], validate=True)
    if raw[:3] != b'\xff\xd8\xff':
        raise ValueError('photo is not a JPEG')
    os.makedirs(PHOTO_DIR, exist_ok=True)
    slug = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')[:20] or 'rower'
    stem = f'{time.strftime("%Y%m%d-%H%M%S")}-{slug}'
    fname, k = stem + '.jpg', 1
    while os.path.exists(os.path.join(PHOTO_DIR, fname)):
        k += 1
        fname = f'{stem}-{k}.jpg'
    with open(os.path.join(PHOTO_DIR, fname), 'wb') as f:
        f.write(raw)
    return 'leaderboard/photos/' + fname      # relative to the repo root (and the site's URL root)


class Handler(SimpleHTTPRequestHandler):
    # The site changes often while we work on it: make the browser check every file again (an unchanged file is
    # still answered with a short 304), so an edited page or module is never run from an old cached copy.
    def end_headers(self):
        if not self.path.startswith('/api/'):
            self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def send_json(self, code, obj):
        body = json.dumps(obj).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split('?')[0] == '/api/leaderboard':
            with lock:
                return self.send_json(200, read_rows())
        return super().do_GET()

    def do_POST(self):
        if self.path.split('?')[0] == '/api/broom-log':
            return self.broom_log()
        if self.path.split('?')[0] != '/api/leaderboard':
            return self.send_json(404, {'error': 'not found'})
        try:
            n = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            n = 0
        if n <= 0 or n > MAX_BODY:
            return self.send_json(413, {'error': 'body missing or too large'})
        try:
            body = json.loads(self.rfile.read(n))
            name = clean_name(body.get('name', ''))
            score = max(0, min(100, int(body.get('score'))))
            if not name:
                raise ValueError('name is empty')
            with lock:
                photo = save_photo(body['photo'], name) if body.get('photo') else ''
                os.makedirs(DATA_DIR, exist_ok=True)
                new_file = not os.path.exists(CSV_PATH)
                with open(CSV_PATH, 'a', newline='', encoding='utf-8') as f:
                    w = csv.DictWriter(f, fieldnames=FIELDS)
                    if new_file:
                        w.writeheader()
                    w.writerow({'name': name, 'score': score, 'photo': photo})
                rows = read_rows()
        except (ValueError, TypeError, KeyError, binascii.Error, json.JSONDecodeError) as e:
            return self.send_json(400, {'error': str(e)})
        return self.send_json(200, {'ok': True, 'index': len(rows) - 1, 'rows': rows})


    # The broom camera's samples (tracker/broom-phone.js -> Supabase -> tracker/pair.html -> here), for calibration.
    def broom_log(self):
        try:
            n = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            n = 0
        if n <= 0 or n > MAX_BODY:
            return self.send_json(413, {'error': 'body missing or too large'})
        try:
            body = json.loads(self.rfile.read(n))
            session = str(body.get('session', ''))
            lines = body.get('lines')
            if not SESSION_RE.match(session) or not isinstance(lines, list):
                raise ValueError('need session (a-z0-9-) and a list of lines')
            text = ''.join(json.dumps(line, separators=(',', ':')) + '\n' for line in lines if isinstance(line, dict))
            with lock:
                os.makedirs(CAL_DIR, exist_ok=True)
                with open(os.path.join(CAL_DIR, f'broom-{session}.jsonl'), 'a', encoding='utf-8') as f:
                    f.write(text)
        except (ValueError, TypeError, json.JSONDecodeError) as e:
            return self.send_json(400, {'error': str(e)})
        return self.send_json(200, {'ok': True, 'n': len(lines)})


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    server = ThreadingHTTPServer(('127.0.0.1', port), partial(Handler, directory=ROOT))
    print(f'Serving {ROOT} at http://localhost:{port}/  (race: http://localhost:{port}/race-real/)')
    print(f'Leaderboard file: {CSV_PATH}')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
