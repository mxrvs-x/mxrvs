"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { formatDate, MiniStat } from "@/app/components/shared";
import { supabase } from "@/lib/supabase";
import {
  ACTIVITY_LEVELS, calculateTargets, estimatedPhaseDraft, phaseDraft, PHASE_LABELS, TARGET_FIELDS,
  type FitnessPhase, type PhaseDraft, type PhaseKind,
} from "../../../mobile/lib/fitnessPhases";
import { useFitnessPhases } from "../../../mobile/lib/useFitnessPhases";

export default function FitnessPhases({ weight, height }: { weight?: number | null; height?: number | null }) {
  const { rows, current, today, loading, saving, error, refresh, save } = useFitnessPhases(supabase);
  const [editor, setEditor] = useState<{ row?: FitnessPhase } | null>(null);

  useEffect(() => {
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  return (
    <section className="card stack" aria-labelledby="fitness-phase-title">
      <div className="row between wrap">
        <h2 id="fitness-phase-title">Fitness phase</h2>
        {!loading && !error && (
          <button className="button primary" type="button" onClick={() => setEditor({})}>New phase</button>
        )}
      </div>
      {loading && <p role="status">Loading fitness phases…</p>}
      {error && <div className="row wrap"><p role="alert">{error}</p><button className="button" onClick={refresh}>Retry</button></div>}
      {!loading && !error && !current && <p className="muted">No current phase. Set one to give HERA your daily targets.</p>}
      {current && (
        <>
          <div className="row between wrap">
            <div>
              <h3>{PHASE_LABELS[current.phase]}</h3>
              <small className="muted">{formatDate(current.start_date)} · Target end {formatDate(current.target_end_date)}</small>
            </div>
            <button className="button update" type="button" onClick={() => setEditor({ row: current })}>Edit current phase</button>
          </div>
          <div className="row wrap">
            {TARGET_FIELDS.map(({ key, label, unit }) => <MiniStat key={key} label={label} value={`${current[key]} ${unit}`} />)}
          </div>
        </>
      )}
      {editor && <PhaseEditor row={editor.row} weight={weight} height={height} saving={saving} save={save} close={() => setEditor(null)} />}
      {rows.some((row) => row.id !== current?.id) && (
        <details>
          <summary>Other phases</summary>
          {rows.filter((row) => row.id !== current?.id).map((row) => (
            <div className="row between wrap fitness-phase-history" key={row.id}>
              <div>
                <strong>{PHASE_LABELS[row.phase]}</strong>{" "}
                <small className="muted">{formatDate(row.start_date)} · Target end {formatDate(row.target_end_date)} · {row.start_date > today ? "Scheduled" : "Past"}</small>
                <div className="muted">{TARGET_FIELDS.map(({ key, label, unit }) => `${label} ${row[key]} ${unit}`).join(" · ")}</div>
              </div>
              <button type="button" className="button update" onClick={() => setEditor({ row })}>Edit</button>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

function PhaseEditor({ row, weight, height, saving, save, close }: {
  row?: FitnessPhase; weight?: number | null; height?: number | null; saving: boolean;
  save: (draft: PhaseDraft, id?: string) => Promise<boolean>; close: () => void;
}) {
  const [draft, setDraft] = useState(() => phaseDraft(row));
  const [inputs, setInputs] = useState({ weight: String(weight ?? ""), height: String(height ?? ""), age: "", sex: "", activity: "" });
  const [error, setError] = useState("");
  const [estimate, setEstimate] = useState<number>();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  function dismiss() {
    if (saving) return;
    dialog.current?.close();
    close();
  }

  function calculate() {
    setError("");
    setEstimate(undefined);
    try {
      const result = calculateTargets({ ...inputs, phase: draft.phase });
      setEstimate(result.maintenance);
      setDraft(estimatedPhaseDraft(draft, result.targets));
    } catch (problem) {
      setError((problem as Error).message);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      if (await save(draft, row?.id)) {
        dialog.current?.close();
        close();
      }
    } catch (problem) {
      setError((problem as Error).message);
    }
  }

  return (
    <dialog ref={dialog} className="fitness-phase-dialog" aria-labelledby="fitness-phase-editor-title" onCancel={(event) => {
      event.preventDefault();
      dismiss();
    }}>
      <form className="stack" onSubmit={submit}>
        <h2 id="fitness-phase-editor-title">{row ? "Edit phase" : "New phase"}</h2>
        <p className="muted">HERA uses the latest phase that has started. The target end date is a planning milestone.</p>
        <fieldset className="stack fitness-phase-fields" disabled={saving}>
          <div className="grid two-col">
            <label>Phase<select className="input" value={draft.phase} onChange={(e) => { setDraft({ ...draft, phase: e.target.value as PhaseKind }); setEstimate(undefined); }}>
              {Object.entries(PHASE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
            <label>Start date<input className="input" type="date" required value={draft.start_date} onChange={(e) => setDraft({ ...draft, start_date: e.target.value })} /></label>
            <label>Target end date<input className="input" type="date" min={draft.start_date} required value={draft.target_end_date} onChange={(e) => setDraft({ ...draft, target_end_date: e.target.value })} /></label>
          </div>
          <details>
            <summary>Calculate daily targets</summary>
            <div className="grid two-col fitness-phase-history">
              {([["weight", "Weight (kg)"], ["height", "Height (cm)"], ["age", "Age"]] as const).map(([key, label]) => (
                <label key={key}>{label}<input className="input" inputMode={key === "age" ? "numeric" : "decimal"} value={inputs[key]} onChange={(e) => setInputs({ ...inputs, [key]: e.target.value })} /></label>
              ))}
              <label>Sex used by formula<select className="input" value={inputs.sex} onChange={(e) => setInputs({ ...inputs, sex: e.target.value })}>
                <option value="">Choose</option><option value="female">Female</option><option value="male">Male</option>
              </select></label>
              <label>Activity level<select className="input" value={inputs.activity} onChange={(e) => setInputs({ ...inputs, activity: e.target.value })}>
                <option value="">Choose</option>{ACTIVITY_LEVELS.map(({ label, factor }) => <option key={factor} value={factor}>{label}</option>)}
              </select></label>
            </div>
            <p className="muted">The estimate splits calories into 25% protein, 50% carbs, and 25% fat. You can edit the targets before saving.</p>
            <button type="button" className="button" onClick={calculate}>Fill targets from estimate</button>
            {estimate !== undefined && <p role="status">Estimated maintenance {estimate.toLocaleString()} kcal/day</p>}
          </details>
          <div className="grid two-col">
            {TARGET_FIELDS.map(({ key, label, unit, min, max }) => (
              <label key={key}>{label} ({unit}/day)<input className="input" required type="number" step="0.01" min={min} max={max} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} /></label>
            ))}
          </div>
          {error && <p role="alert">{error}</p>}
          <div className="row wrap">
            <button className={row ? "button update" : "button primary"} type="submit">{saving ? "Saving…" : "Save phase"}</button>
            <button className="button" type="button" onClick={dismiss}>Cancel</button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
