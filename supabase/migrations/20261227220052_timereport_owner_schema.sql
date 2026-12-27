-- Applied remotely as timereport_owner_schema.
-- TimeReport: owner-only time tracking schema

create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon, authenticated;

create table public.app_owner (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users (id) on delete restrict,
  claimed_at timestamptz not null default now()
);

create table public.settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  weekly_hours numeric(5,2) not null default 40 check (weekly_hours > 0 and weekly_hours <= 80),
  weekday_hours numeric(4,2) not null default 8 check (weekday_hours > 0 and weekday_hours <= 24),
  lunch_default_minutes integer not null default 45 check (lunch_default_minutes >= 0 and lunch_default_minutes <= 240),
  tracking_start_date date not null default date '2026-12-27',
  timezone text not null default 'Europe/Stockholm' check (timezone = 'Europe/Stockholm'),
  updated_at timestamptz not null default now()
);

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  work_date date not null,
  clock_in timestamptz,
  clock_out timestamptz,
  lunch_minutes integer not null default 45 check (lunch_minutes >= 0 and lunch_minutes <= 240),
  lunch_overridden boolean not null default false,
  notes text,
  auto_clocked_out boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, work_date),
  check (clock_out is null or clock_in is not null),
  check (clock_out is null or clock_out >= clock_in)
);

create index time_entries_user_id_work_date_idx on public.time_entries (user_id, work_date);

comment on table public.settings is 'Owner work-time settings. No punches stored here.';
comment on table public.time_entries is 'Owner clock-in/out rows. Never commit this data to git.';

alter table public.app_owner enable row level security;
alter table public.settings enable row level security;
alter table public.time_entries enable row level security;
alter table public.app_owner force row level security;
alter table public.settings force row level security;
alter table public.time_entries force row level security;

revoke all on table public.app_owner from public, anon, authenticated;
revoke all on table public.settings from public, anon, authenticated;
revoke all on table public.time_entries from public, anon, authenticated;

grant select on table public.app_owner to authenticated;
grant select, insert, update on table public.settings to authenticated;
grant select, insert, update, delete on table public.time_entries to authenticated;

create policy app_owner_select_own
  on public.app_owner
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy settings_select_own
  on public.settings
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy settings_insert_own
  on public.settings
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.app_owner o
      where o.user_id = (select auth.uid())
    )
  );

create policy settings_update_own
  on public.settings
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy time_entries_select_own
  on public.time_entries
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy time_entries_insert_own
  on public.time_entries
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.app_owner o
      where o.user_id = (select auth.uid())
    )
  );

create policy time_entries_update_own
  on public.time_entries
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy time_entries_delete_own
  on public.time_entries
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger settings_touch_updated_at
  before update on public.settings
  for each row execute function private.touch_updated_at();

create trigger time_entries_touch_updated_at
  before update on public.time_entries
  for each row execute function private.touch_updated_at();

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

  update auth.users
  set email_confirmed_at = coalesce(email_confirmed_at, now())
  where id = new.id;

  return new;
end;
$$;

revoke all on function private.handle_new_owner() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_timereport on auth.users;
create trigger on_auth_user_created_timereport
  after insert on auth.users
  for each row execute function private.handle_new_owner();

create or replace function public.needs_password_setup()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from public.app_owner);
$$;

revoke all on function public.needs_password_setup() from public;
grant execute on function public.needs_password_setup() to anon, authenticated;
