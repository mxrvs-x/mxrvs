import { DEFAULT_SLEEP_CUTOFF_MINUTES, sleepNightDate, type SleepEntry } from "./sleep";

export type SleepRecording = {
  startedAt: string;
  zone: string;
  cutoffMinutes?: number;
  awakenings: { wokeAt: string; resumedAt: string }[];
  awakeSince: string | null;
  finishedAt: string | null;
};

export function recordedSleepEntry(recording: SleepRecording): SleepEntry | null {
  const wake = recording.finishedAt;
  if (!wake) return null;
  const cutoff = recording.cutoffMinutes ?? DEFAULT_SLEEP_CUTOFF_MINUTES;

  return {
    log_date: sleepNightDate(recording.startedAt, recording.zone, cutoff),
    night_cutoff_minutes: cutoff,
    time_zone: recording.zone,
    bedtime_at: recording.startedAt,
    sleep_onset_at: recording.startedAt,
    onset_approximate: true,
    final_wake_at: wake,
    recorded_total_minutes: null,
    awakening_tracking: "partial",
    notes: null,
    sleep_awakenings: recording.awakenings.map(({ wokeAt, resumedAt }, position) => ({
      position, woke_at: wokeAt, woke_approximate: false, resumed_at: resumedAt,
      resumed_approximate: true, resume_type: "timed", deduct_from_sleep: true,
    })),
    sleep_naps: [],
  };
}

export function recordedSleepSeconds(recording: SleepRecording, now: number) {
  const end = recording.finishedAt ?? recording.awakeSince;
  const elapsed = (end ? Date.parse(end) : now) - Date.parse(recording.startedAt);
  const awake = recording.awakenings.reduce(
    (sum, { wokeAt, resumedAt }) => sum + Date.parse(resumedAt) - Date.parse(wokeAt), 0,
  );
  return Math.max(0, Math.floor((elapsed - awake) / 1000));
}
