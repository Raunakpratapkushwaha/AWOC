-- AWoC 2027 tracking system: tables, row-level security, scoring and the mentor/organiser actions.
-- Every point passes a mentor; only published totals are public.

create type public.track as enum ('A', 'B');
create type public.stage as enum ('awaiting_review', 'awaiting_second', 'approved', 'rejected', 'bad_faith');
create type public.outcome as enum ('approve', 'approve_hand_applied', 'reject', 'bad_faith', 'reopen');
create type public.staff_role as enum ('mentor', 'lead', 'organiser');

-- ---------- accounts ----------
create table public.unstop_registrations (
  unstop_id   text primary key,
  email       text not null,                      -- stored lower-case
  name        text,
  college     text,
  raw         jsonb,
  imported_at timestamptz not null default now()
);
create index unstop_registrations_email on public.unstop_registrations (email);

create table public.participants (
  user_id        uuid primary key references auth.users on delete cascade,
  github_id      bigint not null unique,          -- the numeric id; usernames can change mid-event
  github_login   text not null,
  gitlab_id      bigint unique,
  gitlab_login   text,
  discord_id     text unique,
  discord_synced boolean not null default false,
  unstop_id      text unique references public.unstop_registrations,
  email          text,
  emails         text[] not null default '{}',    -- verified emails, lower-case
  tracks         public.track[] not null default '{}',
  name           text,
  avatar_url     text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- a second account trying to claim a registration lands here for an organiser
create table public.link_conflicts (
  id          bigserial primary key,
  user_id     uuid not null references public.participants on delete cascade,
  unstop_id   text not null,
  held_by     uuid references public.participants on delete set null,
  reason      text not null,
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users,
  resolution  text
);

-- mentor and organiser roles are set by hand in the database, never from the website
create table public.staff (
  user_id  uuid primary key references auth.users on delete cascade,
  role     public.staff_role not null default 'mentor',
  name     text,
  assigned text[] not null default '{}'           -- org slugs or owner/repo this mentor reviews
);

-- ---------- what counts ----------
create table public.orgs (
  slug          text primary key,
  name          text not null,
  years         int[] not null,
  github_owners text[] not null default '{}',     -- lower-case
  gitlab_owners text[] not null default '{}',     -- lower-case top-level groups on gitlab.com
  source_code   text,
  needs_review  boolean not null default false    -- code lives elsewhere; the coordinator adds owners
);
create index orgs_github on public.orgs using gin (github_owners);
create index orgs_gitlab on public.orgs using gin (gitlab_owners);

-- Track A repos: filled in automatically when the GitHub App is installed on a repo
create table public.tracked_repos (
  full_name       text primary key,               -- lower-case owner/repo
  repo_id         bigint unique,
  installation_id bigint not null,
  kind            text not null default 'club' check (kind in ('club', 'sponsor')),
  sponsor         text,
  active          boolean not null default true
);

create table public.issue_claims (
  id           bigserial primary key,
  repo         text not null,
  issue_number int not null,
  github_id    bigint not null,
  github_login text not null,
  claimed_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '48 hours',
  pr_url       text,
  released_at  timestamptz
);
create unique index issue_claims_one_active on public.issue_claims (repo, issue_number) where released_at is null;

-- ---------- contributions and review ----------
create table public.contributions (
  id              bigserial primary key,
  track           public.track not null,
  user_id         uuid not null references public.participants on delete cascade,
  provider        text not null check (provider in ('github', 'gitlab')),
  author_id       bigint not null,
  url             text not null unique,
  repo            text not null,                  -- lower-case owner/repo (GitLab: full path)
  org_slug        text references public.orgs,
  title           text,
  opened_at       timestamptz not null,
  merged_at       timestamptz,                    -- for a hand-applied change: when it was closed
  hand_applied    boolean not null default false,
  proof_url       text,
  stars           int,
  org_level       smallint check (org_level between 1 and 3),
  lines_changed   int,
  files_changed   int,
  diff_sig        text,
  issue_url       text,
  issue_label     text check (issue_label in ('easy', 'hard')),
  suggested_level smallint check (suggested_level between 1 and 3),
  suggested_points int,
  flags           text[] not null default '{}',
  source          text not null check (source in ('webhook', 'sweep', 'submitted')),
  stage           public.stage not null default 'awaiting_review',
  level           smallint check (level between 1 and 3),  -- Track A: 1 easy, 2 hard
  points          int,
  created_at      timestamptz not null default now(),
  decided_at      timestamptz,
  published_at    timestamptz
);
create index contributions_user on public.contributions (user_id);
create index contributions_stage on public.contributions (stage);

create table public.decisions (
  id              bigserial primary key,
  contribution_id bigint not null references public.contributions on delete cascade,
  mentor_id       uuid not null references auth.users,
  outcome         public.outcome not null,
  level           smallint,
  points          int,
  note            text,
  created_at      timestamptz not null default now()
);
create index decisions_contribution on public.decisions (contribution_id);

create table public.leaderboard (
  track        public.track not null,
  user_id      uuid not null references public.participants on delete cascade,
  login        text not null,
  name         text,
  avatar_url   text,
  points       int not null,
  approved     int not null,
  rank         int not null,
  published_at timestamptz not null,
  primary key (track, user_id)
);

create table public.publishes (
  id           bigserial primary key,
  published_by uuid references auth.users,
  published_at timestamptz not null default now(),
  rows         int not null
);

create table public.disputes (
  id              bigserial primary key,
  user_id         uuid not null default auth.uid() references public.participants on delete cascade,
  contribution_id bigint references public.contributions on delete set null,
  message         text not null check (length(message) between 10 and 4000),
  evidence        text,
  status          text not null default 'open' check (status in ('open', 'upheld', 'declined')),
  resolution      text,
  resolved_by     uuid references auth.users,
  resolved_at     timestamptz,
  created_at      timestamptz not null default now()
);

-- reminders from the daily sweep, e.g. an eligible Track B PR not yet submitted
create table public.notices (
  id         bigserial primary key,
  user_id    uuid not null references public.participants on delete cascade,
  kind       text not null,
  url        text not null,
  message    text not null,
  dismissed  boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, kind, url)
);

