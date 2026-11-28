// Cox voice: pre-written lines (cox/lines.json), no paid APIs. Person C expands.
// Usage: const cox = await createCox(); cox.say('race_start');
export async function createCox(url = new URL('./lines.json', import.meta.url)) {
  const lines = await fetch(url).then((r) => r.json());
  const used = new Set();
  let busy = false;
  const voice = () => speechSynthesis.getVoices().find((v) => v.lang === 'en-GB') || null;

  function pick(event) {
    const pool = (lines[event] || []).filter((l) => !used.has(l));
    if (!pool.length) return null;
    const line = pool[Math.floor(Math.random() * pool.length)];
    used.add(line);
    return line;
  }

  return {
    say(event, vars = {}, { interrupt = false } = {}) {
      if (busy && !interrupt) return null;
      let line = pick(event);
      if (!line) return null;
      for (const [k, v] of Object.entries(vars)) line = line.replaceAll(`{${k}}`, v);
      if (interrupt) speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(line);
      const v = voice(); if (v) u.voice = v;
      u.rate = 1.1; u.pitch = 1.1;
      busy = true;
      u.onend = u.onerror = () => { busy = false; };
      speechSynthesis.speak(u);
      return line; // show as a subtitle too
    },
    reset() { used.clear(); },
  };
}
