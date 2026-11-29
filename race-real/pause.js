// Pause for race-real/: a small icon button (top left, only while racing: no text on the scene during the race) or P
// pauses; the race freezes (main.js runs its frame with dt = 0) and a panel shows the Angular acceleration and
// Responsiveness sliders (the same saved dials as the S panel's, settings.js). Resume with its button, P or Esc;
// Space stays a stroke, so it never resumes (a stroke while paused is ignored). The commentator's voice pauses too.
//
//   const pause = createPause({ settings, onResume });
//   pause.paused                  true while paused
//   pause.set(on)                 pause / resume
//   pause.showButton(on)          the button: shown while racing (cheap to call every frame)
const CSS = `
#rp-btn{position:fixed;left:16px;top:16px;z-index:5;width:44px;height:44px;border-radius:50%;padding:0;display:grid;
  place-items:center;background:rgba(214,236,250,0.55);border:1px solid rgba(143,196,230,0.7);cursor:pointer;
  box-shadow:0 4px 14px rgba(0,0,0,0.25);transition:opacity .3s,background .15s}
#rp-btn:hover{background:rgba(214,236,250,0.92)}
#rp-btn[hidden]{display:none}
#rp-veil{position:fixed;inset:0;z-index:7;display:grid;place-items:center;background:rgba(5,12,15,0.45)}
#rp-veil[hidden]{display:none}
#rp-panel{width:min(420px,calc(100vw - 32px));box-sizing:border-box;padding:20px 22px;border-radius:14px;
  background:rgba(11,20,24,0.95);color:#e8ece6;font:14px/1.4 system-ui,sans-serif;border:1px solid #2c3a40;
  box-shadow:0 8px 30px rgba(0,0,0,0.45)}
#rp-panel h2{margin:0 0 4px;font-size:24px}
#rp-panel p{margin:4px 0 8px;color:#9fb0a8;font-size:13px}
#rp-panel .row{display:flex;gap:10px;margin-top:16px}
#rp-panel button{flex:1;font:600 15px system-ui,sans-serif;color:#0f2a3a;background:#d6ecfa;border:1px solid #8fc4e6;
  border-radius:999px;padding:10px 16px;cursor:pointer}
`;
const ICON = '<svg width="16" height="18" viewBox="0 0 16 18" aria-hidden="true"><rect x="1" y="1" width="5" height="16" rx="1" fill="#0f2a3a"/><rect x="10" y="1" width="5" height="16" rx="1" fill="#0f2a3a"/></svg>';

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
    <div class="row"><button type="button" data-resume>Resume (P)</button></div></div>`;
  document.body.append(veil);
  const dials = settings.mountDials(veil.querySelector('#rp-dials'), ['turnBoost', 'responsiveness']);
  veil.querySelector('[data-resume]').addEventListener('click', () => set(false));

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
