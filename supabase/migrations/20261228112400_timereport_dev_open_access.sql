-- Temporary: allow the public anon key to read and write the owner's time data
-- while the password gate is off. Revert before turning login back on.

grant select on table public.app_owner to anon;
grant select, insert, update, delete on table public.settings to anon;
grant select, insert, update, delete on table public.time_entries to anon;
grant select, insert, update, delete on table public.work_intervals to anon;

create policy app_owner_select_dev_anon
  on public.app_owner
  for select
  to anon
  using (true);

create policy settings_select_dev_anon
  on public.settings
  for select
  to anon
  using (user_id = (select o.user_id from public.app_owner o limit 1));

create policy settings_insert_dev_anon
  on public.settings
  for insert
  to anon
  with check (user_id = (select o.user_id from public.app_owner o limit 1));

create policy settings_update_dev_anon
  on public.settings
  for update
  to anon
  using (user_id = (select o.user_id from public.app_owner o limit 1))
  with check (user_id = (select o.user_id from public.app_owner o limit 1));

create policy time_entries_select_dev_anon
  on public.time_entries
  for select
  to anon
  using (user_id = (select o.user_id from public.app_owner o limit 1));

create policy time_entries_insert_dev_anon
  on public.time_entries
  for insert
  to anon
  with check (user_id = (select o.user_id from public.app_owner o limit 1));

create policy time_entries_update_dev_anon
  on public.time_entries
  for update
  to anon
  using (user_id = (select o.user_id from public.app_owner o limit 1))
  with check (user_id = (select o.user_id from public.app_owner o limit 1));

create policy time_entries_delete_dev_anon
  on public.time_entries
  for delete
  to anon
  using (user_id = (select o.user_id from public.app_owner o limit 1));

create policy work_intervals_select_dev_anon
  on public.work_intervals
  for select
  to anon
  using (user_id = (select o.user_id from public.app_owner o limit 1));

create policy work_intervals_insert_dev_anon
  on public.work_intervals
  for insert
  to anon
  with check (
    user_id = (select o.user_id from public.app_owner o limit 1)
    and exists (
      select 1 from public.time_entries te
      where te.id = entry_id
        and te.user_id = (select o.user_id from public.app_owner o limit 1)
    )
  );

create policy work_intervals_update_dev_anon
  on public.work_intervals
  for update
  to anon
  using (user_id = (select o.user_id from public.app_owner o limit 1))
  with check (user_id = (select o.user_id from public.app_owner o limit 1));

create policy work_intervals_delete_dev_anon
  on public.work_intervals
  for delete
  to anon
  using (user_id = (select o.user_id from public.app_owner o limit 1));
