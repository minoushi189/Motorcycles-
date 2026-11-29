// Closed-mesh utilities. Pure module: no rendering, no DOM, runs in Node and the browser.
// A mesh is { pos: Float64Array(3·nv), idx: Uint32Array(3·nt) }, closed 2-manifold, outward winding.
// Frame: z-up, metres (see physics/README.md).

export function makeMesh(pos, idx) {
  return { pos: pos instanceof Float64Array ? pos : Float64Array.from(pos), idx: idx instanceof Uint32Array ? idx : Uint32Array.from(idx) };
}

export function cloneMesh(m) { return { pos: m.pos.slice(), idx: m.idx.slice() }; }

export function bounds(m) {
  const p = m.pos, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) { const v = p[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  }
  return { lo, hi, size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], centre: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] };
}

export function translate(m, dx, dy, dz) {
  const p = m.pos;
  for (let i = 0; i < p.length; i += 3) { p[i] += dx; p[i + 1] += dy; p[i + 2] += dz; }
  return m;
}
export function scaleMesh(m, s) { const p = m.pos; for (let i = 0; i < p.length; i++) p[i] *= s; return m; }
// Apply a row-major 3×3 matrix to every vertex.
export function rotateMesh(m, R) {
  const p = m.pos;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    p[i] = R[0] * x + R[1] * y + R[2] * z;
    p[i + 1] = R[3] * x + R[4] * y + R[5] * z;
    p[i + 2] = R[6] * x + R[7] * y + R[8] * z;
  }
  return m;
}
export function centreOnBBox(m) { const b = bounds(m); return translate(m, -b.centre[0], -b.centre[1], -b.centre[2]); }

// R = Rz(yaw) Ry(pitch) Rx(roll), row-major.
export function eulerZYX(yaw, pitch, roll, out = new Float64Array(9)) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  out[0] = cy * cp; out[1] = cy * sp * sr - sy * cr; out[2] = cy * sp * cr + sy * sr;
  out[3] = sy * cp; out[4] = sy * sp * sr + cy * cr; out[5] = sy * sp * cr - cy * sr;
  out[6] = -sp;     out[7] = cp * sr;                out[8] = cp * cr;
  return out;
}

