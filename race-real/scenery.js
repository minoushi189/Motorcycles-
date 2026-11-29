// Photo far bank, reflective rippled water, floating leaves, lily pads and a buoy line for race-real/.
// Ported from pulfrich_towpath_v2/render_v2.py (Park2 panorama, haze, dark reedy bank, two-tone water, buoys) and
// pulfrich_canal/ (zoomed-in tall trees, floating autumn leaves and lily pads everywhere, so every part of the frame
// carries the same depth signal), redrawn for Canvas 2D at 60 fps:
//   - each photo face is baked once into its own canvas (kept small: drawing from one huge canvas is ~60x slower);
//   - the reflection is the panorama flipped at half resolution, drawn in strips that wobble with the ripples;
//   - ripples come from waternormals.jpg, baked into a dark tile and drawn as a perspective pattern per strip;
//   - leaves and pads are pre-rendered sprites that drift with the water at their own distance;
//   - waves: short crests (a light sky-lit face under a dark trough) scattered over the river, each drifting with the
//     water at its own distance (so its depth comes from the same speed as the water's) and swelling and fading in
//     place: nothing moves sideways on its own, nothing jumps.
// Everything that can be built ahead is built in buildScenery(); the draw functions allocate nothing.
import { cam, Z_BANK, Z_PANO, BUOY_LINES, yAt, pxPerM, zAtY } from './camera.js';

const FACES = ['posx', 'negz', 'negx', 'posz'];   // joined in this order into a 360° strip (as render_v2.py)
const ROW_WATER = 1040;                            // the photo's own far waterline (source row)
const PANO_SCALE_AT_1080 = 1.1;                    // zoomed in: photo px -> screen px at a 1080 px tall window
const RIPPLE_TILE_M = 5;                           // ripple texture repeat (m)
const BUOY_SPACING_M = 4.5, BUOY_R_M = 0.2;
const REFL_RES = 0.5;
// The water (reflection strips, tint, ripples) is ~150 full-width strips drawn twice a frame: drawn straight onto the
// DPR-sized screen canvas it costs more than the rest of the frame put together. It is drawn into this smaller
// canvas instead (CSS px x WATER_RES, whatever the DPR) and scaled up with one drawImage. The reflection source is
// already half resolution, so it looks the same.
const WATER_RES = 0.5;
const N_LEAF = 260, N_PAD = 9;
const LEAF_M = 0.13, PAD_M = 0.32;
const LEAF_COLS = ['#cc6b29', '#b34d1f', '#e09e38', '#8c421f', '#9e7a33'];
const N_WAVE = 150;
const WAVE_LEN_M = [0.5, 1.6];                     // crest length range (m)
const WAVE_H_M = 0.16;                             // crest face height (m, before foreshortening)
const WAVE_ALPHA = 0.5;                            // at its fullest
const WAVE_LEVELS = 6;                             // brightness steps: one fill per step and colour

const S = {
  images: null, res: 1, yBank: 0, waterH: 0,
  faces: null, faceW: 0, panoW: 0, refls: null,
  tint: null, water: null, waterCtx: null,
  ripple: null, ripplePattern: null, rippleMatrix: null, rippleTilePx: 512,
  strips: null, stripCount: 0,
  buoys: null,
  leafSprites: null, padSprites: null,
  fx: null, fz: null, fy: null, fk: null, fph: null, fpad: null, nFloat: 0,
  wx: null, wz: null, wl: null, wph: null, ww: null, wa: null,
  panoX: 0, waterM: 0,
};

export function loadSceneryImages() {
  const load = (src) => new Promise((ok, fail) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => fail(new Error(`Could not load ${src}`));
    im.src = src;
  });
  return Promise.all([
    ...FACES.map((n) => load(`../assets/park2/Park2_${n}.jpg`)),
    load('../assets/textures/water/waternormals.jpg'),
  ]).then((ims) => { S.images = ims; });
}

