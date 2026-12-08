-- Allow mentor leads and organisers to monitor and edit participant records and GitHub activity stats.

create policy "lead or organiser update participants" on public.participants
  for update
  using (public.my_staff_role() in ('lead', 'organiser'))
  with check (public.my_staff_role() in ('lead', 'organiser'));

create policy "lead or organiser manage github stats" on public.participant_github_stats
  for all
  using (public.my_staff_role() in ('lead', 'organiser'))
  with check (public.my_staff_role() in ('lead', 'organiser'));

create policy "lead or organiser manage github repos" on public.participant_public_repos
  for all
  using (public.my_staff_role() in ('lead', 'organiser'))
  with check (public.my_staff_role() in ('lead', 'organiser'));

create policy "lead or organiser manage github prs" on public.participant_github_prs
  for all
  using (public.my_staff_role() in ('lead', 'organiser'))
  with check (public.my_staff_role() in ('lead', 'organiser'));

grant update (name, email, unstop_id, tracks, updated_at) on public.participants to authenticated;
grant insert, update, delete on public.participant_github_stats, public.participant_public_repos, public.participant_github_prs to authenticated;
grant usage, select on sequence public.participant_public_repos_id_seq, public.participant_github_prs_id_seq to authenticated;
