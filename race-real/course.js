// Start and finish lines across the river, and the small course map (top right).
//
// A line is a rope with red and white floats lying on the water across the river, at world X metres from the
// camera (the camera travels with Cambridge's centre), from just below the frame to the far bank, with a flag
// post on the bank: green at the start, chequered at the finish. On a flat water plane seen by a level camera the
// rope is a straight line through the vanishing point, so it is drawn as one tapered quad plus a few floats.
// It is drawn in the world frame (main.js mirrors it with the rest of the world). Nothing here allocates per frame.
import { cam, Z_BANK, Z_NEAR_LIMIT, yAt } from './camera.js';

const ROPE_M = 0.05, FLOAT_M = 0.13, FLOAT_STEP_M = 1.4, POST_M = 3.2, FLAG_W_M = 1.3, FLAG_H_M = 0.85;
const TAU = Math.PI * 2;

export function drawCourseLine(ctx, X, finish, t) {
  const { F, HOR } = cam;
  const cx = cam.w / 2;
  const zNear = Math.max(3, (F * cam.CAM_H) / (cam.h - HOR) * 0.95);    // just below the frame
  const xN = cx + (F * X) / zNear, xF = cx + (F * X) / Z_BANK;
  const margin = (F * 2) / Z_BANK;
  if ((xN < -margin && xF < -margin) || (xN > cam.w + margin && xF > cam.w + margin)) return;
  const yN = yAt(zNear), yF = yAt(Z_BANK);
  const wN = (ROPE_M * F) / zNear, wF = (ROPE_M * F) / Z_BANK;
  // rope
  ctx.fillStyle = finish ? 'rgba(245,245,240,0.9)' : 'rgba(230,240,230,0.85)';
  ctx.beginPath();
  ctx.moveTo(xN - wN, yN); ctx.lineTo(xF - wF, yF); ctx.lineTo(xF + wF, yF); ctx.lineTo(xN + wN, yN);
  ctx.closePath(); ctx.fill();
  // floats, far to near, alternating red / white (finish) or green / white (start)
  let k = 0;
  for (let Z = Z_BANK - 0.6; Z > zNear; Z -= FLOAT_STEP_M * (Z / 12), k++) {
    const s = F / Z, x = cx + (F * X) / Z, y = yAt(Z) + Math.sin(t * 2.3 + Z * 1.7) * 0.015 * s;
    const r = FLOAT_M * s;
    ctx.fillStyle = k & 1 ? '#f4f4ee' : finish ? '#e0402f' : '#3fae5a';
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.75, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.3, y - r * 0.3, r * 0.3, r * 0.2, 0, 0, TAU); ctx.fill();
  }
  drawFlag(ctx, cx + (F * X) / (Z_BANK + 0.4), yAt(Z_BANK + 0.4), F / (Z_BANK + 0.4), finish, finish ? t + 1.7 : t);
}

// ---------- the flag on its post ----------
// A painted pole with a gilt ball on top and a cloth flag flying from it: the cloth is drawn as FLAG_N vertical
// strips; a travelling wave lifts and drops its edges more towards the fly end (which also droops a little) and
// shades each strip by the wave's slope, so the folds catch the light. Shades are precomputed (no per-frame strings).
const FLAG_N = 24, LEVELS = 32;
function shades(r, g, b) {
  const out = [];
  for (let i = 0; i < LEVELS; i++) {
    const k = 0.58 + (0.6 * i) / (LEVELS - 1);
    out.push(`rgb(${Math.min(255, Math.round(r * k))},${Math.min(255, Math.round(g * k))},${Math.min(255, Math.round(b * k))})`);
  }
  return out;
}
const GREEN = shades(54, 128, 78), WHITE = shades(238, 238, 232), BLACK = shades(46, 46, 50);
const FX = new Float32Array(FLAG_N + 1), FT = new Float32Array(FLAG_N + 1), FB = new Float32Array(FLAG_N + 1);
const FL = new Uint8Array(FLAG_N);

