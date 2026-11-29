// race-real/: the realistic side-view race, framed like pulfrich_eight_30deg_seagull_zoom.mp4.
// A coxed eight at 30° holds still in the middle of the screen (the screen plane), while the zoomed-in photo bank,
// the reflective rippled water, floating leaves, lily pads and buoys stream past behind it. A seagull flies the
// other way and pops out in front.
//
// The boat cruises at a constant speed: the far waterline sits CRUISE_DEPTH behind the screen (through
// shared/depth.js); velocityForDepth gives its screen speed, and everything else that is still in the water moves at
// that speed scaled by distance (flat travelling scroll, as in the video).
//
// Rowing steers, through the boat physics engine (physics/, adapted in physics-boat.js): Cambridge's speed, heading
// and sideways position come from a simulated hull, crew and oars, each blade pushing on the water through its drive.
// You row the near side (Space or the phone camera: one stroke cycle each); the far side rows by itself at a steady
// rate (30 a minute; a dial in the settings, S). The boat turns away from the side that pulls harder: row slower,
// lighter or late and the bow swings towards you, so the boat comes nearer (lower, bigger); row faster or harder and
// it turns away (higher, smaller). It starts side-on; the cox's rudder stops it turning past about 30°. Its blades bump
// the camera's bank or the buoy line at the limits: a splash, the hull loses most of its speed and is knocked away,
// and it drags while it scrapes along (the river briefly gets shallower).
//
// The race: both crews wait at the start line; your first stroke starts it. Oxford rows a steady line further out at
// OX_V, well below a clean Cambridge, and paces itself on you: it eases off when it is ahead and pushes when it is
// behind (OX_PACE), so the race stays close, but a clean Cambridge always rows faster than Oxford can. First
// bow over the finish line COURSE_M down the river wins. Oxford slides across the screen only by the difference in
// speed, so it sits close to the screen plane, a little behind it when it drops back. A small map (top right) shows
// both boats: pink = you, dark blue = Oxford.
//
// No text sits on the scene during the race (static text competes with the depth); H shows a small HUD.
import { loadConfig, saveConfig } from '../shared/config.js';
import { velocityForDepth, depthForVelocity, rightwardInFrontSign, cmToPx, pxToCm } from '../shared/depth.js';
import { fullscreenCanvas } from '../shared/canvas.js';
import { startLoop } from '../shared/loop.js';
import { publish, subscribe } from '../shared/channel.js';
import { createStrokes } from './strokes.js';
import { createSettingsPanel } from './settings.js';
import { createCommentary } from './commentary.js';
import { cam, resizeCamera, yAt, Z_PLAYER, X_PLAYER, Z_OXFORD, Z_BANK, BUOY_LINES, Z_NEAR_LIMIT, FAR_GAP } from './camera.js';
import { loadSceneryImages, buildScenery, updateScenery, drawBackground, drawBuoyLine, drawFloaters, scenery } from './scenery.js';
import { createEight, BOAT_SCALE, CREWS } from './eight.js';
import { drawCourseLine, drawMap, drawAimLine } from './course.js';
import { createLeaderboard } from './leaderboard.js';
import { createBoats3D } from './boats3d.js';
import { chosenBoat, EIGHT } from './fleet.js';
import { createGull } from './gull.js';
import { createCrash } from './crash.js';
import { createPhysicsBoat, TUNE as PB_TUNE } from './physics-boat.js';
import { BROOM, broomStraightSpm } from '../tracker/broom-calibration.js';
import { createPause } from './pause.js';

const CRUISE_DEPTH = -1.3;          // cm behind the screen, at the far waterline, at cruising speed
const COURSE_M = 131.25;           // start line to finish line (course metres; 70% of 187.5, itself 75% of the first 250)
const CAM_V = 4.5;                 // Cambridge's cruising speed (m/s): ~56 s clean
const OX_V = 4.0 * 0.7;            // Oxford's (m/s): 30% below its old 4.0, before pacing
// Oxford's pacing: its speed x (1 - OX_PACE tanh(lead / OX_PACE_M)), lead = metres Oxford is ahead of Cambridge:
// down to 65% well ahead, up to 135% (3.8 m/s, still below a clean Cambridge) well behind. Eased, so its sideways
// speed on screen (its depth) never jumps.
const OX_PACE = 0.35, OX_PACE_M = 15, OX_PACE_EASE = 0.2;   // EASE: change of the factor per second at most
const OX_RATE = 0.45;              // Oxford's stroke rate at its base speed (27 a minute), more or less with its pace
const CRASH_GAP_S = 1.2;           // a new crash needs this long since the last one
const START_ACCEL_PER_S = 0.3;     // Oxford: from standing still to cruising in about 3 s
const PADDLE_SPEED = 0.3;          // easy paddling after the finish
const HALF_LEN = 8.8 * BOAT_SCALE; // m from an eight's centre to its bow (Oxford; Cambridge's own: CAM_BOAT)
// Running into Oxford shoves it sideways (away from Cambridge), and it eases back to its own line once clear. It costs
// Cambridge a little speed while in contact (CLASH_DRAG), far less than hitting a bank.
const CLASH_REACH = 2.2;           // m from a boat's centreline that counts for hitting the other boat: the inner oars
                                   // only, so the blade tips may pass over each other (the bank and buoys use the tips)
