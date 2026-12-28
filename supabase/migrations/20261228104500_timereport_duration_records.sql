-- Work records: optional started_at + duration_minutes (no stored end time).

alter table public.work_intervals
  add column if not exists started_at timestamptz,
  add column if not exists duration_minutes integer check (duration_minutes is null or duration_minutes >= 0);

update public.work_intervals
set
  started_at = coalesce(started_at, clock_in),
  duration_minutes = coalesce(
    duration_minutes,
    case
      when clock_out is not null and clock_in is not null
        then greatest(0, round(extract(epoch from (clock_out - clock_in)) / 60.0)::integer)
      else null
    end
  );

alter table public.work_intervals drop constraint if exists work_intervals_check;

alter table public.work_intervals
  drop column if exists clock_in,
  drop column if exists clock_out;

alter table public.work_intervals
  rename column auto_clocked_out to auto_closed;

alter table public.work_intervals
  add constraint work_intervals_has_time check (
    started_at is not null or duration_minutes is not null
  );

comment on column public.work_intervals.started_at is 'Optional start for live clock-in; not shown in UI.';
comment on column public.work_intervals.duration_minutes is 'Worked minutes for this record; null while clocked in.';