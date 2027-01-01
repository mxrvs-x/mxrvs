import { createClient } from "@supabase/supabase-js";
import { retrieveFitnessRecords } from "../lib/assistantRecords";
import { readObservedMaintenance } from "../../mobile/lib/personalFitnessData";

const owner = "d8e50c67-b39c-4d2c-8ee5-ed5b53b454c8";

function database(rows: unknown[], count = rows.length) {
  const fetchRecords = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>().mockImplementation(async () => Response.json(rows, {
    headers: { "Content-Range": `0-${rows.length - 1}/${count}` },
  }));
  const client = createClient("https://db.example", "publishable-key", {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: fetchRecords },
  });
  return { client, fetchRecords };
}

it("filters for Full Body workout sessions", async () => {
  const { client, fetchRecords } = database([
    { workout_date: "2026-12-03", workout_type: "full_body", duration_minutes: 45 },
  ]);
  const result = await retrieveFitnessRecords(client, owner, JSON.stringify({
    queries: [{ dataset: "workouts", type: "full_body" }],
  }));

  const url = new URL(String(fetchRecords.mock.calls[0][0]));
  expect(url.searchParams.get("workout_type")).toBe("eq.full_body");
  expect(result).toMatchObject([{ rows: [{ workout_type: "full_body" }] }]);
});

it("ranks weight before reps and scopes exercise sets and joined dates correctly", async () => {
  const { client, fetchRecords } = database([{
    weight_kg: 65, reps: 5, set_number: 1, exercises: { name: "Barbell Bench Press" },
    workouts: { workout_date: "2026-11-26", workout_type: "push" },
  }], 21);
  const result = await retrieveFitnessRecords(client, owner, JSON.stringify({
    queries: [{ dataset: "exercise", exercise: "bench press", from: "2026-11-01", highest: "weight_kg" }],
  }));

  const [resource, options] = fetchRecords.mock.calls[0];
  const url = new URL(String(resource));
  expect(url.pathname).toBe("/rest/v1/workout_sets");
  expect(options?.method).toBe("GET");
  expect(url.searchParams.get("user_id")).toBe(`eq.${owner}`);
  expect(url.searchParams.get("workouts.workout_date")).toBe("gte.2026-11-01");
  expect(url.searchParams.get("exercises.name")).toBe("ilike.%bench%press%");
  expect(url.searchParams.get("order")).toMatch(/^workouts\(workout_date\)\.desc/);
  expect(result).toMatchObject([{ matched: 21, complete: false, rows: [{ weight_kg: 65, reps: 5 }] }]);
});

it("uses the app sleep calculation and rejects unlisted query fields used as metrics", async () => {
  const { client, fetchRecords } = database([{
    log_date: "2026-11-25", time_zone: "Asia/Manila", bedtime_at: "2026-11-25T13:45:00+00:00", onset_approximate: false,
    sleep_onset_at: "2026-11-25T14:00:00+00:00", final_wake_at: "2026-11-25T22:00:00+00:00",
    recorded_total_minutes: null, awakening_tracking: "complete",
    sleep_naps: [{ started_at: "2026-11-26T04:00:00+00:00", ended_at: "2026-11-26T04:20:00+00:00" }],
    sleep_awakenings: [{
      woke_at: "2026-11-25T19:00:00+00:00", resumed_at: "2026-11-25T19:30:00+00:00",
      deduct_from_sleep: true,
    }],
  }]);
  const result = await retrieveFitnessRecords(client, owner, JSON.stringify({
    queries: [{ dataset: "sleep", from: "2026-11-25", through: "2026-11-25" }, { dataset: "cardio", highest: "user_id" }],
  }));

  expect(result).toMatchObject([
    { summary: { total_sleep_minutes: { average: 470 }, overnight_minutes: { average: 450 } }, rows: [{
      log_date: "2026-11-25", time_zone: "Asia/Manila", bedtime_local: "2026-11-25 21:45",
      sleep_onset_local: "2026-11-25 22:00", final_wake_local: "2026-11-26 06:00",
      deducted_awake_minutes: 30,
      awakenings: [{ woke_local: "2026-11-26 03:00", resumed_local: "2026-11-26 03:30" }],
      naps: [{ started_local: "2026-11-26 12:00", ended_local: "2026-11-26 12:20" }],
    }] },
    { error: "Invalid records query." },
  ]);
  expect(fetchRecords).toHaveBeenCalledTimes(1);
  expect(new URL(String(fetchRecords.mock.calls[0][0])).searchParams.getAll("log_date"))
    .toEqual(["gte.2026-11-25", "lte.2026-11-25"]);
  expect(JSON.stringify(result)).not.toContain("+00:00");
});

