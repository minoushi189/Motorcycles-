// The scan page: two photos in, the object's asymmetry score out (analyse.js does the work), then on to the race.
import { analyseObject, saveForRace } from './analyse.js';
import { difficultyOf } from './asymmetry.js';

const $ = (id) => document.getElementById(id);
const imgs = { top: null, side: null };
let result = null, running = 0;

function wire(which) {
  const drop = $(which === 'top' ? 'dropTop' : 'dropSide'), file = $(which === 'top' ? 'fileTop' : 'fileSide');
  drop.onclick = () => file.click();
  file.onchange = () => file.files[0] && load(which, file.files[0]);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) load(which, f); };
}
wire('top'); wire('side');

async function load(which, f) {
  if (!f.type.startsWith('image/')) return;
  try {
    imgs[which] = await createImageBitmap(f, { imageOrientation: 'from-image' });   // phone photos: respect EXIF turn
  } catch {
    showError('That file could not be read as an image.');
    return;
  }
  analyse();
}

function showError(msg) {
  $('result').hidden = false; $('out').hidden = true;
  $('err').hidden = false; $('err').textContent = msg;
}

function put(dropId, canvas) {
  const d = $(dropId);
  d.replaceChildren(canvas);
}

async function analyse() {
  if (!imgs.top) {                      // side photo first: just show it, wait for the top one
    if (imgs.side) put('dropSide', previewOf(imgs.side));
    return;
  }
  const mine = ++running;
  $('result').hidden = false; $('err').hidden = true; $('out').hidden = true;
  const bar = $('bar').firstElementChild; bar.style.width = '0%';
  try {
    const r = await analyseObject(imgs.top, imgs.side, { onProgress: (f) => { if (mine === running) bar.style.width = `${(f * 100).toFixed(0)}%`; } });
    if (mine !== running) return;       // a newer photo came in meanwhile
    result = r;
    put('dropTop', r.top.overlay);
    if (r.side) put('dropSide', r.side.cutout);
    show(r);
  } catch (e) {
    if (mine !== running) return;
    showError(e.message || String(e));
    if (imgs.top) put('dropTop', previewOf(imgs.top));
  }
}

function previewOf(img) {
  const c = document.createElement('canvas'), k = Math.min(1, 600 / Math.max(img.width, img.height));
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}

function show(r) {
  $('out').hidden = false;
  $('score').textContent = r.score;
  const words = r.capsized ? 'tips over: as lopsided as it gets'
    : r.score < 10 ? 'practically symmetrical' : r.score < 35 ? 'a little lopsided' : r.score < 65 ? 'clearly lopsided' : 'very lopsided';
  $('verdict').textContent = `/ 100 asymmetry: ${words}`;
  const d = difficultyOf(r.score);
  $('level').textContent = d.name; $('level').style.background = d.colour;
  $('level').title = d.text;
  const turn = Math.abs(r.yawAsym), side = r.yawAsym > 0 ? 'left' : 'right';
  $('facts').innerHTML = '';
  const lines = [
    `${d.name}: ${d.text}. The higher the asymmetry score, the harder it is to control.`,
    `Turns ${turn.toFixed(2)}°/s to the ${side} when rowed in perfect time, and heels ${Math.abs(r.rollAsym).toFixed(2)}°.`,
    `In the race it pulls with a current of ${r.drift > 0 ? '+' : ''}${r.drift} (${r.drift === 0 ? 'none' : r.drift > 0 ? 'away from the camera: row slower to hold your line' : 'towards the bank: row faster to hold your line'}).`,
    r.lengthCm ? `Real length ${r.lengthCm.toFixed(1)} cm (measured with the card), so a ${r.lengthM.toFixed(1)} m boat with ${r.rowers} rower${r.rowers === 1 ? '' : 's'}.`
      : `No bank card found next to it, so it is made a ${r.lengthM.toFixed(0)} m boat (${r.rowers} rowers). Add a card to row it at its real size.`,
    `Hull: ${r.top.aspect.toFixed(2)} as wide and ${r.thickness.toFixed(2)} as tall as it is long${r.side ? '' : ' (height guessed: add a side photo)'}; ${r.rowers} rowers fit on it; ${r.speed.toFixed(1)} m/s.`,
  ];
  if (r.unstable) lines.push('It is too tippy to row at all, mirror image included, so the score only reflects its turning.');
  for (const l of lines) { const p = document.createElement('div'); p.textContent = l; $('facts').appendChild(p); }
  drawPlot(r);
}

// Top-down view of both runs, same scale on both axes.
function drawPlot(r) {
  const c = $('plot'), x = c.getContext('2d'), W = c.width, H = c.height;
  x.clearRect(0, 0, W, H);
  let x0 = 0, x1 = 20, y0 = -5, y1 = 5;
  for (const p of [r.path, r.pathMirror]) for (let i = 0; i < p.length; i += 2) {
    x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]);
  }
  x0 -= 10; x1 += 10; y0 -= 8; y1 += 8;
  const s = Math.min(W / (x1 - x0), H / (y1 - y0));
  const ox = (W - (x1 - x0) * s) / 2, oy = (H - (y1 - y0) * s) / 2;
  const X = (v) => ox + (v - x0) * s, Y = (v) => H - (oy + (v - y0) * s);   // +y (left of the boat) is up
  // straight course
  x.strokeStyle = 'rgba(220,226,230,0.35)'; x.setLineDash([6, 6]); x.lineWidth = 1.5;
  x.beginPath(); x.moveTo(X(x0), Y(0)); x.lineTo(X(x1), Y(0)); x.stroke(); x.setLineDash([]);
  const line = (p, col, w) => {
    x.strokeStyle = col; x.lineWidth = w; x.lineJoin = 'round'; x.beginPath();
    for (let i = 0; i < p.length; i += 2) (i ? x.lineTo(X(p[i]), Y(p[i + 1])) : x.moveTo(X(p[i]), Y(p[i + 1])));
    x.stroke();
  };
  line(r.pathMirror, 'rgba(170,182,189,0.7)', 2);
  line(r.path, '#f28dbd', 3);
  // the hull's outline at the start, to scale
  const half = (r.lengthM || 17) / 2;
  x.fillStyle = 'rgba(242,141,189,0.35)'; x.strokeStyle = '#f28dbd'; x.lineWidth = 1.5;
  x.beginPath();
  r.top.polygon.forEach(([a, b], i) => (i ? x.lineTo(X(a * half), Y(b * half)) : x.moveTo(X(a * half), Y(b * half))));
  x.closePath(); x.fill(); x.stroke();
  x.fillStyle = '#aab6bd'; x.font = '13px system-ui'; x.fillText('start', X(-half), Y(0) + 26);
}

$('race').onclick = () => {
  if (!result) return;
  saveForRace($('name').value.trim(), result);
  location.href = '../race-real/';
};
