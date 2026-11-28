// race-real/: the realistic side-view race, framed like pulfrich_eight_30deg_seagull_zoom.mp4.
// A coxed eight at 30° holds still in the middle of the screen (the screen plane), while the zoomed-in photo bank,
// the reflective rippled water, floating leaves, lily pads and buoys stream past behind it. A seagull flies the
// other way and pops out in front.
//
// Speed is depth, all through shared/depth.js: your rowing speed sets how deep the far waterline sits behind the
// screen (BANK_DEPTH_SLOW .. BANK_DEPTH_FAST); velocityForDepth gives its screen speed, and everything else that is
// still in the water moves at that speed scaled by distance (flat travelling scroll, as in the video). Row harder:
// the whole river streams faster and sinks deeper, so the eight stands further out in front of it.
// Changes are eased over a couple of seconds because they shift every depth at once.
//
// No text sits on the scene during the race (static text competes with the depth); H shows a small HUD.
import { loadConfig, saveConfig } from '../shared/config.js';
import { velocityForDepth, depthForVelocity, rightwardInFrontSign, cmToPx, pxToCm } from '../shared/depth.js';
import { fullscreenCanvas } from '../shared/canvas.js';
import { startLoop } from '../shared/loop.js';
import { publish, subscribe } from '../shared/channel.js';
import { createRowingInput } from '../shared/input.js';
import { createCox } from '../cox/cox.js';
import { cam, resizeCamera, Z_PLAYER, X_PLAYER, Z_BANK, Z_SPLIT_NEAR, BUOY_LINES } from './camera.js';
import { loadSceneryImages, buildScenery, updateScenery, drawBackground, drawBuoyLine, drawFloaters } from './scenery.js';
import { createEight } from './eight.js';
import { createGull } from './gull.js';

const BANK_DEPTH_SLOW = -0.4, BANK_DEPTH_FAST = -2.2;   // cm behind the screen, at the far waterline
const RACE_S = 60;
const SPEED_EASE_PER_S = 0.9;

let cfg = loadConfig();
const view = fullscreenCanvas('#0b1418');
const rowing = createRowingInput();
subscribe((m) => { if (m.type === 'config') location.reload(); });

const eight = createEight({ Z: Z_PLAYER, X: X_PLAYER });
const gull = createGull();
let cox = null;
createCox().then((c) => { cox = c; }).catch(() => {});

const st = {
  ready: false, error: '', started: false, finished: false,
  tRace: 0, sShown: 1 / 3, bankZ: 0, metres: 0, gullTimer: 5, lastSpeedLine: 0,
  subtitle: '', subtitleT: 0, introA: 1,
  hud: false, debug: new URLSearchParams(location.search).has('debug'),
  hudT: 1, hudA: '', hudB: '', publishT: 0,
};
let builtW = 0, builtH = 0, vignette = null;

loadSceneryImages().then(() => { st.ready = true; }).catch((e) => { st.error = e.message; });

addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !st.started && st.ready) startRace();
  if ((e.key === 'r' || e.key === 'R') && st.finished) resetRace();
  if (e.key === 'h' || e.key === 'H') st.hud = !st.hud;
  if (e.key === 'd' || e.key === 'D') st.debug = !st.debug;
  if ((e.key === 'e' || e.key === 'E') && !st.started) {
    // which eye has the grey lens: saved for every page, and the other windows reload
    cfg = { ...cfg, filterEye: cfg.filterEye === 'left' ? 'right' : 'left' };
    saveConfig(cfg);
    publish('config');
  }
});
subscribe((m) => { if (m.type === 'stroke' && !st.started && st.ready) startRace(); });

function say(event, interrupt = false) {
  const line = cox?.say(event, {}, { interrupt });
  if (line) { st.subtitle = line; st.subtitleT = 4; }
}

function startRace() {
  st.started = true; st.finished = false; st.tRace = 0; st.metres = 0; st.gullTimer = 7; st.lastSpeedLine = 0;
  say('race_start', true);
}
function resetRace() { st.started = false; st.finished = false; st.subtitle = ''; st.introA = 1; cox?.reset(); }
function finishRace() {
  st.finished = true;
  say('eye_swap', true);
}

