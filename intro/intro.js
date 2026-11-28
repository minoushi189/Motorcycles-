// Showcase: objects that come out of the screen.
//
// A point cloud rotating about a VERTICAL axis, drawn with orthographic projection:
//   screenX = x·cosθ + z·sinθ      depth z' = -x·sinθ + z·cosθ   (z' > 0 = towards the viewer)
// d(screenX)/dt = ω·z', so every dot's sideways speed is ω × its own depth. That is exactly what the
// Pulfrich effect turns back into depth, so with the grey filter the whole cloud reads as a solid object:
// front half out of the screen, back half behind it. ω = speed × rightwardInFrontSign(cfg), so the near half
// moves in the direction that appears in front for the configured filter eye.
//
// Scenes: 1 PROOF sphere (no depth cues at all), 2 Cambridge eight, 3 firefly swarm.
// Keys: A auto-play, 1/2/3 scene, R reverse, C depth cues, Up/Down speed, H hide text, F fullscreen.
import { loadConfig } from '../shared/config.js';
import { velocityForDepth, depthForVelocity, rightwardInFrontSign, cmToPx } from '../shared/depth.js';
import { fullscreenCanvas } from '../shared/canvas.js';
import { startLoop } from '../shared/loop.js';

const cfg = loadConfig();
const view = fullscreenCanvas('#000');
const ppc = cfg.pxPerCm;

const SCENE_SECONDS = 12;
const TILT = 0.21;                 // rad, slight view from above
const COS_T = Math.cos(TILT), SIN_T = Math.sin(TILT);
const EASE_RATE = 2.5;             // 1/s: how fast sideways speeds ease to a new target (no depth jitter)
const SPEED_MIN = 0.4, SPEED_MAX = 6, SPEED_STEP = 0.2;

// ---------- Point models (built once, cm units, x/z horizontal, y up) ----------
// Categories select a colour: 0 main, 1 accent, 2 highlight.
function makeModel(maxN) {
  return { n: 0, x: new Float32Array(maxN), y: new Float32Array(maxN), z: new Float32Array(maxN), c: new Uint8Array(maxN) };
}
function add(m, x, y, z, c) {
  if (m.n >= m.x.length) return;
  m.x[m.n] = x; m.y[m.n] = y; m.z[m.n] = z; m.c[m.n] = c; m.n++;
}
function addLine(m, ax, ay, az, bx, by, bz, count, c) {
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    add(m, ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t, c);
  }
}
function addBall(m, cx, cy, cz, r, count, c) {
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const rr = Math.sqrt(1 - y * y), a = i * golden;
    add(m, cx + r * rr * Math.cos(a), cy + r * y, cz + r * rr * Math.sin(a), c);
  }
}

// 1) Sphere: ~900 golden-spiral dots, all identical.
const SPHERE_R = 11;
const sphere = makeModel(900);
addBall(sphere, 0, 0, 0, SPHERE_R, 900, 0);

