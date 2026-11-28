// Race skeleton: depth perception first. Side view of the Cam from the towpath, camera panning with the race.
//
// How the depth is built (all speeds come from shared/depth.js, never hand-tuned):
// - "Forward" on screen is the direction that appears IN FRONT for the configured filter eye
//   (rightwardInFrontSign). Swap the filter to the other eye and the whole scene turns inside out.
// - The camera pans along with the race, so everything fixed to the world (far bank, trees, boathouses,
//   bridge piers, ripples) slides backward at one speed, the one that puts it BANK_Z behind the screen. Realism:
//   the far bank sits behind every boat, and a boat that stops dead in the water drifts back with the bank
//   and sinks to the bank's depth (that's Oxford breaking down).
// - A boat's sideways screen speed is its speed relative to the camera, so FASTER = further forward on screen
//   = closer to you. The player's slowest speed is still faster than the water, so they never look like
//   they are rowing backwards; they just fall behind the pace and sink into the screen.
// - Only horizontal motion carries depth. Lanes (height on the water, size) are optional extra cues (key C)
//   that agree with the lens; turn them off to prove the depth comes from the lens alone.
// - Every speed change is eased, objects only wrap/spawn/despawn off-screen, nothing allocates per frame.
//
// Keys: Space row · C lane/size cues · H hide text · R restart · F fullscreen.
import { loadConfig } from '../shared/config.js';
import { velocityForDepth, depthForVelocity, rightwardInFrontSign, cmToPx, pxToCm } from '../shared/depth.js';
import { fullscreenCanvas } from '../shared/canvas.js';
import { startLoop } from '../shared/loop.js';
import { publish } from '../shared/channel.js';
import { createRowingInput } from '../shared/input.js';

const cfg = loadConfig();
const view = fullscreenCanvas('#06121b');
// Slower decay than the default: ~0.8 strokes/s holds speed, 2/s reaches +4 cm in a few seconds.
const rowing = createRowingInput({ decayPerSec: 0.1 });
const FWD = rightwardInFrontSign(cfg);     // +1: forward = rightward on screen; -1: forward = leftward

// ---------- Depth design (cm; + = towards you) ----------
const BANK_Z = -3;                         // world-fixed things (bank, piers, ripples)
const PLAYER_Z_MIN = -2, PLAYER_Z_MAX = 4; // easy paddle → flat out
const OXFORD_Z = 1.5;                      // hoverboat's perfect constant pace
const HAZARDS = [
  { kind: 'pier',   z: BANK_Z, lenCm: 1.6 },   // static: moves with the bank
  { kind: 'swan',   z: -2.2,   lenCm: 1.4 },   // swimming slowly
  { kind: 'barge',  z: -1,     lenCm: 7.0 },   // chugging slower than the race
  { kind: 'launch', z: 3.5,    lenCm: 2.6 },   // coaching launch, faster than the crews
];
const HIT_DZ = 1;                          // depths overlap within ±1 cm (CLAUDE.md)
const EASE = 2.5;                          // 1/s easing for every speed change
const RACE_S = 60, OX_RUN_S = 10, OX_DOWN_S = 10;

// Forward screen speeds (cm/s, + = forward) from depth.js.
const fwdSpeed = (z) => velocityForDepth(z, cfg) * FWD;
const depthOfFwd = (vf) => depthForVelocity(vf * FWD, cfg);
const V_BANK = fwdSpeed(BANK_Z);           // negative: the world slides backward
// River scale: Oxford's speed through the water is 5 m/s.
const M_PER_CM = 5 / (fwdSpeed(OXFORD_Z) - V_BANK);

// ---------- Layout ----------
const Y_BANK_TOP = 0.20, Y_WATER = 0.40, Y_FAR_LANE = 0.47, Y_NEAR_LANE = 0.86;
const Z_FAR = BANK_Z - 0.5, Z_NEAR = PLAYER_Z_MAX + 1;
const BOAT_LEN_CM = 7.5, WRAP_M = 4;       // wrap margin in cm beyond the screen edges
let cues = true, showHud = true;

