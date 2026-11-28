// The seagull fly-by from pulfrich_eight_30deg_seagull_zoom.mp4, ported to Canvas 2D.
// In the video its screen path was hand-tuned pixels. Here its sideways speed comes only from shared/depth.js:
// its depth ramps smoothly from just behind the screen to well in front, and velocityForDepth gives the speed,
// so it accelerates forward and pops out of the screen. Its size grows as in the video (1/distance linear in time).
import { cam } from './camera.js';
import { velocityForDepth, rightwardInFrontSign, cmToPx } from '../shared/depth.js';

const RAMP_S = 4;                // seconds for the depth to ramp up
const Z_FAR = 60, Z_NEAR = 3.2;  // metres: drawn size only
const DEPTH_FROM = 0.3, DEPTH_TO = 4.5;   // starts just in front of the screen and keeps coming
const X_START = 0.06;            // fraction of the screen width where it appears
const TAU = Math.PI * 2;

export function createGull() {
  const g = {
    active: false, k: 0, x: 0, y: 0, zCm: 0, size: 0, t: 0,
    start() { g.active = true; g.k = 0; g.t = 0; g.x = cam.w * X_START; g.zCm = DEPTH_FROM; },
    update(dt, cfg) {
      if (!g.active) return;
      g.t += dt;
      const r = Math.min(1, g.t / RAMP_S);
      g.zCm = DEPTH_FROM + (DEPTH_TO - DEPTH_FROM) * r * r * (3 - 2 * r);
      // forward (+x in the world frame) is the direction that reads as in front
      const vFwd = velocityForDepth(g.zCm, cfg) * rightwardInFrontSign(cfg);
      g.x += cmToPx(vFwd, cfg) * dt;
      // Size and height follow progress across the screen, so it is always close and big as it leaves,
      // whatever the screen width and eye delay.
      const x0 = cam.w * X_START;
      let k = (g.x - x0) / (cam.w - x0);
      k = k < 0 ? 0 : k > 1 ? 1 : k;
      g.k = k;
      const Z = 1 / (1 / Z_FAR + (1 / Z_NEAR - 1 / Z_FAR) * Math.pow(k, 1.6));
      g.size = cam.F / Z;                                         // px per metre
      g.y = cam.h * (0.30 - 0.20 * Math.pow(k, 1.5)) + cam.h * 0.015 * Math.sin(k * 9 + 1);
      if (g.x - 1.2 * g.size > cam.w || g.t > 12) g.active = false;
    },
    draw(ctx) {
      if (!g.active) return;
      const s = g.size, t = g.t;
      const glide = (t % 2.2) > 1.3;
      const flap = glide ? 0.25 : Math.sin(((t * 3.4) % 1) * TAU);
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(-0.12 - 0.15 * g.k);
      const span = 0.72 * s;
      for (let side = -1; side <= 1; side += 2) {
        const lift = flap * 0.45 * span * (side === 1 ? 1 : 0.8);
        const tipY = -lift - 0.10 * span;
        const rootX = 0.05 * s;
        const ex = rootX - 0.05 * s, ey = -lift * 0.55 - 0.05 * span * side;
        const tx = rootX - 0.42 * s, ty = tipY + side * 0.12 * span;
        ctx.fillStyle = side === -1 ? '#949aa3' : '#b8bfcc';
        ctx.beginPath();
        ctx.moveTo(rootX + 0.10 * s, 0);
        ctx.bezierCurveTo(ex + 0.12 * s, ey - 0.02 * s, tx + 0.25 * s, ty - 0.06 * s, tx, ty);
        ctx.bezierCurveTo(tx + 0.12 * s, ty + 0.08 * s, ex - 0.05 * s, ey + 0.12 * s, rootX - 0.12 * s, 0.02 * s);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#141419';
        ctx.beginPath();
        ctx.moveTo(tx, ty); ctx.lineTo(tx + 0.12 * s, ty + 0.02 * s - lift * 0.08); ctx.lineTo(tx + 0.08 * s, ty + 0.07 * s);
        ctx.closePath(); ctx.fill();
        if (side === -1) {
          ctx.fillStyle = '#f7f7f5';
          ctx.beginPath(); ctx.ellipse(0, 0, 0.22 * s, 0.22 * s * 0.38, 0, 0, TAU); ctx.fill();
          ctx.beginPath();
          ctx.moveTo(-0.18 * s, -0.02 * s); ctx.lineTo(-0.32 * s, -0.05 * s); ctx.lineTo(-0.30 * s, 0.05 * s); ctx.lineTo(-0.18 * s, 0.04 * s);
          ctx.closePath(); ctx.fill();
          ctx.beginPath(); ctx.arc(0.21 * s, -0.04 * s, 0.075 * s, 0, TAU); ctx.fill();
          ctx.fillStyle = '#fac726';
          ctx.beginPath(); ctx.moveTo(0.27 * s, -0.05 * s); ctx.lineTo(0.36 * s, -0.03 * s); ctx.lineTo(0.27 * s, -0.015 * s); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#0d0d0f';
          ctx.beginPath(); ctx.arc(0.235 * s, -0.06 * s, 0.013 * s, 0, TAU); ctx.fill();
        }
      }
      ctx.restore();
    },
  };
  return g;
}
