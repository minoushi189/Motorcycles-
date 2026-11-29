// Procedural watertight meshes of everyday objects in real-world metres (long axis +x, up +z), and a GLB loader
// for custom closed meshes. Pure module.
import { makeMesh, weld, orientOutward, prepareCustomMesh } from './mesh.js';

const TAU = Math.PI * 2;
const linspace = (a, b, n) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));

// Loft rings (each an array of [x,y,z], same length) into a closed tube with fan caps to capA / capB.
// Optional per-ring parameter s is stored per vertex (renderer colouring).
function loft(rings, capA, capB, ringS) {
  const N = rings[0].length, pos = [], idx = [], s = [];
  rings.forEach((ring, i) => { for (const p of ring) { pos.push(p[0], p[1], p[2]); s.push(ringS ? ringS[i] : 0); } });
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < N; j++) {
      const a = i * N + j, b = (i + 1) * N + j, c = (i + 1) * N + ((j + 1) % N), d = i * N + ((j + 1) % N);
      idx.push(a, b, c, a, c, d);
    }
  }
  const ca = pos.length / 3; pos.push(...capA); s.push(ringS ? ringS[0] : 0);
  const cb = pos.length / 3; pos.push(...capB); s.push(ringS ? ringS[ringS.length - 1] : 0);
  const last = (rings.length - 1) * N;
  for (let j = 0; j < N; j++) {
    idx.push(ca, j, (j + 1) % N);
    idx.push(cb, last + ((j + 1) % N), last + j);
  }
  const m = orientOutward(makeMesh(pos, idx));
  m.attr = { s: Float32Array.from(s) };
  return m;
}

// ---------- banana ----------
// Arc length 0.19 m, diameter 0.036 m, 52° arc curving up at the ends, rounded pentagon section with a flat top face.
export function banana(p = {}) {
  const arcLen = p.length ?? 0.19, R0 = (p.diameter ?? 0.036) / 2, arcDeg = p.arc_deg ?? 52;
  const nR = p.rings ?? 90, nS = p.segments ?? 30, soft = p.soft ?? 0.5;
  const arc = (arcDeg * Math.PI) / 180, Rarc = arcLen / arc;
  const apo = Math.cos(Math.PI / 5);
  // face normals at 90°, 18°, 306°, 234°, 162° (flat face on top); rounded pentagon "radius" for angle th
  const sectionR = (th) => {
    let d = ((th - Math.PI / 2) % (TAU / 5) + TAU) % (TAU / 5);
    if (d > TAU / 10) d -= TAU / 5;
    const poly = apo / Math.cos(d);              // 1 at the corners, apo at the face centres
    return (1 - soft) * poly + soft * (1 + apo) / 2;
  };
  const Rc = p.circum === false ? 1 / ((1 + apo) / 2) : 1;   // R(s) is the circumradius (corners at R)
  const rings = [], ringS = [];
  let cA, cB;
  for (let i = 0; i < nR; i++) {
    // denser near the ends
    const u = i / (nR - 1), s = 0.5 - 0.5 * Math.cos(Math.PI * u);
    let R = R0 * Math.pow(Math.sin(Math.PI * s), 0.55);
    if (s < 0.07) R = Math.max(R, 0.16 * R0);
    R = Math.max(R, 0.07 * R0);
    const a = (s - 0.5) * arc;
    const cx = Rarc * Math.sin(a), cz = Rarc * (1 - Math.cos(a));
    const tx = Math.cos(a), tz = Math.sin(a), nx = -Math.sin(a), nz = Math.cos(a);
    const ring = [];
    for (let j = 0; j < nS; j++) {
      const th = (TAU * j) / nS, r = R * Rc * sectionR(th);
      const yy = r * Math.cos(th), up = r * Math.sin(th);
      ring.push([cx + nx * up, yy, cz + nz * up]);
    }
    rings.push(ring); ringS.push(s);
    if (i === 0) cA = [cx - tx * R * 0.5, 0, cz - tz * R * 0.5];
    if (i === nR - 1) cB = [cx + tx * R * 0.4, 0, cz + tz * R * 0.4];
  }
  return loft(rings, cA, cB, ringS);
}

