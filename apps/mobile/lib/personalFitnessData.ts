import type { SupabaseClient } from "@supabase/supabase-js";
import { toLocalDateKey } from "./dates";
import { PHASE_COLUMNS, type FitnessPhase } from "./fitnessPhases";
import type { MacroContext } from "./macronutrients";
import {
  ageOnDate, calculateBmi, calculateBmr, calculateLeanMass, EMPTY_PERSONAL,
  parsePersonalInformation, validBodyFat, validHeight, validWeight, type PersonalInformation,
} from "./personalFitness";

export type FitnessBodyStats = PersonalInformation & { id: string; height_cm: number | null };
const columns = "id,height_cm,date_of_birth,gender,biological_sex";

export async function readFitnessBodyStats(client: SupabaseClient, userId: string) {
  const { data, error } = await client.from("body_stats").select(columns)
    .eq("user_id", userId).order("created_at", { ascending: false, nullsFirst: false })
    .order("id", { ascending: false }).limit(1).maybeSingle().overrideTypes<FitnessBodyStats>();
  if (error) throw error;
  return data;
}

export async function saveFitnessBodyStats(
  client: SupabaseClient, userId: string, changes: { personal: PersonalInformation } | { height: number },
) {
  const { data: { user } } = await client.auth.getUser();
  if (user?.id !== userId) throw new Error("Sign in again to update your profile.");
  const args = "personal" in changes
    ? { p_personal: parsePersonalInformation(changes.personal), p_user_id: userId }
    : { p_height_cm: changes.height, p_user_id: userId };
  const { data, error } = await client.rpc("update_fitness_body_stats", args)
    .select(columns).single().overrideTypes<FitnessBodyStats>();
  if (error || !data) throw new Error("Couldn’t save your profile. Check your connection and try again.");
  return data;
}

export async function readCurrentFitnessPhase(client: SupabaseClient, userId: string, today: string) {
  const { data, error } = await client.from("fitness_phases").select(PHASE_COLUMNS)
    .eq("user_id", userId).lte("start_date", today).order("start_date", { ascending: false })
    .limit(1).maybeSingle().overrideTypes<FitnessPhase>();
  if (error) throw error;
  return data;
}

export async function readLatestLoggedWeightKg(
  client: SupabaseClient, userId: string, date: string, signal: AbortSignal,
) {
  const { data, error } = await client.from("body_weight_logs").select("weight_kg")
    .eq("user_id", userId).lte("date", date).gt("weight_kg", 0).lte("weight_kg", 500)
    .order("date", { ascending: false }).order("logged_at", { ascending: false }).order("id", { ascending: false })
    .limit(1).abortSignal(signal).maybeSingle();
  if (error) throw error;
  return validWeight(data?.weight_kg) ? data.weight_kg : null;
}

type BodyCompositionRow = { date: string; weight_kg: number | null; body_fat_percent: number | null };
const BODY_COMPOSITION_DAYS = 30;

export function summarizeBodyComposition(rows: BodyCompositionRow[], today: string) {
  const from = earlierDay(today, BODY_COMPOSITION_DAYS);
  const through = earlierDay(today, 1);
  const weights: number[] = [];
  const bodyFats: number[] = [];
  const leanMasses: number[] = [];
  for (const row of rows) {
    if (row.date < from || row.date > through) continue;
    if (validWeight(row.weight_kg)) weights.push(row.weight_kg);
    if (validBodyFat(row.body_fat_percent)) bodyFats.push(row.body_fat_percent);
    if (validWeight(row.weight_kg) && validBodyFat(row.body_fat_percent)) {
      leanMasses.push(row.weight_kg * (1 - row.body_fat_percent / 100));
    }
  }

  const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  return {
    from, through, weightCount: weights.length, bodyFatCount: bodyFats.length, pairedCount: leanMasses.length,
    averageWeightKg: average(weights), averageBodyFatPercent: average(bodyFats), averageLeanMassKg: average(leanMasses),
  };
}

export type BodyCompositionWindow = ReturnType<typeof summarizeBodyComposition>;

