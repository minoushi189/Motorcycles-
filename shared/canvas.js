// Full-window canvas, sharp on high-DPI screens. Press F for fullscreen.
export function fullscreenCanvas(background = '#111') {
  document.body.style.margin = '0';
  document.body.style.background = background;
  document.body.style.overflow = 'hidden';
  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    canvas.style.width = innerWidth + 'px';
    canvas.style.height = innerHeight + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  addEventListener('resize', resize);
  resize();
  addEventListener('keydown', (e) => {
    if (e.key === 'f' || e.key === 'F') {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen?.();
    }
  });
  return { canvas, ctx, get w() { return innerWidth; }, get h() { return innerHeight; } };
}
