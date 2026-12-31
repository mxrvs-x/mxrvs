import type { WorkoutSet, WorkoutType } from "@/app/components/shared";
import { isWorkoutType } from "../../mobile/lib/workoutPlans";

export const activeWorkoutSessionKey = (userId: string) =>
  `mxrvs-web-active-workout-session:${userId}`;

export type WorkoutClock = {
  elapsedSeconds: number;
  elapsedUpdatedAt: number;
  restRemaining: number;
  restUpdatedAt: number;
};

export type StoredWorkoutSession = WorkoutClock & {
  selectedType: WorkoutType;
  selectedExerciseIds: string[];
  started: boolean;
  paused: boolean;
  restExerciseId: string | null;
  sets: WorkoutSet[];
  notes: string;
};

function finiteNumber(value: unknown, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function nonNegativeNumber(value: unknown) {
  return Math.max(0, finiteNumber(value));
}

export function getWorkoutTimers(clock: WorkoutClock, paused: boolean, now: number) {
  const secondsSince = (timestamp: number) =>
    !paused && timestamp ? Math.max(0, now - timestamp) / 1000 : 0;

  return {
    elapsedSeconds: clock.elapsedSeconds + secondsSince(clock.elapsedUpdatedAt),
    restRemaining: Math.max(0, clock.restRemaining - secondsSince(clock.restUpdatedAt)),
  };
}

export function readStoredWorkoutSession(userId: string) {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.localStorage.getItem(activeWorkoutSessionKey(userId));
    if (!raw) return null;

    const session = JSON.parse(raw) as Partial<StoredWorkoutSession> | null;
    if (
      !session ||
      typeof session !== "object" ||
      session.started !== true ||
      !isWorkoutType(session.selectedType)
    ) {
      return null;
    }

    return {
      selectedType: session.selectedType,
      selectedExerciseIds: Array.isArray(session.selectedExerciseIds)
        ? session.selectedExerciseIds.filter(
            (exerciseId): exerciseId is string => typeof exerciseId === "string",
          )
        : [],
      started: true,
      paused: session.paused === true,
      elapsedSeconds: nonNegativeNumber(session.elapsedSeconds),
      elapsedUpdatedAt: nonNegativeNumber(session.elapsedUpdatedAt),
      restRemaining: nonNegativeNumber(session.restRemaining),
      restUpdatedAt: nonNegativeNumber(session.restUpdatedAt),
      restExerciseId:
        typeof session.restExerciseId === "string"
          ? session.restExerciseId
          : null,
      sets: Array.isArray(session.sets) ? session.sets : [],
      notes: typeof session.notes === "string" ? session.notes : "",
    };
  } catch {
    return null;
  }
}

export function writeStoredWorkoutSession(userId: string, session: StoredWorkoutSession) {
  if (typeof window === "undefined") return;

  window.localStorage.setItem(
    activeWorkoutSessionKey(userId),
    JSON.stringify(session),
  );
}

export function clearStoredWorkoutSession(userId: string) {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(activeWorkoutSessionKey(userId));
}

export function hasActiveStoredWorkoutSession(userId: string) {
  return Boolean(readStoredWorkoutSession(userId));
}
