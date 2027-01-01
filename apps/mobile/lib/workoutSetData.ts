import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeTracking, type SetTracking, type SetTrackingConfig } from "./workoutSetTracking";

export type SavedSetValues = { reps: number; weight_kg: number; set_tracking: SetTracking; rest_seconds?: number | null };

export async function updateTrackedWorkoutSet(
  client: SupabaseClient, owner: string, workoutId: string, setId: string, values: SavedSetValues,
) {
  const { data, error } = await client.from("workout_sets").update(values)
    .eq("user_id", owner).eq("workout_id", workoutId).eq("id", setId).eq("set_tracking->>version", "1")
    .select("id").maybeSingle();
  return !error && Boolean(data);
}

export async function updateWorkoutExerciseTracking(client: SupabaseClient, owner: string, exerciseId: string, config: SetTrackingConfig) {
  const { data, error } = await client.from("exercises").update({ tracking: normalizeTracking(config) })
    .eq("user_id", owner).eq("id", exerciseId).select("id").maybeSingle();
  return !error && Boolean(data);
}
