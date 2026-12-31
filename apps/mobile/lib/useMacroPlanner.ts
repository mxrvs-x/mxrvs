import { useState } from "react";
import { toLocalDateKey } from "./dates";
import {
  estimatedPhaseDraft, phaseCalories, phaseMacroTargets, type FitnessPhase, type PhaseDraft, type PhaseEstimate,
} from "./fitnessPhases";
import { calculateMacros, caloriesFromMacros, readMacroNumber, roundMacro, type MacroContext, type MacroKey, type MacroMethod, type MacroPlan } from "./macronutrients";
import { validWeight } from "./personalFitness";

const gramFields = { protein: "target_protein_g", carbs: "target_carbs_g", fat: "target_fat_g" } as const;

export function useMacroPlanner(
  row: FitnessPhase | undefined, draft: PhaseDraft, setDraft: (draft: PhaseDraft) => void, context: MacroContext,
) {
  const [method, setMethod] = useState<MacroMethod>(row ? "grams" : "automatic");
  const [manualEdited, setManualEdited] = useState(false);
  const [reference, setReference] = useState<string>();
  const [tdee, setTdee] = useState(() => String(row?.calculation_snapshot?.tdee_kcal ?? ""));
  const [energyDriven, setEnergyDriven] = useState(false);
  const [adjustment, setAdjustment] = useState("");
  const [rates, setRates] = useState({ protein: "2", fat: "0.9" });
  const [percentages, setPercentages] = useState({ protein: "30", carbs: "45", fat: "25" });
  const [applied, setApplied] = useState<{ snapshot: PhaseEstimate["snapshot"]; phase: PhaseDraft["phase"] }>();

  const referenceWeight = reference ?? String(row ? row.calculation_snapshot?.macro_plan?.weightKg ?? "" : context.weightKg ?? "");
  const weightKg = readMacroNumber(referenceWeight);
  const tdeeNumber = readMacroNumber(tdee);
  const tdeeValue = tdeeNumber > 0 && tdeeNumber <= 15000 ? tdeeNumber : null;
  const appliedPlan = applied?.snapshot.macro_plan;
  const grams = {
    protein: readMacroNumber(draft.target_protein_g),
    carbs: readMacroNumber(draft.target_carbs_g),
    fat: readMacroNumber(draft.target_fat_g),
  };
  const preserved = Boolean(row && method === "grams" && !manualEdited);
  const derived = method === "grams" ? !preserved : energyDriven;
  const derivedCalories = method === "grams" ? caloriesFromMacros(grams)
    : tdeeValue === null ? NaN : adjustment.trim() ? tdeeValue + Number(adjustment) : phaseCalories(tdeeValue, draft.phase);
  const calories = derived ? derivedCalories : readMacroNumber(draft.target_calories);
  const calorieText = derived ? Number.isFinite(calories) ? String(roundMacro(calories)) : "" : draft.target_calories;
  const estimateContext = {
    ...context,
    weightKg: validWeight(weightKg) ? weightKg : null,
    leanMassKg: weightKg === context.weightKg ? context.leanMassKg : null,
    bodyComposition: weightKg === context.weightKg ? context.bodyComposition : undefined,
  };

  let plan: MacroPlan | undefined;
  let problem = "";
  try {
    if ((tdee.trim() && tdeeValue === null) || (adjustment.trim() && !Number.isFinite(Number(adjustment)))) {
      throw new Error("Enter a valid estimated TDEE and calorie adjustment.");
    }
    const common = { calories, goal: draft.phase, context: estimateContext, tdee: tdeeValue };
    if (method === "grams") plan = calculateMacros({ ...common, method, grams });
    else if (method === "per_kg") plan = calculateMacros({
      ...common, method, protein: readMacroNumber(rates.protein), fat: readMacroNumber(rates.fat),
    });
    else if (method === "percentages") plan = calculateMacros({
      ...common, method, percentages: {
        protein: readMacroNumber(percentages.protein), carbs: readMacroNumber(percentages.carbs), fat: readMacroNumber(percentages.fat),
      },
    });
    else if (appliedPlan && applied?.phase === draft.phase && appliedPlan.targetCalories === calories &&
      appliedPlan.weightKg === weightKg && appliedPlan.tdee === tdeeValue) plan = appliedPlan;
    else plan = calculateMacros({ ...common, method });
  } catch (error) {
    problem = (error as Error).message;
  }

  function changeMethod(next: MacroMethod) {
    if (next === method) return;
    if (plan) setDraft(estimatedPhaseDraft(draft, phaseMacroTargets(plan)));
    if (next === "grams" || method === "grams") setEnergyDriven(false);
    setMethod(next);
    if (next === "grams") setManualEdited(true);
  }

  function changeTdee(value: string) {
    setTdee(value);
    setApplied(undefined);
    setEnergyDriven(Boolean(value.trim()));
  }

  function changeAdjustment(value: string) {
    setAdjustment(value);
    setEnergyDriven(Boolean(tdee.trim()));
  }

  function changeCalories(value: string) {
    setEnergyDriven(false);
    setAdjustment("");
    setDraft({ ...draft, target_calories: value });
  }

  function changeGrams(key: MacroKey, value: string) {
    setManualEdited(true);
    setDraft({ ...draft, [gramFields[key]]: value });
  }

  function applyEstimate(estimate: PhaseEstimate) {
    setDraft(estimatedPhaseDraft(draft, estimate.targets));
    setMethod("automatic");
    setEnergyDriven(false);
    setAdjustment("");
    setTdee(String(estimate.maintenance));
    setReference(String(estimate.macroPlan.weightKg ?? ""));
    setApplied({ snapshot: { ...estimate.snapshot, macro_plan: estimate.macroPlan }, phase: draft.phase });
  }

  function prepareSave() {
    if (!plan) throw new Error(problem);
    if (preserved) return { draft, snapshot: undefined };
    return {
      draft: estimatedPhaseDraft(draft, phaseMacroTargets(plan)),
      snapshot: {
        ...applied?.snapshot, calculated_on: toLocalDateKey(), selected_calories: roundMacro(plan.targetCalories),
        tdee_kcal: tdeeValue ?? undefined, temporary_inputs: applied?.snapshot.temporary_inputs ?? [],
        macro_plan: plan,
      },
    };
  }

  return {
    method, changeMethod, referenceWeight, setReference, tdee, changeTdee, adjustment, changeAdjustment,
    calorieText, changeCalories, rates, setRates, percentages, setPercentages,
    changeGrams, plan, problem, applyEstimate, prepareSave,
  };
}

export type MacroPlanner = ReturnType<typeof useMacroPlanner>;
