// Broom camera: phone camera -> YOLO11n broomhead detector (tracker/models/broomhead-320.onnx, run by onnxruntime-web on
// the phone: WebGPU when the browser has it, else WebAssembly) -> broom_track.js (the same tracker as the laptop's
// broom_camera.py: association, clipped boxes, velocity fit) -> samples to the race laptop through shared/stream.js.
// Opened from the QR code on tracker/pair.html with Broom chosen (tracker/?room=<room>&mode=broom); index.html loads
// this instead of tracker.js. Uses index.html's elements.
//
// Messages (role 'phone'):
//   {type:'broom', t, st, x, y, bw, bh, c, vx, W, H}  every processed frame. t = the phone's clock (s) when the frame
//     was captured; st = 'lost' | 'detected' | 'clipped' | 'predicted'; x, y = the tracked box centre, bw, bh its size,
//     c = YOLO confidence, vx = horizontal velocity (px/s, + = right), all in pixels of the W x H camera frame.
//   {type:'tracker', mode:'broom', fps, inferMs, backend, seen, strokes, settings} at 1 Hz (seen = broomhead tracked).
// No strokes yet: they come once the calibration (README) has fixed the stroke detector and the power curve.
import * as ort from '../vendor/onnxruntime-web-1.30.0/ort.webgpu.bundle.min.mjs';
import { joinRoom, ROOM_RE } from '../shared/stream.js';
import { Box, Detection, Tracker } from './broom_track.js';
import { DETECTOR_DIALS, DETECTOR_KEY, createSettingsStore } from './settings.js';

const MODEL = './models/broomhead-320.onnx';
const S = 320;                     // the model's input size (square, letterboxed like Ultralytics: grey 114 padding)
const CONF = 0.45;                 // detections below this are dropped (broom_camera.py's default)
const IOU = 0.5;                   // non-maximum suppression overlap
const MAX_DETS = 5;

ort.env.wasm.wasmPaths = new URL('../vendor/onnxruntime-web-1.30.0/', import.meta.url).href;
ort.env.wasm.numThreads = 1;       // GitHub Pages can't enable cross-origin isolation, so no wasm threads

const room = (new URLSearchParams(location.search).get('room') || '').toLowerCase();
const settings = createSettingsStore(DETECTOR_KEY, DETECTOR_DIALS);   // only echoed in the heartbeat (the race's panel)
const link = ROOM_RE.test(room) ? joinRoom(room, { role: 'phone' }) : null;
const send = (msg) => link?.send(msg);

const $ = (id) => document.getElementById(id);
const view = $('view'), ctx = view.getContext('2d');
const video = document.createElement('video');
video.muted = true; video.playsInline = true; video.setAttribute('playsinline', '');
const ui = { count: $('count'), rate: $('rate'), status: $('status') };

// the page's texts for the broom
document.title = 'Broom camera';
$('start').querySelector('h1').textContent = 'Broom camera';
$('start').querySelector('p').textContent = 'Stand the phone side-on, 1.5 m from the line the broomhead moves along, '
  + 'lens at the head\'s height, so the whole sweep stays in the middle of the picture. Plug it in: the screen stays on.';
ui.count.innerHTML = '–<small>M/S</small>';
ui.rate.textContent = '';
$('settingsBtn').remove();
$('mode').textContent = link ? 'Broomhead samples go to the race laptop over the internet.'
  : 'No room in the link: scan the QR code on the race laptop (tracker/pair.html).';
if (!link) $('go').hidden = true;

let facing = 'environment', stream = null, session = null, backend = '', inputName = '', outputName = '';
let lastOut = null, busy = false, frames = 0, fps = 0, fpsT = performance.now(), inferMs = 0, seenAt = -1;
const tracker = new Tracker({ confidence: CONF });

// ---------- model ----------
// WebGPU on a real GPU, else WebAssembly. A software GPU (SwiftShader) is slower than wasm, and a broken WebGPU can stall
// instead of failing, so it gets a time limit.
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), ms))]);
async function realGpu() {
  try {
    const a = navigator.gpu && await withTimeout(navigator.gpu.requestAdapter(), 3000);
    return !!a && !/swiftshader/i.test(`${a.info?.architecture} ${a.info?.description} ${a.info?.device}`) && !a.isFallbackAdapter;
  } catch { return false; }
}
async function loadModel() {
  const eps = (await realGpu()) ? ['webgpu', 'wasm'] : ['wasm'];
  for (const ep of eps) {
    try {
      session = await withTimeout(ort.InferenceSession.create(MODEL, { executionProviders: [ep], graphOptimizationLevel: 'all' }),
        ep === 'webgpu' ? 20000 : 60000);
      backend = ep;
      break;
    } catch (e) { if (ep === 'wasm') throw e; }
  }
  inputName = session.inputNames[0]; outputName = session.outputNames[0];
}

