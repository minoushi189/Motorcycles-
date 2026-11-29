// From a photo of an object on a plain background to its outline, ready to become a hull.
// Pure browser code (Canvas 2D only), no network, no libraries.
//
//   imageToOutline(image) -> {
//     polygon:   [[x, y], ...]  the outline, centred, turned so the object's long axis runs along x, scaled so x spans
//                               -1..1 (the length is 2); counter-clockwise. Rectangles end up on their long side.
//     aspect:    width / length of the object (its short extent over its long extent)
//     cutout:    a canvas with the object alone (transparent background), turned the same way, cropped to it
//     overlay:   a canvas with the photo and the detected outline drawn on it (for checking the result)
//     coverage:  fraction of the photo the object covers (too small or too big usually means a bad photo)
//     lengthCm:  the object's real length in cm when a bank card (ID-1: 8.56 x 5.40 cm) lies in the photo beside it,
//                else null. The card is found as a separate rectangle with the card's proportions.
//   }
// Throws an Error with a plain message when no object can be found.
//
// How: the background's colours are learnt from the photo's border (up to three, so a wall above a table works too);
// every pixel's colour distance from the nearest of them is thresholded (Otsu); the largest connected blob is kept
// and its holes filled; its boundary is traced and simplified; principal axes (PCA of the blob) give the long axis.

const WORK = 420;          // the photo is analysed at most this many px on its long side
const CARD_CM = 8.56, CARD_ASPECT = 85.6 / 53.98;   // ISO/IEC 7810 ID-1: bank cards, ID cards, driving licences

export function imageToOutline(image) {
  const iw = image.naturalWidth || image.videoWidth || image.width, ih = image.naturalHeight || image.videoHeight || image.height;
  if (!iw || !ih) throw new Error('The image is empty.');
  const k = Math.min(1, WORK / Math.max(iw, ih));
  const w = Math.max(8, Math.round(iw * k)), h = Math.max(8, Math.round(ih * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(image, 0, 0, w, h);
  const px = x.getImageData(0, 0, w, h).data;

  // ---- background colours: k-means (k = 3) on a ring around the border ----
  const ring = Math.max(2, Math.round(Math.min(w, h) * 0.04));
  const border = [];
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
    if (xx >= ring && xx < w - ring && y >= ring && y < h - ring) continue;
    const i = 4 * (y * w + xx); border.push(px[i], px[i + 1], px[i + 2]);
  }
  const centres = kmeans(border, 3);

  // ---- distance from the nearest background colour, thresholded (Otsu) ----
  const n = w * h, dist = new Float32Array(n), hist = new Float64Array(256);
  for (let i = 0; i < n; i++) {
    let d = 255;
    for (let c0 = 0; c0 < centres.length; c0 += 3) {
      const r = px[4 * i] - centres[c0], g = px[4 * i + 1] - centres[c0 + 1], b = px[4 * i + 2] - centres[c0 + 2];
      const lum = 0.3 * r + 0.59 * g + 0.11 * b;                      // brightness difference
      const chroma = Math.hypot(r - lum, g - lum, b - lum);            // colour difference
      d = Math.min(d, Math.abs(lum) * 0.8 + chroma * 1.2);
    }
    d = Math.min(255, d);
    dist[i] = d; hist[d | 0]++;
  }
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, thr = 30;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF, between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; thr = t; }
  }
  thr = Math.max(18, thr);                                             // never call faint noise an object
  let mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = dist[i] > thr ? 1 : 0;

  // ---- tidy: close small gaps, open small specks, keep the largest blob, fill its holes ----
  mask = morph(mask, w, h, true); mask = morph(mask, w, h, false);     // dilate then erode = close
  mask = morph(mask, w, h, false); mask = morph(mask, w, h, true);     // erode then dilate = open
  // the object is the largest blob, unless that is the reference card; a card is measured, then left out
  const { pick, card } = pickObjectAndCard(mask, w, h);
  mask = pick;
  fillHoles(mask, w, h);
  let area = 0; for (let i = 0; i < n; i++) area += mask[i];
  const coverage = area / n;
  if (area < n * 0.01) throw new Error('No object found. Use a plain background that contrasts with the object.');
  if (coverage > 0.92) throw new Error('The object fills the whole photo. Step back so some background shows all round it.');

  // ---- principal axes of the blob ----
  let mx = 0, my = 0;
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) if (mask[y * w + xx]) { mx += xx; my += y; }
  mx /= area; my /= area;
  let sxx = 0, syy = 0, sxy = 0;
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) if (mask[y * w + xx]) {
    const dx = xx - mx, dy = y - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);                 // the long axis
  const ca = Math.cos(theta), sa = Math.sin(theta);

  // ---- outline: trace the boundary, simplify, turn onto the long axis ----
  const traced = traceBoundary(mask, w, h);
  if (traced.length < 8) throw new Error('The outline is too small to use. Move closer to the object.');
  const diag = Math.hypot(w, h);
  let poly = simplifyClosed(traced, diag * 0.006);
  if (poly.length > 160) poly = simplifyClosed(traced, diag * 0.012);
  // rotate by -theta about the centroid (image y points down: flip it so +y is up)
  let pts = poly.map(([px0, py0]) => {
    const dx = px0 - mx, dy = py0 - my;
    return [dx * ca + dy * sa, -(-dx * sa + dy * ca)];
  });
  let lo = Infinity, hi = -Infinity, ylo = Infinity, yhi = -Infinity;
  for (const [a, b] of pts) { lo = Math.min(lo, a); hi = Math.max(hi, a); ylo = Math.min(ylo, b); yhi = Math.max(yhi, b); }
  const len = hi - lo, cxm = (lo + hi) / 2, cym = (ylo + yhi) / 2;
  pts = pts.map(([a, b]) => [((a - cxm) / len) * 2, ((b - cym) / len) * 2]);
  if (signedArea(pts) < 0) pts.reverse();
  const aspect = (yhi - ylo) / len;
  const lengthCm = card ? (len / card.length) * CARD_CM : null;

  return {
    polygon: dedupe(pts), aspect, coverage, lengthCm, card: !!card,
    cutout: makeCutout(c, mask, w, h, mx, my, theta),
    overlay: makeOverlay(c, poly, card),
  };
}

