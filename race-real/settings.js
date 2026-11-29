// The race's settings panel (S, or the Settings button before the start and after the finish): dials for the phone
// camera's stroke detection (sent to the phone, tracker/settings.js) and for how strokes row the boat here.
//
// While the panel is open before the start, strokes are only shown here (a dot, their size, your rate) and don't start
// the race, so you can row to test the dials; closing it puts the rate back for a clean start (main.js).
//
// Detector dials sync both ways with the phone: its 1 Hz heartbeat carries {values, rev}; the newer side wins, and
// when ours is newer we send {type:'tracker-settings', values, rev}. A plain DOM overlay, hidden (display:none) when
// closed and updated 4 times a second only while open: nothing runs in the race's frame loop.
import { DETECTOR_DIALS, DETECTOR_KEY, createSettingsStore, buildDials } from '../tracker/settings.js';

export const GAME_DIALS = [
  { key: 'farRate', label: 'Far side rate', min: 14, max: 40, step: 1, def: 30, fmt: (v) => `${v} /min`,
    help: 'The far side rows itself at this rate, each stroke pulling a little harder than yours: row in time with it and you go straight.' },
  { key: 'broomFarRate', label: 'Far side rate (broom)', min: 20, max: 90, step: 1, def: 30, fmt: (v) => `${v} /min`,
    help: 'With the broom camera: the far side rows itself at this rate; row the broom in time with it to go straight. (The broom was calibrated at 56, its natural pace in testing.)' },
  { key: 'turnResist', label: 'Turn resistance', min: 5, max: 100, step: 5, def: 10, fmt: (v) => `${v}%`,
    help: 'How hard the water holds the hull on its heading (physics: the hull\'s yaw damping). Lower turns more for the same uneven stroke.' },
  { key: 'turnBoost', label: 'Angular acceleration', min: 0, max: 5, step: 0.5, def: 0.5, fmt: (v) => `${v}×`,
    help: 'How hard each stroke turns the boat: row faster or harder than the far side and it turns away from you, slower, lighter or late and it turns towards you. Higher = fewer strokes to change direction (2× ≈ 3 strokes for 10°); 0 = the physics alone.' },
  { key: 'straighten', label: 'Self-straightening', min: 0, max: 100, step: 10, def: 20, fmt: (v) => `${v}%`,
    help: 'Pulls the boat back to pointing straight down the course (level on the screen), without swinging past or keeping a leftover angle. 0% = it keeps whatever heading it has; more = it straightens sooner and rowing off the beat turns it less.' },
  { key: 'responsiveness', label: 'Responsiveness', min: 0, max: 150, step: 10, def: 40, fmt: (v) => `${v}%`,
    help: 'How quickly the boat answers your strokes: how soon and how far it turns, and how fast it gets up to speed. 0% = a real eight (slow and heavy), 100% = a lively game boat, 150% = twitchy.' },
  { key: 'rateSmoothing', label: 'Rate smoothing', min: 0, max: 80, step: 5, def: 50, fmt: (v) => `${v}%`,
    help: 'How much of your previous rate each new stroke keeps. More is steadier steering; less follows every stroke.' },
  { key: 'usePhone', label: 'Phone camera strokes', def: true,
    help: 'Off: only Space rows; the phone\'s strokes are ignored (its dials still sync).' },
];
const GAME_KEY = 'pulfrich-race-rowing';

const CSS = `
#rs-panel{position:fixed;right:16px;top:16px;z-index:6;width:min(400px,calc(100vw - 32px));max-height:calc(100vh - 32px);
  overflow:auto;box-sizing:border-box;padding:14px 18px 18px;background:#f5f1e6;color:#141414;
  font:14px/1.45 Georgia,"Times New Roman",serif;box-shadow:6px 7px 0 rgba(0,0,0,0.3)}
#rs-panel[hidden],#rs-btn[hidden]{display:none}
#rs-panel header{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;padding-bottom:6px;border-bottom:3px double #141414}
#rs-panel h2{margin:0;font:900 26px Georgia,"Times New Roman",serif}
#rs-panel h3{margin:18px 0 6px;padding-bottom:3px;border-bottom:1px solid #141414;font:700 11px "Helvetica Neue",Arial,sans-serif;
  letter-spacing:.14em;text-transform:uppercase;color:#141414}
#rs-panel p{margin:4px 0;color:#141414}
#rs-panel .note{font-size:12.5px;font-style:italic;color:#5f5a50}
#rs-panel .bad{color:#a3271c}
#rs-panel .ok{color:#2e7d4f}
#rs-panel button{font:700 11px "Helvetica Neue",Arial,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#141414;
  background:#f5f1e6;border:2px solid #141414;padding:6px 12px;cursor:pointer}
#rs-panel button:hover{background:#141414;color:#f5f1e6}
#rs-panel a{color:#141414;margin-left:10px;font-size:13px}
#rs-feed{display:flex;align-items:center;gap:8px;margin:6px 0;min-height:22px}
#rs-dot{flex:none;width:14px;height:14px;border-radius:50%;background:#b8336f;opacity:0;transition:opacity .45s}
:is(#rs-panel,.rs-dials) .dial{display:block;margin:10px 0}
:is(#rs-panel,.rs-dials) .dial-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
:is(#rs-panel,.rs-dials) .dial-top b{flex:1;font-weight:700}
:is(#rs-panel,.rs-dials) .dial-top output{font:700 13px "Helvetica Neue",Arial,sans-serif;color:#141414;font-variant-numeric:tabular-nums}
:is(#rs-panel,.rs-dials) .dial input[type=range]{width:100%;margin:4px 0 0;accent-color:#141414}
:is(#rs-panel,.rs-dials) .dial-help{display:block;color:#5f5a50;font-size:12px;font-style:italic;line-height:1.35}
#rs-btn{position:fixed;left:16px;top:66px;z-index:5;padding:9px 16px;font:700 13px "Helvetica Neue",Arial,sans-serif;
  letter-spacing:.1em;text-transform:uppercase;color:#141414;background:#f5f1e6;border:2px solid #141414;cursor:pointer;
  box-shadow:4px 5px 0 rgba(0,0,0,0.28)}
#rs-btn:hover{background:#fffdf6}
`;