it("keeps legacy and per-side progress separate and exposes normalized load, reps, and volume", async () => {
  const tracking = { version: 1, mode: "unilateral", dumbbells: 2, load_rule: "working_dumbbell",
    weight_input: "combined", rep_input: "separate" };
  const exercises = { name: "Dumbbell curls" };
  const { client } = database([
    { reps: 24, weight_kg: 26, set_tracking: null, exercises },
    { reps: 19, weight_kg: 13, set_tracking: { ...tracking, left_reps: 10, right_reps: 9 }, exercises },
    { reps: 16, weight_kg: 14, set_tracking: { ...tracking, left_reps: 8, right_reps: 8 }, exercises },
  ]);
  const [summary, ranked] = await retrieveFitnessRecords(client, owner, JSON.stringify({
    queries: [{ dataset: "exercise" }, { dataset: "exercise", highest: "weight_kg" }],
  })) as unknown[];
  expect(summary).toMatchObject({
    summary: { volume_kg: { sum: 1095 } },
    summaryByConvention: {
      "Dumbbell curls · legacy": { sets: 1 },
      "Dumbbell curls · unilateral:2:working_dumbbell": { sets: 2, loaded_weight_kg: { average: 13.5 } },
    },
    rows: expect.arrayContaining([
      expect.objectContaining({ weight_per_dumbbell_kg: 13, combined_external_load_kg: 26, left_reps: 10, right_reps: 9, volume_kg: 247 }),
    ]),
  });
  expect(ranked).toMatchObject({ complete: true, rows: [
    { calculation_version: null, comparison_weight_kg: 26 },
    { calculation_version: 1, comparison_weight_kg: 14, comparison_reps: 8 },
  ] });
});

it("uses the timezone of each sleep log and keeps duration across a daylight saving change", async () => {
  const base = {
    log_date: "2026-03-07", bedtime_at: null, sleep_onset_at: "2026-03-08T03:00:00Z",
    final_wake_at: "2026-03-08T10:00:00Z", recorded_total_minutes: null,
    awakening_tracking: "complete", sleep_awakenings: [], sleep_naps: [],
  };
  const { client } = database([
    { ...base, time_zone: "America/New_York" },
    { ...base, time_zone: "Asia/Manila" },
    { ...base, time_zone: "unknown/zone" },
  ]);
  const result = await retrieveFitnessRecords(client, owner, JSON.stringify({ queries: [{ dataset: "sleep" }] }));

  expect(result).toMatchObject([{ rows: [
    { sleep_onset_local: "2026-03-07 22:00", final_wake_local: "2026-03-08 06:00", overnight_minutes: 420 },
    { sleep_onset_local: "2026-03-08 11:00", final_wake_local: "2026-03-08 18:00", overnight_minutes: 420 },
    { sleep_onset_local: null, final_wake_local: null, overnight_minutes: 420 },
  ] }]);
});

