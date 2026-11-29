// Browser demo of the broomhead tracker. Detection without a trained model:
//   Colour lock: click the broomhead once; pixels with the same chromaticity (brightness-independent) form blobs.
//   Motion: pixels that changed since the last frame form blobs.
// Blobs become Detections in native video pixels and go through the exact tracker logic (broom_track.js, a port of
// broom_track.py). Sources: synthetic sweep (no camera needed), webcam, or a local video file. Nothing leaves the page.
import { Box, Detection, Tracker } from './broom_track.js';

const $ = (id) => document.getElementById(id);
const view = $('view'), vctx = view.getContext('2d');
const graph = $('graph'), gctx = graph.getContext('2d');
const PW = 320;                                     // processing width (height follows the aspect ratio)
const proc = document.createElement('canvas'), pctx = proc.getContext('2d', { willReadFrequently: true });

// ---------------- Sources ----------------
const video = document.createElement('video');
video.muted = true; video.playsInline = true;
const synth = document.createElement('canvas'); synth.width = 1280; synth.height = 720;
let source = 'synth', paused = false, stream = null;

function srcSize() {
  return source === 'synth' ? [synth.width, synth.height] : [video.videoWidth || 0, video.videoHeight || 0];
}
function srcElement() { return source === 'synth' ? synth : video; }

// Synthetic scene: a broom sweeping across a low camera view, leaving the frame at both sides.
const SYN_COLOR = [214, 160, 52];
function drawSynth(t) {
  const c = synth.getContext('2d'), W = synth.width, H = synth.height;
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#7d8a93'); g.addColorStop(0.55, '#9aa3a6'); g.addColorStop(0.56, '#6d6256'); g.addColorStop(1, '#4a4239');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.fillStyle = 'rgba(0,0,0,0.12)';
  for (let i = 0; i < 18; i++) c.fillRect(((i * 97) % W), H * 0.56 + ((i * 53) % (H * 0.4)), 140, 4);  // floorboards
  // sweep: smooth back-and-forth that overshoots both edges (exits), 7 s period
  const ph = (t % 7) / 7, x = W / 2 + Math.sin(ph * Math.PI * 2) * W * 0.68;
  const y = H * 0.74 + Math.sin(t * 5) * 6, w = 230, h = 70;
  c.strokeStyle = '#3c3530'; c.lineWidth = 14;                      // handle (dull, unlike the head)
  c.beginPath(); c.moveTo(x, y - h / 2); c.lineTo(x - 140, -20); c.stroke();
  c.fillStyle = `rgb(${SYN_COLOR})`; c.fillRect(x - w / 2, y - h / 2, w, h);   // head
  c.fillStyle = 'rgba(90,60,20,0.35)';
  for (let k = 0; k < 22; k++) c.fillRect(x - w / 2 + 6 + k * 10, y - h / 2 + 10, 3, h - 14);   // bristles
}

async function useCamera() {
  stopCamera();
  const id = $('camSel').value;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: id ? { deviceId: { exact: id }, width: { ideal: 1280 } } : { width: { ideal: 1280 } }, audio: false });
  } catch (e) { hint(`Camera unavailable (${e.name}). ${e.message}`); return; }
  video.srcObject = stream; video.src = '';
  await video.play();
  const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.deviceId);
  const cur = stream.getVideoTracks()[0].getSettings().deviceId;
  $('camSel').replaceChildren(new Option('Default camera', ''), ...inputs.map((d, i) => new Option(d.label || `Camera ${i + 1}`, d.deviceId)));
  $('camSel').value = inputs.some((d) => d.deviceId === cur) ? cur : '';
  setSource('camera');
}
function stopCamera() { stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; }
function useFile(f) {
  stopCamera();
  video.src = URL.createObjectURL(f); video.loop = true;
  video.play().then(() => setSource('file'));
}
function setSource(s) {
  source = s; resetAll();
  $('srcSynth').classList.toggle('on', s === 'synth'); $('srcCam').classList.toggle('on', s === 'camera');
  if (s === 'synth') { target = rgbToTarget(SYN_COLOR); setMode('color'); hint('Synthetic sweep: colour locked automatically. Press Z when the head is fully visible.'); }
  else hint(mode === 'color' ? 'Click the broomhead to lock its colour.' : 'Motion mode: keep the camera still.');
}

