// After the race: type a name, save to the leaderboard, see the board.
// Two boards:
//  - online (race-real/online-board.js, Supabase), shared by everyone, when shared/supabase-config.js is filled
//    in: names + scores only, so there's no photo step.
//  - laptop (race-real/server.py): leaderboard/leaderboard.csv + leaderboard/photos/*.jpg on this computer, both
//    git-ignored, with an optional webcam photo. Used when the online board isn't set up, or as the fallback when it
//    can't be reached (no internet at the venue), so the demo never loses a score.
// This is plain DOM over the canvas, only open between races, so nothing here touches the frame loop.
import { onlineBoard } from './online-board.js';

const API = '../api/leaderboard';
const SHOW_TOP = 10;

const CSS = `
.lb-back{position:fixed;inset:0;background:rgba(5,8,10,.62);display:flex;align-items:center;justify-content:center;
  font-family:Georgia,"Times New Roman",serif;color:#141414;z-index:10}
.lb-card{background:#f5f1e6;padding:16px 26px 22px;width:min(560px,92vw);max-height:92vh;overflow:auto;
  box-shadow:6px 7px 0 rgba(0,0,0,.3);position:relative;box-sizing:border-box}
.lb-card::before{content:"";display:block;height:34px;margin:0 30px 10px;padding-bottom:10px;border-bottom:3px double #141414;
  background:url(../assets/brand/varsity.png) center top/auto 34px no-repeat}
.lb-card h2{margin:0 0 4px;font:900 30px Georgia,"Times New Roman",serif}
.lb-sub{color:#5f5a50;margin:0 0 16px;font-size:16px;font-style:italic}
.lb-sub b{color:#b8336f;font-style:normal}
.lb-cam{display:flex;gap:16px;align-items:flex-start;margin-bottom:16px}
.lb-frame{width:240px;height:180px;background:#ece6d6;border:1px solid #141414;overflow:hidden;display:flex;
  align-items:center;justify-content:center;color:#5f5a50;font-size:14px;font-style:italic;text-align:center;flex:none}
.lb-frame video,.lb-frame img{width:100%;height:100%;object-fit:cover}
.lb-frame video{transform:scaleX(-1)}
.lb-col{display:flex;flex-direction:column;gap:8px;flex:1}
.lb-card button{font:700 13px "Helvetica Neue",Arial,sans-serif;letter-spacing:.1em;text-transform:uppercase;
  border:2px solid #141414;padding:10px 14px;cursor:pointer;background:#f5f1e6;color:#141414}
.lb-card button:hover{background:#fffdf6}
.lb-card button.lb-main{background:#141414;color:#f5f1e6}
.lb-card button.lb-main:hover{background:#f5f1e6;color:#141414}
.lb-card button:disabled{opacity:.4;cursor:default}
.lb-card label{font:700 11px "Helvetica Neue",Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#5f5a50}
.lb-card input{font:18px Georgia,"Times New Roman",serif;width:100%;box-sizing:border-box;padding:9px 10px;
  border:0;border-bottom:2px solid #141414;background:#fffdf6;color:#141414;margin:6px 0 14px;outline:none}
.lb-row{display:flex;gap:10px;justify-content:flex-end}
.lb-err{color:#a3271c;font-size:14px;margin:0 0 12px;white-space:pre-line}
.lb-x{position:absolute;top:8px;right:10px;background:none!important;border:0!important;color:#5f5a50!important;font-size:22px!important;
  padding:4px 8px!important;letter-spacing:0!important}
.lb-list{list-style:none;margin:0 0 16px;padding:0;border-top:1px solid #141414}
.lb-list li{display:flex;align-items:center;gap:12px;padding:7px 6px;border-bottom:1px solid #c9c1ad}
.lb-list li.me{background:rgba(184,51,111,.1);box-shadow:inset 3px 0 0 #b8336f}
.lb-rank{width:28px;text-align:right;font:700 14px "Helvetica Neue",Arial,sans-serif;color:#5f5a50}
.lb-face{width:44px;height:44px;border-radius:50%;object-fit:cover;background:#ece6d6;display:flex;
  align-items:center;justify-content:center;font-weight:700;color:#5f5a50;flex:none}
.lb-name{flex:1;font-size:17px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lb-pts{font:900 19px Georgia,"Times New Roman",serif;color:#b8336f}
.lb-gap{color:#5f5a50;padding-left:50px;border-bottom:0!important}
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
    sub.append('You scored ', el('b', null, `${result.points} points`),
      onlineBoard ? '. Your name goes on the public online leaderboard.' : '. A photo is optional.');
    card.appendChild(sub);

    const cam = el('div', 'lb-cam');
    const frame = el('div', 'lb-frame', 'Starting the camera…');
    const col = el('div', 'lb-col');
    const take = el('button', 'lb-main', 'Take photo');
    const none = el('button', null, 'No photo');
    col.append(take, none);
    cam.append(frame, col);
    if (!onlineBoard) card.appendChild(cam);             // photos only go on the laptop board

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
      save.textContent = 'Saving…';
      const name = input.value.trim().replace(/[\x00-\x1f\x7f]/g, '').slice(0, 30);
      let onlineError = null;
      if (onlineBoard) {
        try {
          const view = await onlineBoard.add(name, result.points, SHOW_TOP);
          stopCamera();
          showBoard({ ...view, where: 'online' });
          return;
        } catch (e) {
          onlineError = e.message;                     // no internet, or the project is paused: try the laptop
        }
      }
      try {
        const r = await fetch(API, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, score: result.points, photo }),
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok || !data.ok) throw new Error(data.error || `HTTP ${r.status}`);
        stopCamera();
        showBoard({ ...localView(data.rows, data.index), where: onlineError ? 'laptop-fallback' : 'laptop' });
      } catch (e) {
        err.textContent = onlineError
          ? `Could not reach the online leaderboard (${onlineError}). Check the internet connection and try again.`
          : 'Could not save to the leaderboard.\nStart the game with:  python3 race-real/server.py\n(' + e.message + ')';
        err.hidden = false; save.disabled = false; save.textContent = 'Save';
      }
    };
    if (!onlineBoard) startCamera();
  }

  // The laptop board's reply (every entry, in file order) as the same view the online board gives.
  function localView(entries, myIndex) {
    const order = entries.map((r, i) => ({ ...r, i })).sort((a, b) => b.score - a.score || a.i - b.i);
    const myRank = order.findIndex((r) => r.i === myIndex) + 1;
    const rows = order.slice(0, SHOW_TOP).map((r, k) => ({ rank: k + 1, name: r.name, score: r.score, photo: r.photo, me: r.i === myIndex }));
    if (myRank > SHOW_TOP) {
      const r = order[myRank - 1];
      rows.push({ gap: true }, { rank: myRank, name: r.name, score: r.score, photo: r.photo, me: true });
    }
    return { rows, total: order.length, myRank };
  }

  // ---------- step 2: the board ----------
  // view: { rows: [{rank, name, score, photo?, me} | {gap}], total, myRank, where: 'online' | 'laptop' | 'laptop-fallback' }
  function showBoard({ rows, total, myRank, where }) {
    const card = el('div', 'lb-card');
    card.appendChild(el('h2', null, where === 'online' ? 'Online leaderboard' : 'Leaderboard'));
    card.appendChild(el('p', 'lb-sub', myRank > 0 ? `You are number ${myRank} of ${total}.` : `${total} rowers so far.`));
    if (where === 'laptop-fallback') card.appendChild(el('p', 'lb-err', 'No internet: saved on this laptop\'s board instead.'));
    const list = el('ol', 'lb-list');
    const add = (r) => {
      if (r.gap) { list.appendChild(el('li', 'lb-gap', '…')); return; }
      const li = el('li', r.me ? 'me' : null);
      li.appendChild(el('span', 'lb-rank', String(r.rank)));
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
    rows.forEach(add);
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
