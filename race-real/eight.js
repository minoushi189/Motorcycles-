// The coxed eight, after pulfrich_canal/eight.py, redrawn more realistically for Canvas 2D.
// Kinematics kept from eight.py: 36% drive, oar sweep +52° at the catch to -38° at the finish, inboard 1.12 m /
// outboard 2.62 m, pins 0.84 m out and 0.36 m up, blades square and buried on the drive, feathered and lifted on the
// recovery, body lean 24° forward / 20° back, stroke seat on port, then alternating.
// Realism pass: a white racing shell with shaded topsides, carbon cockpit, decks, breakwater and wing riggers;
// hatchet blades, sleeves and collars; rowers with tapered, shaded limbs (two legs, two arms solved with simple
// two-bone IK), unisuits, necks, ears, sunglasses and caps; catch splashes, puddles, wake and a hull reflection.
//
// Boat frame: u along the boat towards the bow, v across towards starboard (the camera side), h up from the water.
// Camera as pulfrich_canal.py. The boat's centre is X m right of the screen centre and Z m away; its heading (yaw)
// is 0 when side-on and + when the bow turns away from the camera. main.js steers yaw and Z.
// Two stroke cycles: the far (port) side rows on its own; the near (starboard) side takes one stroke per call to
// stroke() and otherwise waits at frontstops, blades squared just above the water.
// Everything is projected each frame through P(); scratch values live at module scope (no per-frame allocation).
import { cam, pxPerM } from './camera.js';

// The whole boat (hull, oars, crew, splashes) is drawn at this scale about its centre, so it fits the frame.
export const BOAT_SCALE = 0.7;
const SC = BOAT_SCALE;

let AX0 = 1, AX1 = 0;                              // bow direction in (X, Z): right (and away when yaw > 0)
let SB0 = 0, SB1 = -1;                             // starboard: towards the camera
function setAxes(yaw) { AX0 = Math.cos(yaw); AX1 = Math.sin(yaw); SB0 = AX1; SB1 = -AX0; }
const HALF_L = 8.8, GUN_H = 0.24;
const INBOARD = 1.12, OUTBOARD = 2.62, PIN_V = 0.84, PIN_H = 0.36;
const DRIVE = 0.36, PHI_C = (52 * Math.PI) / 180, PHI_F = (-38 * Math.PI) / 180;
const U_COX = -7.25, TAU = Math.PI * 2;
const N_HULL = 49;
const THIGH = 0.5, SHIN = 0.5, UPPER = 0.34, FORE = 0.34, TORSO = 0.56;

// colours: skin [shadow, light], hair
const SKINS = [['#c98f6b', '#efc3a1'], ['#b98160', '#e5b493'], ['#94624a', '#c99272'], ['#6b4532', '#9a6a50'],
  ['#c88c66', '#f0c09c'], ['#ad7656', '#dcaa86'], ['#d29a78', '#f6cdb0'], ['#7d5440', '#ab7a5e']];
const HAIRS = ['#c99a55', '#3b2a1c', '#7a5230', '#161212', '#b97f44', '#2e2117', '#a07040', '#1c1612'];
// Unisuits: [shadow, light] and the far leg's [darker, shadow] (pre-made: no allocation per frame).
const kitOf = (shadow, light, dark) => ({ c: [shadow, light], shade: [dark, shadow] });
const CAM_BLUE = kitOf('#3c7199', '#79aed3', '#28506c');   // Cambridge, the far side
const PINK = kitOf('#c23d7c', '#f28dbd', '#86264f');       // Cambridge, the near side: the rowers YOU control
const OX_BLUE = kitOf('#1f3a78', '#4467ad', '#13254f');    // Oxford dark blue (lifted a little to show on the water)
export const CREWS = {
  cambridge: { near: PINK, far: CAM_BLUE, stripe: '#6fa8cf' },
  oxford: { near: OX_BLUE, far: OX_BLUE, stripe: '#2c4f9a' },
};
const LIGHT_X = -0.6, LIGHT_Y = -0.8;          // light from the upper left of the screen

const ease = (x) => { x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); };

const SEATS = [];
for (let i = 1; i <= 8; i++) {
  SEATS.push({ i, u: -5.0 + (8 - i) * 1.3, side: i % 2 === 0 ? -1 : 1, skin: SKINS[i - 1], hair: HAIRS[i - 1], cap: i === 2 || i === 5 || i === 7 });
}
// Draw order, far to near: bow first when the bow is turned away (yaw > 0), stern first when it points at us.
const PORT_BOW = SEATS.filter((s) => s.side < 0).sort((a, b) => b.u - a.u);
const STBD_BOW = SEATS.filter((s) => s.side > 0).sort((a, b) => b.u - a.u);
const PEOPLE_BOW = [...SEATS].sort((a, b) => b.u - a.u);
const PORT_STERN = [...PORT_BOW].reverse(), STBD_STERN = [...STBD_BOW].reverse(), PEOPLE_STERN = [...PEOPLE_BOW].reverse();
const WAIT = 0.93;                 // near side waits here between strokes: end of the recovery, blades just clear
const NEAR_MIN_SPEED = 0.55;       // strokes/s the near side moves at, at least (a drive never looks sluggish)
const phaseOf = (seat) => (seat.side > 0 ? B.phaseNear : B.phaseFar);

