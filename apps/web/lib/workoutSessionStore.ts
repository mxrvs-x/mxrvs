import type { WorkoutSet, WorkoutType } from "@/app/components/shared";

export const ACTIVE_WORKOUT_SESSION_KEY = "mxrvs-web-active-workout-session";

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

const WORKOUT_TYPES: WorkoutType[] = [
  "push",
  "pull",
  "legs",
  "upper",
  "lower",
  "arms",
  "rest",
];

function isWorkoutType(value: unknown): value is WorkoutType {
  return WORKOUT_TYPES.includes(value as WorkoutType);
}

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

export function readStoredWorkoutSession() {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.localStorage.getItem(ACTIVE_WORKOUT_SESSION_KEY);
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

export function writeStoredWorkoutSession(session: StoredWorkoutSession) {
  if (typeof window === "undefined") return;

  window.localStorage.setItem(
    ACTIVE_WORKOUT_SESSION_KEY,
    JSON.stringify(session),
  );
}

export function clearStoredWorkoutSession() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(ACTIVE_WORKOUT_SESSION_KEY);
}

export function hasActiveStoredWorkoutSession() {
  return Boolean(readStoredWorkoutSession());
}
