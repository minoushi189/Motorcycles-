// Simulation: rigid hull + crew + oars, per-triangle hydro, lockable rotational DOFs. Pure module.
// Internal frame: z-up, metres, kg, s, right-handed. x = river direction (boat moves +x), y = port (left), z = up.
// Deterministic: fixed internal step (cfg.dt, default 1/480 s), no randomness.
import { bounds, centreOnBBox, eulerZYX, massProperties, rotateMesh, scaleMesh, triNormals, createRaycaster, decimate, makeMesh, badEdges, orientOutward } from './mesh.js';
import { buildAssetMesh } from './assets.js';
import { createHydro, computeHydro, ittcCf } from './hydro.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;

export const DEFAULTS = {
  asset: 'banana', asset_params: {}, title: '',
  scale: 'fit', target_length: 17,
  orientation_deg: [0, 0, 0],
  mass_model: { type: 'shell', areal_density: 6 },
  ballast: null,
  water: { rho: 1000, g: 9.81, nu: 1.05e-6 },
  hydro: { CpFront: 0.75, CpBack: 0.75, formFactor: 0.25, heaveZeta: 0.25, rollZeta: 0.06, surgeAddedFrac: 0.05, rollAddedFrac: 0.15,
    clarkeScale: 1.0, friction: true, addedMass: true, addedMassTau: 0.3 },
  dof: { yaw: true, pitch: false, roll: true },
  crew: { max_rowers: 8, cox: true, rower_mass: 82, cox_mass: 55, seat_pitch: 1.45, min_deck_width: 0.36, max_deck_slope_deg: 30,
    deck_flat_tol: 0.25, grip_deg: 20, cg_height: 0.38, rigger_out: 0.45, pin_height: 0.12, oar_reach: 2.25, max_oar_slope_deg: 24,
    blade_area: 0.12, blade_cd: 1.8, peak_handle_force: 1100, inboard: 0.36, outboard: 1.0, catch_deg: -55, finish_deg: 35, slide: 0.75,
    first_seat_side: -1, cox_reserve: 1.1, seat_submerge: 0.35, blade_depth: 0.15 },
  stroke: { ai_rate: 30, ai_power: 1.0 },
  dt: 1 / 480,
  initial: { roll_deg: 0, yaw_deg: 0, speed: 0 },
  max_physics_tris: 6000,
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v);
export function mergeConfig(base, over) {
  const out = { ...base };
  for (const k of Object.keys(over || {})) out[k] = isObj(base[k]) && isObj(over[k]) ? mergeConfig(base[k], over[k]) : over[k];
  return out;
}

// ---------- small dense helpers (scratch-based, no allocation in step) ----------
function solve3(A, b, x) {
  // Gaussian elimination with partial pivoting on a copy in place (A, b destroyed)
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(A[3 * r + c]) > Math.abs(A[3 * p + c])) p = r;
    if (p !== c) { for (let k = 0; k < 3; k++) { const t = A[3 * c + k]; A[3 * c + k] = A[3 * p + k]; A[3 * p + k] = t; } const t = b[c]; b[c] = b[p]; b[p] = t; }
    const d = A[4 * c];
    for (let r = c + 1; r < 3; r++) { const f = A[3 * r + c] / d; for (let k = c; k < 3; k++) A[3 * r + k] -= f * A[3 * c + k]; b[r] -= f * b[c]; }
  }
  for (let r = 2; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < 3; k++) s -= A[3 * r + k] * x[k]; x[r] = s / A[4 * r]; }
  return x;
}
// solve n×n (n ≤ 3) stored in 3×3 layout
function solveN(n, A, b, x) {
  if (n === 3) return solve3(A, b, x);
  if (n === 2) { const d = A[0] * A[4] - A[1] * A[3]; x[0] = (b[0] * A[4] - A[1] * b[1]) / d; x[1] = (A[0] * b[1] - A[3] * b[0]) / d; return x; }
  if (n === 1) { x[0] = b[0] / A[0]; return x; }
  return x;
}

// Rz(ψ) diag(a,b,c) Rz(ψ)ᵀ, written into (or added to) M
function rotDiag(M, a, bb, c, add, cps, sps) {
  const xx = a * cps * cps + bb * sps * sps, yy = a * sps * sps + bb * cps * cps, xy = (a - bb) * cps * sps;
  if (add) { M[0] += xx; M[1] += xy; M[3] += xy; M[4] += yy; M[8] += c; }
  else { M[0] = xx; M[1] = xy; M[2] = 0; M[3] = xy; M[4] = yy; M[5] = 0; M[6] = 0; M[7] = 0; M[8] = c; }
}
// force (fx,fy,fz) at world point p: add to F and to the torque T about xc
function addAt(F, T, xc, px, py, pz, fx, fy, fz) {
  F[0] += fx; F[1] += fy; F[2] += fz;
  const rx = px - xc[0], ry = py - xc[1], rz = pz - xc[2];
  T[0] += ry * fz - rz * fy; T[1] += rz * fx - rx * fz; T[2] += rx * fy - ry * fx;
}

function checkedMesh(m) {
  if (!m || !m.pos || !m.idx || m.pos.length % 3 || m.idx.length % 3 || m.idx.length < 12) throw new Error('config.mesh needs { pos: [x,y,z,...], idx: [a,b,c,...] } with at least 4 triangles');
  const out = makeMesh(Float64Array.from(m.pos), Uint32Array.from(m.idx));
  for (let i = 0; i < out.pos.length; i++) if (!Number.isFinite(out.pos[i])) throw new Error('config.mesh.pos has a non-finite value');
  for (let i = 0; i < out.idx.length; i++) if (out.idx[i] >= out.pos.length / 3) throw new Error('config.mesh.idx refers to a missing vertex');
  const bad = badEdges(out);
  if (bad) throw new Error(`config.mesh is not watertight (${bad} bad edges): weld it first (mesh.js weld / prepareCustomMesh)`);
  if (m.attr) out.attr = m.attr;
  return orientOutward(out);
}

