import AsyncStorage from "@react-native-async-storage/async-storage";
import { calculateWorkoutSet, trackingDefaults } from "../lib/workoutSetTracking";

jest.mock(
  "@react-native-async-storage/async-storage",
  () =>
    require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

jest.mock("@/lib/offlineCardio", () => ({
  isOnline: jest.fn(),
}));

jest.mock("@/lib/offlineUser", () => ({
  getOfflineUserId: jest.fn(),
  resolveOfflineUserId: jest.fn(),
}));

jest.mock("@/lib/supabase", () => ({
  supabase: {
    rpc: jest.fn(),
  },
}));

jest.mock("@/lib/sessionEnergy", () => ({
  ...jest.requireActual("@/lib/sessionEnergy"),
  requestSessionCalories: jest.fn().mockResolvedValue(null),
}));

import { requestSessionCalories } from "../lib/sessionEnergy";
import { isOnline } from "../lib/offlineCardio";
import { getOfflineUserId, resolveOfflineUserId } from "../lib/offlineUser";
import { supabase } from "../lib/supabase";

import {
  createOfflineWorkout,
  getOfflineWorkouts,
  saveOfflineWorkout,
  syncOfflineWorkout,
  syncOfflineWorkouts,
  type OfflineWorkout,
} from "../lib/offlineWorkouts";

const mockIsOnline = isOnline as jest.MockedFunction<typeof isOnline>;
const mockResolveOfflineUserId =
  resolveOfflineUserId as jest.MockedFunction<typeof resolveOfflineUserId>;
const mockGetOfflineUserId =
  getOfflineUserId as jest.MockedFunction<typeof getOfflineUserId>;
const mockRpc = supabase.rpc as jest.Mock;

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });

  return { promise, resolve };
}

function workout(overrides: Partial<OfflineWorkout> = {}): OfflineWorkout {
  return {
    temp_id: "offline-workout-1",
    user_id: "user-1",
    workout_date: "2026-11-21",
    workout_type: "push",
    notes: "Good session",
    duration_minutes: 45,
    created_at: "2026-11-21T10:00:00.000Z",
    sets: [
      {
        exercise_id: "exercise-1",
        exercise_name: "Bench Press",
        set_number: 1,
        reps: 8,
        weight_kg: 60,
        rest_seconds: 90,
      },
    ],
    ...overrides,
  };
}

