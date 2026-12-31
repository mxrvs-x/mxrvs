alter table public.fitness_phases
  drop constraint fitness_phases_phase_check,
  add constraint fitness_phases_phase_check
    check (phase in ('cutting', 'lean_bulking', 'bulking', 'maintenance', 'recomposition'));