export class Simulation {
  constructor(config = {}) {
    const cfg = (this.cfg = mergeConfig(DEFAULTS, config));
    this.dt = cfg.dt;
    this.t = cfg.t0 ?? 0;
    const W = cfg.water;
    this.rho = W.rho; this.g = W.g; this.nu = W.nu;

    // ---------- geometry ----------
    // Geometry: a caller-supplied closed mesh (config.mesh = { pos: [x,y,z,...] metres, idx: [a,b,c,...] },
    // z-up, long axis +x) or a built-in generator (config.asset). Nothing is loaded from files.
    let mesh = config.mesh ? checkedMesh(config.mesh) : buildAssetMesh(cfg.asset, cfg.asset_params);
    const [or, op, oy] = cfg.orientation_deg.map((d) => d * D2R);
    rotateMesh(mesh, eulerZYX(oy, op, or));
    centreOnBBox(mesh);
    let b = bounds(mesh);
    const scale = cfg.scale === 'fit' ? cfg.target_length / Math.max(...b.size) : Number(cfg.scale);
    scaleMesh(mesh, scale);
    centreOnBBox(mesh);
    this.scale = scale;
    this.renderMesh = mesh;                 // body frame, origin = bbox centre (= hull reference point)
    this.mesh = decimate(mesh, cfg.max_physics_tris);
    this.bounds = bounds(this.mesh);
    this.nb = triNormals(this.mesh);
    const nv = this.mesh.pos.length / 3, nt = this.mesh.idx.length / 3;
    this.Pw = new Float64Array(3 * nv);
    this.Nw = new Float64Array(3 * nt);
    this.ho = createHydro(nt);
    this.ray = createRaycaster(mesh);

    // ---------- hull mass ----------
    const mm = cfg.mass_model;
    let kind = mm.type === 'solid' ? 'solid' : mm.type === 'shell' ? 'shell' : mm.distribution === 'shell' ? 'shell' : 'solid';
    const mp = massProperties(mesh, kind);
    const dens = mm.type === 'solid' ? mm.density : mm.type === 'shell' ? mm.areal_density : mm.mass / mp.amount;
    this.hull = { mass: mp.amount * dens, com: mp.com, I: Array.from(mp.I, (v) => v * dens) };
    this.points = [];
    if (cfg.ballast && cfg.ballast.mass > 0) this.points.push({ mass: cfg.ballast.mass, pos: cfg.ballast.pos.slice(), own: [0, 0, 0] });

    // ---------- state ----------
    this.o = new Float64Array(3);            // body origin (hull reference point) in world
    this.R = new Float64Array(9);
    this.eul = new Float64Array(3);          // yaw ψ, pitch θ, roll φ
    this.qd = new Float64Array(3);           // ψ̇ θ̇ φ̇
    this.xc = new Float64Array(3);           // composite COM, world
    this.v = new Float64Array(3);            // COM velocity
    this.w = new Float64Array(3);            // angular velocity, world
    this.cb = new Float64Array(3);           // composite COM, body
    this.Ib = new Float64Array(9);           // composite inertia about cb, body
    this.free = [cfg.dof.yaw, cfg.dof.pitch, cfg.dof.roll];
    this.eul[0] = (cfg.initial.yaw_deg || 0) * D2R;
    this.eul[2] = (cfg.initial.roll_deg || 0) * D2R;
    eulerZYX(this.eul[0], this.eul[1], this.eul[2], this.R);

    // ---------- crew ----------
    // blade: x the blade's drag (its grip on the water), 1 = as configured. The water's drag, not the crew's power,
    // usually sets the blade force, so this is what makes one side's strokes pull harder.
    this.ai = { phase: 0, rate: cfg.stroke.ai_rate, power: cfg.stroke.ai_power, blade: 1 };
    this.user = { phase: 0, rate: cfg.stroke.ai_rate, power: cfg.stroke.ai_power, blade: 1, lean: 0, external: false, hold: false };
    this.crew = [];
    this.swimmers = [];
    this.events = [];
    this.seating = null;
    if (cfg.crew.max_rowers > 0 || cfg.crew.cox) this.seatCrew();
    this.updateComposite(false);

    // ---------- initial heave (ρ g V = m g), oars rigged to the freeboard ----------
    this.settleHeave();
    this.rigOars();
    const u0 = cfg.initial.speed || 0;
    this.v[0] = u0 * Math.cos(this.eul[0]); this.v[1] = u0 * Math.sin(this.eul[0]);

    // added-mass filter state
    this.amInit = false;
    this.am = { m11: 0, m22: 0, m33: 0, L: 0 };
    this.wlg = { L: 0, B: 0, T: 0 };
    this.tel = {};
    this.forces = { yawAI: 0, yawUser: 0, yawHull: 0, yawClarke: 0, thrustAI: 0, thrustUser: 0 };
    // scratch
    this._A = new Float64Array(9); this._b = new Float64Array(3); this._x = new Float64Array(3);
    this._Iw = new Float64Array(9); this._J = new Float64Array(9); this._MA = new Float64Array(9);
    this._F = new Float64Array(3); this._T = new Float64Array(3);
    this._cols = new Float64Array(9); this._rhs = new Float64Array(3); this._qdd = new Float64Array(3); this.acc = new Float64Array(3);
    this._fi = [0, 1, 2].filter((k) => this.free[k]); this._nfree = this._fi.length;
    this.recomputeWorld();
  }

