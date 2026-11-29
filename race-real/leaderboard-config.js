// Shared online leaderboard (Supabase). Fill both in to switch it on; leave them empty to use only the laptop board.
// Supabase dashboard → Project Settings → API (or "Connect"):
//   url: the Project URL, e.g. 'https://abcdefghijklmnop.supabase.co'
//   key: the publishable key ('sb_publishable_...'), or the legacy 'anon' public key ('eyJ...').
// Both are meant to be public (they're in every visitor's browser anyway): race-real/leaderboard.sql limits what
// they can do to reading the board and adding a name + score. Never put the secret / service_role key here.
export const ONLINE_BOARD = {
  url: '',
  key: '',
};
