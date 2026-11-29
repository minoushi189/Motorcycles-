// Image-space broomhead tracker: a line-for-line port of broom_track.py (same settings, same behaviour,
// checked by test_broom_track.mjs against the same cases as test_broom_track.py). No DOM, no detector.
// Units: image pixels and seconds; velocity is horizontal px/s, positive to the right.

export class Box {
  constructor(x1, y1, x2, y2) { this.x1 = x1; this.y1 = y1; this.x2 = x2; this.y2 = y2; }
  get size() { return [this.x2 - this.x1, this.y2 - this.y1]; }
  get center() { return [(this.x1 + this.x2) / 2, (this.y1 + this.y2) / 2]; }
  get area() { const [w, h] = this.size; return Math.max(0, w) * Math.max(0, h); }
  intersection(o) {
    return new Box(Math.max(this.x1, o.x1), Math.max(this.y1, o.y1), Math.min(this.x2, o.x2), Math.min(this.y2, o.y2));
  }
  // Detector coordinates close to the image boundary can be clipped.
  edges(frame) { return [this.x1 <= 2, this.y1 <= 2, this.x2 >= frame.x2 - 2, this.y2 >= frame.y2 - 2]; }
  static centered(x, y, w, h) { return new Box(x - w / 2, y - h / 2, x + w / 2, y + h / 2); }
}

export class Detection { constructor(box, confidence) { this.box = box; this.confidence = confidence; } }

export const DEFAULTS = Object.freeze({
  confidence: 0.45, exitFraction: 0.25, hold: 0.20, rearmFraction: 0.60, predictionLimit: 0.35, velocityWindow: 0.15,
});

export function overlap(a, b) {
  const common = a.intersection(b).area;
  const union = a.area + b.area - common;
  return union ? common / union : 0;
}

export function partialCenter(lo, hi, clippedLo, clippedHi, extent, predicted) {
  if (clippedLo && clippedHi) return predicted;
  if (clippedLo) return hi - extent / 2;
  if (clippedHi) return lo + extent / 2;
  return (lo + hi) / 2;
}

