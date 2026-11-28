// The course: the real River Cam centreline from OpenStreetMap (race3d/data/cambridge.json, built by
// tools/build_osm.py). Course coordinates:
//   s   = metres along the river from the Silver Street end
//   lat = metres sideways from the centreline (+ = right bank when facing downstream)
// World: +x east, -z north, y up, water surface at y = 0. No allocation in the per-frame functions.

export const GROUND_Y = 0.9;     // bank / lawn height above the water
export const START_S = 26;       // just downstream of Silver Street bridge, Mathematical Bridge ahead
export const FINISH_S = 2450;    // in the middle of the Midsummer Common boathouse row
export let COURSE = FINISH_S - START_S;

let X, Z, WL, WR, N = 0, STEP = 2, LENGTH = 0;

export function initCourse(data) {
  const pts = data.course.pts;
  STEP = data.course.step; N = pts.length; LENGTH = (N - 1) * STEP;
  X = new Float32Array(N); Z = new Float32Array(N); WL = new Float32Array(N); WR = new Float32Array(N);
  for (let i = 0; i < N; i++) { X[i] = pts[i][0]; Z[i] = pts[i][1]; WL[i] = pts[i][2]; WR[i] = pts[i][3]; }
  COURSE = FINISH_S - START_S;
}
export const courseLength = () => LENGTH;

// Interpolation state shared by the helpers below (avoids returning objects).
let _i = 0, _f = 0;
function locate(s) {
  const u = Math.max(0, Math.min(LENGTH - 1e-3, s)) / STEP;
  _i = Math.floor(u); _f = u - _i;
}
const lerp = (A) => A[_i] + (A[_i + 1] - A[_i]) * _f;
// Unit tangent at the located sample (central difference over ±2 samples), written into T.
const T = { x: 0, z: -1 };
function tangent() {
  const a = Math.max(0, _i - 2), b = Math.min(N - 1, _i + 3);
  let tx = X[b] - X[a], tz = Z[b] - Z[a];
  const l = Math.hypot(tx, tz) || 1;
  T.x = tx / l; T.z = tz / l;
}

// World position of (s, lat, y) → out (a Vector3).
export function toWorld(s, lat, y, out) {
  locate(s); tangent();
  // right-hand normal (x east, z south): (-tz, tx)
  return out.set(lerp(X) - T.z * lat, y, lerp(Z) + T.x * lat);
}
// rotation.y that points an object's local -z downstream at s.
export function yawAt(s) { locate(s); tangent(); return Math.atan2(-T.x, -T.z); }
// Distance from the centreline to the left / right bank (m).
export function bankLeft(s) { locate(s); return lerp(WL); }
export function bankRight(s) { locate(s); return lerp(WR); }
// Raw samples, for building geometry.
export function samples() { return { X, Z, WL, WR, N, STEP }; }
