import { calculateTargets } from "../lib/fitnessPhases";
import { summarizeBodyComposition } from "../lib/personalFitnessData";
import { ageOnDate, calculateBmi, calculateBmr, calculateLeanMass, EMPTY_PERSONAL, parsePersonalInformation, updatePersonalGender } from "../lib/personalFitness";

test("derives age on the local calendar including birthday and leap day", () => {
  expect(ageOnDate("1996-12-31", "2026-12-30")).toBe(29);
  expect(ageOnDate("1996-12-31", "2026-12-31")).toBe(30);
  expect(ageOnDate("2000-02-29", "2025-02-28")).toBe(24);
  expect(ageOnDate("2000-02-29", "2025-03-01")).toBe(25);
  expect(ageOnDate("2000-02-29", "2028-02-29")).toBe(28);
  expect(ageOnDate("2025-02-29", "2026-12-31")).toBeNull();
  expect(ageOnDate("2027-01-01", "2026-12-31")).toBeNull();
});

test("validates optional values independently and stores a date-only birthday", () => {
  expect(parsePersonalInformation({
    date_of_birth: "1996-12-31", gender: "  personal value  ", biological_sex: null,
  }, "2026-12-31")).toEqual({ date_of_birth: "1996-12-31", gender: "personal value", biological_sex: null });
  expect(() => parsePersonalInformation({
    date_of_birth: "1996-12-31T00:00:00Z", gender: null, biological_sex: null,
  }, "2026-12-31")).toThrow(/valid date of birth/);
});

test("preselects a matching formula for recognized gender labels", () => {
  const female = updatePersonalGender(EMPTY_PERSONAL, "  Woman ");
  expect(female.biological_sex).toBe("female");
  expect(updatePersonalGender(female, "MALE").biological_sex).toBe("male");
  expect(updatePersonalGender(female, "Nonbinary").biological_sex).toBeNull();
  const manual = { ...female, biological_sex: "male" as const };
  expect(updatePersonalGender(manual, "Nonbinary").biological_sex).toBe("male");
  expect(updatePersonalGender(EMPTY_PERSONAL, "Marle").biological_sex).toBeNull();
});

test("recalculates BMI for changed measurements and leaves invalid inputs blank", () => {
  expect(calculateBmi(72.5, 171)).toBe(24.79);
  expect(calculateBmi(73, 171)).toBe(24.96);
  expect(calculateBmi(72.5, 172)).toBe(24.51);
  expect(calculateBmi(72.5, 0)).toBeNull();
  expect(calculateBmi(null, 171)).toBeNull();
  expect(calculateLeanMass(72.5, 22.8)).toBe(55.97);
});

test("uses stored inputs for BMR and requires an explicit TDEE multiplier", () => {
  const profile = { weight: "72.5", height: "171", age: "30", sex: "male" };
  expect(calculateBmr(72.5, 171, 30, "male")).toBe(1648.75);
  expect(calculateBmr(72.5, 171, 30, "female")).toBe(1482.75);
  expect(calculateBmr(72.5, 171, null, "male")).toBeNull();
  expect(calculateBmr(72.5, 171, 30, null)).toBeNull();
  expect(calculateTargets({ ...profile, phase: "maintenance", activity: "1.7" })).toMatchObject({
    bmr: 1649, maintenance: 2803, multiplier: 1.7,
  });
  expect(() => calculateTargets({ ...profile, phase: "maintenance", activity: "" })).toThrow(/activity level/);
});
test("averages available daily readings and computes lean mass only from paired records", () => {
  const summary = summarizeBodyComposition([
    { date: "2026-11-30", weight_kg: 55, body_fat_percent: 12 },
    { date: "2026-12-01", weight_kg: 70, body_fat_percent: 20 },
    { date: "2026-12-05", weight_kg: 76, body_fat_percent: null },
    { date: "2026-12-13", weight_kg: null, body_fat_percent: 35 },
    { date: "2026-12-30", weight_kg: 80, body_fat_percent: 30 },
    { date: "2026-12-31", weight_kg: 90, body_fat_percent: 40 },
  ], "2026-12-31");

  expect(summary).toEqual({
    from: "2026-12-01", through: "2026-12-30", weightCount: 3, bodyFatCount: 3, pairedCount: 2,
    averageWeightKg: 226 / 3, averageBodyFatPercent: 85 / 3, averageLeanMassKg: 56,
  });
});

test("distinguishes a single reading from missing values and does not pair separate weigh-ins", () => {
  const today = "2027-01-02";
  expect(summarizeBodyComposition([
    { date: "2026-12-31", weight_kg: 75, body_fat_percent: 0 },
    { date: "2027-01-01", weight_kg: null, body_fat_percent: 25 },
  ], today)).toMatchObject({
    weightCount: 1, averageWeightKg: 75, bodyFatCount: 1, averageBodyFatPercent: 25,
    pairedCount: 0, averageLeanMassKg: null,
  });
  expect(summarizeBodyComposition([], today)).toMatchObject({
    weightCount: 0, bodyFatCount: 0, pairedCount: 0,
    averageWeightKg: null, averageBodyFatPercent: null, averageLeanMassKg: null,
  });
});