create table public.sweep_state (
  id          int primary key default 1 check (id = 1),
  cursor_user uuid,
  last_run    timestamptz
);
insert into public.sweep_state default values;

-- ---------- helpers ----------
create function public.is_staff() returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from staff where user_id = auth.uid()) $$;

create function public.my_staff_role() returns public.staff_role
language sql stable security definer set search_path = public as
$$ select role from staff where user_id = auth.uid() $$;

-- the scoring table from the rulebook (mirrored in supabase/functions/_shared/rules.ts)
create function public.points_for(t public.track, org_level int, lvl int) returns int
language sql immutable as $$
  select case when t = 'A' then (array[4, 8])[lvl]
              else (array[[5, 10, 18], [8, 15, 25], [12, 22, 35]])[org_level][lvl] end
$$;

-- ---------- row-level security ----------
alter table public.unstop_registrations enable row level security;
alter table public.participants enable row level security;
alter table public.link_conflicts enable row level security;
alter table public.staff enable row level security;
alter table public.orgs enable row level security;
alter table public.tracked_repos enable row level security;
alter table public.issue_claims enable row level security;
alter table public.contributions enable row level security;
alter table public.decisions enable row level security;
alter table public.leaderboard enable row level security;
alter table public.publishes enable row level security;
alter table public.disputes enable row level security;
alter table public.notices enable row level security;
alter table public.sweep_state enable row level security;

-- public reads: the leaderboard, when it was published, and the lists of what counts
create policy "public read" on public.leaderboard for select using (true);
create policy "public read" on public.publishes for select using (true);
create policy "public read" on public.orgs for select using (true);
create policy "public read" on public.tracked_repos for select using (true);

-- participants see only their own rows; staff see everything they review
create policy "own or staff" on public.participants for select using (user_id = auth.uid() or public.is_staff());
create policy "own or staff" on public.contributions for select using (user_id = auth.uid() or public.is_staff());
create policy "own or staff" on public.decisions for select using (
  public.is_staff() or exists (select 1 from public.contributions c where c.id = contribution_id and c.user_id = auth.uid()));
create policy "own or staff" on public.link_conflicts for select using (user_id = auth.uid() or public.is_staff());
create policy "own or staff" on public.disputes for select using (user_id = auth.uid() or public.is_staff());
create policy "staff" on public.staff for select using (user_id = auth.uid() or public.is_staff());
create policy "staff" on public.unstop_registrations for select using (public.is_staff());
create policy "staff" on public.issue_claims for select using (public.is_staff());