function drawFlag(ctx, px, py, s, finish, t) {
  const top = py - POST_M * s, fw = FLAG_W_M * s, fh = FLAG_H_M * s, pw = Math.max(1.5, 0.08 * s);
  // pole: lit on the left, in shade on the right, a gilt ball on top
  ctx.fillStyle = '#e4e4dc'; ctx.fillRect(px - pw / 2, top, pw, POST_M * s);
  ctx.fillStyle = '#9c9c94'; ctx.fillRect(px + pw * 0.1, top, pw * 0.4, POST_M * s);
  ctx.fillStyle = '#b8963e';
  ctx.beginPath(); ctx.arc(px, top - pw * 0.6, pw * 0.9, 0, TAU); ctx.fill();
  ctx.fillStyle = '#f1dc96';
  ctx.beginPath(); ctx.arc(px - pw * 0.3, top - pw * 0.9, pw * 0.35, 0, TAU); ctx.fill();
  // cloth: edges and shade of each strip
  const gust = 0.8 + 0.2 * Math.sin(t * 0.7), amp = 0.075 * fh * gust;
  for (let i = 0; i <= FLAG_N; i++) {
    const u = i / FLAG_N, ph = u * 8.2 - t * 5.2, wv = Math.sin(ph) * u;
    FX[i] = px + pw * 0.4 + fw * u * (0.95 - 0.04 * gust) + 0.025 * fw * Math.cos(ph) * u;
    FT[i] = top + 0.12 * fh * u * u + amp * wv;
    FB[i] = top + fh + 0.05 * fh * u * u + amp * Math.sin(ph - 0.5) * u;
    if (i < FLAG_N) {
      const c = Math.cos((i + 0.5) / FLAG_N * 8.2 - t * 5.2) * Math.min(1, 0.35 + u * 1.6);
      FL[i] = Math.max(0, Math.min(LEVELS - 1, Math.round((0.62 + 0.36 * c) * (LEVELS - 1) - (i < 2 ? 3 : 0))));
    }
  }
  const rows = finish ? 3 : 1, cols = 4;
  for (let i = 0; i < FLAG_N; i++) {
    const x0 = FX[i], x1 = FX[i + 1] + 0.6, lv = FL[i];
    const col = Math.floor(((i + 0.5) / FLAG_N) * cols);
    for (let j = 0; j < rows; j++) {
      const a = j / rows, b = (j + 1) / rows;
      const t0 = FT[i] + (FB[i] - FT[i]) * a, t1 = FT[i + 1] + (FB[i + 1] - FT[i + 1]) * a;
      const b0 = FT[i] + (FB[i] - FT[i]) * b + (j < rows - 1 ? 0.6 : 0), b1 = FT[i + 1] + (FB[i + 1] - FT[i + 1]) * b + (j < rows - 1 ? 0.6 : 0);
      ctx.fillStyle = finish ? ((col + j) & 1 ? BLACK : WHITE)[lv] : GREEN[lv];
      ctx.beginPath(); ctx.moveTo(x0, t0); ctx.lineTo(x1, t1); ctx.lineTo(x1, b1); ctx.lineTo(x0, b0); ctx.closePath(); ctx.fill();
    }
  }
}

// ---------- your line: a faint grey dotted line on the water ----------
// Along the course at distance Z from the camera (your starting line, the one you are scored against). The dots are
// fixed in the water, so they stream past with it (same flat travelling scroll as everything else); waterM = metres
// of water travelled so far (scenery.waterM). Drawn in the world frame, before the boats.
const AIM_STEP_M = 0.8, AIM_DOT_M = 0.13;
export function drawAimLine(ctx, Z, waterM) {
  const { F } = cam, cx = cam.w / 2;
  const s = F / Z, y = yAt(Z), r = AIM_DOT_M * s;
  const halfM = (cam.w / 2 + 2 * r) / s;                      // visible half-width in metres at this distance
  let X = -halfM - ((((-halfM + waterM) % AIM_STEP_M) + AIM_STEP_M) % AIM_STEP_M);
  ctx.fillStyle = 'rgba(222,226,228,0.55)';
  for (; X < halfM; X += AIM_STEP_M) {
    ctx.beginPath(); ctx.ellipse(cx + X * s, y, r, r * 0.35, 0, 0, TAU); ctx.fill();
  }
}

