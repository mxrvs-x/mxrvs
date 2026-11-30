import { macroFields, type DailyMacroLog } from "./dailyMacros";
import { formatMinutes, summarizeSleep, type SleepLog } from "./sleep";

export const REPORT_LOG_LIMIT = 30;

export type LogReport = {
  dates: string[];
  metrics: { label: string; unit: "kcal" | "g" | "min"; values: (number | null)[] }[];
};

export function macroReport(rows: DailyMacroLog[]): LogReport {
  const logs = [...rows].sort((a, b) => a.log_date.localeCompare(b.log_date));
  return {
    dates: logs.map((row) => row.log_date),
    metrics: macroFields.map(({ key, label, unit }) => ({ label, unit, values: logs.map((row) => row[key]) })),
  };
}

export function sleepReport(rows: SleepLog[]): LogReport {
  const logs = [...rows].sort((a, b) => a.log_date.localeCompare(b.log_date));
  const summaries = logs.map(summarizeSleep);
  return {
    dates: logs.map((row) => row.log_date),
    metrics: [
      { label: "Total sleep", unit: "min", values: summaries.map((row) => row.total) },
      { label: "Overnight sleep", unit: "min", values: summaries.map((row) => row.overnight) },
      { label: "Deducted awake", unit: "min", values: summaries.map((row, i) => logs[i].awakening_tracking === "complete" ? row.awake : null) },
      { label: "Naps", unit: "min", values: summaries.map((row) => row.naps) },
    ],
  };
}

export function reportAverage(values: (number | null)[]) {
  const valid = values.filter((value): value is number => value != null && Number.isFinite(value));
  return { count: valid.length, average: valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null };
}

export function reportValue(value: number | null, unit: LogReport["metrics"][number]["unit"]) {
  return value === null ? "—" : unit === "min" ? formatMinutes(Math.round(value))
    : `${value.toLocaleString(undefined, { maximumFractionDigits: 1 })} ${unit}`;
}

export function reportDate(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", month: "short", day: "numeric" });
}
