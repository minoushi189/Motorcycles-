// Per-triangle hydrostatics + hydrodynamics on a world-space mesh (z-up, still water surface at z = 0).
// Pure module, no allocation per call (all scratch is preallocated by createHydro).
//
// Per triangle: Sutherland–Hodgman clip against z < 0 (strict test for both keeping and crossing, so a vertex
// exactly on z = 0 counts as above and the clipped polygon never exceeds 4 vertices), fan-triangulate, then
//   hydrostatics (exact for linear pressure): F = −(A/3)(Σp) n,  ∫p r dA = A/12 (Σ p_i r_i + (Σp)(Σr)),  τ = −(∫p r dA) × n
//   Newtonian cross-flow pressure drag  f = −½ ρ Cp v_n|v_n| A n   (Cp symmetric: CpFront on v_n>0, CpBack on v_n<0)
//   ITTC-57 skin friction               f = −½ ρ Cf A |v_t| v_t
// Waterline segments = the consecutive pair of cut points in polygon (winding) order.

export function createHydro(nt) {
  return {
    // outputs
    F: new Float64Array(3), T: new Float64Array(3),          // total force / torque about the COM
    Fhs: new Float64Array(3), Ths: new Float64Array(3),      // hydrostatic only
    Fbuoy: 0, Vsub: 0, Awet: 0, Awp: 0, draft: 0,
    Fdyn: new Float64Array(3), Tdyn: new Float64Array(3),
    wl: new Float64Array(nt * 6), nwl: 0,                  // waterline segments: x1 y1 z1 x2 y2 z2
    // scratch
    _x: new Float64Array(4), _y: new Float64Array(4), _z: new Float64Array(4), _cut: new Uint8Array(4),
  };
}

