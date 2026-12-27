-- Applied remotely as timereport_setup_state.
-- Replace the public SECURITY DEFINER RPC with a boolean setup flag.

drop function if exists public.needs_password_setup();

create table public.setup_state (
  singleton boolean primary key default true check (singleton),
  owner_claimed boolean not null default false
);

insert into public.setup_state (singleton, owner_claimed)
values (true, false);

alter table public.setup_state enable row level security;
alter table public.setup_state force row level security;

revoke all on table public.setup_state from public, anon, authenticated;
grant select on table public.setup_state to anon, authenticated;

create policy setup_state_select_flag
  on public.setup_state
  for select
  to anon, authenticated
  using (true);

create or replace function private.handle_new_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.app_owner) then
    raise exception 'signup_closed'
      using errcode = 'P0001';
  end if;

  insert into public.app_owner (singleton, user_id)
  values (true, new.id);

  insert into public.settings (user_id)
  values (new.id);

  update public.setup_state
  set owner_claimed = true
  where singleton = true;

  update auth.users
  set email_confirmed_at = coalesce(email_confirmed_at, now())
  where id = new.id;

  return new;
end;
$$;

revoke all on function private.handle_new_owner() from public, anon, authenticated;

comment on table public.setup_state is
  'Public boolean: true after the owner password is set. Contains no secrets or time data.';