// ---------- helpers ----------
// k-means on RGB triples; clusters holding under 8% of the border are dropped (a stray object edge, a shadow).
function kmeans(data, k) {
  const m = data.length / 3;
  const c = [];
  for (let j = 0; j < k; j++) { const i = Math.floor(((j + 0.5) / k) * m) * 3; c.push(data[i], data[i + 1], data[i + 2]); }
  const cnt = new Array(k).fill(0), acc = new Float64Array(3 * k);
  for (let it = 0; it < 8; it++) {
    cnt.fill(0); acc.fill(0);
    for (let i = 0; i < data.length; i += 3) {
      let best = 0, bd = Infinity;
      for (let j = 0; j < k; j++) {
        const d = (data[i] - c[3 * j]) ** 2 + (data[i + 1] - c[3 * j + 1]) ** 2 + (data[i + 2] - c[3 * j + 2]) ** 2;
        if (d < bd) { bd = d; best = j; }
      }
      cnt[best]++; acc[3 * best] += data[i]; acc[3 * best + 1] += data[i + 1]; acc[3 * best + 2] += data[i + 2];
    }
    for (let j = 0; j < k; j++) if (cnt[j]) { c[3 * j] = acc[3 * j] / cnt[j]; c[3 * j + 1] = acc[3 * j + 1] / cnt[j]; c[3 * j + 2] = acc[3 * j + 2] / cnt[j]; }
  }
  const out = [];
  for (let j = 0; j < k; j++) if (cnt[j] >= m * 0.08) out.push(c[3 * j], c[3 * j + 1], c[3 * j + 2]);
  return out.length ? out : c;
}

function morph(m, w, h, dilate) {
  const out = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = dilate ? 0 : 1;
    for (let dy = -1; dy <= 1 && (dilate ? !v : v); dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      const s = xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : m[yy * w + xx];
      if (dilate && s) { v = 1; break; }
      if (!dilate && !s) { v = 0; break; }
    }
    out[y * w + x] = v;
  }
  return out;
}

