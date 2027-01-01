import {
  getNativeAndroidStepSnapshot,
  isNativeAndroidStepTrackerAvailable,
  startNativeAndroidStepTracker,
} from "@/lib/androidStepTracker";
import { createIndoorStepDetector } from "@/lib/indoorStepDetector";
import { Accelerometer, Pedometer } from "expo-sensors";
import { Platform } from "react-native";

const NATIVE_POLL_INTERVAL_MS = 1_000;
const INDOOR_MOTION_INTERVAL_MS = 25;

export type StopCardioStepCounter = () => void;
type CardioStepOptions = { indoor?: boolean; activeSince?: () => number | null };

/**
 * Indoor sessions count rhythmic motion in parallel with the device pedometer.
 * Report the higher cumulative count so a delayed pedometer batch can catch up
 * without reporting the same steps a second time.
 */
export async function startCardioStepCounter(
  onSteps: (delta: number) => void,
  { indoor = false, activeSince }: CardioStepOptions = {},
): Promise<StopCardioStepCounter> {
  if (!indoor || Platform.OS === "web") return startPedometer(onSteps);

  const detector = createIndoorStepDetector();
  const getActiveSince = activeSince ?? (() => 0);
  let motionSegment: number | null = null;
  let hardwareSteps = 0;
  let motionSteps = 0;
  let reported = 0;
  let stopped = false;

  function reportSteps() {
    const bestCount = Math.max(hardwareSteps, motionSteps);
    if (bestCount <= reported || stopped) return;
    const delta = bestCount - reported;
    reported = bestCount;
    onSteps(delta);
  }

  const [stopPedometer, stopMotion] = await Promise.all([
    startPedometer((delta) => {
      if (getActiveSince() === null || stopped) return;
      hardwareSteps += delta;
      reportSteps();
    }).catch(() => () => undefined),
    startIndoorMotion((measurement) => {
      if (stopped) return;
      const segment = getActiveSince();
      if (segment !== motionSegment) detector.reset();
      motionSegment = segment;
      if (segment === null) return;
      motionSteps += detector.sample(measurement);
      reportSteps();
    }),
  ]);

  return () => {
    stopped = true;
    stopMotion();
    stopPedometer();
  };
}

async function startIndoorMotion(listener: Parameters<typeof Accelerometer.addListener>[0]) {
  try {
    if (await Accelerometer.isAvailableAsync()) {
      Accelerometer.setUpdateInterval(INDOOR_MOTION_INTERVAL_MS);
      const subscription = Accelerometer.addListener(listener);
      return () => subscription.remove();
    }
  } catch (error) {
    console.log("Start indoor cardio motion listener error:", error);
  }
  return () => undefined;
}

async function startPedometer(
  onSteps: (delta: number) => void,
): Promise<StopCardioStepCounter> {
  const expoAvailable = await Pedometer.isAvailableAsync().catch(() => false);

  if (expoAvailable) {
    // Expo's Android bridge emits a baseline value when its listener starts.
    // Ignore that baseline, then report each subsequent hardware update.
    let lastReportedSteps: number | null = Platform.OS === "android" ? null : 0;

    try {
      const subscription = Pedometer.watchStepCount((result) => {
        const currentSteps = Math.max(0, Math.floor(result.steps));
        if (lastReportedSteps === null) {
          lastReportedSteps = currentSteps;
          return;
        }

        const delta = Math.max(0, currentSteps - lastReportedSteps);
        lastReportedSteps = currentSteps;
        if (delta > 0) onSteps(delta);
      });

      return () => subscription.remove();
    } catch (error) {
      console.log("Start immediate cardio step listener error:", error);
    }
  }

  if (
    Platform.OS === "android" &&
    (await isNativeAndroidStepTrackerAvailable())
  ) {
    const initial = await startNativeAndroidStepTracker();

    if (initial) {
      let lastDate = initial.date;
      let lastSteps = initial.steps;
      let polling = false;

      const interval = setInterval(async () => {
        if (polling) return;
        polling = true;

        try {
          const current = await getNativeAndroidStepSnapshot();
          if (!current) return;

          // A day rollover or sensor reboot creates a new baseline. Never turn
          // that reset into a negative or unusually large cardio step count.
          if (current.date !== lastDate || current.steps < lastSteps) {
            lastDate = current.date;
            lastSteps = current.steps;
            return;
          }

          const delta = current.steps - lastSteps;
          lastSteps = current.steps;

          if (delta > 0) onSteps(delta);
        } finally {
          polling = false;
        }
      }, NATIVE_POLL_INTERVAL_MS);

      return () => clearInterval(interval);
    }
  }

  return () => undefined;
}
