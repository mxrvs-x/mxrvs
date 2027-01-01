import type { SupabaseClient } from "@supabase/supabase-js";
import { describeTrackingConvention, workoutSetDetails, type TrackedSet } from "../../mobile/lib/workoutSetTracking";
import { ACTIVITY_LEVELS, type FitnessPhase } from "../../mobile/lib/fitnessPhases";
import { BMR_EQUATION, estimateTdee } from "../../mobile/lib/personalFitness";
import { readFitnessActivity, readObservedMaintenance, readPersonalFitness } from "../../mobile/lib/personalFitnessData";
import { WEIGH_IN_COLUMNS, WEIGH_IN_CONDITIONS, type WeighInCondition } from "../../mobile/lib/weighIn";
import { isSleepDate, sleepLocalTime, summarizeSleep, type SleepEntry } from "../../mobile/lib/sleep";
import { REST_PLAN, WORKOUT_PLANS } from "../../mobile/lib/workoutPlans";

const MAX_ROWS = 500;
const MAX_DETAILS = 14;
const MAX_SETS_PER_WORKOUT = 20;
const workoutSplits: string[] = [...WORKOUT_PLANS, REST_PLAN].map((plan) => plan.type);

const datasets = {
  workouts: {
    table: "workouts", date: "workout_date", typeColumn: "workout_type",
    types: workoutSplits,
    columns: "workout_date,workout_type,duration_minutes,calories_burned,recovery_energy,recovery_sleep_quality,recovery_soreness,recovery_motivation,recovery_stress,workout_sets(set_number,reps,weight_kg,set_tracking,exercises(name))",
    metrics: ["duration_minutes", "calories_burned", "recovery_energy", "recovery_sleep_quality", "recovery_soreness", "recovery_motivation", "recovery_stress"],
    order: ["created_at", "id"],
  },
  exercise: {
    table: "workout_sets", date: "workouts.workout_date", typeColumn: "workouts.workout_type",
    types: workoutSplits,
    columns: "workout_id,exercise_id,set_number,reps,weight_kg,set_tracking,workouts!inner(workout_date,workout_type),exercises!inner(name)",
    metrics: ["weight_kg", "reps"],
    order: ["created_at", "id"],
  },
  cardio: {
    table: "cardio_sessions", date: "session_date", typeColumn: "cardio_type",
    types: ["walking", "running"],
    columns: "session_date,cardio_type,cardio_source,distance_km,duration_seconds,steps,calories_burned,avg_heart_rate",
    metrics: ["distance_km", "duration_seconds", "steps", "calories_burned", "avg_heart_rate"],
    order: ["created_at", "id"],
  },
  activity: {
    table: "overall_activity", date: "activity_date",
    columns: "activity_date,steps,duration_seconds,calories_burned",
    metrics: ["steps", "duration_seconds", "calories_burned"],
    order: [],
  },
  macros: {
    table: "daily_macro_logs", date: "log_date",
    columns: "log_date,calories,protein_g,carbs_g,fat_g",
    metrics: ["calories", "protein_g", "carbs_g", "fat_g"],
    order: [],
  },
  sleep: {
    table: "sleep_logs", date: "log_date",
    columns: "log_date,time_zone,bedtime_at,sleep_onset_at,onset_approximate,final_wake_at,recorded_total_minutes,awakening_tracking,sleep_awakenings(position,woke_at,woke_approximate,resumed_at,resumed_approximate,resume_type,deduct_from_sleep),sleep_naps(started_at,ended_at)",
    metrics: ["total_sleep_minutes", "overnight_minutes", "deducted_awake_minutes", "nap_minutes"],
    order: [],
  },
  weight: {
    table: "body_weight_logs", date: "date",
    columns: `date,weight_kg,body_fat_percent,${WEIGH_IN_COLUMNS}`,
    metrics: ["weight_kg", "body_fat_percent"],
    order: ["logged_at", "id"],
  },
  profile: {
    table: "body_stats", date: "updated_at",
    columns: "height_cm",
    metrics: [],
    order: ["created_at", "id"],
  },
  creatine: {
    table: "creatine_logs", date: "date",
    columns: "date,grams",
    metrics: ["grams"],
    order: [],
  },
} satisfies Record<string, {
  table: string; date: string; typeColumn?: string; types?: string[];
  columns: string; metrics: string[]; order: string[];
}>;