// letterbox the frame into S x S, RGB 0..1, channels first (as Ultralytics does)
const pre = document.createElement('canvas');
pre.width = pre.height = S;
const pctx = pre.getContext('2d', { willReadFrequently: true });
const input = new Float32Array(3 * S * S);
let tensor = null;
const lb = { k: 1, ox: 0, oy: 0 };
function prepare() {
  const vw = video.videoWidth, vh = video.videoHeight;
  const k = Math.min(S / vw, S / vh), dw = vw * k, dh = vh * k;
  lb.k = k; lb.ox = (S - dw) / 2; lb.oy = (S - dh) / 2;
  pctx.fillStyle = 'rgb(114,114,114)'; pctx.fillRect(0, 0, S, S);
  pctx.drawImage(video, lb.ox, lb.oy, dw, dh);
  const d = pctx.getImageData(0, 0, S, S).data, n = S * S;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    input[i] = d[j] / 255; input[n + i] = d[j + 1] / 255; input[2 * n + i] = d[j + 2] / 255;
  }
  if (!tensor) tensor = new ort.Tensor('float32', input, [1, 3, S, S]);
}

// output [1, 5, N]: rows cx, cy, w, h (model pixels), score -> detections in camera pixels, after NMS
const cand = [];
const top = { c: 0, x: 0, y: 0, w: 0, h: 0 };    // the best raw candidate of the last frame, even below CONF (?debug)
function decode(out) {
  const data = out.data, N = out.dims[2];
  cand.length = 0; top.c = 0;
  for (let j = 0; j < N; j++) {
    const c = data[4 * N + j];
    if (c >= CONF) cand.push(j);
    if (c > top.c) {
      top.c = c; top.x = (data[j] - lb.ox) / lb.k; top.y = (data[N + j] - lb.oy) / lb.k;
      top.w = data[2 * N + j] / lb.k; top.h = data[3 * N + j] / lb.k;
    }
  }
  cand.sort((a, b) => data[4 * N + b] - data[4 * N + a]);
  const dets = [];
  for (const j of cand) {
    const cx = (data[j] - lb.ox) / lb.k, cy = (data[N + j] - lb.oy) / lb.k;
    const w = data[2 * N + j] / lb.k, h = data[3 * N + j] / lb.k;
    const box = Box.centered(cx, cy, w, h);
    if (dets.some((d) => iou(d.box, box) > IOU)) continue;
    dets.push(new Detection(box, data[4 * N + j]));
    if (dets.length >= MAX_DETS) break;
  }
  return dets;
}
function iou(a, b) {
  const i = a.intersection(b).area;
  return i / (a.area + b.area - i || 1);
}

// ---------- drawing ----------
function draw(est) {
  ctx.drawImage(video, 0, 0, view.width, view.height);
  const lw = Math.max(3, view.width / 200);
  if (est.detection) {
    const b = est.detection.box;
    ctx.lineWidth = lw * 1.5; ctx.strokeStyle = '#5ae65a';
    ctx.strokeRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);
  }
  if (est.box) {
    const b = est.box, [x, y] = b.center;
    ctx.lineWidth = lw * 0.6; ctx.strokeStyle = '#ffe100';
    ctx.strokeRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);
    ctx.fillStyle = '#ffe100'; ctx.beginPath(); ctx.arc(x, y, lw * 1.5, 0, Math.PI * 2); ctx.fill();
  }
}

// ---------- the loop: one inference at a time; frames that arrive meanwhile are skipped ----------
async function process(captureT) {
  busy = true;
  try {
    prepare();
    const t0 = performance.now();
    const out = (await session.run({ [inputName]: tensor }))[outputName];
    lastOut = out;
    const ms = performance.now() - t0;
    inferMs = inferMs ? inferMs + (ms - inferMs) * 0.1 : ms;
    const est = tracker.update(captureT, video.videoWidth, video.videoHeight, decode(out));
    if (est.state !== 'lost') seenAt = performance.now();
    draw(est);
    const b = est.box, c = est.detection ? +est.detection.confidence.toFixed(3) : 0;
    send({ type: 'broom', t: +captureT.toFixed(4), st: est.state,
      x: b ? +b.center[0].toFixed(1) : null, y: b ? +b.center[1].toFixed(1) : null,
      bw: b ? +b.size[0].toFixed(1) : null, bh: b ? +b.size[1].toFixed(1) : null, c,
      vx: est.velocity === null ? null : +est.velocity.toFixed(1), W: video.videoWidth, H: video.videoHeight });
    if (est.velocity !== null && b) {
      const mPerPx = 0.275 / b.size[0];                 // the broomhead's width (27.5 cm) as the ruler, for the screen only
      ui.count.firstChild.nodeValue = Math.abs(est.velocity * mPerPx).toFixed(1);
    }
    frames++;
  } catch (e) {
    ui.status.innerHTML = `<b class="bad">Detector error</b>: ${e.message}`;
  }
  busy = false;
}

