// Hand-modelled landmarks placed on their real OpenStreetMap footprints/positions:
// King's College Chapel (nave, side chapels, 12 buttressed bays of tall Perpendicular windows, four octagonal corner
// turrets with spires, crenellated parapet, great east and west windows), boathouse balconies and flags on Midsummer
// Common, and moored punts along the Backs. Merged per material; punts instanced.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GROUND_Y, toWorld, yawAt, bankLeft, bankRight, START_S } from '../course.js';
import { pbr, mulberry, soften } from '../assets.js';
import { obb } from './buildings.js';

function gothicWindow(w, h) {
  const s = new THREE.Shape(), r = w / 2;
  s.moveTo(-r, 0); s.lineTo(r, 0); s.lineTo(r, h - r * 1.2);
  // two-centred pointed arch
  s.absarc(-r * 0.25, h - r * 1.2, r * 1.25, 0, Math.PI / 2 - 0.25, false);
  s.absarc(r * 0.25, h - r * 1.2, r * 1.25, Math.PI / 2 + 0.25, Math.PI, false);
  s.lineTo(-r, 0);
  return new THREE.ShapeGeometry(s, 10);
}

function kingsChapel(lm, stone, glass, lead) {
  const o = obb(lm.pts);
  if (!o) return;
  // Frame: u along the chapel (long axis), v across, y up from ground.
  const L = o.L, Wall = Math.min(o.W, 13.5);  // nave ~12 m outside walls; OSM outline includes side chapels
  const H = 24.4, turretH = 33.5, bays = 12;
  const g = [], gl = [], ld = [];
  const box = (w, h, d, x, y, z) => { const b = new THREE.BoxGeometry(w, h, d); b.translate(x, y, z); g.push(b); };
  // nave
  box(L - 4, H, Wall, 0, H / 2, 0);
  // side chapels between the buttresses (lower), both sides
  const chapelD = Math.max(0, (o.W - Wall) / 2);
  if (chapelD > 0.5) for (const sgn of [-1, 1]) box(L - 10, 9.5, chapelD, 0, 4.75, sgn * (Wall / 2 + chapelD / 2));
  const bayLen = (L - 8) / bays;
  for (const sgn of [-1, 1]) {
    for (let i = 0; i <= bays; i++) {
      const x = -(L - 8) / 2 + i * bayLen;
      const d = chapelD + 1.4;
      box(1.5, H + 0.6, d, x, (H + 0.6) / 2, sgn * (Wall / 2 + d / 2 - 0.2));        // buttress
      const p = new THREE.ConeGeometry(0.75, 4.2, 4); p.rotateY(Math.PI / 4); p.translate(x, H + 2.6, sgn * (Wall / 2 + 0.4)); g.push(p); // pinnacle
    }
    for (let i = 0; i < bays; i++) {
      const x = -(L - 8) / 2 + (i + 0.5) * bayLen;
      const w = bayLen - 2.1, wh = 13.5;
      const win = gothicWindow(w, wh);
      win.translate(x, 9.8, 0);
      if (sgn < 0) win.rotateY(Math.PI);
      // place on the nave wall face (rotate so the window faces outward along ±v)
      win.translate(0, 0, sgn * (Wall / 2 + 0.03));
      gl.push(win);
      // Perpendicular tracery: vertical mullions and two transoms in stone
      for (let k = 1; k < 5; k++) box(0.12, wh - 1.2, 0.14, x - w / 2 + (k * w) / 5, 9.8 + (wh - 1.2) / 2, sgn * (Wall / 2 + 0.08));
      for (const ty of [4.2, 8.6]) box(w, 0.14, 0.14, x, 9.8 + ty, sgn * (Wall / 2 + 0.08));
    }
    // crenellated parapet
    for (let i = 0; i < 44; i++) box(0.9, 0.9, 0.5, -(L - 4) / 2 + 0.6 + i * ((L - 5.2) / 43), H + 0.45, sgn * (Wall / 2 - 0.25));
  }
  // great east and west windows
  for (const end of [-1, 1]) {
    const win = gothicWindow(Wall - 3.4, 16);
    win.rotateY(end > 0 ? Math.PI / 2 : -Math.PI / 2);
    win.translate(end * ((L - 4) / 2 + 0.03), 6.5, 0);
    gl.push(win);
    for (let k = 1; k < 9; k++) box(0.14, 15, 0.14, end * ((L - 4) / 2 + 0.08), 6.5 + 7.5, -(Wall - 3.4) / 2 + (k * (Wall - 3.4)) / 9);
  }
  // four octagonal corner turrets with crocketed spires
  for (const su of [-1, 1]) for (const sv of [-1, 1]) {
    const x = su * ((L - 4) / 2 + 0.4), z = sv * (Wall / 2 + 0.4);
    const t = new THREE.CylinderGeometry(2.0, 2.2, turretH, 8); t.translate(x, turretH / 2, z); g.push(t);
    const band = new THREE.CylinderGeometry(2.35, 2.35, 0.6, 8); band.translate(x, turretH - 0.3, z); g.push(band);
    const spire = new THREE.ConeGeometry(2.0, 7.5, 8); spire.translate(x, turretH + 3.75, z); g.push(spire);
    const fin = new THREE.SphereGeometry(0.45, 8, 6); fin.translate(x, turretH + 7.7, z); g.push(fin);
    for (let k = 0; k < 8; k++) { // small pinnacles around the turret top
      const a = (k / 8) * Math.PI * 2, p = new THREE.ConeGeometry(0.28, 1.8, 4);
      p.translate(x + Math.cos(a) * 2.2, turretH + 0.9, z + Math.sin(a) * 2.2); g.push(p);
    }
  }
  // low-pitched lead roof
  const roof = new THREE.CylinderGeometry(Wall / 2 - 0.3, Wall / 2 - 0.3, L - 5, 3); roof.rotateZ(Math.PI / 2); roof.scale(1, 0.32, 1); roof.translate(0, H + 0.5, 0); ld.push(roof);

  // into world: u → (ux, uz), v → (-uz, ux)
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(o.ux, 0, o.uz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-o.uz, 0, o.ux));
  // makeBasis with these axes is a reflection when det < 0: fix handedness
  if (m.determinant() < 0) m.makeBasis(new THREE.Vector3(o.ux, 0, o.uz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(o.uz, 0, -o.ux));
  m.setPosition(o.cx, GROUND_Y - 0.2, o.cz);
  for (const x of g) { x.applyMatrix4(m); stone.push(x); }
  for (const x of gl) { x.applyMatrix4(m); glass.push(x); }
  for (const x of ld) { x.applyMatrix4(m); lead.push(x); }
}

