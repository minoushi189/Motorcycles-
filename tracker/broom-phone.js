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
//   {type:'stroke', power, rateSpm, t, swing, need:0} for every stroke (tracker/broom-strokes.js: a low drive sweep,
//     sent ~0.2 s after its catch; t = the catch on the phone's clock; power from the drive's peak speed, swing = that
//     speed in m/s), the same message the pose camera sends, so the race rows it unchanged (in broom mode).
//
// Orientation: with screen auto-rotate off, a phone held sideways still films upright (portrait) frames with the scene
// turned 90 degrees, so a horizontal sweep would run along the frame's y. Each frame is rotated by `rot` before the
// model sees it, so the detector and tracker always work on an upright landscape picture (W, H and every coordinate in
// the messages are in that rotated frame). For portrait frames the page tries 90 and 270 for the first frames and keeps
// whichever the broomhead is detected more confidently in (upside down, the bristles point up, unlike the training
// footage); the Rotate button overrides it (0, 90, 180, 270). The screen still shows the camera as it is.
import * as ort from '../vendor/onnxruntime-web-1.30.0/ort.webgpu.bundle.min.mjs';
import { joinRoom, ROOM_RE } from '../shared/stream.js';
import { Box, Detection, Tracker } from './broom_track.js';
import { createBroomStrokes } from './broom-strokes.js';
import { DETECTOR_DIALS, DETECTOR_KEY, createSettingsStore } from './settings.js';

const MODEL = './models/broomhead-320.onnx';
const S = 320;                     // the model's input size (square, letterboxed like Ultralytics: grey 114 padding)
const CONF = 0.45;                 // detections below this are dropped (broom_camera.py's default)
const IOU = 0.5;                   // non-maximum suppression overlap
const MAX_DETS = 5;
const MAX_FPS = 20;                // frames processed per second at most: plenty for ~2 s strokes, less heat and memory
const DEBUG = new URLSearchParams(location.search).has('debug');
// Engine: the CPU (WebAssembly) by default. WebGPU is faster but on an iPhone its memory grew until iOS killed the tab
// after ~20 s ("A problem repeatedly occurred"), so it runs only when asked for with ?ep=webgpu.
const ROT_KEY = 'pulfrich.broomRot';
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ignore */ } } };
const wantGpu = new URLSearchParams(location.search).get('ep') === 'webgpu';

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
ui.count.innerHTML = '0<small>STROKES</small>';
ui.rate.textContent = '– /min';
const flash = $('flash'), power = $('power').firstElementChild;
const rotBtn = $('settingsBtn');                  // the pose page's Settings button is the broom page's Rotate button
rotBtn.textContent = 'Rotate';
$('mode').textContent = link ? 'Broomhead samples go to the race laptop over the internet.'
  : 'No room in the link: scan the QR code on the race laptop (tracker/pair.html).';
if (!link) $('go').hidden = true;

let facing = 'environment', stream = null, session = null, backend = '', inputName = '', outputName = '';
// the Rotate choice is remembered on this phone (it stays mounted the same way); no choice yet: probe for it
const savedRot = Number(store.get(ROT_KEY));
let rot = 0, probing = false, manualRot = [0, 90, 180, 270].includes(savedRot) && store.get(ROT_KEY) !== null, probeN = 0;
if (manualRot) rot = savedRot;
const probe = { 90: [], 270: [] };                 // best confidence per probed frame, for each candidate rotation
let lastOut = null, busy = false, frames = 0, fps = 0, fpsT = performance.now(), inferMs = 0, seenAt = -1;
const tracker = new Tracker({ confidence: CONF });
let rateSpm = 0;
const strokes = createBroomStrokes({
  onStroke(p, info) {
    if (info.rateSpm) rateSpm = rateSpm ? 0.5 * rateSpm + 0.5 * info.rateSpm : info.rateSpm;
    send({ type: 'stroke', power: +p.toFixed(3), rateSpm: +rateSpm.toFixed(1), t: +info.t.toFixed(4), swing: +info.peak.toFixed(2), need: 0 });
    ui.count.firstChild.nodeValue = String(strokes.count);
    ui.rate.textContent = rateSpm ? `${Math.round(rateSpm)} /min` : '– /min';
    power.style.width = `${Math.round(p * 100)}%`;
    flash.style.transition = 'none'; flash.style.opacity = '1';
    requestAnimationFrame(() => { flash.style.transition = ''; flash.style.opacity = '0'; });
  },
  onMiss(reason, info) { send({ type: 'miss', reason, swing: +info.peak.toFixed(2) }); },
});