function laneY(z, fixedFrac, h) {
  if (!cues) return fixedFrac * h;
  let f = (z - Z_FAR) / (Z_NEAR - Z_FAR);
  f = f < 0 ? 0 : f > 1 ? 1 : f;
  return h * (Y_FAR_LANE + (Y_NEAR_LANE - Y_FAR_LANE) * f);
}
const sizeFor = (z) => (cues ? 1 + 0.045 * z : 1);
// u = forward coordinate in cm (0 = back edge of the screen). Screen x in px:
const toPx = (u, w) => (FWD > 0 ? cmToPx(u, cfg) : w - cmToPx(u, cfg));

// ---------- World-fixed scenery (pooled, recycled off-screen) ----------
const N_SCENERY = 24, N_RIPPLES = 70;
const scen = { u: new Float32Array(N_SCENERY), kind: new Uint8Array(N_SCENERY), a: new Float32Array(N_SCENERY), b: new Float32Array(N_SCENERY) };
const rip = { u: new Float32Array(N_RIPPLES), y: new Float32Array(N_RIPPLES), len: new Float32Array(N_RIPPLES) };
function rollScenery(i, u) { scen.u[i] = u; scen.kind[i] = Math.random() < 0.7 ? 0 : 1; scen.a[i] = Math.random(); scen.b[i] = Math.random(); }
function rollRipple(i, u) { rip.u[i] = u; rip.y[i] = Math.random(); rip.len[i] = 0.4 + Math.random() * 1.2; }

// ---------- Boats and hazards ----------
const player = { id: 'player', u: 0, v: 0, z: 0, lane: 0.80, len: BOAT_LEN_CM, kind: 'eight' };
const oxford = { id: 'oxford', u: 0, v: 0, z: 0, lane: 0.62, len: BOAT_LEN_CM, kind: 'hover' };
const MAX_HAZ = 8;
const haz = [];
for (let i = 0; i < MAX_HAZ; i++) haz.push({ id: 'h' + i, active: false, type: 0, u: 0, v: 0, z: 0, lane: 0.5, len: 1, hit: false, kind: '' });
const BOATS = [player, oxford];
const drawList = new Array(2 + MAX_HAZ); // reused every frame, sorted far → near
const reveal = [];                         // reused publish payload objects
for (let i = 0; i < 2 + MAX_HAZ; i++) reveal.push({ id: '', kind: '', xCm: 0, zCm: 0 });

let raceT, spawnT, hits, playerDist, oxfordDist, oxfordDown, finished, flashT, lastPublish = 0;

function reset() {
  const widthCm = pxToCm(view.w, cfg);
  raceT = 0; spawnT = 1.5; hits = 0; playerDist = 0; oxfordDist = 0; oxfordDown = false; finished = false; flashT = 0;
  player.u = widthCm * 0.35; player.v = fwdSpeed(PLAYER_Z_MIN); player.z = PLAYER_Z_MIN;
  oxford.u = widthCm * 0.55; oxford.v = fwdSpeed(OXFORD_Z); oxford.z = OXFORD_Z;
  for (const h of haz) h.active = false;
  const span = widthCm + 2 * WRAP_M;
  for (let i = 0; i < N_SCENERY; i++) rollScenery(i, -WRAP_M + (span * i) / N_SCENERY);
  for (let i = 0; i < N_RIPPLES; i++) rollRipple(i, -WRAP_M + span * Math.random());
}
reset();

function spawnHazard(widthCm) {
  const h = haz.find((x) => !x.active);
  if (!h) return;
  const t = Math.floor(Math.random() * HAZARDS.length), spec = HAZARDS[t];
  h.active = true; h.type = t; h.kind = spec.kind; h.z = spec.z; h.len = spec.lenCm; h.hit = false;
  h.v = fwdSpeed(spec.z);
  // Enter from the edge it moves away from, fully off-screen.
  h.u = h.v >= 0 ? -WRAP_M - h.len : widthCm + WRAP_M + h.len;
  h.lane = 0.5 + 0.35 * Math.random();
}

addEventListener('keydown', (e) => {
  if (e.key === 'c' || e.key === 'C') cues = !cues;
  else if (e.key === 'h' || e.key === 'H') showHud = !showHud;
  else if (e.key === 'r' || e.key === 'R') reset();
});

