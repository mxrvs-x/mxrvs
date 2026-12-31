import type { SupabaseClient } from "@supabase/supabase-js";
import { validWeight } from "./personalFitness";

export type SessionEnergyInput = { date: string; durationSeconds: number } & (
  | { kind: "workout"; volumeKg: number }
  | { kind: "walking" | "running"; distanceKm: number }
);

export function isSessionEnergyInput(value: unknown): value is SessionEnergyInput {
  if (!value || typeof value !== "object") return false;
  const input = value as Partial<SessionEnergyInput>;
  if (typeof input.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return false;
  const date = new Date(input.date + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== input.date) return false;
  if (typeof input.durationSeconds !== "number" || !Number.isFinite(input.durationSeconds)
      || input.durationSeconds <= 0 || input.durationSeconds > 86400) return false;
  if (input.kind === "workout") return typeof input.volumeKg === "number" && Number.isFinite(input.volumeKg) && input.volumeKg >= 0;
  return (input.kind === "walking" || input.kind === "running")
    && typeof input.distanceKm === "number" && Number.isFinite(input.distanceKm) && input.distanceKm > 0;
}

export function workoutVolumeKg(sets: readonly { reps: number; weight_kg: number }[]) {
  return sets.reduce((sum, set) => sum + Math.max(0, set.reps) * Math.max(0, set.weight_kg), 0);
}

// Adult Compendium categories are population averages. Lifting volume per
// minute provides a bounded intensity adjustment for a session including rests.
export function calculateSessionCalories(input: SessionEnergyInput, weightKg: number | null) {
  if (!isSessionEnergyInput(input) || !validWeight(weightKg)) return null;
  const minutes = input.durationSeconds / 60;
  let met: number;
  if (input.kind === "workout") {
    met = 3.5 + Math.min(input.volumeKg / minutes / weightKg, 1);
  } else {
    const speed = input.distanceKm * 60 / minutes;
    if (speed > (input.kind === "walking" ? 10 : 30)) return null;
    if (input.kind === "walking") {
      met = speed < 3.2 ? 2.3 : speed < 4.5 ? 3 : speed < 5.6 ? 3.8 : speed < 6.4 ? 4.8 : 5.5;
    } else {
      met = speed < 6.4 ? 6 : speed < 8 ? 7.5 : speed < 9.7 ? 8.5 : speed < 11.3 ? 9.3 : speed < 13.8 ? 11 : 12.5;
    }
  }
  // Subtract resting expenditure so this is active energy for the session.
  return Math.round((met - 1) * 3.5 * weightKg * minutes / 200);
}

export async function estimateSessionCalories(
  client: SupabaseClient, userId: string, input: SessionEnergyInput, signal: AbortSignal,
) {
  if (!isSessionEnergyInput(input)) return null;
  const { data, error } = await client.from("body_weight_logs").select("weight_kg")
    .eq("user_id", userId).lte("date", input.date).gt("weight_kg", 0).lte("weight_kg", 500)
    .order("date", { ascending: false }).order("logged_at", { ascending: false }).order("id", { ascending: false })
    .limit(1).abortSignal(signal).maybeSingle();
  if (error) throw error;
  return calculateSessionCalories(input, data?.weight_kg ?? null);
}

async function withEstimateTimeout<T>(milliseconds: number, run: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

export async function requestSessionCalories(
  client: SupabaseClient, endpoint: string, userId: string, input: SessionEnergyInput,
) {
  if (!isSessionEnergyInput(input)) return null;
  try {
    const { data: { session } } = await client.auth.getSession();
    if (session?.user.id !== userId) return null;
    if (endpoint) {
      try {
        const res = await withEstimateTimeout(4500, (signal) => fetch(endpoint, {
          method: "POST", signal,
          headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ type: "session_energy", session: input }),
        }));
        if (res.ok) {
          const { calories } = await res.json();
          if (calories === null || Number.isSafeInteger(calories) && calories >= 0) return calories as number | null;
        }
      } catch {
        // The same calculation can use the owner's locally authenticated data connection.
      }
    }
    return await withEstimateTimeout(3500, (signal) => estimateSessionCalories(client, userId, input, signal));
  } catch {
    return null;
  }
}

export function sessionCaloriesLabel(calories: number | null | undefined) {
  return calories == null ? "Calorie estimate unavailable." : `Estimated active calories burned: ${calories.toLocaleString()} kcal.`;
}
