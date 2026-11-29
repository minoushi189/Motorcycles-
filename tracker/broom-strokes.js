// Strokes from the broomhead's track (tracker/broom-phone.js feeds every frame's estimate). No DOM.
//
//   const det = createBroomStrokes({ onStroke(power, info) {}, onMiss(reason, info) {} });
//   det.update({ t, st, x, y, bw, vx });   // t s (phone clock); st = tracker state; x, y, bw (box width), vx in px, px/s
//
// The head traces a loop: low through the drive, lifted on the way back (calibration: tracker/broom-calibration.js).
// The drive direction is learned from that (the way the head moves while lower in the frame), or fixed by
// BROOM.driveSign. Turning points of the (5-sample median) position, with BROOM.hystM of hysteresis, split the motion
// into sweeps: a turning point after which the head moves the drive's way is a catch. BROOM.sendAfterS after the catch
// (or at the drive's end, if sooner) the stroke is sent with power from its peak speed so far (scaled up by
// BROOM.earlyRatio when sent early). info = { t: the catch (phone clock, s), peak: estimated drive peak (m/s), rateSpm }.
// Rejected (onMiss): drives slower than BROOM.minPeak ('slow'). (The loop is clear over a whole drive, not in its first
// 0.2 s while the head is still coming down, so it only teaches the drive direction.)
import { BROOM, broomPower } from './broom-calibration.js';

const median = (a) => { const s = [...a].sort((p, q) => p - q), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };

export function createBroomStrokes({ onStroke = () => {}, onMiss = () => {}, cal = BROOM } = {}) {
  const xs = [], widths = [], recent = [];       // last 5 x (px); last 15 full-box widths; recent samples [t, v(m/s), y]
  let k = 0;                                     // m per px
  let dir = 0, ext = null;                       // current sweep direction (+1 right, -1 left), its extreme {t, x (m)}
  let driveSign = cal.driveSign, yLeft = 0, nLeft = 0, yRight = 0, nRight = 0;
  let drive = null;                              // the drive in progress, not sent yet: {t, peak, ySum, n, recY}
  let recSum = 0, recN = 0, recY = null;         // mean y of the latest recovery
  let lostSince = null, lastCatch = -1, count = 0;
  const sign = () => driveSign || -1;            // until learned: left, as in the calibration setup

  function reset() { xs.length = 0; recent.length = 0; dir = 0; ext = null; drive = null; recSum = recN = 0; recY = null; }

  function send(early) {
    const d = drive; drive = null;
    const peak = early ? d.peak / cal.earlyRatio : d.peak;
    const info = { t: d.t, peak, rateSpm: lastCatch >= 0 && d.t > lastCatch ? 60 / (d.t - lastCatch) : 0 };
    if (peak < cal.minPeak) return onMiss('slow', info);
    lastCatch = d.t; count++;
    onStroke(broomPower(peak), info);
  }

  function turn(e, newDir) {
    if (newDir === sign()) {                     // a catch: the drive starts at the extreme
      if (drive) send(false);
      drive = { t: e.t, peak: 0, ySum: 0, n: 0, recY };
      for (const [t, v, y] of recent) if (t >= e.t) { drive.peak = Math.max(drive.peak, v * sign()); drive.ySum += y; drive.n++; }
    } else {                                     // the drive ends: send it now if it was shorter than sendAfterS
      if (drive) send(false);
      recSum = recN = 0;
    }
  }

  return {
    get count() { return count; },
    get driveSign() { return sign(); },
    get scale() { return k; },
    reset,
    update(s) {
      if (s.x === null || s.x === undefined || s.st === 'lost') {
        if (lostSince === null) lostSince = s.t;
        else if (s.t - lostSince > cal.lostResetS) reset();
        return;
      }
      lostSince = null;
      if (s.st === 'detected' && s.bw > 0) { widths.push(s.bw); if (widths.length > 15) widths.shift(); k = cal.headM / median(widths); }
      if (!k) return;
      xs.push(s.x); if (xs.length > 5) xs.shift();
      const x = median(xs) * k, v = s.vx === null || s.vx === undefined ? 0 : s.vx * k;
      recent.push([s.t, v, s.y]); while (recent.length && s.t - recent[0][0] > 0.6) recent.shift();
      // learn the drive direction: the way the head moves while it is lower in the frame (larger y)
      if (!cal.driveSign && Math.abs(v) > 0.3) {
        if (v < 0) { yLeft += s.y; nLeft++; } else { yRight += s.y; nRight++; }
        if (nLeft >= cal.learnSamples && nRight >= cal.learnSamples) driveSign = yLeft / nLeft > yRight / nRight ? -1 : 1;
      }
      // the drive in progress, and the recovery's height
      if (drive) {
        if (s.t >= drive.t) { drive.peak = Math.max(drive.peak, v * sign()); drive.ySum += s.y; drive.n++; }
        if (s.t - drive.t >= cal.sendAfterS) send(true);
      } else if (dir === -sign()) { recSum += s.y; recN++; recY = recSum / recN; }
      // turning points
      if (dir === 0) {
        if (!ext) ext = { t: s.t, x };
        else if (Math.abs(x - ext.x) > cal.hystM) { dir = x > ext.x ? 1 : -1; ext = { t: s.t, x }; }
      } else if (dir === 1) {
        if (x >= ext.x) ext = { t: s.t, x };
        else if (ext.x - x > cal.hystM) { turn(ext, -1); dir = -1; ext = { t: s.t, x }; }
      } else {
        if (x <= ext.x) ext = { t: s.t, x };
        else if (x - ext.x > cal.hystM) { turn(ext, 1); dir = 1; ext = { t: s.t, x }; }
      }
    },
  };
}
