// Pause for race-real/: a small icon button (top left, only while racing: no text on the scene during the race) or P
// pauses; the race freezes (main.js runs its frame with dt = 0) and a panel shows the Angular acceleration,
// Responsiveness and Self-straightening sliders (the same saved dials as the S panel's, settings.js). Resume with its button, P or Esc;
// Space stays a stroke, so it never resumes (a stroke while paused is ignored). The commentator's voice pauses too.
// Exit game leaves the race for the main menu (the race isn't saved).
//
//   const pause = createPause({ settings, onResume });
//   pause.paused                  true while paused
//   pause.set(on)                 pause / resume
//   pause.showButton(on)          the button: shown while racing (cheap to call every frame)
const CSS = `
#rp-btn{position:fixed;left:16px;top:16px;z-index:5;width:44px;height:44px;padding:0;display:grid;place-items:center;
  background:#f5f1e6;border:2px solid #141414;cursor:pointer;box-shadow:4px 5px 0 rgba(0,0,0,0.28);transition:opacity .3s,background .15s}
#rp-btn:hover{background:#fffdf6}
#rp-btn[hidden]{display:none}
#rp-veil{position:fixed;inset:0;z-index:7;display:grid;place-items:center;background:rgba(5,12,15,0.45)}
#rp-veil[hidden]{display:none}
#rp-panel{width:min(420px,calc(100vw - 32px));box-sizing:border-box;padding:18px 22px 20px;background:#f5f1e6;color:#141414;
  font:15px/1.45 Georgia,"Times New Roman",serif;box-shadow:6px 7px 0 rgba(0,0,0,0.3)}
#rp-panel h2{margin:0 0 6px;padding-bottom:6px;font:900 30px Georgia,"Times New Roman",serif;border-bottom:3px double #141414}
#rp-panel p{margin:6px 0 8px;color:#5f5a50;font-style:italic;font-size:14px}
#rp-panel .row{display:flex;gap:10px;margin-top:16px}
#rp-panel button{flex:1;font:700 14px "Helvetica Neue",Arial,sans-serif;letter-spacing:.1em;text-transform:uppercase;
  color:#f5f1e6;background:#141414;border:2px solid #141414;padding:11px 16px;cursor:pointer}
#rp-panel button:hover{background:#f5f1e6;color:#141414}
#rp-panel button.rp-exit{color:#141414;background:#f5f1e6}
#rp-panel button.rp-exit:hover{background:#141414;color:#f5f1e6}
`;
const ICON = '<svg width="16" height="18" viewBox="0 0 16 18" aria-hidden="true"><rect x="1" y="1" width="5" height="16" rx="1" fill="#141414"/><rect x="10" y="1" width="5" height="16" rx="1" fill="#141414"/></svg>';

export function createPause({ settings, onPause = () => {}, onResume = () => {} }) {
  let paused = false, btnShown = false;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);

  const btn = document.createElement('button');
  btn.id = 'rp-btn'; btn.type = 'button'; btn.title = 'Pause (P)'; btn.setAttribute('aria-label', 'Pause');
  btn.innerHTML = ICON; btn.hidden = true;
  btn.addEventListener('click', () => set(true));
  document.body.append(btn);

  const veil = document.createElement('div');
  veil.id = 'rp-veil'; veil.hidden = true;
  veil.innerHTML = `<div id="rp-panel" role="dialog" aria-label="Paused">
    <h2>Paused</h2>
    <p>Change how the boat answers your strokes, then carry on.</p>
    <div id="rp-dials"></div>
    <div class="row"><button type="button" class="rp-exit" data-exit>Exit game</button>
      <button type="button" data-resume>Resume (P)</button></div></div>`;
  document.body.append(veil);
  const dials = settings.mountDials(veil.querySelector('#rp-dials'), ['turnBoost', 'responsiveness', 'straighten']);
  veil.querySelector('[data-resume]').addEventListener('click', () => set(false));
  veil.querySelector('[data-exit]').addEventListener('click', () => {
    try { speechSynthesis.cancel(); } catch { /* no speech */ }
    location.href = '../';                                // the main menu, as the race's "Main menu" button
  });

  function set(on) {
    if (on === paused) return;
    paused = on;
    veil.hidden = !on;
    btn.hidden = on || !btnShown;
    try { if (on) speechSynthesis.pause(); else speechSynthesis.resume(); } catch { /* no speech */ }
    if (on) { dials.refresh(); onPause(); }
    else { document.activeElement?.blur?.(); onResume(); }
  }

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.repeat) return;
    if (e.key === 'p' || e.key === 'P') { if (paused || btnShown) set(!paused); }
    else if (e.key === 'Escape' && paused) set(false);
  });

  return {
    get paused() { return paused; },
    set,
    showButton(on) {
      if (on === btnShown) return;
      btnShown = on;
      btn.hidden = !on || paused;
      if (!on && paused) set(false);       // the race ended or reset: never stay paused
    },
  };
}