// ---------- cup: lidded frustum lying on its side (axis x), small rim lip ----------
export function cup(p = {}) {
  const h = p.height ?? 0.095, r0 = p.r_bottom ?? 0.028, r1 = p.r_top ?? 0.042, lip = p.lip ?? 0.003, nS = p.segments ?? 40;
  const prof = [];
  for (const x of linspace(-h / 2, h / 2 - 0.005, 16)) prof.push([x, r0 + ((r1 - r0) * (x + h / 2)) / h]);
  prof.push([h / 2 - 0.004, r1 + lip * 0.6], [h / 2 - 0.0015, r1 + lip], [h / 2, r1 + lip * 0.8]);
  const rings = prof.map(([x, r]) => Array.from({ length: nS }, (_, j) => [x, r * Math.cos((TAU * j) / nS), r * Math.sin((TAU * j) / nS)]));
  return loft(rings, [-h / 2, 0, 0], [h / 2, 0, 0], prof.map((q) => (q[0] + h / 2) / h));
}

// ---------- apple: dimpled sphere, axis vertical ----------
export function apple(p = {}) {
  const R = p.radius ?? 0.04, nR = p.rings ?? 28, nS = p.segments ?? 36;
  const rad = (th) => R * (1 - 0.22 * Math.exp(-((th / 0.42) ** 2)) - 0.14 * Math.exp(-(((Math.PI - th) / 0.38) ** 2)) + 0.03 * Math.sin(th));
  const rings = [], s = [];
  for (let i = 1; i < nR; i++) {
    const th = (Math.PI * i) / nR, r = rad(th);
    rings.push(Array.from({ length: nS }, (_, j) => [r * Math.sin(th) * Math.cos((TAU * j) / nS), r * Math.sin(th) * Math.sin((TAU * j) / nS), r * Math.cos(th) * 0.92]));
    s.push(i / nR);
  }
  return loft(rings, [0, 0, rad(0) * 0.92 * 0.8], [0, 0, -rad(Math.PI) * 0.92 * 0.85], s);
}

// ---------- rounded box (ruler, phone) ----------
function axisCoords(h, r, nr, ni) {
  const e = h - r, out = [];
  for (let k = nr; k >= 1; k--) out.push(-(e + r * Math.sin((k / nr) * (Math.PI / 2))));
  for (const v of linspace(-e, e, ni)) out.push(v);
  for (let k = 1; k <= nr; k++) out.push(e + r * Math.sin((k / nr) * (Math.PI / 2)));
  return out;
}
export function roundedBox(lx, ly, lz, r, p = {}) {
  const h = [lx / 2, ly / 2, lz / 2], nr = p.round_segments ?? 4;
  const rr = Math.min(r, h[0] * 0.999, h[1] * 0.999, h[2] * 0.999);
  const ni = [Math.max(2, Math.round(lx / (p.cell ?? lx / 24))), Math.max(2, Math.round(ly / (p.cell ?? ly / 8))), 2];
  const coords = [0, 1, 2].map((k) => axisCoords(h[k], rr, nr, k === 2 ? 2 : ni[k]));
  const m = gridBox(coords);
  const P = m.pos;
  for (let i = 0; i < P.length; i += 3) {
    let dx = 0, dy = 0, dz = 0;
    const q = [P[i], P[i + 1], P[i + 2]], inner = [0, 0, 0];
    for (let k = 0; k < 3; k++) inner[k] = Math.max(-(h[k] - rr), Math.min(h[k] - rr, q[k]));
    dx = q[0] - inner[0]; dy = q[1] - inner[1]; dz = q[2] - inner[2];
    const l = Math.hypot(dx, dy, dz) || 1;
    P[i] = inner[0] + (rr * dx) / l; P[i + 1] = inner[1] + (rr * dy) / l; P[i + 2] = inner[2] + (rr * dz) / l;
  }
  return m;
}

