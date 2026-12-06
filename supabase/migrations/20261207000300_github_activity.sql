-- Live GitHub activity tracking: public repos, PRs raised & merged (1–28 Feb 2027 IST),
-- live ranking by merged PRs, and exports to Google Sheets / Excel.

create table public.participant_github_stats (
  user_id            uuid primary key references public.participants on delete cascade,
  github_id          bigint not null,
  github_login       text not null,
  name               text,
  avatar_url         text,
  public_repos_count int not null default 0,
  prs_raised_count   int not null default 0,
  prs_merged_count   int not null default 0,
  last_synced_at     timestamptz not null default now()
);
create index participant_github_stats_rank_idx
  on public.participant_github_stats (prs_merged_count desc, prs_raised_count desc, public_repos_count desc, last_synced_at asc);

create table public.participant_public_repos (
  id               bigserial primary key,
  user_id          uuid not null references public.participants on delete cascade,
  repo_id          bigint not null,
  full_name        text not null,
  name             text not null,
  description      text,
  html_url         text not null,
  language         text,
  stargazers_count int not null default 0,
  forks_count      int not null default 0,
  is_fork          boolean not null default false,
  pushed_at        timestamptz,
  updated_at       timestamptz,
  unique (user_id, repo_id)
);
create index participant_public_repos_user_idx on public.participant_public_repos (user_id);

create table public.participant_github_prs (
  id             bigserial primary key,
  user_id        uuid not null references public.participants on delete cascade,
  pr_url         text not null,
  repo_full_name text not null,
  pr_number      int not null,
  title          text,
  state          text not null check (state in ('open', 'closed', 'merged')),
  is_merged      boolean not null default false,
  created_at_gh  timestamptz not null,
  closed_at_gh   timestamptz,
  merged_at_gh   timestamptz,
  unique (user_id, pr_url)
);
create index participant_github_prs_user_idx on public.participant_github_prs (user_id);

-- Public live leaderboard ranked strictly by merged PRs (tie-broken by raised PRs, public repos, earliest sync)
create or replace view public.github_leaderboard
with (security_invoker = true) as
select
  s.user_id,
  s.github_id,
  s.github_login as login,
  s.name,
  s.avatar_url,
  s.public_repos_count,
  s.prs_raised_count,
  s.prs_merged_count,
  s.last_synced_at,
  rank() over (
    order by s.prs_merged_count desc, s.prs_raised_count desc, s.public_repos_count desc, s.last_synced_at asc
  )::int as rank
from public.participant_github_stats s;

-- RLS
alter table public.participant_github_stats enable row level security;
alter table public.participant_public_repos enable row level security;
alter table public.participant_github_prs enable row level security;

create policy "public read" on public.participant_github_stats for select using (true);
create policy "own or staff" on public.participant_public_repos for select using (user_id = auth.uid() or public.is_staff());
create policy "own or staff" on public.participant_github_prs for select using (user_id = auth.uid() or public.is_staff());

-- Grants
grant all on public.participant_github_stats, public.participant_public_repos, public.participant_github_prs to service_role;
grant all on sequence public.participant_public_repos_id_seq, public.participant_github_prs_id_seq to service_role;
grant select on public.participant_github_stats, public.github_leaderboard to anon, authenticated;
grant select on public.participant_public_repos, public.participant_github_prs to authenticated;