// ---------- the course map ----------
// Course along x (start -> finish, pointing the way the boats go on screen), river across: the far bank at the top,
// the camera's bank at the bottom. Pink dot = Cambridge (you), dark blue = Oxford.
// With `path` (the finish screen): your path as pink dots and your starting line as a faint dashed line.
// path = { m: Float32Array (course metres), z: Float32Array (distance from the camera), n, idealZ }
const PAD = 22;
const DASH = [6, 5], NO_DASH = [];
export function drawMap(ctx, x0, y0, mapW, mapH, fwdSign, courseM, camM, oxM, camZ, oxZ, path = null) {
  // a printed chart, as in the paper: cream, a thin ink frame, muted river and banks
  ctx.fillStyle = 'rgba(245,241,230,0.95)'; ctx.fillRect(x0, y0, mapW, mapH);
  ctx.strokeStyle = '#141414'; ctx.lineWidth = 1; ctx.strokeRect(x0 + 0.5, y0 + 0.5, mapW - 1, mapH - 1);
  // river
  const rx = x0 + 10, ry = y0 + 17, rw = mapW - 20, rh = mapH - 42;
  ctx.fillStyle = '#b3c9d1'; ctx.fillRect(rx, ry, rw, rh);
  ctx.fillStyle = '#7d8f6a'; ctx.fillRect(rx, ry - 3, rw, 3); ctx.fillRect(rx, ry + rh, rw, 3);
  const mx = (m) => {
    const k = (m + PAD) / (courseM + 2 * PAD);
    return fwdSign > 0 ? rx + k * rw : rx + rw - k * rw;
  };
  const my = (Z) => ry + rh * (1 - Math.max(0, Math.min(1, (Z - Z_NEAR_LIMIT) / (Z_BANK - Z_NEAR_LIMIT))));
  // start and finish
  ctx.fillStyle = '#2f8f48'; ctx.fillRect(mx(0) - 1, ry - 3, 2, rh + 6);
  const xf = mx(courseM);
  for (let j = 0; j < 6; j++) {
    ctx.fillStyle = j & 1 ? '#f6f6f2' : '#111';
    ctx.fillRect(xf - 2, ry - 3 + (j * (rh + 6)) / 6, 4, (rh + 6) / 6 + 0.5);
  }
  ctx.font = '700 10px "Helvetica Neue", Arial, sans-serif'; ctx.fillStyle = '#5f5a50'; ctx.textAlign = 'center';
  ctx.fillText('START', mx(0), y0 + 12);
  ctx.fillText('FINISH', xf, y0 + 12);
  if (path && path.n > 0) {
    // your line: straight down the course at the distance you started at
    const yi = my(path.idealZ);
    ctx.strokeStyle = 'rgba(90,22,54,0.55)'; ctx.lineWidth = 1.5; ctx.setLineDash(DASH);
    ctx.beginPath(); ctx.moveTo(mx(0), yi); ctx.lineTo(xf, yi); ctx.stroke();
    ctx.setLineDash(NO_DASH);
    // your path: a dot every 3 m
    ctx.fillStyle = '#d64d8e';
    for (let i = 0; i < path.n; i += 3) {
      ctx.beginPath(); ctx.arc(mx(path.m[i]), my(path.z[i]), 2.2, 0, TAU); ctx.fill();
    }
  }
  // boats
  dot(ctx, mx(Math.min(oxM, courseM + PAD)), my(oxZ), '#1f3a78', '#ffffff');
  dot(ctx, mx(Math.min(camM, courseM + PAD)), my(camZ), '#f06aa8', '#5a1636');
  ctx.font = '600 10px "Helvetica Neue", Arial, sans-serif'; ctx.textAlign = 'left';
  const ly = y0 + mapH - 5;
  ctx.fillStyle = '#c23d7c'; ctx.fillText('● You', x0 + 12, ly);
  ctx.fillStyle = '#1f3a78'; ctx.fillText('● Oxford', x0 + 58, ly);
  if (path) {
    ctx.fillStyle = '#c23d7c'; ctx.fillText('•••• your path', x0 + 120, ly);
    ctx.fillStyle = 'rgba(90,22,54,0.75)'; ctx.fillText('– – your starting line (the one scored)', x0 + 205, ly);
  }
}
function dot(ctx, x, y, fill, edge) {
  ctx.fillStyle = edge; ctx.beginPath(); ctx.arc(x, y, 6.5, 0, TAU); ctx.fill();
  ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, 5, 0, TAU); ctx.fill();
}
