// Rowing strokes from MediaPipe Pose landmarks. Pure (no DOM), so it can be tested on its own.
//
// Signal: the wrists relative to the shoulders (both arms averaged, whichever are visible), in torso lengths so it
// doesn't matter how far the rower is from the camera. Rowing moves the hands back and forth along one line; that
// line is found from the motion itself (principal axis of the recent wrist positions), so the phone can be side-on
// (best), diagonal or in front. One stroke = the hands coming back past the middle towards the body (the drive),
// with hysteresis so jitter never counts. Power = how long the last stroke was. No allocations per frame.
//
//   const det = createStrokeDetector({ onStroke(power, rateSpm, info) {...}, ...options });
//   det.update(tSeconds, landmarks /* 33 NormalizedLandmark */, aspect /* video width / height */);
//   det.set({ minSwing: 0.2 });   // the tuning dials (tracker/settings.js) change these while it runs
//
// info = { t (the stroke's time, s, this device's clock), swing (torso lengths), need (the smallest swing that counts
// right now) }. onMiss(reason, info) when the hands went back and forth but it didn't count ('too-fast').

const L_SH = 11, R_SH = 12, L_WR = 15, R_WR = 16, L_HIP = 23, R_HIP = 24;

export const DETECTOR_DEFAULTS = Object.freeze({
  minIntervalS: 0.6,       // 100 strokes a minute at most
  minSwing: 0.15,          // torso lengths end to end (a real stroke is 0.3+): smaller movements are never strokes
  fullStroke: 0.8,         // torso lengths end to end = power 1
  hysteresis: 0.4,         // past the middle by this share of the usual swing before a side counts (ignores wobble)
  smoothS: 0.08,           // s: smoothing of the hand position
  minVisibility: 0.5,      // MediaPipe's visibility a shoulder and wrist need to be used
});