it("calculates average load across exercises, distinguishing zero and missing weights", async () => {
  const { client, fetchRecords } = database([
    { weight_kg: 40, reps: 10 },
    { weight_kg: 50, reps: 8 },
    { weight_kg: 0, reps: 12 },
    { weight_kg: null, reps: 8 },
  ]);
  const result = await retrieveFitnessRecords(client, owner, JSON.stringify({
    queries: [{ dataset: "exercise", from: "2026-11-22", through: "2026-11-28" }],
  }));
  const url = new URL(String(fetchRecords.mock.calls[0][0]));
  expect(url.pathname).toBe("/rest/v1/workout_sets");
  expect(url.searchParams.get("exercises.name")).toBeNull();
  expect(url.searchParams.getAll("workouts.workout_date")).toEqual(["gte.2026-11-22", "lte.2026-11-28"]);
  expect(result).toMatchObject([{
    matched: 4, complete: true,
    summary: {
      weight_kg: { count: 3, average: 30 },
      loaded_weight_kg: { count: 2, average: 45 },
      volume_kg: { count: 3, sum: 800 },
    },
  }]);
});

it("reports missing weigh-in dates and averages the latest entry per day", async () => {
  const { client, fetchRecords } = database([
    { date: "2026-11-24", weight_kg: 72 },
    { date: "2026-11-24", weight_kg: 74 },
    { date: "2026-11-22", weight_kg: 70 },
  ]);
  const result = await retrieveFitnessRecords(client, owner, JSON.stringify({
    queries: [{ dataset: "weight", from: "2026-11-22", through: "2026-11-24" }],
  }));
  const url = new URL(String(fetchRecords.mock.calls[0][0]));
  expect(url.searchParams.get("order")).toMatch(/^date\.desc\.nullslast,logged_at\.desc\.nullslast/);
  expect(result).toMatchObject([{
    matched: 3,
    coverage: { daysWithRecords: 2, missingDates: ["2026-11-23"] },
    summary: { weight_kg: { count: 2, average: 71 } },
    rows: [{ weight_kg: 72 }, { weight_kg: 70 }],
  }]);
});

it("derives current age and BMI without exposing birth date to HERA", async () => {
  const { client, fetchRecords } = database([]);
  let birth = "1996-12-31";
  fetchRecords.mockImplementation(async (resource) => {
    const url = new URL(String(resource));
    if (url.pathname.endsWith("/body_stats")) {
      return Response.json([{ id: "stats", height_cm: 171, date_of_birth: birth, gender: "Private", biological_sex: "female" }]);
    }
    if (url.searchParams.has("is_daily_log")) {
      return Response.json([
        { date: "2026-12-30", weight_kg: 72.5, body_fat_percent: null },
        { date: "2026-12-20", weight_kg: 71, body_fat_percent: 22.8 },
      ]);
    }
    const bodyFat = url.searchParams.has("body_fat_percent");
    return Response.json(bodyFat
      ? [{ date: "2026-12-20", weight_kg: 71, body_fat_percent: 22.8 }]
      : [{ date: "2026-12-30", weight_kg: 72.5, body_fat_percent: null }]);
  });
  const args = JSON.stringify({ queries: [{ dataset: "profile" }] });
  const result = await retrieveFitnessRecords(client, owner, args, "2026-12-31");
  expect(result).toMatchObject([{ complete: true, rows: [{
    age_years: 30, height_cm: 171, latest_weight_kg: 72.5, latest_weight_date: "2026-12-30",
    latest_body_fat_date: "2026-12-20", latest_body_fat_percent: 22.8, bmi: 24.79,
    estimated_lean_mass_kg: 54.81, estimated_bmr_kcal: 1475,
    reference_weight_kg: 71.75, latest_weight_differs_from_average: true,
    body_composition_30_days: { averageWeightKg: 71.75, averageBodyFatPercent: 22.8, weightCount: 2, bodyFatCount: 1, pairedCount: 1 },
  }] }]);
  expect(JSON.stringify(result)).not.toMatch(/1996-12-31|Private|date_of_birth/);
  for (const [resource] of fetchRecords.mock.calls) {
    const url = new URL(String(resource));
    expect(url.searchParams.get("user_id")).toBe(`eq.${owner}`);
    if (url.searchParams.has("is_daily_log")) {
      expect(url.searchParams.get("is_daily_log")).toBe("eq.true");
      expect(url.searchParams.getAll("date")).toEqual(["gte.2026-12-01", "lte.2026-12-30"]);
    } else {
      expect(url.searchParams.get("limit")).toBe("1");
    }
  }
  birth = "";
  expect(await retrieveFitnessRecords(client, owner, args, "2026-12-31"))
    .toMatchObject([{ rows: [{ age_years: null, estimated_bmr_kcal: null }] }]);
});