  // ---------- crew seating (body frame) ----------
  seatCrew() {
    const C = this.cfg.crew, ray = this.ray, b = this.bounds;
    const tol = 0.03, dy = 0.08;
    const topAt = (x) => {
      let best = -Infinity;
      const ys = [], zs = [];
      for (let y = b.lo[1]; y <= b.hi[1] + 1e-9; y += dy) { const z = ray(x, y); ys.push(y); zs.push(z); if (z > best) best = z; }
      if (!(best > -Infinity)) return null;
      // plateau: contiguous run within tol of the max that contains the first max; take its middle
      let k = zs.findIndex((z) => z === best), lo = k, hi = k;
      while (lo > 0 && zs[lo - 1] >= best - tol) lo--;
      while (hi < zs.length - 1 && zs[hi + 1] >= best - tol) hi++;
      const y = (ys[lo] + ys[hi]) / 2, z = ray(x, y);
      return Number.isFinite(z) ? { y, z } : null;
    };
    const halfW = C.min_deck_width / 2, hx = 0.25;
    const fit = (x) => {
      const top = topAt(x);
      if (!top) return null;
      const { y, z } = top;
      const zl = ray(x, y + halfW), zr = ray(x, y - halfW), zf = ray(x + hx, y), zb = ray(x - hx, y);
      if (![zl, zr, zf, zb].every(Number.isFinite)) return null;
      if (z - Math.min(zl, zr) > C.deck_flat_tol) return null;
      const gx = (zf - zb) / (2 * hx), gy = (zl - zr) / (2 * halfW);
      const l = Math.hypot(gx, gy, 1), n = [-gx / l, -gy / l, 1 / l];
      const tilt = Math.acos(n[2]) * R2D;
      if (tilt > C.max_deck_slope_deg) return null;
      return { x, y, z, n, tilt };
    };
    const xs = [];
    for (let x = b.lo[0] + 0.05; x <= b.hi[0] - 0.05; x += 0.1) xs.push(x);
    const ok = xs.map((x) => !!fit(x));
    let bestA = -1, bestB = -1;
    for (let i = 0; i < xs.length; ) {
      if (!ok[i]) { i++; continue; }
      let j = i; while (j + 1 < xs.length && ok[j + 1]) j++;
      if (bestA < 0 || xs[j] - xs[i] > xs[bestB] - xs[bestA]) { bestA = i; bestB = j; }
      i = j + 1;
    }
    this.seating = { valid: bestA >= 0, x0: bestA >= 0 ? xs[bestA] : 0, x1: bestA >= 0 ? xs[bestB] : 0 };
    if (bestA < 0) return;
    const x0 = xs[bestA], x1 = xs[bestB], span = x1 - x0;
    const cox = C.cox ? C.cox_reserve : 0;
    const n = C.max_rowers > 0 ? Math.max(0, Math.min(C.max_rowers, Math.floor((span - cox) / C.seat_pitch) + 1)) : 0;
    this.seating.span = span; this.seating.n = n;
    const mid = (x0 + cox + x1) / 2;
    const people = [];
    for (let i = 0; i < n; i++) {
      const x = mid + (i - (n - 1) / 2) * C.seat_pitch;
      const s = fit(x) || fit(x + 0.05) || fit(x - 0.05);
      if (!s) continue;
      const side = (i % 2 === 0 ? 1 : -1) * C.first_seat_side;
      people.push(this.makePerson(s, 'rower', side, people.length));
    }
    if (C.cox) {
      // the cox sits in the reserve just astern of the stroke seat (never past the end of the valid deck)
      const xs0 = n ? mid - ((n - 1) / 2) * C.seat_pitch : x1;
      const xc = Math.max(x0 + 0.05, xs0 - cox);
      const s = fit(xc) || fit(xc + 0.05) || fit(x0 + 0.1);
      if (s) people.push(this.makePerson(s, 'cox', 0, people.length));
    }
    this.crew = people;
  }

  makePerson(s, role, side, id) {
    const C = this.cfg.crew, m = role === 'cox' ? C.cox_mass : C.rower_mass, h = C.cg_height;
    const cg = [s.x + s.n[0] * h, s.y + s.n[1] * h, s.z + s.n[2] * h];
    const p = {
      id, role, side, mass: m, seat: [s.x, s.y, s.z], normal: s.n, tilt0: s.tilt, cg, onboard: true,
      pinB: [0, 0, 0], pinW: new Float64Array(3), bladeW: new Float64Array(3), handleW: new Float64Array(3),
      reach: C.oar_reach, outboard: C.oar_reach, inboard: C.oar_reach * C.inboard, arcScale: 1, hw: 0,
      theta: 0, thetaDot: 0, drive: false, tau: 0, slide: 0, slideAcc: 0, bladeIn: false, bladeForce: 0, slip: 0, prof: 0,
      seatW: new Float64Array(3), tiltNow: s.tilt,
    };
    if (role === 'rower') {
      // rigger half-width: march outward from the seat until the raycast misses
      let hw = 0;
      for (let d = 0.02; d < 20; d += 0.02) { if (!Number.isFinite(this.ray(s.x, s.y + side * d))) break; hw = d; }
      p.hw = hw;
      p.pinB = [s.x + 0.1, s.y + side * (hw + C.rigger_out), s.z + C.pin_height];
    }
    return p;
  }

