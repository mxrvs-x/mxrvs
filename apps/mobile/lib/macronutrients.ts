import { validWeight } from "./personalFitness";
import type { BodyCompositionWindow } from "./personalFitnessData";

export const MACRONUTRIENTS = [
  { key: "protein", label: "Protein", kcalPerGram: 4 },
  { key: "carbs", label: "Carbohydrates", kcalPerGram: 4 },
  { key: "fat", label: "Fat", kcalPerGram: 9 },
] as const;
export type MacroKey = (typeof MACRONUTRIENTS)[number]["key"];
export type Macros = Record<MacroKey, number>;
export const MACRO_METHODS = {
  automatic: "Automatic recommendation", per_kg: "Grams per kilogram",
  grams: "Manual grams", percentages: "Percentage distribution",
} as const;
export type MacroMethod = keyof typeof MACRO_METHODS;
export type MacroGoal = "cutting" | "lean_bulking" | "bulking" | "maintenance" | "recomposition";
export type MacroContext = {
  weightKg: number | null;
  age?: number | null;
  leanMassKg?: number | null;
  bodyComposition?: BodyCompositionWindow;
  workouts?: number | null;
  cardioMinutes?: number | null;
  averageSteps?: number | null;
};

export const roundMacro = (value: number) => Number(value.toFixed(2));
export const caloriesFromMacros = ({ protein, carbs, fat }: Macros) => protein * 4 + carbs * 4 + fat * 9;
export const readMacroNumber = (value: string) => value.trim() ? Number(value) : NaN;

export function macroBreakdown(targetCalories: number, grams: Macros, weightKg: number | null, tdee: number | null = null) {
  const macroCalories = caloriesFromMacros(grams);
  const balance = tdee === null ? null : targetCalories - tdee;
  return {
    targetCalories, grams, macroCalories, difference: macroCalories - targetCalories,
    weightKg, tdee, balance, balancePercent: balance === null || !tdee ? null : balance * 100 / tdee,
    rows: MACRONUTRIENTS.map(({ key, label, kcalPerGram }) => ({
      key, label, grams: grams[key], kcal: grams[key] * kcalPerGram,
      percent: targetCalories > 0 ? grams[key] * kcalPerGram * 100 / targetCalories : null,
      perKg: validWeight(weightKg) ? grams[key] / weightKg : null,
    })),
  };
}

// Adult sport-nutrition starting points. See the references in the project README.
function recommend(calories: number, goal: MacroGoal, context: MacroContext, weight: number) {
  if (typeof context.age !== "number" || !Number.isInteger(context.age) || context.age < 19) {
    throw new Error("Enter an adult age to use automatic recommendations, or choose a manual method.");
  }
  const regularTraining = (context.workouts ?? 0) >= 6;
  const higherFuelDemand = regularTraining || (context.cardioMinutes ?? 0) >= 300 || (context.averageSteps ?? 0) >= 9000;
  const proteinRates: Record<MacroGoal, number> = {
    cutting: regularTraining ? 2.2 : 2.0, recomposition: regularTraining ? 2.1 : 1.9,
    lean_bulking: 1.9, bulking: 1.8, maintenance: regularTraining ? 1.8 : 1.6,
  };
  const leanMass = context.leanMassKg;
  const leanRate = goal === "cutting" && regularTraining && typeof leanMass === "number" && leanMass > 0 && leanMass <= weight
    ? Math.min(2.4, 2.5 * leanMass / weight) : 0;
  const proteinRate = Math.max(proteinRates[goal], leanRate);
  const fat = Math.max((higherFuelDemand ? 0.8 : 0.9) * weight, calories * 0.20 / 9);
  const assumptions = [
    `Starting protein target ${roundMacro(proteinRate)} g/kg for the selected phase and logged training.`,
    "Fat covers at least 20% of target calories and the selected grams-per-kg starting point. Carbohydrates use the remaining calorie budget.",
    higherFuelDemand ? "Logged activity supports leaving more room for carbohydrate." : "The estimate does not assume activity beyond the available logs.",
  ];
  if (leanRate > proteinRates[goal]) assumptions.push("Protein also reflects estimated lean mass from paired weigh-ins. Body fat readings are approximate.");
  return { protein: weight * proteinRate, fat, assumptions };
}