// Box surface on given per-axis coordinate lists (sorted ascending; first/last are the faces). Welded, closed.
export function gridBox(coords) {
  const [X, Y, Z] = coords, pos = [], idx = [];
  const face = (A, B, fix, axis, sign) => {
    const base = pos.length / 3;
    for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) {
      const v = [0, 0, 0];
      v[axis] = fix; v[(axis + 1) % 3] = A[i]; v[(axis + 2) % 3] = B[j];
      pos.push(v[0], v[1], v[2]);
    }
    for (let i = 0; i + 1 < A.length; i++) for (let j = 0; j + 1 < B.length; j++) {
      const a = base + i * B.length + j, b = a + B.length, c = b + 1, d = a + 1;
      if (sign > 0) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c);
    }
  };
  const L = [X, Y, Z];
  for (let axis = 0; axis < 3; axis++) {
    const A = L[(axis + 1) % 3], B = L[(axis + 2) % 3], F = L[axis];
    face(A, B, F[F.length - 1], axis, 1);
    face(A, B, F[0], axis, -1);
  }
  return orientOutward(weld(makeMesh(pos, idx), 1e-12));
}
export function box(lx, ly, lz, n = [1, 1, 1]) {
  return gridBox([linspace(-lx / 2, lx / 2, n[0] + 1), linspace(-ly / 2, ly / 2, n[1] + 1), linspace(-lz / 2, lz / 2, n[2] + 1)]);
}

// ---------- key: 58 mm extruded outline with teeth, 2.2 mm thick ----------
export function key(p = {}) {
  const t = p.thickness ?? 0.0022, mm = 0.001;
  const pts = [];
  const hc = -16, hr = 12, a0 = Math.asin(4 / hr);
  for (const a of linspace(a0, TAU - a0, 34)) pts.push([hc + hr * Math.cos(a), hr * Math.sin(a)]);
  pts.push([2, -4], [3.5, -7], [5.5, -4.6], [7.5, -7.2], [9.5, -4.6], [12, -6.8], [14.5, -4.6], [17, -7], [19.5, -4.6], [22, -6.2], [24, -4], [28, -4], [30, -2], [30, 2], [28, 4]);
  // top edge back to the head (the arc starts at (hc + hr cos a0, 4))
  const poly = pts.map(([x, y]) => [x * mm, y * mm]);
  return extrude(poly, t);
}

// Ear-clipping triangulation of a simple CCW polygon (array of [x,y]). Returns index triples.
export function earClip(poly) {
  const n = poly.length, V = Array.from({ length: n }, (_, i) => i), tris = [];
  const area = (a, b, c) => (poly[b][0] - poly[a][0]) * (poly[c][1] - poly[a][1]) - (poly[c][0] - poly[a][0]) * (poly[b][1] - poly[a][1]);
  const inside = (p, a, b, c) => area(a, b, p) >= 0 && area(b, c, p) >= 0 && area(c, a, p) >= 0;
  let guard = 0;
  while (V.length > 3 && guard++ < 10 * n * n) {
    let clipped = false;
    for (let i = 0; i < V.length; i++) {
      const a = V[(i + V.length - 1) % V.length], b = V[i], c = V[(i + 1) % V.length];
      if (area(a, b, c) <= 1e-18) continue;
      let ok = true;
      for (const q of V) if (q !== a && q !== b && q !== c && inside(q, a, b, c)) { ok = false; break; }
      if (!ok) continue;
      tris.push([a, b, c]); V.splice(i, 1); clipped = true; break;
    }
    if (!clipped) throw new Error('earClip: polygon is not simple');
  }
  tris.push([V[0], V[1], V[2]]);
  return tris;
}
export function extrude(poly, thickness) {
  let signed = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; signed += a[0] * b[1] - b[0] * a[1]; }
  if (signed < 0) poly = poly.slice().reverse();
  const n = poly.length, pos = [], idx = [];
  for (const [x, y] of poly) pos.push(x, y, -thickness / 2);
  for (const [x, y] of poly) pos.push(x, y, thickness / 2);
  for (const [a, b, c] of earClip(poly)) { idx.push(n + a, n + b, n + c); idx.push(a, c, b); }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(i, j, n + j, i, n + j, n + i); }
  return orientOutward(makeMesh(pos, idx));
}

