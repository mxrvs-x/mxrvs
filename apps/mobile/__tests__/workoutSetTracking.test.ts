import {
  calculateWorkoutSet, convertSetEntry, describeWorkoutSet, setEntryFromRecord, setVolumeKg,
  trackingDefaults, workoutSetDetails, workoutVolumeKg,
} from "../lib/workoutSetTracking";

const entry = (weight: string, reps: string) => ({ weight, reps, left: "", right: "" });
const simultaneous = trackingDefaults("simultaneous");
const unilateral = trackingDefaults("unilateral");

test.each([
  ["40", "12", 20, 480],
  ["17", "20", 8.5, 340],
] as const)("splits simultaneous load %s without dividing reps", (weight, reps, dumbbell, volume) => {
  const set = calculateWorkoutSet(entry(weight, reps), simultaneous);
  expect(set.reps).toBe(Number(reps));
  expect(workoutSetDetails(set)).toMatchObject({
    dumbbellKg: dumbbell, left: Number(reps), right: Number(reps), volumeKg: volume,
  });
});

test("uses one working dumbbell for alternating curls and every held dumbbell for split squats", () => {
  const curls = calculateWorkoutSet(entry("26", "24"), {
    ...unilateral, dumbbells: 2, load_rule: "working_dumbbell", rep_input: "combined",
  });
  expect(curls).toMatchObject({ reps: 24, weight_kg: 13 });
  expect(workoutSetDetails(curls)).toMatchObject({ left: 12, right: 12, dumbbellKg: 13, combinedKg: 26, volumeKg: 312 });
  const legs = calculateWorkoutSet(entry("13", "20"), {
    ...unilateral, dumbbells: 2, weight_input: "per_dumbbell", rep_input: "combined",
  });
  expect(legs).toMatchObject({ reps: 20, weight_kg: 26 });
  expect(workoutSetDetails(legs)).toMatchObject({ left: 10, right: 10, dumbbellKg: 13, combinedKg: 26, volumeKg: 520 });
});

test("validates odd totals and supports uneven or single-side reps", () => {
  expect(() => calculateWorkoutSet(entry("12.5", "17"), { ...unilateral, rep_input: "combined" })).toThrow(/odd combined/);
  const config = { ...unilateral, rep_input: "separate" } as const;
  const uneven = calculateWorkoutSet({ ...entry("12.5", ""), left: "9", right: "8" }, config);
  expect(workoutSetDetails(uneven)).toMatchObject({ left: 9, right: 8, volumeKg: 212.5 });
  expect(describeWorkoutSet(uneven)).toContain("L 9 / R 8");
  const single = calculateWorkoutSet({ ...entry("12.5", ""), left: "9", right: "0" }, config);
  expect(setVolumeKg(single)).toBe(112.5);
  expect(setEntryFromRecord(uneven)).toEqual({ ...entry("12.5", "17"), left: "9", right: "8" });
});

test("keeps standard and legacy work intact and supports bodyweight", () => {
  const fresh = calculateWorkoutSet(entry("72.55", "8"));
  const barbell = calculateWorkoutSet(entry("82.5", "10"));
  const bodyweight = calculateWorkoutSet(entry("0", "12"));
  const legacy = { reps: 8, weight_kg: 40, set_tracking: null };
  expect(setVolumeKg(fresh)).toBeCloseTo(580.4);
  expect(setVolumeKg(bodyweight)).toBe(0);
  expect(workoutSetDetails(legacy).comparison).toBe("legacy");
  expect(workoutVolumeKg([barbell, legacy, bodyweight])).toBe(1145);
});

test("changing entry preferences preserves the completed measurements", () => {
  const config = { ...unilateral, dumbbells: 2, load_rule: "working_dumbbell", rep_input: "combined" } as const;
  const next = { ...config, rep_input: "per_side", weight_input: "per_dumbbell" } as const;
  const value = entry("25", "20");
  const converted = convertSetEntry(value, config, next);
  expect(converted).toMatchObject({ weight: "12.5", reps: "10" });
  expect(setVolumeKg(calculateWorkoutSet(converted, next))).toBe(setVolumeKg(calculateWorkoutSet(value, config)));
});
