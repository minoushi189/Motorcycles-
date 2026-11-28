// ?debug overlay: fps, slow frames, worst frame ms, draw calls, triangles (all passes), plus extra lines from
// other modules (e.g. cheats left in the bag). Updated at 4 Hz; the frame timer itself never allocates.
export const DEBUG = new URLSearchParams(location.search).has('debug');

// GPU time per frame from WebGL timer queries (when the browser exposes them), ring of pending queries.
function gpuTimer(gl) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return null;
  const ring = [], N = 6;
  for (let i = 0; i < N; i++) ring.push({ q: gl.createQuery(), busy: false });
  let head = 0, active = null, last = 0, avg = 0, max = 0, maxWindow = 0;
  return {
    begin() {
      const slot = ring[head];
      if (slot.busy) return;                 // GPU is far behind; skip this frame
      gl.beginQuery(ext.TIME_ELAPSED_EXT, slot.q); active = slot;
    },
    end() {
      if (active) { gl.endQuery(ext.TIME_ELAPSED_EXT); active.busy = true; active = null; head = (head + 1) % N; }
      const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
      for (const slot of ring) {
        if (!slot.busy || !gl.getQueryParameter(slot.q, gl.QUERY_RESULT_AVAILABLE)) continue;
        const ms = gl.getQueryParameter(slot.q, gl.QUERY_RESULT) / 1e6;
        slot.busy = false;
        if (disjoint) continue;
        last = ms; avg = avg ? avg * 0.95 + ms * 0.05 : ms;
        if (ms > max) max = ms;
        if (ms > maxWindow) maxWindow = ms;
      }
    },
    read() { return { last, avg, max, maxWindow }; },
    resetWindow() { maxWindow = 0; },
  };
}

export function createDebug(renderer) {
  const box = document.getElementById('debug');
  const gpu = gpuTimer(renderer.getContext());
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
      + `geometries   ${renderer.info.memory.geometries}\ntextures     ${renderer.info.memory.textures}`
      + (gpu ? `\ngpu frame    ${gpu.read().avg.toFixed(1)} ms avg, ${gpu.read().maxWindow.toFixed(1)} max (2 s)` : '\ngpu frame    (timer not available)');
    for (const f of extras) text += '\n' + f();
    box.textContent = text;
    if (windowT >= 2) { windowT = 0; worstWindow = 0; gpu?.resetWindow(); }
  }
  function resetWorst() { worst = 0; worstWindow = 0; skip = 1; last = performance.now(); }
  function snapshot(stats) {
    const g = gpu ? gpu.read() : null;
    return { fps: stats.fps, slowFrames: stats.slowFrames, worstMs: +worst.toFixed(1), calls, triangles: tris, frames,
      gpuAvgMs: g ? +g.avg.toFixed(2) : null, gpuMaxMs: g ? +g.max.toFixed(2) : null };
  }
  return { frame, resetWorst, snapshot, addLine: (f) => extras.push(f),
    gpuBegin: () => gpu?.begin(), gpuEnd: () => gpu?.end(), gpuLast: () => (gpu ? gpu.read().last : 0) };
}
