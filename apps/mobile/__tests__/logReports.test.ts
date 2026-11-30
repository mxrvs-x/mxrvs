import { macroReport, reportAverage, sleepReport } from "../lib/logReports";
import type { SleepLog } from "../lib/sleep";

test("macro charts align each metric with its date, oldest first", () => {
  const older = { log_date: "2026-11-01", calories: 2400, protein_g: 150, carbs_g: 270, fat_g: 80 };
  const newer = { log_date: "2026-11-03", calories: 2700, protein_g: 170, carbs_g: 335, fat_g: 75 };
  const report = macroReport([newer, older]);
  expect(report.dates).toEqual([older.log_date, newer.log_date]);
  expect(report.metrics[1].values).toEqual([150, 170]);
  expect(reportAverage(report.metrics[0].values)).toEqual({ count: 2, average: 2550 });
});

test("sleep averages omit unknown durations but include recorded zero awake minutes", () => {
  const complete: SleepLog = {
    id: "complete", log_date: "2026-11-01", time_zone: "Asia/Manila", bedtime_at: null,
    sleep_onset_at: "2026-10-31T15:00:00Z", onset_approximate: false, final_wake_at: "2026-10-31T22:00:00Z",
    recorded_total_minutes: null, awakening_tracking: "complete", notes: null, sleep_awakenings: [], sleep_naps: [],
  };
  const partial: SleepLog = {
    ...complete, id: "partial", log_date: "2026-11-02", sleep_onset_at: null, final_wake_at: null,
    recorded_total_minutes: 450, awakening_tracking: "partial",
  };
  const report = sleepReport([partial, complete]);
  expect(report.metrics[0].values).toEqual([420, 450]);
  expect(reportAverage(report.metrics[1].values)).toEqual({ count: 1, average: 420 });
  expect(reportAverage(report.metrics[2].values)).toEqual({ count: 1, average: 0 });
  expect(reportAverage([null])).toEqual({ count: 0, average: null });
});
