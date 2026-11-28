// Hand-modelled bridges at their real OpenStreetMap positions. Each builder returns geometries in metres keyed by
// material; createBridges merges them per material (a few draw calls for every bridge on the course).
// Local bridge frame: x across the river (span), y up from the water, z along the river.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GROUND_Y, toWorld, yawAt, bankLeft, bankRight, samples } from '../course.js';
import { pbr, soften } from '../assets.js';

const up = new THREE.Vector3(0, 1, 0), tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), m4 = new THREE.Matrix4();

// A box beam between two points (thickness w × h), for trusses and railings.
function beam(a, b, w, h) {
  const len = a.distanceTo(b);
  const g = new THREE.BoxGeometry(w, h, len);
  const dir = tmpA.subVectors(b, a).normalize();
  const side = tmpB.crossVectors(up, dir);
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
  side.normalize();
  const upv = new THREE.Vector3().crossVectors(dir, side).normalize();
  m4.makeBasis(side, upv, dir).setPosition((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  g.applyMatrix4(m4);
  return g;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Masonry bridge: elevation profile with arch openings, extruded across the bridge width.
// arches: [{c: centre x, half: half-width, spring: springing height, rise}]
function masonryBody(halfLen, width, deckY, hump, arches) {
  const s = new THREE.Shape();
  const N = 24;
  s.moveTo(-halfLen, -1.6);
  s.lineTo(halfLen, -1.6);
  for (let i = 0; i <= N; i++) {
    const x = halfLen - (2 * halfLen * i) / N;
    s.lineTo(x, deckY + hump * (1 - (x / halfLen) ** 2));
  }
  s.lineTo(-halfLen, -1.6);
  for (const a of arches) {
    const h = new THREE.Path();
    h.moveTo(a.c - a.half, -1.3);
    h.lineTo(a.c - a.half, a.spring);
    h.absellipse(a.c, a.spring, a.half, a.rise, Math.PI, 0, true);
    h.lineTo(a.c + a.half, -1.3);
    h.lineTo(a.c - a.half, -1.3);
    s.holes.push(h);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: false, curveSegments: 20 });
  g.translate(0, 0, -width / 2);
  return g;
}
// Parapet band following the deck curve, on both edges.
function parapets(halfLen, width, deckY, hump, height, thick) {
  const out = [];
  const s = new THREE.Shape();
  const N = 24, top = [];
  for (let i = 0; i <= N; i++) { const x = -halfLen + (2 * halfLen * i) / N; top.push([x, deckY + hump * (1 - (x / halfLen) ** 2)]); }
  s.moveTo(top[0][0], top[0][1]);
  for (const [x, y] of top) s.lineTo(x, y + height);
  for (let i = N; i >= 0; i--) s.lineTo(top[i][0], top[i][1]);
  for (const zSide of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
    g.translate(0, 0, zSide > 0 ? width / 2 - thick : -width / 2);
    out.push(g);
  }
  return out;
}
const deckAt = (x, halfLen, deckY, hump) => deckY + hump * (1 - (x / halfLen) ** 2);

function stoneBridge({ span, width = 5.5, deckY = 4.2, hump = 0.6, arches = 1, balls = false }) {
  const halfLen = span / 2 + 3;
  const list = [];
  if (arches === 1) list.push({ c: 0, half: span * 0.36, spring: 0.6, rise: 2.6 });
  else {
    const mid = span * 0.2, side = span * 0.15, pier = span * 0.075;
    list.push({ c: 0, half: mid, spring: 0.5, rise: Math.min(3.0, mid * 0.75) });
    for (const sgn of [-1, 1]) list.push({ c: sgn * (mid + pier + side), half: side, spring: 0.4, rise: Math.min(2.6, side * 0.8) });
  }
  const stone = [masonryBody(halfLen, width, deckY, hump, list), ...parapets(halfLen, width, deckY, hump, 1.0, 0.45)];
  if (balls) {
    // Clare Bridge: stone balls on square plinths along both parapets.
    for (const zSide of [-1, 1]) for (let i = 0; i < 7; i++) {
      const x = -halfLen + 1.2 + (i * (2 * halfLen - 2.4)) / 6, y = deckAt(x, halfLen, deckY, hump) + 1.0;
      const plinth = new THREE.BoxGeometry(0.7, 0.5, 0.7); plinth.translate(x, y + 0.25, zSide * (width / 2 - 0.23));
      const ball = new THREE.SphereGeometry(0.36, 14, 10); ball.translate(x, y + 0.86, zSide * (width / 2 - 0.23));
      stone.push(plinth, ball);
    }
  }
  const clear = list[0].spring + list[0].rise;
  return { geos: { stone }, pinch: arches > 1 ? list[0].half - 0.4 : null, clearance: clear };
}

// The Mathematical Bridge (Queens'): timber arch of straight members in a tangent-and-radial pattern.
function mathematicalBridge({ span }) {
  const wood = [];
  const half = span / 2 + 1.2, R = Math.max(15, half * 1.2), top = 3.9, cy = top - R;
  const n = 10, a0 = Math.asin(half / R);
  const P = [], Q = [];
  for (let i = 0; i <= n; i++) {
    const a = -a0 + (2 * a0 * i) / n;
    P.push([R * Math.sin(a), cy + R * Math.cos(a)]);
    Q.push([(R + 1.25) * Math.sin(a), cy + (R + 1.25) * Math.cos(a)]);
  }
  for (const z of [-1.35, 1.35]) {
    for (let i = 0; i < n; i++) {
      wood.push(beam(V(P[i][0], P[i][1], z), V(P[i + 1][0], P[i + 1][1], z), 0.22, 0.3));       // lower chord
      wood.push(beam(V(Q[i][0], Q[i][1], z), V(Q[i + 1][0], Q[i + 1][1], z), 0.16, 0.16));      // handrail
      wood.push(beam(V(P[i][0], P[i][1], z), V(Q[i + 1][0], Q[i + 1][1], z), 0.14, 0.14));      // tangential braces
      wood.push(beam(V(P[i + 1][0], P[i + 1][1], z), V(Q[i][0], Q[i][1], z), 0.14, 0.14));
    }
    for (let i = 0; i <= n; i++) wood.push(beam(V(P[i][0], P[i][1] - 0.2, z), V(Q[i][0], Q[i][1], z), 0.16, 0.16)); // radials
    // a lower supporting arch below the deck
    for (let i = 0; i < n; i++) wood.push(beam(V(P[i][0] * 0.98, P[i][1] - 0.75, z), V(P[i + 1][0] * 0.98, P[i + 1][1] - 0.75, z), 0.2, 0.24));
  }
  for (let i = 0; i < n; i++) { // deck planks across, stepped
    const a = P[i], b = P[i + 1];
    const g = new THREE.BoxGeometry(Math.hypot(b[0] - a[0], b[1] - a[1]) + 0.05, 0.1, 2.9);
    g.rotateZ(Math.atan2(b[1] - a[1], b[0] - a[0]));
    g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.12, 0);
    wood.push(g);
  }
  const stone = [];
  for (const sgn of [-1, 1]) { const p = new THREE.BoxGeometry(2.6, 2.6, 3.6); p.translate(sgn * (half + 0.6), GROUND_Y - 0.6, 0); stone.push(p); }
  return { geos: { wood, stone }, pinch: null, clearance: 2.9 };
}

// Garret Hostel Bridge: slender 1960 concrete hump with metal railings.
function garretHostel({ span }) {
  const half = span / 2 + 2, concrete = [], iron = [];
  const s = new THREE.Shape(), N = 30;
  for (let i = 0; i <= N; i++) { const x = -half + (2 * half * i) / N; const y = GROUND_Y + 2.3 * (1 - (x / half) ** 2); i ? s.lineTo(x, y) : s.moveTo(x, y); }
  for (let i = N; i >= 0; i--) { const x = -half + (2 * half * i) / N; s.lineTo(x, GROUND_Y + 2.3 * (1 - (x / half) ** 2) - 0.35 - 0.5 * (x / half) ** 2); }
  const g = new THREE.ExtrudeGeometry(s, { depth: 3.4, bevelEnabled: false }); g.translate(0, 0, -1.7); concrete.push(g);
  for (const z of [-1.6, 1.6]) for (let i = 0; i < N; i++) {
    const x0 = -half + (2 * half * i) / N, x1 = -half + (2 * half * (i + 1)) / N;
    const y0 = GROUND_Y + 2.3 * (1 - (x0 / half) ** 2), y1 = GROUND_Y + 2.3 * (1 - (x1 / half) ** 2);
    iron.push(beam(V(x0, y0 + 1.05, z), V(x1, y1 + 1.05, z), 0.06, 0.06));
    if (i % 2 === 0) iron.push(beam(V(x0, y0, z), V(x0, y0 + 1.05, z), 0.04, 0.04));
  }
  return { geos: { concrete, iron }, pinch: null, clearance: 2.6 };
}

// Cast-iron arch road bridge (Magdalene 1823, Victoria Avenue 1890): iron ribs, deck, railings, stone abutments.
function ironBridge({ span, width = 9, rise = 1.6 }) {
  const half = span / 2 + 1, iron = [], stone = [], deck = GROUND_Y + 2.7;
  const ribs = 5, N = 16;
  for (let r = 0; r < ribs; r++) {
    const z = -width / 2 + 0.6 + (r * (width - 1.2)) / (ribs - 1);
    for (let i = 0; i < N; i++) {
      const x0 = -half + (2 * half * i) / N, x1 = -half + (2 * half * (i + 1)) / N;
      const y0 = deck - 0.6 - rise * ((x0 / half) ** 2), y1 = deck - 0.6 - rise * ((x1 / half) ** 2);
      iron.push(beam(V(x0, y0, z), V(x1, y1, z), 0.22, 0.5));
    }
  }
  const d = new THREE.BoxGeometry(2 * half + 2, 0.5, width); d.translate(0, deck - 0.25, 0); iron.push(d);
  // Arched cast-iron facia on both faces: an arched plate with a row of open rings in the spandrels.
  for (const z of [-width / 2 - 0.05, width / 2 + 0.05]) {
    const f = new THREE.Shape(), N2 = 24;
    f.moveTo(-half, deck);
    f.lineTo(half, deck);
    for (let i = 0; i <= N2; i++) { const x = half - (2 * half * i) / N2; f.lineTo(x, deck - 0.6 - rise * ((x / half) ** 2) - 0.35); }
    for (let k = -3; k <= 3; k++) {
      const x = (k * half) / 4.2, r = 0.22 + 0.1 * Math.abs(k);
      const yc = deck - 0.35 - r;
      if (deck - 0.6 - rise * ((x / half) ** 2) - 0.3 > yc - r - 0.05) continue;
      const hole = new THREE.Path(); hole.absarc(x, yc, r, 0, Math.PI * 2, false); f.holes.push(hole);
    }
    const g = new THREE.ExtrudeGeometry(f, { depth: 0.12, bevelEnabled: false, curveSegments: 10 });
    g.translate(0, 0, z - 0.06); iron.push(g);
  }
  for (const z of [-width / 2 + 0.1, width / 2 - 0.1]) {
    iron.push(beam(V(-half - 1, deck + 1.1, z), V(half + 1, deck + 1.1, z), 0.08, 0.1));
    for (let i = 0; i <= 26; i++) { const x = -half - 1 + ((2 * half + 2) * i) / 26; iron.push(beam(V(x, deck, z), V(x, deck + 1.1, z), 0.05, 0.05)); }
  }
  for (const sgn of [-1, 1]) { const a = new THREE.BoxGeometry(3, deck + 1.6, width + 0.6); a.translate(sgn * (half + 1.2), (deck - 1.6) / 2, 0); stone.push(a); }
  return { geos: { iron, stone }, pinch: null, clearance: deck - 0.85 };
}

// Bridge of Sighs (St John's, 1831): covered Gothic gallery on a single stone arch.
function bridgeOfSighs({ span }) {
  const width = 4.6, halfLen = span / 2 + 2.5, deckY = 3.3;
  const body = stoneBridge({ span, width, deckY, hump: 0, arches: 1 });
  const stone = body.geos.stone.slice(0, 1);
  const glass = [], lead = [];
  // gallery walls with tall pointed windows (openings: dark glass panels set into the wall)
  for (const zSide of [-1, 1]) {
    const w = new THREE.BoxGeometry(2 * halfLen - 2, 4.4, 0.45); w.translate(0, deckY + 2.2, zSide * (width / 2 - 0.22)); stone.push(w);
    for (let i = 0; i < 5; i++) {
      const x = -halfLen + 3 + (i * (2 * halfLen - 6)) / 4;
      const sh = new THREE.Shape();
      sh.moveTo(-0.55, 0); sh.lineTo(0.55, 0); sh.lineTo(0.55, 2.0);
      sh.absarc(0, 2.0, 0.55, 0, Math.PI, false); sh.lineTo(-0.55, 0);
      const g = new THREE.ShapeGeometry(sh, 8);
      g.translate(x, deckY + 1.0, 0);
      if (zSide < 0) g.rotateY(Math.PI);
      g.translate(0, 0, zSide * (width / 2 + 0.02));
      glass.push(g);
      // tracery: a stone mullion and a pinnacle on the buttress between windows
      const mull = new THREE.BoxGeometry(0.08, 2.4, 0.06); mull.translate(x, deckY + 2.2, zSide * (width / 2 + 0.04)); stone.push(mull);
    }
    for (let i = 0; i <= 5; i++) {
      const x = -halfLen + 1.9 + (i * (2 * halfLen - 3.8)) / 5;
      const b = new THREE.BoxGeometry(0.55, 4.9, 0.4); b.translate(x, deckY + 2.45, zSide * (width / 2 + 0.15)); stone.push(b);
      const p = new THREE.ConeGeometry(0.3, 1.1, 4); p.rotateY(Math.PI / 4); p.translate(x, deckY + 5.45, zSide * (width / 2 + 0.15)); stone.push(p);
    }
    // crenellated parapet
    for (let i = 0; i < 14; i++) { const c = new THREE.BoxGeometry(0.6, 0.5, 0.45); c.translate(-halfLen + 1.4 + i * ((2 * halfLen - 2.8) / 13), deckY + 4.65, zSide * (width / 2 - 0.22)); stone.push(c); }
  }
  // roof (lead, low pitch) and gable ends meeting the colleges
  const roof = new THREE.CylinderGeometry(width / 2, width / 2, 2 * halfLen - 2, 3, 1, false);
  roof.rotateZ(Math.PI / 2); roof.scale(1, 0.35, 1); roof.translate(0, deckY + 4.45, 0); lead.push(roof);
  return { geos: { stone, glass, lead }, pinch: null, clearance: body.clearance };
}

// Generic modern footbridge for other OSM bridges over the course.
function footbridge({ span }) {
  const half = span / 2 + 1.5, deck = GROUND_Y + 1.9, concrete = [], iron = [];
  const d = new THREE.BoxGeometry(2 * half, 0.5, 2.8); d.translate(0, deck - 0.25, 0); concrete.push(d);
  for (const z of [-1.35, 1.35]) {
    iron.push(beam(V(-half, deck + 1.1, z), V(half, deck + 1.1, z), 0.07, 0.07));
    for (let i = 0; i <= 12; i++) { const x = -half + (2 * half * i) / 12; iron.push(beam(V(x, deck, z), V(x, deck + 1.1, z), 0.05, 0.05)); }
  }
  for (const sgn of [-1, 1]) { const p = new THREE.BoxGeometry(1.2, deck + 1.6, 3); p.translate(sgn * (half - 0.4), (deck - 1.6) / 2, 0); concrete.push(p); }
  return { geos: { concrete, iron }, pinch: null, clearance: deck - 0.5 };
}

const NAMED = {
  mathematical: (span) => mathematicalBridge({ span }),
  kingsBridge: (span) => stoneBridge({ span, arches: 1, deckY: 3.6, hump: 0.7, width: 4.2 }),
  clareBridge: (span) => stoneBridge({ span, arches: 3, deckY: 4.4, hump: 1.0, width: 5.2, balls: true }),
  garretHostel: (span) => garretHostel({ span }),
  trinityBridge: (span) => stoneBridge({ span, arches: 3, deckY: 4.0, hump: 0.5, width: 6.5 }),
  kitchenBridge: (span) => stoneBridge({ span, arches: 1, deckY: 3.8, hump: 0.8, width: 4.4 }),
  bridgeOfSighs: (span) => bridgeOfSighs({ span }),
  magdalene: (span) => ironBridge({ span, width: 10, rise: 1.2 }),
  victoriaAvenue: (span) => ironBridge({ span, width: 12, rise: 1.8 }),
};

// Course distance where a polyline crosses the course centreline (or -1).
function crossing(line) {
  const { X, Z, N, STEP } = samples();
  for (let k = 0; k < line.length - 1; k++) {
    const ax = line[k][0], az = line[k][1], bx = line[k + 1][0], bz = line[k + 1][1];
    for (let i = 0; i < N - 1; i++) {
      const cx = X[i], cz = Z[i], dx = X[i + 1] - cx, dz = Z[i + 1] - cz, ex = bx - ax, ez = bz - az;
      const den = ex * dz - ez * dx;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((cx - ax) * dz - (cz - az) * dx) / den, u = ((cx - ax) * ez - (cz - az) * ex) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return (i + u) * STEP;
    }
  }
  return -1;
}

export function createBridges(scene, data, sets) {
  const placed = [];   // { s, clearance, pinch, halfWidth }
  const bins = { stone: [], wood: [], iron: [], concrete: [], glass: [], lead: [] };
  const pos = new THREE.Vector3();
  function place(builder, s, name) {
    const span = bankLeft(s) + bankRight(s) + 1.0;
    const b = builder(span);
    toWorld(s, (bankRight(s) - bankLeft(s)) / 2, 0, pos);
    const yaw = yawAt(s);
    m4.makeRotationY(yaw);
    m4.setPosition(pos);
    for (const [k, list] of Object.entries(b.geos)) for (const g of list) { g.applyMatrix4(m4); bins[k].push(g); }
    placed.push({ s, name, clearance: b.clearance, pinch: b.pinch, center: (bankRight(s) - bankLeft(s)) / 2 });
  }
  const used = [];
  for (const [key, builder] of Object.entries(NAMED)) {
    const lm = data.landmarks[key];
    if (!lm) continue;
    place(builder, lm.s, lm.name);
    used.push(lm.s);
  }
  // Every other OSM bridge that crosses the river: a plain footbridge.
  for (const r of data.roads) {
    if (!r.bridge) continue;
    const s = crossing(r.pts);
    if (s < 0 || used.some((u) => Math.abs(u - s) < 25)) continue;
    used.push(s);
    place((span) => footbridge({ span }), s, r.name || 'footbridge');
  }

  const mats = {
    stone: soften(pbr(sets, 'medieval_blocks_03', { tile: 2.2 }), 0xd9cfb6, 0.5),
    wood: pbr(sets, 'oak_wood_planks', { tile: 1.5, color: 0xb89a7a }),
    iron: new THREE.MeshStandardMaterial({ color: 0x2b2f2e, roughness: 0.55, metalness: 0.6 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0xc9c5bc, roughness: 0.85 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1a2026, roughness: 0.12, metalness: 0.2, side: THREE.DoubleSide }),
    lead: new THREE.MeshStandardMaterial({ color: 0x6f7472, roughness: 0.7 }),
  };
  for (const [k, list] of Object.entries(bins)) {
    if (!list.length) continue;
    const g = mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mats[k]);
    mesh.castShadow = true; mesh.receiveShadow = true;
    scene.add(mesh);
  }
  placed.sort((a, b) => a.s - b.s);
  return placed;
}