type Dataset = keyof typeof datasets;
type RecordQuery = {
  dataset: Dataset;
  from?: string;
  through?: string;
  type?: string;
  exercise?: string;
  highest?: string;
  bodyweight_only?: boolean;
  energy_context?: boolean;
  weigh_in_conditions?: Partial<Record<WeighInCondition, boolean>>;
};

export const recordsTool = {
  type: "function",
  function: {
    name: "find_fitness_records",
    description: "Fetch dated fitness records and numeric summaries from the signed-in user's mxrvs history. Request up to five queries, including different date ranges for comparisons.",
    parameters: {
      type: "object",
      required: ["queries"],
      additionalProperties: false,
      properties: {
        queries: {
          type: "array", minItems: 1, maxItems: 5,
          items: {
            type: "object",
            required: ["dataset"],
            additionalProperties: false,
            properties: {
              dataset: { type: "string", enum: Object.keys(datasets), description: "activity is daily pedometer totals. cardio is logged walk/run sessions. exercise is workout sets, including average load across all sets or a named exercise. workouts includes session duration, estimated active calories when available, and recovery scores. sleep filters by stored night date and returns clock times in each log's recorded time zone. profile returns current age, formula sex, height, dated measurements, BMI, lean mass, and estimated BMR. It accepts no date filters." },
              from: { type: "string", description: "Inclusive start date in YYYY-MM-DD. Omit for all historical dates." },
              through: { type: "string", description: "Inclusive end date in YYYY-MM-DD. Omit for all dates." },
              type: { type: "string", description: `Optional workout split (${workoutSplits.join(", ")}; Full Body is full_body) or cardio type (walking, running).` },
              exercise: { type: "string", description: "Optional name filter for the exercise dataset, e.g. bench press. Omit to search sets across all exercises." },
              highest: { type: "string", description: "Optional metric to sort highest first. For an exercise PR use weight_kg (ties by reps), or reps for a rep record. For cardio use distance_km, steps, or duration_seconds. For non-ranked requests omit this field." },
              bodyweight_only: { type: "boolean", description: "For exercise queries only. Set to true when the user specifically asks for sets recorded at 0 kg." },
              energy_context: { type: "boolean", description: "For profile only. Include formula TDEE scenarios, recent activity coverage, and an observed maintenance proxy when the records support it. Use for personalized energy, maintenance or calorie target questions." },
              weigh_in_conditions: {
                type: "object", additionalProperties: false,
                description: "Optional filters for weight only. Use for like-for-like weigh-in comparisons. Each filter requires a recorded true or false value and excludes unknowns.",
                properties: {
                  fasted: { type: "boolean", description: "True for fasted, false for not fasted." },
                  had_fluids: { type: "boolean", description: "True after consuming fluids, false before consuming fluids." },
                  urinated: { type: "boolean", description: "True after urinating, false before urinating." },
                  bowel_movement: { type: "boolean", description: "True after a bowel movement, false before a bowel movement." },
                },
              },
            },
          },
        },
      },
    },
  },
} as const;

function parseQuery(value: unknown): RecordQuery | null {
  if (!value || typeof value !== "object") return null;
  const { dataset, from, through, type, exercise, highest, bodyweight_only, energy_context, weigh_in_conditions } = value as Record<string, unknown>;
  if (typeof dataset !== "string" || !Object.hasOwn(datasets, dataset)) return null;
  const key = dataset as Dataset;
  const config = datasets[key];
  if (key === "profile" && (from !== undefined || through !== undefined)) return null;
  if (from !== undefined && (typeof from !== "string" || !isSleepDate(from))) return null;
  if (through !== undefined && (typeof through !== "string" || !isSleepDate(through))) return null;
  if (from && through && from > through) return null;
  if (type !== undefined && (typeof type !== "string" || !("types" in config) || !config.types.includes(type))) return null;
  let exerciseName: string | undefined;
  if (exercise !== undefined) {
    if (key !== "exercise" || typeof exercise !== "string" || !exercise.trim() || exercise.length > 80) return null;
    exerciseName = exercise.trim();
  }
  if (highest !== undefined && (typeof highest !== "string" || !config.metrics.some((metric) => metric === highest))) return null;
  if (bodyweight_only !== undefined && (key !== "exercise" || typeof bodyweight_only !== "boolean")) return null;
  if (energy_context !== undefined && (key !== "profile" || typeof energy_context !== "boolean")) return null;
  let conditions: RecordQuery["weigh_in_conditions"];
  if (weigh_in_conditions !== undefined) {
    if (key !== "weight" || !weigh_in_conditions || typeof weigh_in_conditions !== "object" || Array.isArray(weigh_in_conditions)) return null;
    conditions = {};
    for (const [field, recorded] of Object.entries(weigh_in_conditions)) {
      const condition = WEIGH_IN_CONDITIONS.find(({ key }) => key === field);
      if (!condition || typeof recorded !== "boolean") return null;
      conditions[condition.key] = recorded;
    }
  }
  return { dataset: key, from, through, type, exercise: exerciseName, highest, bodyweight_only, energy_context, weigh_in_conditions: conditions };
}