function rebuild() {
  const { w, h } = view;
  resizeCamera(w, h);
  buildScenery(devicePixelRatio);
  eight.cx = w / 2;
  vignette = document.createElement('canvas');
  vignette.width = Math.max(1, Math.round(w / 2)); vignette.height = Math.max(1, Math.round(h / 2));
  const v = vignette.getContext('2d');
  const g = v.createRadialGradient(w / 4, h / 4, (h / 2) * 0.45, w / 4, h / 4, (h / 2) * 0.95);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.25)');
  v.fillStyle = g; v.fillRect(0, 0, w / 2, h / 2);
  builtW = w; builtH = h;
}

startLoop((dt, t, stats) => {
  const { ctx, w, h } = view;
  if (!st.ready || !w || !h) { drawLoading(ctx, w, h); return; }
  if (w !== builtW || h !== builtH) rebuild();
  const fwdSign = rightwardInFrontSign(cfg);   // +1: the eight faces right (lens on the right eye, as the video)

  // ----- clock -----
  if (st.started && !st.finished) {
    st.tRace += dt;
    if (st.tRace >= RACE_S) finishRace();
  }

  // ----- rowing speed -> depth of the river -> its screen speed -----
  const s = rowing.update(dt);
  const sTarget = st.started && !st.finished ? s : 1 / 3;
  st.sShown += (sTarget - st.sShown) * Math.min(1, SPEED_EASE_PER_S * dt);
  st.bankZ = BANK_DEPTH_SLOW + (BANK_DEPTH_FAST - BANK_DEPTH_SLOW) * st.sShown;
  const vBankPx = cmToPx(Math.abs(velocityForDepth(st.bankZ, cfg)), cfg);
  const vBoatWaterPx = vBankPx * (Z_BANK / Z_PLAYER);

  const strokeRate = st.started && !st.finished ? 0.42 + 0.36 * st.sShown : 0.4;   // strokes/s (25-47 spm)
  eight.update(dt, strokeRate, vBoatWaterPx);
  updateScenery(dt, vBankPx);

  if (st.started && !st.finished) {
    st.metres += (2.5 + 4 * st.sShown) * dt;          // course metres: 2.5 m/s easy to 6.5 m/s flat out
    if (st.tRace - st.lastSpeedLine > 9) {
      st.lastSpeedLine = st.tRace;
      if (st.sShown > 0.7) say('speeding_up'); else if (st.sShown < 0.25) say('slowing_down');
    }
  }

  // ----- gull: flies against the stream, so it comes out in front -----
  st.gullTimer -= dt;
  if (st.gullTimer <= 0 && !gull.active) { gull.start(); st.gullTimer = st.started ? 18 : 12; }
  gull.update(dt, cfg);

  // ----- draw the world (mirrored when the lens is on the left eye) -----
  ctx.save();
  if (fwdSign < 0) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  drawBackground(ctx, t);
  drawFloaters(ctx, BUOY_LINES[0], 999, t);
  drawBuoyLine(ctx, 0, t);
  drawFloaters(ctx, Z_SPLIT_NEAR, BUOY_LINES[0], t);
  eight.draw(ctx);
  drawFloaters(ctx, 0, Z_SPLIT_NEAR, t);
  gull.draw(ctx);
  ctx.restore();
  ctx.drawImage(vignette, 0, 0, w, h);

  drawText(ctx, w, h, dt, stats);
  publishState(w, fwdSign, dt);
});

// ---------- text: only before the start, after the finish, or when asked for (H) ----------
function panel(ctx, x, y, w, h, light = false) {
  ctx.fillStyle = light ? 'rgba(10,14,16,0.45)' : 'rgba(10,14,16,0.6)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill();
}

