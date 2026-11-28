// Buildings extruded from their real OpenStreetMap footprints and heights.
// Walls: limestone (colleges, chapels, churches), red brick (boathouses), Cambridge brick (everything else), with a
// subtle per-building tint and a procedural window pattern in the shader. Roofs: pitched slate on near-rectangular
// footprints (hipped along the long axis), flat lead elsewhere. Everything is merged into one mesh per material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GROUND_Y } from '../course.js';
import { pbr, mulberry, soften } from '../assets.js';

const STONE_KINDS = new Set(['university', 'college', 'church', 'chapel', 'cathedral', 'public', 'civic', 'library', 'museum']);
const SKIP = /King's College Chapel|Bridge of Sighs/;   // replaced by hand-modelled landmarks

// Oriented bounding box of a footprint: { cx, cz, ux, uz (long axis), L, W, fill (area / box area) }.
function obb(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    let ux = b[0] - a[0], uz = b[1] - a[1];
    const l = Math.hypot(ux, uz); if (l < 0.5) continue;
    ux /= l; uz /= l;
    let minU = 1e9, maxU = -1e9, minV = 1e9, maxV = -1e9;
    for (const p of pts) {
      const u = p[0] * ux + p[1] * uz, v = -p[0] * uz + p[1] * ux;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) best = { area, ux, uz, minU, maxU, minV, maxV };
  }
  if (!best) return null;
  let { ux, uz, minU, maxU, minV, maxV } = best;
  let L = maxU - minU, W = maxV - minV;
  const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
  const cx = cu * ux - cv * uz, cz = cu * uz + cv * ux;
  if (W > L) { [L, W] = [W, L]; [ux, uz] = [-uz, ux]; }
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return { cx, cz, ux, uz, L, W, fill: Math.abs(a / 2) / (L * W) };
}

// Walls of a footprint (CCW in x,z) from y0 to y1, outward-facing, uv = (metres along, metres up from ground).
function wallGeo(pts, y0, y1, tint) {
  const n = pts.length, pos = [], uv = [], col = [], idx = [];
  let along = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const q = pos.length / 3;
    pos.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y1, a[1]);
    // start each wall on a whole window bay so windows don't straddle corners
    const u0 = Math.round(along / 3) * 3;
    uv.push(u0, 0, u0 + len, 0, u0 + len, y1 - y0, u0, y1 - y0);
    for (let k = 0; k < 4; k++) col.push(tint.r, tint.g, tint.b);
    // CCW footprint in (x, z) with +z south: this winding faces outwards
    idx.push(q, q + 2, q + 1, q, q + 3, q + 2);
    along += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Flat roof (triangulated footprint) at height y; uv = world metres.
function flatRoof(pts, y, tint) {
  const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], -p[1])));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = tint.r; col[i * 3 + 1] = tint.g; col[i * 3 + 2] = tint.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// Hipped roof on an oriented box: eaves at y, ridge along the long axis. Gable ends are faked by a short hip.
function hipRoof(o, y, pitchDeg, tint, overhang = 0.35) {
  const L = o.L + overhang * 2, W = o.W + overhang * 2;
  const rise = Math.min(9, (W / 2) * Math.tan(THREE.MathUtils.degToRad(pitchDeg)));
  const hip = Math.min(L / 2 - 0.1, W / 2 * 0.55);
  const ux = o.ux, uz = o.uz, vx = -uz, vz = ux;
  const P = (u, v, h) => [o.cx + u * ux + v * vx, y + h, o.cz + u * uz + v * vz];
  const c = [P(-L / 2, -W / 2, 0), P(L / 2, -W / 2, 0), P(L / 2, W / 2, 0), P(-L / 2, W / 2, 0)];
  const r = [P(-L / 2 + hip, 0, rise), P(L / 2 - hip, 0, rise)];
  const tris = [
    c[0], c[1], r[1], c[0], r[1], r[0],     // long side
    c[2], c[3], r[0], c[2], r[0], r[1],     // other long side
    c[1], c[2], r[1], c[3], c[0], r[0],     // hips
  ];
  const pos = new Float32Array(tris.flat());
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // uv: slope-aligned metres (along the eaves, up the slope)
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0; i < pos.length / 3; i++) {
    const x = pos[i * 3] - o.cx, z = pos[i * 3 + 2] - o.cz;
    uv[i * 2] = x * ux + z * uz; uv[i * 2 + 1] = (pos[i * 3 + 1] - y) * 1.6 + Math.abs(-x * uz + z * ux) * 0.4;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const col = new Float32Array(pos.length);
  for (let i = 0; i < pos.length / 3; i++) { col[i * 3] = tint.r; col[i * 3 + 1] = tint.g; col[i * 3 + 2] = tint.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  // make sure faces point up (winding depends on the box orientation)
  const nrm = g.attributes.normal;
  if (nrm.getY(0) < 0) { for (let i = 0; i < pos.length; i += 9) { for (let k = 0; k < 3; k++) { const t = pos[i + 3 + k]; pos[i + 3 + k] = pos[i + 6 + k]; pos[i + 6 + k] = t; } } g.computeVertexNormals(); }
  return g;
}

// Procedural windows on wall materials: uv is (metres along, metres up). Floors every 3.4 m, bays every 3 m.
function withWindows(mat, { bay = 3, floor = 3.4, w = 1.15, h = 1.9, sill = 1.0 } = {}) {
  mat.vertexColors = true;
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWallUv;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvWallUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vWallUv;
float windowMask() {
  vec2 c = vec2(mod(vWallUv.x, ${bay.toFixed(2)}) - ${(bay / 2).toFixed(2)}, mod(vWallUv.y - ${sill.toFixed(2)}, ${floor.toFixed(2)}));
  float inX = step(abs(c.x), ${(w / 2).toFixed(2)});
  float inY = step(c.y, ${h.toFixed(2)});
  float frame = step(abs(c.x), ${(w / 2 - 0.08).toFixed(2)}) * step(0.08, c.y) * step(c.y, ${(h - 0.08).toFixed(2)});
  float bar = 1.0 - step(abs(c.x), 0.035) * frame;                  // central mullion
  float notLow = step(${(sill - 0.01).toFixed(2)}, vWallUv.y);
  return inX * inY * frame * bar * notLow;
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float win = windowMask();
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.024, 0.028), win);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.32, win);');
  };
  return mat;
}