// ---------- model ----------
// WebAssembly; with ?ep=webgpu, WebGPU on a real GPU (a software GPU, SwiftShader, is slower than wasm, and a broken
// WebGPU can stall instead of failing, so it gets a time limit), falling back to wasm.
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), ms))]);
async function realGpu() {
  try {
    const a = navigator.gpu && await withTimeout(navigator.gpu.requestAdapter(), 3000);
    return !!a && !/swiftshader/i.test(`${a.info?.architecture} ${a.info?.description} ${a.info?.device}`) && !a.isFallbackAdapter;
  } catch { return false; }
}
async function loadModel() {
  const eps = wantGpu && (await realGpu()) ? ['webgpu', 'wasm'] : ['wasm'];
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
const lb = { k: 1, ox: 0, oy: 0, W: 0, H: 0, r: 0 };
// the camera frame turned r degrees clockwise (r = 0, 90, 180, 270), letterboxed
function prepare(r) {
  const vw = video.videoWidth, vh = video.videoHeight, side = r === 90 || r === 270;
  const W = side ? vh : vw, H = side ? vw : vh;
  const k = Math.min(S / W, S / H);
  lb.k = k; lb.ox = (S - W * k) / 2; lb.oy = (S - H * k) / 2; lb.W = W; lb.H = H; lb.r = r;
  pctx.fillStyle = 'rgb(114,114,114)'; pctx.fillRect(0, 0, S, S);
  pctx.save();
  pctx.translate(S / 2, S / 2); pctx.rotate((r * Math.PI) / 180);
  pctx.drawImage(video, (-vw * k) / 2, (-vh * k) / 2, vw * k, vh * k);
  pctx.restore();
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

// ---------- drawing: the camera as it is, with the boxes turned back from the rotated frame ----------
// a point (px, py) of the frame rotated r clockwise -> the camera frame (vw x vh)
function unrotate(px, py, out) {
  const vw = video.videoWidth, vh = video.videoHeight, r = lb.r;
  if (r === 90) { out[0] = py; out[1] = vh - px; }
  else if (r === 180) { out[0] = vw - px; out[1] = vh - py; }
  else if (r === 270) { out[0] = vw - py; out[1] = px; }
  else { out[0] = px; out[1] = py; }
}
const pa = [0, 0], pb = [0, 0];
function strokeBox(b) {
  unrotate(b.x1, b.y1, pa); unrotate(b.x2, b.y2, pb);
  const x = Math.min(pa[0], pb[0]), y = Math.min(pa[1], pb[1]);
  ctx.strokeRect(x, y, Math.abs(pb[0] - pa[0]), Math.abs(pb[1] - pa[1]));
}
function draw(est) {
  ctx.drawImage(video, 0, 0, view.width, view.height);
  const lw = Math.max(3, view.width / 200);
  if (est.detection) { ctx.lineWidth = lw * 1.5; ctx.strokeStyle = '#5ae65a'; strokeBox(est.detection.box); }
  if (est.box) {
    ctx.lineWidth = lw * 0.6; ctx.strokeStyle = '#ffe100'; strokeBox(est.box);
    const [x, y] = est.box.center;
    unrotate(x, y, pa);
    ctx.fillStyle = '#ffe100'; ctx.beginPath(); ctx.arc(pa[0], pa[1], lw * 1.5, 0, Math.PI * 2); ctx.fill();
  }
}

// ---------- which way up: probe 90 / 270 on portrait frames until the broomhead has been seen in enough frames ----------
const PROBE_FRAMES = 12, PROBE_MIN_CONF = 0.3;
function startProbe() {
  strokes.reset();
  const portrait = video.videoHeight > video.videoWidth;
  probe[90].length = 0; probe[270].length = 0; probeN = 0;
  probing = portrait && !manualRot;
  if (!manualRot) rot = portrait ? 90 : 0;
  tracker.resetMotion();
}
function probeResult(r, dets) {
  probe[r].push(dets.length ? dets[0].confidence : 0);
  probeN++;
  const a = probe[90], b = probe[270];
  const seen = (l) => l.filter((c) => c >= PROBE_MIN_CONF).length;
  if (Math.min(a.length, b.length) >= PROBE_FRAMES && Math.max(seen(a), seen(b)) >= PROBE_FRAMES / 2) {
    const mean = (l) => l.reduce((x, y) => x + y, 0) / l.length;
    rot = mean(a) >= mean(b) ? 90 : 270;
    probing = false;
    tracker.resetMotion();
  }
}

// ---------- the loop: one inference at a time; frames that arrive meanwhile are skipped ----------
async function process(captureT) {
  busy = true;
  try {
    const r = probing ? (probeN % 2 ? 270 : 90) : rot;
    prepare(r);
    const t0 = performance.now();
    const result = await session.run({ [inputName]: tensor });
    const out = result[outputName];
    const ms = performance.now() - t0;
    inferMs = inferMs ? inferMs + (ms - inferMs) * 0.1 : ms;
    const dets = decode(out);
    // free the output now (with WebGPU it holds GPU/wasm buffers); ?debug keeps the last one for checking
    if (DEBUG) { lastOut?.dispose?.(); lastOut = out; } else out.dispose?.();
    if (probing) {
      probeResult(r, dets);
      ctx.drawImage(video, 0, 0, view.width, view.height);
      frames++;
      busy = false;
      return;
    }
    const est = tracker.update(captureT, lb.W, lb.H, dets);
    if (est.state !== 'lost') seenAt = performance.now();
    draw(est);
    const b = est.box, c = est.detection ? +est.detection.confidence.toFixed(3) : 0;
    send({ type: 'broom', t: +captureT.toFixed(4), st: est.state,
      x: b ? +b.center[0].toFixed(1) : null, y: b ? +b.center[1].toFixed(1) : null,
      bw: b ? +b.size[0].toFixed(1) : null, bh: b ? +b.size[1].toFixed(1) : null, c,
      vx: est.velocity === null ? null : +est.velocity.toFixed(1), W: lb.W, H: lb.H, rot: lb.r });
    strokes.update({ t: captureT, st: est.state, x: b ? b.center[0] : null, y: b ? b.center[1] : null,
      bw: b ? b.size[0] : null, vx: est.velocity });
    frames++;
  } catch (e) {
    ui.status.innerHTML = `<b class="bad">Detector error</b>: ${e.message}`;
  }
  busy = false;
}

let lastRun = 0;
function onFrame(now, meta) {
  const due = performance.now() - lastRun >= 1000 / MAX_FPS - 4;
  if (session && !busy && due && video.readyState >= 2) {
    lastRun = performance.now();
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
  send({ type: 'tracker', mode: 'broom', fps, inferMs: Math.round(inferMs), backend, seen, strokes: strokes.count, rot, probing,
    settings: { values: settings.values, rev: settings.rev } });
  const s = link?.status;
  const linkText = !s ? '<b class="bad">No room</b>'
    : !s.joined ? `<b class="bad">Not connected</b>${s.error ? `: ${s.error}` : '…'}`
    : s.peer ? '<b>Connected to the laptop</b>' : '<b>Connected</b>, waiting for the laptop';
  const det = !session ? 'loading the broomhead model…'
    : probing ? '<b class="bad">finding which way up: show the broomhead</b>'
    : seen ? 'broomhead seen' : '<b class="bad">no broomhead in view</b>';
  ui.status.innerHTML = `${linkText} · ${det} · ${fps} fps · YOLO ${Math.round(inferMs)} ms (${backend || '…'}) · turned ${rot}°`;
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
  startProbe();
}
// the camera's frame shape changes when the phone's screen rotates (auto-rotate on): find the way up again
video.addEventListener('resize', () => {
  if (!video.videoWidth) return;
  view.width = video.videoWidth; view.height = video.videoHeight;
  startProbe();
});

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
    rotBtn.hidden = false;
    onFrame();
    await modelPromise;
  } catch (e) {
    $('go').disabled = false; $('go').textContent = 'Try again';
    $('mode').textContent = e.name === 'NotAllowedError' ? 'Camera blocked: allow it in the browser\'s site settings, then try again.' : e.message;
  }
});