// Boathouses: a first-floor balcony with railings on the river side and a flagpole with a club flag.
const CLUB_COLOURS = [0x9e1b32, 0x1d3f6e, 0x2c6e49, 0xf0c419, 0x6a2c70, 0x101010, 0xd35400, 0x7fb3d5];
function boathouses(data, stone, iron, flags) {
  const rnd = mulberry(31);
  let ci = 0;
  for (const b of data.buildings) {
    if (!/Boat Club|Boathouse/.test(b.name)) continue;
    const o = obb(b.pts);
    if (!o) continue;
    // river side: the long side whose normal points towards the course centreline (nearest course sample)
    const nx = -o.uz, nz = o.ux;
    let best = 1e9, side = 1;
    for (const sgn of [-1, 1]) {
      const px = o.cx + sgn * nx * o.W, pz = o.cz + sgn * nz * o.W;
      const d = Math.min(...data.course.pts.filter((_, i) => i % 5 === 0).map((c) => (c[0] - px) ** 2 + (c[1] - pz) ** 2));
      if (d < best) { best = d; side = sgn; }
    }
    if (best > 70 * 70) continue;
    const y = GROUND_Y + 3.4, len = Math.max(4, o.L - 1.5);
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(o.ux, 0, o.uz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx * side, 0, nz * side));
    if (m.determinant() < 0) m.makeBasis(new THREE.Vector3(-o.ux, 0, -o.uz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx * side, 0, nz * side));
    m.setPosition(o.cx + nx * side * (o.W / 2), 0, o.cz + nz * side * (o.W / 2));
    const slab = new THREE.BoxGeometry(len, 0.25, 1.6); slab.translate(0, y, 0.8); slab.applyMatrix4(m); stone.push(slab);
    const rail = new THREE.BoxGeometry(len, 0.08, 0.08); rail.translate(0, y + 1.05, 1.55); rail.applyMatrix4(m); iron.push(rail);
    for (let k = 0; k <= Math.floor(len / 1.2); k++) {
      const p = new THREE.BoxGeometry(0.05, 1.0, 0.05); p.translate(-len / 2 + k * 1.2, y + 0.55, 1.55); p.applyMatrix4(m); iron.push(p);
    }
    const poleH = b.h + 4.5;
    const pole = new THREE.CylinderGeometry(0.05, 0.07, poleH, 6); pole.translate(len / 2 - 0.4, GROUND_Y + poleH / 2, 1.2); pole.applyMatrix4(m); iron.push(pole);
    const flag = new THREE.PlaneGeometry(1.6, 1.0, 4, 1); flag.translate(len / 2 - 0.4 - 0.8, GROUND_Y + poleH - 0.6, 1.2); flag.applyMatrix4(m);
    const c = new THREE.Color(CLUB_COLOURS[ci++ % CLUB_COLOURS.length]);
    const col = new Float32Array(flag.attributes.position.count * 3).map((_, i) => [c.r, c.g, c.b][i % 3] * (0.9 + rnd() * 0.1));
    flag.setAttribute('color', new THREE.BufferAttribute(col, 3));
    flags.push(flag);
  }
}

