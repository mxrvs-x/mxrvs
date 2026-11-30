import { toLocalDateKey } from "./dates";

export const PHASE_LABELS = { cutting: "Cutting", bulking: "Bulking", maintenance: "Maintenance" } as const;
export type PhaseKind = keyof typeof PHASE_LABELS;

export type FitnessPhase = {
  id: string;
  phase: PhaseKind;
  start_date: string;
  target_end_date: string;
  target_calories: number;
  target_protein_g: number;
  target_carbs_g: number;
  target_fat_g: number;
};

export const PHASE_COLUMNS = "id,phase,start_date,target_end_date,target_calories,target_protein_g,target_carbs_g,target_fat_g";
export const TARGET_FIELDS = [
  { key: "target_calories", label: "Calories", unit: "kcal", min: 1, max: 15000 },
  { key: "target_protein_g", label: "Protein", unit: "g", min: 0, max: 2000 },
  { key: "target_carbs_g", label: "Carbs", unit: "g", min: 0, max: 2000 },
  { key: "target_fat_g", label: "Fat", unit: "g", min: 0, max: 2000 },
] as const;
type TargetKey = (typeof TARGET_FIELDS)[number]["key"];
type Targets = Pick<FitnessPhase, TargetKey>;
export type PhaseDraft = Pick<FitnessPhase, "phase" | "start_date" | "target_end_date"> & Record<TargetKey, string>;

export function phaseDraft(row?: FitnessPhase): PhaseDraft {
  return {
    phase: row?.phase ?? "maintenance",
    start_date: row?.start_date ?? toLocalDateKey(),
    target_end_date: row?.target_end_date ?? "",
    target_calories: row ? String(row.target_calories) : "",
    target_protein_g: row ? String(row.target_protein_g) : "",
    target_carbs_g: row ? String(row.target_carbs_g) : "",
    target_fat_g: row ? String(row.target_fat_g) : "",
  };
}

function isDateKey(value: string) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parsePhase(draft: PhaseDraft) {
  const { phase, start_date, target_end_date } = draft;
  if (!isDateKey(start_date) || !isDateKey(target_end_date)) throw new Error("Enter a valid start date and target end date.");
  if (target_end_date < start_date) throw new Error("The target end date must be on or after the start date.");
  for (const { key, label, min, max } of TARGET_FIELDS) {
    const value = draft[key].trim();
    if (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) < min || Number(value) > max) {
      throw new Error(`Enter a valid daily ${label.toLowerCase()} target.`);
    }
  }
  return {
    phase, start_date, target_end_date,
    target_calories: Number(draft.target_calories), target_protein_g: Number(draft.target_protein_g),
    target_carbs_g: Number(draft.target_carbs_g), target_fat_g: Number(draft.target_fat_g),
  };
}

// Activity levels include both daily movement and training.
export const ACTIVITY_LEVELS = [
  { label: "Light · mostly sitting or light movement", factor: 1.45 },
  { label: "Moderate · regular movement and training", factor: 1.7 },
  { label: "Very active · physical work or hard training", factor: 2.0 },
] as const;

export function calculateTargets(input: {
  phase: PhaseKind; weight: string; height: string; age: string; sex: string; activity: string;
}): { maintenance: number; targets: Targets } {
  const weight = Number(input.weight);
  const height = Number(input.height);
  const age = Number(input.age);
  const active = ACTIVITY_LEVELS.find(({ factor }) => String(factor) === input.activity);
  if (!Number.isFinite(weight) || weight <= 0 || weight > 500 || !Number.isFinite(height) || height <= 0 || height > 300 ||
      !Number.isInteger(age) || age < 19 || age > 78 || !["female", "male"].includes(input.sex) || !active) {
    throw new Error("Enter weight, height, age (19–78), formula sex, and activity level.");
  }
  const resting = 10 * weight + 6.25 * height - 5 * age + (input.sex === "male" ? 5 : -161);
  const maintenance = Math.round(resting * active.factor);
  const adjustment = input.phase === "cutting" ? 0.9 : input.phase === "bulking" ? 1.05 : 1;
  const calories = Math.round(maintenance * adjustment / 10) * 10;
  if (calories < Math.max(1200, resting)) {
    throw new Error("These inputs could not produce a suitable estimate. Check your measurements or enter targets manually.");
  }
  return {
    maintenance,
    targets: {
      target_calories: calories,
      target_protein_g: Number((calories * 0.25 / 4).toFixed(2)),
      target_carbs_g: Number((calories * 0.5 / 4).toFixed(2)),
      target_fat_g: Number((calories * 0.25 / 9).toFixed(2)),
    },
  };
}

export function estimatedPhaseDraft(draft: PhaseDraft, targets: Targets): PhaseDraft {
  return {
    ...draft,
    target_calories: String(targets.target_calories),
    target_protein_g: String(targets.target_protein_g),
    target_carbs_g: String(targets.target_carbs_g),
    target_fat_g: String(targets.target_fat_g),
  };
}