type Row = Record<string, unknown>;

function describeSetRow(row: Row) {
  const set = row as TrackedSet;
  const details = workoutSetDetails(set);
  return {
    ...row,
    calculation_version: set.set_tracking?.version ?? null,
    tracking_convention: describeTrackingConvention(set),
    comparison_group: details.comparison,
    comparison_weight_kg: details.comparisonWeight,
    comparison_reps: details.comparisonReps,
    volume_kg: typeof row.weight_kg === "number" && typeof row.reps === "number" ? details.volumeKg : null,
    ...(set.set_tracking && {
      combined_external_load_kg: details.combinedKg,
      weight_per_dumbbell_kg: details.dumbbellKg,
      left_reps: details.left,
      right_reps: details.right,
      reps_per_side: details.left === details.right ? details.left : null,
    }),
  };
}

function compactRows(dataset: Dataset, rows: Row[]): Row[] {
  if (dataset === "exercise") return rows.map(describeSetRow);
  if (dataset === "sleep") return rows.map((row) => {
    const entry = row as SleepEntry;
    const summary = summarizeSleep(entry);
    return {
      ...row,
      total_sleep_minutes: summary.total, total_kind: summary.totalLabel, overnight_minutes: summary.overnight,
      deducted_awake_minutes: summary.awake, nap_minutes: summary.naps, awakenings_reported: summary.awakenings,
    };
  });
  if (dataset === "workouts") return rows.map(({ workout_sets, ...row }) => {
    const sets = Array.isArray(workout_sets) ? workout_sets : [];
    const shown = sets.slice(0, MAX_SETS_PER_WORKOUT).map(describeSetRow);
    return {
      ...row,
      sets: shown,
      sets_truncated: sets.length > MAX_SETS_PER_WORKOUT,
      volume_kg: sets.length <= MAX_SETS_PER_WORKOUT && shown.every((set) => set.volume_kg !== null)
        ? shown.reduce((total, set) => total + (set.volume_kg ?? 0), 0) : null,
    };
  });
  return rows;
}

function localizeSleepDetails(row: Row) {
  const {
    bedtime_at, sleep_onset_at, final_wake_at, sleep_awakenings, sleep_naps,
    ...details
  } = row as SleepEntry & Row;
  const local = (timestamp: string | null) => {
    if (!timestamp || !details.time_zone) return null;
    try {
      return sleepLocalTime(timestamp, details.time_zone);
    } catch {
      return null;
    }
  };

  return {
    ...details,
    bedtime_local: local(bedtime_at),
    sleep_onset_local: local(sleep_onset_at),
    final_wake_local: local(final_wake_at),
    awakenings: sleep_awakenings.map(({ woke_at, resumed_at, ...awakening }) => ({
      ...awakening,
      woke_local: local(woke_at),
      resumed_local: local(resumed_at),
    })),
    naps: sleep_naps.map(({ started_at, ended_at }) => ({
      started_local: local(started_at),
      ended_local: local(ended_at),
    })),
  };
}

function summarizeMetrics(rows: Row[], metrics: readonly string[]) {
  return Object.fromEntries(metrics.flatMap((key) => {
    const values = rows.map((row) => row[key]).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
    if (!values.length) return [];
    const total = values.reduce((sum, value) => sum + value, 0);
    return [[key, { count: values.length, sum: Math.round(total * 100) / 100, average: Math.round(total / values.length * 100) / 100, min: Math.min(...values), max: Math.max(...values) }]];
  }));
}