export function createSettingsPanel({ onClose = () => {} } = {}) {
  const game = createSettingsStore(GAME_KEY, GAME_DIALS);
  const detector = createSettingsStore(DETECTOR_KEY, DETECTOR_DIALS);
  let strokes = null, open = false, phoneOld = false;

  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);

  const el = document.createElement('div');
  el.id = 'rs-panel';
  el.hidden = true;
  el.innerHTML = `
    <header><h2>Settings</h2><button data-close>Close (S)</button></header>
    <h3>Phone camera</h3>
    <p id="rs-status">Phone: not connected</p>
    <div id="rs-feed"><span id="rs-dot"></span><span id="rs-last">Row (or press Space) to test.</span></div>
    <p id="rs-rate"></p>
    <p class="note">While this panel is open before the start, strokes don't start the race: row to test the dials,
      then close it (S) to race.</p>
    <div id="rs-det"></div>
    <button data-det-defaults>Back to defaults</button><a href="../tracker/pair.html" target="_blank">Connect a phone</a>
    <h3>Rowing in the game</h3>
    <div id="rs-game"></div>
    <button data-game-defaults>Back to defaults</button>`;
  document.body.append(el);
  const $ = (id) => el.querySelector(id);
  const ui = { status: $('#rs-status'), dot: $('#rs-dot'), last: $('#rs-last'), rate: $('#rs-rate') };

  const sendDetector = () => strokes?.send({ type: 'tracker-settings', values: detector.values, rev: detector.rev });
  const detDials = buildDials($('#rs-det'), DETECTOR_DIALS, detector, sendDetector);
  const gameDials = buildDials($('#rs-game'), GAME_DIALS, game);
  $('[data-det-defaults]').addEventListener('click', () => { detector.reset(); detDials.refresh(); sendDetector(); });
  $('[data-game-defaults]').addEventListener('click', () => { game.reset(); gameDials.refresh(); });
  $('[data-close]').addEventListener('click', () => toggle(false));

  const btn = document.createElement('button');
  btn.id = 'rs-btn';
  btn.textContent = '⚙ Settings';
  btn.addEventListener('click', () => toggle());
  document.body.append(btn);

  function toggle(on = !open) {
    if (on === open) return;
    open = on;
    el.hidden = !on;
    if (on) { refreshStatus(); gameDials.refresh(); }
    else { document.activeElement?.blur?.(); onClose(); }
  }

  function flash(text) {
    ui.last.textContent = text;
    ui.dot.style.transition = 'none'; ui.dot.style.opacity = '1';
    requestAnimationFrame(() => { ui.dot.style.transition = ''; ui.dot.style.opacity = '0'; });
  }

  function refreshStatus() {
    if (!open || !strokes) return;
    const tr = strokes.tracker, link = strokes.link;
    if (tr) {
      ui.status.innerHTML = `<b class="ok">Phone connected</b> · ${tr.seen ? 'rower in view' : '<b class="bad">no rower in view</b>'}`
        + ` · ${tr.fps} fps · ${tr.strokes} strokes`
        + (phoneOld ? '<br><span class="bad">This phone runs an older tracker: the dials can\'t reach it until the site is updated.</span>' : '');
    } else {
      ui.status.innerHTML = link.joined ? 'Phone: not connected (changes reach it when it connects)'
        : `<span class="bad">Not connected to the room${link.error ? `: ${link.error}` : '…'}</span>`;
    }
    ui.rate.textContent = `Your rate ${Math.round(strokes.rate * 60)} /min · far side ${game.values.farRate} /min`;
  }
  setInterval(refreshStatus, 250);
  addEventListener('keydown', (e) => {
    if ((e.key === 's' || e.key === 'S') && !e.metaKey && !e.ctrlKey && !e.target.matches?.('input:not([type=range]):not([type=checkbox]), textarea')) toggle();
  });

  return {
    get isOpen() { return open; },
    get game() { return game.values; },
    toggle,
    // sliders for some of the game dials somewhere else (the pause panel), on the same saved values
    mountDials(container, keys) {
      container.classList.add('rs-dials');
      return buildDials(container, GAME_DIALS.filter((d) => keys.includes(d.key)), game);
    },
    showButton(on) { btn.hidden = !on; },
    attach(s) { strokes = s; },
    // a stroke the race counted (Space or the phone)
    noteStroke(info) {
      if (!open) return;
      flash(info.source === 'phone'
        ? `Phone stroke: ${info.swing.toFixed(2)} torso lengths (needs ${info.need.toFixed(2)})`
        : 'Space stroke');
    },
    // every message from the phone: keep the detector dials in sync, and show what didn't row
    onPhone(m) {
      if (m.type === 'tracker') {
        phoneOld = !m.settings;
        if (!m.settings) return;
        if (detector.adopt(m.settings.values, m.settings.rev)) detDials.refresh();   // changed on the phone
        else if (m.settings.rev < detector.rev) sendDetector();                     // ours is newer
      } else if (!open) {
        // nothing to show
      } else if (m.type === 'miss') {
        flash(m.reason === 'too-fast' ? 'Not counted: faster than the fastest rate' : `Not counted (${m.reason})`);
      } else if (m.type === 'stroke' && !game.values.usePhone) {
        flash('Phone stroke ignored (phone camera strokes are off)');
      }
    },
  };
}
