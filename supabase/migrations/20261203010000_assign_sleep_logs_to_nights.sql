alter table public.sleep_logs
  add column night_cutoff_minutes smallint not null default 360
    check (night_cutoff_minutes between 0 and 1439),
  add column is_primary_night_log boolean not null default true;

create function public.sleep_night_date(start_at timestamptz, zone_name text, cutoff_minutes integer)
returns date
language sql stable strict set search_path = ''
as $$
  select ((start_at at time zone zone_name) - pg_catalog.make_interval(mins => cutoff_minutes))::date;
$$;

-- Historical records may converge on a single night. Keep every record and
-- retain one primary record for nightly statistics and duplicate validation.
alter table public.sleep_logs drop constraint sleep_logs_user_id_log_date_key;

with dates as (
  select l.id, l.user_id, l.log_date, l.sleep_onset_at, l.final_wake_at,
    coalesce(
      case when z.name is not null then public.sleep_night_date(
        coalesce(l.sleep_onset_at, l.bedtime_at), l.time_zone, l.night_cutoff_minutes
      ) end,
      l.log_date
    ) as night
  from public.sleep_logs l
  left join pg_catalog.pg_timezone_names z on z.name = l.time_zone
), ranked as (
  select id, night, row_number() over (
    partition by user_id, night
    order by (sleep_onset_at is not null and final_wake_at is not null) desc,
      (log_date = night) desc, sleep_onset_at desc nulls last, id
  ) as position
  from dates
)
update public.sleep_logs l
set log_date = ranked.night, is_primary_night_log = ranked.position = 1
from ranked where l.id = ranked.id;

create unique index sleep_logs_primary_night_key
  on public.sleep_logs (user_id, log_date) where is_primary_night_log;

create index sleep_logs_user_night_idx on public.sleep_logs (user_id, log_date desc);

create function public.assign_sleep_night() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.log_date := coalesce(public.sleep_night_date(
    coalesce(new.sleep_onset_at, new.bedtime_at), new.time_zone, new.night_cutoff_minutes
  ), new.log_date);
  if tg_op = 'INSERT' then
    new.is_primary_night_log := true;
  elsif new.log_date is distinct from old.log_date or new.user_id is distinct from old.user_id then
    new.is_primary_night_log := true;
  end if;
  return new;
end;
$$;

create trigger assign_sleep_night
before insert or update of log_date, sleep_onset_at, bedtime_at, time_zone, night_cutoff_minutes, user_id
on public.sleep_logs for each row execute function public.assign_sleep_night();

create function public.promote_remaining_sleep_log() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not old.is_primary_night_log then return null; end if;
  if tg_op = 'UPDATE' then
    if old.log_date = new.log_date and old.user_id = new.user_id then return null; end if;
  end if;
  update public.sleep_logs set is_primary_night_log = true
  where id = (
    select id from public.sleep_logs
    where user_id = old.user_id and log_date = old.log_date
    order by (sleep_onset_at is not null and final_wake_at is not null) desc,
      sleep_onset_at desc nulls last, id
    limit 1
  );
  return null;
end;
$$;

create trigger promote_remaining_sleep_log
after delete or update on public.sleep_logs
for each row execute function public.promote_remaining_sleep_log();

create or replace function public.save_sleep_log(entry jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  log_id uuid := (entry->>'id')::uuid;
  saved_id uuid;
  day_key date := (entry->>'log_date')::date;
  cutoff smallint := (entry->>'night_cutoff_minutes')::smallint;
  zone_name text := entry->>'time_zone';
  bedtime timestamptz := (entry->>'bedtime_at')::timestamptz;
  onset timestamptz := (entry->>'sleep_onset_at')::timestamptz;
  wake timestamptz := (entry->>'final_wake_at')::timestamptz;
  approximate boolean := coalesce((entry->>'onset_approximate')::boolean, false);
  recorded integer := (entry->>'recorded_total_minutes')::integer;
  tracking text := entry->>'awakening_tracking';
  log_notes text := entry->>'notes';
begin
  if owner_id is null then
    raise exception 'Sign in to save a sleep log.' using errcode = '42501';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = zone_name) then
    raise exception 'Invalid sleep time zone.' using errcode = '22023';
  end if;

  if log_id is null then
    insert into public.sleep_logs (user_id, log_date, time_zone, bedtime_at, sleep_onset_at,
      onset_approximate, final_wake_at, recorded_total_minutes, awakening_tracking, notes, night_cutoff_minutes)
    values (owner_id, day_key, zone_name, bedtime, onset, approximate, wake, recorded, tracking, log_notes, coalesce(cutoff, 360))
    returning id into saved_id;
  else
    update public.sleep_logs
    set log_date = day_key, time_zone = zone_name, bedtime_at = bedtime, sleep_onset_at = onset,
      onset_approximate = approximate, final_wake_at = wake, recorded_total_minutes = recorded,
      awakening_tracking = tracking, notes = log_notes,
      night_cutoff_minutes = coalesce(cutoff, night_cutoff_minutes)
    where id = log_id and user_id = owner_id
    returning id into saved_id;
    if saved_id is null then
      raise exception 'Sleep log not found.' using errcode = '42501';
    end if;
    delete from public.sleep_awakenings where sleep_log_id = saved_id;
    delete from public.sleep_naps where sleep_log_id = saved_id;
  end if;

  insert into public.sleep_awakenings (sleep_log_id, position, woke_at, woke_approximate,
    resumed_at, resumed_approximate, resume_type, deduct_from_sleep)
  select saved_id, a.position, a.woke_at, a.woke_approximate, a.resumed_at,
    a.resumed_approximate, a.resume_type, a.deduct_from_sleep
  from pg_catalog.jsonb_to_recordset(coalesce(entry->'sleep_awakenings', '[]'::jsonb)) as a(
    position integer, woke_at timestamptz, woke_approximate boolean, resumed_at timestamptz,
    resumed_approximate boolean, resume_type text, deduct_from_sleep boolean);

  insert into public.sleep_naps (sleep_log_id, started_at, ended_at)
  select saved_id, n.started_at, n.ended_at
  from pg_catalog.jsonb_to_recordset(coalesce(entry->'sleep_naps', '[]'::jsonb)) as n(
    started_at timestamptz, ended_at timestamptz);

  if exists (
    select 1 from public.sleep_awakenings a where a.sleep_log_id = saved_id and (
      a.woke_at < onset or a.woke_at >= wake or a.resumed_at <= onset or a.resumed_at >= wake
      or (recorded is null and a.deduct_from_sleep and (a.woke_at is null or a.resumed_at is null))
    )
  ) then
    raise exception 'Check the awakening times and provide a total when time awake is unknown.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.sleep_awakenings a join public.sleep_awakenings b
      on a.sleep_log_id = b.sleep_log_id and a.position < b.position
    where a.sleep_log_id = saved_id and (
      (a.woke_at < b.resumed_at and b.woke_at < a.resumed_at)
      or (a.woke_at > b.woke_at and a.woke_at < b.resumed_at)
      or (b.woke_at > a.woke_at and b.woke_at < a.resumed_at)
    )
  ) or exists (
    select 1 from public.sleep_naps n where n.sleep_log_id = saved_id and (
      (n.started_at < wake and onset < n.ended_at)
      or exists (select 1 from public.sleep_naps other where other.sleep_log_id = saved_id
        and other.id <> n.id and n.started_at < other.ended_at and other.started_at < n.ended_at)
    )
  ) then
    raise exception 'Sleep intervals cannot overlap.' using errcode = '22023';
  end if;
  return saved_id;
end;
$$;
