-- Applied remotely as timereport_work_intervals.
-- Multiple clock-in/out intervals per day; lunch once per day.

create table public.work_intervals (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.time_entries (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  clock_in timestamptz not null,
  clock_out timestamptz,
  auto_clocked_out boolean not null default false,
  sort_index integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (clock_out is null or clock_out >= clock_in)
);

create index work_intervals_entry_id_idx on public.work_intervals (entry_id, sort_index);
create index work_intervals_user_id_idx on public.work_intervals (user_id);

insert into public.work_intervals (entry_id, user_id, clock_in, clock_out, auto_clocked_out, sort_index)
select id, user_id, clock_in, clock_out, auto_clocked_out, 0
from public.time_entries
where clock_in is not null;

alter table public.time_entries
  drop constraint if exists time_entries_check,
  drop constraint if exists time_entries_check1;

alter table public.time_entries
  drop column if exists clock_in,
  drop column if exists clock_out,
  drop column if exists auto_clocked_out;

comment on table public.time_entries is 'Per-day lunch/notes container. Intervals live in work_intervals.';

alter table public.work_intervals enable row level security;
alter table public.work_intervals force row level security;

revoke all on table public.work_intervals from public, anon, authenticated;
grant select, insert, update, delete on table public.work_intervals to authenticated;

create policy work_intervals_select_own
  on public.work_intervals
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy work_intervals_insert_own
  on public.work_intervals
  for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.time_entries te
      join public.app_owner o on o.user_id = te.user_id
      where te.id = entry_id
        and te.user_id = (select auth.uid())
    )
  );

create policy work_intervals_update_own
  on public.work_intervals
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.time_entries te
      where te.id = entry_id and te.user_id = (select auth.uid())
    )
  );

create policy work_intervals_delete_own
  on public.work_intervals
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

create trigger work_intervals_touch_updated_at
  before update on public.work_intervals
  for each row execute function private.touch_updated_at();