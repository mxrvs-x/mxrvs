-- Keep legacy rows as recorded. Enforce complete conditions when inserting or editing.
alter table public.body_weight_logs
  add constraint body_weight_logs_require_weigh_in_conditions
  check (
    fasted is not null
    and had_fluids is not null
    and urinated is not null
    and bowel_movement is not null
  ) not valid;
