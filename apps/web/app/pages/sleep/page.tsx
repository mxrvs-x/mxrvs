"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import LogReportChart from "@/app/components/LogReportChart";
import RecordsTable from "@/app/components/RecordsTable";
import RecordDateFilter from "@/app/components/RecordDateFilter";
import ReportTabs from "@/app/components/ReportTabs";
import { REPORT_LOG_LIMIT, sleepReport } from "../../../../mobile/lib/logReports";
import Pagination from "@/app/components/Pagination";
import { MiniStat } from "@/app/components/shared";
import { supabase } from "@/lib/supabase";
import { formatMinutes, sleepLocalTime, summarizeSleep, type SleepLog } from "../../../../mobile/lib/sleep";
import { useSleepLogs } from "../../../../mobile/lib/useSleepLogs";

const PAGE_SIZE = 10;

export default function SleepPage() {
  const [date, setDate] = useState("");
  const [page, setPage] = useState(1);
  const [selectedLog, setSelectedLog] = useState<SleepLog | null>(null);
  const detailsTrigger = useRef<HTMLButtonElement>(null);
  const logs = useSleepLogs(supabase, page, PAGE_SIZE, date);

  return (
    <div className="page stack">
      <header className="page-header">
        <div>
          <p className="eyebrow">Sleep</p>
          <h1>Sleep History</h1>
        </div>
        <span className="muted">Log sleep in the mobile app.</span>
      </header>
      <ReportTabs reports={<SleepReport />} records={(
        <section className="card stack">
          <div className="row between wrap">
            <h2>Sleep logs {!logs.loading && <span className="muted record-count">({logs.count})</span>}</h2>
            <RecordDateFilter date={date} onChange={(value) => { setDate(value); setPage(1); }} />
          </div>
          {logs.loading && <p className="muted" role="status">Loading sleep logs?</p>}
          {logs.error && <div className="stack">
            <p className="auth-error" role="alert">{logs.error}</p>
            <button className="button" type="button" onClick={() => { setPage(1); logs.refresh(); }}>Retry</button>
          </div>}
          {!logs.loading && !logs.error && logs.rows.length === 0 && <p className="muted">No sleep logs for this selection.</p>}
          {logs.rows.length > 0 && (
            <RecordsTable label="Sleep logs" columns={["Night of", "Total sleep", "Overnight", "Awakenings", "Deducted awake", "Naps"]}>
              {logs.rows.map((row) => {
                const summary = summarizeSleep(row);
                return (
                  <tr key={row.id}>
                    <th scope="row"><button type="button" className="record-link" aria-haspopup="dialog" onClick={(event) => {
                      detailsTrigger.current = event.currentTarget;
                      setSelectedLog(row);
                    }}>{displayLogDate(row.log_date)}</button></th>
                    <td>{formatMinutes(summary.total)}</td>
                    <td>{formatMinutes(summary.overnight)}</td>
                    <td>{summary.awakenings}</td>
                    <td>{formatMinutes(row.awakening_tracking === "complete" ? summary.awake : null)}</td>
                    <td>{formatMinutes(summary.naps)}</td>
                  </tr>
                );
              })}
            </RecordsTable>
          )}
          <Pagination page={page} totalPages={Math.ceil(logs.count / PAGE_SIZE)} onPageChange={setPage} />
        </section>
      )} />
      {selectedLog && <SleepDetails row={selectedLog} onClose={() => {
        setSelectedLog(null);
        detailsTrigger.current?.focus();
      }} />}
    </div>
  );
}

function displayLogDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { dateStyle: "medium" });
}

function SleepReport() {
  const logs = useSleepLogs(supabase, 1, REPORT_LOG_LIMIT, "", true, true);
  return <LogReportChart title="Sleep trends" report={sleepReport(logs.rows)} loading={logs.loading}
    error={logs.error} refresh={logs.refresh} />;
}

function SleepDetails({ row, onClose }: { row: SleepLog; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const summary = summarizeSleep(row);
  const time = (value: string | null, approximate = false) =>
    value ? `${approximate ? "≈ " : ""}${sleepLocalTime(value, row.time_zone)}` : "Unknown";

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  function close() {
    dialogRef.current?.close();
    onClose();
  }

  return (
    <dialog ref={dialogRef} className="modal sleep-dialog" aria-labelledby="sleep-dialog-date"
      onCancel={(event) => { event.preventDefault(); close(); }}>
      <div className="stack">
        <div className="row between">
          <h2 id="sleep-dialog-date">Night of {displayLogDate(row.log_date)}</h2>
          <button className="icon-button" type="button" aria-label="Close" onClick={close}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="row wrap">
          <MiniStat label={summary.totalLabel} value={formatMinutes(summary.total)} />
          <MiniStat label="Awakenings" value={summary.awakenings} />
          <MiniStat label="Naps" value={formatMinutes(summary.naps)} />
        </div>
        <div className="stack">
          <p className="muted">{row.time_zone}</p>
          {row.bedtime_at && <p>Bedtime · {time(row.bedtime_at)}</p>}
          <p>Fell asleep · {time(row.sleep_onset_at, row.onset_approximate)}</p>
          <p>Final wake-up · {time(row.final_wake_at)}</p>
          <p>Overnight · {formatMinutes(summary.overnight)} · Deducted awake time · {formatMinutes(summary.awake)}</p>
          {row.sleep_awakenings.length > 0 && (
            <ul className="notes-list">
              {row.sleep_awakenings.map((a) => <li key={a.position}>
                Woke · {time(a.woke_at, a.woke_approximate)}. Fell back asleep · {
                  a.resume_type === "immediate" ? "Immediately" : time(a.resumed_at, a.resumed_approximate)
                }. {a.deduct_from_sleep ? "Deducted from sleep" : "Counted only"}.
              </li>)}
            </ul>
          )}
          {row.sleep_naps.map((nap) => <p key={nap.started_at}>Nap · {time(nap.started_at)} to {time(nap.ended_at)}</p>)}
          {row.notes && <p className="muted" style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>{row.notes}</p>}
        </div>
      </div>
    </dialog>
  );
}
