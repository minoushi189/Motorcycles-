// Ground from OpenStreetMap: base ground, lawns/parks/meadows/woods (polygons), roads and paths (ribbons),
// and stone bank walls along every real water edge. The river itself is cut out with a stencil mask drawn from
// the OSM water polygons, so the water keeps its true shape without polygon clipping.
// Everything is merged per material: a handful of draw calls for the whole city.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GROUND_Y } from '../course.js';
import { pbr } from '../assets.js';

const LAWN = new Set(['park', 'garden', 'common', 'village_green', 'grass', 'recreation_ground', 'pitch', 'nature_reserve']);
const MEADOW = new Set(['meadow', 'grassland']);
const WOOD = new Set(['wood', 'forest', 'scrub']);
const ROAD_CLASS = {
  primary: 'asphalt', secondary: 'asphalt', tertiary: 'asphalt', unclassified: 'asphalt', residential: 'asphalt', service: 'asphalt',
  living_street: 'cobble', pedestrian: 'cobble', cycleway: 'gravel', footway: 'gravel', path: 'gravel', steps: 'cobble',
  bridleway: 'gravel', track: 'gravel',
};

function shapeGeo(pts) {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], -pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], -pts[i][1]);
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2); // shape (x, -z) → world (x, 0, z); uv stays in metres
  g.translate(0, GROUND_Y, 0);
  return g;
}

// Ribbon along a polyline, width w, uv in metres (u across, v along).
function ribbon(pts, w, y) {
  const n = pts.length;
  if (n < 2) return null;
  const pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), idx = [];
  let along = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    const nx = -tz * w / 2, nz = tx * w / 2;
    if (i > 0) along += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    pos.set([pts[i][0] - nx, y, pts[i][1] - nz, pts[i][0] + nx, y, pts[i][1] + nz], i * 6);
    uv.set([0, along, w, along], i * 4);
    if (i < n - 1) { const q = i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 6).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// Vertical wall along an open polyline (a real bank line), from y0 to y1; uv in metres.
function walls(pts, y0, y1) {
  const n = pts.length, pos = [], uv = [], idx = [];
  let along = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (i > 0) along += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    pos.push(p[0], y0, p[1], p[0], y1, p[1]);
    uv.push(along, y0, along, y1);
    if (i < n - 1) { const q = i * 2; idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function stencilled(m, offset) {
  // Skip pixels where the water mask wrote 1.
  m.stencilWrite = true;
  m.stencilRef = 1;
  m.stencilFunc = THREE.NotEqualStencilFunc;
  m.stencilFail = m.stencilZFail = m.stencilZPass = THREE.KeepStencilOp;
  if (offset) { m.polygonOffset = true; m.polygonOffsetFactor = -offset; m.polygonOffsetUnits = -offset; }
  return m;
}

export function createGround(scene, data, sets) {
  // Ground layers don't receive shadows: the only casters near the camera are the boats, whose shadows fall
  // on the water; skipping shadow lookups on the largest surfaces keeps the frame budget.
  const add = (geos, mat, order, shadows = false) => {
    const list = geos.filter(Boolean);
    if (!list.length) return null;
    const mesh = new THREE.Mesh(mergeGeometries(list), mat);
    for (const g of list) g.dispose();
    mesh.renderOrder = order;
    mesh.receiveShadow = shadows;
    scene.add(mesh);
    return mesh;
  };

  // 1. Water mask (stencil = 1 inside every OSM water polygon). Invisible, drawn first.
  const maskMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  maskMat.stencilWrite = true; maskMat.stencilRef = 1;
  maskMat.stencilFunc = THREE.AlwaysStencilFunc; maskMat.stencilZPass = THREE.ReplaceStencilOp;
  const waterGeos = data.water.map((w) => shapeGeo(w.pts));
  // At lawn height, so the hole in each ground layer matches the real bank line exactly from any view angle.
  add(waterGeos, maskMat, -20, false);

  // 2. Base ground over the whole map (between buildings: grass, courts and gardens).
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const b of data.buildings) for (const p of b.pts) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
  const pad = 600, W = maxX - minX + 2 * pad, D = maxZ - minZ + 2 * pad;
  const baseGeo = new THREE.PlaneGeometry(W, D);
  const uv = baseGeo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * W, uv.getY(i) * D);
  baseGeo.rotateX(-Math.PI / 2);
  baseGeo.translate((minX + maxX) / 2, GROUND_Y, (minZ + maxZ) / 2);
  // Draw order is front-to-back through the layers (roads, then green, then base) so the depth test rejects
  // covered pixels before shading; the base only samples its colour map (it is mostly covered).
  add([baseGeo], stencilled(pbr(sets, 'leafy_grass', { tile: 6, color: 0x9aa088, maps: 'map' }), 0), -8);

  // 3. Green spaces from OSM.
  const lawn = [], meadow = [], wood = [];
  for (const g of data.green) {
    if (g.pts.length < 3) continue;
    (LAWN.has(g.kind) ? lawn : MEADOW.has(g.kind) ? meadow : WOOD.has(g.kind) ? wood : lawn).push(shapeGeo(g.pts));
  }
  add(lawn, stencilled(pbr(sets, 'leafy_grass', { tile: 5, color: 0xc4d0a8 }), 1), -9);
  add(meadow, stencilled(pbr(sets, 'grass_ground', { tile: 6, color: 0xb8c49a, maps: 'map,normal' }), 1), -9);
  add(wood, stencilled(pbr(sets, 'brown_mud_leaves_01', { tile: 4, maps: 'map,normal' }), 1), -9);

  // 4. Roads and paths (bridges are hand-modelled; their ribbons would be masked over water anyway).
  const roads = { asphalt: [], cobble: [], gravel: [] };
  for (const r of data.roads) {
    if (r.bridge) continue;
    const cls = ROAD_CLASS[r.kind];
    if (cls) roads[cls].push(ribbon(r.pts, r.w, GROUND_Y));
  }
  add(roads.asphalt, stencilled(pbr(sets, 'asphalt_02', { tile: 5, color: 0xc9c6c0, maps: 'map,normal' }), 2), -10);
  add(roads.cobble, stencilled(pbr(sets, 'cobblestone_floor_08', { tile: 3 }), 2), -10);
  add(roads.gravel, stencilled(pbr(sets, 'gravel_floor', { tile: 3, color: 0xe0d6c4, maps: 'map,normal' }), 2), -10);

  // 5. Bank walls: mossy stone along the real bank lines (water on one side only), waterline to lawn.
  const wallMat = pbr(sets, 'mossy_stone_wall', { tile: 2.5, color: 0xb9b3a2 });
  wallMat.side = THREE.DoubleSide;
  add(data.banks.map((b) => walls(b, -1.5, GROUND_Y)), wallMat, 0);

  return { bounds: { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad } };
}
