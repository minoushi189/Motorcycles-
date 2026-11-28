// race-real/: the realistic side-view race, framed like pulfrich_eight_30deg_seagull_zoom.mp4.
// A coxed eight at 30° holds still in the middle of the screen (the screen plane), while the zoomed-in photo bank,
// the reflective rippled water, floating leaves, lily pads and buoys stream past behind it. A seagull flies the
// other way and pops out in front.
//
// The boat cruises at a constant speed: the far waterline sits CRUISE_DEPTH behind the screen (through
// shared/depth.js); velocityForDepth gives its screen speed, and everything else that is still in the water moves at
// that speed scaled by distance (flat travelling scroll, as in the video).
//
// Rowing steers. You row the near side (Space, or the arm tracker's 'stroke' messages: one stroke each); the far
// side rows by itself at a steady FAR_RATE. The boat turns towards the side that rows slower: row slower than the
// far side and the bow swings towards you, so the boat comes nearer (lower, bigger); row faster and it turns away
// (higher, smaller). It starts side-on and turns up to 30° either way. Its blades bump the camera's bank or the
// buoy line at the limits: a splash, and the boat slows for a few seconds (the river briefly gets shallower).
//
// No text sits on the scene during the race (static text competes with the depth); H shows a small HUD.
import { loadConfig, saveConfig } from '../shared/config.js';
import { velocityForDepth, depthForVelocity, rightwardInFrontSign, cmToPx, pxToCm } from '../shared/depth.js';
import { fullscreenCanvas } from '../shared/canvas.js';
import { startLoop } from '../shared/loop.js';
import { publish, subscribe } from '../shared/channel.js';
import { createStrokes } from './strokes.js';
import { createCox } from '../cox/cox.js';
import { cam, resizeCamera, Z_PLAYER, X_PLAYER, Z_BANK, BUOY_LINES, Z_NEAR_LIMIT, FAR_GAP } from './camera.js';
import { loadSceneryImages, buildScenery, updateScenery, drawBackground, drawBuoyLine, drawFloaters } from './scenery.js';
import { createEight, BOAT_SCALE } from './eight.js';
import { createGull } from './gull.js';

const CRUISE_DEPTH = -1.3;          // cm behind the screen, at the far waterline, at cruising speed
const RACE_S = 60;
const FAR_RATE = 0.5;              // far side: strokes/s (30 a minute)
const MAX_YAW = (30 * Math.PI) / 180;
const FULL_LOCK_RATE = 0.2;        // strokes/s faster or slower than the far side that gives the full 30°
const YAW_SPEED = (25 * Math.PI) / 180;     // rad/s the heading can change at most
const V_LAT = 2.5;                 // m/s across the river at sin(yaw) = 1
const BLADE_REACH = 3.6;           // m from the centreline to the blade tips
// Bumps: the boat slows hard (eased over about 0.4 s, so the river's depth never jumps), stays slow while it
// scrapes along the bank or the buoys, and only gathers speed again slowly once it is clear.
const BUMP_SPEED = 0.15;           // speed factor right after a bump
const SCRAPE_SPEED = 0.2;          // speed factor while still touching the limit
const DECEL_PER_S = 2.2;           // how fast the speed factor can fall
const ACCEL_PER_S = 0.11;          // how fast it can rise again: from a bump back to cruising takes about 8 s
const CONTACT_ZONE = 0.35;         // m: this close to a limit still counts as scraping along it
const CLEAR_BEFORE_BUMP_S = 1.0;   // be clear of the limit this long before touching it again is a new bump
const DRIFT_LINE_YAW = (20 * Math.PI) / 180;

let cfg = loadConfig();
const view = fullscreenCanvas('#0b1418');
subscribe((m) => { if (m.type === 'config') location.reload(); });

const eight = createEight({ Z: Z_PLAYER, X: X_PLAYER });
const gull = createGull();
let cox = null;
createCox().then((c) => { cox = c; }).catch(() => {});