// P: world vertex positions (Float64Array 3nv); idx: triangles; Nw: world unit normals per triangle (3nt).
// s: { cx, cy, cz (COM), vx, vy, vz, wx, wy, wz, rho, g, CpF, CpB, Cf, dyn (bool) }
export function computeHydro(P, idx, Nw, s, H) {
  const F = H.F, T = H.T, Fhs = H.Fhs, Ths = H.Ths, Fd = H.Fdyn, Td = H.Tdyn;
  F.fill(0); T.fill(0); Fhs.fill(0); Ths.fill(0); Fd.fill(0); Td.fill(0);
  let Vsub = 0, Awet = 0, draft = 0, nwl = 0;
  const X = H._x, Y = H._y, Z = H._z, cut = H._cut, wl = H.wl;
  const rg = s.rho * s.g, hr = 0.5 * s.rho, cx = s.cx, cy = s.cy, cz = s.cz;
  const vx = s.vx, vy = s.vy, vz = s.vz, wx = s.wx, wy = s.wy, wz = s.wz, CpF = s.CpF, CpB = s.CpB, Cf = s.Cf, dyn = s.dyn;
  const nt = idx.length / 3;
  for (let t = 0; t < nt; t++) {
    const i0 = 3 * idx[3 * t], i1 = 3 * idx[3 * t + 1], i2 = 3 * idx[3 * t + 2];
    const z0 = P[i0 + 2], z1 = P[i1 + 2], z2 = P[i2 + 2];
    if (z0 >= 0 && z1 >= 0 && z2 >= 0) continue;
    // ---- clip ----
    let n = 0;
    for (let e = 0; e < 3; e++) {
      const a = e === 0 ? i0 : e === 1 ? i1 : i2, b = e === 0 ? i1 : e === 1 ? i2 : i0;
      const za = P[a + 2], zb = P[b + 2], ain = za < 0, bin = zb < 0;
      if (ain) { X[n] = P[a]; Y[n] = P[a + 1]; Z[n] = za; cut[n] = 0; n++; }
      if (ain !== bin) {
        const k = za / (za - zb);
        X[n] = P[a] + k * (P[b] - P[a]); Y[n] = P[a + 1] + k * (P[b + 1] - P[a + 1]); Z[n] = 0; cut[n] = 1; n++;
      }
    }
    if (n < 3) continue;
    const nx = Nw[3 * t], ny = Nw[3 * t + 1], nz = Nw[3 * t + 2];
    // ---- waterline segment ----
    for (let i = 0; i < n; i++) {
      const j = i + 1 === n ? 0 : i + 1;
      if (cut[i] && cut[j]) {
        const o = 6 * nwl++;
        wl[o] = X[i]; wl[o + 1] = Y[i]; wl[o + 2] = 0; wl[o + 3] = X[j]; wl[o + 4] = Y[j]; wl[o + 5] = 0;
        break;
      }
    }
    // ---- fan ----
    for (let k = 1; k + 1 < n; k++) {
      const ax = X[0], ay = Y[0], az = Z[0], bx = X[k], by = Y[k], bz = Z[k], qx = X[k + 1], qy = Y[k + 1], qz = Z[k + 1];
      const ux = bx - ax, uy = by - ay, uz = bz - az, wx2 = qx - ax, wy2 = qy - ay, wz2 = qz - az;
      const crx = uy * wz2 - uz * wy2, cry = uz * wx2 - ux * wz2, crz = ux * wy2 - uy * wx2;
      const A = 0.5 * Math.sqrt(crx * crx + cry * cry + crz * crz);
      if (A <= 0) continue;
      const pa = -rg * az, pb = -rg * bz, pq = -rg * qz, sp = pa + pb + pq;
      // hydrostatics
      const f = -(A / 3) * sp;
      const fx = f * nx, fy = f * ny, fz = f * nz;
      const rax = ax - cx, ray = ay - cy, raz = az - cz, rbx = bx - cx, rby = by - cy, rbz = bz - cz, rqx = qx - cx, rqy = qy - cy, rqz = qz - cz;
      const k12 = A / 12;
      const Mx = k12 * (pa * rax + pb * rbx + pq * rqx + sp * (rax + rbx + rqx));
      const My = k12 * (pa * ray + pb * rby + pq * rqy + sp * (ray + rby + rqy));
      const Mz = k12 * (pa * raz + pb * rbz + pq * rqz + sp * (raz + rbz + rqz));
      // τ = −M × n = n × M
      Fhs[0] += fx; Fhs[1] += fy; Fhs[2] += fz;
      Ths[0] += ny * Mz - nz * My; Ths[1] += nz * Mx - nx * Mz; Ths[2] += nx * My - ny * Mx;
      const zbar = (az + bz + qz) / 3;
      Vsub += A * zbar * nz;
      Awet += A;
      if (-az > draft) draft = -az; if (-bz > draft) draft = -bz; if (-qz > draft) draft = -qz;
      if (!dyn) continue;
      // hydrodynamics at the centroid
      const rx = (rax + rbx + rqx) / 3, ry = (ray + rby + rqy) / 3, rz = (raz + rbz + rqz) / 3;
      const ucx = vx + wy * rz - wz * ry, ucy = vy + wz * rx - wx * rz, ucz = vz + wx * ry - wy * rx;
      const vn = ucx * nx + ucy * ny + ucz * nz;
      const Cp = vn > 0 ? CpF : CpB;
      const fp = -hr * Cp * vn * Math.abs(vn) * A;
      const tx = ucx - vn * nx, ty = ucy - vn * ny, tz = ucz - vn * nz;
      const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
      const ff = -hr * Cf * A * vt;
      const gx = fp * nx + ff * tx, gy = fp * ny + ff * ty, gz = fp * nz + ff * tz;
      Fd[0] += gx; Fd[1] += gy; Fd[2] += gz;
      Td[0] += ry * gz - rz * gy; Td[1] += rz * gx - rx * gz; Td[2] += rx * gy - ry * gx;
    }
  }
  // waterplane area (shoelace over the waterline segments; the sign depends on the winding, so take |·|)
  let awp = 0;
  for (let i = 0; i < nwl; i++) { const o = 6 * i; awp += wl[o] * wl[o + 4] - wl[o + 3] * wl[o + 1]; }
  H.Awp = Math.abs(awp) / 2;
  H.nwl = nwl; H.Vsub = Vsub; H.Awet = Awet; H.draft = draft; H.Fbuoy = Fhs[2];
  for (let k = 0; k < 3; k++) { F[k] = Fhs[k] + Fd[k]; T[k] = Ths[k] + Td[k]; }
  return H;
}

// ITTC-57 skin friction coefficient with form factor.
export function ittcCf(U, L, nu, k) {
  const Re = Math.max(1e4, (Math.abs(U) * L) / nu);
  const lg = Math.log10(Re) - 2;
  return (0.075 / (lg * lg)) * (1 + k);
}
