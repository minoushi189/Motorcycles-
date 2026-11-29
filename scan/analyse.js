// One call from two photos to an asymmetry score: the entry point for anything that captures photos (the scan page,
// or a phone / database flow later).
//
//   const r = await analyseObject(topImage, sideImage, { lengthCm, onProgress })
//     topImage:  photo from directly above, object on a plain background (HTMLImageElement, ImageBitmap or canvas)
//     sideImage: optional photo from the side, the object lying on its long side; sets the hull's thickness and is
//                the picture shown for the object. Without it the thickness is guessed (a tenth of the length).
//     lengthCm:  the object's real length; found automatically when a bank card lies beside it in the top photo.
//                The boat is the object scaled up 50 times (1 cm -> 50 cm). Without a length it is stretched to 17 m.
//   -> { score 0-100, drift -10..10, yawAsym, rollAsym, capsized, unstable, path, pathMirror, speed, rowers,
//        crew (the engine's seats and oar pins), lengthM, lengthCm,
//        top: { polygon, aspect, overlay, cutout (canvases), card }, side: { aspect, cutout } | null, thickness }
//
// The steps: outline.js finds the object in the top photo and lays its long axis along the boat; asymmetry.js turns
// that outline into a hull (extruded to the side photo's height), lets the physics engine float it at its real size scaled up 50 times
// (or stretched to 17 m) and rows it in perfect sync, mirror and all. Everything runs in the browser, no network.
import { imageToOutline } from './outline.js';
import { scoreObject } from './asymmetry.js';

export const BOAT_PER_CM = 0.5;          // metres of boat per cm of object (scaled up 50 times)

export async function analyseObject(topImage, sideImage = null, { lengthCm = 0, onProgress = () => {} } = {}) {
  const top = imageToOutline(topImage);
  const cm = lengthCm > 0 ? lengthCm : top.lengthCm || 0;
  let side = null;
  if (sideImage) {
    const s = imageToOutline(sideImage);
    side = { aspect: s.aspect, cutout: s.cutout, overlay: s.overlay };
  }
  const r = await scoreObject(top.polygon, side ? side.aspect : 0.1, { lengthM: cm * BOAT_PER_CM, onProgress });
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
      side: result.side ? toDataURL(fillTransparent(result.side.cutout), 512, 'image/jpeg') : '',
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
