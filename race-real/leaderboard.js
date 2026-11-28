// After the race: take a photo (optional), type a name, save to the leaderboard, see the board.
// Saving needs the small local server (python3 race-real/server.py), which writes leaderboard/leaderboard.csv
// (name, score, photo path) and leaderboard/photos/*.jpg on this computer; both are git-ignored.
// This is plain DOM over the canvas, only open between races, so nothing here touches the frame loop.

const API = '../api/leaderboard';
const SHOW_TOP = 10;

const CSS = `
.lb-back{position:fixed;inset:0;background:rgba(5,8,10,.62);display:flex;align-items:center;justify-content:center;
  font-family:system-ui,sans-serif;color:#eef;z-index:10}
.lb-card{background:#141c21;border:1px solid #2c3a43;border-radius:16px;padding:22px 26px;width:min(560px,92vw);
  max-height:92vh;overflow:auto;box-shadow:0 10px 40px rgba(0,0,0,.5);position:relative}
.lb-card h2{margin:0 0 4px;font-size:26px}
.lb-sub{color:#b9c2c8;margin:0 0 16px;font-size:15px}
.lb-sub b{color:#f28dbd}
.lb-cam{display:flex;gap:16px;align-items:flex-start;margin-bottom:16px}
.lb-frame{width:240px;height:180px;border-radius:12px;background:#0b1114;overflow:hidden;display:flex;
  align-items:center;justify-content:center;color:#7d8a92;font-size:14px;text-align:center;flex:none}
.lb-frame video,.lb-frame img{width:100%;height:100%;object-fit:cover}
.lb-frame video{transform:scaleX(-1)}
.lb-col{display:flex;flex-direction:column;gap:8px;flex:1}
.lb-card button{font:600 15px system-ui,sans-serif;border:0;border-radius:10px;padding:10px 14px;cursor:pointer;
  background:#26343d;color:#eef}
.lb-card button:hover{background:#31434e}
.lb-card button.lb-main{background:#c23d7c;color:#fff}
.lb-card button.lb-main:hover{background:#d4508f}
.lb-card button:disabled{opacity:.45;cursor:default}
.lb-card label{font-size:14px;color:#b9c2c8}
.lb-card input{font:600 18px system-ui,sans-serif;width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;
  border:1px solid #3a4a55;background:#0b1114;color:#fff;margin:6px 0 14px}
.lb-row{display:flex;gap:10px;justify-content:flex-end}
.lb-err{color:#ffb0a0;font-size:14px;margin:0 0 12px;white-space:pre-line}
.lb-x{position:absolute;top:10px;right:12px;background:none!important;color:#8a979f!important;font-size:22px!important;
  padding:4px 8px!important}
.lb-list{list-style:none;margin:0 0 16px;padding:0}
.lb-list li{display:flex;align-items:center;gap:12px;padding:7px 10px;border-radius:10px}
.lb-list li.me{background:rgba(242,141,189,.16);outline:1px solid rgba(242,141,189,.55)}
.lb-rank{width:28px;text-align:right;color:#8a979f;font-weight:700}
.lb-face{width:44px;height:44px;border-radius:50%;object-fit:cover;background:#26343d;display:flex;
  align-items:center;justify-content:center;font-weight:700;color:#b9c2c8;flex:none}
.lb-name{flex:1;font-size:17px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lb-pts{font-weight:800;font-size:18px;color:#f28dbd}
.lb-gap{color:#5d6a72;padding-left:50px}
`;

