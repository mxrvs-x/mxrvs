import { calculateMacros, caloriesFromMacros } from "../lib/macronutrients";
import { phaseMacroTargets } from "../lib/fitnessPhases";

const context = { weightKg: 72.5, age: 30 };
const example = { calories: 2400, goal: "cutting", method: "per_kg", protein: 2.2, fat: 0.9, context } as const;

test("reconciles fixed protein and fat with the requested 2,400 kcal example", () => {
  const plan = calculateMacros({ ...example, tdee: 2700 });
  expect(plan.rows.map((row) => row.grams)).toEqual([159.5, 293.6875, 65.25]);
  expect(plan.rows.map((row) => row.kcal)).toEqual([638, 1174.75, 587.25]);
  expect(plan.rows.map((row) => row.percent?.toFixed(2))).toEqual(["26.58", "48.95", "24.47"]);
  expect(plan.rows.map((row) => row.perKg?.toFixed(2))).toEqual(["2.20", "4.05", "0.90"]);
  expect(plan).toMatchObject({ difference: 0, balance: -300, targetCalories: 2400 });
  expect(phaseMacroTargets(plan)).toEqual({
    target_calories: 2400, target_protein_g: 159.5, target_carbs_g: 293.69, target_fat_g: 65.25,
  });
});

test("changing the calorie target changes remainder carbs, and changing reference weight scales fixed targets", () => {
  expect(calculateMacros({ ...example, calories: 2500 }).grams).toEqual({ protein: 159.5, carbs: 318.6875, fat: 65.25 });
  const heavier = calculateMacros({ ...example, context: { ...context, weightKg: 80 } });
  expect(heavier.grams).toEqual({ protein: 176, carbs: 262, fat: 72 });
  expect(() => calculateMacros({ ...example, calories: 1000 })).toThrow(/exceed the calorie budget/);
  expect(() => calculateMacros({ ...example, calories: NaN })).toThrow(/calorie target/);
  expect(() => calculateMacros({ ...example, context: { weightKg: null } })).toThrow(/reference weight/);
});

test("manual grams and percentages work without reference weight or age", () => {
  const common = { goal: "maintenance", context: { weightKg: null, age: null } } as const;
  const grams = { protein: 120, carbs: 270, fat: 80 };
  const manual = calculateMacros({ ...common, method: "grams", calories: caloriesFromMacros(grams), grams });
  expect(manual).toMatchObject({ grams, macroCalories: 2280, difference: 0 });
  expect(manual.rows.map((row) => row.perKg)).toEqual([null, null, null]);
  const percentages = { protein: 25, carbs: 50, fat: 24.95 };
  expect(calculateMacros({ ...common, method: "percentages", calories: 2400, percentages }).macroCalories).toBeCloseTo(2400, 9);
  expect(() => calculateMacros({ ...common, method: "percentages", calories: 2400, percentages: { ...percentages, fat: 22 } })).toThrow(/100%/);
});

test("automatic defaults use available training and apply an adult profile requirement", () => {
  const input = { calories: 2400, goal: "cutting", method: "automatic" } as const;
  const ordinary = calculateMacros({ ...input, context });
  const active = calculateMacros({ ...input, context: { ...context, workouts: 8 } });
  expect(active.grams.protein).toBeGreaterThan(ordinary.grams.protein);
  expect(active.grams.fat).toBeLessThan(ordinary.grams.fat);
  expect(active.macroCalories).toBeCloseTo(2400, 9);
  expect(() => calculateMacros({ ...input, context: { ...context, age: null } })).toThrow(/adult age/);
});
