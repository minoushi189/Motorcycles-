// The fleet: the boats you can race, kept in this browser (localStorage).
//   - the original Cambridge eight (always there, asymmetry score 20: Easy, a gentle current of +1)
//   - the ready-made objects (always there): real 3D models scored by the physics engine (objects.js)
//   - every object scanned on scan/ (newest first, at most MAX_BOATS; the oldest is dropped when the list or the
//     browser's storage is full)
// The chosen boat is remembered too; race-real/ races it, the main page lets you pick it.
//
// A scanned boat: { id, name, score, difficulty, drift, picture (data URL), hull: { polygon, thickness, lengthM, crew,
// top, side }, at } (written by scan/analyse.js). A ready-made object has preset: true and hull: { glb, matrix, lengthM,
// crew }; its paths are made absolute here. Plain functions; used by the main page, scan/ and race-real/.
import { OBJECT_BOATS } from './objects.js';

const LIST_KEY = 'pulfrich.objects', PICK_KEY = 'pulfrich.boat', LEGACY_KEY = 'pulfrich.object';
const MAX_BOATS = 12;

export const EIGHT = Object.freeze({
  id: 'eight', eight: true, name: 'Cambridge eight', score: 20, difficulty: 'Easy', drift: 1,
  picture: '', at: 0,
});

const fromRoot = (p) => new URL(`../${p}`, import.meta.url).href;
export const PRESETS = OBJECT_BOATS.map((b) => Object.freeze({
  ...b, picture: fromRoot(b.picture), hull: { ...b.hull, glb: fromRoot(b.hull.glb) },
}));

export const difficultyOf = (score) => (score <= 29 ? 'Easy' : score <= 64 ? 'Medium' : 'Hard');

function read(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v ?? fallback; } catch { return fallback; }
}

// Scanned boats, newest first (an object saved by an older version, as a single record, is taken in once).
export function scannedBoats() {
  let list = read(LIST_KEY, []);
  if (!Array.isArray(list)) list = [];
  const legacy = read(LEGACY_KEY, null);
  if (legacy && Number.isFinite(legacy.score)) {
    const id = legacy.id || 'b' + (legacy.at || Date.now());
    list.unshift({ ...legacy, id });
    try {
      localStorage.removeItem(LEGACY_KEY);
      if (!localStorage.getItem(PICK_KEY)) localStorage.setItem(PICK_KEY, id);   // it was the one being raced
    } catch { /* ignore */ }
    store(list);
  }
  return list.filter((b) => b && Number.isFinite(b.score) && b.id);
}

export const allBoats = () => [EIGHT, ...PRESETS, ...scannedBoats()];

// Save the list; when the browser's storage is full, drop the oldest boats until it fits.
function store(list) {
  let l = list.slice(0, MAX_BOATS);
  while (l.length) {
    try { localStorage.setItem(LIST_KEY, JSON.stringify(l)); return true; } catch { l = l.slice(0, -1); }
  }
  try { localStorage.setItem(LIST_KEY, '[]'); } catch { /* ignore */ }
  return false;
}

// Add a newly scanned boat (newest first) and choose it.
export function addBoat(rec) {
  const boat = { ...rec, id: rec.id || 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) };
  boat.difficulty = boat.difficulty || difficultyOf(boat.score);
  store([boat, ...scannedBoats().filter((b) => b.id !== boat.id)]);
  pickBoat(boat.id);
  return boat;
}

export function removeBoat(id) {
  store(scannedBoats().filter((b) => b.id !== id));
  if (pickedId() === id) pickBoat(EIGHT.id);
}

export function pickBoat(id) { try { localStorage.setItem(PICK_KEY, id); } catch { /* ignore */ } }
const pickedId = () => { try { return localStorage.getItem(PICK_KEY) || EIGHT.id; } catch { return EIGHT.id; } };

// The boat to race: the chosen one, else the eight.
export function chosenBoat() {
  const id = pickedId();
  if (id === EIGHT.id) return EIGHT;
  return PRESETS.find((b) => b.id === id) || scannedBoats().find((b) => b.id === id) || EIGHT;
}
