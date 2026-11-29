// Rowing camera: phone camera -> MediaPipe Pose -> strokes (tracker/rowing.js) -> the race.
// Opened on the phone from the QR code on tracker/pair.html (tracker/?room=<room>, from GitHub Pages). Sends each
// stroke and a status heartbeat to the race through shared/stream.js (Supabase Realtime), so the race can run on
// GitHub Pages or on the laptop. Messages: {type:'stroke', power, rateSpm, t, swing, need}; {type:'miss', reason,
// swing}; {type:'tracker', fps, seen, strokes, settings:{values, rev}} at 1 Hz. The detector's dials (Settings here, or
// S on the race, which sends {type:'tracker-settings', values, rev}) are tracker/settings.js: the newest change wins.
import { PoseLandmarker } from '../vendor/mediapipe-tasks-vision-1.2.3/vision_bundle.mjs';
import { joinRoom, ROOM_RE } from '../shared/stream.js';
import { createStrokeDetector } from './rowing.js';
import { DETECTOR_DIALS, DETECTOR_KEY, createSettingsStore, detectorOptions, buildDials } from './settings.js';

const WASM = '../vendor/mediapipe-tasks-vision-1.2.3/wasm/';
const MODEL = './models/pose_landmarker_lite.task';
const room = (new URLSearchParams(location.search).get('room') || '').toLowerCase();
const settings = createSettingsStore(DETECTOR_KEY, DETECTOR_DIALS);
const link = ROOM_RE.test(room) ? joinRoom(room, {
  role: 'phone',
  onMessage(m) {
    // the race changed the dials: take them if they are newer than ours
    if (m.type === 'tracker-settings' && settings.adopt(m.values, m.rev)) { applySettings(); dials?.refresh(); }
  },
}) : null;

const $ = (id) => document.getElementById(id);
const view = $('view'), ctx = view.getContext('2d');
const video = document.createElement('video');
video.muted = true; video.playsInline = true; video.setAttribute('playsinline', '');

const ui = { count: $('count'), rate: $('rate'), power: $('power').firstElementChild, status: $('status'), flash: $('flash'),
  last: $('last'), meterDot: $('meterDot'), meterIn: $('meterIn'), meterOut: $('meterOut') };
let facing = 'environment', stream = null, landmarker = null, delegate = '';
let frames = 0, fps = 0, fpsT = performance.now(), lastVideoTime = -1;
$('mode').textContent = link ? 'Strokes go to the race over the internet.'
  : 'No room in the link: scan the QR code on the race laptop (tracker/pair.html).';
if (!link) $('go').hidden = true;

const send = (msg) => link?.send(msg);

const detector = createStrokeDetector({
  ...detectorOptions(settings.values),
  onStroke(power, rateSpm, info) {
    send({ type: 'stroke', power: +power.toFixed(2), rateSpm: +rateSpm.toFixed(1),
      t: +info.t.toFixed(3), swing: +info.swing.toFixed(3), need: +info.need.toFixed(3) });
    ui.count.firstChild.nodeValue = String(detector.count);
    ui.power.style.width = `${Math.round(power * 100)}%`;
    ui.flash.style.transition = 'none'; ui.flash.style.opacity = '1';
    requestAnimationFrame(() => { ui.flash.style.transition = ''; ui.flash.style.opacity = '0'; });
    ui.last.textContent = `Last stroke: ${info.swing.toFixed(2)} torso lengths (needs ${info.need.toFixed(2)})`;
  },
  onMiss(reason, info) {
    send({ type: 'miss', reason, swing: +info.swing.toFixed(3) });
    ui.last.textContent = `Not counted (${reason === 'too-fast' ? 'faster than the fastest rate' : reason})`;
  },
});
function applySettings() { detector.set(detectorOptions(settings.values)); }

// ---------- tuning panel: the dials and a live meter of the hands along the stroke line ----------
const dials = buildDials($('dials'), DETECTOR_DIALS, settings, applySettings);
$('defaults').addEventListener('click', () => { settings.reset(); applySettings(); dials.refresh(); });
$('settingsBtn').addEventListener('click', () => { $('settings').hidden = !$('settings').hidden; });
$('closeSettings').addEventListener('click', () => { $('settings').hidden = true; });
const METER_RANGE = 0.6;                                  // torso lengths either side of the middle
const meterPos = (x) => `${50 + 50 * Math.max(-1, Math.min(1, x / METER_RANGE))}%`;
function drawMeter() {
  if ($('settings').hidden) return;
  const ok = detector.ready;
  ui.meterDot.style.left = meterPos(ok ? detector.signal : 0);
  ui.meterDot.style.opacity = ok ? '1' : '0.25';
  ui.meterIn.style.left = meterPos(detector.threshold);
  ui.meterOut.style.left = meterPos(-detector.threshold);
}