export function signedVolume(m) {
  const p = m.pos, t = m.idx;
  let v = 0;
  for (let i = 0; i < t.length; i += 3) {
    const a = 3 * t[i], b = 3 * t[i + 1], c = 3 * t[i + 2];
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v / 6;
}
export function flip(m) { const t = m.idx; for (let i = 0; i < t.length; i += 3) { const s = t[i + 1]; t[i + 1] = t[i + 2]; t[i + 2] = s; } return m; }
export function orientOutward(m) { if (signedVolume(m) < 0) flip(m); return m; }

// Watertightness: every directed edge exactly once and its reverse exactly once. Returns the number of bad edges.
export function badEdges(m) {
  const t = m.idx, nv = m.pos.length / 3, count = new Map();
  for (let i = 0; i < t.length; i += 3) {
    for (let e = 0; e < 3; e++) {
      const a = t[i + e], b = t[i + ((e + 1) % 3)];
      if (a === b) return Infinity;
      const k = a * nv + b;
      count.set(k, (count.get(k) || 0) + 1);
    }
  }
  let bad = 0;
  for (const [k, n] of count) {
    const a = Math.floor(k / nv), b = k - a * nv;
    if (n !== 1 || count.get(b * nv + a) !== 1) bad++;
  }
  return bad;
}

// Merge vertices closer than eps; drop triangles that collapse.
export function weld(m, eps = 1e-9) {
  const p = m.pos, nv = p.length / 3, inv = 1 / Math.max(eps, 1e-12);
  const map = new Int32Array(nv), grid = new Map(), out = [];
  for (let i = 0; i < nv; i++) {
    const x = p[3 * i], y = p[3 * i + 1], z = p[3 * i + 2];
    const gx = Math.round(x * inv), gy = Math.round(y * inv), gz = Math.round(z * inv);
    let found = -1;
    for (let dx = -1; dx <= 1 && found < 0; dx++) for (let dy = -1; dy <= 1 && found < 0; dy++) for (let dz = -1; dz <= 1 && found < 0; dz++) {
      const list = grid.get(`${gx + dx},${gy + dy},${gz + dz}`);
      if (!list) continue;
      for (const j of list) {
        const ex = out[3 * j] - x, ey = out[3 * j + 1] - y, ez = out[3 * j + 2] - z;
        if (ex * ex + ey * ey + ez * ez <= eps * eps) { found = j; break; }
      }
    }
    if (found < 0) {
      found = out.length / 3; out.push(x, y, z);
      const key = `${gx},${gy},${gz}`;
      (grid.get(key) || grid.set(key, []).get(key)).push(found);
    }
    map[i] = found;
  }
  const idx = [];
  for (let i = 0; i < m.idx.length; i += 3) {
    const a = map[m.idx[i]], b = map[m.idx[i + 1]], c = map[m.idx[i + 2]];
    if (a !== b && b !== c && c !== a) idx.push(a, b, c);
  }
  return makeMesh(out, idx);
}

// Verify (and orient) a custom mesh: weld, check closed, flip if inside-out. Throws if it is not closed.
export function prepareCustomMesh(m, eps = 1e-7) {
  const w = weld(m, eps);
  const bad = badEdges(w);
  if (bad) throw new Error(`mesh is not watertight: ${bad} bad edges (needs a closed 2-manifold)`);
  return orientOutward(w);
}

// Mass properties at unit density. kind 'solid' (volume) or 'shell' (area).
// Returns { amount (V or A), com[3], I[9] about the COM (row-major), C[9] second moment about the origin }.
export function massProperties(m, kind = 'solid') {
  const p = m.pos, t = m.idx;
  let M = 0, sx = 0, sy = 0, sz = 0;
  const C = new Float64Array(9);
  for (let i = 0; i < t.length; i += 3) {
    const a = 3 * t[i], b = 3 * t[i + 1], c = 3 * t[i + 2];
    const ax = p[a], ay = p[a + 1], az = p[a + 2], bx = p[b], by = p[b + 1], bz = p[b + 2], cx = p[c], cy = p[c + 1], cz = p[c + 2];
    const s0 = ax + bx + cx, s1 = ay + by + cy, s2 = az + bz + cz;
    let w, k;
    if (kind === 'shell') {
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      w = 0.5 * Math.sqrt(nx * nx + ny * ny + nz * nz);
      M += w; sx += (w * s0) / 3; sy += (w * s1) / 3; sz += (w * s2) / 3;
      k = w / 12;
    } else {
      w = (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
      M += w; sx += (w * s0) / 4; sy += (w * s1) / 4; sz += (w * s2) / 4;
      k = w / 20;
    }
    // Σ v vᵀ + s sᵀ
    const vv = [ax, ay, az, bx, by, bz, cx, cy, cz];
    for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) {
      const sum = vv[r] * vv[q] + vv[3 + r] * vv[3 + q] + vv[6 + r] * vv[6 + q] + [s0, s1, s2][r] * [s0, s1, s2][q];
      C[3 * r + q] += k * sum;
    }
  }
  const com = [sx / M, sy / M, sz / M];
  const tr = C[0] + C[4] + C[8];
  const I = new Float64Array(9);
  for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) I[3 * r + q] = (r === q ? tr : 0) - C[3 * r + q];
  // parallel axis to the COM: I_c = I_o − M (|c|² E − c cᵀ)
  const c2 = com[0] * com[0] + com[1] * com[1] + com[2] * com[2];
  for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) I[3 * r + q] -= M * ((r === q ? c2 : 0) - com[r] * com[q]);
  return { amount: M, com, I, C };
}

// Surface area.
export function surfaceArea(m) { return massProperties(m, 'shell').amount; }

