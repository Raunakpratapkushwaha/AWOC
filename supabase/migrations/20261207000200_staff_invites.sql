-- Staff invites: add a GitHub username here before the person has signed in.
-- On their first sign-in (and on later ones, if the invite changes) they get the role automatically.
create table public.staff_invites (
  login    text primary key check (login = lower(login)),   -- GitHub username, lower case
  role     public.staff_role not null default 'mentor',
  name     text,
  assigned text[] not null default '{}'
);
alter table public.staff_invites enable row level security;   -- no policies: never readable from the browser
grant all on public.staff_invites to service_role;

create or replace function public.apply_staff_invite() returns trigger
language plpgsql security definer set search_path = public as $$
declare inv public.staff_invites;
begin
  select * into inv from public.staff_invites where login = lower(new.raw_user_meta_data ->> 'user_name');
  if found then
    insert into public.staff (user_id, role, name, assigned) values (new.id, inv.role, inv.name, inv.assigned)
    on conflict (user_id) do update set role = excluded.role, name = coalesce(excluded.name, staff.name), assigned = excluded.assigned;
  end if;
  return new;
end $$;
revoke execute on function public.apply_staff_invite() from public, anon, authenticated;

create trigger apply_staff_invite after insert or update of raw_user_meta_data on auth.users
  for each row execute function public.apply_staff_invite();
