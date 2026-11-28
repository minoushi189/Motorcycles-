// STARTER (Person B replaces this with the real race).
// Shows the core idea working end to end: three test boats drift sideways at the exact speeds that put them
// 4 cm in front of the screen, on the screen, and 4 cm behind. Space = row (keyboard fallback) moves the
// player boat faster, so it comes towards you. Publishes 'race' state for reveal/.
import { loadConfig } from '../shared/config.js';
import { velocityForDepth, depthForVelocity, cmToPx, pxToCm } from '../shared/depth.js';
import { fullscreenCanvas } from '../shared/canvas.js';
import { startLoop } from '../shared/loop.js';
import { publish } from '../shared/channel.js';
import { createRowingInput } from '../shared/input.js';

const cfg = loadConfig();
const view = fullscreenCanvas('#0d1b26');
const rowing = createRowingInput();

// Test boats: fixed target depth → fixed sideways speed (direction chosen so the depth sign is right).
const boats = [
  { id: 'front', z: 4, color: '#e8e8e8', xCm: 0, yFrac: 0.40 },
  { id: 'screen', z: 0, color: '#7f8c8d', xCm: 10, yFrac: 0.50 },
  { id: 'behind', z: -4, color: '#5dade2', xCm: 20, yFrac: 0.60 },
];
// Player: speed 0..1 maps to depth from -3 cm (slow, behind) to +6 cm (fast, towards you).
const player = { id: 'player', xCm: 5, yFrac: 0.75, z: 0 };

let lastPublish = 0;

startLoop((dt, t, stats) => {
  const { ctx, w, h } = view;
  const widthCm = pxToCm(w, cfg);
  ctx.fillStyle = '#0d1b26';
  ctx.fillRect(0, 0, w, h);

  // Wrap helper keeps motion continuous and smooth (never jump mid-screen).
  const wrap = (xCm) => ((xCm % (widthCm + 20)) + widthCm + 20) % (widthCm + 20) - 10;

  for (const b of boats) {
    b.xCm = wrap(b.xCm + velocityForDepth(b.z, cfg) * dt);
    drawBoat(ctx, cmToPx(b.xCm, cfg), h * b.yFrac, b.color);
  }

  const s = rowing.update(dt);
  const targetZ = -3 + 9 * s;
  const v = targetZ === 0 ? 0 : velocityForDepth(targetZ, cfg);
  player.xCm = wrap(player.xCm + v * dt);
  player.z = depthForVelocity(v, cfg);
  drawBoat(ctx, cmToPx(player.xCm, cfg), h * player.yFrac, '#a3c1ad');

  ctx.fillStyle = '#8aa';
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText(`STARTER: white = 4 cm in front, grey = on screen, blue = 4 cm behind. Green = you (Space to row).`, 16, 24);
  ctx.fillText(`Your speed ${(s * 100).toFixed(0)}% → depth ${player.z.toFixed(1)} cm   input: ${rowing.source}   FPS ${stats.fps}   slow frames ${stats.slowFrames}`, 16, 44);

  if (t - lastPublish > 1 / 15) {
    lastPublish = t;
    publish('race', {
      widthCm,
      objects: [...boats, player].map((o) => ({ id: o.id, xCm: o.xCm, zCm: o.z })),
    });
  }
});

function drawBoat(ctx, x, y, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, 60, 9, 0, 0, Math.PI * 2);
  ctx.fill();
}