const PUSH_PER_S = 2.5;            // m/s at most that a boat is moved by a shove (never a jump)
const OX_RETURN_PER_S = 0.25;      // Oxford eases back to its line
const CLASH_DRAG = 0.25;           // fraction of Cambridge's speed lost per second while touching Oxford
// The far side's rate (strokes/s, 30 a minute by default) and how readily the hull turns are dials in the settings
// panel (settings.js, S), read live.
const farRate = () => (broomMode() ? settings.game.broomFarRate : settings.game.farRate) / 60;
// Broom mode: the phone is the YOLO broom camera (its heartbeat says mode 'broom'). Its judges row at about twice a real
// eight's rate and their strokes vary more, so the physics gets the broom's calibration (tracker/broom-calibration.js):
// the far side at the broom's natural pace, steering's zero there, its own cruise speed, gentler steering, steadier rate.
let phoneLink = null;                                   // = strokes, once it exists (startRate() is needed to make it)
const broomMode = () => phoneLink?.tracker?.mode === 'broom';
function applyBoatSettings() {
  const broom = broomMode();
  pb.farSpm = farRate() * 60;
  pb.turnResist = settings.game.turnResist / 100; pb.agility = settings.game.responsiveness / 100;
  pb.turnBoost = settings.game.turnBoost * (broom ? BROOM.steerScale : 1);
  // both sides pull alike: the far side's strength matches a normal stroke of yours (Space, or a phone stroke of
  // power 0.7: 1 x nearForce; a median broom stroke is already about the far side's 1), and in-time rows straight
  pb.farStrength = broom ? 1 : PB_TUNE.farStrength;
  pb.farBlade = broom ? 1 : PB_TUNE.farBlade;          // each far-side stroke pulls a little harder than yours
  pb.straightSpm = broom ? broomStraightSpm(pb.farSpm) : pb.farSpm;
  pb.straighten = settings.game.straighten / 100;
  pb.uRef = broom ? BROOM.uRef : PB_TUNE.uRef;
}
const BLADE_REACH = 3.6;           // m from the centreline to the blade tips (an eight)
const OX_MAX_Z = BUOY_LINES[0] - 0.2 - BOAT_SCALE * BLADE_REACH;   // Oxford's far blades just short of the buoys
const OX_MIN_Z = Z_NEAR_LIMIT + 0.2 + BOAT_SCALE * BLADE_REACH;    // ... or of the camera's bank
// Bumps: an impact in the physics (physics-boat.js collide: the hull bounces off with TUNE.restitution of its speed
// into the limit and swings away from it, and friction takes some forward speed), a little drag while it scrapes along
// the bank or the buoys, and the crew rows it back up to speed. The speed the race uses is averaged over about a
// stroke, so the river's depth never jumps.
const SCRAPE_DRAG = 0.3;           // fraction of the speed lost per second while scraping along a limit
const BROADSIDE_YAW = (5 * Math.PI) / 180;   // below this heading the boat meets a limit side-on (contact mid-hull)
const DECEL_PER_S = 2.2;           // Oxford: how fast its speed factor can fall
const SPEEDK_MAX = 1.3;            // cap on Cambridge's speed factor (the river's depth) whatever the physics does
const CONTACT_ZONE = 0.35;         // m: this close to a limit still counts as scraping along it
const CLEAR_BEFORE_BUMP_S = 1.0;   // be clear of the limit this long before touching it again is a new bump
const DRIFT_LINE_YAW = (20 * Math.PI) / 180;

// DRIFT: a steady pull on the boat's heading, -10..10 (0 = none): the far side rows a little harder (negative) or
// softer (positive) than normal (physics-boat.js TUNE.driftPower):
//   negative -> the boat drifts TOWARDS the camera (the near bank); row FASTER than the far side to hold your line
//   positive -> the boat drifts AWAY from the camera (towards Oxford and the buoys); row SLOWER to hold your line
// Override with ?drift=-4 in the URL.
const DRIFT = 0;
const BLADE_REACH_EIGHT = 3.6;
// Your boat (fleet.js: chosen on the main page, or the object just scanned): the Cambridge eight (asymmetry 20, a
// current of +1) or a scanned object. Its current applies unless ?drift= is given; ?object=none races the eight.
const scanned = new URLSearchParams(location.search).get('object') === 'none' ? EIGHT : chosenBoat();
const drift = (() => {
  const q = new URLSearchParams(location.search).get('drift');
  const n = q === null || q.trim() === '' ? NaN : Math.round(Number(q));
  if (Number.isFinite(n)) return Math.max(-10, Math.min(10, n));
  return scanned ? Math.max(-10, Math.min(10, Math.round(scanned.drift))) : DRIFT;
})();
// Cambridge's boat: an eight, or the scanned object with the engine's crew (m, before BOAT_SCALE):
//   half: centre to bow; reach: centreline to the blade tips; clash: to the inner oars (contact with Oxford);
//   endSeat: centre to the furthest oar along the boat.
const scannedHull = !scanned.eight && scanned.hull?.crew?.rowers?.length && (scanned.hull.glb || scanned.hull.polygon?.length > 2) ? scanned.hull : null;
const CAM_BOAT = (() => {
  if (!scannedHull) return { half: 8.8, reach: BLADE_REACH_EIGHT, clash: 2.2, endSeat: 4 };
  let pin = 0, end = 0;
  for (const r of scannedHull.crew.rowers) { pin = Math.max(pin, Math.abs(r.pin[1])); end = Math.max(end, Math.abs(r.pin[0])); }
  return { half: scannedHull.lengthM / 2, reach: pin + 2.75, clash: pin + 1.35, endSeat: end };
})();
const CAM_HALF = CAM_BOAT.half * BOAT_SCALE;     // m (as drawn) from Cambridge's centre to its bow
// its side photo, shown on the start and finish cards
const objectPic = new Image();
if (scanned?.picture) objectPic.src = scanned.picture;
const objectPicReady = () => objectPic.complete && objectPic.naturalWidth > 0;

// Points (0-100): how straight you rowed x how hard your boat is to row straight.
//  - Straightness (0-100): your path is sampled every metre down the course and compared with your starting line (the
//    distance from the camera you started at): 100 / (1 + (RMS error / STRAIGHT_HALF_M)²), a gentle curve that never
//    reaches 0: none scores 100, 1 m 92, a whole course along the near bank (~3 m) 58, STRAIGHT_HALF_M 50, 7 m 20.
//  - x the boat's asymmetry (0-100, fleet.js): from ASYM_BASE at asymmetry 0 to 1 at asymmetry 100, so only a very
//    asymmetric boat rowed dead straight scores 100 (a symmetric one at most 100 x ASYM_BASE).
const PATH_MAX = 400, STRAIGHT_HALF_M = 3.5, ASYM_BASE = 0.5;
const asymScore = Math.max(0, Math.min(100, Number(scanned.score) || 0));
const asymMult = Math.round(100 * (ASYM_BASE + (1 - ASYM_BASE) * (asymScore / 100))) / 100;   // 2 decimals, as shown
const path = { m: new Float32Array(PATH_MAX), z: new Float32Array(PATH_MAX), n: 0, idealZ: Z_PLAYER };

let cfg = loadConfig();
const view = fullscreenCanvas('#0b1418');
subscribe((m) => { if (m.type === 'config') location.reload(); });

const eight = createEight({ Z: Z_PLAYER, X: X_PLAYER, crew: CREWS.cambridge });
const pb = createPhysicsBoat();   // Cambridge's hull, crew and oars, simulated (reset() below, once settings exist)
eight.ext = true;                 // its oars follow the simulated stroke phases
const oxford = createEight({ Z: Z_OXFORD, X: 0, crew: CREWS.oxford, tagU: 7 });   // tag over its bow end
const gull = createGull();
const crash = createCrash();      // the sound and the burst when Cambridge runs into Oxford
// live race commentary (commentary.json), instead of the cox; the subtitle (H) shows the line actually being spoken
const commentary = createCommentary({ onLine: (line) => { st.subtitle = line; st.subtitleT = 4; } });

// Settings (S): the phone camera's stroke detection (sent to the phone) and how strokes row the boat. Closing it
// before the start forgets the test strokes' rate, so the race starts clean.
// your measured rate starts at the rate that rows straight (physics-boat.js steers by it), not the far side's
const startRate = () => (broomMode() ? settings.game.broomFarRate : settings.game.farRate) / 60;   // the rate that rows straight
const settings = createSettingsPanel({ onClose() { if (!st.started) strokes.reset(startRate()); } });
const strokes = createStrokes(onStroke, startRate(), {
  rateKeep: () => (broomMode() ? BROOM.rateKeep : settings.game.rateSmoothing / 100),
  usePhone: () => settings.game.usePhone,
  onPhone: (m) => settings.onPhone(m),
});
settings.attach(strokes);
phoneLink = strokes;
// Pause (its button while racing, or P): the race freezes and shows the turning sliders (pause.js)
const pause = createPause({ settings, onResume: () => strokes.resume() });
applyBoatSettings();
pb.reset(drift);