it("retrieves weigh-in conditions and notes while counting historical unknowns separately", async () => {
  const { client, fetchRecords } = database([
    { date: "2026-12-15", weight_kg: 72, fasted: true, had_fluids: false, urinated: true, bowel_movement: false, weigh_in_notes: "After a deload" },
    { date: "2026-12-14", weight_kg: 73, fasted: null, had_fluids: null, urinated: null, bowel_movement: null, weigh_in_notes: null },
  ]);
  const result = await retrieveFitnessRecords(client, owner, JSON.stringify({ queries: [{ dataset: "weight" }] }));
  expect(result).toMatchObject([{
    summary: { weight_kg: { count: 2, average: 72.5 } },
    weighInConditionCoverage: { had_fluids: { yes: 0, no: 1, unknown: 1 } },
    rows: [{ fasted: true, had_fluids: false, weigh_in_notes: "After a deload" }, { fasted: null }],
  }]);
  expect(new URL(String(fetchRecords.mock.calls[0][0])).searchParams.get("select")).toContain("weigh_in_notes");
});

it("filters comparable weigh-ins by recorded conditions without treating unknowns as false", async () => {
  const { client, fetchRecords } = database([{ date: "2026-12-15", weight_kg: 72, fasted: true, had_fluids: false }]);
  const args = JSON.stringify({ queries: [
    { dataset: "weight", weigh_in_conditions: { fasted: true, had_fluids: false } },
    { dataset: "weight", weigh_in_conditions: { fasted: null } },
    { dataset: "sleep", weigh_in_conditions: { fasted: true } },
  ] });
  const result = await retrieveFitnessRecords(client, owner, args);
  expect(result).toMatchObject([
    { coverage: { daysWithMatchingRecords: 1 } },
    { error: "Invalid records query." },
    { error: "Invalid records query." },
  ]);
  const params = new URL(String(fetchRecords.mock.calls[0][0])).searchParams;
  expect(params.get("fasted")).toBe("eq.true");
  expect(params.get("had_fluids")).toBe("eq.false");
  expect(params.get("user_id")).toBe(`eq.${owner}`);
  expect(fetchRecords).toHaveBeenCalledTimes(1);
});

it("requires complete calorie coverage and stable endpoint weigh-ins for observed maintenance", async () => {
  const { client, fetchRecords } = database([]);
  const day = (index: number) => `2026-12-${String(index + 1).padStart(2, "0")}`;
  const intake = Array.from({ length: 28 }, (_, index) => ({ log_date: day(index), calories: 2300 }));
  let weights = Array.from({ length: 28 }, (_, index) => ({ date: day(index), weight_kg: 73 }));
  fetchRecords.mockImplementation(async (resource) => Response.json(
    String(resource).includes("daily_macro_logs") ? intake : weights,
  ));

  await expect(readObservedMaintenance(client, owner, "2026-12-29"))
    .resolves.toMatchObject({ calorieDays: 28, averageIntakeAtStableWeight: 2300 });
  weights = weights.map((row, index) => ({ ...row, weight_kg: index < 21 ? 73 : 71 }));
  await expect(readObservedMaintenance(client, owner, "2026-12-29"))
    .resolves.toMatchObject({ averageIntakeAtStableWeight: null });
  intake.pop();
  await expect(readObservedMaintenance(client, owner, "2026-12-29"))
    .resolves.toMatchObject({ calorieDays: 27, averageIntakeAtStableWeight: null });
});