function onFrame(now, meta) {
  if (session && !busy && video.readyState >= 2) {
    // the frame's capture time when the browser gives it, else its presentation time (both performance.now() ms)
    const t = (meta?.captureTime || meta?.expectedDisplayTime || now || performance.now()) / 1000;
    process(t);
  } else if (!session && video.readyState >= 2) ctx.drawImage(video, 0, 0, view.width, view.height);
  const n = performance.now();
  if (n - fpsT >= 1000) { fps = Math.round((frames * 1000) / (n - fpsT)); frames = 0; fpsT = n; }
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(onFrame);
  else requestAnimationFrame(onFrame);
}

setInterval(() => {
  const seen = seenAt >= 0 && performance.now() - seenAt < 1000;
  send({ type: 'tracker', mode: 'broom', fps, inferMs: Math.round(inferMs), backend, seen, strokes: 0,
    settings: { values: settings.values, rev: settings.rev } });
  const s = link?.status;
  const linkText = !s ? '<b class="bad">No room</b>'
    : !s.joined ? `<b class="bad">Not connected</b>${s.error ? `: ${s.error}` : '…'}`
    : s.peer ? '<b>Connected to the laptop</b>' : '<b>Connected</b>, waiting for the laptop';
  const det = session ? (seen ? 'broomhead seen' : '<b class="bad">no broomhead in view</b>') : 'loading the broomhead model…';
  ui.status.innerHTML = `${linkText} · ${det} · ${fps} fps · YOLO ${Math.round(inferMs)} ms (${backend || '…'})`;
}, 1000);

// ---------- camera ----------
async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(isSecureContext ? 'This browser has no camera access.'
      : 'The camera needs https: open the link from the QR code (it starts with https://).');
  }
  stream?.getTracks().forEach((t) => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false,
  });
  video.srcObject = stream;
  await video.play();
  view.width = video.videoWidth; view.height = video.videoHeight;
  view.classList.toggle('mirror', facing === 'user');
}

let wakeLock = null;
async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed: plug in + raise auto-lock */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && wakeLock?.released !== false) keepAwake(); });

const modelPromise = loadModel().catch((e) => { ui.status.innerHTML = `<b class="bad">Broomhead model failed</b>: ${e.message}`; });

$('go').addEventListener('click', async () => {
  $('go').disabled = true; $('go').textContent = 'Starting…';
  try {
    await startCamera();
    keepAwake();
    $('start').hidden = true;
    $('flip').hidden = false;
    onFrame();
    await modelPromise;
  } catch (e) {
    $('go').disabled = false; $('go').textContent = 'Try again';
    $('mode').textContent = e.name === 'NotAllowedError' ? 'Camera blocked: allow it in the browser\'s site settings, then try again.' : e.message;
  }
});

$('flip').addEventListener('click', async () => {
  facing = facing === 'environment' ? 'user' : 'environment';
  try { await startCamera(); tracker.resetMotion(); } catch (e) { ui.status.textContent = e.message; }
});

// for the laptop test page (?debug): the internals
if (new URLSearchParams(location.search).has('debug')) window.broomDebug = { get session() { return session; }, get backend() { return backend; }, get fps() { return fps; }, get inferMs() { return inferMs; }, top, tracker,
  // the last model input (PNG) and its k best raw candidates [score, cx, cy, w, h] in model pixels, for checking against Python
  input: () => pre.toDataURL('image/png'),
  raw(k = 10) {
    const d = lastOut.data, N = lastOut.dims[2], idx = [...Array(N).keys()].sort((a, b) => d[4 * N + b] - d[4 * N + a]).slice(0, k);
    return idx.map((j) => [d[4 * N + j], d[j], d[N + j], d[2 * N + j], d[3 * N + j]]);
  } };
