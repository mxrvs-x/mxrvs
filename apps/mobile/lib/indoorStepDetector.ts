type MotionSample = { x: number; y: number; z: number; timestamp: number };

const MIN_STEP_INTERVAL = 0.28;
const MAX_STEP_INTERVAL = 1.6;
const MAX_SENSOR_GAP = 0.25;
const STEP_RISE_G = 0.028;
const STEP_FALL_G = -0.012;
const CONFIRMATION_STEPS = 3;

/** Detect light, rhythmic footfalls from acceleration in g and sensor time in seconds. */
export function createIndoorStepDetector() {
  let lastSample: number | null = null;
  let smoothed = 0;
  let baseline = 0;
  let armed = true;
  let lastPeak: number | null = null;
  let lastInterval: number | null = null;
  let consecutive = 0;

  function reset() {
    lastSample = null;
    lastPeak = null;
    lastInterval = null;
    consecutive = 0;
    armed = true;
  }

  function sample({ x, y, z, timestamp }: MotionSample) {
    const magnitude = Math.hypot(x, y, z);
    if (!Number.isFinite(magnitude) || !Number.isFinite(timestamp)) return 0;
    const elapsed = lastSample === null ? 0 : timestamp - lastSample;
    if (elapsed < 0 || elapsed > MAX_SENSOR_GAP) reset();
    if (lastSample === null) {
      lastSample = timestamp;
      baseline = smoothed = magnitude;
      return 0;
    }
    if (elapsed === 0) return 0;
    lastSample = timestamp;

    smoothed += (magnitude - smoothed) * elapsed / (0.035 + elapsed);
    baseline += (smoothed - baseline) * elapsed / (0.65 + elapsed);
    const movement = smoothed - baseline;
    if (movement < STEP_FALL_G) armed = true;
    if (!armed || movement < STEP_RISE_G) return 0;
    armed = false;

    const interval = lastPeak === null ? null : timestamp - lastPeak;
    lastPeak = timestamp;
    if (interval === null || interval < MIN_STEP_INTERVAL || interval > MAX_STEP_INTERVAL) {
      consecutive = 1;
      lastInterval = null;
      return 0;
    }

    if (lastInterval !== null && Math.abs(interval - lastInterval) > Math.max(0.22, lastInterval * 0.45)) {
      consecutive = 1;
      lastInterval = null;
      return 0;
    }
    consecutive += 1;
    lastInterval = interval;
    if (consecutive < CONFIRMATION_STEPS) return 0;
    return consecutive === CONFIRMATION_STEPS ? CONFIRMATION_STEPS : 1;
  }

  return { sample, reset };
}
