// The team's Supabase project (free): the online leaderboard (race-real/online-board.js) and the phone camera's
// stroke stream (shared/stream.js) both use it. Leave url/key empty to switch both off.
// Supabase dashboard → Connect (or Project Settings → API Keys):
//   url: the Project URL, e.g. 'https://abcdefghijklmnop.supabase.co'
//   key: the publishable key ('sb_publishable_...'), or the legacy 'anon' public key ('eyJ...').
// Both are meant to be public (they're in every visitor's browser anyway): race-real/leaderboard.sql limits what the
// key can do with the leaderboard table. Never put the secret / service_role key here.
export const SUPABASE = {
  url: 'https://nfhkwqpqonyxhorslpfs.supabase.co',
  key: 'sb_publishable_hwD-AQKLlpT3WHLXjUfijA_BcX9Q_bH',
};

// Where the site is published (GitHub Pages). The phone opens the tracker from here (https, so the camera is allowed),
// so the QR code on tracker/pair.html works even when the race itself runs on the laptop (http://localhost:8000).
export const SITE_URL = 'https://minoushi189.github.io/Motorcycles-/';