// Punt: 7.3 m × 0.95 m open flat-bottomed boat with side boards, raked square ends and a "till" deck at the stern.
// Two geometries: the oak hull (outside, boards, till) and the darker worn interior floor.
function puntGeometry() {
  const ni = (x) => (x.index ? x.toNonIndexed() : x);
  const hull = [];
  for (const sx of [-0.45, 0.45]) { const b = new THREE.BoxGeometry(0.05, 0.36, 7.0); b.translate(sx, 0.18, 0); hull.push(b); }
  for (const sz of [-1, 1]) { // raked ends
    const e = new THREE.BoxGeometry(0.95, 0.05, 0.55); e.rotateX(sz * 0.55); e.translate(0, 0.2, sz * 3.6); hull.push(e);
  }
  const bottom = new THREE.BoxGeometry(0.95, 0.05, 7.0); bottom.translate(0, -0.02, 0); hull.push(bottom);
  const till = new THREE.BoxGeometry(0.93, 0.05, 1.05); till.translate(0, 0.34, -3.0); hull.push(till);
  const seat = new THREE.BoxGeometry(0.85, 0.05, 0.3); seat.translate(0, 0.22, 1.4); hull.push(seat);
  const floor = new THREE.BoxGeometry(0.84, 0.03, 5.6); floor.translate(0, 0.05, 0.4);
  return { hull: mergeGeometries(hull.map(ni)), floor: ni(floor) };
}
const PUNT_STATIONS = [ // [from s, to s, side (+1 right/-1 left), rafts deep]  (absolute course metres)
  [2, 50, -1, 4], [2, 40, 1, 3],          // Mill Pond / Silver Street punt station
  [196, 226, 1, 2],                       // by King's
  [430, 452, -1, 3],                      // Trinity Hall / Garret Hostel Lane
  [935, 970, 1, 4], [940, 975, -1, 3],    // Quayside by Magdalene Bridge
];
function punts(scene, sets) {
  const rnd = mulberry(41);
  const list = [];
  const p = new THREE.Vector3();
  for (const [s0, s1, side, deep] of PUNT_STATIONS) {
    for (let s = s0; s < s1; s += 7.6) {
      const bank = side > 0 ? bankRight(s) : bankLeft(s);
      for (let k = 0; k < deep; k++) {
        if (rnd() < 0.12) continue; // a few out on hire
        const lat = side * (bank - 0.7 - k * 1.02);
        toWorld(s + (rnd() - 0.5) * 0.4, lat, 0.02, p);
        list.push({ x: p.x, z: p.z, yaw: yawAt(s) + (rnd() - 0.5) * 0.05 });
      }
    }
  }
  const geo = puntGeometry();
  const hull = new THREE.InstancedMesh(geo.hull, pbr(sets, 'oak_wood_planks', { tile: 1.2, color: 0x9c8064 }), list.length);
  const floor = new THREE.InstancedMesh(geo.floor, new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: 0.9 }), list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), e = new THREE.Euler();
  list.forEach((it, i) => { q.setFromEuler(e.set(0, it.yaw, 0)); m.compose(p.set(it.x, 0.06, it.z), q, sc); hull.setMatrixAt(i, m); floor.setMatrixAt(i, m); });
  for (const mesh of [hull, floor]) { mesh.castShadow = true; mesh.receiveShadow = true; mesh.computeBoundingSphere(); scene.add(mesh); }
  return PUNT_STATIONS.map(([s0, s1, side, deep]) => ({ s0: s0 - START_S, s1: s1 - START_S, side, depth: deep * 1.02 + 0.5 }));
}

export function createLandmarks(scene, data, sets) {
  const stone = [], glass = [], lead = [], iron = [], flags = [];
  if (data.landmarks.kingsChapel?.pts) kingsChapel(data.landmarks.kingsChapel, stone, glass, lead);
  boathouses(data, stone, iron, flags);
  const mats = {
    stone: [stone, soften(pbr(sets, 'medieval_blocks_03', { tile: 2.4 }), 0xdcd2b8, 0.55)],
    glass: [glass, new THREE.MeshStandardMaterial({ color: 0x1c2228, roughness: 0.1, metalness: 0.25, side: THREE.DoubleSide })],
    lead: [lead, new THREE.MeshStandardMaterial({ color: 0x737876, roughness: 0.7 })],
    iron: [iron, new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.5 })],
    flags: [flags, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })],
  };
  for (const [list, mat] of Object.values(mats)) {
    if (!list.length) continue;
    const g = mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)));
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh);
  }
  return { puntZones: punts(scene, sets) };
}
