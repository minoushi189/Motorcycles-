// Single manifest of every asset path + the loader. Paths are relative to race3d/ (works on GitHub Pages).
//
// Only files listed in ../assets/index.json are requested, so a missing file never causes a 404:
// it silently gets a placeholder built in code. Regenerate the list after adding files:
//   python3 tools/scan_assets.py
import * as THREE from 'three';

// ---- Sky: change this one line to swap the look ('daylight' | 'golden'). ----
export const SKY = 'daylight';

export const HDRI = {
  daylight: '../assets/hdri/kloofendal_48d_partly_cloudy_puresky_2k.hdr', // CC0 Poly Haven daylight sky (suggested)
  golden: '../assets/hdri/venice_sunset_2k.hdr',                          // CC0 Poly Haven golden hour
};

export const FILES = {
  waterNormals: '../assets/textures/water/waternormals.jpg',
};

const ROOT = '../';

// Returns { textures: {...}, hdr: DataTexture|null, missing: [paths], present: Set }.
export async function loadAssets(onProgress = () => {}) {
  let present = new Set();
  try {
    const r = await fetch(ROOT + 'assets/index.json', { cache: 'no-cache' });
    if (r.ok) present = new Set((await r.json()).files.map((f) => '../' + f));
  } catch { /* no list: everything uses placeholders */ }

  const missing = [];
  const out = { textures: {}, hdr: null, missing, present };
  const jobs = [];

  // Textures.
  const texLoader = new THREE.TextureLoader();
  for (const [key, path] of Object.entries(FILES)) {
    if (present.has(path)) {
      jobs.push(texLoader.loadAsync(path).then((t) => { out.textures[key] = t; }));
    } else {
      missing.push(path);
      out.textures[key] = PLACEHOLDERS[key]?.() ?? null;
    }
  }
  // HDRI (loaded by the lighting module from phase 2 on).
  const hdrPath = HDRI[SKY];
  if (present.has(hdrPath)) {
    jobs.push(import('three/addons/loaders/HDRLoader.js')
      .then(({ HDRLoader }) => new HDRLoader().loadAsync(hdrPath))
      .then((t) => { out.hdr = t; }));
  } else missing.push(hdrPath);

  let done = 0;
  const total = Math.max(1, jobs.length);
  await Promise.all(jobs.map((j) => j.then(() => onProgress(++done / total))));
  onProgress(1);
  return out;
}

// ---------- Placeholders built in code ----------
const PLACEHOLDERS = {
  // Water normal map: sum of random sine waves, tileable (the approved look).
  waterNormals() {
    const size = 256;
    const c = document.createElement('canvas'); c.width = c.height = size;
    const ctx = c.getContext('2d'); const img = ctx.createImageData(size, size);
    const rnd = mulberry(7);
    const waves = [];
    for (let i = 0; i < 18; i++) {
      const fx = Math.round(rnd() * 16 - 8) || 1, fy = Math.round(rnd() * 16 - 8) || 1;
      waves.push([fx, fy, 1 / Math.hypot(fx, fy), rnd() * 6.28]);
    }
    const h = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let v = 0;
      for (const [fx, fy, a, p] of waves) v += a * Math.sin(((x * fx + y * fy) * 2 * Math.PI) / size + p);
      h[y * size + x] = v;
    }
    const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * 2.5, ny = (at(x, y - 1) - at(x, y + 1)) * 2.5, l = Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      img.data[i] = (nx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  },
};

// Small seeded RNG so placeholders (and scenery) look the same on every load.
export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
