"use client";

import { Check, Minus, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useWebAccountId } from "@/lib/webAccount";
import ReportTabs from "@/app/components/ReportTabs";
import RecordsTable from "@/app/components/RecordsTable";
import Pagination from "@/app/components/Pagination";
import {
  ActivityCalendar,
  CreatineChart,
  CreatineLog,
  emptyCreatine,
  formatDate,
  toDateKey,
  useLocalState,
} from "@/app/components/shared";
import {
  deleteWebCreatine,
  loadWebCreatine,
  logWebCreatine,
  type SyncState,
} from "@/lib/webData";
import { appAlert, appConfirm, appToast } from "@/lib/sweetAlert";

const PAGE_SIZE = 10;

export default function CreatinePage() {
  const userId = useWebAccountId();
  const today = useMemo(() => toDateKey(), []);
  const [logs, setLogs] = useLocalState<CreatineLog[]>("mxrvs-web-creatine", emptyCreatine);
  const [selectedDate, setSelectedDate] = useState(today);
  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth());
  const [calendarYear, setCalendarYear] = useState(new Date().getFullYear());
  const [syncState, setSyncState] = useState<SyncState>("local");
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;

    loadWebCreatine(userId).then((data) => {
      if (!active) return;
      if (!data) {
        void appAlert(
          "Creatine Load Failed",
          "Could not load creatine history from Supabase.",
          "error",
        );
        return;
      }
      setLogs(data);
      setSyncState("supabase");
    });

    return () => {
      active = false;
    };
  }, [setLogs, userId]);

  const activeDates = useMemo(() => {
    return logs.reduce<Record<string, CreatineLog>>((acc, log) => {
      acc[log.date] = log;
      return acc;
    }, {});
  }, [logs]);

  const selectedLog = logs.find((log) => log.date === selectedDate) || null;
  const currentMonthLogs = logs.filter((log) => {
    const date = new Date(`${log.date}T00:00:00`);
    return date.getMonth() === calendarMonth && date.getFullYear() === calendarYear;
  });
  const totalPages = Math.max(1, Math.ceil(logs.length / PAGE_SIZE));
  const paginatedLogs = logs.slice(
    (page - 1) * PAGE_SIZE,
    page * PAGE_SIZE,
  );

  useEffect(() => {
    setPage((current) => Math.min(current, totalPages));
  }, [totalPages]);

  async function toggleLog() {
    if (selectedLog) {
      const confirmed = await appConfirm({
        title: "Remove Creatine Log?",
        text: `This will remove the 5g log for ${formatDate(selectedDate)}.`,
        confirmButtonText: "Remove",
        destructive: true,
      });

      if (!confirmed) return;

      const deleted = await deleteWebCreatine(selectedDate, userId);
      if (!deleted) {
        await appAlert(
          "Remove Failed",
          "Could not remove this creatine log. Please try again.",
          "error",
        );
        return;
      }

      setLogs((current) => current.filter((log) => log.date !== selectedDate));
      await appToast("Creatine log removed");
      return;
    }

    const savedLog = await logWebCreatine(selectedDate, userId);
    if (!savedLog) {
      await appAlert(
        "Log Failed",
        "Could not save this creatine log. Please try again.",
        "error",
      );
      return;
    }

    setLogs((current) => [
      savedLog,
      ...current,
    ].sort((a, b) => b.date.localeCompare(a.date)));
    await appToast("Creatine logged");
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Daily supplement</p>
          <h1>Creatine</h1>
          <p className="muted">Data source: {syncState === "supabase" ? "Supabase" : "Waiting for session"}</p>
        </div>
      </header>

      <ReportTabs reports={(
        <section className="grid two-col" style={{ alignItems: "start" }}>
          <div className="stack">
            <div className="card stack">
              <div className="row between">
                <div>
                  <h2>{selectedLog ? "Logged" : "Not logged"}</h2>
                  <p className="muted">{formatDate(selectedDate)}</p>
                </div>
                <div className={selectedLog ? "check-dot active" : "check-dot"} style={{ height: 66, width: 66 }}>
                  {selectedLog ? <Check size={30} /> : <Minus size={30} />}
                </div>
              </div>
              <button className={selectedLog ? "button danger" : "button primary"} onClick={toggleLog} type="button">
                {selectedLog ? <X size={18} aria-hidden="true" /> : <Check size={18} aria-hidden="true" />}
                {selectedLog ? "Remove Log" : "Log 5g"}
              </button>
            </div>

            <ActivityCalendar
              activeDates={activeDates}
              marker="5"
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              onVisibleMonthChange={(month, year) => {
                setCalendarMonth(month);
                setCalendarYear(year);
              }}
            />
          </div>
          <div className="card">
            <div className="row between">
              <h2>Attendance</h2>
              <strong className="muted">{currentMonthLogs.length} this month</strong>
            </div>
            <div className="chart-wrap">
              <CreatineChart logs={logs} />
            </div>
          </div>
        </section>
      )} records={(
        <section className="card stack">
          <div className="row between wrap"><h2>Creatine history</h2><strong className="muted">{logs.length} logs</strong></div>
          {logs.length === 0 ? <p className="muted">No creatine logs yet.</p> : (
            <RecordsTable label="Creatine history" columns={["Date", "Creatine"]}>
              {paginatedLogs.map((log) => <tr key={log.id}><th scope="row">{formatDate(log.date)}</th><td>{log.grams} g</td></tr>)}
            </RecordsTable>
          )}
          <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
        </section>
      )} />
    </div>
  );
}
