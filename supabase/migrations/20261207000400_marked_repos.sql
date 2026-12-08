-- Marked repos list and per-participant matched repo / marked PR tracking.

create table if not exists public.marked_repos (
  full_name  text primary key check (full_name = lower(full_name)),
  label      text,
  active     boolean not null default true,
  added_by   uuid references auth.users,
  created_at timestamptz not null default now()
);

alter table public.marked_repos enable row level security;
create policy "public read" on public.marked_repos for select using (true);
create policy "staff manage" on public.marked_repos for all
  using (public.is_staff())
  with check (public.is_staff());

grant all on public.marked_repos to service_role;
grant select on public.marked_repos to anon, authenticated;
grant insert, update, delete on public.marked_repos to authenticated;

alter table public.participant_github_stats
  add column if not exists matched_repos_count int not null default 0,
  add column if not exists matched_repos text[] not null default '{}';

alter table public.participant_public_repos
  add column if not exists forked_from text,
  add column if not exists is_marked boolean not null default false;

alter table public.participant_github_prs
  add column if not exists is_marked boolean not null default false;

create or replace view public.github_leaderboard
with (security_invoker = true) as
select
  s.user_id,
  s.github_id,
  s.github_login as login,
  s.name,
  s.avatar_url,
  s.public_repos_count,
  s.matched_repos_count,
  s.matched_repos,
  s.prs_raised_count,
  s.prs_merged_count,
  s.last_synced_at,
  rank() over (
    order by
      s.prs_merged_count desc,
      s.prs_raised_count desc,
      s.matched_repos_count desc,
      s.public_repos_count desc,
      s.last_synced_at asc
  )::int as rank
from public.participant_github_stats s;

grant select on public.github_leaderboard to anon, authenticated;