// Per-triangle unit normals (outward).
export function triNormals(m) {
  const p = m.pos, t = m.idx, n = new Float64Array(t.length);
  for (let i = 0; i < t.length; i += 3) {
    const a = 3 * t[i], b = 3 * t[i + 1], c = 3 * t[i + 2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    n[i] = nx / l; n[i + 1] = ny / l; n[i + 2] = nz / l;
  }
  return n;
}

// Downward raycast accelerator: triangles bucketed by x. ray(x, y) → highest z hit, or NaN.
export function createRaycaster(m, bins = 256) {
  const p = m.pos, t = m.idx, b = bounds(m);
  const x0 = b.lo[0], dx = (b.size[0] || 1) / bins;
  const buckets = Array.from({ length: bins }, () => []);
  for (let i = 0; i < t.length; i += 3) {
    let lo = Infinity, hi = -Infinity;
    for (let e = 0; e < 3; e++) { const x = p[3 * t[i + e]]; if (x < lo) lo = x; if (x > hi) hi = x; }
    const a = Math.max(0, Math.floor((lo - x0) / dx)), c = Math.min(bins - 1, Math.floor((hi - x0) / dx));
    for (let k = a; k <= c; k++) buckets[k].push(i);
  }
  return function ray(x, y) {
    const k = Math.floor((x - x0) / dx);
    if (k < 0 || k >= bins) return NaN;
    let best = NaN;
    for (const i of buckets[k]) {
      const a = 3 * t[i], bb = 3 * t[i + 1], c = 3 * t[i + 2];
      const ax = p[a], ay = p[a + 1], bx = p[bb], by = p[bb + 1], cx = p[c], cy = p[c + 1];
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-18) continue;
      const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
      const l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
      const l3 = 1 - l1 - l2;
      if (l1 < -1e-12 || l2 < -1e-12 || l3 < -1e-12) continue;
      const z = l1 * p[a + 2] + l2 * p[bb + 2] + l3 * p[c + 2];
      if (!(z <= best)) best = z;
    }
    return best;
  };
}

// Decimate by vertex clustering to at most ~maxTris triangles (keeps the mesh closed only approximately; used only
// when a custom mesh is far too dense for the per-step hydro). Re-verifies watertightness and falls back if broken.
export function decimate(m, maxTris) {
  if (m.idx.length / 3 <= maxTris) return m;
  const b = bounds(m);
  let cell = Math.cbrt((b.size[0] * b.size[1] * b.size[2]) / (maxTris / 2)) || 0.01;
  for (let iter = 0; iter < 12; iter++) {
    const out = clusterOnce(m, b, cell);
    if (out.idx.length / 3 <= maxTris && badEdges(out) === 0) return orientOutward(out);
    cell *= out.idx.length / 3 > maxTris ? 1.25 : 0.9;
  }
  return m;
}
function clusterOnce(m, b, cell) {
  const p = m.pos, nv = p.length / 3, key = new Map(), map = new Int32Array(nv), acc = [];
  for (let i = 0; i < nv; i++) {
    const k = `${Math.floor((p[3 * i] - b.lo[0]) / cell)},${Math.floor((p[3 * i + 1] - b.lo[1]) / cell)},${Math.floor((p[3 * i + 2] - b.lo[2]) / cell)}`;
    let j = key.get(k);
    if (j === undefined) { j = acc.length / 4; key.set(k, j); acc.push(0, 0, 0, 0); }
    acc[4 * j] += p[3 * i]; acc[4 * j + 1] += p[3 * i + 1]; acc[4 * j + 2] += p[3 * i + 2]; acc[4 * j + 3]++;
    map[i] = j;
  }
  const pos = new Float64Array((acc.length / 4) * 3);
  for (let j = 0; j < acc.length / 4; j++) for (let k = 0; k < 3; k++) pos[3 * j + k] = acc[4 * j + k] / acc[4 * j + 3];
  const idx = [], seen = new Set();
  for (let i = 0; i < m.idx.length; i += 3) {
    const a = map[m.idx[i]], c1 = map[m.idx[i + 1]], c2 = map[m.idx[i + 2]];
    if (a === c1 || c1 === c2 || c2 === a) continue;
    const s = [a, c1, c2].sort((x, y) => x - y).join(',');
    if (seen.has(s)) continue;
    seen.add(s); idx.push(a, c1, c2);
  }
  return makeMesh(pos, idx);
}