function summarizeSetLoads(rows: Row[]) {
  const loads = rows.map(({ comparison_weight_kg: load, volume_kg }) => ({
    loaded_weight_kg: typeof load === "number" && load > 0 ? load : null,
    volume_kg,
  }));
  return summarizeMetrics(loads, ["loaded_weight_kg", "volume_kg"]);
}

function groupComparableSets(rows: Row[]) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const exercise = row.exercises as { name?: string } | null;
    const key = [exercise?.name, row.comparison_group].join(" · ");
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

function dailyCoverage(dataset: Dataset, rows: Row[], input: RecordQuery, complete: boolean) {
  if (input.highest || !["activity", "macros", "sleep", "weight", "creatine"].includes(dataset)) return;
  const column = datasets[dataset].date;
  const observed = new Set(rows.map((row) => row[column]));
  if (input.weigh_in_conditions) return { daysWithMatchingRecords: observed.size };
  let missingDates: string[] | undefined;
  if (complete && input.from && input.through) {
    const start = Date.parse(input.from);
    const end = Date.parse(input.through);
    const dayMs = 86_400_000;
    if (end - start < 62 * dayMs) {
      missingDates = [];
      for (let date = start; date <= end; date += dayMs) {
        const key = new Date(date).toISOString().slice(0, 10);
        if (!observed.has(key)) missingDates.push(key);
      }
    }
  }
  return { daysWithRecords: observed.size, missingDates };
}

async function loadRecords(client: SupabaseClient, userId: string, input: RecordQuery) {
  const config = datasets[input.dataset];
  const databaseRanked = Boolean(input.highest && input.dataset !== "sleep" && input.dataset !== "exercise");
  const limit = databaseRanked ? MAX_DETAILS : MAX_ROWS;
  let query = client.from(config.table).select(config.columns, { count: "exact" }).eq("user_id", userId);
  if (input.dataset === "sleep") query = query.eq("is_primary_night_log", true);
  if (input.from) query = query.gte(config.date, input.from);
  if (input.through) query = query.lte(config.date, input.through);
  if (input.type && "typeColumn" in config) query = query.eq(config.typeColumn, input.type);
  if (input.exercise) {
    const name = input.exercise.replace(/[\\%_*]/g, "\\$&").replace(/\s+/g, "%");
    query = query.ilike("exercises.name", `%${name}%`);
  }
  if (input.bodyweight_only) query = query.eq("weight_kg", 0);
  if (input.weigh_in_conditions) {
    for (const [field, recorded] of Object.entries(input.weigh_in_conditions)) {
      query = query.eq(field, recorded);
    }
  }
  if (input.dataset === "workouts") {
    query = query.order("set_number", { referencedTable: "workout_sets" })
      .order("id", { referencedTable: "workout_sets" })
      .limit(MAX_SETS_PER_WORKOUT + 1, { referencedTable: "workout_sets" });
  }
  if (input.highest && databaseRanked) {
    query = query.order(input.highest, { ascending: false, nullsFirst: false });
  }
  const dateOrder = input.dataset === "exercise" ? "workouts(workout_date)" : config.date;
  query = query.order(dateOrder, { ascending: false, nullsFirst: false });
  for (const column of config.order) query = query.order(column, { ascending: false, nullsFirst: false });

  const { data, count, error } = await query.limit(limit).overrideTypes<Row[], { merge: false }>();
  if (error) return { query: input, error: "Could not read these records." };
  const rows = compactRows(input.dataset, data ?? []);
  const matched = count ?? rows.length;
  const complete = databaseRanked || matched <= rows.length;
  const dailyRows = input.dataset === "weight" && !input.highest
    ? rows.filter((row, index) => index === 0 || row.date !== rows[index - 1].date)
    : rows;
  const metric = input.highest;
  const groups = input.dataset === "exercise" ? groupComparableSets(rows) : undefined;
  const ranked = metric && groups
    ? Array.from(groups.values(), (group) => [...group].sort((a, b) => {
      const reps = Number(b.comparison_reps) - Number(a.comparison_reps);
      const load = Number(b.comparison_weight_kg) - Number(a.comparison_weight_kg);
      return metric === "reps" ? reps || load : load || reps;
    })[0])
    : metric && !databaseRanked
      ? rows.filter((row) => typeof row[metric] === "number").sort((a, b) => Number(b[metric]) - Number(a[metric]))
      : dailyRows;
  const details = ranked.slice(0, input.dataset === "workouts" ? 5 : MAX_DETAILS);
  return {
    query: input,
    matched,
    rowsExamined: rows.length,
    complete,
    coverage: dailyCoverage(input.dataset, rows, input, complete),
    weighInConditionCoverage: input.dataset === "weight" && !input.highest ? Object.fromEntries(
      WEIGH_IN_CONDITIONS.map(({ key }) => {
        const yes = dailyRows.filter((row) => row[key] === true).length;
        const no = dailyRows.filter((row) => row[key] === false).length;
        return [key, { yes, no, unknown: dailyRows.length - yes - no }];
      }),
    ) : undefined,
    summaryByConvention: groups && !input.highest ? Object.fromEntries(
      [...groups].map(([key, group]) => [key, { sets: group.length, ...summarizeSetLoads(group) }]),
    ) : undefined,
    summary: input.highest ? undefined : groups
      ? groups.size === 1 && rows.every((row) => row.calculation_version === null)
        ? { ...summarizeMetrics(dailyRows, config.metrics), ...summarizeSetLoads(rows) }
        : summarizeMetrics(dailyRows, ["volume_kg"])
      : summarizeMetrics(dailyRows, config.metrics),
    detailRowsShown: details.length,
    rows: input.dataset === "sleep" ? details.map(localizeSleepDetails) : details,
  };
}

