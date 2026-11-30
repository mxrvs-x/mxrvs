create table public.fitness_phases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  phase text not null check (phase in ('cutting', 'bulking', 'maintenance')),
  start_date date not null,
  target_end_date date not null check (target_end_date >= start_date),
  target_calories numeric(7, 2) not null check (target_calories between 1 and 15000),
  target_protein_g numeric(6, 2) not null check (target_protein_g between 0 and 2000),
  target_carbs_g numeric(6, 2) not null check (target_carbs_g between 0 and 2000),
  target_fat_g numeric(6, 2) not null check (target_fat_g between 0 and 2000),
  unique (user_id, start_date)
);

alter table public.fitness_phases enable row level security;
revoke all on public.fitness_phases from public, anon, authenticated;
grant select, insert, update on public.fitness_phases to authenticated;

create policy "Read own fitness phases" on public.fitness_phases
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Insert own fitness phases" on public.fitness_phases
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Update own fitness phases" on public.fitness_phases
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
