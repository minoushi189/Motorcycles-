// Race commentator: dry BBC-style voice, separate from the cox (cox/ is the excitable one in the boat).
// Lines live in commentator/script.json. Two kinds:
//   - timeline: scripted against Oxford's fixed breakdown sequence (same every race), fired by update(t).
//     Entries tagged "oxford" (breakdowns/restarts) are key; untagged ones are filler and give way to events.
//   - reactive: fired by race events via say(event); dropped if the voice is busy, on cooldown,
//     or a key Oxford line is about to play.
//
// Usage (race/):
//   const comm = await createCommentator({ onLine: (text) => { subtitle = text; } });
//   comm.say('pre_race');
//   in the loop:  comm.update(raceTimeS, playerAhead);   // allocation-free unless a line fires
//   on events:    comm.say('hit_swan');  comm.say('win', { score }, { interrupt: true });
//   Oxford:       const seg = oxfordSegment(comm.oxford, raceTimeS);  // seg.status, seg.reason, seg.to
//   New race:     comm.reset();
//
// Shares window.speechSynthesis with the cox: the commentator waits while anything is speaking,
// and picks a different en-GB voice from the cox's when the browser has more than one.

const LATE_S = 2.5;        // drop a scripted line if it couldn't start within this long of its time
const CLEAR_AHEAD_S = 3.5; // don't start a reactive line this close to a key Oxford line
const QUEUE_S = 3.5;       // a race event may wait this long for the voice, then it's stale
const WORDS_PER_S = 2.8;   // speech-length estimate (subtitles-only mode, and a floor if onend misfires)

export async function createCommentator({
  url = new URL('./script.json', import.meta.url),
  speak = true,          // false = subtitles only (onLine still fires)
  onLine = null,         // (text, kind: 'timed' | event name) => void
  cooldownS = 4,         // minimum gap between reactive lines
} = {}) {
  const data = await fetch(url).then((r) => r.json());
  const timeline = data.timeline.slice().sort((a, b) => a.t - b.t);
  const keyTimes = timeline.filter((e) => e.oxford).map((e) => e.t);
  const pools = data.reactive;
  const used = new Set();
  const canSpeak = speak && typeof speechSynthesis !== 'undefined';

  let next = 0;            // index of the next timeline entry
  let nextKey = 0;         // index into keyTimes
  let queued = null, queuedVars = null, queuedAt = 0; // race event waiting for the voice
  let pending = null;      // scripted entry waiting for the voice to be free
  let raceT = -Infinity;   // before the first update(), nothing is "about to play"
  let busyUntil = -Infinity;     // wall clock (s)
  let lastReactive = -Infinity;
  let voice = null;

  const wall = () => performance.now() / 1000;
  const busy = () => wall() < busyUntil || (canSpeak && speechSynthesis.speaking);

  function pickVoice() {
    if (voice || !canSpeak) return voice;
    const gb = speechSynthesis.getVoices().filter((v) => v.lang === 'en-GB');
    voice = gb[1] || gb[0] || null; // cox takes the first en-GB voice; prefer another
    return voice;
  }

  function emit(text, kind) {
    busyUntil = wall() + text.split(' ').length / WORDS_PER_S;
    if (canSpeak) {
      const u = new SpeechSynthesisUtterance(text);
      const v = pickVoice(); if (v) u.voice = v;
      u.rate = 1.0; u.pitch = 0.9;
      speechSynthesis.speak(u);
    }
    if (onLine) onLine(text, kind);
    return text;
  }

  const keySoon = () => nextKey < keyTimes.length && keyTimes[nextKey] - raceT < CLEAR_AHEAD_S;

  function sayNow(event, vars) {
    const pool = (pools[event] || []).filter((l) => !used.has(l));
    if (!pool.length) return null;
    let line = pool[Math.floor(Math.random() * pool.length)];
    used.add(line);
    for (const [k, v] of Object.entries(vars)) line = line.replaceAll(`{${k}}`, v);
    lastReactive = wall();
    return emit(line, event);
  }

  return {
    oxford: data.oxford,

    // Call every frame with race time (s) and whether the player is currently ahead of Oxford.
    update(t, ahead) {
      raceT = t;
      while (nextKey < keyTimes.length && keyTimes[nextKey] <= t) nextKey++;
      while (next < timeline.length && timeline[next].t <= t) {
        const e = timeline[next++];
        if ((e.when === 'ahead' && !ahead) || (e.when === 'behind' && ahead)) continue;
        pending = e; // a newer scripted line supersedes an older one still waiting
      }
      if (pending && t - pending.t > LATE_S) pending = null;
      if (queued && wall() - queuedAt > QUEUE_S) queued = null;
      if (busy()) return;
      // Priority: key Oxford line > waiting race event > filler line.
      if (pending && pending.oxford) { emit(pending.text, 'timed'); pending = null; }
      else if (queued && !keySoon()) { pending = null; sayNow(queued, queuedVars); queued = null; }
      else if (pending) { emit(pending.text, 'timed'); pending = null; }
    },

    // Returns the line if spoken now; null if dropped or queued (a queued line still reaches onLine).
    say(event, vars = {}, { interrupt = false } = {}) {
      if (interrupt) {
        if (canSpeak) speechSynthesis.cancel();
        pending = null; queued = null; busyUntil = -Infinity;
        return sayNow(event, vars);
      }
      if (wall() - lastReactive < cooldownS || keySoon()) return null;
      if (busy() || (pending && pending.oxford)) {
        queued = event; queuedVars = vars; queuedAt = wall(); // wait briefly for the voice
        return null;
      }
      pending = null; // a race event beats a filler line that's waiting
      return sayNow(event, vars);
    },

    reset() {
      used.clear();
      next = 0; nextKey = 0; pending = null; queued = null; raceT = -Infinity;
      busyUntil = -Infinity; lastReactive = -Infinity;
    },
  };
}

// Current segment of the fixed Oxford sequence at race time t (no allocation).
export function oxfordSegment(seq, t) {
  for (let i = 0; i < seq.length; i++) if (t < seq[i].to) return seq[i];
  return seq[seq.length - 1];
}
