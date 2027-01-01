create function public.valid_workout_tracking(config jsonb)
returns boolean language sql immutable set search_path = ''
as $$
  select (
    jsonb_typeof(config) = 'object'
    and config->>'mode' in ('standard', 'simultaneous', 'unilateral')
    and config->'dumbbells' in ('0'::jsonb, '1'::jsonb, '2'::jsonb)
    and (config->>'mode' <> 'standard' or config->'dumbbells' = '0'::jsonb)
    and (config->>'load_rule' = 'all_held' or (
      config->>'load_rule' = 'working_dumbbell' and config->>'mode' = 'unilateral' and config->'dumbbells' = '2'::jsonb
    ))
    and (config->>'weight_input' = 'combined' or (
      config->>'weight_input' = 'per_dumbbell' and config->'dumbbells' <> '0'::jsonb
    ))
    and (config->>'rep_input' = 'per_side' or (
      config->>'rep_input' in ('combined', 'separate') and config->>'mode' = 'unilateral'
    ))
  ) is true
$$;

alter table public.exercises add column tracking jsonb
  check (tracking is null or public.valid_workout_tracking(tracking));

alter table public.workout_sets add column set_tracking jsonb
  check (set_tracking is null or (public.valid_workout_tracking(set_tracking)
    and set_tracking->'version' = '1'::jsonb
    and reps > 0 and weight_kg >= 0
    and case
      when set_tracking->>'mode' = 'standard' then
        not (set_tracking ?| array['left_reps', 'right_reps'])
      when set_tracking->>'left_reps' ~ '^[0-9]{1,7}$'
        and set_tracking->>'right_reps' ~ '^[0-9]{1,7}$' then
        case when set_tracking->>'mode' = 'simultaneous' then
          (set_tracking->>'left_reps')::integer = reps and (set_tracking->>'right_reps')::integer = reps
        else
          (set_tracking->>'left_reps')::integer + (set_tracking->>'right_reps')::integer = reps
          and (set_tracking->>'rep_input' = 'separate' or set_tracking->>'left_reps' = set_tracking->>'right_reps')
        end
      else false
    end) is true);

-- Legacy rows retain null tracking and their originally recorded load and reps.
-- For version 1, weight_kg is load per repetition and reps is the number of
-- repetitions against that load. Side counts and entry conventions are snapshots.
create or replace function public.sync_workout(p_workout jsonb, p_sets jsonb)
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
    recovery_motivation, recovery_stress, calories_burned
  )
  select owner_id, p_workout->>'temp_id', entry.workout_date, entry.workout_type,
    entry.notes, entry.duration_minutes, coalesce(entry.created_at, now()),
    entry.recovery_energy, entry.recovery_sleep_quality, entry.recovery_soreness,
    entry.recovery_motivation, entry.recovery_stress, entry.calories_burned
  from jsonb_populate_record(null::public.workouts, p_workout) as entry
  on conflict (user_id, client_session_id) do nothing
  returning id into saved_workout_id;

  if saved_workout_id is not null then
    insert into public.workout_sets (
      user_id, workout_id, exercise_id, set_number, reps, weight_kg, rest_seconds, set_tracking
    )
    select owner_id, saved_workout_id, entry.exercise_id, entry.set_number, entry.reps,
      entry.weight_kg, entry.rest_seconds, entry.set_tracking
    from jsonb_populate_recordset(null::public.workout_sets, p_sets) as entry;
  end if;
end;
$$;