-- a participant may raise a dispute about their own work until 7 Mar 2027 23:59 IST
create policy "raise own" on public.disputes for insert with check (
  user_id = auth.uid() and now() <= '2027-03-07 23:59:59+05:30'
  and (contribution_id is null or exists (select 1 from public.contributions c where c.id = contribution_id and c.user_id = auth.uid())));
create policy "staff resolve" on public.disputes for update using (public.is_staff());

create policy "own" on public.notices for select using (user_id = auth.uid());
create policy "dismiss own" on public.notices for update using (user_id = auth.uid());

-- ---------- actions ----------
-- tracks a participant plans to do (drives their Discord channels)
create function public.set_tracks(t public.track[]) returns void
language sql security definer set search_path = public as $$
  update participants
     set tracks = (select coalesce(array_agg(distinct x order by x), '{}') from unnest(t) x),
         discord_synced = false, updated_at = now()
   where user_id = auth.uid()
$$;

-- one mentor decision; Track B L3 approvals need a second, different mentor
create function public.decide(cid bigint, o public.outcome, lvl int default null, note text default null)
returns public.contributions
language plpgsql security definer set search_path = public as $$
declare
  c contributions;
  pts int;
  first_by uuid;
begin
  if not is_staff() then raise exception 'Only mentors and organisers can review'; end if;
  select * into c from contributions where id = cid for update;
  if not found then raise exception 'No such contribution'; end if;
  if c.stage not in ('awaiting_review', 'awaiting_second') then raise exception 'This contribution is already decided'; end if;
  note := nullif(trim(note), '');
  if o in ('reject', 'bad_faith') and note is null then raise exception 'Write a reason the participant can see'; end if;
  if o = 'approve_hand_applied' and coalesce(c.proof_url, '') = '' then
    raise exception 'A hand-applied approval needs proof that the change landed';
  end if;

  if o in ('approve', 'approve_hand_applied') then
    lvl := coalesce(lvl, c.level, c.suggested_level);
    if lvl is null or lvl < 1 or lvl > (case when c.track = 'A' then 2 else 3 end) then raise exception 'Choose a level'; end if;
    if c.track = 'B' and c.org_level is null then raise exception 'The org level is missing'; end if;
    pts := points_for(c.track, c.org_level, lvl);
    if c.track = 'B' and lvl = 3 then
      if c.stage = 'awaiting_review' then
        insert into decisions (contribution_id, mentor_id, outcome, level, points, note)
        values (cid, auth.uid(), o, lvl, pts, coalesce(note, 'First approval at L3; waiting for a second mentor'));
        update contributions set stage = 'awaiting_second', level = lvl where id = cid returning * into c;
        return c;
      end if;
      select mentor_id into first_by from decisions where contribution_id = cid order by created_at desc limit 1;
      if first_by = auth.uid() then raise exception 'A different mentor must give the second approval'; end if;
    end if;
    update contributions set stage = 'approved', level = lvl, points = pts, decided_at = now() where id = cid returning * into c;
  elsif o = 'reject' then
    pts := 0;
    update contributions set stage = 'rejected', points = 0, decided_at = now() where id = cid returning * into c;
  else
    pts := -5;
    update contributions set stage = 'bad_faith', points = -5, decided_at = now() where id = cid returning * into c;
  end if;

  insert into decisions (contribution_id, mentor_id, outcome, level, points, note) values (cid, auth.uid(), o, lvl, pts, note);
  return c;
end $$;