// Label the blobs; a rectangle with a card's proportions (when there is something else too) is the reference card.
function pickObjectAndCard(m, w, h) {
  const lab = new Int32Array(m.length), stack = new Int32Array(m.length), blobs = [];
  let id = 0;
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || lab[s]) continue;
    id++; let top = 0, cnt = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    stack[top++] = s; lab[s] = id;
    while (top) {
      const p = stack[--top], x = p % w, y = (p / w) | 0;
      cnt++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
      if (x > 0 && m[p - 1] && !lab[p - 1]) { lab[p - 1] = id; stack[top++] = p - 1; }
      if (x < w - 1 && m[p + 1] && !lab[p + 1]) { lab[p + 1] = id; stack[top++] = p + 1; }
      if (y > 0 && m[p - w] && !lab[p - w]) { lab[p - w] = id; stack[top++] = p - w; }
      if (y < h - 1 && m[p + w] && !lab[p + w]) { lab[p + w] = id; stack[top++] = p + w; }
    }
    blobs.push({ id, n: cnt, sx, sy, sxx, syy, sxy });
  }
  blobs.sort((a, b) => b.n - a.n);
  const big = blobs.filter((b) => b.n > m.length * 0.004).slice(0, 4);
  let card = null;
  if (big.length > 1) {
    for (const b of big) {
      const mx = b.sx / b.n, my = b.sy / b.n;
      const cxx = b.sxx / b.n - mx * mx, cyy = b.syy / b.n - my * my, cxy = b.sxy / b.n - mx * my;
      const th = 0.5 * Math.atan2(2 * cxy, cxx - cyy), ca = Math.cos(th), sa = Math.sin(th);
      let ulo = Infinity, uhi = -Infinity, vlo = Infinity, vhi = -Infinity;
      for (let p = 0; p < m.length; p++) {
        if (lab[p] !== b.id) continue;
        const dx = (p % w) - mx, dy = ((p / w) | 0) - my, u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
        if (u < ulo) ulo = u; if (u > uhi) uhi = u; if (v < vlo) vlo = v; if (v > vhi) vhi = v;
      }
      const L = uhi - ulo + 1, W = vhi - vlo + 1, rect = b.n / (L * W), asp = L / W;
      if (rect > 0.86 && Math.abs(asp - CARD_ASPECT) < 0.14 && (!card || Math.abs(asp - CARD_ASPECT) < card.err)) {
        card = { id: b.id, length: L, err: Math.abs(asp - CARD_ASPECT), mx, my, th, ulo, uhi, vlo, vhi };
      }
    }
  }
  const obj = big.find((b) => !card || b.id !== card.id) || blobs[0];
  const pick = new Uint8Array(m.length);
  if (obj) for (let p = 0; p < m.length; p++) pick[p] = lab[p] === obj.id ? 1 : 0;
  return { pick, card };
}

// Background reachable from the border stays background; everything else becomes object.
function fillHoles(m, w, h) {
  const seen = new Uint8Array(m.length), stack = new Int32Array(m.length);
  let top = 0;
  const push = (p) => { if (!m[p] && !seen[p]) { seen[p] = 1; stack[top++] = p; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (top) {
    const p = stack[--top], x = p % w, y = (p / w) | 0;
    if (x > 0) push(p - 1); if (x < w - 1) push(p + 1); if (y > 0) push(p - w); if (y < h - 1) push(p + w);
  }
  for (let i = 0; i < m.length; i++) if (!m[i] && !seen[i]) m[i] = 1;
}

// Moore-neighbour tracing of the blob's outer boundary (pixel centres), clockwise in image coordinates.
function traceBoundary(m, w, h) {
  const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x] === 1;
  let sx = -1, sy = -1;
  for (let y = 0; y < h && sx < 0; y++) for (let x = 0; x < w; x++) if (at(x, y)) { sx = x; sy = y; break; }
  if (sx < 0) return [];
  const DX = [1, 1, 0, -1, -1, -1, 0, 1], DY = [0, 1, 1, 1, 0, -1, -1, -1];
  const pts = [[sx, sy]];
  let x = sx, y = sy, dir = 7;
  for (let guard = 0; guard < w * h * 4; guard++) {
    let found = false;
    for (let k = 0; k < 8; k++) {
      const d = (dir + 6 + k) % 8;                 // start looking from the back-left
      const nx = x + DX[d], ny = y + DY[d];
      if (at(nx, ny)) { x = nx; y = ny; dir = d; found = true; break; }
    }
    if (!found) break;                              // a single pixel
    if (x === sx && y === sy) break;
    pts.push([x, y]);
  }
  return pts;
}

// Ramer-Douglas-Peucker on a closed outline (split at the two points furthest apart).
function simplifyClosed(pts, eps) {
  let a = 0, b = 0, best = -1;
  for (let i = 0; i < pts.length; i += Math.max(1, (pts.length / 200) | 0)) {
    for (let j = i + 1; j < pts.length; j += Math.max(1, (pts.length / 200) | 0)) {
      const d = (pts[i][0] - pts[j][0]) ** 2 + (pts[i][1] - pts[j][1]) ** 2;
      if (d > best) { best = d; a = i; b = j; }
    }
  }
  const first = pts.slice(a, b + 1), second = pts.slice(b).concat(pts.slice(0, a + 1));
  const s1 = rdp(first, eps), s2 = rdp(second, eps);
  return s1.slice(0, -1).concat(s2.slice(0, -1));
}
function rdp(pts, eps) {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  const L = Math.hypot(bx - ax, by - ay) || 1;
  let idx = 0, dmax = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L;
    if (d > dmax) { dmax = d; idx = i; }
  }
  if (dmax <= eps) return [pts[0], pts[pts.length - 1]];
  const l = rdp(pts.slice(0, idx + 1), eps), r = rdp(pts.slice(idx), eps);
  return l.slice(0, -1).concat(r);
}