export function createStrokeDetector({ onStroke = () => {}, onMiss = () => {}, ...options } = {}) {
  const o = { ...DETECTOR_DEFAULTS };
  set(options);
  function set(opts) {
    for (const k in DETECTOR_DEFAULTS) if (Number.isFinite(opts?.[k])) o[k] = opts[k];
  }
  const info = { t: 0, swing: 0, need: 0 };
  let lastT = -1, lostT = 0;
  let scale = 0;                               // torso length in image units (smoothed)
  let fx = 0, fy = 0, fInit = false;           // smoothed hand position (torso units, relative to shoulders)
  let mx = 0, my = 0;                          // running mean of it
  let cxx = 0, cxy = 0, cyy = 0;               // running covariance
  let ax = 1, ay = 0;                          // principal axis (unit)
  let amp = 0;                                 // running mean |s|
  let pulledSign = 0;                          // +1/-1: which end of the axis is near the body
  let state = 0;                               // +1 pulled in, -1 reached out, 0 unknown
  let sMin = 0, sMax = 0;                      // extent of this stroke
  let lastStrokeT = -1, rate = 0, count = 0, seen = false;
  let signal = 0, threshold = 0;               // for a live meter: hand position along the stroke line, and h

  function reset() {
    fInit = false; state = 0; amp = 0; cxx = cxy = cyy = 0; pulledSign = 0; signal = threshold = 0;
  }

  function update(t, lm, aspect = 1) {
    const dt = lastT < 0 ? 1 / 30 : Math.min(0.2, Math.max(0.001, t - lastT));
    lastT = t;

    // ---- hands relative to shoulders, averaged over the visible arms ----
    let rx = 0, ry = 0, arms = 0;
    const VIS = o.minVisibility;
    if (lm && lm.length > R_HIP) {
      if (lm[L_WR].visibility > VIS && lm[L_SH].visibility > VIS) {
        rx += (lm[L_WR].x - lm[L_SH].x) * aspect; ry += lm[L_WR].y - lm[L_SH].y; arms++;
      }
      if (lm[R_WR].visibility > VIS && lm[R_SH].visibility > VIS) {
        rx += (lm[R_WR].x - lm[R_SH].x) * aspect; ry += lm[R_WR].y - lm[R_SH].y; arms++;
      }
    }
    seen = arms > 0;
    if (!seen) {
      lostT += dt;
      if (lostT > 0.5) reset();                // lost the rower: start again rather than invent a stroke
      return;
    }
    lostT = 0;
    rx /= arms; ry /= arms;

    // ---- torso length for scale: shoulders to hips, else from shoulder width ----
    const sx = (lm[L_SH].x + lm[R_SH].x) * 0.5 * aspect, sy = (lm[L_SH].y + lm[R_SH].y) * 0.5;
    let torso = 0;
    if (lm[L_HIP].visibility > VIS || lm[R_HIP].visibility > VIS) {
      const hx = (lm[L_HIP].x + lm[R_HIP].x) * 0.5 * aspect, hy = (lm[L_HIP].y + lm[R_HIP].y) * 0.5;
      torso = Math.hypot(hx - sx, hy - sy);
    }
    if (torso < 0.02) torso = Math.hypot((lm[L_SH].x - lm[R_SH].x) * aspect, lm[L_SH].y - lm[R_SH].y) * 1.4;
    if (torso < 0.02) torso = scale || 0.3;   // side-on, shoulders overlap: keep the last scale
    scale = scale ? scale + (torso - scale) * Math.min(1, dt / 2) : torso;
    rx /= scale; ry /= scale;

    // ---- smooth, then running mean / covariance / principal axis ----
    if (!fInit) { fx = mx = rx; fy = my = ry; fInit = true; }
    const kf = o.smoothS > 0.001 ? Math.min(1, dt / o.smoothS) : 1, km = Math.min(1, dt / 2), kc = Math.min(1, dt / 3);
    fx += (rx - fx) * kf; fy += (ry - fy) * kf;
    mx += (fx - mx) * km; my += (fy - my) * km;
    const dx = fx - mx, dy = fy - my;
    cxx += (dx * dx - cxx) * kc; cxy += (dx * dy - cxy) * kc; cyy += (dy * dy - cyy) * kc;

    // largest eigenvector of [[cxx cxy][cxy cyy]]; keep its sign steady so s doesn't flip
    const tr = cxx + cyy, det = cxx * cyy - cxy * cxy;
    const l1 = tr / 2 + Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
    let ex = cxy, ey = l1 - cxx;
    if (Math.abs(ex) + Math.abs(ey) < 1e-9) { ex = cxx >= cyy ? 1 : 0; ey = cxx >= cyy ? 0 : 1; }
    const en = Math.hypot(ex, ey);
    ex /= en; ey /= en;
    if (ex * ax + ey * ay < 0) { ex = -ex; ey = -ey; }
    ax = ex; ay = ey;

    const s = dx * ax + dy * ay;               // position along the stroke line
    amp += (Math.abs(s) - amp) * kc;

    // the body (shoulders, s at the origin of r) is on the side of the axis opposite the mean hand position
    const side = -(mx * ax + my * ay);
    if (Math.abs(side) > 0.1) pulledSign = side > 0 ? 1 : -1;
    if (!pulledSign) return;

    if (s < sMin) sMin = s;
    if (s > sMax) sMax = s;
    const h = Math.max(o.minSwing / 2, o.hysteresis * amp);
    const p = s * pulledSign;
    signal = p; threshold = h;
    if (p > h && state !== 1) {
      const swing = sMax - sMin;
      const prevState = state;
      state = 1;
      sMin = sMax = s;
      if (prevState === -1 && swing >= o.minSwing) {
        info.t = t; info.swing = swing; info.need = Math.max(o.minSwing, 2 * h);
        if (lastStrokeT >= 0 && t - lastStrokeT < o.minIntervalS) { onMiss('too-fast', info); return; }
        if (lastStrokeT >= 0) {
          const spm = 60 / (t - lastStrokeT);
          rate = rate ? rate * 0.5 + spm * 0.5 : spm;
        }
        lastStrokeT = t;
        count++;
        const power = Math.max(0.15, Math.min(1, swing / o.fullStroke));
        onStroke(power, rate, info);
      }
    } else if (p < -h && state !== -1) {
      state = -1;
    }
  }

  return {
    update,
    reset,
    set,
    get options() { return o; },
    get seen() { return seen; },
    // live meter: hand position along the stroke line (torso lengths, + = pulled in), the threshold either side of
    // the middle, and whether the detector knows yet which end is the body
    get signal() { return signal; },
    get threshold() { return threshold; },
    get ready() { return pulledSign !== 0 && seen; },
    get count() { return count; },
    get rateSpm() { return lastStrokeT >= 0 && lastT - lastStrokeT < 5 ? rate : 0; },
  };
}