const st = {
  ready: false, error: '', started: false, finished: false,
  tRace: 0, clock: 0, speedK: 0, scraping: false, bankZ: 0, gullTimer: 5,
  camM: 0, oxM: 0, oxK: 0, oxPace: 1, touching: false, lastCrashT: -99, oxFinishT: -1, camFinishT: -1, oxMAtFinish: 0, leader: 0, oxVisible: false, vis: 1,
  bumps: 0, clearT: 9, said: { half: false, final: false, close: false, goodStart: false },
  bigLead: 0, scrapeT: 0, straightT: 0, wasBumped: false, leadHistT: 0, leadHistN: 0, lastShoveT: -99, nextSampleM: 0, points: -1, straight: 0, won: false, driftT: 0, lastDriftLine: -99,
  subtitle: '', subtitleT: 0, introA: 1, introW: 0, tagA: 1, tagW: 0, oxTagW: 0,
  hud: false, debug: new URLSearchParams(location.search).has('debug'),
  hudT: 1, hudA: '', hudB: '', publishT: 0,
};
let builtW = 0, builtH = 0, vignette = null;

// After the race: Next -> photo (optional) + name -> leaderboard (saved by race-real/server.py to a local CSV)
const board = createLeaderboard({ onRowAgain: () => resetRace() });
const nextBtn = { x: 0, y: 0, w: 0, h: 0 };
const overNext = (e) => st.finished && !board.isOpen && nextBtn.w > 0 &&
  e.clientX >= nextBtn.x && e.clientX <= nextBtn.x + nextBtn.w && e.clientY >= nextBtn.y && e.clientY <= nextBtn.y + nextBtn.h;
function openBoard() {
  if (st.finished && !board.isOpen && st.points >= 0) board.open({ points: st.points, won: st.won });
}
view.canvas.addEventListener('click', (e) => { if (overNext(e)) openBoard(); });
view.canvas.addEventListener('mousemove', (e) => { view.canvas.style.cursor = overNext(e) ? 'pointer' : ''; });
if (st.debug) window.raceDebug = { st, eight, oxford, strokes, path, pb };   // ?debug: inspect from the console

// Layers: this 2D canvas (the river, behind), the 3D boats (boats3d.js, WebGL), then a 2D canvas in front for near
// floating things, splashes, the gull and all text. If the 3D models or WebGL fail, the drawn boats are used.
const front = document.createElement('canvas');
front.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:2';
document.body.appendChild(front);
const fctx = front.getContext('2d');
let boats3d = null;
const load3D = createBoats3D()
  .then(async (b) => {
    b.addBoat(oxford, 'oxford');
    if (scannedHull) {                                 // the object is Cambridge's boat
      await b.addObjectBoat(eight, scannedHull);
      eight.halfLen = scannedHull.lengthM / 2; eight.hullWater = false;
    } else b.addBoat(eight, 'cambridge');
    eight.reflColor = oxford.reflColor = '#e9ebe8';
    boats3d = b;
    if (st.debug) window.raceDebug.boats3d = b;        // ?debug: the 3D boats too
  })
  .catch((e) => { console.warn('3D boats unavailable, drawing them instead:', e); });
Promise.all([loadSceneryImages(), load3D]).then(() => { st.ready = true; }).catch((e) => { st.error = e.message; });

// Back to the arcade's main page: a small button, shown before the start and after the finish only (no static
// text on the scene during the race).
const back = document.createElement('a');
back.href = '../';
back.textContent = '← Main menu';
back.style.cssText = 'position:fixed;left:16px;top:16px;z-index:5;padding:9px 16px;font:700 13px "Helvetica Neue",Arial,sans-serif;' +
  'letter-spacing:.1em;text-transform:uppercase;color:#141414;background:#f5f1e6;border:2px solid #141414;text-decoration:none;' +
  'box-shadow:4px 5px 0 rgba(0,0,0,0.28);transition:opacity .4s';
document.body.appendChild(back);
let backShown = true;
function showBack(on) {
  if (on === backShown) return;
  backShown = on;
  back.style.opacity = on ? '1' : '0';
  back.style.pointerEvents = on ? 'auto' : 'none';
  settings.showButton(on);
}

// One stroke of the near side (Space or the phone camera). The first one starts the race, except while the settings
// panel is open before the start: then it is only a test stroke, shown in the panel.
function onStroke(power, info) {
  settings.noteStroke(info);
  if (settings.isOpen && !st.started) return;
  if (!st.ready || st.finished || pause.paused) return;
  if (!st.started) startRace();
  pb.stroke(power);
}

addEventListener('keydown', (e) => {
  if ((e.key === 'r' || e.key === 'R') && st.finished) resetRace();
  if ((e.key === 'n' || e.key === 'N' || e.key === 'Enter') && st.finished) openBoard();
  if (e.key === 'h' || e.key === 'H') st.hud = !st.hud;
  if (e.key === 'd' || e.key === 'D') st.debug = !st.debug;
  if ((e.key === 'e' || e.key === 'E') && !st.started) {
    // which eye has the grey lens: saved for every page, and the other windows reload
    cfg = { ...cfg, filterEye: cfg.filterEye === 'left' ? 'right' : 'left' };
    saveConfig(cfg);
    publish('config');
  }
});

function say(event) {
  commentary.say(event);
}

function startRace() {
  st.started = true; st.finished = false; st.tRace = 0; st.gullTimer = 7;
  st.bumps = 0; st.scraping = false; st.clearT = 9; st.driftT = 0; st.lastDriftLine = -99; st.leader = 0;
  path.n = 0; path.idealZ = eight.Z; st.nextSampleM = 0; st.points = -1;
  say('race_start');
  st.said.half = st.said.final = st.said.close = st.said.goodStart = false;
  st.bigLead = 0; st.scrapeT = 0; st.straightT = 0; st.wasBumped = false; st.leadHistT = 0; st.leadHistN = 0;
}
// Back to the start line: both crews sit still, bows on the line.
function resetRace() {
  board.close(); nextBtn.w = 0;
  st.started = false; st.finished = false; st.subtitle = ''; st.introA = 1; commentary.reset();
  st.camM = 0; st.oxM = 0; st.oxK = 0; st.oxPace = 1; st.touching = false; st.lastCrashT = -99; st.speedK = 0; st.oxFinishT = -1; st.camFinishT = -1;
  applyBoatSettings(); pb.reset(drift);
  eight.Z = Z_PLAYER; eight.yaw = 0; eight.extNear = eight.extFar = pb.phaseNear;
  oxford.phaseNear = oxford.phaseFar = 0.93; oxford.Z = Z_OXFORD; st.lastShoveT = -99;
  strokes.reset(startRate());  // the next stroke starts the race with your rate = the one that rows straight
}
function finishRace() {
  st.finished = true; st.camFinishT = st.tRace; st.oxMAtFinish = st.oxM;
  st.won = st.oxFinishT < 0;
  let sq = 0;
  for (let i = 0; i < path.n; i++) { const e = path.z[i] - path.idealZ; sq += e * e; }
  const rms = path.n ? Math.sqrt(sq / path.n) : 0;
  st.straight = Math.round(100 / (1 + (rms / STRAIGHT_HALF_M) ** 2));
  st.points = Math.round(st.straight * asymMult);
  const marginM = COURSE_M - st.oxM, marginS = st.oxFinishT >= 0 ? st.tRace - st.oxFinishT : 0;
  say(st.won ? (marginM > 10 ? 'win_big' : 'win_close') : (marginS < 2 ? 'lose_close' : 'lose_big'));
}