function signedArea(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}
function dedupe(p) {
  const out = [];
  for (const q of p) { const l = out[out.length - 1]; if (!l || Math.hypot(l[0] - q[0], l[1] - q[1]) > 1e-4) out.push(q); }
  if (out.length > 3 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 1e-4) out.pop();
  return out;
}

// The object alone, turned onto its long axis (long side horizontal), cropped, transparent around it.
function makeCutout(src, mask, w, h, mx, my, theta) {
  const a = document.createElement('canvas'); a.width = w; a.height = h;
  const ax = a.getContext('2d');
  ax.drawImage(src, 0, 0);
  const img = ax.getImageData(0, 0, w, h);
  for (let i = 0; i < w * h; i++) img.data[4 * i + 3] = mask[i] ? 255 : 0;
  ax.putImageData(img, 0, 0);
  // bounding box after rotation
  const ca = Math.cos(theta), sa = Math.sin(theta);
  let lo = Infinity, hi = -Infinity, ylo = Infinity, yhi = -Infinity;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) {
    const dx = x - mx, dy = y - my, u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
    if (u < lo) lo = u; if (u > hi) hi = u; if (v < ylo) ylo = v; if (v > yhi) yhi = v;
  }
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.ceil(hi - lo + 2)); out.height = Math.max(1, Math.ceil(yhi - ylo + 2));
  const o = out.getContext('2d');
  o.translate(-lo + 1, -ylo + 1);
  o.rotate(-theta);
  o.translate(-mx, -my);
  o.drawImage(a, 0, 0);
  return out;
}

function makeOverlay(src, poly, card) {
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0);
  x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(0, 0, c.width, c.height);
  x.strokeStyle = '#ff4fa3'; x.lineWidth = 2.5; x.lineJoin = 'round';
  x.beginPath();
  poly.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
  x.closePath(); x.stroke();
  if (card) {                                   // the reference card, outlined in its own colour
    const ca = Math.cos(card.th), sa = Math.sin(card.th);
    const P = (u, v) => [card.mx + u * ca - v * sa, card.my + u * sa + v * ca];
    x.strokeStyle = '#7fd6ff'; x.lineWidth = 2;
    x.beginPath();
    [[card.ulo, card.vlo], [card.uhi, card.vlo], [card.uhi, card.vhi], [card.ulo, card.vhi]].forEach(([u, v], i) => {
      const [a, b] = P(u, v); i ? x.lineTo(a, b) : x.moveTo(a, b);
    });
    x.closePath(); x.stroke();
    const [ta, tb] = P(card.ulo, card.vlo);
    x.fillStyle = '#7fd6ff'; x.font = '600 12px system-ui'; x.fillText('card 8.56 cm', ta, tb - 5);
  }
  return c;
}
