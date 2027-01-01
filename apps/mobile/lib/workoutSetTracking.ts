export const TRACKING_MODES = {
  standard: "Standard",
  simultaneous: "Bilateral simultaneous",
  unilateral: "Alternating or unilateral",
} as const;

export type TrackingMode = keyof typeof TRACKING_MODES;
export type SetTrackingConfig = {
  mode: TrackingMode;
  dumbbells: 0 | 1 | 2;
  load_rule: "all_held" | "working_dumbbell";
  weight_input: "combined" | "per_dumbbell";
  rep_input: "per_side" | "combined" | "separate";
};

export type SetTracking = SetTrackingConfig & {
  version: 1;
  left_reps?: number;
  right_reps?: number;
};

export type TrackedSet = {
  reps?: number | string | null;
  weight_kg?: number | string | null;
  set_tracking?: SetTracking | null;
};

export function trackingDefaults(mode: TrackingMode = "standard"): SetTrackingConfig {
  return { mode, dumbbells: mode === "simultaneous" ? 2 : mode === "unilateral" ? 1 : 0,
    load_rule: "all_held", weight_input: "combined", rep_input: "per_side" };
}

export function normalizeTracking(config?: SetTrackingConfig | null): SetTrackingConfig {
  if (!config || (config.mode !== "simultaneous" && config.mode !== "unilateral")) return trackingDefaults();
  const dumbbells = config.dumbbells === 1 || config.dumbbells === 2 ? config.dumbbells : 0;
  return {
    mode: config.mode,
    dumbbells,
    load_rule: config.mode === "unilateral" && dumbbells === 2 && config.load_rule === "working_dumbbell"
      ? "working_dumbbell" : "all_held",
    weight_input: dumbbells > 0 && config.weight_input === "per_dumbbell" ? "per_dumbbell" : "combined",
    rep_input: config.mode === "unilateral" && (config.rep_input === "combined" || config.rep_input === "separate")
      ? config.rep_input : "per_side",
  };
}

export function setWeightLabel(config: SetTrackingConfig) {
  if (config.dumbbells === 0) return "Weight (kg)";
  return config.weight_input === "per_dumbbell" ? "Weight per dumbbell (kg)" : "Combined dumbbell weight (kg)";
}

export function setRepLabel(config: SetTrackingConfig) {
  if (config.mode === "standard") return "Reps";
  return config.rep_input === "combined" ? "Combined reps" : "Reps per side";
}

export type SetEntry = { weight: string; reps: string; left: string; right: string };
export const emptySetEntry: SetEntry = { weight: "", reps: "", left: "", right: "" };

function readNumber(text: string) {
  return text.trim() ? Number(text.replace(",", ".")) : NaN;
}

export function calculateWorkoutSet(entry: SetEntry, requested?: SetTrackingConfig | null) {
  const config = normalizeTracking(requested);
  const enteredWeight = readNumber(entry.weight);
  if (!Number.isFinite(enteredWeight) || enteredWeight < 0) throw new Error("Enter a valid weight in kg.");
  const whole = (text: string) => {
    const value = readNumber(text);
    if (!Number.isInteger(value) || value < 0 || value > 1_000_000) throw new Error("Enter whole repetitions.");
    return value;
  };

  let left: number | undefined;
  let right: number | undefined;
  let reps: number;
  if (config.rep_input === "separate") {
    left = whole(entry.left);
    right = whole(entry.right);
    reps = left + right;
  } else {
    reps = whole(entry.reps);
    if (config.mode !== "standard") {
      if (config.rep_input === "combined" && reps % 2 !== 0) {
        throw new Error("For an odd combined count, choose Separate left and right reps.");
      }
      left = right = config.rep_input === "combined" ? reps / 2 : reps;
    }
    if (config.mode === "unilateral") reps = (left ?? 0) + (right ?? 0);
  }
  if (reps === 0) throw new Error("Log at least one repetition.");

  const combined = config.weight_input === "per_dumbbell" ? enteredWeight * config.dumbbells : enteredWeight;
  const weight_kg = config.load_rule === "working_dumbbell" ? combined / config.dumbbells : combined;
  if (!Number.isFinite(weight_kg * reps)) throw new Error("Enter a smaller weight or rep count.");
  const set_tracking: SetTracking = { ...config, version: 1, left_reps: left, right_reps: right };
  return { reps, weight_kg, set_tracking };
}

