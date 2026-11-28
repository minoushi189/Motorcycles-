// Single manifest of every asset file + the loader. Paths are relative to race3d/ (works on GitHub Pages).
// Only files listed in assets/index.json are requested (regenerate: python3 tools/scan_assets.py), so a
// missing file never 404s: it gets a placeholder built in code. Nothing is ever fetched from another site.
import * as THREE from 'three';

// ---- Sky: change this one line to swap the look. ----
export const SKY = 'autumn';
export const HDRI = {
  autumn: 'assets/hdri/autumn_field_puresky_2k.hdr', // CC0 Poly Haven "Autumn Field (Pure Sky)"
};

// CC0 Poly Haven PBR sets (diff / nor (OpenGL) / arm = AO, roughness, metalness), 1K WebP.
export const TEXTURE_SETS = [
  'leafy_grass', 'grass_ground', 'gravel_floor', 'cobblestone_floor_08', 'asphalt_02', 'mossy_stone_wall',
  'brown_mud_leaves_01', 'medieval_blocks_03', 'brick_wall_02', 'medieval_red_brick', 'grey_roof_tiles',
  'bark_willow', 'bark_platanus', 'oak_wood_planks',
];
export const DATA = 'data/cambridge.json';

// Returns { data, hdr, sets: { id: {map, normalMap, armMap} }, missing: [] }.
export async function loadAssets(renderer, onProgress = () => {}) {
  let present = new Set();
  try {
    const r = await fetch('assets/index.json', { cache: 'no-cache' });
    if (r.ok) present = new Set((await r.json()).files.map((f) => 'assets/' + f));
  } catch { /* no list: placeholders everywhere */ }
  const missing = [];
  const out = { data: null, hdr: null, sets: {}, missing };
  const jobs = [];
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  jobs.push(fetch(DATA).then((r) => r.json()).then((d) => { out.data = d; }));

  const loader = new THREE.TextureLoader();
  for (const id of TEXTURE_SETS) {
    const set = {};
    out.sets[id] = set;
    for (const [key, file, srgb] of [['map', 'diff', true], ['normalMap', 'nor', false], ['armMap', 'arm', false]]) {
      const path = `assets/textures/${id}/${file}.webp`;
      if (!present.has(path)) { missing.push(path); continue; }
      jobs.push(loader.loadAsync(path).then((t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = Math.min(4, maxAniso);
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        set[key] = t;
      }));
    }
  }
  const hdrPath = HDRI[SKY];
  if (present.has(hdrPath)) {
    jobs.push(import('three/addons/loaders/HDRLoader.js')
      .then(({ HDRLoader }) => new HDRLoader().loadAsync(hdrPath))
      .then((t) => { out.hdr = t; }));
  } else missing.push(hdrPath);

  let done = 0;
  await Promise.all(jobs.map((j) => j.then(() => onProgress(++done / jobs.length))));
  return out;
}

// A PBR material from a texture set, tiled every `tile` metres in world space (geometry uv = metres).
// Falls back to a flat colour if the set is missing.
// maps: which maps to use ('map,normal,arm'); fewer maps = cheaper pixels on large surfaces.
export function pbr(sets, id, { tile = 4, color = 0xffffff, roughness = 1, normalScale = 1, envMapIntensity = 1, maps = 'map,normal,arm' } = {}) {
  const s = sets[id] || {};
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, envMapIntensity });
  const rep = (t) => { if (!t) return null; const c = t.clone(); c.repeat.set(1 / tile, 1 / tile); c.needsUpdate = true; return c; };
  if (s.map && maps.includes('map')) m.map = rep(s.map);
  if (s.normalMap && maps.includes('normal')) { m.normalMap = rep(s.normalMap); m.normalScale.set(normalScale, normalScale); }
  if (s.armMap && maps.includes('arm')) { const a = rep(s.armMap); m.aoMap = a; m.roughnessMap = a; m.metalnessMap = null; }
  return m;
}

// Pull a photo texture towards a flat colour (keeps its detail, lowers its contrast): pale Cambridge limestone
// from a darker, blotchier scan. Chains with any existing onBeforeCompile.
export function soften(mat, color, amount) {
  const prev = mat.onBeforeCompile;
  const c = new THREE.Color(color);
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${c.r.toFixed(3)}, ${c.g.toFixed(3)}, ${c.b.toFixed(3)}) * (0.75 + 0.5 * dot(diffuseColor.rgb, vec3(0.333))), ${amount.toFixed(2)});`);
  };
  mat.customProgramCacheKey = () => 'soften' + color + amount + (prev ? 'p' : '');
  return mat;
}

// Small seeded RNG so procedural placement looks the same on every load.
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

// Tileable water normal map generated in code (sum of sine waves); finer detail is added in water.js.
export function waterNormals(size = 256, seed = 7) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d'); const img = ctx.createImageData(size, size);
  const rnd = mulberry(seed), waves = [];
  for (let i = 0; i < 26; i++) {
    const fx = Math.round(rnd() * 24 - 12) || 1, fy = Math.round(rnd() * 24 - 12) || 1;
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
    const nx = (at(x - 1, y) - at(x + 1, y)) * 3, ny = (at(x, y - 1) - at(x, y + 1)) * 3, l = Math.hypot(nx, ny, 1);
    const i = (y * size + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