// ---------- projection ----------
let B = null, PX = 0, PY = 0, PZ = 1;
function P(u, v, h) {
  const X = B.X + SC * (u * AX0 + v * SB0), Z = B.Z + SC * (u * AX1 + v * SB1);
  PZ = Z; PX = B.cx + (cam.F * X) / Z; PY = cam.HOR + (cam.F * (cam.CAM_H - SC * (h + B.bob))) / Z;
}
const px = (m) => (m * SC * cam.F) / PZ;      // boat metres -> px at the last projected point

// ---------- stroke kinematics ----------
let PHI = 0, BH = 0, FEATHER = false;
function oarAngles(p) {
  if (p < DRIVE) { const k = ease(p / DRIVE); PHI = PHI_C + (PHI_F - PHI_C) * k; BH = -0.10; FEATHER = false; return; }
  const k = (p - DRIVE) / (1 - DRIVE);
  PHI = PHI_F + (PHI_C - PHI_F) * ease(k);
  BH = k < 0.93 ? 0.30 * Math.pow(Math.sin(Math.min(1, k * 1.08) * Math.PI), 0.7) : (-0.10 * (k - 0.93)) / 0.07;
  FEATHER = k > 0.08 && k < 0.85;
}
const slide = (p) => (p < DRIVE ? ease(p / DRIVE) : 1 - ease((p - DRIVE) / (1 - DRIVE)));

const OG = { pu: 0, pv: 0, hu: 0, hv: 0, hh: 0, bu: 0, bv: 0, bh: 0, du: 0, dv: 0, feather: false };
function oarGeometry(seat, p) {
  oarAngles(p);
  const side = seat.side;
  const du = Math.sin(PHI), dv = Math.cos(PHI) * side;
  OG.pu = seat.u; OG.pv = side * PIN_V;
  OG.bu = OG.pu + du * (OUTBOARD + 0.2); OG.bv = OG.pv + dv * (OUTBOARD + 0.2); OG.bh = BH;
  OG.hh = PIN_H + ((PIN_H - BH) * INBOARD) / (OUTBOARD + 0.2);
  OG.hu = OG.pu - du * INBOARD; OG.hv = OG.pv - dv * INBOARD;
  OG.du = du; OG.dv = dv; OG.feather = FEATHER;
}
const halfBeam = (u) => { const k = Math.max(0, 1 - (u / HALF_L) ** 2); return 0.29 * Math.pow(k, 0.55); };

// ---------- drawing helpers ----------
// Tapered capsule from a to b (radii ra, rb in px).
function capsule(ctx, ax, ay, bx, by, ra, rb) {
  const dx = bx - ax, dy = by - ay;
  const ang = Math.atan2(dx, -dy);              // angle of the side normal n = (-dy, dx)
  ctx.beginPath();
  ctx.arc(ax, ay, ra, ang, ang + Math.PI);
  ctx.arc(bx, by, rb, ang + Math.PI, ang + TAU);
  ctx.closePath(); ctx.fill();
}
// Shaded limb: shadow colour full width, then a narrower light core shifted towards the light (up).
function limb(ctx, ax, ay, bx, by, wa, wb, cols) {
  const ra = wa / 2, rb = wb / 2;
  ctx.fillStyle = cols[0];
  capsule(ctx, ax, ay, bx, by, ra, rb);
  const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
  let nx = -dy / L, ny = dx / L;
  if (nx * LIGHT_X + ny * LIGHT_Y < 0) { nx = -nx; ny = -ny; }   // side facing the light (upper left)
  ctx.fillStyle = cols[1];
  capsule(ctx, ax + nx * ra * 0.28, ay + ny * ra * 0.28, bx + nx * rb * 0.28, by + ny * rb * 0.28, ra * 0.62, rb * 0.62);
}
// Two-bone IK in the boat's (u, h) plane: knee/elbow that bends upward (sign +1) or downward (-1).
let KU = 0, KH = 0;
function ik2(au, ah, bu, bh, l1, l2, sign) {
  const du = bu - au, dh = bh - ah, d = Math.hypot(du, dh) || 1e-6;
  if (d >= l1 + l2) { KU = au + (du * l1) / (l1 + l2); KH = ah + (dh * l1) / (l1 + l2); return; }
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const hgt = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const mu = au + (du * a) / d, mh = ah + (dh * a) / d;
  let pu = -dh / d, ph = du / d;
  if (ph * sign < 0) { pu = -pu; ph = -ph; }
  KU = mu + pu * hgt; KH = mh + ph * hgt;
}