function rebuild() {
  const { w, h } = view;
  resizeCamera(w, h);
  buildScenery(devicePixelRatio);
  eight.cx = w / 2; oxford.cx = w / 2;
  vignette = document.createElement('canvas');
  vignette.width = Math.max(1, Math.round(w / 2)); vignette.height = Math.max(1, Math.round(h / 2));
  const v = vignette.getContext('2d');
  const g = v.createRadialGradient(w / 4, h / 4, (h / 2) * 0.45, w / 4, h / 4, (h / 2) * 0.95);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.25)');
  v.fillStyle = g; v.fillRect(0, 0, w / 2, h / 2);
  const dpr = devicePixelRatio || 1;
  front.width = Math.round(w * dpr); front.height = Math.round(h * dpr);
  fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  boats3d?.resize(w, h);
  crash.resize(w, h);
  builtW = w; builtH = h;
}

startLoop((dt, t, stats) => {
  const { ctx, w, h } = view;
  if (!st.ready || !w || !h) { drawLoading(ctx, w, h); return; }
  if (w !== builtW || h !== builtH) rebuild();
  // paused: the frame is drawn as it stands, nothing moves (the scene's own clock stops too)
  if (pause.paused) dt = 0;
  st.clock += dt; t = st.clock;
  const fwdSign = rightwardInFrontSign(cfg);   // +1: the eight faces right (lens on the right eye, as the video)

  // ----- clock -----
  if (st.started) st.tRace += dt;
  showBack(!st.started || st.finished);
  pause.showButton(st.started && !st.finished);

  // ----- the physics: your strokes and the far side row the simulated hull -> speed, heading, sideways position -----
  const racing = st.started && !st.finished;
  eight.nearRate = strokes.rate;
  pb.rateSpm = strokes.rate * 60;
  if (!st.started && broomMode() !== st.broom) { st.broom = broomMode(); strokes.reset(startRate()); }   // the phone switched mode
  applyBoatSettings();
  pb.update(dt, !st.started ? 'wait' : st.finished ? 'paddle' : 'race');
  eight.yaw = pb.yaw;
  eight.Z = Z_PLAYER + pb.lateral;
  checkLimits(dt);                                              // keeps the boat in the river (bumps, scraping)
  if (st.scraping) pb.scrape(dt, SCRAPE_DRAG);
  eight.extNear = pb.phaseNear; eight.extFar = pb.phaseFar;

  // ----- speed (averaged over about a stroke) -> depth of the river -> its screen speed -----
  st.speedK = Math.min(SPEEDK_MAX, pb.speedK);
  st.bankZ = CRUISE_DEPTH * st.speedK;
  const vBankPx = cmToPx(Math.abs(velocityForDepth(st.bankZ, cfg)), cfg);
  const vBoatWaterPx = vBankPx * (Z_BANK / eight.Z);

  // ----- course positions (bows, metres from the start line) -----
  // Oxford: still until the start, cruising at OX_V, easy paddling once it has finished.
  const oxTarget = !st.started ? 0 : st.oxFinishT >= 0 ? PADDLE_SPEED : 1;
  st.oxK += Math.max(-DECEL_PER_S * 0.3 * dt, Math.min(START_ACCEL_PER_S * dt, oxTarget - st.oxK));
  st.camM += CAM_V * st.speedK * dt;
  // your path, one sample per course metre (by distance, so crawling after a bump doesn't count extra)
  while (racing && st.camM >= st.nextSampleM && path.n < PATH_MAX) {
    path.m[path.n] = st.nextSampleM; path.z[path.n] = eight.Z; path.n++;
    st.nextSampleM += 1;
  }
  // Oxford paces itself on Cambridge while racing (eased: no sudden change of its speed)
  const paceTarget = st.started && st.oxFinishT < 0 ? 1 - OX_PACE * Math.tanh((st.oxM - st.camM) / OX_PACE_M) : 1;
  st.oxPace += Math.max(-OX_PACE_EASE * dt, Math.min(OX_PACE_EASE * dt, paceTarget - st.oxPace));
  st.oxM += OX_V * st.oxPace * st.oxK * dt;
  if (st.started && st.oxFinishT < 0 && st.oxM >= COURSE_M) st.oxFinishT = st.tRace;
  if (racing && st.camM >= COURSE_M) finishRace();
  // Course metres -> metres in the drawn world: the river streams past at the scenery's own pace (set by its depth),
  // so the same scale moves Oxford and the lines in step with the water.
  st.vis = (cmToPx(Math.abs(velocityForDepth(CRUISE_DEPTH, cfg)), cfg) * Z_BANK) / cam.F / CAM_V;
  oxford.X = (st.oxM - st.camM) * st.vis + CAM_HALF - HALF_LEN;   // course metres are at the bows
  oxford.speedK = st.oxK; eight.speedK = st.speedK;

  eight.update(dt, 0, vBoatWaterPx);   // stroke phases from the physics (eight.ext)
  oxford.update(dt, !st.started ? 0 : st.oxFinishT >= 0 ? 0.35 : OX_RATE * (0.6 + 0.4 * st.oxPace), vBankPx * (Z_BANK / oxford.Z));
  crash.update(dt);
  updateScenery(dt, vBankPx);

  if (racing) {
    // who's ahead: the commentator calls a change of lead (with a 3 m margin so it does not flicker)
    const lead = st.camM - st.oxM;
    if (lead > 3 && st.leader !== 1) { if (st.tRace > 4) say('cambridge_lead'); st.leader = 1; }
    else if (lead < -3 && st.leader !== -1) { say('oxford_lead'); st.leader = -1; }
    raceCommentary(dt, lead);
    // the commentator notices when you have been turning hard for a while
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
  drawCourseLine(ctx, (0 - st.camM) * st.vis + CAM_HALF, false, t);          // lines are at the bows' course metres
  drawCourseLine(ctx, (COURSE_M - st.camM) * st.vis + CAM_HALF, true, t);
  drawAimLine(ctx, path.idealZ, scenery.waterM);   // your line: faint grey dots on the water
  const zSplit = eight.Z - 0.4;                      // floating things nearer than the boat are drawn over it
  drawFloaters(ctx, BUOY_LINES[0], 999, t);
  drawBuoyLine(ctx, 0, t);
  // Oxford, only when some of it is on screen
  const oxPx = (cam.F * Math.abs(oxford.X)) / oxford.Z, oxHalfPx = (cam.F * (HALF_LEN + 3)) / oxford.Z;
  st.oxVisible = oxPx < w / 2 + oxHalfPx;
  if (boats3d) {
    // 3D boats: their water (shadow, reflection, wake, puddles) on the river here, the models in the WebGL layer,
    // and what is nearer than Cambridge on the front layer
    drawFloaters(ctx, zSplit, BUOY_LINES[0], t);
    if (st.oxVisible) oxford.drawWater(ctx);
    eight.drawWater(ctx);
    ctx.restore();
    boats3d.render(fwdSign);
    fctx.clearRect(0, 0, w, h);
    fctx.save();
    if (fwdSign < 0) { fctx.translate(w, 0); fctx.scale(-1, 1); }
    drawFloaters(fctx, 0, zSplit, t);
    if (st.oxVisible) oxford.drawDrops(fctx);
    eight.drawDrops(fctx);
    gull.draw(fctx);
    fctx.restore();
  } else {
    // drawn boats: far boat first; floating things are drawn between them by distance
    const oxFar = oxford.Z >= eight.Z, oxSplit = oxford.Z - 0.4;
    const zA = oxFar ? oxSplit : zSplit, zB = oxFar ? zSplit : oxSplit;
    drawFloaters(ctx, zA, BUOY_LINES[0], t);
    if (oxFar) { if (st.oxVisible) oxford.draw(ctx); } else eight.draw(ctx);
    drawFloaters(ctx, zB, zA, t);
    if (oxFar) eight.draw(ctx); else if (st.oxVisible) oxford.draw(ctx);
    drawFloaters(ctx, 0, zB, t);
    gull.draw(ctx);
    ctx.restore();
    fctx.clearRect(0, 0, w, h);
  }
  // everything on top goes on the front layer
  fctx.drawImage(vignette, 0, 0, w, h);
  if (crash.active) {
    fctx.save();
    if (fwdSign < 0) { fctx.translate(w, 0); fctx.scale(-1, 1); }
    crash.draw(fctx);
    fctx.restore();
    crash.drawFlash(fctx, w, h);
  }
  drawOxfordTag(fctx, w, fwdSign);
  drawTag(fctx, w, h, fwdSign, dt);
  if (!st.finished) drawMap(fctx, w - 266, 16, 250, 88, fwdSign, COURSE_M, st.camM, st.oxM, eight.Z, oxford.Z);
  drawText(fctx, w, h, dt, stats, fwdSign);
  publishState(w, fwdSign, dt);
});

// ---------- live commentary: the race situations worth a line (the hits are called where they happen) ----------
const leadHist = new Float32Array(8);     // the lead once a second, for the last 8 s (catching up / closing)
function raceCommentary(dt, lead) {
  const t = st.tRace, off = Math.abs(eight.Z - path.idealZ);
  if (!st.said.goodStart && t > 6) {
    st.said.goodStart = true;
    if (st.bumps === 0 && off < 0.6) say('good_start');
  }
  if (!st.said.half && st.camM >= COURSE_M / 2) { st.said.half = true; say('halfway'); }
  if (!st.said.final && st.camM >= COURSE_M - 50) { st.said.final = true; say('final_stretch'); }
  if (!st.said.close && st.camM >= COURSE_M - 35 && Math.abs(lead) < 4) { st.said.close = true; say('close_finish'); }
  // level, or a big lead opening up (with some hysteresis)
  if (t > 8 && Math.abs(lead) < 1.5) say('alongside');
  if (lead > 15 && st.bigLead !== 1) { st.bigLead = 1; say('cambridge_pull_away'); }
  else if (lead < -15 && st.bigLead !== -1) { st.bigLead = -1; say('oxford_pull_away'); }
  else if (Math.abs(lead) < 10) st.bigLead = 0;
  // the gap closing over the last 6 s
  st.leadHistT += dt;
  if (st.leadHistT >= 1) {
    st.leadHistT = 0;
    for (let i = leadHist.length - 1; i > 0; i--) leadHist[i] = leadHist[i - 1];
    leadHist[0] = lead; st.leadHistN++;
    if (st.leadHistN > 6) {
      const change = lead - leadHist[6];
      if (lead < -3 && change > 4) say('catching_up');
      else if (lead > 3 && change < -4) say('oxford_closing');
    }
  }
  // stuck on the bank or the buoys, back to full speed, or a long straight run
  st.scrapeT = st.scraping ? st.scrapeT + dt : 0;
  if (st.scrapeT > 3) { st.scrapeT = -5; say('stuck_bank'); }
  if (st.wasBumped && st.speedK > 0.92) { st.wasBumped = false; say('recovered'); }
  st.straightT = off < 0.4 && Math.abs(eight.yaw) < 0.07 ? st.straightT + dt : 0;
  if (st.straightT > 12) { st.straightT = 0; say('straight_rowing'); }
}

// ---------- limits: the blades bump the camera's bank or the buoy line ----------
// Nearest and farthest points of the boat: blade tips across, bow and stern along.
function checkLimits(dt) {
  const c = Math.cos(eight.yaw), sn = Math.abs(Math.sin(eight.yaw));
  // blade tips of the end seats (about 4 m from the centre, 3.6 m out) or the bow / stern itself (8.8 m)
  const reach = BOAT_SCALE * Math.max(CAM_BOAT.reach * c + CAM_BOAT.endSeat * sn, CAM_BOAT.half * sn);
  const zMax = BUOY_LINES[0] - FAR_GAP - reach;
  const zMin = Z_NEAR_LIMIT + reach;
  const nearGap = eight.Z - zMin, farGap = zMax - eight.Z;
  if (nearGap < 0 || farGap < 0) {
    // touching: hold it at the limit and resolve the impact in the physics (restitution + friction, physics-boat.js)
    // at the point that touches: the end leading into the limit (the bow when heading into it, else the stern swings
    // in), at the end blades or the hull's end, whichever reaches further; near the middle when side-on
    const hit = nearGap < 0 ? 1 : -1;
    eight.Z = hit > 0 ? zMin : zMax; pb.clampLateral(eight.Z - Z_PLAYER);
    const end = CAM_BOAT.reach * c + CAM_BOAT.endSeat * sn >= CAM_BOAT.half * sn ? CAM_BOAT.endSeat : CAM_BOAT.half;
    const lead = hit * eight.yaw < 0 ? 1 : -1;
    pb.collide(hit, lead * Math.min(CAM_BOAT.half, end) * Math.min(1, Math.abs(eight.yaw) / BROADSIDE_YAW));
  }
  shoveOxford(dt);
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
  st.bumps++; st.wasBumped = true;
  eight.bump(side);                                      // the splash (the knock itself is pb.collide above)
  say(st.bumps === 3 || st.bumps === 6 ? 'many_bumps' : side > 0 ? 'hit_bank' : 'hit_buoys');
}

// Alongside Oxford (the boats overlap along the course) neither crew's blades may cross the other's: Oxford is
// shoved away from Cambridge (out towards the buoys, or in towards the bank if Cambridge is the further boat), with
// no speed lost. If Oxford has no room left, Cambridge is held back instead. Moves are rate-limited: never a jump.
function shoveOxford(dt) {
  const alongside = Math.abs(oxford.X) < (CAM_HALF + HALF_LEN) * 0.9;   // the hulls overlap along the course
  const c = Math.cos(eight.yaw), sn = Math.abs(Math.sin(eight.yaw));
  const reachC = BOAT_SCALE * Math.max(CAM_BOAT.clash * c + CAM_BOAT.endSeat * sn, CAM_BOAT.half * sn);   // Cambridge, turned
  const sep = reachC + BOAT_SCALE * CLASH_REACH;                 // centre-to-centre distance before they touch
  const d = oxford.Z - eight.Z, dir = d >= 0 ? 1 : -1;           // which side of Cambridge Oxford is on
  const overlap = alongside ? sep - Math.abs(d) : -1;
  const touching = overlap > 0, racing = st.started && !st.finished;
  if (touching && !st.touching && racing && st.tRace - st.lastCrashT > CRASH_GAP_S) crashInto(dir);
  st.touching = touching;
  if (overlap > 0) {
    const target = Math.max(OX_MIN_Z, Math.min(OX_MAX_Z, oxford.Z + dir * Math.min(overlap, PUSH_PER_S * dt)));
    const moved = Math.abs(target - oxford.Z);
    oxford.Z = target;
    const left = overlap - moved;
    if (left > 1e-4) { eight.Z -= dir * Math.min(left, PUSH_PER_S * dt); pb.clampLateral(eight.Z - Z_PLAYER); }
    if (st.started && !st.finished) pb.scrape(dt, CLASH_DRAG);   // small penalty, no bump
    if (st.started && !st.finished && st.tRace - st.lastShoveT > 8) { st.lastShoveT = st.tRace; say('crash_oxford'); }
    return;
  }
  // otherwise Oxford eases back to its own line, but not into Cambridge's blades while alongside
  const toHome = Z_OXFORD - oxford.Z;
  if (Math.abs(toHome) < 1e-3) return;
  const z = oxford.Z + Math.sign(toHome) * Math.min(Math.abs(toHome), OX_RETURN_PER_S * dt);
  const nd = z - eight.Z;
  if (!alongside || (Math.abs(nd) >= sep && Math.sign(nd) === dir)) oxford.Z = z;
}

// The moment Cambridge touches Oxford: a crunch, a burst and spray where the boats meet, splashes from both crews'
// blades on the sides that hit, and a red flash at the screen's edges (crash.js).
function crashInto(dir) {
  st.lastCrashT = st.tRace;
  const lo = Math.max(eight.X - CAM_HALF, oxford.X - HALF_LEN), hi = Math.min(eight.X + CAM_HALF, oxford.X + HALF_LEN);
  const X = lo <= hi ? (lo + hi) / 2 : (eight.X + oxford.X) / 2, Z = (eight.Z + oxford.Z) / 2;
  crash.trigger(view.w / 2 + (cam.F * X) / Z, yAt(Z) - (cam.F * 0.3) / Z, cam.F / Z, 1);
  eight.bump(dir > 0 ? -1 : 1);                     // Cambridge's side facing Oxford
  oxford.bump(dir > 0 ? 1 : -1);
}

// ---------- text: only before the start, after the finish, or when asked for (H) ----------
// Newspaper style, as the main page: Varsity's masthead (assets/brand/varsity.png, used with permission), cream paper,
// ink, serif headlines, small spaced capitals for labels, square ink buttons; Cambridge pink only for you and points.
const PAPER = '#f5f1e6', INK = '#141414', GREY = '#5f5a50', RULE = '#c9c1ad', PINK = '#b8336f', NAVY = '#13254f';
const GREEN_INK = '#2e7d4f', RED_INK = '#a3271c';
const SERIF = 'Georgia, "Times New Roman", Times, serif', SANS = '"Helvetica Neue", Arial, system-ui, sans-serif';
const FONT = {
  head: `900 32px ${SERIF}`, result: `900 40px ${SERIF}`, stand: `italic 19px ${SERIF}`, body: `15px ${SERIF}`,
  bodyIt: `italic 17px ${SERIF}`, points: `700 24px ${SERIF}`, caps: `700 11px ${SANS}`, small: `13px ${SANS}`,
  btn: `700 16px ${SANS}`, tag: `700 16px ${SANS}`, hudA: `700 18px ${SERIF}`, hudB: `13px ${SANS}`, load: `italic 20px ${SERIF}`,
};
const masthead = new Image();
masthead.src = '../assets/brand/varsity.png';
const mastReady = () => masthead.complete && masthead.naturalWidth > 0;
const TODAY = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase();
// A sheet of paper with a soft drop shadow (an offset rectangle: no blur).
function panel(ctx, x, y, w, h, alpha = 0.97) {
  ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(x + 4, y + 5, w, h);
  ctx.globalAlpha *= alpha; ctx.fillStyle = PAPER; ctx.fillRect(x, y, w, h); ctx.globalAlpha /= alpha;
}
function rule(ctx, x0, x1, y, lw = 1) { ctx.fillStyle = INK; ctx.fillRect(x0, y, x1 - x0, lw); }
// Masthead (height mh, centred), a double rule, the dateline (left and right) and a thin rule; returns the y below it.
function frontTop(ctx, x0, x1, y, mh, right) {
  if (mastReady()) {
    const mw = (mh * masthead.naturalWidth) / masthead.naturalHeight;
    ctx.drawImage(masthead, (x0 + x1) / 2 - mw / 2, y, mw, mh);
  }
  y += mh + 8;
  rule(ctx, x0, x1, y, 2); rule(ctx, x0, x1, y + 4, 1);
  ctx.font = FONT.caps; ctx.fillStyle = GREY; ctx.letterSpacing = '1.5px';
  ctx.textAlign = 'left'; ctx.fillText(TODAY, x0, y + 20);
  ctx.textAlign = 'right'; ctx.fillText(right, x1, y + 20);
  ctx.letterSpacing = '0px'; ctx.textAlign = 'center';
  rule(ctx, x0, x1, y + 27, 1);
  return y + 28;
}

// ---------- tag under the boat: "You control the pink rowers" ----------
// Shown before the start and for the first TAG_S of the race (and whenever the HUD is on), then it fades: static
// text on the screen competes with the depth. It sits on the water just past the near blades, pointing up at them,
// clear of the start card above.
const TAG_S = 10, TAG_TEXT = 'You control the pink rowers';
function drawTag(ctx, w, h, fwdSign, dt) {
  const show = !st.started || (!st.finished && st.tRace < TAG_S) || st.hud;
  st.tagA = show ? Math.min(1, st.tagA + dt * 2) : Math.max(0, st.tagA - dt * 1.2);
  if (st.tagA < 0.01) return;
  ctx.font = FONT.tag;
  if (!st.tagW) st.tagW = ctx.measureText(TAG_TEXT).width;
  const x = fwdSign < 0 ? w - eight.tagBX : eight.tagBX;   // the world is mirrored; the text is not
  const bw = st.tagW + 46, bh = 34, bx = x - bw / 2, by = Math.min(h - bh - 8, eight.tagBY + 12);
  ctx.globalAlpha = st.tagA;
  ctx.fillStyle = PAPER; ctx.fillRect(bx, by, bw, bh);        // a paper label with a pink rule round it
  ctx.strokeStyle = PINK; ctx.lineWidth = 2; ctx.strokeRect(bx, by, bw, bh);
  ctx.fillStyle = PINK;                                      // pointer up to the crew's blades
  ctx.beginPath(); ctx.moveTo(x - 8, by); ctx.lineTo(x + 8, by); ctx.lineTo(x, by - 10); ctx.fill();
  ctx.beginPath(); ctx.arc(bx + 17, by + bh / 2, 5, 0, Math.PI * 2); ctx.fill();   // pink dot
  ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(TAG_TEXT, x + 8, by + bh / 2 + 1);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.globalAlpha = 1;
}

// ---------- "Oxford" tag over their bow end, whenever their boat is on screen ----------
function drawOxfordTag(ctx, w, fwdSign) {
  if (!st.oxVisible) return;
  ctx.font = FONT.tag;
  if (!st.oxTagW) st.oxTagW = ctx.measureText('Oxford').width;
  const x = fwdSign < 0 ? w - oxford.tagX : oxford.tagX;
  const bw = st.oxTagW + 28, bh = 30, bx = x - bw / 2, by = Math.max(8, oxford.tagY - bh - 18);
  if (bx > w || bx + bw < 0) return;
  ctx.fillStyle = PAPER; ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = NAVY; ctx.lineWidth = 2; ctx.strokeRect(bx, by, bw, bh);
  ctx.fillStyle = NAVY;
  ctx.beginPath(); ctx.moveTo(x - 7, by + bh); ctx.lineTo(x + 7, by + bh); ctx.lineTo(x, by + bh + 9); ctx.fill();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('Oxford', x, by + bh / 2 + 1);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
}

// The start card's lines (built once: the lens eye and drift only change with a reload).
const INTRO = [
  { text: `Grey lens over your ${cfg.filterEye.toUpperCase()} eye (E to switch) · both eyes open`, color: INK },
  { text: 'Press Space (or row to the phone camera) for each stroke of your pink rowers. Your first stroke starts the race.', color: INK },
  { text: 'Keep the boat pointing straight along the dotted line: row faster or slower to correct it.', color: INK },
  { text: 'Points (out of 100): the straighter you hold your line, the more you score.', color: PINK },
];
const objectLevel = scanned ? scanned.difficulty || (scanned.score <= 29 ? 'Easy' : scanned.score <= 64 ? 'Medium' : 'Hard') : '';
if (scanned && !scanned.eight && !scannedHull) INTRO.push({ text: 'This object was scanned with an older version: scan it again to row the object itself.', color: RED_INK });
if (drift) INTRO.push({ text: `Current ${drift > 0 ? '+' : ''}${drift}: it pulls you ${drift < 0 ? 'towards the bank (row faster)' : 'towards Oxford (row slower)'}`, color: GREY });
const PHONE_SEEN = 'Phone camera connected: row to start';
const PHONE_NOT_SEEN = 'Phone camera connected, but it can\'t see the rower';
const INTRO_RIGHT = 'CAMBRIDGE V OXFORD';

function drawText(ctx, w, h, dt, stats, fwdSign) {
  ctx.textBaseline = 'alphabetic';
  // intro card fades out once the race starts; it is sized to its text (measured once)
  st.introA = st.started ? Math.max(0, st.introA - dt * 1.5) : Math.min(1, st.introA + dt * 2);
  if (st.introA > 0.01) {
    ctx.globalAlpha = st.introA;
    ctx.font = FONT.body;
    if (!st.introW) {
      let mw = 0;
      for (let i = 0; i < INTRO.length; i++) mw = Math.max(mw, ctx.measureText(INTRO[i].text).width);
      st.introW = Math.ceil(mw) + 56;
    }
    const pic = objectPicReady() ? 56 : 0;            // the scanned object's picture under the text
    const ph = strokes.phone;                          // the phone camera's heartbeat (strokes.js)
    const phoneLine = ph === 'seen' ? PHONE_SEEN : ph === 'not-seen' ? PHONE_NOT_SEEN : '';
    const n = INTRO.length + (phoneLine ? 1 : 0);
    const bw = Math.min(w - 24, Math.max(560, st.introW)), x0 = w / 2 - bw / 2 + 24, x1 = w / 2 + bw / 2 - 24;
    const bh = 132 + n * 22 + (pic ? pic + 10 : 0), by = h * 0.06;
    panel(ctx, w / 2 - bw / 2, by, bw, bh);
    let y = frontTop(ctx, x0, x1, by + 14, 30, INTRO_RIGHT);
    ctx.fillStyle = INK; ctx.font = FONT.head; ctx.fillText('The Boat Race', w / 2, y + 36);
    ctx.font = FONT.body;
    y += 64;
    for (let i = 0; i < INTRO.length; i++) { ctx.fillStyle = INTRO[i].color; ctx.fillText(INTRO[i].text, w / 2, y + i * 22); }
    if (phoneLine) {
      ctx.fillStyle = phoneLine === PHONE_NOT_SEEN ? RED_INK : GREEN_INK;
      ctx.fillText(phoneLine, w / 2, y + INTRO.length * 22);
    }
    if (pic) {
      const pw = Math.min(bw - 40, (pic * objectPic.naturalWidth) / objectPic.naturalHeight);
      ctx.drawImage(objectPic, w / 2 - pw / 2, by + bh - pic - 10, pw, (pw * objectPic.naturalHeight) / objectPic.naturalWidth);
    }
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  }

  if (st.hud) {
    st.hudT += dt;
    if (st.hudT > 0.1) {
      st.hudT = 0;
      const lead = st.camM - st.oxM;
      st.hudA = st.started
        ? `${Math.max(0, COURSE_M - st.camM).toFixed(0)} m to go  ·  ${lead >= 0 ? 'ahead' : 'behind'} by ${Math.abs(lead).toFixed(1)} m`
        : 'Ready on the start line';
      st.hudB = `You ${(eight.nearRate * 60).toFixed(0)} / far side ${Math.round(pb.farSpm)} spm${broomMode() ? ' (broom)' : ''}  ·  turn ${((eight.yaw * 180) / Math.PI).toFixed(0)}° (${pb.yawRate >= 0 ? '+' : ''}${((pb.yawRate * 180) / Math.PI).toFixed(1)}°/s)  ·  bumps ${st.bumps}  ·  drift ${drift}`;
    }
    panel(ctx, 16, h - 76, 440, 60, 0.9);
    ctx.fillStyle = INK; ctx.font = FONT.hudA; ctx.fillText(st.hudA, 30, h - 50);
    ctx.fillStyle = GREY; ctx.font = FONT.hudB; ctx.fillText(st.hudB, 30, h - 28);
    if (st.subtitleT > 0) {
      ctx.font = '600 18px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = '#e6e6e0'; ctx.fillText(st.subtitle, w / 2, h - 28);
      ctx.textAlign = 'left';
    }
  }
  if (st.subtitleT > 0) st.subtitleT -= dt;

  if (st.finished) {
    // a front page: the result as the headline, a word from the coach, points, the course map with your path, and
    // Next (-> leaderboard)
    const pw = Math.min(720, w - 32), px0 = w / 2 - pw / 2, py = Math.max(12, h * 0.05);
    const x0 = px0 + 22, x1 = px0 + pw - 22;
    panel(ctx, px0, py, pw, 492);
    const right = scanned ? `${scanned.name} · asymmetry ${scanned.score} · ${objectLevel}` : 'Cambridge v Oxford';
    const y = frontTop(ctx, x0, x1, py + 14, 34, right.toUpperCase());
    const won = st.won;
    const margin = won ? `by ${(COURSE_M - st.oxMAtFinish).toFixed(0)} m` : `by ${(st.camFinishT - st.oxFinishT).toFixed(1)} s`;
    ctx.fillStyle = INK; ctx.font = FONT.result;
    ctx.fillText(`${won ? 'Cambridge win' : 'Oxford win'} ${margin}`, w / 2, y + 46);
    ctx.fillStyle = GREY; ctx.font = FONT.stand;
    ctx.fillText(won ? 'You should join the team!' : 'You should consider another sport.', w / 2, y + 74);
    ctx.fillStyle = PINK; ctx.font = FONT.points;
    ctx.fillText(`Points ${st.points} / 100`, w / 2, y + 106);
    drawMap(ctx, x0, y + 120, x1 - x0, 170, fwdSign, COURSE_M, st.camM, st.oxM, eight.Z, oxford.Z, path);
    ctx.textAlign = 'center';
    ctx.fillStyle = INK; ctx.font = FONT.bodyIt;
    ctx.fillText('Now swap the lens to your other eye: the river turns inside out.', w / 2, y + 316);
    ctx.font = FONT.small; ctx.fillStyle = GREY;
    ctx.fillText(`Straight ${st.straight} / 100  ×  ${asymMult.toFixed(2)} for asymmetry ${asymScore}  ·  ${st.camFinishT.toFixed(1)} s  ·  ${st.bumps} bump${st.bumps === 1 ? '' : 's'}  ·  R to row again`, w / 2, y + 340);
    // Next button: ink, square, spaced capitals (as the main page's)
    nextBtn.w = 150; nextBtn.h = 42; nextBtn.x = w / 2 - nextBtn.w / 2; nextBtn.y = y + 356;
    ctx.fillStyle = INK; ctx.fillRect(nextBtn.x, nextBtn.y, nextBtn.w, nextBtn.h);
    ctx.fillStyle = PAPER; ctx.font = FONT.btn; ctx.textBaseline = 'middle'; ctx.letterSpacing = '2px';
    ctx.fillText('NEXT  →', w / 2 + 1, nextBtn.y + nextBtn.h / 2 + 1);
    ctx.letterSpacing = '0px'; ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
  }

  if (st.debug) {
    ctx.fillStyle = '#9aa'; ctx.font = '12px ui-monospace, monospace';
    ctx.fillText(`FPS ${stats.fps}  slow frames ${stats.slowFrames}  river ${st.bankZ.toFixed(2)} cm  boat ${eight.Z.toFixed(1)} m ${((eight.yaw * 180) / Math.PI).toFixed(1)}°  strokes ${strokes.count}  blades ${pb.nearForce.toFixed(0)} / ${pb.farForce.toFixed(0)} N  surge ${pb.surge.toFixed(2)} m/s  drift ${drift}  gull ${gull.active ? gull.zCm.toFixed(1) : '-'} cm  px/cm ${cfg.pxPerCm}  delay ${cfg.eyeDelayMs} ms`, 16, 18);
  }
}

// ---------- 'race' messages for reveal/ (15 Hz) ----------
const msgObjects = [
  { id: 'player', kind: 'eight', xCm: 0, zCm: 0 },
  { id: 'boat-water', kind: 'water', xCm: 0, zCm: 0 },
  { id: 'far-bank', kind: 'bank', xCm: 0, zCm: 0 },
  { id: 'oxford', kind: 'eight', xCm: 0, zCm: 0 },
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
  // Oxford slides across the screen by the difference in speed: its depth comes from that screen velocity
  const oxVPx = (cam.F * (OX_V * st.oxK - CAM_V * st.speedK) * st.vis) / oxford.Z;   // px/s, forward = +
  msgObjects[3].xCm = sx(cam.w / 2 + (cam.F * oxford.X) / oxford.Z);
  msgObjects[3].zCm = depthForVelocity(pxToCm(oxVPx, cfg) * fwdSign, cfg);
  msgObjects[4].xCm = sx(gull.x); msgObjects[4].zCm = gull.zCm;
  publish('race', {
    widthCm: pxToCm(w, cfg),
    objects: gull.active ? msgObjects : msgObjects.slice(0, 4),
    oxfordStatus: 'running',
    courseM: COURSE_M, cambridgeM: st.camM, oxfordM: st.oxM,
    playerZ: 0,
    sceneryZ: st.bankZ,
    boatDistM: eight.Z,
    yawDeg: (eight.yaw * 180) / Math.PI,
    bumps: st.bumps,
    drift,
    points: st.points,
    score: st.camM,
  });
}
// Depth of still water at distance Z: it moves backward at the bank's speed scaled by Z_BANK / Z.
function depthAt(Z) {
  const v = Math.abs(velocityForDepth(st.bankZ, cfg)) * (Z_BANK / Z);
  return depthForVelocity(-v * rightwardInFrontSign(cfg), cfg);
}

function drawLoading(ctx, w, h) {
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = st.error ? RED_INK : INK; ctx.font = FONT.load; ctx.textAlign = 'center';
  ctx.fillText(st.error || 'Loading the river…', w / 2, h / 2);
  ctx.textAlign = 'left';
}
