"use client";

import { Pencil, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import LogReportChart from "@/app/components/LogReportChart";
import RecordTable from "@/app/components/RecordsTable";
import ReportTabs from "@/app/components/ReportTabs";
import { macroReport, REPORT_LOG_LIMIT } from "../../../../mobile/lib/logReports";
import Pagination from "@/app/components/Pagination";
import { supabase } from "@/lib/supabase";
import { appToast } from "@/lib/sweetAlert";
import { formatMacroDate, isMacroDate, macroFields, macroToday, type DailyMacroLog } from "../../../../mobile/lib/dailyMacros";
import { useDailyMacroHistory, useDailyMacros, useMacroLogEditor } from "../../../../mobile/lib/useDailyMacros";

export default function MacrosPage() {
  const [adding, setAdding] = useState(false);
  const [reportRevision, setReportRevision] = useState(0);
  const history = useDailyMacroHistory(supabase, 10);
  const [selectedLog, setSelectedLog] = useState<{ row: DailyMacroLog; edit?: boolean } | null>(null);

  return (
    <div className="page">
      <header className="page-header">
        <div><h1>Daily Macros</h1></div>
        <button className="button primary" type="button" aria-haspopup="dialog" onClick={() => setAdding(true)}>Add macros</button>
      </header>
      <ReportTabs reports={<MacrosReport key={reportRevision} />} records={(
        <section className="card stack" aria-labelledby="macro-history-heading">
          <div className="row between">
            <h2 id="macro-history-heading">Macro History</h2>
            <button className="button ghost" type="button" disabled={history.loading} onClick={history.refresh}>
              {history.error ? "Retry" : "Refresh"}
            </button>
          </div>
          {history.loading && <p className="muted" role="status">Loading history…</p>}
          {history.error && <p className="auth-error" role="alert">{history.error}</p>}
          {!history.loading && !history.error && history.rows.length === 0 && (
            <p className="muted">No macro logs yet.</p>
          )}
          {history.rows.length > 0 && (
            <RecordTable label="Macro history" columns={["Date", ...macroFields.map(({ label }) => label)]}>
              {history.rows.map((row) => (
                <tr key={row.log_date}>
                  <th scope="row"><button type="button" className="record-link" aria-haspopup="dialog" onClick={() => setSelectedLog({ row })}>{formatMacroDate(row.log_date)}</button></th>
                  {macroFields.map(({ key, unit }) => <td key={key}>{row[key]} {unit}</td>)}
                </tr>
              ))}
            </RecordTable>
          )}
          <Pagination page={history.page} totalPages={history.totalPages} onPageChange={history.setPage} />
        </section>
      )} />
      {adding && (
        <AddMacrosDialog onClose={() => setAdding(false)} onEdit={(row) => {
          setAdding(false);
          setSelectedLog({ row, edit: true });
        }} onSaved={() => {
          setAdding(false);
          history.refresh();
          setReportRevision((revision) => revision + 1);
          void appToast("Macros logged");
        }} />
      )}
      {selectedLog && (
        <MacroLogDialog
          row={selectedLog.row}
          startInEditMode={selectedLog.edit}
          onClose={() => setSelectedLog(null)}
          onSaved={history.refreshPage}
          onDeleted={() => {
            setSelectedLog(null);
            history.refresh();
            void appToast("Macro log deleted");
          }}
        />
      )}
    </div>
  );
}

function MacrosReport() {
  const history = useDailyMacroHistory(supabase, REPORT_LOG_LIMIT);
  return <LogReportChart title="Macro trends" report={macroReport(history.rows)} loading={history.loading}
    error={history.error} refresh={history.refresh} />;
}

function AddMacrosDialog({ onClose, onSaved, onEdit }: { onClose: () => void; onSaved: () => void; onEdit: (row: DailyMacroLog) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState(macroToday);
  const [saving, setSaving] = useState(false);
  const today = macroToday();

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function dismiss() {
    if (saving) return;
    dialog.current?.close();
    onClose();
  }

  return (
    <dialog ref={dialog} className="modal macro-dialog add-macros-dialog" aria-labelledby="add-macros-title" onCancel={(event) => {
      event.preventDefault();
      dismiss();
    }}>
      <div className="stack">
        <div className="row between">
          <h2 id="add-macros-title">Add macros</h2>
          <button className="icon-button" type="button" aria-label="Close" disabled={saving} onClick={dismiss}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="field">
          <div className="row between">
            <label htmlFor="macro-date">Date</label>
            <button className="button ghost" type="button" disabled={saving} onClick={() => setDate(today)}>Today</button>
          </div>
          <input className="input" id="macro-date" type="date" value={date} max={today}
            disabled={saving} onChange={(event) => setDate(event.target.value)} />
        </div>
        {isMacroDate(date) && date <= today ? (
          <MacroForm key={date} date={date} setSaving={setSaving} onEdit={(row) => {
            dialog.current?.close();
            onEdit(row);
          }} onSaved={() => {
            dialog.current?.close();
            onSaved();
          }} />
        ) : <p className="muted">Choose today or an earlier date.</p>}
      </div>
    </dialog>
  );
}

function MacroForm({ date, onSaved, setSaving, onEdit }: {
  date: string; onSaved: () => void; setSaving: (saving: boolean) => void; onEdit: (row: DailyMacroLog) => void;
}) {
  const log = useDailyMacros(supabase, date, onSaved);

  if (log.loading) return <p className="muted" role="status">Loading macros…</p>;
  if (!log.ready) return (
    <>
      <p className="auth-error" role="alert">{log.error}</p>
      <button className="button" type="button" onClick={log.reload}>Retry</button>
    </>
  );

  const existingLog = log.existingLog;
  if (log.existing) return (
    <div className="stack">
      <p className="muted" role="status">{log.error || "Macros are already logged for this date."}</p>
      {existingLog && <button className="button update" type="button" disabled={log.saving} onClick={() => onEdit(existingLog)}>Edit existing log</button>}
    </div>
  );

  return (
    <form className="stack" onSubmit={async (event) => {
      event.preventDefault();
      if (log.saving || !log.canSave) return;
      setSaving(true);
      try {
        await log.save();
      } finally {
        setSaving(false);
      }
    }}>
      <div className="grid macro-grid">
        {macroFields.map(({ key, label, unit }) => (
          <div className="field" key={key}>
            <label htmlFor={`macro-${key}`}>{label} ({unit})</label>
            <input
              className="input"
              id={`macro-${key}`}
              inputMode="decimal"
              placeholder="0"
              required
              value={log.draft[key]}
              disabled={log.saving}
              onChange={(event) => log.edit(key, event.target.value)}
            />
          </div>
        ))}
      </div>
      {log.error && <p className="auth-error" role="alert">{log.error}</p>}
      <button className="button primary" type="submit" disabled={log.saving || !log.canSave}>
        {log.saving ? "Saving…" : "Save macros"}
      </button>
    </form>
  );
}

function MacroValues({ row }: { row: DailyMacroLog }) {
  return (
    <span className="grid macro-grid">
      {macroFields.map(({ key, label, unit }) => (
        <span className="muted" key={key}>{label} <strong>{row[key]} {unit}</strong></span>
      ))}
    </span>
  );
}

function MacroLogDialog({ row, onClose, onSaved, onDeleted, startInEditMode }: {
  row: DailyMacroLog;
  startInEditMode?: boolean;
  onClose: () => void;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const editor = useMacroLogEditor(supabase, row, onSaved, onDeleted, startInEditMode);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="modal macro-dialog"
      aria-labelledby="macro-log-date"
      onCancel={(event) => {
        event.preventDefault();
        if (editor.saving || editor.deleting) return;
        if (editor.confirmingDelete) editor.setDeleteConfirmation(false);
        else if (editor.editing) editor.cancel();
        else onClose();
      }}
    >
      <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        void editor.save();
      }}>
        <div className="row between">
          <h2 id="macro-log-date">{formatMacroDate(row.log_date)}</h2>
          <button
            className="icon-button"
            type="button"
            aria-label="Close"
            title="Close"
            disabled={editor.saving || editor.deleting}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {editor.editing ? (
          <div className="grid macro-grid">
            {macroFields.map(({ key, label, unit }) => (
              <div className="field" key={key}>
                <label htmlFor={`edit-macro-${key}`}>{label} ({unit})</label>
                <input
                  className="input"
                  id={`edit-macro-${key}`}
                  inputMode="decimal"
                  value={editor.draft[key]}
                  disabled={editor.saving}
                  onChange={(event) => editor.edit(key, event.target.value)}
                />
              </div>
            ))}
          </div>
        ) : <MacroValues row={editor.row} />}
        {editor.confirmingDelete && <p>Delete this day’s macro log? This can’t be undone.</p>}
        {editor.error && <p className="auth-error" role="alert">{editor.error}</p>}
        <div className="grid macro-grid">
          {editor.confirmingDelete ? (
            <>
              <button className="button danger" type="button" disabled={editor.deleting} onClick={() => void editor.remove()}>
                {editor.deleting ? "Deleting…" : "Delete log"}
              </button>
              <button className="button" type="button" disabled={editor.deleting} onClick={() => editor.setDeleteConfirmation(false)}>Cancel</button>
            </>
          ) : editor.editing ? (
            <>
              <button className="button update" type="submit" disabled={editor.saving}>{editor.saving ? "Saving…" : "Save"}</button>
              <button className="button" type="button" disabled={editor.saving} onClick={editor.cancel}>Cancel</button>
            </>
          ) : (
            <>
              <button className="button update" type="button" aria-label="Update" title="Update" onClick={(event) => {
                event.preventDefault();
                editor.startEditing();
              }}><Pencil size={20} aria-hidden="true" /></button>
              <button className="button danger" type="button" aria-label="Delete" title="Delete" onClick={() => editor.setDeleteConfirmation(true)}>
                <Trash2 size={20} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </form>
    </dialog>
  );
}
