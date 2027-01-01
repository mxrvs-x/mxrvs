alter table public.workouts
  add column client_session_id text,
  add constraint workouts_user_client_session_key unique (user_id, client_session_id);

create function public.sync_workout(p_workout jsonb, p_sets jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  saved_workout_id uuid;
begin
  if owner_id is null or (p_workout->>'user_id')::uuid is distinct from owner_id then
    raise exception 'Sign in to sync this workout.' using errcode = '42501';
  end if;
  if coalesce(length(p_workout->>'temp_id'), 0) not between 1 and 128 then
    raise exception 'Invalid workout session ID.' using errcode = '22023';
  end if;

  insert into public.workouts (
    user_id, client_session_id, workout_date, workout_type, notes, duration_minutes,
    created_at, recovery_energy, recovery_sleep_quality, recovery_soreness,
    recovery_motivation, recovery_stress
  )
  select owner_id, p_workout->>'temp_id', entry.workout_date, entry.workout_type,
    entry.notes, entry.duration_minutes, coalesce(entry.created_at, now()),
    entry.recovery_energy, entry.recovery_sleep_quality, entry.recovery_soreness,
    entry.recovery_motivation, entry.recovery_stress
  from jsonb_populate_record(null::public.workouts, p_workout) as entry
  on conflict (user_id, client_session_id) do nothing
  returning id into saved_workout_id;

  if saved_workout_id is not null then
    insert into public.workout_sets (
      user_id, workout_id, exercise_id, set_number, reps, weight_kg, rest_seconds
    )
    select owner_id, saved_workout_id, entry.exercise_id, entry.set_number, entry.reps,
      entry.weight_kg, entry.rest_seconds
    from jsonb_populate_recordset(null::public.workout_sets, p_sets) as entry;
  end if;
end;
$$;

create function public.sync_overall_activity(
  p_user_id uuid, p_activity_date date, p_steps integer,
  p_duration_seconds integer, p_calories_burned numeric
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null or p_user_id is distinct from auth.uid() then
    raise exception 'Sign in to sync this activity.' using errcode = '42501';
  end if;

  insert into public.overall_activity as existing (
    user_id, activity_date, steps, duration_seconds, calories_burned
  )
  values (p_user_id, p_activity_date, p_steps, p_duration_seconds, p_calories_burned)
  on conflict (user_id, activity_date) do update set
    steps = excluded.steps,
    duration_seconds = excluded.duration_seconds,
    calories_burned = excluded.calories_burned,
    updated_at = now()
  where excluded.steps >= existing.steps;
end;
$$;

revoke all on function public.sync_workout(jsonb, jsonb) from public, anon;
grant execute on function public.sync_workout(jsonb, jsonb) to authenticated;
revoke all on function public.sync_overall_activity(uuid, date, integer, integer, numeric) from public, anon;
grant execute on function public.sync_overall_activity(uuid, date, integer, integer, numeric) to authenticated;
