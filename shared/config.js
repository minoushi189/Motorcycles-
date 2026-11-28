// Shared settings for every page. Saved per browser in localStorage (wrapped in try/catch).
const KEY = 'pulfrich-config-v1';

export const defaults = {
  eyeDelayMs: 12,     // how late the filtered eye sees (set by calibrate/)
  viewDistCm: 50,     // judge's eyes to screen
  eyeGapCm: 6.3,      // distance between the eyes
  pxPerCm: 38,        // screen pixels per cm (set by the bank-card step in calibrate/)
  filterEye: 'left',  // which eye has the grey filter: 'left' | 'right'
};

export function loadConfig() {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...defaults };
  }
}

export function saveConfig(cfg) {
  try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* storage unavailable: keep in memory */ }
}
