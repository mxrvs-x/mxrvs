alter table public.body_stats
  add column date_of_birth date check (date_of_birth >= date '0001-01-01'
    and date_of_birth <= (now() at time zone 'Pacific/Kiritimati')::date),
  add column gender text check (char_length(btrim(gender)) between 1 and 80),
  add column biological_sex text check (biological_sex in ('female', 'male'));

alter table public.fitness_phases
  add column calculation_snapshot jsonb
  check (calculation_snapshot is null or jsonb_typeof(calculation_snapshot) = 'object');

create function public.update_fitness_body_stats(
  p_user_id uuid,
  p_height_cm numeric default null,
  p_personal jsonb default null
)
returns setof public.body_stats
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  saved public.body_stats;
begin
  if owner_id is null or p_user_id is distinct from owner_id then
    raise exception 'Sign in to edit your profile.' using errcode = '42501';
  end if;
  if p_height_cm is not null and not (p_height_cm > 0 and p_height_cm <= 300) then
    raise exception 'Invalid height.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('body_stats:' || owner_id::text, 0));
  select * into saved from public.body_stats
    where user_id = owner_id order by created_at desc nulls last, id desc limit 1;

  if saved.id is null then
    insert into public.body_stats (user_id, height_cm, date_of_birth, gender, biological_sex)
    values (owner_id, p_height_cm, (p_personal->>'date_of_birth')::date,
      p_personal->>'gender', p_personal->>'biological_sex')
    returning * into saved;
  else
    update public.body_stats set
      height_cm = coalesce(p_height_cm, height_cm),
      date_of_birth = case when p_personal is null then date_of_birth else (p_personal->>'date_of_birth')::date end,
      gender = case when p_personal is null then gender else p_personal->>'gender' end,
      biological_sex = case when p_personal is null then biological_sex else p_personal->>'biological_sex' end,
      updated_at = now()
    where id = saved.id and user_id = owner_id
    returning * into saved;
  end if;
  return next saved;
end;
$$;

revoke all on function public.update_fitness_body_stats(uuid, numeric, jsonb) from public, anon;
grant execute on function public.update_fitness_body_stats(uuid, numeric, jsonb) to authenticated;
