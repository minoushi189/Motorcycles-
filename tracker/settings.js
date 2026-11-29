// Tuning dials for the phone camera's stroke detector (tracker/rowing.js), plus the small store and slider builder the
// race's own settings panel uses too (race-real/settings.js). No DOM work until buildDials is called.
//
// The detector dials are on the phone (tracker/, Settings) and on the race (race-real/, S). Whichever side was changed
// last wins and the other follows: each set of values carries rev = Date.now() when it was last changed (0 = the
// defaults, never changed), sent with the phone's heartbeat and with the race's {type:'tracker-settings'} message.
// Each device saves its own copy in localStorage.
//
// Dial values are in friendly units; detectorOptions() turns them into rowing.js options.

const fixed = (n) => (v) => v.toFixed(n);

export const DETECTOR_DIALS = [
  { key: 'sensitivity', label: 'Sensitivity', min: 1, max: 10, step: 0.5, def: 7, fmt: fixed(1),
    help: 'Higher counts smaller arm movements as strokes. Turn it down if it counts wobbles, up if it misses strokes.' },
  { key: 'jitterGuard', label: 'Jitter guard', min: 20, max: 70, step: 5, def: 40, fmt: (v) => `${v}%`,
    help: 'How far past the middle the hands must come, as a share of your usual stroke, before a stroke counts. Higher ignores shaky hands; lower reacts sooner.' },
  { key: 'maxRate', label: 'Fastest rate', min: 40, max: 140, step: 5, def: 100, fmt: (v) => `${v} /min`,
    help: 'Strokes closer together than this are ignored (stops one stroke counting twice).' },
  { key: 'smoothingMs', label: 'Smoothing', min: 0, max: 250, step: 10, def: 50, fmt: (v) => `${v} ms`,
    help: 'Smooths the hand position. More is steadier but reacts a little later.' },
  { key: 'confidence', label: 'Body confidence', min: 0.2, max: 0.9, step: 0.05, def: 0.5, fmt: (v) => `${Math.round(v * 100)}%`,
    help: 'How sure the pose model must be about a shoulder and wrist to use them. Lower it if the rower keeps getting lost (poor light).' },
];

export const DETECTOR_KEY = 'pulfrich-tracker-settings';

// Sensitivity 1..10 -> the smallest hand travel that can be a stroke, in torso lengths (7 -> 0.15, rowing.js's default;
// 10 -> 0.045, 1 -> 0.36)
export const minSwingFor = (sensitivity) => 0.15 + (7 - sensitivity) * 0.035;

export function detectorOptions(v) {
  return {
    minSwing: minSwingFor(v.sensitivity),
    hysteresis: v.jitterGuard / 100,
    minIntervalS: 60 / v.maxRate,
    smoothS: v.smoothingMs / 1000,
    minVisibility: v.confidence,
  };
}

// values + rev, kept in localStorage under key. set() is a local change (new rev); adopt() takes the other side's.
export function createSettingsStore(key, dials) {
  const defaults = () => Object.fromEntries(dials.map((d) => [d.key, d.def]));
  const clean = (src) => {
    const v = defaults();
    for (const d of dials) {
      const x = src?.[d.key];
      if (typeof d.def === 'boolean') { if (typeof x === 'boolean') v[d.key] = x; }
      else if (Number.isFinite(x)) v[d.key] = Math.min(d.max, Math.max(d.min, x));
    }
    return v;
  };
  let values = defaults(), rev = 0;
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (saved) { values = clean(saved.values); rev = Number.isFinite(saved.rev) ? saved.rev : 0; }
  } catch { /* storage blocked or bad JSON: defaults */ }
  const save = () => { try { localStorage.setItem(key, JSON.stringify({ values, rev })); } catch { /* ignore */ } };

  return {
    get values() { return values; },
    get rev() { return rev; },
    set(k, x) { values = { ...values, [k]: x }; rev = Date.now(); save(); },
    reset() { values = defaults(); rev = Date.now(); save(); },
    // the other side's values: taken only if newer; returns whether they were
    adopt(src, srcRev) {
      if (!Number.isFinite(srcRev) || srcRev <= rev) return false;
      values = clean(src); rev = srcRev; save();
      return true;
    },
  };
}

// Sliders (and checkboxes for boolean dials) for a store, inside container. onChange(values) after a local change;
// refresh() after the store changed from elsewhere. Elements get classes dial / dial-top / dial-help for the page's CSS.
export function buildDials(container, dials, store, onChange = () => {}) {
  const rows = [];
  for (const d of dials) {
    const row = document.createElement('label');
    row.className = 'dial';
    const top = document.createElement('span');
    top.className = 'dial-top';
    const name = document.createElement('b');
    name.textContent = d.label;
    const out = document.createElement('output');
    const input = document.createElement('input');
    const bool = typeof d.def === 'boolean';
    if (bool) input.type = 'checkbox';
    else Object.assign(input, { type: 'range', min: d.min, max: d.max, step: d.step });
    top.append(name, out);
    if (bool) top.prepend(input);
    row.append(top);
    if (!bool) row.append(input);
    if (d.help) {
      const help = document.createElement('small');
      help.className = 'dial-help';
      help.textContent = d.help;
      row.append(help);
    }
    input.addEventListener('input', () => {
      store.set(d.key, bool ? input.checked : Number(input.value));
      show();
      onChange(store.values);
    });
    const show = () => {
      const v = store.values[d.key];
      if (bool) { input.checked = v; out.textContent = d.fmt ? d.fmt(v) : (v ? 'on' : 'off'); }
      else { input.value = String(v); out.textContent = d.fmt ? d.fmt(v) : String(v); }
    };
    show();
    rows.push(show);
    container.append(row);
  }
  return { refresh() { for (const show of rows) show(); } };
}
