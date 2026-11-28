// Time-based animation loop. update(dt, tSeconds, stats) runs once per frame.
// stats.slowFrames counts frames over 25 ms: every slow frame breaks the 3D illusion, so keep it at 0.
export function startLoop(update) {
  const stats = { fps: 0, slowFrames: 0 };
  let last = performance.now(), frames = 0, acc = 0;
  function frame(now) {
    const raw = now - last;
    if (raw > 25) stats.slowFrames++;
    const dt = Math.min(raw / 1000, 0.05);
    last = now;
    frames++; acc += dt;
    if (acc >= 0.5) { stats.fps = Math.round(frames / acc); frames = 0; acc = 0; }
    update(dt, now / 1000, stats);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return stats;
}
