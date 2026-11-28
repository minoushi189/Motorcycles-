#!/usr/bin/env python3
"""Serve the Pulfrich Arcade site locally, plus a small leaderboard for race-real/ and a relay for a phone camera.

    python3 race-real/server.py          # then open http://localhost:8000/race-real/
    python3 race-real/server.py 8010     # another port
    python3 race-real/server.py --lan    # also let a phone on the same Wi-Fi be the rowing camera (see README)

It serves the repo as plain static files, exactly like `python3 -m http.server`, and adds:
    GET  /api/leaderboard   -> JSON list of entries: [{"name", "score", "photo"}] in file order
    POST /api/leaderboard   <- JSON {"name": str, "score": 0-100, "photo": "data:image/jpeg;base64,..." or null}
    POST /api/stroke        <- JSON {"type": "stroke", "power": 0..1, "rateSpm"} or {"type": "tracker", "fps", "seen", "strokes"}
    GET  /api/events        -> Server-Sent Events: every message POSTed to /api/stroke (shared/remote.js reads it)
    GET  /api/pair          -> JSON {"lan", "url"}: the phone's tracker link, for tracker/pair.html

The leaderboard stays on this computer, in leaderboard/ at the repo root (git-ignored):
    leaderboard/leaderboard.csv   columns: name,score,photo   (photo = path of the photo file, or empty)
    leaderboard/photos/*.jpg

The main server listens on 127.0.0.1 only. With --lan a second, HTTPS server (port 8443) listens on the network
for the phone: it serves only tracker/, vendor/ and shared/, and takes strokes only with the pairing key from the
QR code. Phones only give a web page the camera over https, so it uses a self-signed certificate made on first run
(.certs/, git-ignored): the phone warns once, tap Advanced -> Proceed.

Standard library only.
"""
import base64
import binascii
import csv
import json
import os
import queue
import re
import secrets
import socket
import ssl
import sys
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, 'leaderboard')
PHOTO_DIR = os.path.join(DATA_DIR, 'photos')
CSV_PATH = os.path.join(DATA_DIR, 'leaderboard.csv')
FIELDS = ['name', 'score', 'photo']
MAX_BODY = 3_000_000          # bytes: a webcam JPEG is ~20-60 KB
MAX_NAME = 30
JPEG_PREFIX = 'data:image/jpeg;base64,'
lock = threading.Lock()
CERT_DIR = os.path.join(ROOT, '.certs')
MAX_STROKE_BODY = 2000
LAN_PREFIXES = ('/tracker/', '/vendor/', '/shared/')     # all the phone needs; never leaderboard/ or dotfiles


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
    def send_json(self, code, obj):
        body = json.dumps(obj).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split('?')[0]
        if path == '/api/leaderboard':
            with lock:
                return self.send_json(200, read_rows())
        if path == '/api/events':
            return self.stream_events()
        if path == '/api/pair':
            return self.send_json(200, pair_info())
        return super().do_GET()

    def do_POST(self):
        path = self.path.split('?')[0]
        if path == '/api/stroke':
            return self.post_stroke()
        if path != '/api/leaderboard':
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



    # ---- phone camera relay ----
    def post_stroke(self):
        try:
            n = int(self.headers.get('Content-Length') or 0)
        except ValueError:
            n = 0
        if n <= 0 or n > MAX_STROKE_BODY:
            return self.send_json(413, {'error': 'body missing or too large'})
        try:
            msg = clean_stroke(json.loads(self.rfile.read(n)))
        except (ValueError, TypeError, AttributeError, json.JSONDecodeError) as e:
            return self.send_json(400, {'error': str(e)})
        relay.publish(json.dumps(msg))
        return self.send_json(200, {'ok': True, 'listeners': relay.count()})

    def stream_events(self):
        q = relay.subscribe()
        try:
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(b'retry: 1000\n\n')            # reconnect after 1 s if the server restarts
            while True:
                try:
                    data = q.get(timeout=10)
                    self.wfile.write(b'data: ' + data.encode() + b'\n\n')
                except queue.Empty:
                    self.wfile.write(b': ping\n\n')         # keeps the connection open; finds closed tabs
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass
        finally:
            relay.unsubscribe(q)

    def log_message(self, fmt, *args):
        # one line per request is noise for the 1 Hz tracker heartbeat: only log the phone's errors
        if self.path.startswith('/api/stroke') and len(args) > 1 and str(args[1]).startswith('2'):
            return
        super().log_message(fmt, *args)


class LanHandler(Handler):
    """What the phone sees over HTTPS: the tracker page and its files, and /api/stroke with the pairing key."""
    timeout = 30

    def allowed(self):
        path = self.path.split('?')[0]
        return path.startswith(LAN_PREFIXES) and '/.' not in path and '..' not in path

    def do_GET(self):
        if not self.allowed():
            return self.send_json(404, {'error': 'not found'})
        return SimpleHTTPRequestHandler.do_GET(self)

    def do_HEAD(self):
        if not self.allowed():
            return self.send_json(404, {'error': 'not found'})
        return SimpleHTTPRequestHandler.do_HEAD(self)

    def do_POST(self):
        if self.path.split('?')[0] != '/api/stroke':
            return self.send_json(404, {'error': 'not found'})
        key = self.path.partition('?')[2]
        if not secrets.compare_digest(key.encode(), ('k=' + PAIR['key']).encode()):
            return self.send_json(403, {'error': 'wrong pairing key: scan the QR code on tracker/pair.html again'})
        return self.post_stroke()