// 2) Cambridge eight, bow at +x. Width exaggerated so it has visible depth when seen end-on.
const BOAT_HALF = 12;
const boat = makeModel(1100);
(function buildBoat() {
  const L = BOAT_HALF;
  const halfWidth = (x) => 1.15 * Math.pow(Math.max(0, 1 - (x / L) ** 2), 0.7);
  const keelDepth = (x) => 0.9 * Math.max(0, 1 - (x / L) ** 4);
  const Y0 = -0.9; // shift the whole model down so it rotates about its visual centre
  // Gunwales and keel.
  for (let i = 0; i < 120; i++) {
    const x = -L + (2 * L * i) / 119, w = halfWidth(x);
    add(boat, x, Y0, w, 0);
    add(boat, x, Y0, -w, 0);
  }
  for (let i = 0; i < 90; i++) {
    const x = -L + (2 * L * i) / 89;
    add(boat, x, Y0 - keelDepth(x), 0, 0);
  }
  // Hull ribs (cross sections).
  for (let k = 0; k < 11; k++) {
    const x = -L * 0.85 + (1.7 * L * k) / 10, w = halfWidth(x), d = keelDepth(x);
    for (let j = 1; j < 10; j++) {
      const a = (Math.PI * j) / 10;
      add(boat, x, Y0 - d * Math.sin(a), w * Math.cos(a), 0);
    }
  }
  // 8 rowers facing the stern, oars on alternating sides.
  for (let k = 0; k < 8; k++) {
    const sx = -7.4 + k * 2.0;          // seat
    const side = k % 2 === 0 ? 1 : -1;  // rigger side
    const shoulderX = sx - 0.25, shoulderY = Y0 + 2.0;
    addLine(boat, sx, Y0 + 0.2, 0, shoulderX, shoulderY, 0, 9, 2);       // torso
    addBall(boat, shoulderX - 0.05, shoulderY + 0.5, 0, 0.35, 10, 2);     // head
    const hx = sx - 0.9, hy = Y0 + 1.0, hz = -side * 0.45;                // oar handle
    addLine(boat, shoulderX, shoulderY - 0.1, 0, hx, hy, hz, 6, 2);       // arms
    const pinX = sx - 0.3, pinY = Y0 + 0.6, pinZ = side * 1.7;            // rigger pin
    addLine(boat, sx - 0.3, Y0, side * halfWidth(sx - 0.3), pinX, pinY, pinZ, 4, 0); // rigger
    // Oar: handle → pin → blade, swept slightly towards the bow.
    const bx = sx + 1.6, by = Y0 - 0.4, bz = side * 7.6;
    addLine(boat, hx, hy, hz, bx, by, bz, 24, 1);
    for (let u = 0; u < 4; u++) {
      for (let v = 0; v < 3; v++) {
        add(boat, bx - 0.25 + u * 0.17, by - 0.25 + v * 0.25, bz + side * (0.2 + u * 0.05), 1);
      }
    }
  }
  // Cox at the stern, facing the bow, sitting lower.
  const cx = -9.6;
  addLine(boat, cx, Y0 + 0.1, 0, cx + 0.2, Y0 + 1.3, 0, 6, 1);
  addBall(boat, cx + 0.25, Y0 + 1.75, 0, 0.35, 10, 1);
})();

// 3) Fireflies: fixed depths, sideways speed straight from velocityForDepth.
const FLY_N = 320, FLY_ZMAX = 8, WRAP_MARGIN = 30;
const fly = {
  x: new Float32Array(FLY_N), yFrac: new Float32Array(FLY_N), z: new Float32Array(FLY_N),
  vPx: new Float32Array(FLY_N), bobA: new Float32Array(FLY_N), bobW: new Float32Array(FLY_N), bobP: new Float32Array(FLY_N),
};
for (let i = 0; i < FLY_N; i++) {
  fly.z[i] = -FLY_ZMAX + 2 * FLY_ZMAX * Math.random();
  fly.vPx[i] = cmToPx(velocityForDepth(fly.z[i], cfg), cfg);
  fly.x[i] = -WRAP_MARGIN + Math.random() * (innerWidth + 2 * WRAP_MARGIN);
  fly.yFrac[i] = 0.08 + 0.84 * Math.random();
  fly.bobA[i] = 4 + 10 * Math.random();
  fly.bobW[i] = 0.6 + 1.2 * Math.random();
  fly.bobP[i] = Math.random() * Math.PI * 2;
}
const FLY_VMAX = Math.abs(velocityForDepth(FLY_ZMAX, cfg));
const FLY_VMIN = Math.abs(velocityForDepth(-FLY_ZMAX, cfg));

// ---------- Depth-bucketed dot renderer (no sorting, no allocations) ----------
// Buckets go far → near, so drawing them in order is back-to-front. Each (bucket, colour) is one path + one fill.
const NB = 10, NC = 3, MAX_DOTS = 1200;
const sx = new Float32Array(MAX_DOTS), sy = new Float32Array(MAX_DOTS), sd = new Float32Array(MAX_DOTS);
const sc = new Uint8Array(MAX_DOTS);
const bucketIdx = new Int32Array(NB * NC * MAX_DOTS);
const bucketCount = new Int32Array(NB * NC);

const COLOURS = [
  [[235, 245, 255], [140, 230, 205], [255, 255, 255]], // rotating models: white / Cambridge blue / white
  [[255, 225, 120], [255, 225, 120], [255, 225, 120]], // fireflies
];
// palette[set][colour][bucket] precomputed CSS strings
const palette = COLOURS.map((set) => set.map(([r, g, b]) => {
  const out = [];
  for (let k = 0; k < NB; k++) {
    const f = 0.28 + 0.72 * (k / (NB - 1));
    out.push(`rgb(${Math.round(r * f)},${Math.round(g * f)},${Math.round(b * f)})`);
  }
  return out;
}));
const radiusScale = new Float32Array(NB);
for (let k = 0; k < NB; k++) radiusScale[k] = 0.5 + 0.9 * (k / (NB - 1));