rotBtn.addEventListener('click', () => {
  manualRot = true; probing = false;
  rot = (rot + 90) % 360;
  store.set(ROT_KEY, String(rot));
  tracker.resetMotion(); strokes.reset();
});

$('flip').addEventListener('click', async () => {
  facing = facing === 'environment' ? 'user' : 'environment';
  try { await startCamera(); tracker.resetMotion(); } catch (e) { ui.status.textContent = e.message; }
});

// for the laptop test page (?debug): the internals
if (new URLSearchParams(location.search).has('debug')) window.broomDebug = { get session() { return session; }, get backend() { return backend; }, get fps() { return fps; }, get inferMs() { return inferMs; }, get rot() { return rot; }, get probing() { return probing; }, get probe() { return probe; }, top, tracker,
  forceProbe() { manualRot = false; store.set(ROT_KEY, null); probe[90].length = 0; probe[270].length = 0; probeN = 0; probing = true; rot = 90; },
  // the last model input (PNG) and its k best raw candidates [score, cx, cy, w, h] in model pixels, for checking against Python
  input: () => pre.toDataURL('image/png'),
  raw(k = 10) {
    const d = lastOut.data, N = lastOut.dims[2], idx = [...Array(N).keys()].sort((a, b) => d[4 * N + b] - d[4 * N + a]).slice(0, k);
    return idx.map((j) => [d[4 * N + j], d[j], d[N + j], d[2 * N + j], d[3 * N + j]]);
  } };