def clean_stroke(body):
    """Only the fields the race uses, with sane ranges: the phone is on a shared network."""
    kind = body.get('type')
    if kind == 'stroke':
        power = float(body.get('power', 0.7))
        rate = float(body.get('rateSpm', 0))
        if power != power or rate != rate:
            raise ValueError('not a number')
        return {'type': 'stroke', 'power': max(0.0, min(1.0, power)), 'rateSpm': max(0.0, min(80.0, rate))}
    if kind == 'tracker':
        return {'type': 'tracker', 'fps': max(0, min(120, int(body.get('fps', 0)))),
                'seen': bool(body.get('seen')), 'strokes': max(0, int(body.get('strokes', 0)))}
    raise ValueError('type must be stroke or tracker')


class Relay:
    """Fans each message out to every open /api/events stream (one queue per stream)."""
    def __init__(self):
        self.lock = threading.Lock()
        self.queues = set()

    def subscribe(self):
        q = queue.Queue(maxsize=100)
        with self.lock:
            self.queues.add(q)
        return q

    def unsubscribe(self, q):
        with self.lock:
            self.queues.discard(q)

    def count(self):
        with self.lock:
            return len(self.queues)

    def publish(self, data):
        with self.lock:
            qs = list(self.queues)
        for q in qs:
            try:
                q.put_nowait(data)
            except queue.Full:                     # a stalled tab: drop, strokes are only useful when fresh
                pass


relay = Relay()
PAIR = {'port': None, 'key': secrets.token_urlsafe(6), 'hint': ''}


def pair_info():
    """The phone's link, looked up now: joining a hotspot changes this laptop's address, no restart needed."""
    if not PAIR['port']:
        return {'lan': False, 'url': None, 'hint': ''}
    ips = lan_ips()
    if not ips:
        return {'lan': True, 'url': None, 'hint': 'This laptop is not on any network: join the Wi-Fi or hotspot the phone is on.'}
    hint = PAIR['hint'] or (WSL_HINT if in_wsl_nat(ips[0]) else '')
    return {'lan': True, 'url': f'https://{ips[0]}:{PAIR["port"]}/tracker/?k={PAIR["key"]}', 'hint': hint}


WSL_HINT = ('This server is running inside WSL, which the phone cannot reach. Stop it and start it '
            'with Windows Python instead (see README: Phone camera).')


def lan_ips():
    """This computer's address on the Wi-Fi (the one the phone must use) first, then any others."""
    ips = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('10.255.255.255', 1))           # UDP connect sends nothing: it just picks the outgoing interface
        ips.append(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if ip not in ips and not ip.startswith('127.'):
                ips.append(ip)
    except OSError:
        pass
    return ips


def in_wsl_nat(ip):
    try:
        with open('/proc/version') as f:
            wsl = 'microsoft' in f.read().lower()
    except OSError:
        return False
    return wsl and ip.startswith('172.')


def https_context(ips):
    cert, key = os.path.join(CERT_DIR, 'cert.pem'), os.path.join(CERT_DIR, 'key.pem')
    if not (os.path.exists(cert) and os.path.exists(key)):
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        from selfsigned import write_cert
        print('Making a self-signed HTTPS certificate (once, a few seconds)...')
        write_cert(cert, key, ips=ips + ['127.0.0.1'], names=['localhost'])
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(cert, key)
    return ctx


class QuietTLSServer(ThreadingHTTPServer):
    def handle_error(self, request, client_address):
        err = sys.exc_info()[1]
        if isinstance(err, (ssl.SSLError, ConnectionError, TimeoutError)):
            return          # the phone refusing the certificate until you tap Proceed, or a dropped connection
        super().handle_error(request, client_address)


def main():
    sys.stdout.reconfigure(line_buffering=True)     # show the pairing link at once, even in a log
    args = sys.argv[1:]
    lan = '--lan' in args
    nums = [a for a in args if a.isdigit()]
    port = int(nums[0]) if nums else 8000
    lan_port = int(nums[1]) if len(nums) > 1 else 8443

    server = ThreadingHTTPServer(('127.0.0.1', port), partial(Handler, directory=ROOT))
    print(f'Serving {ROOT} at http://localhost:{port}/  (race: http://localhost:{port}/race-real/)')
    print(f'Leaderboard file: {CSV_PATH}')

    if lan:
        lan_server = QuietTLSServer(('0.0.0.0', lan_port), partial(LanHandler, directory=ROOT))   # every network
        lan_server.socket = https_context(lan_ips()).wrap_socket(
            lan_server.socket, server_side=True, do_handshake_on_connect=False)       # handshake in the request thread
        threading.Thread(target=lan_server.serve_forever, daemon=True).start()
        PAIR['port'] = lan_port
        info = pair_info()
        print(f'\nPhone camera: open http://localhost:{port}/tracker/pair.html on this laptop and scan the QR code')
        print(f'  (or type on the phone: {info["url"] or "join a network first"})')
        if info['hint']:
            print('\n  WARNING: ' + info['hint'])
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
