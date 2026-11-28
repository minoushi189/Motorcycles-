// The course: the River Cam, gentle bends, real width. Everything is placed in course coordinates:
//   s   = distance along the course in metres (0 = start, COURSE = finish)
//   lat = sideways offset from the centreline in metres (+ = right when facing downstream / forward)
// World: forward is roughly -z, y is up, water at y = 0.

export const COURSE = 1000;        // metres, start → finish (about a 2-minute race)
export const RIVER_HALF = 9;       // the Cam on the Backs is about 15-20 m wide
export const PRE = 120, POST = 260; // scenery before the start and after the finish

// Centreline: x(s). Two gentle bends (max heading about 9 degrees).
export function centreX(s) {
  return 12 * Math.sin(s / 150) + 5 * Math.sin(s / 63 + 1.3);
}
export function slope(s) { // d centreX / ds
  return (12 / 150) * Math.cos(s / 150) + (5 / 63) * Math.cos(s / 63 + 1.3);
}

// Writes world position for (s, lat, y) into out (a Vector3). No allocation.
export function toWorld(s, lat, y, out) {
  const a = slope(s), k = 1 / Math.sqrt(1 + a * a);
  // tangent T = (a, -1)·k, right normal N = (1, a)·k
  out.set(centreX(s) + lat * k, y, -s + lat * a * k);
  return out;
}
// Yaw (rotation.y) that points an object's local -z along the course at s.
export function yawAt(s) { return Math.atan2(-slope(s), 1); }
