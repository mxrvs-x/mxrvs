jest.mock("react-native", () => ({
  Platform: { OS: "android" },
}));

jest.mock("@/lib/androidStepTracker", () => ({
  getNativeAndroidStepSnapshot: jest.fn(),
  isNativeAndroidStepTrackerAvailable: jest.fn(),
  startNativeAndroidStepTracker: jest.fn(),
}));

jest.mock("expo-sensors", () => ({
  Accelerometer: {
    addListener: jest.fn(),
    isAvailableAsync: jest.fn(),
    setUpdateInterval: jest.fn(),
  },
  Pedometer: {
    isAvailableAsync: jest.fn(),
    watchStepCount: jest.fn(),
  },
}));

import {
  getNativeAndroidStepSnapshot,
  isNativeAndroidStepTrackerAvailable,
  startNativeAndroidStepTracker,
} from "../lib/androidStepTracker";
import { startCardioStepCounter } from "../lib/cardioStepCounter";
import { Accelerometer, Pedometer } from "expo-sensors";

const mockGetSnapshot = getNativeAndroidStepSnapshot as jest.Mock;
const mockNativeAvailable = isNativeAndroidStepTrackerAvailable as jest.Mock;
const mockStartNative = startNativeAndroidStepTracker as jest.Mock;
const mockPedometerAvailable = Pedometer.isAvailableAsync as jest.Mock;
const mockWatchSteps = Pedometer.watchStepCount as jest.Mock;

const nativeSnapshot = (steps: number, date = "2026-11-23") => ({
  date,
  steps,
  movingSeconds: 0,
  distanceKm: 0,
  caloriesBurned: 0,
  weightKg: null,
  heightCm: null,
  trackingEnabled: true,
  inVehicle: false,
  vehicleActivityUpdatedAt: 0,
});

describe("cardio step counter", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockPedometerAvailable.mockResolvedValue(false);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("reports only the native step delta after a cardio session starts", async () => {
    mockNativeAvailable.mockResolvedValue(true);
    mockStartNative.mockResolvedValue(nativeSnapshot(100));
    mockGetSnapshot.mockResolvedValue(nativeSnapshot(104));
    const onSteps = jest.fn();

    const stop = await startCardioStepCounter(onSteps);
    await jest.advanceTimersByTimeAsync(1_000);

    expect(onSteps).toHaveBeenCalledWith(4);
    stop();
    await jest.advanceTimersByTimeAsync(2_000);
    expect(mockGetSnapshot).toHaveBeenCalledTimes(1);
  });

  it("uses a new baseline after a day rollover or sensor reset", async () => {
    mockNativeAvailable.mockResolvedValue(true);
    mockStartNative.mockResolvedValue(nativeSnapshot(500, "2026-11-22"));
    mockGetSnapshot
      .mockResolvedValueOnce(nativeSnapshot(2, "2026-11-23"))
      .mockResolvedValueOnce(nativeSnapshot(5, "2026-11-23"));
    const onSteps = jest.fn();

    const stop = await startCardioStepCounter(onSteps);
    await jest.advanceTimersByTimeAsync(2_000);

    expect(onSteps).toHaveBeenCalledTimes(1);
    expect(onSteps).toHaveBeenCalledWith(3);
    stop();
  });

  it("prefers immediate Expo updates over native snapshot polling", async () => {
    mockNativeAvailable.mockResolvedValue(true);
    mockPedometerAvailable.mockResolvedValue(true);
    let listener: ((result: { steps: number }) => void) | undefined;
    const remove = jest.fn();
    mockWatchSteps.mockImplementation((nextListener) => {
      listener = nextListener;
      return { remove };
    });
    const onSteps = jest.fn();

    const stop = await startCardioStepCounter(onSteps);
    listener?.({ steps: 1 });
    listener?.({ steps: 2 });
    listener?.({ steps: 3 });

    expect(onSteps.mock.calls).toEqual([[1], [1]]);
    expect(mockStartNative).not.toHaveBeenCalled();
    expect(Accelerometer.addListener).not.toHaveBeenCalled();
    stop();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("counts light treadmill steps without adding delayed pedometer steps twice", async () => {
    mockPedometerAvailable.mockResolvedValue(true);
    jest.mocked(Accelerometer.isAvailableAsync).mockResolvedValue(true);
    type MotionListener = Parameters<typeof Accelerometer.addListener>[0];
    let motion: MotionListener | undefined;
    let hardware: ((result: { steps: number }) => void) | undefined;
    const removeMotion = jest.fn();
    const removeHardware = jest.fn();
    jest.mocked(Accelerometer.addListener).mockImplementation((listener) => {
      motion = listener;
      return { remove: removeMotion };
    });
    mockWatchSteps.mockImplementation((listener) => {
      hardware = listener;
      return { remove: removeHardware };
    });
    let activeSince: number | null = 10;
    const onSteps = jest.fn();
    const stop = await startCardioStepCounter(onSteps, { indoor: true, activeSince: () => activeSince });
    expect(Accelerometer.setUpdateInterval).toHaveBeenCalledWith(25);

    function walk(from: number, seconds: number) {
      for (let index = 0; index < seconds * 40; index++) {
        const t = index / 40;
        motion?.({ timestamp: from + t, x: 0, y: 0, z: 1 + 0.055 * Math.sin(2 * Math.PI * t / 0.8) });
      }
    }

    hardware?.({ steps: 1 });
    walk(0, 4);
    expect(onSteps.mock.calls).toEqual([[3], [1], [1]]);
    hardware?.({ steps: 6 });
    expect(onSteps).toHaveBeenCalledTimes(3);

    activeSince = null;
    walk(4, 4);
    hardware?.({ steps: 11 });
    expect(onSteps).toHaveBeenCalledTimes(3);

    activeSince = 20;
    walk(8, 4);
    expect(onSteps.mock.calls).toEqual([[3], [1], [1], [3], [1], [1]]);
    stop();
    expect(removeMotion).toHaveBeenCalledTimes(1);
    expect(removeHardware).toHaveBeenCalledTimes(1);
    walk(12, 4);
    expect(onSteps).toHaveBeenCalledTimes(6);
  });
});
