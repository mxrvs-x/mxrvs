import { calculateTargets, estimatedPhaseDraft, parsePhase, phaseDraft } from "../lib/fitnessPhases";

const inputs = { age: "30", height: "174", weight: "72", activity: "1.7", sex: "male" };

test("phase changes adjust calories while maintenance uses estimated expenditure", () => {
  const cut = calculateTargets({ ...inputs, phase: "cutting" });
  const maintain = calculateTargets({ ...inputs, phase: "maintenance" });
  const bulk = calculateTargets({ ...inputs, phase: "bulking" });
  expect(maintain.maintenance).toBe(2826);
  expect(cut.targets.target_calories).toBeLessThan(maintain.targets.target_calories);
  expect(bulk.targets.target_calories).toBeGreaterThan(maintain.targets.target_calories);
  const lean = calculateTargets({ ...inputs, phase: "lean_bulking" });
  const recomp = calculateTargets({ ...inputs, phase: "recomposition" });
  expect(maintain.targets.target_calories).toBe(recomp.targets.target_calories);
  expect(lean.targets.target_calories).toBeGreaterThan(maintain.targets.target_calories);
  expect(lean.targets.target_calories).toBeLessThan(bulk.targets.target_calories);
  expect(cut.targets.target_protein_g).toBeGreaterThan(maintain.targets.target_protein_g);
  for (const { targets, macroPlan } of [cut, maintain, bulk, lean, recomp]) {
    expect(Math.abs(targets.target_protein_g * 4 + targets.target_carbs_g * 4 + targets.target_fat_g * 9 - targets.target_calories)).toBeLessThan(0.09);
    expect(macroPlan.difference).toBeCloseTo(0, 9);
  }
});

test("estimated targets can be edited and invalid dates or blank targets are rejected", () => {
  const draft = estimatedPhaseDraft({
    ...phaseDraft(), start_date: "2026-11-30", target_end_date: "2026-12-31",
  }, calculateTargets({ ...inputs, phase: "maintenance" }).targets);
  expect(parsePhase({ ...draft, target_calories: "2700" }).target_calories).toBe(2700);
  expect(() => parsePhase({ ...draft, target_end_date: "2026-11-29" })).toThrow(/on or after/);
  expect(() => parsePhase({ ...draft, start_date: "2026-02-30" })).toThrow(/valid start date/);
  expect(() => parsePhase({ ...draft, target_fat_g: "" })).toThrow(/fat target/);
  expect(() => calculateTargets({ ...inputs, age: "0", phase: "cutting" })).toThrow(/age/);
});
