// One call from two photos to an asymmetry score: the entry point for anything that captures photos (the scan page,
// or a phone / database flow later).
//
//   const r = await analyseObject(topImage, sideImage, { lengthCm, onProgress })
//     topImage:  photo from directly above, object on a plain background (HTMLImageElement, ImageBitmap or canvas)
//     sideImage: optional photo from the side, the object lying on its long side; sets the hull's thickness and is
//                the picture shown for the object. Without it the thickness is guessed (a tenth of the length).
//     lengthCm:  the object's real length; found automatically when a bank card lies beside it in the top photo.
//                The boat is the object scaled up 50 times (1 cm -> 50 cm). Without a length it is made 12 m long.
//   -> { score 0-100, drift -10..10, yawAsym, rollAsym, capsized, unstable, path, pathMirror, speed, rowers,
//        crew (the engine's seats and oar pins), lengthM, lengthCm,
//        top: { polygon, aspect, overlay, cutout (canvases), card }, side: { aspect, cutout } | null, thickness }
//
// The steps: outline.js finds the object in the top photo and lays its long axis along the boat; asymmetry.js turns
// that outline into a hull (extruded to the side photo's height), lets the physics engine float it at its real size scaled up 50 times
// (or made 12 m long) and rows it in perfect sync, mirror and all. Everything runs in the browser, no network.
import { imageToOutline } from './outline.js';
import { scoreObject } from './asymmetry.js';

export const BOAT_PER_CM = 0.5;          // metres of boat per cm of object (scaled up 50 times)
export const DEFAULT_BOAT_M = 12;        // without a measured length: a boat a bit shorter than an eight (17.6 m)

export async function analyseObject(topImage, sideImage = null, { lengthCm = 0, onProgress = () => {} } = {}) {
  const top = imageToOutline(topImage);
  const cm = lengthCm > 0 ? lengthCm : top.lengthCm || 0;
  let side = null;
  if (sideImage) {
    const s = imageToOutline(sideImage);
    side = { aspect: s.aspect, cutout: s.cutout, overlay: s.overlay };
  }
  const r = await scoreObject(top.polygon, side ? side.aspect : 0.1, { lengthM: cm ? cm * BOAT_PER_CM : DEFAULT_BOAT_M, onProgress });
  return { ...r, lengthCm: cm || null,
    top: { polygon: top.polygon, aspect: top.aspect, overlay: top.overlay, cutout: top.cutout, card: top.card, lengthCm: top.lengthCm }, side };
}

// The object as race-real reads it (localStorage 'pulfrich.object'): name, score, drift, the side picture, and what the
// race needs to draw it as the boat: its outline, height and length, the engine's crew layout, and both photos as
// textures (top photo on the top face, side photo along the sides; drawn by race-real/boats3d.js).
export const OBJECT_KEY = 'pulfrich.object';
export function saveForRace(name, result) {
  const picture = result.side?.cutout ? toDataURL(result.side.cutout, 480, 'image/png') : '';
  const rnd = (v) => Math.round(v * 1000) / 1000;
  const rec = {
    name: (name || 'Mystery object').slice(0, 30), score: result.score, difficulty: result.difficulty, drift: result.drift,
    picture, at: Date.now(),
    hull: {
      polygon: result.top.polygon.map(([x, y]) => [rnd(x), rnd(y)]),
      thickness: rnd(result.thickness), lengthM: rnd(result.lengthM),
      crew: result.crew,
      top: toDataURL(fillTransparent(result.top.cutout), 512, 'image/jpeg'),
      side: result.side ? toDataURL(stretchColumns(result.side.cutout), 512, 'image/jpeg') : '',
    },
  };
  try { localStorage.setItem(OBJECT_KEY, JSON.stringify(rec)); } catch {
    try { delete rec.hull.top; delete rec.hull.side; localStorage.setItem(OBJECT_KEY, JSON.stringify(rec)); } catch { /* blocked */ }
  }
  return rec;
}

function toDataURL(src, maxW, type) {
  const k = Math.min(1, maxW / src.width);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL(type, 0.85);
}

// The side photo wrapped onto a boat's side: in every column the object (from its top edge to its bottom edge) is
// stretched to the full height, so no background shows and the object's own markings run from deck to keel.
// Columns past the object's ends repeat the nearest column.
function stretchColumns(src, H = 160) {
  const w = src.width, h = src.height;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(src, 0, 0);
  const s = x.getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas'); out.width = w; out.height = H;
  const o = out.getContext('2d');
  const img = o.createImageData(w, H), d = img.data;
  const top = new Int32Array(w).fill(-1), bot = new Int32Array(w).fill(-1);
  for (let i = 0; i < w; i++) {
    for (let j = 0; j < h; j++) if (s[4 * (j * w + i) + 3] > 128) { if (top[i] < 0) top[i] = j; bot[i] = j; }
  }
  // columns without the object borrow the nearest one that has it
  let first = top.findIndex((v) => v >= 0);
  if (first < 0) return fillTransparent(src);
  for (let i = 0; i < w; i++) {
    let src_i = i;
    if (top[i] < 0) {
      let l = i, r = i;
      while (l >= 0 && top[l] < 0) l--;
      while (r < w && top[r] < 0) r++;
      src_i = l < 0 ? r : r >= w ? l : (i - l <= r - i ? l : r);
    }
    const t = top[src_i], b = Math.max(t + 1, bot[src_i]);
    for (let j = 0; j < H; j++) {
      const sj = Math.min(h - 1, Math.round(t + ((b - t) * j) / (H - 1)));
      const si = 4 * (sj * w + src_i), di = 4 * (j * w + i);
      d[di] = s[si]; d[di + 1] = s[si + 1]; d[di + 2] = s[si + 2]; d[di + 3] = 255;
    }
  }
  o.putImageData(img, 0, 0);
  return out;
}

// A texture has to cover the whole face: see-through pixels take the object's average colour.
function fillTransparent(src) {
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(src, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 128) { r += p[i]; g += p[i + 1]; b += p[i + 2]; n++; }
  if (n) { r /= n; g /= n; b /= n; }
  for (let i = 0; i < p.length; i += 4) {
    const a = p[i + 3] / 255;
    p[i] = p[i] * a + r * (1 - a); p[i + 1] = p[i + 1] * a + g * (1 - a); p[i + 2] = p[i + 2] * a + b * (1 - a); p[i + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  return c;
}