  // Composite mass properties: hull + ballast + onboard crew (point masses with small own inertia).
  updateComposite(keepMotion = true) {
    const H = this.hull, old = [this.cb[0], this.cb[1], this.cb[2]];
    const items = [{ mass: H.mass, pos: H.com, I: H.I }];
    for (const p of this.points) items.push({ mass: p.mass, pos: p.pos, I: null });
    for (const c of this.crew) if (c.onboard) items.push({ mass: c.mass, pos: c.cg, I: [0.06 * c.mass, 0, 0, 0, 0.06 * c.mass, 0, 0, 0, 0.02 * c.mass] });
    let m = 0; const cb = [0, 0, 0];
    for (const it of items) { m += it.mass; for (let k = 0; k < 3; k++) cb[k] += it.mass * it.pos[k]; }
    for (let k = 0; k < 3; k++) cb[k] /= m;
    const I = new Float64Array(9);
    for (const it of items) {
      const d = [it.pos[0] - cb[0], it.pos[1] - cb[1], it.pos[2] - cb[2]], d2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) I[3 * r + q] += (it.I ? it.I[3 * r + q] : 0) + it.mass * ((r === q ? d2 : 0) - d[r] * d[q]);
    }
    this.mass = m; this.Ib.set(I);
    this.cb[0] = cb[0]; this.cb[1] = cb[1]; this.cb[2] = cb[2];
    if (keepMotion) {
      // COM moved inside the body: keep the rigid velocity field continuous, v_new = v_old + ω × R(c_new − c_old)
      const R = this.R, dx = cb[0] - old[0], dy = cb[1] - old[1], dz = cb[2] - old[2];
      const ex = R[0] * dx + R[1] * dy + R[2] * dz, ey = R[3] * dx + R[4] * dy + R[5] * dz, ez = R[6] * dx + R[7] * dy + R[8] * dz;
      const w = this.w;
      this.v[0] += w[1] * ez - w[2] * ey; this.v[1] += w[2] * ex - w[0] * ez; this.v[2] += w[0] * ey - w[1] * ex;
      this.xc[0] += ex; this.xc[1] += ey; this.xc[2] += ez;
    }
  }

  // ---------- kinematics helpers ----------
  recomputeWorld() {
    const R = this.R, P = this.mesh.pos, Pw = this.Pw, o = this.o, nb = this.nb, Nw = this.Nw;
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i], y = P[i + 1], z = P[i + 2];
      Pw[i] = o[0] + R[0] * x + R[1] * y + R[2] * z;
      Pw[i + 1] = o[1] + R[3] * x + R[4] * y + R[5] * z;
      Pw[i + 2] = o[2] + R[6] * x + R[7] * y + R[8] * z;
    }
    for (let i = 0; i < nb.length; i += 3) {
      const x = nb[i], y = nb[i + 1], z = nb[i + 2];
      Nw[i] = R[0] * x + R[1] * y + R[2] * z; Nw[i + 1] = R[3] * x + R[4] * y + R[5] * z; Nw[i + 2] = R[6] * x + R[7] * y + R[8] * z;
    }
    const cb = this.cb;
    this.xc[0] = o[0] + R[0] * cb[0] + R[1] * cb[1] + R[2] * cb[2];
    this.xc[1] = o[1] + R[3] * cb[0] + R[4] * cb[1] + R[5] * cb[2];
    this.xc[2] = o[2] + R[6] * cb[0] + R[7] * cb[1] + R[8] * cb[2];
  }
  toWorld(pb, out) {
    const R = this.R, o = this.o;
    out[0] = o[0] + R[0] * pb[0] + R[1] * pb[1] + R[2] * pb[2];
    out[1] = o[1] + R[3] * pb[0] + R[4] * pb[1] + R[5] * pb[2];
    out[2] = o[2] + R[6] * pb[0] + R[7] * pb[1] + R[8] * pb[2];
    return out;
  }
  setAttitude(yaw, pitch, roll) {
    this.eul[0] = yaw; this.eul[1] = pitch; this.eul[2] = roll;
    eulerZYX(yaw, pitch, roll, this.R);
  }
  hydroStatic() {
    this.recomputeWorld();
    const s = this._hs || (this._hs = { cx: 0, cy: 0, cz: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, rho: 0, g: 0, CpF: 0, CpB: 0, Cf: 0, dyn: false });
    s.cx = this.xc[0]; s.cy = this.xc[1]; s.cz = this.xc[2]; s.rho = this.rho; s.g = this.g; s.dyn = false;
    return computeHydro(this.Pw, this.mesh.idx, this.Nw, s, this.ho);
  }
  // Bisect the body height so that ρ g V_sub = m g at the current attitude (80 iterations).
  settleHeave() {
    const b = this.bounds, ext = Math.hypot(...b.size);
    let lo = -ext, hi = ext;
    const target = this.mass / this.rho;
    for (let i = 0; i < 80; i++) {
      const mid = (lo + hi) / 2;
      this.o[2] = mid;
      const V = this.hydroStatic().Vsub;
      if (V > target) lo = mid; else hi = mid;
    }
    this.o[2] = (lo + hi) / 2;
    this.hydroStatic();
  }

  // ---------- oars rigged to the freeboard ----------
  rigOars() {
    const C = this.cfg.crew, tmp = new Float64Array(3);
    for (const p of this.crew) {
      if (p.role !== 'rower') continue;
      this.toWorld(p.pinB, tmp);
      const h = tmp[2] + C.blade_depth;
      const reach = Math.max(C.oar_reach, h / Math.tan(C.max_oar_slope_deg * D2R));
      p.reach = reach;
      p.arcScale = Math.min(1, 3.15 / reach);
      p.outboard = Math.hypot(reach, h);
      p.inboard = C.inboard * p.outboard;
      p.catchA = C.catch_deg * D2R * p.arcScale;
      p.finishA = C.finish_deg * D2R * p.arcScale;
    }
  }

  // ---------- stroke kinematics ----------
  strokeState(p, phase, rate) {
    const C = this.cfg.crew;
    const T = 60 / Math.max(1, rate);
    const D = Math.min(0.5, Math.max(0.3, 0.82 / T));
    const Td = D * T, Tr = (1 - D) * T, S = C.slide;
    const thc = p.catchA, thf = p.finishA;
    phase = phase - Math.floor(phase);
    if (phase < D) {
      const tau = phase / D;
      p.drive = true; p.tau = tau;
      p.theta = thc + (thf - thc) * (1 - Math.cos(Math.PI * tau)) / 2;
      p.thetaDot = ((thf - thc) * Math.PI / (2 * Td)) * Math.sin(Math.PI * tau);
      const st = Math.min(1, tau / 0.7);
      p.slide = -S / 2 + S * (1 - Math.cos(Math.PI * st)) / 2;
      const k = Math.PI / (0.7 * Td);
      p.slideAcc = tau < 0.7 ? (S / 2) * k * k * Math.cos(Math.PI * st) : 0;
      const sn = Math.sin(Math.PI * tau);
      p.prof = Math.pow(Math.max(0, sn), 1.1) * (1 + 0.25 * Math.cos(Math.PI * tau));
    } else {
      const tau = (phase - D) / (1 - D);
      p.drive = false; p.tau = tau;
      p.theta = thf + (thc - thf) * (1 - Math.cos(Math.PI * tau)) / 2;
      p.thetaDot = ((thc - thf) * Math.PI / (2 * Tr)) * Math.sin(Math.PI * tau);
      p.slide = S / 2 - S * (1 - Math.cos(Math.PI * tau)) / 2;
      const k = Math.PI / Tr;
      p.slideAcc = -(S / 2) * k * k * Math.cos(Math.PI * tau);
      p.prof = 0;
    }
  }

  // ---------- one fixed step ----------
  step(dtIn) {
    const dt = dtIn ?? this.dt;
    const cfg = this.cfg, HY = cfg.hydro, CR = cfg.crew, rho = this.rho, g = this.g;
    // clocks
    this.ai.phase = (this.ai.phase + (this.ai.rate / 60) * dt) % 1;
    if (!this.user.external) this.user.phase = (this.user.phase + (this.user.rate / 60) * dt) % 1;

    this.recomputeWorld();
    const R = this.R, xc = this.xc, v = this.v, w = this.w, eul = this.eul;
    const psi = eul[0], cps = Math.cos(psi), sps = Math.sin(psi);
    // heading-frame velocities
    const uh = v[0] * cps + v[1] * sps, vh = -v[0] * sps + v[1] * cps;
    const U = Math.hypot(uh, vh);

    // ---- hydro ----
    const L0 = this.am.L || (this.bounds.size[0]);
    const Cf = HY.friction === false ? 0 : ittcCf(Math.max(U, 1e-3), L0, this.nu, HY.formFactor);
    const s = this._hd || (this._hd = { dyn: true });
    s.cx = xc[0]; s.cy = xc[1]; s.cz = xc[2]; s.vx = v[0]; s.vy = v[1]; s.vz = v[2]; s.wx = w[0]; s.wy = w[1]; s.wz = w[2];
    s.rho = rho; s.g = g; s.CpF = HY.CpFront; s.CpB = HY.CpBack; s.Cf = Cf; s.dyn = true;
    const ho = computeHydro(this.Pw, this.mesh.idx, this.Nw, s, this.ho);

    // ---- waterline geometry (heading frame) → L, B, T ----
    let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
    const wl = ho.wl;
    for (let i = 0; i < ho.nwl * 2; i++) {
      const x = wl[3 * i], y = wl[3 * i + 1];
      const xh = x * cps + y * sps, yh = -x * sps + y * cps;
      if (xh < xmin) xmin = xh; if (xh > xmax) xmax = xh; if (yh < ymin) ymin = yh; if (yh > ymax) ymax = yh;
    }
    let L = ho.nwl ? xmax - xmin : this.bounds.size[0], B = ho.nwl ? ymax - ymin : this.bounds.size[1];
    const Tdr = Math.max(ho.draft, 1e-3);
    L = Math.max(L, 1e-2); B = Math.max(B, 1e-2);
    this.wlg.L = L; this.wlg.B = B; this.wlg.T = Tdr;

    // ---- added mass (strip theory), low-pass filtered ----
    const Vs = Math.max(ho.Vsub, 0);
    let m11 = HY.surgeAddedFrac * rho * Vs;
    let m22 = Math.max(rho * (Math.PI / 2) * Tdr * Tdr * L, 0.1 * rho * Vs);
    let m33 = rho * (Math.PI / 8) * B * B * L;
    if (HY.addedMass === false) { m11 = m22 = m33 = 0; }
    const am = this.am;
    if (!this.amInit) { am.m11 = m11; am.m22 = m22; am.m33 = m33; am.L = L; this.amInit = true; }
    else {
      const a = Math.min(1, dt / HY.addedMassTau);
      am.m11 += a * (m11 - am.m11); am.m22 += a * (m22 - am.m22); am.m33 += a * (m33 - am.m33); am.L += a * (L - am.L);
    }
    const Lf = am.L;
    // rigid inertia in world
    const Ib = this.Ib, Iw = this._Iw;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let k = 0; k < 3; k++) for (let l = 0; l < 3; l++) sum += R[3 * r + k] * Ib[3 * k + l] * R[3 * c + l];
      Iw[3 * r + c] = sum;
    }
    // roll inertia about the heading axis h = (cψ, sψ, 0)
    const Ixx_h = cps * cps * Iw[0] + 2 * cps * sps * Iw[1] + sps * sps * Iw[4];
    const I44 = HY.addedMass === false ? 0 : HY.rollAddedFrac * Ixx_h;
    const I55 = HY.addedMass === false ? 0 : am.m33 * Lf * Lf / 12;
    const I66 = HY.addedMass === false ? 0 : am.m22 * Lf * Lf / 12;
    // add I_A (heading frame diag rotated by yaw) and form M_A
    const MA = this._MA;
    rotDiag(MA, am.m11, am.m22, am.m33, false, cps, sps);
    rotDiag(Iw, I44, I55, I66, true, cps, sps);

    // ---- force and torque accumulation (about the COM) ----
    const F = this._F, Tq = this._T;
    F[0] = ho.F[0]; F[1] = ho.F[1]; F[2] = ho.F[2] - this.mass * g;
    Tq[0] = ho.T[0]; Tq[1] = ho.T[1]; Tq[2] = ho.T[2];
    const fr = this.forces;
    const yawHull = ho.Tdyn[2];

    // radiation damping
    const mtot = this.mass;
    const c33 = 2 * HY.heaveZeta * Math.sqrt(rho * g * ho.Awp * (mtot + am.m33));
    F[2] -= c33 * v[2];
    const I44tot = Ixx_h + I44;
    const c44 = 2 * HY.rollZeta * Math.sqrt(Math.max(0, rho * g * (Lf * B * B * B / 12) * I44tot));
    const wroll = w[0] * cps + w[1] * sps;
    Tq[0] -= c44 * wroll * cps; Tq[1] -= c44 * wroll * sps;

    // Clarke (1982) linear manoeuvring derivatives
    let yawClarke = 0;
    if (HY.clarkeScale && ho.Vsub > 0) {
      const k = Math.PI * (Tdr / Lf) * (Tdr / Lf);
      const CB = Math.min(1, Math.max(0.3, ho.Vsub / (Lf * B * Tdr)));
      const BT = B / Tdr, BL = B / Lf, TL = Tdr / Lf;
      const Yv = -k * (1 + 0.40 * CB * BT), Yr = -k * (-0.5 + 2.2 * BL - 0.080 * BT);
      const Nv = -k * (0.5 + 2.4 * TL), Nr = -k * (0.25 + 0.039 * BT - 0.56 * BL);
      const Uc = Math.max(U, 0.2), q = 0.5 * rho * Uc * HY.clarkeScale, r = w[2];
      const Y = q * (Lf * Lf * Yv * vh + Lf * Lf * Lf * Yr * r);
      const N = q * (Lf * Lf * Lf * Nv * vh + Lf * Lf * Lf * Lf * Nr * r);
      F[0] += -sps * Y; F[1] += cps * Y; Tq[2] += N;
      yawClarke = N;
    }

    // ---- crew: oars, slide reactions, lean ----
    let yawAI = 0, yawUser = 0, thrAI = 0, thrUser = 0;
    const blDepth = CR.blade_depth, rhoCdA = 0.5 * rho * CR.blade_cd * CR.blade_area, Fpk = CR.peak_handle_force * CR.inboard;
    const ex = R[0], ey = R[3], ez = R[6];      // body x in world
    for (const p of this.crew) {
      if (!p.onboard) continue;
      this.toWorld(p.seat, p.seatW);
      if (p.role !== 'rower') continue;
      const isUser = p.side === -1;
      const clk = isUser ? this.user : this.ai;
      if (isUser && this.user.hold) {
        // waiting at frontstops for the next catch (keyboard play): still, blades squared at the catch angle.
        // Never freeze the stroke clock mid-cycle instead: the slide would sit at a constant acceleration.
        p.drive = false; p.tau = 1; p.theta = p.catchA; p.thetaDot = 0; p.slide = -CR.slide / 2; p.slideAcc = 0; p.prof = 0;
      } else this.strokeState(p, clk.phase, clk.rate);
      const side = p.side;
      this.toWorld(p.pinB, p.pinW);
      const th = p.theta, sth = Math.sin(th), cth = Math.cos(th);
      // heading frame: shaft d = (−sinθ, s cosθ), blade-motion normal n_b = (−cosθ, −s sinθ)
      const dxh = -sth, dyh = side * cth, nbxh = -cth, nbyh = -side * sth;
      const dX = dxh * cps - dyh * sps, dY = dxh * sps + dyh * cps;
      const nbX = nbxh * cps - nbyh * sps, nbY = nbxh * sps + nbyh * cps;
      const bx = p.pinW[0] + p.reach * dX, by = p.pinW[1] + p.reach * dY, bz = -blDepth;
      p.bladeW[0] = bx; p.bladeW[1] = by; p.bladeW[2] = bz;
      p.handleW[0] = p.pinW[0] - (p.inboard * p.reach / p.outboard) * dX; p.handleW[1] = p.pinW[1] - (p.inboard * p.reach / p.outboard) * dY;
      p.handleW[2] = p.pinW[2] + (p.inboard / p.outboard) * (p.pinW[2] + blDepth);
      const pinH = p.pinW[2] + blDepth;
      const wasIn = p.bladeIn;
      p.bladeIn = p.drive && p.tau > 0.02 && p.tau < 0.97 && pinH < 0.97 * p.outboard;
      let fb = 0;
      if (p.bladeIn) {
        const rx = bx - xc[0], ry = by - xc[1], rz = bz - xc[2];
        const vbx = v[0] + w[1] * rz - w[2] * ry, vby = v[1] + w[2] * rx - w[0] * rz;
        const slip = p.reach * p.thetaDot + vbx * nbX + vby * nbY;
        p.slip = slip;
        const Fh = rhoCdA * clk.blade * slip * Math.abs(slip);
        const Fcap = Fpk * p.prof * clk.power;
        fb = Math.max(0, Math.min(Fh, Fcap));
        p.slipLimited = Fh < Fcap;
        if (fb > 0) {
          const fx = -fb * nbX, fy = -fb * nbY;
          addAt(F, Tq, xc, bx, by, bz, fx, fy, 0);
          const yz = (bx - xc[0]) * fy - (by - xc[1]) * fx;
          if (isUser) { yawUser += yz; thrUser += fx * cps + fy * sps; } else { yawAI += yz; thrAI += fx * cps + fy * sps; }
        }
      }
      p.bladeForce = fb;
      if (p.bladeIn !== wasIn) this.events.push({ type: p.bladeIn ? 'catch' : 'extract', t: this.t, pos: [bx, by, 0], side, id: p.id });
      // slide reaction −m s̈ along body x at the CoG, and the gravity torque of the slide offset
      const cgx = p.cg[0], cgy = p.cg[1], cgz = p.cg[2];
      const R0 = this.R, o = this.o;
      const gx = o[0] + R0[0] * cgx + R0[1] * cgy + R0[2] * cgz, gy = o[1] + R0[3] * cgx + R0[4] * cgy + R0[5] * cgz, gz = o[2] + R0[6] * cgx + R0[7] * cgy + R0[8] * cgz;
      const fs = -p.mass * p.slideAcc;
      addAt(F, Tq, xc, gx, gy, gz, fs * ex, fs * ey, fs * ez);
      const sx = p.slide * ex, sy = p.slide * ey;           // (s·ex) × (0,0,−m g)
      Tq[0] += -sy * p.mass * g; Tq[1] += sx * p.mass * g;
      if (isUser && this.user.lean) {
        const ly = this.user.lean, lx = R0[1] * ly, lyy = R0[4] * ly;   // R [0, lean, 0]
        Tq[0] += -lyy * p.mass * g; Tq[1] += lx * p.mass * g;
      }
    }
    fr.yawAI = yawAI; fr.yawUser = yawUser; fr.yawHull = yawHull; fr.yawClarke = yawClarke; fr.thrustAI = thrAI; fr.thrustUser = thrUser;
    fr.yawHullStatic = ho.Ths[2];

    // ---- translational: (mE + M_A) a = F − ([ω]× M_A − M_A [ω]×) v ----
    const A = this._A, bb = this._b, x = this._x;
    // MA v, and MA (ω × v)
    const mav0 = MA[0] * v[0] + MA[1] * v[1] + MA[2] * v[2], mav1 = MA[3] * v[0] + MA[4] * v[1] + MA[5] * v[2], mav2 = MA[6] * v[0] + MA[7] * v[1] + MA[8] * v[2];
    const wv0 = w[1] * v[2] - w[2] * v[1], wv1 = w[2] * v[0] - w[0] * v[2], wv2 = w[0] * v[1] - w[1] * v[0];
    const c0 = (w[1] * mav2 - w[2] * mav1) - (MA[0] * wv0 + MA[1] * wv1 + MA[2] * wv2);
    const c1 = (w[2] * mav0 - w[0] * mav2) - (MA[3] * wv0 + MA[4] * wv1 + MA[5] * wv2);
    const c2 = (w[0] * mav1 - w[1] * mav0) - (MA[6] * wv0 + MA[7] * wv1 + MA[8] * wv2);
    for (let i = 0; i < 9; i++) A[i] = MA[i] + (i % 4 === 0 ? mtot : 0);
    bb[0] = F[0] - c0; bb[1] = F[1] - c1; bb[2] = F[2] - c2;
    solve3(A, bb, x);
    const ax = x[0], ay = x[1], az = x[2];

    // ---- rotational, projected onto the free Euler rates ----
    const th = eul[1], cth = Math.cos(th), sth = Math.sin(th);
    const pd = this.qd[0], td = this.qd[1], fd = this.qd[2];
    // columns a1 = e_z, a2 = (−sψ, cψ, 0), a3 = (cψ cθ, sψ cθ, −sθ), stored in the preallocated _cols (9)
    const cols = this._cols;
    cols[0] = 0; cols[1] = 0; cols[2] = 1;
    cols[3] = -sps; cols[4] = cps; cols[5] = 0;
    cols[6] = cps * cth; cols[7] = sps * cth; cols[8] = -sth;
    // ȧ2 = ψ̇ e_z × a2,  ȧ3 = (ψ̇ e_z + θ̇ a2) × a3;  J̇ q̇ = θ̇ ȧ2 + φ̇ ȧ3
    const a2dx = -pd * cps, a2dy = -pd * sps;
    const omx = td * -sps, omy = td * cps, omz = pd;
    const a3x = cols[6], a3y = cols[7], a3z = cols[8];
    const a3dx = omy * a3z - omz * a3y, a3dy = omz * a3x - omx * a3z, a3dz = omx * a3y - omy * a3x;
    const Jdx = td * a2dx + fd * a3dx, Jdy = td * a2dy + fd * a3dy, Jdz = fd * a3dz;
    const Iw0 = Iw[0] * w[0] + Iw[1] * w[1] + Iw[2] * w[2], Iw1 = Iw[3] * w[0] + Iw[4] * w[1] + Iw[5] * w[2], Iw2 = Iw[6] * w[0] + Iw[7] * w[1] + Iw[8] * w[2];
    const rhs = this._rhs;
    rhs[0] = Tq[0] - (w[1] * Iw2 - w[2] * Iw1) - (Iw[0] * Jdx + Iw[1] * Jdy + Iw[2] * Jdz);
    rhs[1] = Tq[1] - (w[2] * Iw0 - w[0] * Iw2) - (Iw[3] * Jdx + Iw[4] * Jdy + Iw[5] * Jdz);
    rhs[2] = Tq[2] - (w[0] * Iw1 - w[1] * Iw0) - (Iw[6] * Jdx + Iw[7] * Jdy + Iw[8] * Jdz);
    const fi = this._fi, n = this._nfree;
    const qdd = this._qdd; qdd[0] = 0; qdd[1] = 0; qdd[2] = 0;
    if (n) {
      const M = this._J;
      for (let i = 0; i < n; i++) {
        const ci = 3 * fi[i];
        for (let j = 0; j < n; j++) {
          const cj = 3 * fi[j];
          const Ic0 = Iw[0] * cols[cj] + Iw[1] * cols[cj + 1] + Iw[2] * cols[cj + 2];
          const Ic1 = Iw[3] * cols[cj] + Iw[4] * cols[cj + 1] + Iw[5] * cols[cj + 2];
          const Ic2 = Iw[6] * cols[cj] + Iw[7] * cols[cj + 1] + Iw[8] * cols[cj + 2];
          M[3 * i + j] = cols[ci] * Ic0 + cols[ci + 1] * Ic1 + cols[ci + 2] * Ic2;
        }
        bb[i] = cols[ci] * rhs[0] + cols[ci + 1] * rhs[1] + cols[ci + 2] * rhs[2];
      }
      solveN(n, M, bb, x);
      for (let i = 0; i < n; i++) qdd[fi[i]] = x[i];
    }

    // ---- semi-implicit Euler ----
    v[0] += ax * dt; v[1] += ay * dt; v[2] += az * dt;
    for (let k = 0; k < 3; k++) { this.qd[k] = this.free[k] ? this.qd[k] + qdd[k] * dt : 0; }
    xc[0] += v[0] * dt; xc[1] += v[1] * dt; xc[2] += v[2] * dt;
    for (let k = 0; k < 3; k++) eul[k] += this.qd[k] * dt;
    eulerZYX(eul[0], eul[1], eul[2], R);
    this.updateOmega();
    const cb = this.cb, o = this.o;
    o[0] = xc[0] - (R[0] * cb[0] + R[1] * cb[1] + R[2] * cb[2]);
    o[1] = xc[1] - (R[3] * cb[0] + R[4] * cb[1] + R[5] * cb[2]);
    o[2] = xc[2] - (R[6] * cb[0] + R[7] * cb[1] + R[8] * cb[2]);
    this.t += dt;
    this.acc[0] = ax; this.acc[1] = ay; this.acc[2] = az;

    // ---- falls and swimmers ----
    this.checkFalls();
    this.updateSwimmers(dt);
    return this.telemetry();
  }

  updateOmega() {
    const psi = this.eul[0], th = this.eul[1], q = this.qd;
    const cps = Math.cos(psi), sps = Math.sin(psi), cth = Math.cos(th), sth = Math.sin(th);
    this.w[0] = q[1] * -sps + q[2] * cps * cth;
    this.w[1] = q[1] * cps + q[2] * sps * cth;
    this.w[2] = q[0] - q[2] * sth;
  }

  // Apply an impulse J (world) at world point p: translation through (mE + M_A), rotation through the projected inertia.
  applyImpulse(px, py, pz, Jx, Jy, Jz) {
    const A = new Float64Array(9), b = new Float64Array([Jx, Jy, Jz]), x = new Float64Array(3);
    for (let i = 0; i < 9; i++) A[i] = this._MA[i] + (i % 4 === 0 ? this.mass : 0);
    solve3(A, b, x);
    this.v[0] += x[0]; this.v[1] += x[1]; this.v[2] += x[2];
    const rx = px - this.xc[0], ry = py - this.xc[1], rz = pz - this.xc[2];
    const tq = [ry * Jz - rz * Jy, rz * Jx - rx * Jz, rx * Jy - ry * Jx];
    const psi = this.eul[0], th = this.eul[1], cps = Math.cos(psi), sps = Math.sin(psi);
    const cols = [[0, 0, 1], [-sps, cps, 0], [cps * Math.cos(th), sps * Math.cos(th), -Math.sin(th)]];
    const Iw = this._Iw, fi = [0, 1, 2].filter((k) => this.free[k]), n = fi.length;
    if (!n) return;
    const M = new Float64Array(9), bb = new Float64Array(3), q = new Float64Array(3);
    for (let i = 0; i < n; i++) {
      const ci = cols[fi[i]];
      for (let j = 0; j < n; j++) {
        const cj = cols[fi[j]];
        let s = 0;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) s += ci[r] * Iw[3 * r + c] * cj[c];
        M[3 * i + j] = s;
      }
      bb[i] = ci[0] * tq[0] + ci[1] * tq[1] + ci[2] * tq[2];
    }
    solveN(n, M, bb, q);
    for (let i = 0; i < n; i++) this.qd[fi[i]] += q[i];
    this.updateOmega();
  }

  checkFalls() {
    const C = this.cfg.crew, R = this.R, grip = C.grip_deg;
    let changed = false;
    for (const p of this.crew) {
      if (!p.onboard) continue;
      const n = p.normal;
      const nzw = R[6] * n[0] + R[7] * n[1] + R[8] * n[2];
      const tilt = Math.acos(Math.max(-1, Math.min(1, nzw))) * R2D;
      p.tiltNow = tilt;
      this.toWorld(p.seat, p.seatW);
      if (!(tilt > grip || p.seatW[2] < -C.seat_submerge)) continue;
      // fall: seat's rigid-body velocity + 1.6 m/s downhill + 1.2 m/s up
      const sw = p.seatW, xc = this.xc, w = this.w;
      const rx = sw[0] - xc[0], ry = sw[1] - xc[1], rz = sw[2] - xc[2];
      const vs = [this.v[0] + w[1] * rz - w[2] * ry, this.v[1] + w[2] * rx - w[0] * rz, this.v[2] + w[0] * ry - w[1] * rx];
      let nxw = R[0] * n[0] + R[1] * n[1] + R[2] * n[2], nyw = R[3] * n[0] + R[4] * n[1] + R[5] * n[2];
      const hl = Math.hypot(nxw, nyw) || 1; nxw /= hl; nyw /= hl;       // downhill = horizontal part of the seat normal
      const dv = [1.6 * nxw, 1.6 * nyw, 1.2];
      p.onboard = false; changed = true;
      this.updateComposite(true);
      // the boat gets the equal and opposite impulse at the seat
      this.applyImpulse(sw[0], sw[1], sw[2], -p.mass * dv[0], -p.mass * dv[1], -p.mass * dv[2]);
      const cgw = this.toWorld(p.cg, new Float64Array(3));
      this.swimmers.push({ id: p.id, side: p.side, role: p.role, pos: Array.from(cgw), vel: [vs[0] + dv[0], vs[1] + dv[1], vs[2] + dv[2]], inWater: false, t: this.t });
      this.events.push({ type: 'fall', t: this.t, pos: Array.from(sw), side: p.side, id: p.id });
      p.bladeIn = false; p.bladeForce = 0;
    }
    return changed;
  }

  updateSwimmers(dt) {
    const g = this.g, k = Math.exp(-dt / 0.9);
    for (const s of this.swimmers) {
      if (!s.inWater) {
        s.vel[2] -= g * dt;
        for (let i = 0; i < 3; i++) s.pos[i] += s.vel[i] * dt;
        if (s.pos[2] <= 0 && s.vel[2] < 0) {
          s.inWater = true;
          this.events.push({ type: 'splash', t: this.t, pos: [s.pos[0], s.pos[1], 0], side: s.side, id: s.id });
        }
      } else {
        s.vel[0] *= k; s.vel[1] *= k; s.vel[2] *= k;
        s.pos[0] += s.vel[0] * dt; s.pos[1] += s.vel[1] * dt;
        s.pos[2] += (-0.25 - s.pos[2]) * Math.min(1, dt / 0.3) + s.vel[2] * dt;
      }
    }
  }

  telemetry() {
    const tel = this.tel, v = this.v, psi = this.eul[0], cps = Math.cos(psi), sps = Math.sin(psi);
    tel.t = this.t;
    tel.speed = Math.hypot(v[0], v[1]);
    tel.surge = v[0] * cps + v[1] * sps;
    tel.sway = -v[0] * sps + v[1] * cps;
    tel.heading_deg = psi * R2D;
    tel.yawrate_dps = this.w[2] * R2D;
    tel.roll_deg = this.eul[2] * R2D;
    tel.rollrate_dps = this.qd[2] * R2D;
    tel.heave = this.xc[2];
    let crew = 0, near = 0, far = 0;
    for (const p of this.crew) if (p.onboard && p.role === 'rower') { crew++; if (p.side === -1) near++; else far++; }
    tel.crew = crew; tel.crewNear = near; tel.crewFar = far;
    let d = this.user.phase - this.ai.phase; d -= Math.round(d);
    tel.sync = 1 - 2 * Math.abs(d);
    tel.phaseAI = this.ai.phase; tel.phaseUser = this.user.phase;
    tel.draft = this.ho.draft; tel.Vsub = this.ho.Vsub; tel.Awp = this.ho.Awp;
    tel.gripDeg = this.cfg.crew.grip_deg;
    let maxTilt = 0;
    for (const p of this.crew) if (p.onboard && p.tiltNow > maxTilt) maxTilt = p.tiltNow;
    tel.maxSeatTilt = maxTilt;
    return tel;
  }

  // Quasi-static righting lever vs roll (deg): at each angle, re-settle the heave and take GZ = −T_x/(m g)
  // (T about the composite COM, heading axis). Restores the state afterwards.
  gzCurve(anglesDeg) {
    const save = { o: this.o.slice(), eul: this.eul.slice() };
    const out = [];
    for (const a of anglesDeg) {
      this.setAttitude(save.eul[0], save.eul[1], a * D2R);
      this.o[0] = save.o[0]; this.o[1] = save.o[1];
      this.settleHeave();
      const T = this.ho.Ths, psi = save.eul[0];
      const Tx = T[0] * Math.cos(psi) + T[1] * Math.sin(psi);
      out.push({ deg: a, GZ: -Tx / (this.mass * this.g), draft: this.ho.draft, Vsub: this.ho.Vsub });
    }
    this.o.set(save.o); this.setAttitude(save.eul[0], save.eul[1], save.eul[2]);
    this.recomputeWorld();
    this.settleHeave();
    return out;
  }

  // Search roll orientations for a stable crewed floating attitude (offline tool).
  // For each mesh roll r, seat the crew, then GZ(0) and GM = dGZ/dφ. A stable pose: GZ(0) crosses zero with GM > 0.
  static scanRoll(config, fromDeg = 0, toDeg = 360, stepDeg = 5) {
    const rows = [];
    const base = config.orientation_deg || [0, 0, 0];
    for (let r = fromDeg; r <= toDeg + 1e-9; r += stepDeg) {
      const sim = new Simulation({ ...config, orientation_deg: [base[0] + r, base[1], base[2]], initial: { roll_deg: 0 } });
      const gz = sim.gzCurve([-1, 0, 1]);
      const GM = (gz[2].GZ - gz[0].GZ) / (2 * Math.sin(D2R));
      rows.push({ roll: r, rowers: sim.crew.filter((p) => p.role === 'rower').length, GZ0: gz[1].GZ, GM, mass: sim.mass });
    }
    return rows;
  }
  static findRestPose(config, opts = {}) {
    const rows = Simulation.scanRoll(config, opts.from ?? 0, opts.to ?? 360, opts.step ?? 5);
    const found = [];
    // GZ(0) at orientation r: the righting lever of the pose r when held level. A pose r* is an equilibrium where it
    // vanishes. Rotating the mesh by +δ is like heeling it by +δ, so near r* GZ0(r) ≈ GM·δ: a +→− … crossing in r
    // with GZ increasing means a restoring lever (stable).
    for (let i = 0; i + 1 < rows.length; i++) {
      const a = rows[i], b = rows[i + 1];
      if (a.GZ0 <= 0 && b.GZ0 > 0) {
        const r = a.roll + ((b.roll - a.roll) * -a.GZ0) / (b.GZ0 - a.GZ0);
        const sim = new Simulation({ ...config, orientation_deg: [(config.orientation_deg?.[0] || 0) + r, config.orientation_deg?.[1] || 0, config.orientation_deg?.[2] || 0] });
        const gz = sim.gzCurve([-1, 0, 1]);
        const GM = (gz[2].GZ - gz[0].GZ) / (2 * Math.sin(D2R));
        found.push({ roll: r, rowers: sim.crew.filter((p) => p.role === 'rower').length, GZ0: gz[1].GZ, GM, stable: GM > 0 });
      }
    }
    return { rows, poses: found, best: found.filter((p) => p.stable && p.rowers > 0).sort((x, y) => y.rowers - x.rowers || y.GM - x.GM)[0] || null };
  }
}
