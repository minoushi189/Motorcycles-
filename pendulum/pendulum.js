// Milestone 1: a ball swinging flat left-right. With the grey filter over one eye it should look like it
// swings round in a circle (in front of the screen one way, behind it the other). Swap eyes: it reverses.
import { loadConfig } from '../shared/config.js';
import { depthForVelocity, cmToPx, selfTest } from '../shared/depth.js';
import { fullscreenCanvas } from '../shared/canvas.js';
import { startLoop } from '../shared/loop.js';

const cfg = loadConfig();
const view = fullscreenCanvas('#111');
let amplitudeCm = 10, periodS = 2.0, showHud = true;

addEventListener('keydown', (e) => {
  if (e.key === 'ArrowUp') amplitudeCm = Math.min(25, amplitudeCm + 1);
  if (e.key === 'ArrowDown') amplitudeCm = Math.max(2, amplitudeCm - 1);
  if (e.key === 'ArrowRight') periodS = Math.min(5, +(periodS + 0.1).toFixed(1));
  if (e.key === 'ArrowLeft') periodS = Math.max(0.6, +(periodS - 0.1).toFixed(1));
  if (e.key === 'h' || e.key === 'H') showHud = !showHud;
});

const test = selfTest(cfg);

startLoop((dt, t, stats) => {
  const { ctx, w, h } = view;
  ctx.fillStyle = '#111';
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2, pivotY = h * 0.12, ballY = h * 0.62;
  const ampPx = cmToPx(amplitudeCm, cfg);
  const omega = (2 * Math.PI) / periodS;
  const x = cx + ampPx * Math.sin(omega * t);

  // Static reference post at the centre (still objects stay flat on the screen plane).
  ctx.fillStyle = '#555';
  ctx.fillRect(cx - 2, ballY + cmToPx(2, cfg), 4, h * 0.25);

  // String and ball.
  ctx.strokeStyle = '#666';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(cx, pivotY); ctx.lineTo(x, ballY); ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(x, ballY, cmToPx(1.2, cfg), 0, Math.PI * 2); ctx.fill();

  if (showHud) {
    const vMax = amplitudeCm * omega; // cm/s at the centre of the swing
    const zMax = Math.abs(depthForVelocity(vMax, cfg));
    ctx.fillStyle = '#9aa';
    ctx.font = '14px system-ui, sans-serif';
    const lines = [
      'Pulfrich pendulum: grey filter over ONE eye. Flat swing should look like a circle.',
      `Amplitude ${amplitudeCm} cm (Up/Down)   Period ${periodS} s (Left/Right)   H hide   F fullscreen`,
      `Peak speed ${vMax.toFixed(0)} cm/s → about ${zMax.toFixed(1)} cm of depth at ${cfg.eyeDelayMs} ms delay`,
      `FPS ${stats.fps}   slow frames ${stats.slowFrames}   depth self-test ${test.ok ? 'OK' : 'FAIL'} (${test.v} cm/s)`,
      `px/cm ${cfg.pxPerCm} (set properly in calibrate/)`,
    ];
    lines.forEach((s, i) => ctx.fillText(s, 16, 24 + i * 20));
  }
});