export async function readPersonalFitness(client: SupabaseClient, userId: string, today = toLocalDateKey()) {
  const logs = () => client.from("body_weight_logs").select("date,weight_kg,body_fat_percent")
    .eq("user_id", userId).lte("date", today).order("logged_at", { ascending: false })
    .order("id", { ascending: false }).limit(1);
  const [stats, weight, bodyFat, recent] = await Promise.all([
    readFitnessBodyStats(client, userId),
    logs().gt("weight_kg", 0).lte("weight_kg", 500).maybeSingle(),
    logs().gt("body_fat_percent", 0).lt("body_fat_percent", 100).maybeSingle(),
    client.from("body_weight_logs").select("date,weight_kg,body_fat_percent")
      .eq("user_id", userId).eq("is_daily_log", true)
      .gte("date", earlierDay(today, BODY_COMPOSITION_DAYS)).lte("date", earlierDay(today, 1)),
  ]);
  if (weight.error || bodyFat.error || recent.error) throw weight.error ?? bodyFat.error ?? recent.error;
  const { date_of_birth, gender, biological_sex } = stats ?? EMPTY_PERSONAL;
  const age = ageOnDate(date_of_birth, today);
  const height = validHeight(stats?.height_cm) ? stats.height_cm : null;
  const weightKg = weight.data?.weight_kg ?? null;
  const bodyFatPercent = bodyFat.data?.body_fat_percent ?? null;
  const bodyComposition = summarizeBodyComposition(recent.data ?? [], today);
  const referenceWeightKg = bodyComposition.averageWeightKg ?? weightKg;
  const latestWeightDiffersFromAverage = weightKg !== null && bodyComposition.averageWeightKg !== null &&
    Math.abs(weightKg - bodyComposition.averageWeightKg) / bodyComposition.averageWeightKg >= 0.01;
  return {
    userId, dateOfBirth: date_of_birth, gender, formulaSex: biological_sex, age, heightCm: height,
    weightKg, weightDate: weight.data?.date ?? null,
    bodyFatPercent, bodyFatDate: bodyFat.data?.date ?? null,
    bmi: calculateBmi(weightKg, height),
    leanMassKg: calculateLeanMass(bodyFat.data?.weight_kg, bodyFatPercent),
    bodyComposition, referenceWeightKg, latestWeightDiffersFromAverage,
    bmr: calculateBmr(referenceWeightKg, height, age, biological_sex),
  };
}

export type PersonalFitness = Awaited<ReturnType<typeof readPersonalFitness>>;