export function createLeaderboard({ onRowAgain }) {
  let root = null, stream = null, photo = null, result = null;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function stopCamera() {
    if (stream) { for (const t of stream.getTracks()) t.stop(); stream = null; }
  }
  function close() {
    stopCamera();
    root?.remove(); root = null;
  }
  function mount(card) {
    if (!root) {
      if (!document.getElementById('lb-style')) {
        const s = el('style'); s.id = 'lb-style'; s.textContent = CSS; document.head.appendChild(s);
      }
      root = el('div', 'lb-back');
      // Keys typed here stay here (Space, R, F, E... are game keys on the page).
      root.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') close();
      });
      document.body.appendChild(root);
    }
    root.replaceChildren(card);
    const x = el('button', 'lb-x', '×'); x.title = 'Close'; x.onclick = close;
    card.appendChild(x);
  }

  // ---------- step 1: photo + name ----------
  function showForm() {
    photo = null;
    const card = el('div', 'lb-card');
    card.appendChild(el('h2', null, 'Join the leaderboard'));
    const sub = el('p', 'lb-sub');
    sub.append('You scored ', el('b', null, `${result.points} points`), '. A photo is optional.');
    card.appendChild(sub);

    const cam = el('div', 'lb-cam');
    const frame = el('div', 'lb-frame', 'Starting the camera…');
    const col = el('div', 'lb-col');
    const take = el('button', 'lb-main', 'Take photo');
    const none = el('button', null, 'No photo');
    col.append(take, none);
    cam.append(frame, col);
    card.appendChild(cam);

    const label = el('label', null, 'Your name');
    const input = el('input'); input.maxLength = 30; input.placeholder = 'Name'; input.autocomplete = 'off';
    label.appendChild(input);
    card.appendChild(label);
    const err = el('p', 'lb-err'); err.hidden = true;
    card.appendChild(err);
    const row = el('div', 'lb-row');
    const save = el('button', 'lb-main', 'Save'); save.disabled = true;
    row.append(save);
    card.appendChild(row);
    mount(card);
    input.focus();

    const video = el('video'); video.autoplay = true; video.muted = true; video.playsInline = true;
    function startCamera() {
      frame.replaceChildren(document.createTextNode('Starting the camera…'));
      take.disabled = true;
      if (!navigator.mediaDevices?.getUserMedia) { frame.textContent = 'No camera here.\nYou can save without a photo.'; return; }
      navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false })
        .then((s) => {
          if (!root) { for (const t of s.getTracks()) t.stop(); return; }
          stream = s; video.srcObject = s;
          frame.replaceChildren(video);
          take.disabled = false; take.textContent = 'Take photo';
        })
        .catch(() => { frame.textContent = 'Camera not available.\nYou can save without a photo.'; });
    }
    take.onclick = () => {
      if (photo || !stream) { photo = null; startCamera(); return; }   // "Retake" / "Use the camera"
      if (!video.videoWidth) return;
      // a 320x240 JPEG, mirrored like the preview (people expect a selfie)
      const c = document.createElement('canvas'); c.width = 320; c.height = 240;
      const x = c.getContext('2d');
      const vw = video.videoWidth, vh = video.videoHeight, k = Math.max(320 / vw, 240 / vh);
      x.translate(320, 0); x.scale(-1, 1);
      x.drawImage(video, (320 - vw * k) / 2, (240 - vh * k) / 2, vw * k, vh * k);
      photo = c.toDataURL('image/jpeg', 0.85);
      stopCamera();
      const img = el('img'); img.src = photo; img.alt = 'Your photo';
      frame.replaceChildren(img);
      take.textContent = 'Retake';
    };
    none.onclick = () => {
      photo = null; stopCamera();
      frame.textContent = 'No photo';
      take.disabled = false; take.textContent = 'Use the camera';
      input.focus();
    };
    input.oninput = () => { save.disabled = !input.value.trim(); };
    input.onkeydown = (e) => { if (e.key === 'Enter' && !save.disabled) save.click(); };
    save.onclick = async () => {
      save.disabled = true; err.hidden = true;
      try {
        const r = await fetch(API, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: input.value.trim(), score: result.points, photo }),
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok || !data.ok) throw new Error(data.error || `HTTP ${r.status}`);
        stopCamera();
        showBoard(data.rows, data.index);
      } catch (e) {
        err.textContent = 'Could not save to the leaderboard.\nStart the game with:  python3 race-real/server.py\n(' + e.message + ')';
        err.hidden = false; save.disabled = false;
      }
    };
    startCamera();
  }

  // ---------- step 2: the board ----------
  function showBoard(rows, myIndex) {
    const order = rows.map((r, i) => ({ ...r, i })).sort((a, b) => b.score - a.score || a.i - b.i);
    const myRank = order.findIndex((r) => r.i === myIndex);
    const card = el('div', 'lb-card');
    card.appendChild(el('h2', null, 'Leaderboard'));
    card.appendChild(el('p', 'lb-sub', myRank >= 0 ? `You are number ${myRank + 1} of ${order.length}.` : `${order.length} rowers so far.`));
    const list = el('ol', 'lb-list');
    const add = (r, rank) => {
      const li = el('li', r.i === myIndex ? 'me' : null);
      li.appendChild(el('span', 'lb-rank', String(rank + 1)));
      if (r.photo) {
        const img = el('img', 'lb-face'); img.src = '../' + r.photo; img.alt = '';
        li.appendChild(img);
      } else {
        li.appendChild(el('span', 'lb-face', (r.name.trim()[0] || '?').toUpperCase()));
      }
      li.appendChild(el('span', 'lb-name', r.name));
      li.appendChild(el('span', 'lb-pts', String(r.score)));
      list.appendChild(li);
    };
    order.slice(0, SHOW_TOP).forEach((r, k) => add(r, k));
    if (myRank >= SHOW_TOP) { list.appendChild(el('li', 'lb-gap', '…')); add(order[myRank], myRank); }
    card.appendChild(list);
    const row = el('div', 'lb-row');
    const again = el('button', 'lb-main', 'Row again');
    again.onclick = () => { close(); onRowAgain(); };
    row.append(again);
    card.appendChild(row);
    mount(card);
    again.focus();
  }

  return {
    open(res) { result = res; showForm(); },
    close,
    get isOpen() { return !!root; },
  };
}