// ---------- Static backdrop (pre-rendered gradients, created once) ----------
let skyGrad = null, waterGrad = null, gradH = 0;
function ensureGradients(ctx, h) {
  if (gradH === h) return;
  gradH = h;
  skyGrad = ctx.createLinearGradient(0, 0, 0, h * Y_WATER);
  skyGrad.addColorStop(0, '#0a1a2a'); skyGrad.addColorStop(1, '#16334a');
  waterGrad = ctx.createLinearGradient(0, h * Y_WATER, 0, h);
  waterGrad.addColorStop(0, '#0b2633'); waterGrad.addColorStop(1, '#04111a');
}

// ---------- Drawing ----------
function drawEight(ctx, x, y, s, hull, crew, w) {
  const L = cmToPx(BOAT_LEN_CM, cfg) * s, hh = 5 * s;
  ctx.fillStyle = hull;
  ctx.beginPath(); ctx.ellipse(x, y, L / 2, hh, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = hull; ctx.lineWidth = 2 * s;
  ctx.beginPath();
  for (let k = 0; k < 8; k++) {           // oars, alternating near (down) and far (up)
    const ox = x + (k - 3.5) * L * 0.09, dy = (k % 2 ? -1 : 1) * 16 * s;
    ctx.moveTo(ox, y); ctx.lineTo(ox - FWD * 10 * s, y + dy);
  }
  ctx.stroke();
  ctx.fillStyle = crew;
  ctx.beginPath();
  for (let k = 0; k < 8; k++) { const rx = x + (k - 3.5) * L * 0.09; ctx.moveTo(rx + 3.5 * s, y - 8 * s); ctx.arc(rx, y - 8 * s, 3.5 * s, 0, Math.PI * 2); }
  const cx = x - FWD * L * 0.44; ctx.moveTo(cx + 3 * s, y - 6 * s); ctx.arc(cx, y - 6 * s, 3 * s, 0, Math.PI * 2); // cox at stern
  ctx.fill();
}
function drawHover(ctx, x, y, s, down) {
  const L = cmToPx(BOAT_LEN_CM, cfg) * s;
  ctx.fillStyle = down ? '#5a4a6a' : '#b08fe0';
  ctx.fillRect(x - L / 2, y - 7 * s, L, 10 * s);
  ctx.fillStyle = down ? '#333' : '#e6d8ff';
  ctx.fillRect(x - L / 2 + 6 * s, y + 3 * s, L - 12 * s, 4 * s); // hover skirt
}
function drawHazard(ctx, o, x, y, s, h) {
  const L = cmToPx(o.len, cfg) * s;
  if (o.kind === 'pier') {
    ctx.fillStyle = o.hit ? '#a66' : '#8a8f96';
    ctx.fillRect(x - L / 2, h * Y_BANK_TOP + 20, L, y - h * Y_BANK_TOP);
  } else if (o.kind === 'swan') {
    ctx.fillStyle = o.hit ? '#f99' : '#ffffff';
    ctx.beginPath(); ctx.ellipse(x, y, L / 2, 8 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(x + FWD * L * 0.3 - 2 * s, y - 24 * s, 4 * s, 22 * s);
  } else if (o.kind === 'barge') {
    ctx.fillStyle = o.hit ? '#c66' : '#c9783a';
    ctx.fillRect(x - L / 2, y - 14 * s, L, 18 * s);
    ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x - L * 0.3, y - 26 * s, L * 0.45, 12 * s);
  } else {
    ctx.fillStyle = o.hit ? '#f88' : '#f4d35e';
    ctx.beginPath(); ctx.moveTo(x + FWD * L / 2, y); ctx.lineTo(x - FWD * L / 2, y - 12 * s); ctx.lineTo(x - FWD * L / 2, y + 6 * s); ctx.fill();
  }
}

// ---------- HUD: offscreen, redrawn at 8 Hz or on change ----------
const HUD_W = 900, HUD_H = 120;
const hud = document.createElement('canvas'), hctx = hud.getContext('2d');
let hudDpr = 0, hudT = 1;
function renderHud(stats, s) {
  const dpr = devicePixelRatio || 1;
  if (dpr !== hudDpr) { hudDpr = dpr; hud.width = HUD_W * dpr; hud.height = HUD_H * dpr; hctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  hctx.clearRect(0, 0, HUD_W, HUD_H);
  hctx.font = 'bold 18px system-ui, sans-serif'; hctx.fillStyle = '#fff';
  const lead = Math.round(playerDist - oxfordDist);
  hctx.fillText(finished ? `FINISH! ${playerDist > oxfordDist ? 'Cambridge wins' : 'Oxford wins'} by ${Math.abs(lead)} m. Now swap the filter to the other eye. R = restart`
    : `${Math.max(0, RACE_S - raceT).toFixed(0)} s   ·   you ${playerDist.toFixed(0)} m   Oxford ${oxfordDist.toFixed(0)} m   (${lead >= 0 ? '+' : ''}${lead} m)   ·   hits ${hits}`, 16, 28);
  hctx.font = '14px system-ui, sans-serif'; hctx.fillStyle = '#9ab';
  hctx.fillText(`Grey filter over your ${cfg.filterEye.toUpperCase()} eye. SPACE = row. Faster = closer to you. Dodge by changing depth.`, 16, 52);
  hctx.fillText(`Your speed ${(s * 100).toFixed(0)}% → ${player.z >= 0 ? '+' : ''}${player.z.toFixed(1)} cm   ·   Oxford ${oxfordDown ? 'BROKEN DOWN, sinking to the bank' : 'running at +' + OXFORD_Z + ' cm'}   ·   bank ${BANK_Z} cm`, 16, 74);
  hctx.fillStyle = stats.slowFrames ? '#f88' : '#8c8';
  hctx.fillText(`FPS ${stats.fps}  slow frames ${stats.slowFrames}  ·  cues ${cues ? 'ON' : 'OFF (lens only)'} (C)  ·  input ${rowing.source}  ·  H hide`, 16, 96);
}

// ---------- Frame ----------
startLoop((dt, t, stats) => {
  const { ctx, w, h } = view;
  const widthCm = pxToCm(w, cfg), span = widthCm + 2 * WRAP_M;
  const ease = 1 - Math.exp(-EASE * dt);

  // --- Simulation ---
  const s = rowing.update(dt);
  if (!finished) {
    raceT += dt;
    if (raceT >= RACE_S) finished = true;
  }
  // Player: rowing input (already eased) → depth → forward screen speed.
  const pTarget = fwdSpeed(PLAYER_Z_MIN + (PLAYER_Z_MAX - PLAYER_Z_MIN) * s);
  player.v += (pTarget - player.v) * ease;
  // Oxford: 10 s perfect pace, 10 s broken (stops in the water → drifts back with the bank).
  const ph = raceT % (OX_RUN_S + OX_DOWN_S);
  oxfordDown = ph >= OX_RUN_S;
  oxford.v += ((oxfordDown ? V_BANK : fwdSpeed(OXFORD_Z)) - oxford.v) * ease;
  for (const b of BOATS) {
    b.u += b.v * dt;
    if (b.u > widthCm + WRAP_M) b.u -= span; else if (b.u < -WRAP_M) b.u += span; // wrap off-screen only
    b.z = depthOfFwd(b.v);
  }
  if (!finished) {
    playerDist += (player.v - V_BANK) * dt * M_PER_CM;
    oxfordDist += (oxford.v - V_BANK) * dt * M_PER_CM;
  }
  // Scenery and ripples: world-fixed, slide back with the pan, recycle off-screen.
  for (let i = 0; i < N_SCENERY; i++) { scen.u[i] += V_BANK * dt; if (scen.u[i] < -WRAP_M) rollScenery(i, scen.u[i] + span); }
  for (let i = 0; i < N_RIPPLES; i++) { rip.u[i] += V_BANK * dt; if (rip.u[i] < -WRAP_M) rollRipple(i, rip.u[i] + span); }
  // Hazards.
  spawnT -= dt;
  if (spawnT <= 0 && !finished) { spawnHazard(widthCm); spawnT = 1.6 + Math.random() * 1.6; }
  for (const o of haz) {
    if (!o.active) continue;
    o.u += o.v * dt;
    if (o.u < -WRAP_M - o.len * 2 || o.u > widthCm + WRAP_M + o.len * 2) { o.active = false; continue; }
    if (!o.hit && !finished && Math.abs(o.u - player.u) < (o.len + player.len) / 2 && Math.abs(o.z - player.z) < HIT_DZ) {
      o.hit = true; hits++; flashT = 0.25; hudT = 1;
    }
  }
  flashT = Math.max(0, flashT - dt);

  // --- Draw (far → near) ---
  ensureGradients(ctx, h);
  ctx.fillStyle = skyGrad; ctx.fillRect(0, 0, w, h * Y_WATER);
  ctx.fillStyle = waterGrad; ctx.fillRect(0, h * Y_WATER, w, h * (1 - Y_WATER));
  // Far bank: trees and boathouses, all at BANK_Z.
  const bankY = h * Y_WATER;
  ctx.fillStyle = '#1f4a3a';
  ctx.beginPath();
  for (let i = 0; i < N_SCENERY; i++) {
    if (scen.kind[i] !== 0) continue;
    const x = toPx(scen.u[i], w), r = 28 + 30 * scen.a[i], y = bankY - r * (0.9 + 0.6 * scen.b[i]);
    ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.fillStyle = '#6b5a48';
  for (let i = 0; i < N_SCENERY; i++) {
    if (scen.kind[i] !== 1) continue;
    const x = toPx(scen.u[i], w), bw = 70 + 60 * scen.a[i], bh = 40 + 35 * scen.b[i];
    ctx.fillRect(x - bw / 2, bankY - bh, bw, bh);
  }
  ctx.fillStyle = '#2c6b4f'; ctx.fillRect(0, bankY - 4, w, 6); // bank edge (uniform: no motion signal)
  // Ripples (world-fixed, same depth as the bank).
  ctx.strokeStyle = '#2a5566'; ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < N_RIPPLES; i++) {
    const x = toPx(rip.u[i], w), y = h * (Y_WATER + 0.02 + 0.55 * rip.y[i] * rip.y[i]), L = cmToPx(rip.len[i], cfg);
    ctx.moveTo(x - L / 2, y); ctx.lineTo(x + L / 2, y);
  }
  ctx.stroke();

  // Boats + hazards sorted by depth (insertion sort on a reused array).
  let n = 0;
  drawList[n++] = oxford; drawList[n++] = player;
  for (const o of haz) if (o.active) drawList[n++] = o;
  for (let i = 1; i < n; i++) { const a = drawList[i]; let j = i - 1; while (j >= 0 && drawList[j].z > a.z) { drawList[j + 1] = drawList[j]; j--; } drawList[j + 1] = a; }
  for (let i = 0; i < n; i++) {
    const o = drawList[i], x = toPx(o.u, w), y = laneY(o.z, o.lane, h), sc = sizeFor(o.z);
    if (o === player) drawEight(ctx, x, y, sc, flashT > 0 ? '#ff8a8a' : '#a3e4c6', '#ffffff', w);
    else if (o === oxford) drawHover(ctx, x, y, sc, oxfordDown);
    else drawHazard(ctx, o, x, y, sc, h);
  }

  // --- HUD ---
  hudT += dt;
  if (showHud) {
    if (hudT >= 0.125) { hudT = 0; renderHud(stats, s); }
    ctx.drawImage(hud, 0, 0, HUD_W, HUD_H);
  }

  // --- Publish for reveal/ at 15 Hz (payload objects reused) ---
  if (t - lastPublish > 1 / 15) {
    lastPublish = t;
    for (let i = 0; i < n; i++) {
      const o = drawList[i], r = reveal[i];
      r.id = o.id; r.kind = o.kind; r.xCm = FWD > 0 ? o.u : widthCm - o.u; r.zCm = o.z;
    }
    // 15 Hz only; postMessage copies the data anyway.
    publish('race', { widthCm, objects: reveal.slice(0, n), playerZ: player.z, oxfordStatus: oxfordDown ? 'down' : 'running', score: Math.round(playerDist * (1 - hits * 0.1) + (playerDist > oxfordDist ? 100 : 0)) });
  }
});