function drawDots(ctx, n, dMin, dMax, cues, r0, set) {
  bucketCount.fill(0);
  const span = dMax - dMin;
  for (let i = 0; i < n; i++) {
    let b = NB - 1;
    if (cues) {
      b = Math.floor(((sd[i] - dMin) / span) * NB);
      if (b < 0) b = 0; else if (b >= NB) b = NB - 1;
    }
    const slot = b * NC + sc[i];
    bucketIdx[slot * MAX_DOTS + bucketCount[slot]++] = i;
  }
  const TAU = Math.PI * 2;
  for (let b = 0; b < NB; b++) {
    const r = cues ? r0 * radiusScale[b] : r0;
    for (let c = 0; c < NC; c++) {
      const slot = b * NC + c, cnt = bucketCount[slot];
      if (cnt === 0) continue;
      ctx.fillStyle = palette[set][c][b];
      ctx.beginPath();
      const base = slot * MAX_DOTS;
      for (let j = 0; j < cnt; j++) {
        const i = bucketIdx[base + j];
        ctx.moveTo(sx[i] + r, sy[i]);
        ctx.arc(sx[i], sy[i], r, 0, TAU);
      }
      ctx.fill();
    }
  }
}

// ---------- State ----------
const SCENES = [
  { name: '1. PROOF: a ball of identical dots', model: sphere, radius: SPHERE_R },
  { name: '2. A Cambridge eight', model: boat, radius: BOAT_HALF },
  { name: '3. Fireflies at their own depths', model: null, radius: 0 },
];
let scene = 0, sceneT = 0, auto = true;
let speed = 2.6, dir = 1, cues = false, showHud = true;
const inFront = rightwardInFrontSign(cfg);
let omega = speed * dir * inFront;   // eased towards the target
let flyDir = dir;                    // eased towards dir (reverses the swarm smoothly)
let theta = 0;

function selectScene(i) { scene = i; sceneT = 0; hudDirty = true; }

addEventListener('keydown', (e) => {
  const k = e.key;
  if (k === '1' || k === '2' || k === '3') selectScene(+k - 1);
  else if (k === 'a' || k === 'A') auto = !auto;
  else if (k === 'r' || k === 'R') dir = -dir;
  else if (k === 'c' || k === 'C') cues = !cues;
  else if (k === 'h' || k === 'H') showHud = !showHud;
  else if (k === 'ArrowUp') speed = Math.min(SPEED_MAX, Math.round((speed + SPEED_STEP) * 10) / 10);
  else if (k === 'ArrowDown') speed = Math.max(SPEED_MIN, Math.round((speed - SPEED_STEP) * 10) / 10);
  else return;
  hudDirty = true;
  if (k.startsWith('Arrow')) e.preventDefault();
});

// ---------- HUD: drawn to an offscreen canvas only when something changes ----------
const HUD_W = 760, HUD_H = 150;
const hud = document.createElement('canvas');
const hctx = hud.getContext('2d');
let hudDpr = 0, hudDirty = true;
let lastFps = -1, lastSlow = -1, lastSecs = -1;

