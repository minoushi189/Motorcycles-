// Running into Oxford: a crunch you hear and a hit you see.
//   - sound: synthesized with Web Audio (no files, offline): a low thud, a wooden crunch, a few sharp cracks and a
//     splash. Browsers only allow sound after a key press or click on the page, so the audio starts on the first one
//     (Space does it); a race started only by the phone camera stays silent until then.
//   - picture (front layer, at the point of contact): a white-hot starburst that grows and fades, splinters and spray
//     flying out and falling back, and a short red flash around the screen's edges. No text (it would fight the depth).
// Everything is allocated up front: trigger() only resets numbers, update()/draw() allocate nothing.
const N = 56;                       // particles
const BURST_S = 0.55, FLASH_S = 0.45;
const SPIKES = 14;

export function createCrash() {
  const px = new Float32Array(N), py = new Float32Array(N), vx = new Float32Array(N), vy = new Float32Array(N);
  const life = new Float32Array(N), size = new Float32Array(N), kind = new Uint8Array(N);   // kind 0 spray, 1 splinter
  const spike = new Float32Array(SPIKES * 2);                                                // outer/inner radius factors
  let age = 99, cx = 0, cy = 0, scale = 1, edge = null;

  // ---- sound ----
  let ac = null, noise = null;
  const unlock = () => {
    if (!ac) {
      try {
        ac = new AudioContext();
        noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      } catch { ac = null; return; }
    }
    if (ac.state === 'suspended') ac.resume();
  };
  for (const ev of ['keydown', 'pointerdown', 'touchstart']) addEventListener(ev, unlock, { passive: true });

  function noiseHit(t0, dur, filter, f0, f1, q, gain, out) {
    const src = ac.createBufferSource(); src.buffer = noise;
    const flt = ac.createBiquadFilter(); flt.type = filter; flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, t0); flt.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(flt).connect(g).connect(out);
    src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.02);
  }
  function sound(strength) {
    if (!ac || ac.state !== 'running') return;
    const t = ac.currentTime + 0.01, out = ac.createGain();
    out.gain.value = 0.6 + 0.4 * strength;
    out.connect(ac.destination);
    // thud: a falling low sine
    const o = ac.createOscillator(), og = ac.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.3);
    og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.9, t + 0.006); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(og).connect(out); o.start(t); o.stop(t + 0.5);
    noiseHit(t, 0.38, 'bandpass', 1400, 500, 0.9, 0.8, out);                 // the crunch of hull on hull
    for (let i = 0; i < 4; i++) noiseHit(t + 0.02 + Math.random() * 0.14, 0.05, 'highpass', 2500, 1800, 0.7, 0.5, out);   // cracks
    noiseHit(t + 0.06, 0.8, 'lowpass', 3200, 500, 0.5, 0.35, out);           // the splash
  }

  // ---- picture ----
  function resize(w, h) {
    // the red edge flash, drawn once at half size and scaled up when shown
    edge = document.createElement('canvas');
    edge.width = Math.max(1, Math.round(w / 2)); edge.height = Math.max(1, Math.round(h / 2));
    const x = edge.getContext('2d'), W = edge.width, H = edge.height;
    const g = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.72);
    g.addColorStop(0, 'rgba(255,60,40,0)'); g.addColorStop(1, 'rgba(255,60,40,0.55)');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  }

  // (x, y): screen px of the contact (in the unmirrored world frame); s: px per metre there; strength 0..1
  function trigger(x, y, s, strength = 1) {
    age = 0; cx = x; cy = y; scale = s;
    for (let i = 0; i < SPIKES; i++) { spike[2 * i] = 0.75 + Math.random() * 0.5; spike[2 * i + 1] = 0.3 + Math.random() * 0.15; }
    for (let i = 0; i < N; i++) {
      const splinter = i % 3 === 0, a = -Math.PI * (0.08 + 0.84 * Math.random()), sp = s * (2 + Math.random() * (splinter ? 7 : 5));
      kind[i] = splinter ? 1 : 0;
      px[i] = x + (Math.random() - 0.5) * s * 0.6; py[i] = y - Math.random() * s * 0.3;
      vx[i] = Math.cos(a) * sp; vy[i] = Math.sin(a) * sp;
      life[i] = 0.5 + Math.random() * 0.6;
      size[i] = s * (splinter ? 0.12 + Math.random() * 0.12 : 0.05 + Math.random() * 0.08);
    }
    sound(strength);
  }

  function update(dt) {
    if (age > 3) return;
    age += dt;
    const gy = scale * 9.8;
    for (let i = 0; i < N; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      vy[i] += gy * dt;
      px[i] += vx[i] * dt; py[i] += vy[i] * dt;
    }
  }

  // world-frame part (starburst, particles): call inside the scene's mirror transform
  function draw(ctx) {
    if (age > 2) return;
    if (age < BURST_S) {
      const k = age / BURST_S, r = scale * (0.6 + 2.2 * Math.sqrt(k)), a = 1 - k;
      ctx.globalAlpha = a;
      for (let pass = 0; pass < 2; pass++) {
        const rr = pass ? r * 0.55 : r;
        ctx.fillStyle = pass ? '#ffffff' : '#ffd23a';
        ctx.beginPath();
        for (let i = 0; i < SPIKES; i++) {
          const t0 = (i / SPIKES) * Math.PI * 2, t1 = ((i + 0.5) / SPIKES) * Math.PI * 2;
          const ro = rr * spike[2 * i], ri = rr * spike[2 * i + 1] * 1.6;
          if (i) ctx.lineTo(cx + Math.cos(t0) * ro, cy + Math.sin(t0) * ro * 0.7);
          else ctx.moveTo(cx + Math.cos(t0) * ro, cy + Math.sin(t0) * ro * 0.7);
          ctx.lineTo(cx + Math.cos(t1) * ri, cy + Math.sin(t1) * ri * 0.7);
        }
        ctx.closePath(); ctx.fill();
      }
    }
    for (let i = 0; i < N; i++) {
      if (life[i] <= 0) continue;
      ctx.globalAlpha = Math.min(1, life[i] * 2.5);
      const s = size[i];
      if (kind[i]) { ctx.fillStyle = '#f4efe4'; ctx.fillRect(px[i] - s, py[i] - s * 0.25, s * 2, s * 0.5); }
      else { ctx.fillStyle = '#e8f4fb'; ctx.fillRect(px[i] - s / 2, py[i] - s / 2, s, s); }
    }
    ctx.globalAlpha = 1;
  }

  // the edge flash (same either way round): call outside the mirror transform
  function drawFlash(ctx, w, h) {
    if (age >= FLASH_S || !edge) return;
    ctx.globalAlpha = 1 - age / FLASH_S;
    ctx.drawImage(edge, 0, 0, w, h);
    ctx.globalAlpha = 1;
  }

  return { resize, trigger, update, draw, drawFlash, get active() { return age < 2; } };
}