function drawText(ctx, w, h, dt, stats) {
  ctx.textBaseline = 'alphabetic';
  // intro card fades out once the race starts
  st.introA = st.started ? Math.max(0, st.introA - dt * 1.5) : Math.min(1, st.introA + dt * 2);
  if (st.introA > 0.01) {
    ctx.globalAlpha = st.introA;
    panel(ctx, w / 2 - 300, h * 0.12, 600, 120);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f2f2ee'; ctx.font = '800 34px system-ui, sans-serif'; ctx.fillText('THE BOAT RACE', w / 2, h * 0.12 + 46);
    ctx.fillStyle = '#c9ccc4'; ctx.font = '16px system-ui, sans-serif';
    ctx.fillText(`Grey lens over your ${cfg.filterEye.toUpperCase()} eye (E to switch) · both eyes open`, w / 2, h * 0.12 + 76);
    ctx.fillText('Space = one stroke. Row harder and the river sinks deeper behind your boat.', w / 2, h * 0.12 + 100);
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  }

  if (st.hud) {
    st.hudT += dt;
    if (st.hudT > 0.1) {
      st.hudT = 0;
      st.hudA = st.started ? `${Math.max(0, RACE_S - st.tRace).toFixed(0)} s  ·  ${st.metres.toFixed(0)} m` : 'Ready';
      st.hudB = `Speed ${(st.sShown * 100).toFixed(0)}%  ·  river ${st.bankZ.toFixed(1)} cm behind  ·  ${rowing.source}`;
    }
    panel(ctx, 16, h - 76, 360, 60, true);
    ctx.fillStyle = '#e6e6e0'; ctx.font = '600 18px system-ui, sans-serif'; ctx.fillText(st.hudA, 30, h - 50);
    ctx.fillStyle = '#b9bcb4'; ctx.font = '13px system-ui, sans-serif'; ctx.fillText(st.hudB, 30, h - 28);
    if (st.subtitleT > 0) {
      ctx.font = '600 18px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = '#e6e6e0'; ctx.fillText(st.subtitle, w / 2, h - 28);
      ctx.textAlign = 'left';
    }
  }
  if (st.subtitleT > 0) st.subtitleT -= dt;

  if (st.finished) {
    ctx.textAlign = 'center';
    panel(ctx, w / 2 - 330, h * 0.3, 660, 150);
    ctx.fillStyle = '#ffffff'; ctx.font = '800 48px system-ui, sans-serif';
    ctx.fillText(`${st.metres.toFixed(0)} m`, w / 2, h * 0.3 + 60);
    ctx.font = '600 19px system-ui, sans-serif';
    ctx.fillText('Now swap the lens to your other eye: the river turns inside out.', w / 2, h * 0.3 + 98);
    ctx.font = '14px system-ui, sans-serif'; ctx.fillStyle = '#c9ccc4';
    ctx.fillText('R to row again', w / 2, h * 0.3 + 128);
    ctx.textAlign = 'left';
  }

  if (st.debug) {
    ctx.fillStyle = '#9aa'; ctx.font = '12px ui-monospace, monospace';
    ctx.fillText(`FPS ${stats.fps}  slow frames ${stats.slowFrames}  river ${st.bankZ.toFixed(2)} cm  gull ${gull.active ? gull.zCm.toFixed(1) : '-'} cm  px/cm ${cfg.pxPerCm}  delay ${cfg.eyeDelayMs} ms`, 16, 18);
  }
}

// ---------- 'race' messages for reveal/ (15 Hz) ----------
const msgObjects = [
  { id: 'player', kind: 'eight', xCm: 0, zCm: 0 },
  { id: 'boat-water', kind: 'water', xCm: 0, zCm: 0 },
  { id: 'far-bank', kind: 'bank', xCm: 0, zCm: 0 },
  { id: 'gull', kind: 'gull', xCm: 0, zCm: 0 },
];
function publishState(w, fwdSign, dt) {
  st.publishT += dt;
  if (st.publishT < 1 / 15) return;
  st.publishT = 0;
  const sx = (x) => pxToCm(fwdSign < 0 ? w - x : x, cfg);
  const mid = sx(w / 2);
  const waterZ = depthAt(Z_PLAYER);
  msgObjects[0].xCm = mid; msgObjects[0].zCm = 0;
  msgObjects[1].xCm = mid; msgObjects[1].zCm = waterZ;
  msgObjects[2].xCm = mid; msgObjects[2].zCm = st.bankZ;
  msgObjects[3].xCm = sx(gull.x); msgObjects[3].zCm = gull.zCm;
  publish('race', {
    widthCm: pxToCm(w, cfg),
    objects: gull.active ? msgObjects : msgObjects.slice(0, 3),
    playerZ: 0,
    sceneryZ: st.bankZ,
    score: st.metres,
  });
}
// Depth of still water at distance Z: it moves backward at the bank's speed scaled by Z_BANK / Z.
function depthAt(Z) {
  const v = Math.abs(velocityForDepth(st.bankZ, cfg)) * (Z_BANK / Z);
  return depthForVelocity(-v * rightwardInFrontSign(cfg), cfg);
}

function drawLoading(ctx, w, h) {
  ctx.fillStyle = '#0b1418'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = st.error ? '#ffb0a0' : '#c9ccc4'; ctx.font = '18px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(st.error || 'Loading the river…', w / 2, h / 2);
  ctx.textAlign = 'left';
}