function makeCanvas(wCss, hCss, res) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(wCss * res));
  c.height = Math.max(1, Math.round(hCss * res));
  const x = c.getContext('2d');
  x.setTransform(res, 0, 0, res, 0, 0);
  return c;
}

// Build everything that depends on the window size. Call on start and on resize (never per frame).
export function buildScenery(dpr) {
  const { w, h } = cam;
  S.yBank = yAt(Z_BANK);
  S.waterH = h - S.yBank;
  const bandH = S.yBank, waterH = S.waterH;

  // ---- photo faces: sky and far bank, zoomed in so trees fill the top ----
  const sc = PANO_SCALE_AT_1080 * h / 1080;
  S.faceW = 2048 * sc;
  S.panoW = S.faceW * 4;
  S.res = Math.min(dpr || 1, Math.max(1, 1 / sc));   // no point baking finer than the photo itself
  const srcH = Math.min(ROW_WATER, bandH / sc);
  S.faces = []; S.refls = [];
  const srcTop = Math.max(0, bandH - waterH);          // rows mirrored into the water
  for (let i = 0; i < 4; i++) {
    const c = makeCanvas(S.faceW + 1, bandH, S.res);
    const p = c.getContext('2d');
    p.drawImage(S.images[i], 0, ROW_WATER - srcH, 2048, srcH, 0, 0, S.faceW + 1, bandH);
    // aerial perspective and exposure, as render_v2.py
    p.fillStyle = 'rgba(184,204,230,0.10)'; p.fillRect(0, 0, S.faceW + 1, bandH);
    p.fillStyle = 'rgba(0,0,0,0.14)'; p.fillRect(0, 0, S.faceW + 1, bandH);
    // soft, dark reedy bank where the park meets the water
    const g = p.createLinearGradient(0, bandH - 22, 0, bandH);
    g.addColorStop(0, 'rgba(24,22,12,0)'); g.addColorStop(1, 'rgba(24,22,12,0.65)');
    p.fillStyle = g; p.fillRect(0, bandH - 22, S.faceW + 1, 22);
    S.faces.push(c);
    // reflection source: bottom of this face, flipped, half resolution
    const r = document.createElement('canvas');
    r.width = Math.round((S.faceW + 1) * REFL_RES); r.height = Math.max(1, Math.round(waterH * REFL_RES));
    const rx = r.getContext('2d');
    rx.setTransform(REFL_RES, 0, 0, -REFL_RES, 0, r.height);
    rx.drawImage(c, 0, srcTop * S.res, c.width, (bandH - srcTop) * S.res, 0, waterH - (bandH - srcTop), S.faceW + 1, bandH - srcTop);
    S.refls.push(r);
  }

  // ---- water tint over the reflection: mirror-like far away, darker and murkier close up ----
  S.tint = makeCanvas(w, waterH, 1);
  const t = S.tint.getContext('2d');
  const tg = t.createLinearGradient(0, 0, 0, waterH);
  tg.addColorStop(0, 'rgba(28,38,30,0.28)');
  tg.addColorStop(0.3, 'rgba(26,36,32,0.52)');
  tg.addColorStop(1, 'rgba(16,26,24,0.78)');
  t.fillStyle = tg; t.fillRect(0, 0, w, waterH);
  const edge = t.createLinearGradient(0, 0, 0, 8);
  edge.addColorStop(0, 'rgba(40,34,22,0.75)'); edge.addColorStop(1, 'rgba(40,34,22,0)');
  t.fillStyle = edge; t.fillRect(0, 0, w, 8);

  // ---- low-resolution water layer; its transform maps screen coordinates (CSS px) into it ----
  S.water = document.createElement('canvas');
  S.water.width = Math.max(1, Math.round(w * WATER_RES));
  S.water.height = Math.max(1, Math.round(waterH * WATER_RES));
  S.waterCtx = S.water.getContext('2d');
  const kx = S.water.width / w, ky = S.water.height / waterH;
  S.waterCtx.setTransform(kx, 0, 0, ky, 0, -S.yBank * ky);
  S.waterCtx.imageSmoothingQuality = 'low';
  S.ripplePattern = null;                              // made for the new layer's context on the next draw

  // ---- ripple tile from the normal map: dark facets (those tilted away from the sky). The light facets were left
  //      out: drawn into the half-resolution water layer they showed as blurred white smudges ----
  if (!S.ripple) {
    const n = S.rippleTilePx;
    const src = document.createElement('canvas'); src.width = n; src.height = n;
    const sx = src.getContext('2d', { willReadFrequently: true });
    sx.drawImage(S.images[4], 0, 0, n, n);
    const d = sx.getImageData(0, 0, n, n), a = d.data;
    for (let i = 0; i < a.length; i += 4) {
      const nx = a[i] / 127.5 - 1, ny = a[i + 1] / 127.5 - 1;
      const v = 0.55 * nx + 0.75 * ny;
      a[i] = 6; a[i + 1] = 14; a[i + 2] = 14; a[i + 3] = v < 0 ? Math.min(255, -v * 150) : 0;
    }
    sx.putImageData(d, 0, 0);
    S.ripple = src;
    S.rippleMatrix = new DOMMatrix();
  }

  // ---- water strips: thin near the bank, thicker close up ----
  const rows = [];
  let y = S.yBank;
  while (y < h) {
    const k = (y - S.yBank) / waterH;
    const sh = 1.5 + 7 * k;
    rows.push(y, Math.min(sh, h - y));
    y += sh;
  }
  S.strips = new Float32Array(rows);
  S.stripCount = rows.length / 2;

  // ---- buoys ----
  S.buoys = BUOY_LINES.map((Z) => {
    const r = BUOY_R_M * pxPerM(Z);
    return { Z, y: yAt(Z), r, spacingPx: BUOY_SPACING_M * pxPerM(Z), offset: 0,
      sprites: [buoySprite(r, [255, 107, 20]), buoySprite(r, [237, 237, 230])] };
  });

  // ---- floating leaves and lily pads (sprites drawn top-down, squashed by perspective when drawn) ----
  if (!S.leafSprites) {
    S.leafSprites = [];
    for (const col of LEAF_COLS) for (let a = 0; a < 4; a++) S.leafSprites.push(leafSprite(col, (a * Math.PI) / 4 + 0.3));
    S.padSprites = [padSprite('#3f6b2e', '#557f3a', 0.4), padSprite('#4a7533', '#628c42', 2.1), padSprite('#36602a', '#4b7532', 4.0)];
  }
  const n = N_LEAF + N_PAD;
  S.fx = new Float32Array(n); S.fz = new Float32Array(n); S.fy = new Float32Array(n);
  S.fk = new Uint8Array(n); S.fph = new Float32Array(n); S.fpad = new Uint8Array(n);
  const items = [];
  for (let i = 0; i < n; i++) {
    const pad = i >= N_LEAF;
    // leaves spread evenly over the screen's water area; pads only close to the camera (as in the video)
    const yy = pad ? h - Math.random() * waterH * 0.28 : S.yBank + 4 + Math.random() * (waterH - 4);
    const Z = zAtY(yy);
    items.push({ Z, x: Math.random() * (w + 200) - 100, k: pad ? (i % 3) : (Math.random() * S.leafSprites.length) | 0, ph: Math.random() * 6.28, pad });
  }
  items.sort((a, b) => b.Z - a.Z);                    // far to near
  items.forEach((it, i) => { S.fx[i] = it.x; S.fz[i] = it.Z; S.fy[i] = yAt(it.Z); S.fk[i] = it.k; S.fph[i] = it.ph; S.fpad[i] = it.pad ? 1 : 0; });
  S.nFloat = n;

  // ---- waves: spread evenly over the screen's water area, like the leaves ----
  S.wx = new Float32Array(N_WAVE); S.wz = new Float32Array(N_WAVE); S.wl = new Float32Array(N_WAVE);
  S.wph = new Float32Array(N_WAVE); S.ww = new Float32Array(N_WAVE); S.wa = new Float32Array(N_WAVE);
  for (let i = 0; i < N_WAVE; i++) {
    S.wz[i] = zAtY(S.yBank + 3 + Math.random() * (waterH - 3));
    S.wl[i] = WAVE_LEN_M[0] + Math.random() * (WAVE_LEN_M[1] - WAVE_LEN_M[0]);
    S.wx[i] = Math.random() * (w + 200) - 100;
    S.wph[i] = Math.random() * 6.28;
    S.ww[i] = 0.5 + Math.random() * 0.7;            // rad/s: each crest swells and fades at its own pace
  }
}

