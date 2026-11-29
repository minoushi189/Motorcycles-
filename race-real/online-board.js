// The shared online leaderboard: Supabase's REST API (PostgREST) with plain fetch, no SDK.
// Table and permissions: race-real/leaderboard.sql. Project URL and key: race-real/leaderboard-config.js.
// Names and scores only (no photos: those stay on the demo laptop). Only used between races, never in the frame loop.
import { ONLINE_BOARD } from './leaderboard-config.js';

const TIMEOUT_MS = 6000;

// null when not configured: the leaderboard then uses only race-real/server.py on the laptop.
export const onlineBoard = ONLINE_BOARD.url && ONLINE_BOARD.key ? createOnlineBoard(ONLINE_BOARD) : null;

function createOnlineBoard({ url, key }) {
  const table = `${url.replace(/\/+$/, '')}/rest/v1/leaderboard`;
  // Publishable keys ('sb_publishable_...') go in the apikey header only: as a Bearer token they're rejected as an
  // invalid JWT. The legacy anon key is a JWT ('eyJ...') and is also sent as the Bearer token.
  const auth = key.startsWith('eyJ') ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key };

  async function call(path, init = {}) {
    const r = await fetch(table + path, { ...init, headers: { ...auth, ...init.headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) {
      const body = await r.json().catch(() => ({}));
      throw new Error(body.message || `HTTP ${r.status}`);
    }
    return r;
  }
  // number of rows matching a filter, from the Content-Range header ("*/42")
  async function count(filter) {
    const r = await call(`?select=id${filter ? '&' + filter : ''}`, { method: 'HEAD', headers: { Prefer: 'count=exact' } });
    const n = Number((r.headers.get('Content-Range') || '').split('/')[1]);
    if (!Number.isFinite(n)) throw new Error('no row count in the reply');
    return n;
  }

  return {
    // Adds the entry, then returns the board around it: { rows: [{rank, name, score, me}], total, myRank }
    async add(name, score, showTop) {
      const r = await call('?select=id,name,score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({ name, score }),
      });
      const [mine] = await r.json();
      const [top, better, tiedEarlier, total] = await Promise.all([
        call(`?select=id,name,score&order=score.desc,id.asc&limit=${showTop}`).then((res) => res.json()),
        count(`score=gt.${mine.score}`),
        count(`score=eq.${mine.score}&id=lt.${mine.id}`),
        count(''),
      ]);
      const myRank = better + tiedEarlier + 1;              // ties: the earlier entry ranks higher
      const rows = top.map((row, k) => ({ rank: k + 1, name: row.name, score: row.score, me: row.id === mine.id }));
      if (myRank > showTop) rows.push({ gap: true }, { rank: myRank, name: mine.name, score: mine.score, me: true });
      return { rows, total, myRank };
    },
  };
}