async function loadPersonalRecords(
  client: SupabaseClient, userId: string, query: RecordQuery, today?: string, phase?: FitnessPhase | "unavailable",
) {
  const [person, activity, observed] = await Promise.all([
    readPersonalFitness(client, userId, today),
    query.energy_context ? readFitnessActivity(client, userId, today) : null,
    query.energy_context ? readObservedMaintenance(client, userId, today) : null,
  ]);
  const bmr = person.bmr;
  const scenarios = query.energy_context && bmr !== null
    ? ACTIVITY_LEVELS.map(({ label, factor }) => {
      const tdee = estimateTdee(bmr, factor);
      return { label, multiplier: factor, estimated_tdee_kcal: tdee,
        saved_target_minus_tdee_kcal: phase && phase !== "unavailable" ? phase.target_calories - tdee : null };
    }) : undefined;
  return {
    query, as_of: today, complete: true,
    rows: [{
      age_years: person.age, sex_used_by_formula: person.formulaSex, height_cm: person.heightCm,
      latest_weight_kg: person.weightKg, latest_weight_date: person.weightDate,
      latest_body_fat_percent: person.bodyFatPercent, latest_body_fat_date: person.bodyFatDate,
      bmi: person.bmi, estimated_lean_mass_kg: person.leanMassKg, estimated_lean_mass_date: person.bodyFatDate,
      body_composition_30_days: person.bodyComposition, reference_weight_kg: person.referenceWeightKg,
      latest_weight_differs_from_average: person.latestWeightDiffersFromAverage,
      bmr_equation: BMR_EQUATION, estimated_bmr_kcal: person.bmr === null ? null : Math.round(person.bmr),
      supported_age_range_for_bmr: [19, 78],
    }],
    energy_context: query.energy_context ? { activity, observed, scenarios } : undefined,
  };
}

export async function retrieveFitnessRecords(
  client: SupabaseClient, userId: string, args: string, today?: string, phase?: FitnessPhase | "unavailable",
) {
  let queries: unknown;
  try {
    if (args.length <= 6_000) queries = JSON.parse(args)?.queries;
  } catch {
    return { error: "Invalid records query." };
  }
  if (!Array.isArray(queries) || queries.length < 1 || queries.length > 5) return { error: "Invalid records query." };

  return Promise.all(queries.map(async (value) => {
    const query = parseQuery(value);
    if (!query) return { error: "Invalid records query." };
    try {
      return query.dataset === "profile"
        ? await loadPersonalRecords(client, userId, query, today, phase)
        : await loadRecords(client, userId, query);
    } catch {
      return { query, error: "Could not read these records." };
    }
  }));
}