type MacroInput = { calories: number; goal: MacroGoal; context: MacroContext; tdee?: number | null } & (
  | { method: "automatic" }
  | { method: "per_kg"; protein: number; fat: number }
  | { method: "grams"; grams: Macros }
  | { method: "percentages"; percentages: Macros }
);

export function calculateMacros(input: MacroInput) {
  const { calories, context, goal, method } = input;
  if (!Number.isFinite(calories) || calories < 1 || calories > 15000) throw new Error("Enter a daily calorie target between 1 and 15,000.");
  const weight = validWeight(context.weightKg) ? context.weightKg : null;
  let grams: Macros;
  let assumptions: string[] = [];
  if (input.method === "grams") {
    grams = input.grams;
  } else if (input.method === "percentages") {
    const { protein, carbs, fat } = input.percentages;
    const sum = protein + carbs + fat;
    if (![protein, carbs, fat].every((value) => Number.isFinite(value) && value >= 0 && value <= 100)
        || Math.abs(sum - 100) > 0.1000001) {
      throw new Error("Enter percentages that add up to 100% (within 0.1%).");
    }
    grams = { protein: calories * protein / sum / 4, carbs: calories * carbs / sum / 4, fat: calories * fat / sum / 9 };
  } else {
    if (weight === null) throw new Error("Log a body weight or enter a reference weight for this method.");
    const fixed = input.method === "automatic"
      ? recommend(calories, goal, context, weight)
      : { protein: input.protein * weight, fat: input.fat * weight, assumptions: ["Protein and fat use your chosen g/kg targets."] };
    if (![fixed.protein, fixed.fat].every((value) => Number.isFinite(value) && value >= 0)) {
      throw new Error("Enter valid protein and fat targets in grams per kilogram.");
    }
    const remaining = calories - fixed.protein * 4 - fixed.fat * 9;
    if (remaining < -0.000001) throw new Error("Protein and fat exceed the calorie budget. Increase calories or adjust those targets.");
    grams = { protein: fixed.protein, fat: fixed.fat, carbs: Math.max(0, remaining) / 4 };
    assumptions = fixed.assumptions;
  }
  if (Object.values(grams).some((value) => !Number.isFinite(value) || value < 0 || value > 2000)) {
    throw new Error("Enter amounts between 0 and 2,000 grams for each macronutrient.");
  }
  return { ...macroBreakdown(calories, grams, weight, input.tdee), method, assumptions, bodyComposition: context.bodyComposition };
}

export type MacroPlan = ReturnType<typeof calculateMacros>;

export function formatMacroValue(value: number | null) {
  return value === null ? "—" : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function describeMacroBalance(plan: MacroPlan) {
  const difference = Math.abs(plan.difference) < 0.005 ? "0" : `${plan.difference > 0 ? "+" : "−"}${formatMacroValue(Math.abs(plan.difference))}`;
  const energyBalance = plan.balance === null ? "Estimated TDEE unavailable"
    : `Estimated TDEE ${formatMacroValue(plan.tdee)} kcal · ${plan.balance === 0 ? "At maintenance" :
      `${formatMacroValue(Math.abs(plan.balance))} kcal ${plan.balance < 0 ? "deficit" : "surplus"} (${formatMacroValue(Math.abs(plan.balancePercent ?? 0))}%)`}`;
  return {
    energyBalance,
    totals: `Target ${formatMacroValue(plan.targetCalories)} kcal · Macro total ${formatMacroValue(plan.macroCalories)} kcal · Difference ${difference} kcal`,
  };
}
