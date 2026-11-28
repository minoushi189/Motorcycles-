// Banks. Phase 1 placeholder (replaced by the Cambridge environment in phase 6): stone edge, towpath strip,
// lawns and instanced trees, all following the course centreline. Built in chunks so off-screen chunks are culled.
import * as THREE from 'three';
import { COURSE, RIVER_HALF, PRE, POST, centreX, slope } from '../course.js';
import { mulberry } from '../assets.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CHUNK = 150, STEP = 5;

// A horizontal strip between lateral offsets a..b (metres from centreline) at height y, for s in [s0, s1].
function strip(s0, s1, a, b, y) {
  const n = Math.ceil((s1 - s0) / STEP) + 1;
  const pos = new Float32Array(n * 2 * 3), uv = new Float32Array(n * 2 * 2), idx = [];
  for (let i = 0; i < n; i++) {
    const s = Math.min(s1, s0 + i * STEP), sl = slope(s), k = 1 / Math.sqrt(1 + sl * sl), cx = centreX(s);
    for (let j = 0; j < 2; j++) {
      const lat = j ? b : a, o = (i * 2 + j);
      pos[o * 3] = cx + lat * k; pos[o * 3 + 1] = y; pos[o * 3 + 2] = -s + lat * sl * k;
      uv[o * 2] = lat / 4; uv[o * 2 + 1] = s / 4;
    }
    if (i < n - 1) { const q = i * 2; idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
// Give a geometry a flat vertex colour (and drop uv so all parts merge).
function tint(g, c) {
  g.deleteAttribute('uv');
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
// A vertical wall along lateral offset lat from y0 to y1, facing the river.
function wall(s0, s1, lat, y0, y1) {
  const n = Math.ceil((s1 - s0) / STEP) + 1;
  const pos = new Float32Array(n * 2 * 3), idx = [];
  for (let i = 0; i < n; i++) {
    const s = Math.min(s1, s0 + i * STEP), sl = slope(s), k = 1 / Math.sqrt(1 + sl * sl), cx = centreX(s);
    for (let j = 0; j < 2; j++) {
      const o = i * 2 + j;
      pos[o * 3] = cx + lat * k; pos[o * 3 + 1] = j ? y1 : y0; pos[o * 3 + 2] = -s + lat * sl * k;
    }
    if (i < n - 1) {
      const q = i * 2;
      if (lat > 0) idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); else idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function createBanks(scene) {
  // One vertex-coloured mesh per chunk (wall + towpath + lawn, both sides) keeps draw calls low.
  const bankMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const C_GRASS = new THREE.Color(0x5f7f3c), C_PATH = new THREE.Color(0xb8a679), C_WALL = new THREE.Color(0x8a8578);
  const H = RIVER_HALF;
  for (let s0 = -PRE; s0 < COURSE + POST; s0 += CHUNK) {
    const s1 = Math.min(COURSE + POST, s0 + CHUNK);
    const parts = [];
    for (const side of [-1, 1]) {
      parts.push(tint(wall(s0, s1, side * H, -0.6, 0.9), C_WALL));
      parts.push(tint(strip(s0, s1, side > 0 ? H : -H - 3, side > 0 ? H + 3 : -H, 0.9), C_PATH));
      parts.push(tint(strip(s0, s1, side > 0 ? H + 3 : -H - 120, side > 0 ? H + 120 : -H - 3, 0.85), C_GRASS));
    }
    const mesh = new THREE.Mesh(mergeGeometries(parts), bankMat);
    for (const g of parts) g.dispose();
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  // Trees (instanced): canopies + trunks along both banks.
  const TREES = 360, rnd = mulberry(11);
  const canopy = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0x3f5a2b, roughness: 1, flatShading: true }), TREES);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.5, 1, 6), new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 1 }), TREES);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
  for (let i = 0; i < TREES; i++) {
    const side = i % 2 ? 1 : -1, s = -PRE + rnd() * (COURSE + PRE + POST), lat = side * (H + 6 + rnd() * 40);
    const sl = slope(s), k = 1 / Math.sqrt(1 + sl * sl), x = centreX(s) + lat * k, z = -s + lat * sl * k;
    const r = 3 + rnd() * 3, h = 4 + rnd() * 4;
    p.set(x, 0.85 + h + r * 0.6, z); sc.set(r, r * (0.9 + rnd() * 0.4), r); m.compose(p, q, sc); canopy.setMatrixAt(i, m);
    col.setHSL(0.22 + rnd() * 0.06, 0.35 + rnd() * 0.15, 0.22 + rnd() * 0.1); canopy.setColorAt(i, col);
    p.set(x, 0.85 + h / 2, z); sc.set(1, h, 1); m.compose(p, q, sc); trunks.setMatrixAt(i, m);
  }
  canopy.castShadow = trunks.castShadow = true;
  canopy.computeBoundingSphere(); trunks.computeBoundingSphere();
  scene.add(canopy, trunks);

  // Finish posts.
  const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const postGeo = new THREE.CylinderGeometry(0.3, 0.3, 6, 8);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, postMat);
    const sl = slope(COURSE), k = 1 / Math.sqrt(1 + sl * sl), lat = side * (H - 0.6);
    post.position.set(centreX(COURSE) + lat * k, 3, -COURSE + lat * sl * k);
    scene.add(post);
  }
}