describe("offline workout synchronization", () => {
  let consoleLog: jest.SpyInstance;

  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
    consoleLog = jest.spyOn(console, "log").mockImplementation(() => {});

    mockIsOnline.mockResolvedValue(true);
    mockResolveOfflineUserId.mockResolvedValue("user-1");
    mockGetOfflineUserId.mockResolvedValue("user-1");
    mockRpc.mockReset().mockResolvedValue({ error: null });
  });

  afterEach(() => {
    consoleLog.mockRestore();
    jest.useRealTimers();
  });

  it("keeps queued workouts untouched while offline", async () => {
    await saveOfflineWorkout(workout());
    mockIsOnline.mockResolvedValue(false);

    await expect(syncOfflineWorkouts()).resolves.toEqual({
      synced: 0,
      remaining: 1,
    });
    expect(await getOfflineWorkouts()).toHaveLength(1);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("exposes only the active user's queued workouts", async () => {
    await saveOfflineWorkout(workout({ temp_id: "user-1-workout" }));
    await saveOfflineWorkout(
      workout({ temp_id: "user-2-workout", user_id: "user-2" }),
    );

    await expect(getOfflineWorkouts()).resolves.toEqual([
      expect.objectContaining({ temp_id: "user-1-workout" }),
    ]);
    mockGetOfflineUserId.mockResolvedValue("user-2");
    await expect(getOfflineWorkouts()).resolves.toEqual([
      expect.objectContaining({ temp_id: "user-2-workout" }),
    ]);
  });

  it("uploads the session, estimate and all sets before clearing the queue", async () => {
    jest.mocked(requestSessionCalories).mockResolvedValueOnce(177);
    const firstSet = workout().sets[0];
    const tracked = calculateWorkoutSet({ reps: "8", weight: "60", left: "", right: "" }, trackingDefaults("simultaneous"));
    const pending = workout({
      sets: [{ ...firstSet, ...tracked }],
      duration_seconds: 2687,
      recovery_energy: 4,
      recovery_sleep_quality: 3,
      recovery_soreness: 2,
      recovery_motivation: 5,
      recovery_stress: 1,
    });
    await saveOfflineWorkout(pending);

    await expect(syncOfflineWorkouts()).resolves.toEqual({ synced: 1, remaining: 0 });
    const { sets, duration_seconds, ...entry } = pending;
    expect(requestSessionCalories).toHaveBeenCalledWith(supabase, expect.any(String), "user-1", {
      kind: "workout", date: pending.workout_date, durationSeconds: duration_seconds, volumeKg: 480,
    });
    expect(mockRpc).toHaveBeenCalledWith("sync_workout", { p_workout: { ...entry, calories_burned: 177 }, p_sets: sets });
    expect(await getOfflineWorkouts()).toEqual([]);
  });

  it("retains a failed upload and retries with the same session ID", async () => {
    const pending = workout();
    await saveOfflineWorkout(pending);
    mockRpc.mockResolvedValueOnce({ error: { message: "response lost" } });

    await expect(syncOfflineWorkout(pending)).resolves.toBe(false);
    expect(await getOfflineWorkouts()).toEqual([pending]);

    await expect(syncOfflineWorkouts()).resolves.toEqual({ synced: 1, remaining: 0 });
    expect(mockRpc).toHaveBeenCalledTimes(2);
    expect(mockRpc.mock.calls[0]).toEqual(mockRpc.mock.calls[1]);
  });

  it("uploads both sessions on the same date even when their sets are identical", async () => {
    await Promise.all([
      saveOfflineWorkout(workout()),
      saveOfflineWorkout(workout({ temp_id: "offline-workout-2" })),
    ]);

    await expect(syncOfflineWorkouts()).resolves.toEqual({ synced: 2, remaining: 0 });
    expect(mockRpc.mock.calls.map(([, { p_workout }]) => p_workout.temp_id)).toEqual([
      "offline-workout-2", "offline-workout-1",
    ]);
  });

  it("shares one active synchronization across concurrent callers", async () => {
    await saveOfflineWorkout(workout());
    const insertResult = deferred<{
      data: { id: string };
      error: null;
    }>();
    const insertStarted = deferred<void>();

    mockRpc.mockImplementation(() => {
      insertStarted.resolve();
      return insertResult.promise;
    });

    const firstSync = syncOfflineWorkouts();
    const secondSync = syncOfflineWorkouts();
    await insertStarted.promise;
    insertResult.resolve({ data: { id: "remote-workout-1" }, error: null });

    await expect(Promise.all([firstSync, secondSync])).resolves.toEqual([
      { synced: 1, remaining: 0 },
      { synced: 1, remaining: 0 },
    ]);
    expect(mockRpc).toHaveBeenCalledTimes(1);
  });

  it("preserves a new workout added while synchronization is running", async () => {
    await saveOfflineWorkout(workout());
    const insertResult = deferred<{
      data: { id: string };
      error: null;
    }>();
    const insertStarted = deferred<void>();

    mockRpc.mockImplementation(() => {
      insertStarted.resolve();
      return insertResult.promise;
    });

    const syncing = syncOfflineWorkouts();
    await insertStarted.promise;
    await saveOfflineWorkout(
      workout({
        temp_id: "offline-workout-2",
        workout_date: "2026-11-22",
        created_at: "2026-11-22T10:00:00.000Z",
      }),
    );
    insertResult.resolve({ data: { id: "remote-workout-1" }, error: null });

    await expect(syncing).resolves.toEqual({ synced: 1, remaining: 1 });
    expect((await getOfflineWorkouts()).map((item) => item.temp_id)).toEqual([
      "offline-workout-2",
    ]);
  });

  it("creates an offline record with a durable session ID for a cached user", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-11-21T10:00:00.000Z"));

    const created = await createOfflineWorkout({
      workout_date: "2026-11-21",
      workout_type: "push",
      notes: null,
      duration_minutes: 30,
      recovery: {
        recovery_energy: 4,
        recovery_sleep_quality: 3,
        recovery_soreness: 2,
        recovery_motivation: 5,
        recovery_stress: 2,
      },
      sets: workout().sets,
    });

    expect(created).toMatchObject({
      temp_id: expect.stringMatching(`^offline_workout_2026-11-21_${Date.now()}_`),
      user_id: "user-1",
      created_at: "2026-11-21T10:00:00.000Z",
      recovery_energy: 4,
      recovery_sleep_quality: 3,
      recovery_soreness: 2,
      recovery_motivation: 5,
      recovery_stress: 2,
    });
    expect(await getOfflineWorkouts()).toEqual([created]);
  });
});
