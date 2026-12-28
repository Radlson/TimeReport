-- Restore owner-only access. Drop the temporary anonymous policies and grants.

drop policy if exists app_owner_select_dev_anon on public.app_owner;
drop policy if exists settings_select_dev_anon on public.settings;
drop policy if exists settings_insert_dev_anon on public.settings;
drop policy if exists settings_update_dev_anon on public.settings;
drop policy if exists time_entries_select_dev_anon on public.time_entries;
drop policy if exists time_entries_insert_dev_anon on public.time_entries;
drop policy if exists time_entries_update_dev_anon on public.time_entries;
drop policy if exists time_entries_delete_dev_anon on public.time_entries;
drop policy if exists work_intervals_select_dev_anon on public.work_intervals;
drop policy if exists work_intervals_insert_dev_anon on public.work_intervals;
drop policy if exists work_intervals_update_dev_anon on public.work_intervals;
drop policy if exists work_intervals_delete_dev_anon on public.work_intervals;

revoke all on table public.app_owner from anon;
revoke all on table public.settings from anon;
revoke all on table public.time_entries from anon;
revoke all on table public.work_intervals from anon;