// ---------------- Detector ----------------
let mode = 'color', target = null, prevGray = null, mask = null, labels = null, parent = null, lastImage = null;
function rgbToTarget([r, g, b]) { const s = r + g + b || 1; return { cr: r / s, cg: g / s, lum: s / 3 }; }
function setMode(m) {
  mode = m; prevGray = null;
  $('modeColor').classList.toggle('on', m === 'color'); $('modeMotion').classList.toggle('on', m === 'motion');
  $('detHelp').textContent = m === 'color' ? 'Click the broomhead in the picture to lock its colour.' : 'Moving pixels form blobs; the largest moving thing is tracked.';
}

function find(i) { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; }

// Returns Detections in native pixels.
function detect(W, H, scale) {
  const img = pctx.getImageData(0, 0, W, H); lastImage = img;
  const d = img.data, n = W * H;
  if (!mask || mask.length !== n) { mask = new Uint8Array(n); labels = new Int32Array(n); parent = new Int32Array(n); prevGray = null; }
  const tol = +$('tol').value;
  if (mode === 'color') {
    if (!target) return [];
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const s = d[p] + d[p + 1] + d[p + 2];
      const lum = s / 3;
      if (lum < 18 || lum < target.lum * 0.4 || lum > target.lum * 2.3) { mask[i] = 0; continue; }
      const cr = d[p] / s - target.cr, cg = d[p + 1] / s - target.cg;
      mask[i] = cr * cr + cg * cg < tol * tol ? 1 : 0;
    }
  } else {
    if (!prevGray || prevGray.length !== n) { prevGray = new Uint8Array(n); for (let i = 0, p = 0; i < n; i++, p += 4) prevGray[i] = (d[p] + 2 * d[p + 1] + d[p + 2]) >> 2; return []; }
    const thr = 255 * tol * 0.6;
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const gv = (d[p] + 2 * d[p + 1] + d[p + 2]) >> 2;
      mask[i] = Math.abs(gv - prevGray[i]) > thr ? 1 : 0; prevGray[i] = gv;
    }
  }
  // close small gaps (bristles, motion speckle): one 3×3 dilation into labels as a temp buffer
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    labels[i] = mask[i] || (x > 0 && mask[i - 1]) || (x < W - 1 && mask[i + 1]) || (y > 0 && mask[i - W]) || (y < H - 1 && mask[i + W]) ? 1 : 0;
  }
  // connected components (union-find, 4-neighbour)
  for (let i = 0; i < n; i++) parent[i] = labels[i] ? i : -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (parent[i] < 0) continue;
    if (x > 0 && parent[i - 1] >= 0) { const a = find(i), b = find(i - 1); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); }
    if (y > 0 && parent[i - W] >= 0) { const a = find(i), b = find(i - W); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); }
  }
  const blobs = new Map();
  for (let i = 0; i < n; i++) {
    if (parent[i] < 0) continue;
    const r = find(i), x = i % W, y = (i / W) | 0;
    let b = blobs.get(r);
    if (!b) { b = { x1: x, y1: y, x2: x, y2: y, area: 0 }; blobs.set(r, b); }
    if (x < b.x1) b.x1 = x; if (x > b.x2) b.x2 = x; if (y < b.y1) b.y1 = y; if (y > b.y2) b.y2 = y;
    b.area++;
  }
  const minArea = +$('minArea').value * n;
  return [...blobs.values()].filter((b) => b.area >= minArea).sort((a, b) => b.area - a.area).slice(0, 5).map((b) => {
    const fill = b.area / ((b.x2 - b.x1 + 1) * (b.y2 - b.y1 + 1));
    // native pixels; a blob touching the processing border maps exactly onto the native border
    const box = new Box(b.x1 * scale, b.y1 * scale, (b.x2 + 1) * scale, (b.y2 + 1) * scale);
    return new Detection(box, Math.min(1, 0.45 + 0.55 * Math.min(1, fill * 1.4)));
  });
}

// ---------------- Tracking loop ----------------
let tracker = new Tracker();
let est = null, lastT = null, exits = [];
const stats = { frames: 0, detected: 0, clipped: 0, predicted: 0, lost: 0, vmin: Infinity, vmax: -Infinity, maxPosErr: 0, maxVelErr: 0 };
const hist = new Float32Array(360).fill(NaN); let histHead = 0, histT = 0;
function resetAll() { tracker = new Tracker(); est = null; lastT = null; hist.fill(NaN); prevGray = null; }

