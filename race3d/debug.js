// ?debug overlay: fps, slow frames, worst frame ms, draw calls, triangles (all passes), plus extra lines from
// other modules (e.g. cheats left in the bag). Updated at 4 Hz; the frame timer itself never allocates.
export const DEBUG = new URLSearchParams(location.search).has('debug');

export function createDebug(renderer) {
  const box = document.getElementById('debug');
  if (DEBUG) box.style.display = 'block';
  const extras = [];
  let last = performance.now(), worst = 0, worstWindow = 0, windowT = 0, acc = 0;
  let calls = 0, tris = 0, frames = 0, skip = 1;

  // Call once per frame, after rendering.
  function frame(dt, stats) {
    const now = performance.now(), ms = now - last;
    last = now;
    if (skip > 0) { skip--; return; } // the first frame after loading includes the hand-off gap
    if (ms > worst) worst = ms;
    if (ms > worstWindow) worstWindow = ms;
    calls = renderer.info.render.calls; tris = renderer.info.render.triangles; frames = renderer.info.render.frame;
    windowT += dt;
    if (!DEBUG) return;
    acc += dt;
    if (acc < 0.25) return;
    acc = 0;
    let text = `fps          ${stats.fps}\nslow frames  ${stats.slowFrames}\nworst frame  ${worstWindow.toFixed(1)} ms (last 2 s)\n`
      + `worst ever   ${worst.toFixed(1)} ms\ndraw calls   ${calls}\ntriangles    ${tris}\n`
      + `geometries   ${renderer.info.memory.geometries}\ntextures     ${renderer.info.memory.textures}`;
    for (const f of extras) text += '\n' + f();
    box.textContent = text;
    if (windowT >= 2) { windowT = 0; worstWindow = 0; }
  }
  function resetWorst() { worst = 0; worstWindow = 0; skip = 1; last = performance.now(); }
  function snapshot(stats) {
    return { fps: stats.fps, slowFrames: stats.slowFrames, worstMs: +worst.toFixed(1), calls, triangles: tris, frames };
  }
  return { frame, resetWorst, snapshot, addLine: (f) => extras.push(f) };
}
