// node scan/preload.mjs: the ready-made object boats (race-real/objects.js) from the 3D models in assets/objects/.
//
// Each model is a real object lying on a table (glTF, y up, metres). Like a scanned object it becomes a boat 50 times
// its real size, but here the hull is the model itself, not an outline extruded from a photo:
//   1. its triangles are read (node transforms applied), turned z-up and welded into a closed mesh;
//   2. its long axis (seen from above) is turned to +x, it is centred on its bounding box and scaled 50 times: this is
//      the physics engine's body frame, so the crew the engine seats fits the model exactly as race-real/ draws it;
//   3. scan/asymmetry.js's scoreMesh rows it and its mirror image in perfect time -> score, drift, crew.
// The matrix from the glTF's coordinates to that body frame is saved with each boat (race-real/boats3d.js applies it).
// Pictures (assets/objects/<id>.png, side views for the menu and the start card) are made separately in a browser.
//
// Run it again after adding or changing a model: it rewrites race-real/objects.js. `node scan/preload.mjs fork pen`
// scores only those and keeps the other boats as they are in objects.js.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeMesh, prepareCustomMesh } from '../physics/mesh.js';
import { scoreMesh, difficultyOf } from './asymmetry.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SCALE = 50;                                    // as scan/: 1 cm of object -> 50 cm of boat
const OBJECTS = [
  // upright as modelled: both ends curving up, stem up; it floats on its bottom 27 cm: sink: 0.8 draws it deeper
  { id: 'banana', name: 'Banana', score: 20, sink: 0.8 },
  // a wooden fork, tines curving up like a bow; 2 mm thick, it would float its crew under the water: thick: 3 (taller)
  { id: 'fork', name: 'Fork', score: 10, thick: 3, sink: 0.06 },
  { id: 'pen', name: 'Pen', score: 30, sink: 0.26 },
  // score: set by hand (the menu's asymmetry and the race's points multiplier); the engine's own score is still printed
  // sink: metres the race draws the boat deeper than the engine floats it (its waterline raised; crew and oars follow),
  // so over half the hull is under the water and darkens into the river (the light ones float on their bottom fifth)
  { id: 'candy_cane', name: 'Candy cane', sink: 0.26 },
];

// glTF binary -> positions (z-up: glTF (x, y, z) -> (x, -z, y)) and triangle indices, every node's transform applied
// flip: upside down (turned 180° about the long axis), (x, y, z) -> (x, -y, -z) after turning it z-up.
// thick: its height multiplied (a thin object can't float a crew above the water).
function readGLB(path, flip, thick = 1) {
  const b = readFileSync(path), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), dv = new DataView(ab);
  let off = 12, json = null, bin = null;
  while (off < dv.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, off + 8, len)));
    else if (type === 0x004e4942) bin = new DataView(ab, off + 8, len);
    off += 8 + len;
  }
  const read = (ai) => {
    const a = json.accessors[ai], bv = json.bufferViews[a.bufferView], n = a.type === 'VEC3' ? 3 : 1;
    const size = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[a.componentType], stride = bv.byteStride || n * size;
    const start = (bv.byteOffset || 0) + (a.byteOffset || 0), out = new Float64Array(a.count * n);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) {
      const o = start + i * stride + k * size;
      out[i * n + k] = a.componentType === 5126 ? bin.getFloat32(o, true) : a.componentType === 5125 ? bin.getUint32(o, true)
        : a.componentType === 5123 ? bin.getUint16(o, true) : bin.getUint8(o);
    }
    return out;
  };
  const mul = (A, B) => { const C = new Array(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) C[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k]; return C; };
  const local = (n) => {
    if (n.matrix) return n.matrix;
    const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0];
    return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
      2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
      2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
  };
  const pos = [], idx = [];
  const visit = (ni, parent) => {
    const n = json.nodes[ni], M = mul(parent, local(n));
    if (n.mesh !== undefined) for (const prim of json.meshes[n.mesh].primitives) {
      const P = read(prim.attributes.POSITION), base = pos.length / 3;
      for (let i = 0; i < P.length; i += 3) {
        const x = P[i], y = P[i + 1], z = P[i + 2];
        const wx = M[0] * x + M[4] * y + M[8] * z + M[12], wy = M[1] * x + M[5] * y + M[9] * z + M[13], wz = M[2] * x + M[6] * y + M[10] * z + M[14];
        pos.push(wx, flip ? wz : -wz, (flip ? -wy : wy) * thick);
      }
      const I = prim.indices !== undefined ? read(prim.indices) : Float64Array.from({ length: P.length / 3 }, (_, i) => i);
      for (const k of I) idx.push(base + k);
    }
    for (const c of n.children || []) visit(c, M);
  };
  const scene = json.scenes?.[json.scene ?? 0];
  for (const ni of scene ? scene.nodes : json.nodes.map((_, i) => i)) visit(ni, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  return { pos, idx };
}

