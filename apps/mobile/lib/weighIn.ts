export const WEIGH_IN_CONDITIONS = [
  { key: "fasted", label: "Food intake", yes: "Fasted", no: "Not fasted" },
  { key: "had_fluids", label: "Fluid intake", yes: "Already consumed fluids", no: "No fluid intake yet" },
  { key: "urinated", label: "Urination", yes: "Already urinated", no: "Not yet urinated" },
  { key: "bowel_movement", label: "Bowel movement", yes: "Already pooped", no: "Not yet pooped" },
] as const;

export type WeighInCondition = (typeof WEIGH_IN_CONDITIONS)[number]["key"];
export type WeighInContext = Partial<Record<WeighInCondition, boolean | null>> & { weigh_in_notes?: string | null };
export const WEIGH_IN_NOTES_LIMIT = 1000;
export const WEIGH_IN_COLUMNS = "fasted,had_fluids,urinated,bowel_movement,weigh_in_notes";

export function missingWeighInConditions(log: WeighInContext) {
  return WEIGH_IN_CONDITIONS.filter(({ key }) => typeof log[key] !== "boolean").map(({ label }) => label);
}

export function weighInDetails(log: WeighInContext) {
  return WEIGH_IN_CONDITIONS.flatMap(({ key, label, yes, no }) => {
    const value = log[key];
    return typeof value === "boolean" ? [{ label, value: value ? yes : no }] : [];
  });
}

export function weighInValues(log: WeighInContext = {}): WeighInContext {
  const values: WeighInContext = {};
  for (const { key } of WEIGH_IN_CONDITIONS) {
    if (log[key] !== undefined) values[key] = log[key];
  }
  if (log.weigh_in_notes !== undefined) values.weigh_in_notes = log.weigh_in_notes?.trim() || null;
  return values;
}

export function sameWeighInContext(first: WeighInContext, second: WeighInContext) {
  return first.weigh_in_notes === second.weigh_in_notes &&
    WEIGH_IN_CONDITIONS.every(({ key }) => first[key] === second[key]);
}