export function createBuildings(scene, data, sets) {
  const rnd = mulberry(23);
  const tint = new THREE.Color();
  // Geometry is binned per 520 m tile and per material so the shadow and reflection passes can cull tiles.
  const TILE = 520, tiles = new Map();
  const bin = (key, pts, g) => {
    let cx = 0, cz = 0; for (const p of pts) { cx += p[0]; cz += p[1]; }
    const id = Math.floor(cx / pts.length / TILE) + ',' + Math.floor(cz / pts.length / TILE) + ',' + key;
    if (!tiles.has(id)) tiles.set(id, []);
    tiles.get(id).push(g);
  };
  for (const b of data.buildings) {
    if (SKIP.test(b.name) || b.kind === 'bridge' || b.kind === 'roof') continue;
    const pts = b.pts;
    if (pts.length < 3) continue;
    const isBoat = /Boat Club|Boathouse/i.test(b.name) || b.kind === 'boathouse';
    const isStone = !isBoat && (STONE_KINDS.has(b.kind) || /College|Chapel|Church|Hall|Library|Court/.test(b.name));
    const h = Math.max(3, b.h);
    const o = obb(pts);
    const pitched = o && o.fill > 0.86 && o.W < 22 && o.L * o.W < 2500 && h < 26
      && b.roof !== 'flat' && (b.roof || rnd() < (isStone ? 0.55 : 0.8));
    const eaves = pitched ? h - Math.min(4, o.W * 0.3) : h;
    const k = 0.9 + rnd() * 0.2;
    tint.setRGB(k * (0.97 + rnd() * 0.06), k, k * (0.95 + rnd() * 0.06));
    bin(isBoat ? 'red' : isStone ? 'stone' : 'brick', pts, wallGeo(pts, GROUND_Y - 0.3, GROUND_Y + eaves, tint));
    const rt = 0.85 + rnd() * 0.25;
    tint.setRGB(rt, rt, rt);
    if (pitched) bin('slate', pts, hipRoof(o, GROUND_Y + eaves, isBoat ? 28 : 38 + rnd() * 10, tint));
    else bin('lead', pts, flatRoof(pts, GROUND_Y + eaves, tint));
  }

  const stone = soften(withWindows(pbr(sets, 'medieval_blocks_03', { tile: 3 }), { bay: 3.2, floor: 3.8, h: 2.2 }), 0xd9cfb6, 0.55);
  const brick = soften(withWindows(pbr(sets, 'brick_wall_02', { tile: 2.5 })), 0xb9a184, 0.25);
  const red = withWindows(pbr(sets, 'medieval_red_brick', { tile: 2.5 }), { bay: 3.5, w: 1.6, h: 2.2 });
  const slate = pbr(sets, 'grey_roof_tiles', { tile: 2.5, color: 0xb8b8b8 }); slate.vertexColors = true; slate.side = THREE.DoubleSide;
  const lead = new THREE.MeshStandardMaterial({ color: 0x6d6f6e, roughness: 0.75, vertexColors: true });
  const mats = { stone, brick, red, slate, lead };
  const out = [];
  for (const [id, list] of tiles) {
    const g = mergeGeometries(list.map((x) => { x.deleteAttribute('normal'); return x; }));
    for (const x of list) x.dispose();
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mats[id.split(',')[2]]);
    mesh.castShadow = true; mesh.receiveShadow = true;
    // Layer 1: drawn by the main camera and in shadows, but skipped by the water's reflection pass (which only
    // sees layer 0). With murky, low-reflectivity water this saves a full redraw of the city every frame.
    mesh.layers.set(1);
    scene.add(mesh); out.push(mesh);
  }
  return { meshes: out, obb };
}
export { obb };