// Weld until closed: models often have tiny gaps along their UV seams (the banana closes at 0.3 mm)
function closedMesh(raw) {
  let err = null;
  for (const eps of [1e-6, 3e-5, 1e-4, 3e-4, 1e-3]) {
    try { return prepareCustomMesh(makeMesh(raw.pos, raw.idx), eps); } catch (e) { err = e; }
  }
  throw err;
}

const r = (v, d = 4) => +v.toFixed(d);
const only = process.argv.slice(2);
const kept = only.length ? (await import('../race-real/objects.js')).OBJECT_BOATS : [];
const boats = [];
for (const o of OBJECTS) {
  if (only.length && !only.includes(o.id)) {
    const b = kept.find((k) => k.id === o.id);
    if (!b) throw new Error(`${o.id} is not in race-real/objects.js yet: score it too`);
    boats.push(b); continue;
  }
  const raw = readGLB(`${ROOT}assets/objects/${o.id}.glb`, o.flip, o.thick);
  const mesh = closedMesh(raw);
  const p = mesh.pos, idx = mesh.idx;
  // long axis seen from above: area-weighted principal axis of the triangles' centres in x-y
  let sw = 0, mx = 0, my = 0;
  const cen = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = 3 * idx[i], b = 3 * idx[i + 1], c = 3 * idx[i + 2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    const x = (p[a] + p[b] + p[c]) / 3, y = (p[a + 1] + p[b + 1] + p[c + 1]) / 3;
    cen.push(x, y, area); sw += area; mx += x * area; my += y * area;
  }
  mx /= sw; my /= sw;
  let cxx = 0, cxy = 0, cyy = 0;
  for (let i = 0; i < cen.length; i += 3) { const dx = cen[i] - mx, dy = cen[i + 1] - my, w = cen[i + 2]; cxx += dx * dx * w; cxy += dx * dy * w; cyy += dy * dy * w; }
  const th = 0.5 * Math.atan2(2 * cxy, cxx - cyy), c = Math.cos(-th), s = Math.sin(-th);
  // rotate by -th about z, centre on the bounding box, scale
  const q = new Float64Array(p.length);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    q[i] = c * p[i] - s * p[i + 1]; q[i + 1] = s * p[i] + c * p[i + 1]; q[i + 2] = p[i + 2];
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[i + k]); hi[k] = Math.max(hi[k], q[i + k]); }
  }
  const ctr = lo.map((l, k) => (l + hi[k]) / 2);
  for (let i = 0; i < q.length; i += 3) for (let k = 0; k < 3; k++) q[i + k] = (q[i + k] - ctr[k]) * SCALE;
  // glTF (x, y, z) -> body: zup = (x, -f z, f k y) (f = -1 upside down, k = thick); rot = Rz(-th) zup;
  // body = SCALE (rot - ctr).
  // Column-major 4x4.
  const S = SCALE, f = o.flip ? -1 : 1, k = o.thick ?? 1;
  const matrix = [
    S * c, S * s, 0, 0,                                   // glTF x -> body
    0, 0, f * k * S, 0,                                   // glTF y -> body (up)
    f * S * s, -f * S * c, 0, 0,                          // glTF z -> body: zup (0, -f, 0) rotated
    -S * ctr[0], -S * ctr[1], -S * ctr[2], 1,
  ].map((v) => r(v, 6));
  process.stdout.write(`${o.name}: ${(hi[0] - lo[0]) * 100 | 0} cm -> ${((hi[0] - lo[0]) * S).toFixed(1)} m boat, ${idx.length / 3} triangles, rowing... `);
  const t0 = Date.now();
  const res = await scoreMesh({ pos: q, idx });
  console.log(`score ${res.score} (${res.difficulty}), drift ${res.drift}, ${res.rowers} rowers, yaw ${res.yawAsym.toFixed(2)} °/s, roll ${res.rollAsym.toFixed(2)}°${res.capsized ? ", capsizes (its mirror image does not)" : ""}${res.rollLocked ? ", tips over either way: scored held level" : ""}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  boats.push({
    id: o.id, preset: true, name: o.name, score: o.score ?? res.score,
    difficulty: o.score === undefined ? res.difficulty : difficultyOf(o.score).name, drift: res.drift,
    picture: `assets/objects/${o.id}.png`, at: 0,
    hull: { glb: `assets/objects/${o.id}.glb`, matrix, lengthM: r(res.lengthM, 3), thickness: r(res.thickness, 4), crew: o.sink ? { ...res.crew, waterZ: r(res.crew.waterZ + o.sink, 3) } : res.crew },
  });
}

const header = `// Ready-made object boats: real 3D models (assets/objects/*.glb) scored by the physics engine, as a scanned object
// would be. GENERATED by \`node scan/preload.mjs\`: don't edit by hand, run it again.
// hull.matrix (column-major 4x4) takes the model's glTF coordinates to the engine's body frame (x forward, y left,
// z up, metres, origin at the bounding-box centre), where hull.crew's seats and pins are. Paths are from the repo root.
`;
writeFileSync(`${ROOT}race-real/objects.js`, `${header}export const OBJECT_BOATS = ${JSON.stringify(boats)};\n`);
console.log(`wrote race-real/objects.js (${boats.length} boats)`);
