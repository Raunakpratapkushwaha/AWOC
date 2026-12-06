-- PLACEHOLDER: mentors and organisers. Roles are set here by hand, never from the website (rulebook Part 1, Security).
-- Each person first signs in once at /login with GitHub; then run this in the Supabase SQL editor with real usernames.
-- role: 'mentor' reviews; 'lead' also publishes the leaderboard and settles Unstop links; 'organiser' can do everything.
-- assigned: the org slugs (from /orgs) or owner/repo names this mentor reviews, so the same person judges similar PRs.
insert into public.staff (user_id, role, name, assigned)
select u.id, v.role::public.staff_role, v.name, v.assigned
  from (values
    ('shreemsri',                         'organiser', 'Shreem',              '{}'::text[]),
    ('MENTOR-COORDINATOR-GITHUB-USERNAME','lead',      'Mentor coordinator',  '{}'::text[]),
    ('MENTOR-1-GITHUB-USERNAME',          'mentor',    'Mentor 1',            '{"python-software-foundation"}'::text[])
  ) as v (login, role, name, assigned)
  join auth.identities i on i.provider = 'github' and lower(i.identity_data ->> 'user_name') = lower(v.login)
  join auth.users u on u.id = i.user_id
on conflict (user_id) do update set role = excluded.role, name = excluded.name, assigned = excluded.assigned;
