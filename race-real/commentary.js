// Live race commentary for race-real/: a TV commentator playing recorded clips (commentary_mp3/, listed with
// their text in commentary_mp3/manifest.json, one list per event; the lines are those of commentary.json).
// A clip that can't be loaded or played, or every line if the manifest is missing, is read by the browser's own
// British voice (speechSynthesis) instead. Lines are shuffled per event and none repeats until that event's list
// is used up.
//
// One voice at a time. Lines never overlap:
//   - Several events at the same moment: only the most important one is kept (one waiting slot).
//   - While a line is being read, a less or equally important event is dropped (live commentary moves on); a more
//     important one cancels it, and is only spoken once the clip or speech engine has really gone quiet (Chrome
//     keeps talking for a moment after speechSynthesis.cancel(), which made two voices overlap).
//   - The clip's and the engine's own state (paused/ended, speaking/pending) are checked too, in case an "end"
//     event is lost.
// Each event also has its own cool-down, so a long scrape along the bank isn't called out every second.
//
// Usage: const c = createCommentary({ onLine: (line) => showSubtitle(line) }); c.say('hit_bank'); c.reset();
// onLine is called when a line actually starts being spoken.

const PRIORITY = {
  race_start: 3, win_big: 4, win_close: 4, lose_close: 4, lose_big: 4,
  hit_bank: 3, hit_buoys: 3, crash_oxford: 3, cambridge_lead: 3, oxford_lead: 3, close_finish: 3,
  final_stretch: 2, stuck_bank: 2, many_bumps: 2, catching_up: 2, oxford_closing: 2, alongside: 2,
  cambridge_pull_away: 2, oxford_pull_away: 2, drifting_in: 1, drifting_out: 1,
  halfway: 1, good_start: 1, recovered: 1, straight_rowing: 1,
};
const COOLDOWN_S = { hit_bank: 4, hit_buoys: 4, crash_oxford: 6, stuck_bank: 8, drifting_in: 10, drifting_out: 10,
  straight_rowing: 14, catching_up: 12, oxford_closing: 12, alongside: 12, recovered: 10 };
const PUMP_MS = 60;          // how often a waiting line checks whether the voice is free
const STALE_S = 2.5;         // a waiting line older than this is no longer news: dropped (except results)
const MAX_LINE_S = 12;       // safety: treat a line as finished after this long even if no "end" event came
const CLIP_VOLUME = 1;

