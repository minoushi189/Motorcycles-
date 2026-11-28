// Pulfrich depth maths. Units: cm and seconds. z > 0 = in front of the screen (towards the judge), z < 0 = behind.
//
// The filtered eye sees the scene eyeDelayMs late. A sideways-moving object is therefore seen at two
// positions, gap = |v| * delay apart, and the brain reads that gap as depth:
//   in front: gap = e * z / (D - z)      behind: gap = e * |z| / (D + |z|)
// Direction decides front/behind: with the filter on the LEFT eye, leftward motion appears in front.

// +1 if rightward motion appears in front for this filter eye, otherwise -1.
export function rightwardInFrontSign(cfg) {
  return cfg.filterEye === 'right' ? 1 : -1;
}

export function gapForDepth(zCm, cfg) {
  const e = cfg.eyeGapCm, D = cfg.viewDistCm, z = Math.abs(zCm);
  return zCm >= 0 ? (e * z) / (D - z) : (e * z) / (D + z);
}

// Signed sideways screen velocity (cm/s, + = rightward) that makes an object appear at depth zCm.
export function velocityForDepth(zCm, cfg) {
  if (zCm === 0) return 0;
  const speed = gapForDepth(zCm, cfg) / (cfg.eyeDelayMs / 1000);
  return speed * Math.sign(zCm) * rightwardInFrontSign(cfg);
}

// Depth (cm) produced by a signed sideways velocity (cm/s). Inverse of velocityForDepth.
export function depthForVelocity(vCmPerS, cfg) {
  if (vCmPerS === 0) return 0;
  const e = cfg.eyeGapCm, D = cfg.viewDistCm;
  const g = Math.abs(vCmPerS) * (cfg.eyeDelayMs / 1000);
  const inFront = Math.sign(vCmPerS) * rightwardInFrontSign(cfg) > 0;
  if (inFront) return (g * D) / (e + g);
  return g >= e ? -10 * D : -(g * D) / (e - g);
}

export const cmToPx = (cm, cfg) => cm * cfg.pxPerCm;
export const pxToCm = (px, cfg) => px / cfg.pxPerCm;

// Sanity check (matches the team's worked example): 4 cm in front at 12 ms needs about 46 cm/s sideways.
export function selfTest(cfg) {
  const c = { ...cfg, eyeDelayMs: 12, viewDistCm: 50, eyeGapCm: 6.3, filterEye: 'right' };
  const v = velocityForDepth(4, c);
  const back = depthForVelocity(v, c);
  return { v: +v.toFixed(1), back: +back.toFixed(2), ok: Math.abs(v - 45.7) < 0.5 && Math.abs(back - 4) < 0.01 };
}
