// DOM HUD. Updated at 10 Hz, and each element only when its value changed.
import { COURSE } from './course.js';

const $ = (id) => document.getElementById(id);

export function createHud() {
  const el = {
    time: $('time'), gap: $('gap'), dCam: $('dCam'), dOx: $('dOx'), pw: $('pw'), spm: $('spm'),
    oxState: $('oxState'), oxCount: $('oxCount'), cox: $('cox'), ump: $('ump'), finish: $('finish'), finishText: $('finishText'),
  };
  const last = { sec: -1, gapKey: '', cam: -1, ox: -1, pw: -1, spm: -1, running: null, count: -1, done: null, ump: null };
  let acc = 1;
  const bar = () => el.dCam.parentElement.clientWidth;

  function update(dt, st) {
    if (st.coxChanged) { el.cox.textContent = st.coxText; st.coxChanged = false; }
    if (st.umpText !== last.ump) { el.ump.textContent = st.umpText; last.ump = st.umpText; }
    acc += dt;
    if (acc < 0.1) return;
    acc = 0;
    const sec = Math.floor(st.t);
    if (sec !== last.sec) {
      last.sec = sec;
      const mm = Math.floor(sec / 60), ss = sec % 60;
      el.time.textContent = (mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss;
    }
    const gapM = st.s - st.ox.s; // + = Cambridge ahead
    const lengths = Math.round(Math.abs(gapM) / 1.9) / 10; // an eight is ~19 m
    const gapKey = Math.abs(gapM) < 2 ? 'L' : (gapM > 0 ? 'C' : 'O') + lengths;
    if (gapKey !== last.gapKey) {
      last.gapKey = gapKey;
      el.gap.textContent = gapKey === 'L' ? 'Level' : `${gapM > 0 ? 'Cambridge' : 'Oxford'} +${lengths.toFixed(1)} lengths`;
      el.gap.style.color = gapM >= 0 ? 'var(--cam)' : '#ffd9a0';
    }
    const w = bar();
    const cam = Math.round(Math.min(1, st.s / COURSE) * w), ox = Math.round(Math.min(1, st.ox.s / COURSE) * w);
    if (cam !== last.cam) { last.cam = cam; el.dCam.style.transform = `translateX(${cam}px)`; }
    if (ox !== last.ox) { last.ox = ox; el.dOx.style.transform = `translateX(${ox}px)`; }
    const pw = Math.round(st.power * 100);
    if (pw !== last.pw) { last.pw = pw; el.pw.style.transform = `scaleX(${pw / 100})`; }
    if (st.spm !== last.spm) { last.spm = st.spm; el.spm.textContent = st.spm + ' spm'; }
    const o = st.ox, count = Math.ceil(o.timer);
    if (o.running !== last.running) {
      last.running = o.running;
      el.oxState.textContent = o.running ? 'RUNNING' : 'DOWN';
      el.oxState.className = o.running ? 'state' : 'state down';
    }
    if (count !== last.count || o.running !== last.running) {
      last.count = count;
      el.oxCount.textContent = o.running ? `Breaks down in ${count} s` : `REBOOTING… ${count}`;
    }
    if (st.done !== last.done) {
      last.done = st.done;
      el.finish.style.display = st.done ? 'grid' : 'none';
      if (st.done) el.finishText.textContent = st.winner === 'cam' ? 'CAMBRIDGE WIN' : 'OXFORD WIN';
    }
  }
  return { update };
}
