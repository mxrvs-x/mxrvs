alter table public.body_weight_logs
  add column is_daily_log boolean not null default true;

-- Keep historical measurements and designate the latest one as the daily entry.
with ranked as (
  select id, row_number() over (
    partition by user_id, date
    order by logged_at desc nulls last, created_at desc nulls last, id desc
  ) as position
  from public.body_weight_logs
)
update public.body_weight_logs as logs
set is_daily_log = false
from ranked
where logs.id = ranked.id and ranked.position > 1;

create unique index body_weight_logs_one_per_day
  on public.body_weight_logs (user_id, date) where is_daily_log;

create function public.protect_daily_body_weight_log()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.is_daily_log := true;
  elsif new.user_id is distinct from old.user_id
    or new.date is distinct from old.date
    or new.is_daily_log is distinct from old.is_daily_log then
    raise exception 'A weight log keeps its original owner and date.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger protect_daily_body_weight_log
  before insert or update on public.body_weight_logs
  for each row execute function public.protect_daily_body_weight_log();
