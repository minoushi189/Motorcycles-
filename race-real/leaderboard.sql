-- Shared online leaderboard for race-real/ (Supabase).
-- Supabase dashboard → SQL Editor → New query → paste all of this → Run. Once per project; safe to run again.
--
-- What visitors can do with the public (publishable) key: read the board and add a name + score. They can't change
-- or delete entries, or set the id/time. The database itself rejects bad entries (score 0-100, name 1-30 characters).
-- To remove an entry: Table Editor → leaderboard → delete the row.

create table if not exists public.leaderboard (
  id         bigint generated always as identity primary key,
  name       text not null check (char_length(btrim(name)) between 1 and 30 and name !~ '[[:cntrl:]]'),
  score      integer not null check (score between 0 and 100),
  created_at timestamptz not null default now()
);
create index if not exists leaderboard_rank on public.leaderboard (score desc, id);

alter table public.leaderboard enable row level security;

drop policy if exists "anyone can read" on public.leaderboard;
create policy "anyone can read" on public.leaderboard for select to anon using (true);

drop policy if exists "anyone can add a score" on public.leaderboard;
create policy "anyone can add a score" on public.leaderboard for insert to anon with check (true);

-- Tables are not exposed to the Data API automatically (Supabase, since Oct 2026): grant exactly what the site needs.
grant select on public.leaderboard to anon;
grant insert (name, score) on public.leaderboard to anon;
grant usage on sequence public.leaderboard_id_seq to anon;
