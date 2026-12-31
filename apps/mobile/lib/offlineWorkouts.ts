import { mobileAssistantEndpoint } from "@/lib/assistantEndpoint";
import { requestSessionCalories, workoutVolumeKg } from "@/lib/sessionEnergy";
import { isOnline } from "@/lib/offlineCardio";
import { getOfflineUserId, resolveOfflineUserId } from "@/lib/offlineUser";
import { supabase } from "@/lib/supabase";
import type { RecoveryCheckIn } from "@/lib/recoveryCheckIn";
import {
  dedupeExercisesByMuscleGroup,
  type WorkoutType,
} from "@/lib/workoutPlans";
import AsyncStorage from "@react-native-async-storage/async-storage";

export type CachedExercise = {
  id: string;
  name: string;
  muscle_group: string | null;
  movement_type: WorkoutType | null;
  is_compound: boolean;
};

export type OfflineWorkoutSet = {
  exercise_id: string;
  exercise_name: string;
  set_number: number;
  reps: number;
  weight_kg: number;
  rest_seconds: number | null;
};

export type OfflineWorkout = {
  temp_id: string;
  user_id: string;
  workout_date: string;
  workout_type: WorkoutType;
  notes: string | null;
  duration_minutes: number;
  duration_seconds?: number;
  recovery_energy?: number | null;
  recovery_sleep_quality?: number | null;
  recovery_soreness?: number | null;
  recovery_motivation?: number | null;
  recovery_stress?: number | null;
  created_at: string;
  sets: OfflineWorkoutSet[];
};

const OFFLINE_WORKOUTS_KEY = "offline_workouts";
const CACHED_WORKOUTS_KEY = "cached_workouts";
const CACHED_WORKOUT_SETS_KEY = "cached_workout_sets";
const CACHED_EXERCISES_KEY = "cached_workout_exercises";

type SyncResult = { synced: number; remaining: number };

let syncPromise: Promise<SyncResult> | null = null;
let queueUpdate = Promise.resolve();

async function getAllOfflineWorkouts() {
  const raw = await AsyncStorage.getItem(OFFLINE_WORKOUTS_KEY);
  return raw ? (JSON.parse(raw) as OfflineWorkout[]) : [];
}

export async function getOfflineWorkouts() {
  const userId = await getOfflineUserId();
  if (!userId) return [];
  return (await getAllOfflineWorkouts()).filter(
    (workout) => workout.user_id === userId,
  );
}

export async function getCachedWorkouts() {
  const raw = await AsyncStorage.getItem(CACHED_WORKOUTS_KEY);
  return raw ? (JSON.parse(raw) as any[]) : [];
}

export async function cacheWorkouts(workouts: any[]) {
  await AsyncStorage.setItem(CACHED_WORKOUTS_KEY, JSON.stringify(workouts));
}

export async function getCachedWorkoutSets() {
  const raw = await AsyncStorage.getItem(CACHED_WORKOUT_SETS_KEY);
  return raw ? (JSON.parse(raw) as any[]) : [];
}

export async function cacheWorkoutSets(sets: any[]) {
  await AsyncStorage.setItem(CACHED_WORKOUT_SETS_KEY, JSON.stringify(sets));
}

function updateOfflineWorkouts(change: (workouts: OfflineWorkout[]) => OfflineWorkout[]) {
  const update = queueUpdate.then(async () => {
    const workouts = change(await getAllOfflineWorkouts());
    await AsyncStorage.setItem(OFFLINE_WORKOUTS_KEY, JSON.stringify(workouts));
  });
  queueUpdate = update.catch(() => {});
  return update;
}

function differentWorkout(first: OfflineWorkout, second: OfflineWorkout) {
  return first.user_id !== second.user_id || first.temp_id !== second.temp_id;
}

export function saveOfflineWorkout(workout: OfflineWorkout) {
  return updateOfflineWorkouts((existing) => [
    workout,
    ...existing.filter((item) => differentWorkout(item, workout)),
  ]);
}