// ---------- the boat object ----------
export function createEight({ Z, X = 0, crew = CREWS.cambridge, tagU = 0 }) {
  const sheerN = new Float32Array(N_HULL * 2), sheerF = new Float32Array(N_HULL * 2);
  const midN = new Float32Array(N_HULL * 2), waterN = new Float32Array(N_HULL * 2), waterF = new Float32Array(N_HULL * 2);
  const refl = new Float32Array(N_HULL * 2);
  const puddles = new Float32Array(48 * 5); let pudNext = 0;    // x, y, s, age, alive
  const wakes = new Float32Array(30 * 6); let wakeNext = 0;     // x, y, s, age, side, alive
  const drops = new Float32Array(96 * 6); let dropNext = 0;     // x, y, vx, vy, age, alive
  let wakeTimer = 0;

  function catchSplash(side, n) {
    for (const seat of SEATS) {
      if (seat.side !== side) continue;
      oarGeometry(seat, 0.02);
      P(OG.bu, OG.bv, 0);
      const s = (SC * cam.F) / PZ;
      for (let k = 0; k < n; k++) {
        const o = dropNext * 6; dropNext = (dropNext + 1) % 96;
        drops[o] = PX + (Math.random() - 0.5) * 0.3 * s; drops[o + 1] = PY;
        drops[o + 2] = (Math.random() - 0.3) * 0.8 * s; drops[o + 3] = -(1.2 + Math.random() * 1.3) * s;
        drops[o + 4] = 0; drops[o + 5] = 1;
      }
    }
  }
  function releasePuddles(side) {
    for (const seat of SEATS) {
      if (seat.side !== side) continue;
      oarGeometry(seat, DRIVE - 1e-4);
      const k = PIN_H / (PIN_H - OG.bh);
      P(OG.pu + (OG.bu - OG.pu) * k, OG.pv + (OG.bv - OG.pv) * k, 0);
      const o = pudNext * 5; pudNext = (pudNext + 1) % 48;
      puddles[o] = PX; puddles[o + 1] = PY; puddles[o + 2] = (SC * cam.F) / PZ; puddles[o + 3] = 0; puddles[o + 4] = 1;
    }
  }

  const boat = {
    Z, X, cx: 0, yaw: 0, crew, tagX: 0, tagY: 0, phaseNear: WAIT, phaseFar: WAIT, bob: 0, t: 0,
    speedK: 1,           // 0 = still in the water (no wake or bow wave), 1 = cruising
    nearAuto: true,      // before the race: the near side rows in time with the far side
    nearRate: 0.5,       // your stroke rate (strokes/s), sets how fast the near oars move
    pending: 0,          // a stroke asked for that has not reached the catch yet
    stroke() { boat.pending = 1; },
    // Splash along one side (+1 near, -1 far) when the blades hit the bank or the buoys.
    bump(side) { B = boat; setAxes(boat.yaw); catchSplash(side, 7); },
    update(dt, farRate, vWaterPx) {
      // farRate in strokes/s; vWaterPx = screen speed of still water at the boat's distance (px/s, backward)
      boat.t += dt;
      B = boat; setAxes(boat.yaw);
      const prevF = boat.phaseFar, prevN = boat.phaseNear;
      boat.phaseFar = (boat.phaseFar + farRate * dt) % 1;
      if (boat.nearAuto) {
        boat.phaseNear = boat.phaseFar; boat.pending = 0;
      } else if (boat.phaseNear >= WAIT && boat.phaseNear < WAIT + 1e-6 && !boat.pending) {
        // waiting at frontstops for your next stroke
      } else {
        const speed = Math.max(NEAR_MIN_SPEED, boat.nearRate) * (boat.pending ? 1.35 : 1);
        let p = boat.phaseNear + speed * dt;
        if (p >= 1) { p -= 1; boat.pending = 0; }
        else if (!boat.pending && boat.phaseNear < WAIT && p >= WAIT) p = WAIT;
        boat.phaseNear = p;
      }
      boat.bob = 0.012 * Math.sin(boat.phaseFar * TAU + 0.6);
      const s0 = SC * pxPerM(boat.Z);
      // catch: blades go in -> splash droplets; release: blades leave the water -> puddles that stay put
      if (boat.phaseFar < prevF) catchSplash(-1, 4);
      if (boat.phaseNear < prevN) catchSplash(1, 4);
      if (prevF < DRIVE && boat.phaseFar >= DRIVE) releasePuddles(-1);
      if (prevN < DRIVE && boat.phaseNear >= DRIVE) releasePuddles(1);
      for (let o = 0; o < puddles.length; o += 5) {
        if (!puddles[o + 4]) continue;
        puddles[o + 3] += dt;
        puddles[o] -= vWaterPx * (puddles[o + 2] / s0) * dt;
        if (puddles[o + 3] > 5) puddles[o + 4] = 0;
      }
      for (let o = 0; o < drops.length; o += 6) {
        if (!drops[o + 5]) continue;
        drops[o + 4] += dt;
        drops[o] += (drops[o + 2] - vWaterPx) * dt; drops[o + 1] += drops[o + 3] * dt; drops[o + 3] += 9.8 * s0 * dt;
        if (drops[o + 4] > 0.45) drops[o + 5] = 0;
      }
      wakeTimer += dt;
      if (wakeTimer > 0.18 / Math.max(0.05, boat.speedK) && boat.speedK > 0.1) {
        wakeTimer = 0;
        for (let side = -1; side <= 1; side += 2) {
          P(-HALF_L - 0.2, side * 0.12, 0);
          const o = wakeNext * 6; wakeNext = (wakeNext + 1) % 30;
          wakes[o] = PX; wakes[o + 1] = PY; wakes[o + 2] = (SC * cam.F) / PZ; wakes[o + 3] = 0; wakes[o + 4] = side; wakes[o + 5] = 1;
        }
      }
      for (let o = 0; o < wakes.length; o += 6) {
        if (!wakes[o + 5]) continue;
        wakes[o + 3] += dt;
        wakes[o] -= vWaterPx * (wakes[o + 2] / s0) * dt;
        if (wakes[o + 3] > 2.6) wakes[o + 5] = 0;
      }
    },
    draw(ctx) {
      B = boat; setAxes(boat.yaw);
      drawWater(ctx, puddles, wakes, refl, waterN, waterF);
      drawEight(ctx, sheerN, sheerF, midN, waterN);
      P(tagU, 0.3, 1.45); boat.tagX = PX; boat.tagY = PY;   // above the crew, for main.js's tag
      // splash droplets on top
      ctx.fillStyle = '#eef7ff';
      for (let o = 0; o < drops.length; o += 6) {
        if (!drops[o + 5]) continue;
        ctx.globalAlpha = 0.85 * (1 - drops[o + 4] / 0.45);
        ctx.beginPath(); ctx.arc(drops[o], drops[o + 1], Math.max(0.8, 0.018 * SC * pxPerM(boat.Z)), 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  };
  return boat;
}

function outline(arr, vk, h) {
  for (let i = 0; i < N_HULL; i++) {
    const u = -HALF_L + (i * 2 * HALF_L) / (N_HULL - 1);
    P(u, vk * halfBeam(u), h);
    arr[2 * i] = PX; arr[2 * i + 1] = PY;
  }
}
function band(ctx, a, b) {
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  for (let i = 1; i < N_HULL; i++) ctx.lineTo(a[2 * i], a[2 * i + 1]);
  for (let i = N_HULL - 1; i >= 0; i--) ctx.lineTo(b[2 * i], b[2 * i + 1]);
  ctx.closePath();
}
function polyline(ctx, a, i0, i1) {
  ctx.beginPath(); ctx.moveTo(a[2 * i0], a[2 * i0 + 1]);
  for (let i = i0 + 1; i <= i1; i++) ctx.lineTo(a[2 * i], a[2 * i + 1]);
}

function drawWater(ctx, puddles, wakes, refl, waterN, waterF) {
  ctx.lineCap = 'round';
  // puddles left by the blades
  ctx.strokeStyle = '#e6f2fa';
  for (let o = 0; o < puddles.length; o += 5) {
    if (!puddles[o + 4]) continue;
    const age = puddles[o + 3], a = 0.6 - age * 0.12;
    if (a <= 0) continue;
    const s = puddles[o + 2], r = (0.16 + age * 0.08) * s;
    ctx.globalAlpha = a; ctx.lineWidth = Math.max(0.8, 0.025 * s);
    ctx.beginPath(); ctx.ellipse(puddles[o], puddles[o + 1], r, r * 0.22, 0, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(puddles[o], puddles[o + 1], r * 0.55, r * 0.12, 0, 0, TAU); ctx.stroke();
  }
  // wake streaks fanning out behind the stern
  for (let o = 0; o < wakes.length; o += 6) {
    if (!wakes[o + 5]) continue;
    const age = wakes[o + 3], k = age / 2.6, s = wakes[o + 2], side = wakes[o + 4];
    ctx.globalAlpha = 0.35 * (1 - k); ctx.lineWidth = Math.max(1, 0.04 * s);
    const y = wakes[o + 1] - side * age * 0.06 * s;
    ctx.beginPath(); ctx.moveTo(wakes[o], y); ctx.lineTo(wakes[o] - 0.6 * s, y - side * 0.015 * s); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // shadow under the hull and a soft reflection of the white topsides
  outline(waterN, 0.9, 0); outline(waterF, -0.9, 0);
  ctx.fillStyle = 'rgba(8,16,18,0.45)';
  band(ctx, waterN, waterF); ctx.fill();
  for (let i = 0; i < N_HULL; i++) {
    const u = -HALF_L + (i * 2 * HALF_L) / (N_HULL - 1);
    P(u, halfBeam(u), -GUN_H * 0.95); refl[2 * i] = PX; refl[2 * i + 1] = PY;
  }
  ctx.globalAlpha = 0.25; ctx.fillStyle = '#dfe3e2';
  band(ctx, waterN, refl); ctx.fill();
  ctx.globalAlpha = 1;
  // bow wave (only when moving)
  ctx.strokeStyle = 'rgba(240,248,255,0.75)'; ctx.globalAlpha = Math.min(1, B.speedK * 1.5);
  for (let side = -1; side <= 1; side += 2) {
    P(HALF_L, 0, 0); const x0 = PX, y0 = PY; const lw = Math.max(1, px(0.035));
    P(HALF_L - 1.4, side * 0.4, 0);
    ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(PX, PY + Math.sin(B.t * 8)); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawOar(ctx, seat, p) {
  oarGeometry(seat, p);
  const side = seat.side, b = halfBeam(OG.pu);
  // wing rigger: two struts and a top stay, aluminium
  ctx.strokeStyle = '#9aa1a8'; ctx.lineCap = 'round';
  P(OG.pu, OG.pv, PIN_H); const pinX = PX, pinY = PY; ctx.lineWidth = Math.max(1, px(0.025));
  P(OG.pu - 0.35, side * b, GUN_H); ctx.beginPath(); ctx.moveTo(PX, PY); ctx.lineTo(pinX, pinY);
  P(OG.pu + 0.5, side * b, GUN_H); ctx.moveTo(PX, PY); ctx.lineTo(pinX, pinY);
  P(OG.pu + 0.1, side * b, GUN_H + 0.12); ctx.moveTo(PX, PY); ctx.lineTo(pinX, pinY); ctx.stroke();
  // shaft: handle grip (dark), white shaft, black sleeve + collar at the pin
  const du = OG.du, dv = OG.dv;
  let tipU = OG.bu - du * 0.25, tipV = OG.bv - dv * 0.25, tipH = OG.bh;
  let inWater = false;
  if (OG.bh < 0) {                                         // buried: shaft ends at the water surface
    const k = PIN_H / (PIN_H - OG.bh);
    tipU = OG.pu + (OG.bu - OG.pu) * k; tipV = OG.pv + (OG.bv - OG.pv) * k; tipH = 0; inWater = true;
  }
  P(OG.hu, OG.hv, OG.hh); const hx = PX, hy = PY; const wS = Math.max(1, px(0.04));
  P(tipU, tipV, tipH); const tx = PX, ty = PY;
  ctx.lineCap = 'butt';
  ctx.strokeStyle = '#7d8388'; ctx.lineWidth = wS * 1.15;
  ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tx, ty); ctx.stroke();
  ctx.strokeStyle = '#f2f3f1'; ctx.lineWidth = wS * 0.7;
  ctx.beginPath(); ctx.moveTo(hx, hy - wS * 0.12); ctx.lineTo(tx, ty - wS * 0.12); ctx.stroke();
  // grip
  P(OG.hu + du * 0.3, OG.hv + dv * 0.3, OG.hh - (OG.hh - PIN_H) * 0.3 / INBOARD);
  ctx.strokeStyle = '#2b2b2b'; ctx.lineWidth = wS * 1.25;
  ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(PX, PY); ctx.stroke();
  // sleeve
  const c0 = -0.12, c1 = 0.18;
  P(OG.pu + du * c0, OG.pv + dv * c0, PIN_H); const s0x = PX, s0y = PY;
  P(OG.pu + du * c1, OG.pv + dv * c1, PIN_H - 0.01);
  ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = wS * 1.5;
  ctx.beginPath(); ctx.moveTo(s0x, s0y); ctx.lineTo(PX, PY); ctx.stroke();
  ctx.lineCap = 'round';

  if (inWater) {
    // white water where the shaft enters
    P(tipU, tipV, 0); const s = (SC * cam.F) / PZ;
    ctx.fillStyle = 'rgba(238,248,255,0.85)';
    ctx.beginPath(); ctx.ellipse(PX, PY, 0.3 * s, 0.06 * s, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(30,60,64,0.6)';
    ctx.beginPath(); ctx.ellipse(PX + 0.05 * s, PY + 0.01 * s, 0.14 * s, 0.025 * s, 0, 0, TAU); ctx.fill();
    return;
  }
  // hatchet blade: 0.5 m long, asymmetric, square (vertical) or feathered (flat)
  const r0u = OG.bu - du * 0.25, r0v = OG.bv - dv * 0.25, r1u = OG.bu + du * 0.25, r1v = OG.bv + dv * 0.25, h = OG.bh;
  ctx.fillStyle = '#7fb6d8';
  ctx.beginPath();
  if (OG.feather) {
    const ou = -dv * side, ov = du * side;           // across the blade, flat on the water
    P(r0u - ou * 0.03, r0v - ov * 0.03, h); ctx.moveTo(PX, PY);
    P(r1u - ou * 0.13, r1v - ov * 0.13, h); ctx.lineTo(PX, PY);
    P(r1u + ou * 0.11, r1v + ov * 0.11, h); ctx.lineTo(PX, PY);
    P(r0u + ou * 0.05, r0v + ov * 0.05, h); ctx.lineTo(PX, PY);
  } else {
    P(r0u, r0v, h + 0.04); ctx.moveTo(PX, PY);
    P(r1u, r1v, h + 0.13); ctx.lineTo(PX, PY);
    P(r1u, r1v, h - 0.11); ctx.lineTo(PX, PY);
    P(r0u, r0v, h - 0.03); ctx.lineTo(PX, PY);
  }
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(20,50,70,0.55)'; ctx.lineWidth = 1; ctx.stroke();
  // drips from a lifted blade
  if (h > 0.05 && h < 0.32) {
    P(OG.bu, OG.bv, h); const bx = PX, by = PY, r = Math.max(0.8, px(0.015));
    P(OG.bu, OG.bv, 0); const wy = PY;
    ctx.fillStyle = 'rgba(230,245,255,0.75)';
    for (let k = 0; k < 3; k++) {
      const f = (B.t * 3.3 + k * 0.33 + seat.i * 0.17) % 1;
      ctx.beginPath(); ctx.arc(bx + (k - 1) * 2, by + (wy - by) * f, r, 0, TAU); ctx.fill();
    }
  }
}

function drawRower(ctx, seat, p) {
  const sl = slide(p), skin = seat.skin;
  const set = seat.side > 0 ? B.crew.near : B.crew.far, kit = set.c;
  const lean = ((24 * Math.PI) / 180) * (1 - sl) - ((20 * Math.PI) / 180) * sl;
  const ankleU = seat.u - 0.22, ankleH = 0.16;
  const hipU = seat.u + 0.15 + 0.62 * sl, hipH = 0.30;
  const shU = hipU - TORSO * Math.sin(lean), shH = hipH + TORSO * Math.cos(lean);
  const neckU = shU - 0.08 * Math.sin(lean), neckH = shH + 0.08 * Math.cos(lean);
  const headU = shU - 0.24 * Math.sin(lean - 0.12), headH = shH + 0.24 * Math.cos(lean - 0.12);
  oarGeometry(seat, p);
  const hu = OG.hu, hv = OG.hv, hh = OG.hh;
  ik2(hipU, hipH, ankleU, ankleH, THIGH, SHIN, 1);
  const kneeU = KU, kneeH = KH;

  // legs: far (port) leg, then near leg; unisuit covers the upper thigh
  for (let leg = -1; leg <= 1; leg += 2) {
    const v = leg * 0.1;
    P(hipU, v, hipH); const hx = PX, hy = PY; const wT = px(0.17);
    P(kneeU, v, kneeH); const kx = PX, ky = PY; const wK = px(0.11);
    P(ankleU, v, ankleH); const ax = PX, ay = PY; const wA = px(0.07);
    const cols = leg < 0 ? [skin[0], skin[0]] : skin;
    limb(ctx, kx, ky, ax, ay, wK, wA, cols);                                   // shin
    limb(ctx, hx, hy, kx, ky, wT, wK, cols);                                   // thigh
    limb(ctx, hx, hy, hx + (kx - hx) * 0.6, hy + (ky - hy) * 0.6, wT * 1.04, wT * 0.86, leg < 0 ? set.shade : kit);
    // sock and shoe at the foot stretcher
    ctx.fillStyle = '#f4f4f2'; capsule(ctx, ax + (kx - ax) * 0.12, ay + (ky - ay) * 0.12, ax, ay, wA * 0.55, wA * 0.55);
    P(ankleU - 0.16, v, ankleH - 0.06);
    ctx.fillStyle = '#2b2d33'; capsule(ctx, ax, ay, PX, PY, wA * 0.6, wA * 0.45);
  }

  // far arm (port shoulder), torso, head, near arm
  for (let pass = 0; pass < 2; pass++) {
    const sv = pass === 0 ? -0.2 : 0.2;
    if (pass === 1) {
      // torso: unisuit, slightly wider at the chest
      P(hipU, 0, hipH); const hx = PX, hy = PY; const wH = px(0.27);
      P(shU, 0, shH); const sx = PX, sy = PY; const wS = px(0.31);
      limb(ctx, hx, hy, sx, sy, wH, wS, kit);
      // chest: a second, shorter mass high on the front of the torso (towards the stern)
      P(hipU - 0.06, 0, hipH + 0.22); const c0x = PX, c0y = PY;
      P(shU - 0.07 * Math.cos(lean), 0, shH - 0.05); const c1x = PX, c1y = PY;
      limb(ctx, c0x, c0y, c1x, c1y, px(0.2), px(0.24), kit);
      // white side panel
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = Math.max(1, px(0.03));
      ctx.beginPath(); ctx.moveTo(hx + (sx - hx) * 0.15, hy + (sy - hy) * 0.15); ctx.lineTo(hx + (sx - hx) * 0.85, hy + (sy - hy) * 0.85); ctx.stroke();
      // neck and head
      P(neckU, 0, neckH); const nx = PX, ny = PY;
      P(headU, 0, headH); const cx = PX, cy = PY; const r = px(0.11);
      limb(ctx, sx, sy, nx, ny, px(0.12), px(0.11), skin);
      drawHead(ctx, seat, cx, cy, r, headU, headH);
    }
    // arm: shoulder -> elbow -> hand at the handle (elbows bend down and out)
    const hand = sv * 0.25;
    P(shU, sv, shH - 0.03); const ax = PX, ay = PY;
    ik2(shU, shH - 0.03, hu + 0.02, hh, UPPER, FORE, -1);
    P(KU, sv * 1.25, KH); const ex = PX, ey = PY;
    P(hu, hv + hand, hh); const wx = PX, wy = PY;
    const cols = pass === 0 ? [skin[0], skin[0]] : skin;
    limb(ctx, ax, ay, ex, ey, px(0.10), px(0.08), cols);
    limb(ctx, ex, ey, wx, wy, px(0.08), px(0.06), cols);
    ctx.fillStyle = skin[pass]; ctx.beginPath(); ctx.arc(wx, wy, Math.max(1, px(0.045)), 0, TAU); ctx.fill();
    if (pass === 0) {
      // sleeve of the unisuit over the far shoulder
      ctx.fillStyle = kit[0]; ctx.beginPath(); ctx.arc(ax, ay, px(0.07), 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = kit[1]; ctx.beginPath(); ctx.arc(ax, ay, px(0.07), 0, TAU); ctx.fill();
    }
  }
}

function drawHead(ctx, seat, cx, cy, r, headU, headH) {
  // facing direction on screen: towards the stern
  P(headU - 0.3, 0, headH);
  let fx = PX - cx, fy = PY - cy; const n = Math.hypot(fx, fy) || 1; fx /= n; fy /= n;
  const skin = seat.skin;
  ctx.fillStyle = skin[0]; ctx.beginPath(); ctx.ellipse(cx, cy, r * 0.95, r * 1.12, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = skin[1]; ctx.beginPath(); ctx.ellipse(cx + fx * r * 0.18, cy - r * 0.1, r * 0.72, r * 0.9, 0, 0, TAU); ctx.fill();
  // hair or cap on the back and top of the head
  if (seat.cap) {
    ctx.fillStyle = '#f2f2f0';
    ctx.beginPath(); ctx.ellipse(cx - fx * r * 0.1, cy - r * 0.35, r * 1.0, r * 0.78, 0, Math.PI, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx + fx * r * 0.45, cy - r * 0.45); ctx.lineTo(cx + fx * r * 1.45, cy - r * 0.3); ctx.lineTo(cx + fx * r * 0.45, cy - r * 0.2); ctx.fill();
  } else {
    ctx.fillStyle = seat.hair;
    ctx.beginPath(); ctx.ellipse(cx - fx * r * 0.28, cy - r * 0.28, r * 0.9, r * 0.85, 0, Math.PI * 0.75, Math.PI * 2.05); ctx.fill();
  }
  // ear
  ctx.fillStyle = skin[0]; ctx.beginPath(); ctx.ellipse(cx - fx * r * 0.18, cy + r * 0.05, r * 0.16, r * 0.24, 0, 0, TAU); ctx.fill();
  // sports sunglasses
  ctx.fillStyle = '#121418';
  ctx.beginPath(); ctx.ellipse(cx + fx * r * 0.55, cy - r * 0.12, r * 0.48, r * 0.17, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#121418'; ctx.lineWidth = Math.max(0.8, r * 0.08);
  ctx.beginPath(); ctx.moveTo(cx + fx * r * 0.2, cy - r * 0.12); ctx.lineTo(cx - fx * r * 0.2, cy - r * 0.05); ctx.stroke();
}

function drawCox(ctx) {
  // sits low in the stern, facing the bow
  P(U_COX, 0, 0.14); const hx = PX, hy = PY;
  P(U_COX + 0.08, 0, 0.56); const sx = PX, sy = PY;
  limb(ctx, hx, hy, sx, sy, px(0.32), px(0.34), ['#2f3d4a', '#4a5d70']);    // cox jacket
  P(U_COX + 0.1, 0, 0.8); const cx = PX, cy = PY, r = px(0.11);
  ctx.fillStyle = '#b98160'; ctx.beginPath(); ctx.ellipse(cx, cy, r * 0.95, r * 1.1, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#1f2a36';                                                   // cap, peak towards the bow
  ctx.beginPath(); ctx.ellipse(cx - r * 0.1, cy - r * 0.35, r, r * 0.75, 0, Math.PI, TAU); ctx.fill();
  P(U_COX + 0.3, 0, 0.84);
  ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.45); ctx.lineTo(PX, PY - r * 0.2); ctx.lineTo(cx, cy - r * 0.15); ctx.fill();
  ctx.strokeStyle = '#d8d8d8'; ctx.lineWidth = Math.max(0.8, r * 0.1);           // headset mic
  ctx.beginPath(); ctx.moveTo(cx, cy + r * 0.1); ctx.lineTo(cx + (PX - cx) * 0.5, cy + r * 0.45); ctx.stroke();
}

function drawEight(ctx, sheerN, sheerF, midN, waterN) {
  const bowAway = B.yaw >= 0;
  for (const seat of bowAway ? PORT_BOW : PORT_STERN) drawOar(ctx, seat, phaseOf(seat));

  outline(sheerN, 1, GUN_H); outline(sheerF, -1, GUN_H);
  // carbon cockpit between the gunwales
  ctx.fillStyle = '#25282c';
  band(ctx, sheerN, sheerF); ctx.fill();
  // decks at the bow and stern, with a breakwater
  for (let d = 0; d < 2; d++) {
    const u0 = d === 0 ? -HALF_L : 5.3, u1 = d === 0 ? -7.7 : HALF_L;
    ctx.fillStyle = '#e9e8e3';
    ctx.beginPath();
    for (let i = 0; i <= 12; i++) { const u = u0 + ((u1 - u0) * i) / 12; P(u, halfBeam(u), GUN_H + 0.01); i ? ctx.lineTo(PX, PY) : ctx.moveTo(PX, PY); }
    for (let i = 12; i >= 0; i--) { const u = u0 + ((u1 - u0) * i) / 12; P(u, -halfBeam(u), GUN_H + 0.01); ctx.lineTo(PX, PY); }
    ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = '#c9c9c4'; ctx.lineWidth = Math.max(1, px(0.025));
  P(5.3, halfBeam(5.3), GUN_H + 0.01); ctx.beginPath(); ctx.moveTo(PX, PY);
  P(5.7, 0, GUN_H + 0.07); ctx.lineTo(PX, PY); P(5.3, -halfBeam(5.3), GUN_H + 0.01); ctx.lineTo(PX, PY); ctx.stroke();

  for (const seat of bowAway ? PEOPLE_BOW : PEOPLE_STERN) drawRower(ctx, seat, phaseOf(seat));
  drawCox(ctx);

  // near topsides: white hull, lighter upper band, shaded lower band, dark waterline
  for (let i = 0; i < N_HULL; i++) {
    const u = -HALF_L + (i * 2 * HALF_L) / (N_HULL - 1);
    P(u, halfBeam(u) * 0.98, GUN_H * 0.45); midN[2 * i] = PX; midN[2 * i + 1] = PY;
  }
  outline(waterN, 0.9, 0);
  ctx.fillStyle = '#b4b6b2'; band(ctx, midN, waterN); ctx.fill();
  ctx.fillStyle = '#eceeeb'; band(ctx, sheerN, midN); ctx.fill();
  // saxboard / gunwale line and a Cambridge-blue sheer stripe
  ctx.lineCap = 'butt';
  ctx.strokeStyle = '#3a3f44'; ctx.lineWidth = Math.max(1, px(0.02));
  polyline(ctx, sheerN, 0, N_HULL - 1); ctx.stroke();
  ctx.strokeStyle = B.crew.stripe; ctx.lineWidth = Math.max(1, px(0.025));
  ctx.beginPath();
  for (let i = 3; i < N_HULL - 3; i++) {
    const u = -HALF_L + (i * 2 * HALF_L) / (N_HULL - 1);
    P(u, halfBeam(u), GUN_H * 0.78);
    i === 3 ? ctx.moveTo(PX, PY) : ctx.lineTo(PX, PY);
  }
  ctx.stroke();
  // specular streak along the topsides
  ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = Math.max(1, px(0.012));
  ctx.beginPath();
  for (let i = 8; i < N_HULL - 12; i++) {
    const u = -HALF_L + (i * 2 * HALF_L) / (N_HULL - 1);
    P(u, halfBeam(u) * 0.99, GUN_H * 0.6);
    i === 8 ? ctx.moveTo(PX, PY) : ctx.lineTo(PX, PY);
  }
  ctx.stroke();
  ctx.strokeStyle = '#1d2226'; ctx.lineWidth = Math.max(1, px(0.015));
  polyline(ctx, waterN, 0, N_HULL - 1); ctx.stroke();
  ctx.lineCap = 'round';
  // bow ball
  P(HALF_L, 0, GUN_H + 0.04);
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(PX, PY, Math.max(1.5, px(0.045)), 0, TAU); ctx.fill();

  for (const seat of bowAway ? STBD_BOW : STBD_STERN) drawOar(ctx, seat, phaseOf(seat));
}