export function createCommentary({
  onLine = null,
  manifestUrl = new URL('../commentary_mp3/manifest.json', import.meta.url),
  url = new URL('./commentary.json', import.meta.url),     // text only: used when the manifest can't be loaded
} = {}) {
  let lines = {};                  // event -> [{ text, audio (HTMLAudioElement or null) }]
  const bags = {};                 // event -> remaining shuffled lines
  const lastAt = {};               // event -> time last accepted (s)
  let voice = null;
  let current = null;              // { pri, startedAt } of the line being spoken
  let playing = null;              // the clip being played, if the line is a clip
  let waiting = null;              // { event, pri, at } the one line waiting for the voice
  let cancelled = false, timer = 0, token = 0;
  const synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
  const now = () => performance.now() / 1000;

  // Every clip is created and preloaded once here (nothing is allocated when a line is played).
  fetch(manifestUrl).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((m) => {
    const out = {};
    for (const event in m) {
      out[event] = m[event].map(({ file, text }) => {
        let audio = null;
        if (file && typeof Audio !== 'undefined') {
          audio = new Audio(new URL(file, manifestUrl).href);
          audio.preload = 'auto'; audio.volume = CLIP_VOLUME;
        }
        return { text, audio };
      });
    }
    lines = out;
  }).catch(() =>
    fetch(url).then((r) => r.json()).then((j) => {
      const out = {};
      for (const event in j) out[event] = j[event].map((text) => ({ text, audio: null }));
      lines = out;
    })
  ).catch(() => {});

  function pickVoice() {
    if (!synth) return;
    const vs = synth.getVoices();
    const gb = vs.filter((v) => v.lang === 'en-GB' || v.lang === 'en_GB');
    // prefer a male British voice (macOS "Daniel", Chrome "Google UK English Male"), then any British one
    voice = gb.find((v) => /daniel|male|arthur|oliver|george/i.test(v.name)) || gb[0] || vs.find((v) => v.lang?.startsWith('en')) || null;
  }
  if (synth) { pickVoice(); synth.addEventListener?.('voiceschanged', pickVoice); }

  function next(event) {
    const all = lines[event];
    if (!all || !all.length) return null;
    if (!bags[event] || !bags[event].length) {
      const b = all.slice();
      for (let i = b.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; const t = b[i]; b[i] = b[j]; b[j] = t; }
      bags[event] = b;
    }
    return bags[event].pop();
  }

  const engineBusy = () => (!!playing && !playing.paused && !playing.ended) || (!!synth && (synth.speaking || synth.pending));
  const isTalking = () => {
    if (current && now() - current.startedAt > MAX_LINE_S) current = null;
    return !!current || engineBusy();
  };

  function speak(text, mine) {
    if (!synth) { if (mine === token) current = null; return; }
    const u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.lang = 'en-GB'; u.rate = 1.07; u.pitch = 0.95;
    u.onend = u.onerror = () => { if (mine === token) current = null; };
    synth.speak(u);
  }

  function start(w) {
    const line = next(w.event);
    if (!line) return;
    cancelled = false;
    const mine = ++token;
    current = { pri: w.pri, startedAt: now() };
    const a = line.audio;
    if (a && !a.error) {
      playing = a;
      a.onended = () => { if (mine === token) { current = null; playing = null; } };
      // the clip can't be played (file missing, or the browser blocks it): the voice reads the line, once
      const fallBack = () => { if (mine === token && playing === a) { playing = null; speak(line.text, mine); } };
      a.onerror = fallBack;
      try { a.currentTime = 0; } catch { /* not loaded yet: plays from the start anyway */ }
      a.play().catch(fallBack);
    } else {
      speak(line.text, mine);
    }
    onLine?.(line.text);
  }

  function stopAll() {
    if (playing) { playing.pause(); playing = null; }
    synth?.cancel();
  }

  // Give the waiting line the voice as soon as it is really free; cut off a less important line first.
  function pump() {
    timer = 0;
    if (!waiting) return;
    if (waiting.pri < 4 && now() - waiting.at > STALE_S) { waiting = null; return; }
    if (isTalking()) {
      if (!cancelled && current && waiting.pri > current.pri) {
        cancelled = true;
        token++; current = null;          // the cut-off line's "end" event must not count
        stopAll();
      }
      timer = setTimeout(pump, PUMP_MS);
      return;
    }
    const w = waiting; waiting = null;
    start(w);
  }

  return {
    say(event) {
      const t = now(), pri = PRIORITY[event] ?? 1;
      if (t - (lastAt[event] ?? -99) < (COOLDOWN_S[event] ?? 0)) return false;
      if (!lines[event]?.length) return false;
      // talking about something as or more important: this one is dropped (results always get through)
      if (current && pri <= current.pri && pri < 4) return false;
      // something more important is already waiting: keep that one
      if (waiting && waiting.pri >= pri) return false;
      lastAt[event] = t;
      waiting = { event, pri, at: t };
      if (!timer) timer = setTimeout(pump, 0);     // decide after this frame, so same-moment events are compared
      return true;
    },
    reset() {
      for (const k in bags) delete bags[k];
      for (const k in lastAt) delete lastAt[k];
      waiting = null; current = null; cancelled = false; token++;
      if (timer) { clearTimeout(timer); timer = 0; }
      stopAll();
    },
    get speaking() { return isTalking(); },
  };
}
