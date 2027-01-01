import { toLocalDateKey } from "./dates";
import { BMR_EQUATION, calculateBmr, estimateTdee } from "./personalFitness";
import { calculateMacros, MACRO_METHODS, roundMacro, type MacroContext, type MacroPlan } from "./macronutrients";

export const PHASE_LABELS = {
  cutting: "Cutting", lean_bulking: "Lean bulking", bulking: "Bulking",
  maintenance: "Maintenance", recomposition: "Body recomposition",
} as const;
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
  calculation_snapshot?: PhaseCalculationSnapshot | null;
};

export type PhaseCalculationSnapshot = {
  calculated_on: string;
  equation?: typeof BMR_EQUATION;
  bmr_kcal?: number;
  activity_multiplier?: number;
  tdee_kcal?: number;
  suggested_calories?: number;
  selected_calories: number;
  temporary_inputs: string[];
  activity_source?: "hera";
  macro_plan?: MacroPlan;
};

export function phaseCalculationSummary(snapshot: PhaseCalculationSnapshot) {
  const energy = snapshot.tdee_kcal === undefined ? [] : [
    ...(snapshot.equation ? [snapshot.equation, `BMR ${snapshot.bmr_kcal} kcal/day`] : []),
    `TDEE ${snapshot.tdee_kcal} kcal/day${snapshot.activity_multiplier ? ` (×${snapshot.activity_multiplier}${snapshot.activity_source === "hera" ? " from HERA" : ""})` : ""}`,
  ];
  return ["Original calculation", snapshot.calculated_on, ...energy, `Starting target ${snapshot.selected_calories} kcal/day`,
    ...(snapshot.macro_plan ? [MACRO_METHODS[snapshot.macro_plan.method]] : [])].join(" · ");
}

export const PHASE_COLUMNS = "id,phase,start_date,target_end_date,target_calories,target_protein_g,target_carbs_g,target_fat_g,calculation_snapshot";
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
  if (!Object.hasOwn(PHASE_LABELS, phase)) throw new Error("Choose a fitness phase.");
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

export function phaseCalories(tdee: number, phase: PhaseKind) {
  const adjustments: Record<PhaseKind, number> = { cutting: 0.9, lean_bulking: 1.025, bulking: 1.05, maintenance: 1, recomposition: 1 };
  return Math.round(tdee * adjustments[phase] / 10) * 10;
}

export function phaseMacroTargets(plan: MacroPlan): Targets {
  return {
    target_calories: roundMacro(plan.targetCalories),
    target_protein_g: roundMacro(plan.grams.protein),
    target_carbs_g: roundMacro(plan.grams.carbs),
    target_fat_g: roundMacro(plan.grams.fat),
  };
}

export function calculateTargets(input: {
  phase: PhaseKind; weight: string; height: string; age: string; sex: string; activity: string;
  macroContext?: MacroContext;
}) {
  const weight = Number(input.weight);
  const height = Number(input.height);
  const age = Number(input.age);
  const active = ACTIVITY_LEVELS.find(({ factor }) => String(factor) === input.activity);
  const resting = calculateBmr(weight, height, age, input.sex);
  if (resting === null || !active) {
    throw new Error("Enter weight, height, age (19–78), formula sex, and activity level.");
  }
  const maintenance = estimateTdee(resting, active.factor);
  const calories = phaseCalories(maintenance, input.phase);
  if (calories < Math.max(1200, resting)) {
    throw new Error("These inputs could not produce a suitable estimate. Check your measurements or enter targets manually.");
  }
  const macroPlan = calculateMacros({
    method: "automatic", calories, goal: input.phase, tdee: maintenance,
    context: { ...input.macroContext, weightKg: weight, age },
  });
  return {
    bmr: Math.round(resting),
    multiplier: active.factor,
    maintenance,
    targets: phaseMacroTargets(macroPlan),
    macroPlan,
  };
}

export type PhaseEstimate = ReturnType<typeof calculateTargets> & {
  snapshot: PhaseCalculationSnapshot;
  assessment?: { explanation: string; activitySummary: string };
};

export function estimatePhaseTargets(
  input: Parameters<typeof calculateTargets>[0],
  date: string,
  temporaryInputs: string[] = [],
  assessment?: PhaseEstimate["assessment"],
): PhaseEstimate {
  const result = calculateTargets(input);
  return {
    ...result,
    assessment,
    snapshot: {
      calculated_on: date, equation: BMR_EQUATION, bmr_kcal: result.bmr,
      activity_multiplier: result.multiplier, tdee_kcal: result.maintenance,
      suggested_calories: result.targets.target_calories, selected_calories: result.targets.target_calories,
      temporary_inputs: temporaryInputs,
      macro_plan: result.macroPlan,
      ...(assessment && { activity_source: "hera" }),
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