-- after an upheld dispute: send a decided contribution back to the review queue (logged)
create function public.reopen(cid bigint, note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_staff_role() not in ('lead', 'organiser') then raise exception 'Only a mentor lead or organiser can reopen a decision'; end if;
  if nullif(trim(note), '') is null then raise exception 'Say why it is being reopened'; end if;
  update contributions set stage = 'awaiting_review', level = null, points = null, decided_at = null, published_at = null
   where id = cid and stage in ('approved', 'rejected', 'bad_faith');
  if not found then raise exception 'Only a decided contribution can be reopened'; end if;
  insert into decisions (contribution_id, mentor_id, outcome, note) values (cid, auth.uid(), 'reopen', trim(note));
end $$;

-- settle a blocked Unstop link: give the registration to this account, or dismiss
create function public.resolve_conflict(conflict_id bigint, give boolean) returns void
language plpgsql security definer set search_path = public as $$
declare k link_conflicts;
begin
  if my_staff_role() not in ('lead', 'organiser') then raise exception 'Only a mentor lead or organiser can settle links'; end if;
  select * into k from link_conflicts where id = conflict_id and resolved_at is null for update;
  if not found then raise exception 'Already settled'; end if;
  if give then
    update participants set unstop_id = null, updated_at = now() where unstop_id = k.unstop_id;
    update participants set unstop_id = k.unstop_id, updated_at = now() where user_id = k.user_id;
  end if;
  update link_conflicts set resolved_at = now(), resolved_by = auth.uid(), resolution = case when give then 'linked' else 'dismissed' end
   where id = conflict_id;
end $$;

-- warning flags for mentors: many PRs to one repo in a day, and diffs that match another participant's
create function public.refresh_flags() returns void
language sql security definer set search_path = public as $$
  with busy as (
    select user_id, repo, (merged_at at time zone 'Asia/Kolkata')::date as d
      from contributions where merged_at is not null
     group by 1, 2, 3 having count(*) >= 3)
  update contributions c set flags = array_append(c.flags, 'many_prs_one_repo_day')
    from busy b
   where c.user_id = b.user_id and c.repo = b.repo and (c.merged_at at time zone 'Asia/Kolkata')::date = b.d
     and c.stage in ('awaiting_review', 'awaiting_second') and not ('many_prs_one_repo_day' = any (c.flags));
  update contributions c set flags = array_append(c.flags, 'similar_diff')
   where c.diff_sig is not null and c.stage in ('awaiting_review', 'awaiting_second') and not ('similar_diff' = any (c.flags))
     and exists (select 1 from contributions o where o.diff_sig = c.diff_sig and o.user_id <> c.user_id);
$$;

-- link anyone still waiting whose verified email now appears in the Unstop import
create function public.rematch_unstop() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; p record; reg text;
begin
  for p in select user_id, emails from participants where unstop_id is null loop
    select r.unstop_id into reg from unstop_registrations r
     where r.email = any (p.emails) and not exists (select 1 from participants q where q.unstop_id = r.unstop_id) limit 1;
    if reg is not null then
      update participants set unstop_id = reg, updated_at = now() where user_id = p.user_id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- publish: everything decided becomes visible, and the public totals are rebuilt.
-- Only registered (Unstop-linked) participants appear, per track.
create function public.publish_leaderboard(by_user uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int; t timestamptz := now();
begin
  if not exists (select 1 from staff where user_id = by_user and role in ('lead', 'organiser')) then
    raise exception 'Only a mentor lead or organiser can publish';
  end if;
  update contributions set published_at = t where published_at is null and stage in ('approved', 'rejected', 'bad_faith');
  delete from leaderboard where true;
  insert into leaderboard (track, user_id, login, name, avatar_url, points, approved, rank, published_at)
  select track, user_id, github_login, name, avatar_url, pts, approved, rank() over (partition by track order by pts desc), t
    from (select c.track, p.user_id, p.github_login, p.name, p.avatar_url, sum(c.points) as pts,
                 count(*) filter (where c.stage = 'approved') as approved
            from contributions c join participants p using (user_id)
           where c.published_at is not null and c.stage in ('approved', 'bad_faith') and p.unstop_id is not null
           group by c.track, p.user_id) s;
  get diagnostics n = row_count;
  insert into publishes (published_by, published_at, rows) values (by_user, t, n);
  return n;
end $$;

-- who may call what: participants and staff from the browser; the rest only from server functions
revoke execute on function public.decide(bigint, public.outcome, int, text) from public, anon;
revoke execute on function public.set_tracks(public.track[]) from public, anon;
revoke execute on function public.resolve_conflict(bigint, boolean) from public, anon;
revoke execute on function public.reopen(bigint, text) from public, anon;
revoke execute on function public.refresh_flags() from public, anon, authenticated;
revoke execute on function public.rematch_unstop() from public, anon, authenticated;
revoke execute on function public.publish_leaderboard(uuid) from public, anon, authenticated;
grant execute on function public.decide(bigint, public.outcome, int, text) to authenticated;
grant execute on function public.set_tracks(public.track[]) to authenticated;
grant execute on function public.resolve_conflict(bigint, boolean) to authenticated;
grant execute on function public.reopen(bigint, text) to authenticated;
grant execute on function public.refresh_flags() to service_role;
grant execute on function public.rematch_unstop() to service_role;
grant execute on function public.publish_leaderboard(uuid) to service_role;
