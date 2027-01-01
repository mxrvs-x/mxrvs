# Supabase

This directory holds the local configuration for your Supabase project, along with the migrations, functions, and seed data you add over time. Commit it to version control, but leave out local CLI state such as `.temp/` and any file with secrets, like `functions/.env`.

Run `supabase --help` to see what the CLI can do, or read the [local development guide](https://supabase.com/docs/guides/local-development).

[Supabase](https://supabase.com) is an open source Postgres development platform.

## Reviewing legacy workout sets

Apply `20261209000000_add_per_side_workout_tracking.sql` before deploying the updated set loggers. Existing sets keep their original weight and repetitions. Use this read-only query to find older dumbbell and unilateral entries whose units need confirmation before comparing them with new sets. It uses the current exercise configuration and matches common exercise names, so review any other unilateral exercises you log as well.

```sql
select e.name, count(*) as legacy_sets, min(w.workout_date) as first_date,
       max(w.workout_date) as latest_date
from public.workout_sets s
join public.exercises e on e.id = s.exercise_id
join public.workouts w on w.id = s.workout_id
where s.set_tracking is null
  and (e.tracking->>'mode' in ('simultaneous', 'unilateral')
       or e.name ~* '(dumbbell|single[ -](arm|leg)|alternating|split squat|concentration curl|lateral raise)')
group by e.id, e.name
order by e.name;
```
