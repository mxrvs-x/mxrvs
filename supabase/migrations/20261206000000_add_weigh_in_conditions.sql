alter table public.body_weight_logs
  add column fasted boolean,
  add column had_fluids boolean,
  add column urinated boolean,
  add column bowel_movement boolean,
  add column weigh_in_notes text check (char_length(weigh_in_notes) <= 1000);