setInterval(() => {
  send({ type: 'tracker', fps, seen: detector.seen, strokes: detector.count,
    settings: { values: settings.values, rev: settings.rev } });
  const r = detector.rateSpm;
  ui.rate.textContent = r ? `${Math.round(r)} /min` : '– /min';
  const s = link?.status;
  const linkText = !s ? '<b class="bad">No room</b>'
    : !s.joined ? `<b class="bad">Not connected</b>${s.error ? `: ${s.error}` : '…'}`
    : s.peer ? '<b>Connected to the race</b>'
    : '<b>Connected</b>, waiting for the race page';
  const pose = landmarker ? (detector.seen ? 'rower seen' : '<b class="bad">no rower in view</b>') : 'loading pose model…';
  ui.status.innerHTML = `${linkText} · ${pose} · ${fps} fps ${delegate}`;
}, 1000);

// ---------- camera + pose ----------
async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(isSecureContext ? 'This browser has no camera access.'
      : 'The camera needs https: open the link from the QR code (it starts with https://).');
  }
  stream?.getTracks().forEach((t) => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }, audio: false,
  });
  video.srcObject = stream;
  await video.play();
  view.width = video.videoWidth; view.height = video.videoHeight;
  view.classList.toggle('mirror', facing === 'user');
}

async function loadPose() {
  const fileset = { wasmLoaderPath: WASM + 'vision_wasm_internal.js', wasmBinaryPath: WASM + 'vision_wasm_internal.wasm' };
  const opts = (d) => ({ baseOptions: { modelAssetPath: MODEL, delegate: d }, runningMode: 'VIDEO', numPoses: 1 });
  try {
    landmarker = await PoseLandmarker.createFromOptions(fileset, opts('GPU')); delegate = '(GPU)';
  } catch {
    landmarker = await PoseLandmarker.createFromOptions(fileset, opts('CPU')); delegate = '(CPU)';
  }
}

const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24]];
function drawPose(lm) {
  const w = view.width, h = view.height;
  ctx.lineWidth = Math.max(3, w / 160); ctx.strokeStyle = '#9fe0b4';
  ctx.beginPath();
  for (let i = 0; i < BONES.length; i++) {
    const a = lm[BONES[i][0]], b = lm[BONES[i][1]];
    if (a.visibility < 0.5 || b.visibility < 0.5) continue;
    ctx.moveTo(a.x * w, a.y * h); ctx.lineTo(b.x * w, b.y * h);
  }
  ctx.stroke();
  ctx.fillStyle = '#f28dbd';
  for (const k of [15, 16]) {
    if (lm[k].visibility < 0.5) continue;
    ctx.beginPath(); ctx.arc(lm[k].x * w, lm[k].y * h, ctx.lineWidth * 2.5, 0, Math.PI * 2); ctx.fill();
  }
}

function onResult(result) {
  const lm = result.landmarks[0];
  detector.update(performance.now() / 1000, lm, view.width / view.height);
  if (lm) drawPose(lm);
}

function frame() {
  if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    ctx.drawImage(video, 0, 0, view.width, view.height);
    if (landmarker) landmarker.detectForVideo(video, performance.now(), onResult);
    frames++;
    drawMeter();
  }
  const now = performance.now();
  if (now - fpsT >= 1000) { fps = Math.round((frames * 1000) / (now - fpsT)); frames = 0; fpsT = now; }
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(frame);
  else requestAnimationFrame(frame);
}

// ---------- screen on ----------
let wakeLock = null;
async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed: plug in + raise auto-lock */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && wakeLock?.released !== false) keepAwake(); });

// ---------- start ----------
const posePromise = loadPose().catch((e) => { ui.status.innerHTML = `<b class="bad">Pose model failed</b>: ${e.message}`; });

$('go').addEventListener('click', async () => {
  $('go').disabled = true; $('go').textContent = 'Starting…';
  try {
    await startCamera();
    keepAwake();
    $('start').hidden = true;
    $('flip').hidden = false;
    $('settingsBtn').hidden = false;
    await posePromise;
    frame();
  } catch (e) {
    $('go').disabled = false; $('go').textContent = 'Try again';
    $('mode').textContent = e.name === 'NotAllowedError' ? 'Camera blocked: allow it in the browser\'s site settings, then try again.' : e.message;
  }
});

$('flip').addEventListener('click', async () => {
  facing = facing === 'environment' ? 'user' : 'environment';
  try { await startCamera(); detector.reset(); } catch (e) { ui.status.textContent = e.message; }
});