function renderHud(stats) {
  const dpr = devicePixelRatio || 1;
  if (dpr !== hudDpr) {
    hudDpr = dpr;
    hud.width = Math.round(HUD_W * dpr); hud.height = Math.round(HUD_H * dpr);
    hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  hctx.clearRect(0, 0, HUD_W, HUD_H);
  const s = SCENES[scene];
  hctx.fillStyle = '#fff';
  hctx.font = 'bold 20px system-ui, sans-serif';
  hctx.fillText(s.name, 16, 30);
  hctx.fillStyle = '#9ab';
  hctx.font = '14px system-ui, sans-serif';
  hctx.fillText('Grey filter over ONE eye. Swap eyes and the spin flips.', 16, 54);
  let line3;
  if (s.model) {
    const w = speed * dir * inFront;
    const vEdge = w * s.radius; // sideways speed of the nearest dot, cm/s
    const near = depthForVelocity(vEdge, cfg), far = depthForVelocity(-vEdge, cfg);
    line3 = `Spin ${speed.toFixed(1)} rad/s${dir < 0 ? ' (reversed)' : ''}  ·  edge ${Math.abs(vEdge).toFixed(0)} cm/s  →  `
      + `near edge ${near >= 0 ? '+' : ''}${near.toFixed(1)} cm, far edge ${far >= 0 ? '+' : ''}${far.toFixed(1)} cm`;
  } else {
    line3 = `Depths −${FLY_ZMAX} to +${FLY_ZMAX} cm  ·  sideways ${FLY_VMIN.toFixed(0)}–${FLY_VMAX.toFixed(0)} cm/s from velocityForDepth`
      + `${dir < 0 ? '  (reversed)' : ''}`;
  }
  hctx.fillText(line3, 16, 76);
  const secs = auto ? Math.max(0, Math.ceil(SCENE_SECONDS - sceneT)) : 0;
  hctx.fillText(`Cues ${cues || !s.model ? 'ON' : 'OFF'} (C)  ·  auto ${auto ? 'ON, next in ' + secs + ' s' : 'OFF'} (A)  ·  `
    + `${cfg.eyeDelayMs} ms delay, ${cfg.filterEye} eye filtered`, 16, 98);
  hctx.fillStyle = stats.slowFrames > 0 ? '#f88' : '#8c8';
  hctx.fillText(`FPS ${stats.fps}   slow frames ${stats.slowFrames}`, 16, 120);
  hctx.fillStyle = '#567';
  hctx.fillText('1/2/3 scene · R reverse · Up/Down speed · H hide · F fullscreen', 16, 142);
}

// ---------- Frame ----------
startLoop((dt, t, stats) => {
  const { ctx, w, h } = view;

  sceneT += dt;
  if (auto && sceneT >= SCENE_SECONDS) selectScene((scene + 1) % SCENES.length);

  const ease = 1 - Math.exp(-EASE_RATE * dt);
  omega += (speed * dir * inFront - omega) * ease;
  flyDir += (dir - flyDir) * ease;
  theta += omega * dt;

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);

  const s = SCENES[scene];
  if (s.model) {
    const m = s.model, cx = w / 2, cy = h / 2;
    const ct = Math.cos(theta), st = Math.sin(theta);
    // Cue depth follows what the lens shows: with spin reversed the geometric front is seen behind.
    const cueSign = Math.sign(omega * inFront) || 1;
    for (let i = 0; i < m.n; i++) {
      const x = m.x[i], z = m.z[i];
      const xr = x * ct + z * st;
      const zr = -x * st + z * ct;
      const yr = m.y[i] * COS_T - zr * SIN_T; // tilt: near side drops a little
      sx[i] = cx + xr * ppc;
      sy[i] = cy - yr * ppc;
      sd[i] = zr * cueSign;
      sc[i] = m.c[i];
    }
    const r0 = Math.max(1.6, 0.065 * ppc);
    drawDots(ctx, m.n, -s.radius, s.radius, cues, r0, 0);
  } else {
    const span = w + 2 * WRAP_MARGIN;
    for (let i = 0; i < FLY_N; i++) {
      let x = fly.x[i] + fly.vPx[i] * flyDir * dt;
      if (x > w + WRAP_MARGIN) x -= span;      // wrap only off-screen
      else if (x < -WRAP_MARGIN) x += span;
      fly.x[i] = x;
      sx[i] = x;
      sy[i] = fly.yFrac[i] * h + fly.bobA[i] * Math.sin(fly.bobW[i] * t + fly.bobP[i]);
      sd[i] = fly.z[i] * (Math.sign(flyDir) || 1);
      sc[i] = 0;
    }
    drawDots(ctx, FLY_N, -FLY_ZMAX, FLY_ZMAX, true, Math.max(2, 0.08 * ppc), 1);
  }

  if (showHud) {
    const secs = auto ? Math.ceil(SCENE_SECONDS - sceneT) : -1;
    if (hudDirty || stats.fps !== lastFps || stats.slowFrames !== lastSlow || secs !== lastSecs) {
      lastFps = stats.fps; lastSlow = stats.slowFrames; lastSecs = secs; hudDirty = false;
      renderHud(stats);
    }
    ctx.drawImage(hud, 0, 0, HUD_W, HUD_H);
  }
});