function buoySprite(r, rgb) {
  const R = Math.ceil(r) + 2;
  const c = makeCanvas(2 * R, 2 * R, S.res);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(R - r * 0.4, R - r * 0.45, r * 0.08, R, R, r);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`);
  g.addColorStop(1, `rgb(${rgb[0] * 0.25 | 0},${rgb[1] * 0.25 | 0},${rgb[2] * 0.25 | 0})`);
  x.fillStyle = g;
  x.beginPath(); x.arc(R, R, r, 0, Math.PI * 2); x.fill();
  const wl = R + r * 0.35;
  x.clearRect(0, wl, 2 * R, 2 * R);
  const rh = wl * 0.8;
  const f = makeCanvas(2 * R, rh, S.res);
  const fx = f.getContext('2d');
  fx.globalAlpha = 0.32;
  fx.translate(0, rh); fx.scale(1, -0.8);
  fx.drawImage(c, 0, 0, c.width, wl * S.res, 0, 0, 2 * R, wl);
  return { c, R, wl, f, rh };
}

function leafSprite(col, ang) {
  const n = 48, c = document.createElement('canvas'); c.width = n; c.height = n;
  const x = c.getContext('2d');
  x.translate(n / 2, n / 2); x.rotate(ang);
  x.fillStyle = col;
  x.beginPath();
  x.moveTo(-20, 0); x.quadraticCurveTo(-4, -12, 20, 0); x.quadraticCurveTo(-4, 12, -20, 0);
  x.fill();
  x.strokeStyle = 'rgba(60,30,10,0.55)'; x.lineWidth = 1.2;
  x.beginPath(); x.moveTo(-20, 0); x.lineTo(18, 0); x.stroke();
  x.fillStyle = 'rgba(255,240,200,0.18)';
  x.beginPath(); x.moveTo(-12, -1); x.quadraticCurveTo(0, -8, 14, -1); x.fill();
  return c;
}

function padSprite(dark, light, notch) {
  const n = 64, c = document.createElement('canvas'); c.width = n; c.height = n;
  const x = c.getContext('2d');
  x.fillStyle = dark;
  x.beginPath(); x.moveTo(32, 32); x.arc(32, 32, 30, notch + 0.35, notch + Math.PI * 2 - 0.05); x.closePath(); x.fill();
  x.fillStyle = light;
  x.beginPath(); x.moveTo(32, 32); x.arc(32, 32, 22, notch + 0.5, notch + Math.PI * 1.4); x.closePath(); x.fill();
  x.strokeStyle = 'rgba(20,40,15,0.5)'; x.lineWidth = 1.5;
  x.beginPath(); x.arc(32, 32, 29, notch + 0.35, notch + Math.PI * 2 - 0.05); x.stroke();
  return c;
}

// Advance the travelling camera. vBankPx = screen speed (px/s) of still things at the far waterline.
export function updateScenery(dt, vBankPx) {
  const { w } = cam;
  S.panoX = (S.panoX + vBankPx * (Z_BANK / Z_PANO) * dt) % S.panoW;
  S.waterM += (vBankPx * Z_BANK / cam.F) * dt;    // metres of water travelled
  for (const b of S.buoys) b.offset = (b.offset + vBankPx * (Z_BANK / b.Z) * dt) % (b.spacingPx * 2);
  // floaters drift backward with the water; wrap only once fully off-screen
  for (let i = 0; i < S.nFloat; i++) {
    S.fx[i] -= vBankPx * (Z_BANK / S.fz[i]) * dt;
    const m = (S.fpad[i] ? PAD_M : LEAF_M) * pxPerM(S.fz[i]) + 4;
    if (S.fx[i] < -m) S.fx[i] += w + 2 * m;
  }
  for (let i = 0; i < N_WAVE; i++) {
    S.wx[i] -= vBankPx * (Z_BANK / S.wz[i]) * dt;
    const m = S.wl[i] * pxPerM(S.wz[i]) + 4;
    if (S.wx[i] < -m) S.wx[i] += w + 2 * m;
  }
}

// One crest at brightness step `lev`: a thin lens, lit face (light) or the trough just beyond it (dark).
function waveCrests(ctx, lev, dark) {
  ctx.beginPath();
  for (let i = 0; i < N_WAVE; i++) {
    if (S.wa[i] !== lev) continue;
    const Z = S.wz[i], k = pxPerM(Z);
    const L = 0.5 * S.wl[i] * k, x = S.wx[i];
    const T = WAVE_H_M * k * Math.min(1, (cam.CAM_H / Z) * 1.6);   // foreshortened like the ripples
    const y = yAt(Z) + (dark ? -T * 0.9 : 0);
    ctx.moveTo(x - L, y);
    ctx.quadraticCurveTo(x, y + T * (dark ? 0.7 : 1.2), x + L, y);
    ctx.quadraticCurveTo(x, y - T * 0.25, x - L, y);
  }
  ctx.fill();
}

// Draw a horizontal slice of the 4-face panorama (or its reflection) starting at panorama x = px.
function drawSlice(ctx, arr, k, px, sy, sh, dy, dh) {
  const fw = S.faceW, w = cam.w;
  let i = Math.floor(px / fw), off = px - i * fw, dx = 0;
  while (dx < w) {
    const c = arr[((i % 4) + 4) % 4];
    const take = Math.min(fw - off, w - dx);
    if (take > 0.01) ctx.drawImage(c, off * k, sy * k, (take + 0.6) * k, sh * k, dx, dy, take + 0.6, dh);
    dx += take; off = 0; i++;
  }
}

export function drawBackground(ctx, t) {
  const { w, h } = cam;
  const yb = S.yBank;
  // sky and far bank
  drawSlice(ctx, S.faces, S.res, S.panoX, 0, yb, 0, yb);

  // the water goes into the low-resolution layer (same coordinates), then onto the screen in one drawImage
  const screen = ctx;
  ctx = S.waterCtx;

  // reflection: the panorama mirrored about the far waterline, in strips that wobble with the ripples
  for (let i = 0; i < S.stripCount; i++) {
    const y = S.strips[2 * i], sh = S.strips[2 * i + 1];
    const Z = zAtY(y + sh * 0.5);
    const near = Z_BANK / Z;                         // 1 at the bank, larger close up
    // phase follows distance across the water, so neighbouring strips move together
    const wob = (0.6 + 0.6 * near) * Math.sin(t * 1.7 + Z * 4.2) + (0.3 + 0.3 * near) * Math.sin(t * 2.9 - Z * 9.6);
    let sy = y - yb + 0.7 * near * Math.sin(t * 2.3 + Z * 6.6);
    if (sy < 0) sy = 0;
    drawSlice(ctx, S.refls, REFL_RES, S.panoX + 30 + wob, sy, sh, y, sh + 0.6);
  }
  ctx.drawImage(S.tint, 0, yb, w, h - yb);

  // ripples: one perspective-scaled pattern per strip, scrolling with the water at that distance
  if (!S.ripplePattern) S.ripplePattern = ctx.createPattern(S.ripple, 'repeat');
  const pat = S.ripplePattern, m = S.rippleMatrix, n = S.rippleTilePx;
  ctx.fillStyle = pat;
  for (let i = 0; i < S.stripCount; i++) {
    const y = S.strips[2 * i], sh = S.strips[2 * i + 1];
    const Z = zAtY(y + sh * 0.5);
    const sxp = (RIPPLE_TILE_M * pxPerM(Z)) / n;
    const syp = sxp * Math.min(1, (cam.CAM_H / Z) * 1.6);
    const tilePx = n * sxp;
    // close water moves fast on screen: lower its contrast so it reads as texture, not flicker
    const r = Z / Z_BANK;
    ctx.globalAlpha = r > 0.85 ? 0.5 : r < 0.4 ? 0.3 + 0.45 * (r - 0.22) / 0.18 : 0.75;
    m.a = sxp; m.d = syp;
    m.e = -((S.waterM * pxPerM(Z)) % tilePx) + Math.sin(t * 0.4 + Z) * 3;
    m.f = y - (((Z / RIPPLE_TILE_M) * n) % n) * syp + t * 4 * syp;
    pat.setTransform(m);
    ctx.fillRect(0, y, w, sh + 0.5);
  }
  ctx.globalAlpha = 1;

  // waves: each crest's brightness is a step 1..WAVE_LEVELS (0 = flat right now), drawn one step at a time
  for (let i = 0; i < N_WAVE; i++) {
    const x = S.wx[i], L = S.wl[i] * pxPerM(S.wz[i]);
    const s = Math.sin(t * S.ww[i] + S.wph[i]);
    S.wa[i] = x < -L || x > w + L || s <= 0 ? 0 : Math.ceil(s * s * WAVE_LEVELS);
  }
  for (let lev = 1; lev <= WAVE_LEVELS; lev++) {
    const a = (WAVE_ALPHA * lev) / WAVE_LEVELS;
    ctx.globalAlpha = a; ctx.fillStyle = '#03100f'; waveCrests(ctx, lev, true);
    ctx.globalAlpha = a * 0.8; ctx.fillStyle = '#b9cfd4'; waveCrests(ctx, lev, false);
  }
  ctx.globalAlpha = 1;
  screen.drawImage(S.water, 0, yb, w, h - yb);
}

// Floating leaves and lily pads between two distances (draw far ones before the boat, near ones after).
export function drawFloaters(ctx, zMin, zMax, t) {
  const { w } = cam;
  for (let i = 0; i < S.nFloat; i++) {
    const Z = S.fz[i];
    if (Z < zMin || Z >= zMax) continue;
    const x = S.fx[i];
    const size = (S.fpad[i] ? PAD_M : LEAF_M) * pxPerM(Z);
    if (x < -size || x > w + size) continue;
    const squash = Math.min(1, (cam.CAM_H / Z) * 1.2 + 0.08);
    const hh = size * squash;
    const bob = Math.sin(t * 1.6 + S.fph[i]) * 0.012 * pxPerM(Z);
    const spr = S.fpad[i] ? S.padSprites[S.fk[i]] : S.leafSprites[S.fk[i]];
    ctx.drawImage(spr, x - size / 2, S.fy[i] - hh / 2 + bob, size, hh);
  }
}

export function drawBuoyLine(ctx, idx, t) {
  const b = S.buoys[idx], { w } = cam;
  const count = Math.ceil((w + 4 * b.spacingPx) / b.spacingPx);
  for (let k = 0; k < count; k++) {
    const x = k * b.spacingPx - b.offset - b.spacingPx;
    if (x < -2 * b.r || x > w + 2 * b.r) continue;
    const spr = b.sprites[k & 1];
    const bob = (0.02 * pxPerM(b.Z)) * Math.sin(t * 2.7 + k * 2.3 + b.Z);
    const R = spr.R;
    ctx.drawImage(spr.f, x - R, b.y + 1 - bob * 0.3, 2 * R, spr.rh);
    ctx.drawImage(spr.c, x - R, b.y - spr.wl + bob, 2 * R, 2 * R);
  }
}

export const scenery = S;
