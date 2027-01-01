import AsyncStorage from "@react-native-async-storage/async-storage";

jest.mock(
  "@react-native-async-storage/async-storage",
  () =>
    require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

jest.mock("@/lib/androidStepTracker", () => ({
  archiveCurrentNativeAndroidActivity: jest.fn(),
  getNativeAndroidArchivedActivities: jest.fn(),
  hasOwnedNativeAndroidActivity: jest.fn(() => false),
  removeNativeAndroidArchivedActivity: jest.fn(),
}));

jest.mock("@/lib/dailyActivity", () => ({
  getDailyActivityOwner: jest.fn(),
  getDailyActivitySnapshot: jest.fn(),
  refreshDailyActivity: jest.fn(),
}));

jest.mock("@/lib/offlineCardio", () => ({
  isOnline: jest.fn(),
}));

jest.mock("@/lib/supabase", () => ({
  supabase: { rpc: jest.fn() },
}));

import {
  getDailyActivityOwner,
  getDailyActivitySnapshot,
  refreshDailyActivity,
  type DailyActivity,
} from "../lib/dailyActivity";
import { isOnline } from "../lib/offlineCardio";
import {
  archiveCurrentOverallActivity,
  syncArchivedOverallActivities,
} from "../lib/overallActivity";
import { supabase } from "../lib/supabase";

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

function activity(overrides: Partial<DailyActivity> = {}): DailyActivity {
  return {
    date: "2026-11-22",
    steps: 8000,
    movingSeconds: 3600,
    distanceKm: 6,
    caloriesBurned: 420,
    weightKg: 70,
    available: true,
    permissionGranted: true,
    trackingScope: "all-day",
    updatedAt: "2026-11-22T12:00:00.000Z",
    ...overrides,
  };
}

const mockRefreshDailyActivity =
  refreshDailyActivity as jest.MockedFunction<typeof refreshDailyActivity>;
const mockGetDailyActivitySnapshot =
  getDailyActivitySnapshot as jest.MockedFunction<
    typeof getDailyActivitySnapshot
  >;
const mockIsOnline = isOnline as jest.MockedFunction<typeof isOnline>;
const mockOwner = jest.mocked(getDailyActivityOwner);
const mockRpc = supabase.rpc as jest.Mock;

describe("archived overall activity synchronization", () => {
  let consoleLog: jest.SpyInstance;

  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
    jest.useFakeTimers().setSystemTime(new Date("2026-11-22T12:00:00.000Z"));
    consoleLog = jest.spyOn(console, "log").mockImplementation(() => {});

    mockRefreshDailyActivity.mockResolvedValue(activity());
    mockGetDailyActivitySnapshot.mockReturnValue(activity());
    mockIsOnline.mockResolvedValue(false);
    mockOwner.mockReturnValue("user-1");
    mockRpc.mockReset().mockResolvedValue({ error: null });
  });

  afterEach(() => {
    consoleLog.mockRestore();
    jest.useRealTimers();
  });

  async function queueActivity(nextActivity = activity()) {
    mockRefreshDailyActivity.mockResolvedValueOnce(nextActivity);
    await expect(archiveCurrentOverallActivity()).resolves.toEqual({
      synced: 0,
      remaining: 1,
    });
  }

  it("keeps an archived snapshot queued while offline", async () => {
    await queueActivity();

    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("keeps the highest checkpoint for the same day", async () => {
    await queueActivity(activity({ steps: 4000, caloriesBurned: 200 }));
    await queueActivity(activity({ steps: 8500, caloriesBurned: 440 }));
    await queueActivity(activity({ steps: 8000, caloriesBurned: 410 }));
    mockIsOnline.mockResolvedValue(true);

    await expect(syncArchivedOverallActivities()).resolves.toEqual({ synced: 1, remaining: 0 });
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith(
      "sync_overall_activity",
      expect.objectContaining({ p_steps: 8500, p_calories_burned: 440 }),
    );
  });

  it("normalizes a snapshot and removes it only after the server accepts it", async () => {
    await queueActivity(activity({ steps: 8000.9, movingSeconds: 3600.8, caloriesBurned: 420.5 }));
    mockIsOnline.mockResolvedValue(true);
    mockRpc.mockResolvedValueOnce({ error: { message: "upload failed" } });

    await expect(syncArchivedOverallActivities()).resolves.toEqual({ synced: 0, remaining: 1 });
    await expect(syncArchivedOverallActivities()).resolves.toEqual({ synced: 1, remaining: 0 });
    expect(mockRpc).toHaveBeenLastCalledWith("sync_overall_activity", {
      p_user_id: "user-1",
      p_activity_date: "2026-11-22",
      p_steps: 8000,
      p_calories_burned: 420.5,
      p_duration_seconds: 3600,
    });
  });

  it("leaves snapshots with their original owner when the active account changes", async () => {
    await queueActivity();
    mockOwner.mockReturnValue("user-2");
    await queueActivity(activity({ steps: 2500 }));
    mockIsOnline.mockResolvedValue(true);

    await expect(syncArchivedOverallActivities()).resolves.toEqual({ synced: 1, remaining: 0 });
    expect(mockRpc).toHaveBeenLastCalledWith(
      "sync_overall_activity", expect.objectContaining({ p_user_id: "user-2", p_steps: 2500 }),
    );
    mockOwner.mockReturnValue(null);
    await expect(syncArchivedOverallActivities()).resolves.toEqual({ synced: 0, remaining: 0 });
    expect(mockRpc).toHaveBeenCalledTimes(1);

    mockOwner.mockReturnValue("user-1");
    await expect(syncArchivedOverallActivities()).resolves.toEqual({ synced: 1, remaining: 0 });
    expect(mockRpc).toHaveBeenLastCalledWith(
      "sync_overall_activity", expect.objectContaining({ p_user_id: "user-1", p_steps: 8000 }),
    );
  });

  it("shares one active synchronization across concurrent callers", async () => {
    await queueActivity();
    mockIsOnline.mockResolvedValue(true);
    const upload = deferred<{ error: null }>();
    const uploadStarted = deferred<void>();
    mockRpc.mockImplementation(() => {
      uploadStarted.resolve();
      return upload.promise;
    });

    const firstSync = syncArchivedOverallActivities();
    const secondSync = syncArchivedOverallActivities();
    await uploadStarted.promise;
    upload.resolve({ error: null });

    await expect(Promise.all([firstSync, secondSync])).resolves.toEqual([
      { synced: 1, remaining: 0 },
      { synced: 1, remaining: 0 },
    ]);
    expect(mockRpc).toHaveBeenCalledTimes(1);
  });

  it("archives the current in-memory snapshot if refresh fails", async () => {
    const fallback = activity({ steps: 6200, caloriesBurned: 310 });
    mockRefreshDailyActivity.mockRejectedValue(new Error("sensor unavailable"));
    mockGetDailyActivitySnapshot.mockReturnValue(fallback);

    await expect(archiveCurrentOverallActivity()).resolves.toEqual({
      synced: 0,
      remaining: 1,
    });
    mockIsOnline.mockResolvedValue(true);
    await syncArchivedOverallActivities();

    expect(mockRpc).toHaveBeenCalledWith(
      "sync_overall_activity",
      expect.objectContaining({ p_steps: 6200, p_calories_burned: 310 }),
    );
  });
});