export async function syncOfflineWorkout(workout: OfflineWorkout, onCalories?: (value: number | null) => void) {
  const { sets, duration_seconds, ...entry } = workout;
  const calories = sets.length && entry.workout_type !== "rest"
    ? await requestSessionCalories(supabase, mobileAssistantEndpoint(), entry.user_id, {
      kind: "workout", date: entry.workout_date, durationSeconds: duration_seconds ?? entry.duration_minutes * 60,
      volumeKg: workoutVolumeKg(sets),
    }) : null;
  try {
    const { error } = await supabase.rpc("sync_workout", { p_workout: { ...entry, calories_burned: calories }, p_sets: sets });
    if (error) throw error;
    await updateOfflineWorkouts((existing) => existing.filter((item) => differentWorkout(item, workout)));
    onCalories?.(calories);
    return true;
  } catch (error) {
    console.log("Offline workout sync error:", error);
    return false;
  }
}

export async function cacheWorkoutExercises(exercises: CachedExercise[]) {
  await AsyncStorage.setItem(CACHED_EXERCISES_KEY, JSON.stringify(exercises));
}

export async function getCachedWorkoutExercises() {
  const raw = await AsyncStorage.getItem(CACHED_EXERCISES_KEY);
  const exercises = raw ? (JSON.parse(raw) as CachedExercise[]) : [];

  return dedupeExercisesByMuscleGroup(exercises);
}

export function mapOfflineWorkout(workout: OfflineWorkout) {
  const totalVolume = workout.sets.reduce((sum, set) => {
    return sum + Number(set.reps || 0) * Number(set.weight_kg || 0);
  }, 0);

  return {
    id: workout.temp_id,
    workout_date: workout.workout_date,
    workout_type: workout.workout_type,
    notes: workout.notes,
    duration_minutes: workout.duration_minutes,
    recovery_energy: workout.recovery_energy ?? null,
    recovery_sleep_quality: workout.recovery_sleep_quality ?? null,
    recovery_soreness: workout.recovery_soreness ?? null,
    recovery_motivation: workout.recovery_motivation ?? null,
    recovery_stress: workout.recovery_stress ?? null,
    created_at: workout.created_at,
    set_count: workout.sets.length,
    total_volume: totalVolume,
    offline: true,
  };
}

export function mapCachedWorkout(workout: any, sets: any[] = []) {
  const workoutSets = sets.filter((set) => set.workout_id === workout.id);
  const totalVolume = workoutSets.reduce((sum, set) => {
    return sum + Number(set.reps || 0) * Number(set.weight_kg || 0);
  }, 0);

  return {
    ...workout,
    set_count: workoutSets.length,
    total_volume: totalVolume,
  };
}

async function runOfflineWorkoutSync(): Promise<SyncResult> {
  const online = await isOnline();
  if (!online) {
    return { synced: 0, remaining: (await getOfflineWorkouts()).length };
  }

  const workouts = await getOfflineWorkouts();
  if (workouts.length === 0) return { synced: 0, remaining: 0 };

  let synced = 0;

  for (const workout of workouts) {
    if (await syncOfflineWorkout(workout)) synced++;
  }

  const remaining = await getOfflineWorkouts();

  return {
    synced,
    remaining: remaining.length,
  };
}

export async function syncOfflineWorkouts() {
  if (syncPromise) return syncPromise;

  syncPromise = runOfflineWorkoutSync().finally(() => {
    syncPromise = null;
  });

  return syncPromise;
}

export async function createOfflineWorkout({
  workout_date,
  workout_type,
  notes,
  duration_minutes,
  duration_seconds,
  recovery,
  sets,
}: {
  workout_date: string;
  workout_type: WorkoutType;
  notes: string | null;
  duration_minutes: number;
  duration_seconds?: number;
  recovery: RecoveryCheckIn;
  sets: OfflineWorkoutSet[];
}) {
  const userId = await resolveOfflineUserId();

  if (!userId) {
    throw new Error("Open the app once while online before logging workouts offline.");
  }

  const workout: OfflineWorkout = {
    temp_id: `offline_workout_${workout_date}_${Date.now()}_${Math.random().toString(36).slice(2)}`,
    user_id: userId,
    workout_date,
    workout_type,
    notes,
    duration_minutes,
    duration_seconds,
    ...recovery,
    created_at: new Date().toISOString(),
    sets,
  };

  await saveOfflineWorkout(workout);
  return workout;
}