function median(values) {
  const s = [...values].sort((a, b) => a - b), n = s.length, m = n >> 1;
  return n % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const any = (a) => a.some(Boolean);

export class Tracker {
  constructor(settings = {}) {
    this.settings = { ...DEFAULTS, ...settings };
    this.resetMotion();
    this.zeroX = null;
    this.alert = false;
    this.lastFrame = null;
  }

  resetMotion() {
    this.box = null;
    this.samples = [];          // [t, x, y, weight]
    this.sizes = [];            // recent full-box sizes (max 5)
    this.lastDetection = null;
    this.velocity = null;       // [vx, vy]
    this.belowSince = null;
    this.returnFrames = 0;
  }

  zero(estimate) {
    if (estimate.state === 'detected') { this.zeroX = estimate.box.center[0]; return true; }
    return false;
  }

  associate(detections, frame, predicted) {
    const candidates = detections.filter((d) => d.confidence >= this.settings.confidence && d.box.area > 0);
    if (predicted === null) {
      let best = null;
      for (const d of candidates) if (!any(d.box.edges(frame)) && (best === null || d.confidence > best.confidence)) best = d;
      return best;
    }
    const expected = predicted.intersection(frame);
    const scale = Math.hypot(...predicted.size);
    const [px, py] = predicted.center;
    let best = null, bestScore = -Infinity;
    for (const d of candidates) {
      const [dx, dy] = this.measureCenter(d.box, frame, predicted);
      const distance = Math.hypot(dx - px, dy - py) / scale;
      const iou = overlap(expected, d.box);
      if (distance <= 1.0 && (iou >= 0.05 || distance <= 0.6)) {
        const score = 2 * iou - distance + 0.1 * d.confidence;
        if (score > bestScore) { bestScore = score; best = d; }
      }
    }
    return best;
  }

  measureCenter(box, frame, predicted) {
    if (predicted === null) return box.center;
    const [left, top, right, bottom] = box.edges(frame);
    const [w, h] = predicted.size, [x, y] = predicted.center;
    return [partialCenter(box.x1, box.x2, left, right, w, x), partialCenter(box.y1, box.y2, top, bottom, h, y)];
  }

  updateVelocity(now, x, y, weight) {
    this.samples.push([now, x, y, weight]);
    while (this.samples.length > 2 && now - this.samples[0][0] > this.settings.velocityWindow) this.samples.shift();
    if (this.samples.length < 2) return;
    let total = 0, mean = 0;
    for (const [, , , w] of this.samples) total += w;
    for (const [t, , , w] of this.samples) mean += (t - now) * w;
    mean /= total;
    let variance = 0, sx = 0, sy = 0;
    for (const [t0, xs, ys, w] of this.samples) {
      const t = t0 - now - mean;
      variance += t * t * w; sx += t * xs * w; sy += t * ys * w;
    }
    this.velocity = [sx / variance, sy / variance];
  }

  nearOutwardEdge(box, frame) {
    if (this.velocity === null) return false;
    const [vx, vy] = this.velocity, [w, h] = box.size;
    return (vx < 0 && box.x1 <= w / 4) || (vx > 0 && box.x2 >= frame.x2 - w / 4)
      || (vy < 0 && box.y1 <= h / 4) || (vy > 0 && box.y2 >= frame.y2 - h / 4);
  }

  update(now, width, height, detections) {
    const S = this.settings;
    const dt = this.lastFrame !== null ? now - this.lastFrame : 0;
    if (dt <= 0 || dt > Math.max(0.5, S.predictionLimit)) this.resetMotion();
    this.lastFrame = now;
    const frame = new Box(0, 0, width, height);
    let predicted = this.box;
    const elapsed = this.lastDetection !== null ? now - this.lastDetection : 0;
    if (predicted !== null && elapsed > Math.max(S.predictionLimit, dt)) { this.resetMotion(); predicted = null; }
    if (predicted !== null && this.velocity !== null) {
      const [x, y] = predicted.center, [vx, vy] = this.velocity;
      predicted = Box.centered(x + vx * elapsed, y + vy * elapsed, ...predicted.size);
    }

    const detection = this.associate(detections, frame, predicted);
    let fullBox, state;
    if (detection !== null) {
      const clipped = any(detection.box.edges(frame));
      const [x, y] = this.measureCenter(detection.box, frame, predicted);
      let size;
      if (clipped) size = predicted.size;
      else {
        this.sizes.push(detection.box.size);
        if (this.sizes.length > 5) this.sizes.shift();
        size = [median(this.sizes.map((s) => s[0])), median(this.sizes.map((s) => s[1]))];
      }
      this.box = Box.centered(x, y, ...size);
      this.lastDetection = now;
      this.updateVelocity(now, x, y, clipped ? 0.35 : 1.0);
      fullBox = this.box;
      state = clipped ? 'clipped' : 'detected';
    } else if (predicted !== null && elapsed <= S.predictionLimit && this.nearOutwardEdge(this.box, frame)) {
      fullBox = predicted;
      state = 'predicted';
    } else {
      this.resetMotion();
      return { state: 'lost', detection: null, box: null, visibility: null, velocity: null, alert: this.alert, newAlert: false };
    }

    const visibility = fullBox.intersection(frame).area / fullBox.area;
    let newAlert = false;
    if (visibility <= S.exitFraction) {
      if (this.belowSince === null) this.belowSince = now;
      if (!this.alert && now - this.belowSince >= S.hold - 1e-9) this.alert = newAlert = true;
    } else this.belowSince = null;

    if (this.alert && detection !== null && visibility >= S.rearmFraction) {
      this.returnFrames += 1;
      if (this.returnFrames >= 2) { this.alert = false; this.returnFrames = 0; }
    } else this.returnFrames = 0;

    const velocity = this.velocity !== null ? this.velocity[0] : null;
    return { state, detection, box: fullBox, visibility, velocity, alert: this.alert, newAlert };
  }
}