export function setVolumeKg(set: TrackedSet) {
  return (Number(set.reps) || 0) * (Number(set.weight_kg) || 0);
}

export function workoutVolumeKg(sets: readonly TrackedSet[]) {
  return sets.reduce((sum, set) => sum + setVolumeKg(set), 0);
}

export function workoutSetDetails(set: TrackedSet) {
  const tracking = set.set_tracking;
  const load = Number(set.weight_kg) || 0;
  const reps = Number(set.reps) || 0;
  const combinedKg = tracking?.load_rule === "working_dumbbell" ? load * tracking.dumbbells : load;
  const dumbbellKg = tracking?.dumbbells ? combinedKg / tracking.dumbbells : null;
  const left = tracking?.left_reps ?? null;
  const right = tracking?.right_reps ?? null;
  const side = left === 0 && right ? "right" : right === 0 && left ? "left" : null;
  const comparison = tracking?.version === 1
    ? tracking.mode === "standard" ? "standard" : `${tracking.mode}:${tracking.dumbbells}:${tracking.load_rule}${side ? `:${side}` : ""}`
    : "legacy";
  return { combinedKg, dumbbellKg, left, right, reps, volumeKg: setVolumeKg(set), load,
    side, comparison, comparisonWeight: dumbbellKg ?? load, comparisonReps: left === null || right === null ? reps
      : side ? Math.max(left, right) : Math.min(left, right) };
}

export function setEntryFromRecord(set: TrackedSet): SetEntry {
  const detail = workoutSetDetails(set);
  const tracking = set.set_tracking;
  return {
    weight: String(tracking?.weight_input === "per_dumbbell" ? detail.dumbbellKg ?? detail.combinedKg : detail.combinedKg),
    reps: String(tracking?.rep_input === "per_side" && detail.left !== null ? detail.left : detail.reps),
    left: detail.left === null ? "" : String(detail.left),
    right: detail.right === null ? "" : String(detail.right),
  };
}

export function convertSetEntry(entry: SetEntry, previous: SetTrackingConfig, next: SetTrackingConfig): SetEntry {
  if (previous.mode !== next.mode || previous.dumbbells !== next.dumbbells || previous.load_rule !== next.load_rule) return entry;
  try {
    const calculated = calculateWorkoutSet(entry, previous);
    const converted = setEntryFromRecord({ ...calculated, set_tracking: {
      ...calculated.set_tracking, rep_input: next.rep_input, weight_input: next.weight_input,
    } });
    return next.rep_input !== "separate" && calculated.set_tracking.left_reps !== calculated.set_tracking.right_reps
      ? { ...converted, reps: "" } : converted;
  } catch {
    return entry;
  }
}

export function formatTrainingNumber(value: number) {
  return value.toLocaleString(undefined, { maximumFractionDigits: 3 });
}

export function describeWorkoutSet(set: TrackedSet) {
  const detail = workoutSetDetails(set);
  if (detail.left === null || detail.right === null) {
    return `${detail.reps} reps × ${formatTrainingNumber(detail.load)} kg`;
  }
  const reps = detail.left === detail.right ? `${detail.left} reps/side` : `L ${detail.left} / R ${detail.right} reps`;
  const repSummary = set.set_tracking?.mode === "unilateral" ? `${reps} (${detail.reps} total)` : reps;
  const weight = detail.dumbbellKg === null ? `${formatTrainingNumber(detail.combinedKg)} kg load`
    : `${formatTrainingNumber(detail.dumbbellKg)} kg per dumbbell (${formatTrainingNumber(detail.combinedKg)} kg held)`;
  return `${repSummary} · ${weight}`;
}

export function describeTrackingConvention(set: TrackedSet) {
  const tracking = set.set_tracking;
  if (!tracking) return "Legacy logging";
  if (tracking.mode === "standard") return "Standard";
  const mode = TRACKING_MODES[tracking.mode];
  const side = workoutSetDetails(set).side;
  const sideLabel = side ? ` · ${side} side only` : "";
  if (!tracking.dumbbells) return mode + sideLabel;
  const load = tracking.load_rule === "working_dumbbell" ? ", working dumbbell per rep" : "";
  return `${mode} · ${tracking.dumbbells} dumbbell${tracking.dumbbells === 1 ? "" : "s"}${load}${sideLabel}`;
}