const strokes = createStrokes(onStroke, FAR_RATE);

const st = {
  ready: false, error: '', started: false, finished: false,
  tRace: 0, speedK: 1, speedCap: 1, scraping: false, bankZ: CRUISE_DEPTH, metres: 0, gullTimer: 5,
  bumps: 0, clearT: 9, driftT: 0, lastDriftLine: -99,
  subtitle: '', subtitleT: 0, introA: 1, tagA: 1, tagW: 0,
  hud: false, debug: new URLSearchParams(location.search).has('debug'),
  hudT: 1, hudA: '', hudB: '', publishT: 0,
};
let builtW = 0, builtH = 0, vignette = null;
if (st.debug) window.raceDebug = { st, eight, strokes };   // ?debug: inspect from the console

loadSceneryImages().then(() => { st.ready = true; }).catch((e) => { st.error = e.message; });

// One stroke of the near side (Space or the tracker). The first one starts the race.
function onStroke() {
  if (!st.ready || st.finished) return;
  if (!st.started) startRace();
  eight.stroke();
}

addEventListener('keydown', (e) => {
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

function say(event, interrupt = false) {
  const line = cox?.say(event, {}, { interrupt });
  if (line) { st.subtitle = line; st.subtitleT = 4; }
}

function startRace() {
  st.started = true; st.finished = false; st.tRace = 0; st.metres = 0; st.gullTimer = 7;
  st.bumps = 0; st.speedK = 1; st.speedCap = 1; st.scraping = false; st.clearT = 9; st.driftT = 0; st.lastDriftLine = -99;
  eight.nearAuto = false;
  say('race_start', true);
}
function resetRace() {
  st.started = false; st.finished = false; st.subtitle = ''; st.introA = 1; cox?.reset();
  strokes.reset(FAR_RATE);   // the next stroke starts the race with your rate = the far side's
}
function finishRace() {
  st.finished = true;
  eight.nearAuto = true;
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

  // ----- steering: your stroke rate against the far side's -----
  const racing = st.started && !st.finished;
  eight.nearRate = strokes.rate;
  let yawTarget = 0;
  if (racing) {
    const diff = eight.nearRate - FAR_RATE;                 // + you row faster -> the far side is slower -> turn away
    yawTarget = Math.max(-MAX_YAW, Math.min(MAX_YAW, (diff / FULL_LOCK_RATE) * MAX_YAW));
  }
  const maxTurn = YAW_SPEED * dt;
  const dy = yawTarget - eight.yaw;
  eight.yaw += dy > maxTurn ? maxTurn : dy < -maxTurn ? -maxTurn : dy;
  if (racing) eight.Z += V_LAT * Math.sin(eight.yaw) * st.speedK * dt;
  else if (st.finished) eight.Z += (Z_PLAYER - eight.Z) * Math.min(1, 0.4 * dt);   // drift back to the middle
  checkLimits(dt);

  // ----- constant cruising speed (slower for a moment after a bump) -> depth of the river -> its screen speed -----
  // the cap drops on a bump, is held down while scraping, and otherwise climbs back slowly; the speed follows
  // it down quickly (eased) and up at the cap's slow pace
  if (st.scraping) st.speedCap = Math.min(st.speedCap, SCRAPE_SPEED);
  else st.speedCap = Math.min(1, st.speedCap + ACCEL_PER_S * dt);
  if (st.speedK > st.speedCap) st.speedK = Math.max(st.speedCap, st.speedK - DECEL_PER_S * dt * (0.25 + st.speedK - st.speedCap));
  else st.speedK = st.speedCap;
  st.bankZ = CRUISE_DEPTH * st.speedK;
  const vBankPx = cmToPx(Math.abs(velocityForDepth(st.bankZ, cfg)), cfg);
  const vBoatWaterPx = vBankPx * (Z_BANK / eight.Z);

  eight.update(dt, FAR_RATE, vBoatWaterPx);
  updateScenery(dt, vBankPx);

  if (racing) {
    st.metres += (2.5 + 2 * st.speedK) * dt;           // course metres: 4.5 m/s cruising
    // the cox notices when you have been turning hard for a while
    if (Math.abs(eight.yaw) > DRIFT_LINE_YAW) st.driftT += dt; else st.driftT = 0;
    if (st.driftT > 2 && st.tRace - st.lastDriftLine > 10) {
      st.lastDriftLine = st.tRace;
      say(eight.yaw < 0 ? 'drifting_in' : 'drifting_out');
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
  const zSplit = eight.Z - 0.4;                      // floating things nearer than the boat are drawn over it
  drawFloaters(ctx, BUOY_LINES[0], 999, t);
  drawBuoyLine(ctx, 0, t);
  drawFloaters(ctx, zSplit, BUOY_LINES[0], t);
  eight.draw(ctx);
  drawFloaters(ctx, 0, zSplit, t);
  gull.draw(ctx);
  ctx.restore();
  ctx.drawImage(vignette, 0, 0, w, h);

  drawTag(ctx, w, fwdSign, dt);
  drawText(ctx, w, h, dt, stats);
  publishState(w, fwdSign, dt);
});

// ---------- limits: the blades bump the camera's bank or the buoy line ----------
// Nearest and farthest points of the boat: blade tips across, bow and stern along.
function checkLimits(dt) {
  const c = Math.cos(eight.yaw), sn = Math.abs(Math.sin(eight.yaw));
  // blade tips of the end seats (about 4 m from the centre, 3.6 m out) or the bow / stern itself (8.8 m)
  const reach = BOAT_SCALE * Math.max(BLADE_REACH * c + 4 * sn, 8.8 * sn);
  const zMin = Z_NEAR_LIMIT + reach, zMax = BUOY_LINES[0] - FAR_GAP - reach;
  const nearGap = eight.Z - zMin, farGap = zMax - eight.Z;
  if (nearGap < 0) eight.Z = zMin; else if (farGap < 0) eight.Z = zMax;
  const side = nearGap < CONTACT_ZONE ? 1 : farGap < CONTACT_ZONE ? -1 : 0;   // +1 bank, -1 buoys
  const racing = st.started && !st.finished;
  // scraping: along a limit and not clearly turning away from it (3°): the boat stays slow
  st.scraping = racing && side !== 0 && side * eight.yaw < 0.05;
  if (!side) { st.clearT += dt; return; }
  if (nearGap > 0 && farGap > 0) return;                 // close, but not touching
  // touching: a bump if the boat has been clear for a while and is heading INTO the limit
  // (turning away only swings the stern against it)
  const fresh = st.clearT > CLEAR_BEFORE_BUMP_S;
  st.clearT = 0;
  if (!racing || !fresh || side * eight.yaw >= -0.005) return;
  st.bumps++;
  st.speedCap = Math.min(st.speedCap, BUMP_SPEED);
  eight.bump(side);
  say(side > 0 ? 'bump_bank' : 'bump_buoys', true);
}

// ---------- text: only before the start, after the finish, or when asked for (H) ----------
function panel(ctx, x, y, w, h, light = false) {
  ctx.fillStyle = light ? 'rgba(10,14,16,0.45)' : 'rgba(10,14,16,0.6)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill();
}

// ---------- tag over the crew: "You control the pink rowers" ----------
// Shown before the start and for the first TAG_S of the race (and whenever the HUD is on), then it fades: static
// text on the screen competes with the depth.
const TAG_S = 10, TAG_TEXT = 'You control the pink rowers';
function drawTag(ctx, w, fwdSign, dt) {
  const show = !st.started || (!st.finished && st.tRace < TAG_S) || st.hud;
  st.tagA = show ? Math.min(1, st.tagA + dt * 2) : Math.max(0, st.tagA - dt * 1.2);
  if (st.tagA < 0.01) return;
  ctx.font = '700 17px system-ui, sans-serif';
  if (!st.tagW) st.tagW = ctx.measureText(TAG_TEXT).width;
  const x = fwdSign < 0 ? w - eight.tagX : eight.tagX;   // the world is mirrored; the text is not
  const bw = st.tagW + 46, bh = 34, bx = x - bw / 2, by = Math.max(8, eight.tagY - bh - 22);
  ctx.globalAlpha = st.tagA;
  ctx.fillStyle = 'rgba(20,10,16,0.72)';
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 17); ctx.fill();
  ctx.strokeStyle = '#f28dbd'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#f28dbd';                                 // pointer down to the crew
  ctx.beginPath(); ctx.moveTo(x - 8, by + bh); ctx.lineTo(x + 8, by + bh); ctx.lineTo(x, by + bh + 10); ctx.fill();
  ctx.beginPath(); ctx.arc(bx + 17, by + bh / 2, 5, 0, Math.PI * 2); ctx.fill();   // pink dot
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(TAG_TEXT, x + 8, by + bh / 2 + 1);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.globalAlpha = 1;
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
    ctx.fillText('Space = one stroke for your side. Match the far side\'s rhythm to row straight.', w / 2, h * 0.12 + 100);
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  }

  if (st.hud) {
    st.hudT += dt;
    if (st.hudT > 0.1) {
      st.hudT = 0;
      st.hudA = st.started ? `${Math.max(0, RACE_S - st.tRace).toFixed(0)} s  ·  ${st.metres.toFixed(0)} m` : 'Ready';
      st.hudB = `You ${(eight.nearRate * 60).toFixed(0)} / far side ${(FAR_RATE * 60).toFixed(0)} spm  ·  turn ${((eight.yaw * 180) / Math.PI).toFixed(0)}°  ·  bumps ${st.bumps}`;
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
    ctx.fillText(`${st.metres.toFixed(0)} m  ·  ${st.bumps} bump${st.bumps === 1 ? '' : 's'}`, w / 2, h * 0.3 + 60);
    ctx.font = '600 19px system-ui, sans-serif';
    ctx.fillText('Now swap the lens to your other eye: the river turns inside out.', w / 2, h * 0.3 + 98);
    ctx.font = '14px system-ui, sans-serif'; ctx.fillStyle = '#c9ccc4';
    ctx.fillText('R to row again', w / 2, h * 0.3 + 128);
    ctx.textAlign = 'left';
  }

  if (st.debug) {
    ctx.fillStyle = '#9aa'; ctx.font = '12px ui-monospace, monospace';
    ctx.fillText(`FPS ${stats.fps}  slow frames ${stats.slowFrames}  river ${st.bankZ.toFixed(2)} cm  boat ${eight.Z.toFixed(1)} m ${((eight.yaw * 180) / Math.PI).toFixed(1)}°  strokes ${strokes.count}  gull ${gull.active ? gull.zCm.toFixed(1) : '-'} cm  px/cm ${cfg.pxPerCm}  delay ${cfg.eyeDelayMs} ms`, 16, 18);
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
  const waterZ = depthAt(eight.Z);
  msgObjects[0].xCm = mid; msgObjects[0].zCm = 0;
  msgObjects[1].xCm = mid; msgObjects[1].zCm = waterZ;
  msgObjects[2].xCm = mid; msgObjects[2].zCm = st.bankZ;
  msgObjects[3].xCm = sx(gull.x); msgObjects[3].zCm = gull.zCm;
  publish('race', {
    widthCm: pxToCm(w, cfg),
    objects: gull.active ? msgObjects : msgObjects.slice(0, 3),
    playerZ: 0,
    sceneryZ: st.bankZ,
    boatDistM: eight.Z,
    yawDeg: (eight.yaw * 180) / Math.PI,
    bumps: st.bumps,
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
