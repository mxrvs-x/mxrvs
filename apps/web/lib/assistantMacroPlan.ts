import type { SupabaseClient } from "@supabase/supabase-js";
import { ACTIVITY_LEVELS, PHASE_LABELS, phaseCalories, type FitnessPhase, type PhaseKind } from "../../mobile/lib/fitnessPhases";
import { calculateMacros, describeMacroBalance, formatMacroValue, type MacroPlan } from "../../mobile/lib/macronutrients";
import { BMR_EQUATION, estimateTdee } from "../../mobile/lib/personalFitness";
import { fitnessMacroContext, readFitnessActivity, readObservedMaintenance, readPersonalFitness } from "../../mobile/lib/personalFitnessData";

export const macroPlanTool = {
  type: "function",
  function: {
    name: "calculate_macro_targets",
    description: "Calculate a personalized calorie and macro plan using fresh profile and activity data. Use before suggesting or evaluating personalized daily calorie and macro targets.",
    parameters: {
      type: "object", additionalProperties: false,
      properties: {
        phase: { type: "string", enum: Object.keys(PHASE_LABELS), description: "Explicitly requested phase. Omit to use the active saved phase." },
        target_calories: { type: "number", description: "Only a user-specified calorie target or the saved target being evaluated. Omit to calculate a new suggested target from estimated TDEE." },
        activity_multiplier: {
          type: "string", enum: ACTIVITY_LEVELS.map(({ factor }) => String(factor)),
          description: "Whole-day activity multiplier. Use only if the user specified an activity level or recent activity records support it. Explain the evidence and uncertainty. Omit when unclear.",
        },
        protein_per_kg: { type: "number", description: "User-specified protein g/kg. Requires fat_per_kg." },
        fat_per_kg: { type: "number", description: "User-specified fat g/kg. Requires protein_per_kg." },
      },
    },
  },
} as const;

export async function assistantMacroPlan(
  client: SupabaseClient, owner: string, date: string, phase: FitnessPhase | "unavailable" | undefined, args: string,
) {
  let input: Record<string, unknown>;
  try {
    if (args.length > 1000) throw new Error();
    input = JSON.parse(args);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error();
  } catch {
    return { error: "Invalid macronutrient calculation request." };
  }

  const { target_calories, activity_multiplier, protein_per_kg, fat_per_kg } = input;
  const current = phase === "unavailable" ? undefined : phase;
  const goal = input.phase ?? current?.phase;
  const level = ACTIVITY_LEVELS.find(({ factor }) => String(factor) === activity_multiplier);
  const positiveNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
  if (typeof goal !== "string" || !Object.hasOwn(PHASE_LABELS, goal)) return { error: "A fitness phase is needed to recommend targets." };
  if ((activity_multiplier !== undefined && !level) ||
      (target_calories !== undefined && !positiveNumber(target_calories)) ||
      ((protein_per_kg !== undefined || fat_per_kg !== undefined) && (!positiveNumber(protein_per_kg) || !positiveNumber(fat_per_kg)))) {
    return { error: "Invalid calorie or macronutrient inputs." };
  }

  const [profile, activity, observed] = await Promise.all([
    readPersonalFitness(client, owner, date),
    readFitnessActivity(client, owner, date),
    readObservedMaintenance(client, owner, date),
  ]);
  const observedTdee = observed?.averageIntakeAtStableWeight ?? null;
  const formulaTdee = level && profile.bmr !== null ? estimateTdee(profile.bmr, level.factor) : null;
  const tdee = observedTdee ?? formulaTdee;
  const supplied = typeof target_calories === "number";
  const calories = supplied ? target_calories : tdee === null ? null : phaseCalories(tdee, goal as PhaseKind);
  if (calories === null) return { error: "There is not enough evidence for a TDEE estimate. Ask for an activity level or a calorie target.", activity };
  if (!supplied && calories < Math.max(1200, profile.bmr ?? 0)) {
    return { error: "The available inputs do not support a suitable suggested calorie target." };
  }

  try {
    const common = { calories, goal: goal as PhaseKind, tdee, context: fitnessMacroContext(profile, activity) };
    const plan = calculateMacros(positiveNumber(protein_per_kg) && positiveNumber(fat_per_kg)
      ? { ...common, method: "per_kg", protein: protein_per_kg, fat: fat_per_kg }
      : { ...common, method: "automatic" });
    return {
      plan, phase: goal, bmr: profile.bmr === null ? null : Math.round(profile.bmr), equation: BMR_EQUATION,
      tdee_method: observedTdee !== null ? "observed maintenance proxy" : formulaTdee !== null ? "whole-day multiplier" : null,
      activity_multiplier: observedTdee === null && formulaTdee !== null ? level?.factor : null,
      profile: { age: profile.age, weightKg: profile.weightKg, weightDate: profile.weightDate, heightCm: profile.heightCm,
        bodyFatPercent: profile.bodyFatPercent, bodyFatDate: profile.bodyFatDate, bmi: profile.bmi,
        referenceWeightKg: profile.referenceWeightKg, bodyComposition: profile.bodyComposition,
        latestWeightDiffersFromAverage: profile.latestWeightDiffersFromAverage },
      activity, observed,
      current_targets: current ? { calories: current.target_calories, protein: current.target_protein_g,
        carbs: current.target_carbs_g, fat: current.target_fat_g } : null,
    };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

export function assistantMacroTable(plan: MacroPlan) {
  const { totals } = describeMacroBalance(plan);
  const rows = plan.rows.map(({ label, grams, kcal, percent, perKg }) =>
    `| ${label} | ${formatMacroValue(grams)} | ${formatMacroValue(kcal)} | ${formatMacroValue(percent)} | ${formatMacroValue(perKg)} |`);
  return [
    "### Macronutrient breakdown",
    "| Macronutrient | Daily grams | kcal | % of target | g/kg |", "| --- | ---: | ---: | ---: | ---: |",
    ...rows, `| Total | — | ${formatMacroValue(plan.macroCalories)} | ${formatMacroValue(plan.macroCalories * 100 / plan.targetCalories)} | — |`,
    "", totals,
  ].join("\n");
}
