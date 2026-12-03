alter table public.workouts
  drop constraint if exists workouts_workout_type_check,
  add constraint workouts_workout_type_check
    check (workout_type in ('push', 'pull', 'legs', 'upper', 'lower', 'arms', 'full_body', 'rest'));
