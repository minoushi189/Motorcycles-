// STARTER (Person C expands). Open on the SECOND screen, same browser as the race.
// Left: what's actually on screen (flat). Right: top-down view of the depth the judge perceives.
import { fullscreenCanvas } from '../shared/canvas.js';
import { startLoop } from '../shared/loop.js';
import { subscribe } from '../shared/channel.js';

const view = fullscreenCanvas('#f4f1ea');
let state = null;
subscribe((m) => { if (m.type === 'race') state = m; });

startLoop(() => {
  const { ctx, w, h } = view;
  ctx.fillStyle = '#f4f1ea';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#222';
  ctx.font = '600 22px system-ui, sans-serif';
  ctx.fillText("What's on the screen", 24, 40);
  ctx.fillText('What your brain builds', w / 2 + 24, 40);
  ctx.strokeStyle = '#ccc';
  ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();

  if (!state) {
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText('Waiting for the race window (same browser)…', 24, 80);
    return;
  }
  const half = w / 2 - 48, sx = (xCm) => 24 + (xCm / state.widthCm) * half;
  const midY = h / 2, zScale = 20; // px per cm of depth on the top-down view

  // Left: flat, everything on one line (the screen).
  ctx.strokeStyle = '#999';
  ctx.beginPath(); ctx.moveTo(24, midY); ctx.lineTo(24 + half, midY); ctx.stroke();
  // Right: screen plane line; judge sits below it.
  const ox = w / 2 + 24;
  ctx.beginPath(); ctx.moveTo(ox, midY); ctx.lineTo(ox + half, midY); ctx.stroke();
  ctx.fillStyle = '#666';
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText('screen', ox + half - 50, midY - 8);
  ctx.fillText('you ↓ (in front)', ox, h - 20);

  for (const o of state.objects) {
    const color = o.id === 'player' ? '#2e8b57' : '#1f4e79';
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(sx(o.xCm), midY, 7, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(ox + (sx(o.xCm) - 24), midY + o.zCm * zScale, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillText(`${o.id} ${o.zCm.toFixed(1)} cm`, ox + (sx(o.xCm) - 24) + 10, midY + o.zCm * zScale + 4);
  }
});