function frame(now) {
  if (paused) return;
  const [NW, NH] = srcSize();
  if (!NW || !NH) return;
  const W = PW, H = Math.round(PW * NH / NW), scale = NW / W;
  if (proc.width !== W || proc.height !== H) { proc.width = W; proc.height = H; }
  const mirror = $('mirror').checked;
  pctx.save();
  if (mirror) { pctx.translate(W, 0); pctx.scale(-1, 1); }
  pctx.drawImage(srcElement(), 0, 0, W, H);
  pctx.restore();
  const dets = detect(W, H, scale);
  est = tracker.update(now, NW, NH, dets);
  stats.frames++; stats[est.state]++;
  if (est.velocity !== null) { stats.vmin = Math.min(stats.vmin, est.velocity); stats.vmax = Math.max(stats.vmax, est.velocity); }
  if (source === 'synth' && est.state === 'detected') {   // compare with the known synthetic position
    const ph = (now % 7) / 7, truth = synth.width / 2 + Math.sin(ph * Math.PI * 2) * synth.width * 0.68;
    stats.maxPosErr = Math.max(stats.maxPosErr, Math.abs(est.box.center[0] - truth));
    const tv = Math.cos(ph * Math.PI * 2) * synth.width * 0.68 * Math.PI * 2 / 7;
    if (est.velocity !== null) stats.maxVelErr = Math.max(stats.maxVelErr, Math.abs(est.velocity - tv));
  }
  if (est.newAlert) {
    const side = est.box && est.box.center[0] > NW / 2 ? 'right' : 'left';
    exits.unshift(`${source === 'file' ? 'video +' + now.toFixed(2) + ' s' : new Date().toLocaleTimeString()} · exit ${side}`);
    $('log').textContent = exits.slice(0, 30).join('\n');
  }
  draw(NW, NH, mirror, dets);
  readout(NW);
  // velocity history at 60 Hz sampling for the graph (6 s)
  if (lastT !== null) { histT += now - lastT; while (histT >= 1 / 60) { histT -= 1 / 60; hist[histHead] = est.velocity ?? NaN; histHead = (histHead + 1) % hist.length; } }
  lastT = now;
  drawGraph(NW);
}

function draw(NW, NH, mirror, dets) {
  const VW = Math.min(NW, 1280), VH = Math.round(VW * NH / NW);
  if (view.width !== VW || view.height !== VH) { view.width = VW; view.height = VH; }
  const k = view.width / NW;
  vctx.save();
  if (mirror) { vctx.translate(view.width, 0); vctx.scale(-1, 1); }
  vctx.drawImage(srcElement(), 0, 0, view.width, view.height);
  vctx.restore();
  const rect = (b, color, w) => { vctx.strokeStyle = color; vctx.lineWidth = w; vctx.strokeRect(b.x1 * k, b.y1 * k, (b.x2 - b.x1) * k, (b.y2 - b.y1) * k); };
  for (const d of dets) rect(d.box, 'rgba(255,255,255,0.35)', 1);              // all candidate blobs
  if (tracker.zeroX !== null) {
    vctx.strokeStyle = '#4da3ff'; vctx.lineWidth = 1.5;
    vctx.beginPath(); vctx.moveTo(tracker.zeroX * k, 0); vctx.lineTo(tracker.zeroX * k, view.height); vctx.stroke();
    vctx.fillStyle = '#4da3ff'; vctx.font = '14px system-ui'; vctx.fillText('x₀', tracker.zeroX * k + 4, view.height - 10);
  }
  if (est.detection) rect(est.detection.box, '#5ae65a', 4);                   // associated detection (green)
  if (est.box) {
    rect(est.box, '#ffd84d', 1.5);                                              // estimated full box (yellow)
    const [cx, cy] = est.box.center;
    vctx.fillStyle = '#ffd84d'; vctx.beginPath(); vctx.arc(cx * k, cy * k, 4, 0, Math.PI * 2); vctx.fill();
    if (est.velocity !== null) {                                               // velocity arrow (0.25 s ahead)
      const ex = (cx + est.velocity * 0.25) * k;
      vctx.strokeStyle = '#ffd84d'; vctx.lineWidth = 3; vctx.beginPath(); vctx.moveTo(cx * k, cy * k); vctx.lineTo(ex, cy * k); vctx.stroke();
    }
  }
  $('alert').style.display = est.alert ? 'block' : 'none';
}

function readout(NW) {
  const v = est.velocity;
  $('vx').textContent = v === null ? '--' : `${v >= 0 ? '+' : ''}${v.toFixed(0)} px/s`;
  $('state').textContent = est.state; $('state').className = 'state-' + est.state;
  $('vis').textContent = est.visibility === null ? '--' : `${Math.round(est.visibility * 100)}%`;
  $('dx').textContent = est.box && tracker.zeroX !== null ? `${(est.box.center[0] - tracker.zeroX).toFixed(1)} px` : '--';
  $('vxw').textContent = v === null ? '--' : `${(v / NW).toFixed(2)} frame widths/s`;
  const [w, h] = srcSize(); $('res').textContent = `${w}×${h} · ${source}`;
}

