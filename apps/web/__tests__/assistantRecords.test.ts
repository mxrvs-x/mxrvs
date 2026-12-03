import { createClient } from "@supabase/supabase-js";
import { retrieveFitnessRecords } from "../lib/assistantRecords";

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
  expect(url.searchParams.get("order")).toMatch(/^weight_kg\.desc\.nullslast,reps\.desc\.nullslast,workouts\(workout_date\)\.desc/);
  expect(result).toMatchObject([{ matched: 21, complete: true, rows: [{ weight_kg: 65, reps: 5 }] }]);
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

it("retrieves only the latest height and scopes the profile lookup to the signed-in account", async () => {
  const { client, fetchRecords } = database([{ height_cm: 171 }], 3);
  const result = await retrieveFitnessRecords(client, owner, JSON.stringify({ queries: [{ dataset: "profile" }] }));
  const url = new URL(String(fetchRecords.mock.calls[0][0]));
  expect(url.pathname).toBe("/rest/v1/body_stats");
  expect(url.searchParams.get("select")).toBe("height_cm");
  expect(url.searchParams.get("user_id")).toBe(`eq.${owner}`);
  expect(url.searchParams.get("limit")).toBe("1");
  expect(result).toMatchObject([{ complete: true, rows: [{ height_cm: 171 }] }]);
});