function earlierDay(today: string, days: number) {
  const date = new Date(today + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export async function readFitnessActivity(client: SupabaseClient, userId: string, today = toLocalDateKey()) {
  const days = 30;
  const from = earlierDay(today, days);
  const through = earlierDay(today, 1);
  const [daily, workouts, cardio] = await Promise.all([
    client.from("overall_activity").select("steps", { count: "exact" })
      .eq("user_id", userId).gte("activity_date", from).lte("activity_date", through),
    client.from("workouts").select("duration_minutes", { count: "exact" }).neq("workout_type", "rest")
      .eq("user_id", userId).gte("workout_date", from).lte("workout_date", through),
    client.from("cardio_sessions").select("duration_seconds,distance_km,cardio_type", { count: "exact" })
      .eq("user_id", userId).gte("session_date", from).lte("session_date", through),
  ]);
  const steps = daily.error ? [] : (daily.data ?? []).map(({ steps }) => steps);
  const walks = cardio.count === cardio.data?.length ? cardio.data.filter((row) => row.cardio_type === "walking") : null;
  return {
    from, through, days, loggedStepDays: daily.error ? null : daily.count,
    averageSteps: steps.length && steps.length === daily.count
      ? Math.round(steps.reduce((sum, value) => sum + value, 0) / steps.length) : null,
    workouts: workouts.error ? null : workouts.count,
    workoutMinutes: workouts.count && workouts.count === workouts.data?.length &&
      workouts.data.every((row) => typeof row.duration_minutes === "number")
      ? workouts.data.reduce((sum, row) => sum + row.duration_minutes, 0) : null,
    cardio: cardio.error ? null : cardio.count,
    cardioMinutes: cardio.count && cardio.count === cardio.data?.length
      ? Math.round(cardio.data.reduce((sum, row) => sum + row.duration_seconds, 0) / 60) : null,
    walkingKm: walks?.length ? Number(walks.reduce((sum, row) => sum + row.distance_km, 0).toFixed(1)) : null,
    walkingMinutes: walks?.length ? Math.round(walks.reduce((sum, row) => sum + row.duration_seconds, 0) / 60) : null,
  };
}

export type FitnessActivity = Awaited<ReturnType<typeof readFitnessActivity>>;

export function fitnessMacroContext(
  profile: PersonalFitness | null, activity: FitnessActivity | null,
  weightKg = profile?.referenceWeightKg ?? null,
): MacroContext {
  const window = profile && weightKg !== null && profile.referenceWeightKg === weightKg ? profile.bodyComposition : undefined;
  return {
    weightKg, age: profile?.age ?? null, leanMassKg: window?.averageLeanMassKg ?? null,
    bodyComposition: window, workouts: activity?.workouts,
    cardioMinutes: activity?.cardioMinutes, averageSteps: activity?.averageSteps,
  };
}

export function describeBodyComposition(profile: PersonalFitness) {
  const { bodyComposition: window } = profile;
  const format = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  const summary = (value: number | null, count: number, label: string, unit: string, sample: string) => {
    if (value === null) return `No ${label} readings in the window.`;
    if (count === 1) return `${format(value)}${unit} ${label} (1 ${sample}).`;
    return `${format(value)}${unit} average ${label} (${count} ${sample}s).`;
  };
  const latestWeight = profile.weightKg === null ? "" : `Latest weight ${format(profile.weightKg)} kg (${profile.weightDate}).`;
  return [
    "Last 30 completed days.",
    summary(window.averageWeightKg, window.weightCount, "weight", " kg", "weigh-in"),
    summary(window.averageBodyFatPercent, window.bodyFatCount, "body fat", "%", "reading"),
    window.pairedCount ? summary(window.averageLeanMassKg, window.pairedCount, "estimated lean mass", " kg", "paired weigh-in") : "",
    latestWeight,
    !window.weightCount && profile.weightKg !== null ? "Using the latest logged weight as the reference." : "",
    profile.latestWeightDiffersFromAverage ? "Latest weight differs from the 30-day reference by at least 1%." : "",
  ].filter(Boolean).join(" ");
}

export function describeFitnessActivity(activity: FitnessActivity) {
  const steps = activity.averageSteps === null ? "" : `, ${activity.averageSteps.toLocaleString()} steps on average on logged days`;
  const workoutTime = activity.workoutMinutes === null ? "" : `, ${activity.workoutMinutes} min`;
  const cardioTime = activity.cardioMinutes === null ? "" : `, ${activity.cardioMinutes} min`;
  const walking = activity.walkingMinutes === null ? "" : `, including ${activity.walkingMinutes} min walking`;
  const distance = activity.walkingKm === null ? "" : ` (${activity.walkingKm} km)`;
  return `Last ${activity.days} completed days · ${activity.loggedStepDays ?? "?"} days with steps${steps} · ${activity.workouts ?? "?"} logged workouts${workoutTime} · ${activity.cardio ?? "?"} logged cardio sessions${cardioTime}${walking}${distance}.`;
}

export async function readObservedMaintenance(client: SupabaseClient, userId: string, today = toLocalDateKey()) {
  const from = earlierDay(today, 28);
  const through = earlierDay(today, 1);
  const [intake, weights] = await Promise.all([
    client.from("daily_macro_logs").select("log_date,calories")
      .eq("user_id", userId).gte("log_date", from).lte("log_date", through).gt("calories", 0),
    client.from("body_weight_logs").select("date,weight_kg")
      .eq("user_id", userId).gte("date", from).lte("date", through).gt("weight_kg", 0).lte("weight_kg", 500),
  ]);
  if (intake.error || weights.error) return null;
  const early = weights.data.filter((row) => row.date <= earlierDay(today, 22));
  const late = weights.data.filter((row) => row.date >= earlierDay(today, 7));
  const calorieDays = new Set(intake.data.map((row) => row.log_date)).size;
  const startWeightDays = new Set(early.map((row) => row.date)).size;
  const endWeightDays = new Set(late.map((row) => row.date)).size;
  const average = (rows: typeof early) => rows.reduce((sum, row) => sum + row.weight_kg, 0) / rows.length;
  const startAverageWeightKg = startWeightDays >= 5 ? average(early) : null;
  const endAverageWeightKg = endWeightDays >= 5 ? average(late) : null;
  const stableWeight = startAverageWeightKg !== null && endAverageWeightKg !== null &&
    Math.abs(endAverageWeightKg - startAverageWeightKg) / startAverageWeightKg <= 0.005;
  const averageIntakeAtStableWeight = stableWeight && calorieDays === 28 && intake.data.length === 28
    ? Math.round(intake.data.reduce((sum, row) => sum + row.calories, 0) / 28) : null;
  return { from, through, calorieDays, startWeightDays, endWeightDays, startAverageWeightKg, endAverageWeightKg, averageIntakeAtStableWeight };
}

export function describeObservedMaintenance(observed: NonNullable<Awaited<ReturnType<typeof readObservedMaintenance>>>) {
  if (observed.averageIntakeAtStableWeight !== null) {
    return `Observed maintenance proxy · ${observed.averageIntakeAtStableWeight.toLocaleString()} kcal/day. Average intake across 28 logged days with stable first- and last-week average weights.`;
  }
  return `28-day maintenance proxy unavailable · ${observed.calorieDays}/28 days with calorie logs. It requires at least five weigh-ins in the first and last weeks and weekly average weights within 0.5%.`;
}