function drawGraph(NW) {
  const W = graph.width, H = graph.height, mid = H / 2;
  gctx.fillStyle = '#0b0d0c'; gctx.fillRect(0, 0, W, H);
  gctx.strokeStyle = '#2c3431'; gctx.beginPath(); gctx.moveTo(0, mid); gctx.lineTo(W, mid); gctx.stroke();
  const range = NW * 1.5; // ±1.5 frame widths/s
  gctx.strokeStyle = '#ffd84d'; gctx.lineWidth = 2; gctx.beginPath();
  let pen = false;
  for (let i = 0; i < hist.length; i++) {
    const v = hist[(histHead + i) % hist.length];
    if (Number.isNaN(v)) { pen = false; continue; }
    const x = (i / (hist.length - 1)) * W, y = mid - Math.max(-1, Math.min(1, v / range)) * (mid - 6);
    if (pen) gctx.lineTo(x, y); else { gctx.moveTo(x, y); pen = true; }
  }
  gctx.stroke();
  gctx.fillStyle = '#9aa5a0'; gctx.font = '18px system-ui';
  gctx.fillText('+ right', 8, 22); gctx.fillText('− left', 8, H - 10); gctx.fillText('6 s', W - 34, H - 10);
}

// Timing: webcam = host clock when the frame arrives; file = media timestamps; synthetic = rAF clock.
function loopVideo() {
  if (source === 'synth') return;
  if ('requestVideoFrameCallback' in video) {
    video.requestVideoFrameCallback((now, meta) => { frame(source === 'file' ? meta.mediaTime : now / 1000); loopVideo(); });
  } else requestAnimationFrame((t) => { frame(source === 'file' ? video.currentTime : t / 1000); loopVideo(); });
}
function loopSynth(t) {
  if (source !== 'synth') return;
  if (!paused) { drawSynth(t / 1000); frame(t / 1000); }
  requestAnimationFrame(loopSynth);
}

// ---------------- UI ----------------
function hint(s) { $('hint').textContent = s; }
$('srcSynth').onclick = () => { stopCamera(); video.removeAttribute('src'); setSource('synth'); requestAnimationFrame(loopSynth); };
$('srcCam').onclick = async () => {
  if (!navigator.mediaDevices?.getUserMedia) { hint('Camera needs http://localhost (or https).'); return; }
  await useCamera(); if (source === 'camera') loopVideo();
};
$('camSel').onchange = () => { if (source === 'camera') $('srcCam').onclick(); };
$('file').onchange = (e) => { const f = e.target.files[0]; if (f) { useFile(f); setTimeout(loopVideo, 50); } };
$('modeColor').onclick = () => { setMode('color'); resetAll(); };
$('modeMotion').onclick = () => { setMode('motion'); resetAll(); };
$('mirror').onchange = () => resetAll();
view.addEventListener('click', (e) => {
  if (!lastImage || mode !== 'color') return;
  const r = view.getBoundingClientRect();
  const px = Math.round(((e.clientX - r.left) / r.width) * proc.width), py = Math.round(((e.clientY - r.top) / r.height) * proc.height);
  let R = 0, G = 0, B = 0, c = 0;
  for (let y = py - 3; y <= py + 3; y++) for (let x = px - 3; x <= px + 3; x++) {
    if (x < 0 || y < 0 || x >= proc.width || y >= proc.height) continue;
    const p = (y * proc.width + x) * 4; R += lastImage.data[p]; G += lastImage.data[p + 1]; B += lastImage.data[p + 2]; c++;
  }
  if (!c) return;
  target = rgbToTarget([R / c, G / c, B / c]); resetAll();
  hint(`Colour locked (rgb ${Math.round(R / c)}, ${Math.round(G / c)}, ${Math.round(B / c)}). Press Z with the head fully visible to set x₀.`);
});
addEventListener('keydown', (e) => {
  if (e.key === 'z' || e.key === 'Z') { if (est && !tracker.zero(est)) hint('Zero needs a fully visible broomhead (state "detected").'); }
  if (e.key === 'p' || e.key === 'P') { paused = !paused; if (source !== 'synth') paused ? video.pause() : video.play(); }
});

// Start with the synthetic sweep so the page works with no camera at all.
setSource('synth');
requestAnimationFrame(loopSynth);
window.__broom = { state: () => (est ? { state: est.state, velocity: est.velocity, visibility: est.visibility, alert: est.alert, exits: exits.length, stats } : null) };
