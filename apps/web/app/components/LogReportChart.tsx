"use client";

import { useState } from "react";
import { Bar, Line } from "react-chartjs-2";
import { MiniStat, useChartOptions } from "@/app/components/shared";
import { REPORT_LOG_LIMIT, reportAverage, reportDate, reportValue, type LogReport } from "../../../mobile/lib/logReports";

export default function LogReportChart({ title, report, loading, error, refresh }: {
  title: string; report: LogReport; loading: boolean; error: string; refresh: () => void;
}) {
  const [selected, setSelected] = useState(0);
  const options = useChartOptions();
  const metric = report.metrics[selected];
  const { count, average } = reportAverage(metric.values);

  return (
    <section className="card stack">
      <div className="row between wrap">
        <h2>{title}</h2>
        <button className="button ghost" type="button" disabled={loading} onClick={refresh}>{error ? "Retry" : "Refresh"}</button>
      </div>
      {loading ? <p role="status">Loading reports…</p> : error ? <p role="alert">{error}</p> : report.dates.length === 0 ? (
        <p className="muted">No records to chart yet.</p>
      ) : (
        <>
          <div className="chips" aria-label="Chart metric">
            {report.metrics.map(({ label }, index) => (
              <button className={selected === index ? "chip active" : "chip"} type="button" key={label}
                aria-pressed={selected === index} onClick={() => setSelected(index)}>{label}</button>
            ))}
          </div>
          <div className="row wrap">
            <MiniStat label="Average" value={reportValue(average, metric.unit)} />
            <MiniStat label="Logs with data" value={String(count)} />
          </div>
          <p className="muted">Up to {REPORT_LOG_LIMIT} latest logs · {reportDate(report.dates[0])} to {reportDate(report.dates.at(-1)!)}</p>
          {count === 0 ? <p className="muted">No recorded values for this metric.</p> : (
            <div className="chart-wrap">
              <Line aria-label={`${metric.label} by log date, in ${metric.unit}`} options={{
                ...options, plugins: { ...options.plugins, legend: { display: false } },
                scales: { ...options.scales, y: { ...options.scales.y, type: "linear", beginAtZero: true, title: { display: true, text: metric.unit } } },
              }} data={{ labels: report.dates.map(reportDate), datasets: [{
                label: `${metric.label} (${metric.unit})`, data: metric.values, spanGaps: false,
                borderColor: "#22aadd", backgroundColor: "#22aadd", pointRadius: 3,
              }] }} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function ExerciseCoverageChart({ groups }: { groups: { label: string; count: number }[] }) {
  const options = useChartOptions();
  return (
    <div className="chart-wrap">
      <Bar aria-label="Exercise count by target muscle" options={{
        ...options, indexAxis: "y", plugins: { ...options.plugins, legend: { display: false } },
        scales: { ...options.scales, x: { ...options.scales.x, type: "linear", beginAtZero: true, ticks: { ...options.scales.x.ticks, precision: 0 } } },
      }} data={{
        labels: groups.map(({ label }) => label),
        datasets: [{ label: "Exercises", data: groups.map(({ count }) => count), backgroundColor: "#22aadd" }],
      }} />
    </div>
  );
}
