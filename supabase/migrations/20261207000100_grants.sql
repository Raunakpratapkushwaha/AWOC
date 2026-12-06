-- Table access for Supabase's API roles. New Supabase projects no longer grant these by default,
-- so each role gets only what the site uses; row-level security still decides which rows.

-- server functions (service role) do all the writing
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- anyone: the published leaderboard, the eligible orgs and the tracked repos
grant select on public.leaderboard, public.publishes, public.orgs, public.tracked_repos to anon;

-- signed-in users read through the row-level policies (own rows, or everything for staff)
grant select on all tables in schema public to authenticated;

-- participants raise disputes and dismiss reminders; staff resolve disputes
grant insert (contribution_id, message, evidence) on public.disputes to authenticated;
grant usage on sequence public.disputes_id_seq to authenticated;
grant update (dismissed) on public.notices to authenticated;
grant update (status, resolution, resolved_by, resolved_at) on public.disputes to authenticated;