// ---------- registry ----------
export const ASSETS = {
  banana,
  cup,
  apple,
  ruler: (p = {}) => roundedBox(p.lx ?? 0.305, p.ly ?? 0.032, p.lz ?? 0.003, p.r ?? 0.001, p),
  phone: (p = {}) => roundedBox(p.lx ?? 0.150, p.ly ?? 0.072, p.lz ?? 0.008, p.r ?? 0.0035, p),
  key,
  box: (p = {}) => (p.coords ? gridBox(p.coords) : box(p.lx ?? 1, p.ly ?? 1, p.lz ?? 1, p.n ?? [1, 1, 1])),
};
export function buildAssetMesh(name, params = {}) {
  const f = ASSETS[name];
  if (!f) throw new Error(`unknown asset "${name}" (built-in: ${Object.keys(ASSETS).join(', ')})`);
  return f(params);
}

// ---------- GLB (binary glTF 2.0) loader: all mesh primitives' POSITION + indices, node transforms applied ----------
export function meshFromGLB(arrayBuffer) {
  const dv = new DataView(arrayBuffer);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB file');
  let off = 12, json = null, bin = null;
  while (off < dv.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const body = new Uint8Array(arrayBuffer, off + 8, len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === 0x004e4942) bin = body;
    off += 8 + len;
  }
  if (!json || !bin) throw new Error('GLB without JSON or BIN chunk');
  const read = (ai) => {
    const acc = json.accessors[ai], bv = json.bufferViews[acc.bufferView];
    const comps = { SCALAR: 1, VEC3: 3 }[acc.type], start = bin.byteOffset + (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const Ctor = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[acc.componentType];
    const stride = bv.byteStride || comps * Ctor.BYTES_PER_ELEMENT, out = new Float64Array(acc.count * comps);
    const view = new DataView(bin.buffer);
    for (let i = 0; i < acc.count; i++) for (let k = 0; k < comps; k++) {
      const o = start + i * stride + k * Ctor.BYTES_PER_ELEMENT;
      out[i * comps + k] = Ctor === Float32Array ? view.getFloat32(o, true) : Ctor === Uint32Array ? view.getUint32(o, true) : Ctor === Uint16Array ? view.getUint16(o, true) : view.getUint8(o);
    }
    return out;
  };
  const pos = [], idx = [];
  const mul = (A, B) => { const C = new Array(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) C[c * 4 + r] += A[k * 4 + r] * B[c * 4 + k]; return C; };
  const local = (n) => {
    if (n.matrix) return n.matrix;
    const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0];
    return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
      2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
      2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
  };
  const visit = (ni, parent) => {
    const n = json.nodes[ni], M = mul(parent, local(n));
    if (n.mesh !== undefined) for (const prim of json.meshes[n.mesh].primitives) {
      const P = read(prim.attributes.POSITION), base = pos.length / 3;
      for (let i = 0; i < P.length; i += 3) {
        const x = P[i], y = P[i + 1], z = P[i + 2];
        // glTF is y-up: convert to z-up (x, -z, y) at this boundary
        const wx = M[0] * x + M[4] * y + M[8] * z + M[12], wy = M[1] * x + M[5] * y + M[9] * z + M[13], wz = M[2] * x + M[6] * y + M[10] * z + M[14];
        pos.push(wx, -wz, wy);
      }
      const I = prim.indices !== undefined ? read(prim.indices) : Float64Array.from({ length: P.length / 3 }, (_, i) => i);
      for (const k of I) idx.push(base + k);
    }
    for (const c of n.children || []) visit(c, M);
  };
  const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const scene = json.scenes?.[json.scene ?? 0];
  for (const ni of scene ? scene.nodes : json.nodes.map((_, i) => i)) visit(ni, I4);
  return prepareCustomMesh(makeMesh(pos, idx), 1e-6);
}
