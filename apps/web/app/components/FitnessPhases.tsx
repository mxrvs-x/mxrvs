"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { MacroBreakdown, MacroPlanFields } from "@/app/components/MacroPlan";
import { useMacroPlanner } from "../../../mobile/lib/useMacroPlanner";
import { formatDate, MiniStat } from "@/app/components/shared";
import { supabase } from "@/lib/supabase";
import {
  ACTIVITY_LEVELS, phaseCalculationSummary, phaseDraft, PHASE_LABELS, TARGET_FIELDS,
  type FitnessPhase, type PhaseCalculationSnapshot, type PhaseDraft, type PhaseKind,
} from "../../../mobile/lib/fitnessPhases";
import { useFitnessPhases } from "../../../mobile/lib/useFitnessPhases";
import { usePhaseCalculator } from "../../../mobile/lib/usePhaseCalculator";
import { describeBodyComposition, describeFitnessActivity, describeObservedMaintenance, fitnessMacroContext } from "../../../mobile/lib/personalFitnessData";

export default function FitnessPhases({ userId }: { userId: string }) {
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
          {current.calculation_snapshot && <p className="muted">{phaseCalculationSummary(current.calculation_snapshot)}</p>}
          <div className="row wrap">
            {TARGET_FIELDS.map(({ key, label, unit }) => <MiniStat key={key} label={label} value={`${current[key]} ${unit}`} />)}
          </div>
        </>
      )}
      {editor && <PhaseEditor row={editor.row} userId={userId} saving={saving} save={save} close={() => setEditor(null)} />}
      {rows.some((row) => row.id !== current?.id) && (
        <details>
          <summary>Other phases</summary>
          {rows.filter((row) => row.id !== current?.id).map((row) => (
            <div className="row between wrap fitness-phase-history" key={row.id}>
              <div>
                <strong>{PHASE_LABELS[row.phase]}</strong>{" "}
                <small className="muted">{formatDate(row.start_date)} · Target end {formatDate(row.target_end_date)} · {row.start_date > today ? "Scheduled" : "Past"}</small>
                {row.calculation_snapshot && <p className="muted">{phaseCalculationSummary(row.calculation_snapshot)}</p>}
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

function PhaseEditor({ row, userId, saving, save, close }: {
  row?: FitnessPhase; userId: string; saving: boolean;
  save: (draft: PhaseDraft, id?: string, snapshot?: PhaseCalculationSnapshot) => Promise<boolean>; close: () => void;
}) {
  const [draft, setDraft] = useState(() => phaseDraft(row));
  const calculatorData = usePhaseCalculator(supabase, userId, "/api/assistant");
  const { inputs, profile, activity, observed, missing, loading, profileError, retry, heraBusy, heraError } = calculatorData;
  const planner = useMacroPlanner(row, draft, setDraft, {
    ...fitnessMacroContext(profile, activity, Number(inputs.weight) || null),
    age: inputs.age.trim() ? Number(inputs.age) : null,
  });
  function setInput(key: keyof typeof inputs, value: string) {
    calculatorData.edit(key, value);
    setEstimate(undefined);
  }
  const [error, setError] = useState("");
  const [estimate, setEstimate] = useState<ReturnType<typeof calculatorData.estimate>>();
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
      setEstimate(calculatorData.estimate(draft.phase));
    } catch (problem) {
      setError((problem as Error).message);
    }
  }

  async function askHera() {
    setEstimate(undefined);
    setError("");
    const suggestion = await calculatorData.estimateWithHera(draft.phase);
    if (suggestion) setEstimate(suggestion);
  }

  function applyEstimate() {
    if (!estimate) return;
    planner.applyEstimate(estimate);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      const prepared = planner.prepareSave();
      if (await save(prepared.draft, row?.id, prepared.snapshot)) {
        dialog.current?.close();
        close();
      }
    } catch (problem) {
      setError((problem as Error).message);
    }
  }

  const targetPreview = estimate && (
    <div className="stack">
      <p role="status">{estimate.snapshot.equation} · BMR {estimate.bmr.toLocaleString()} kcal/day × {estimate.multiplier} · Estimated TDEE {estimate.maintenance.toLocaleString()} kcal/day</p>
      <p className="muted">Suggested target {estimate.targets.target_calories.toLocaleString()} kcal/day.{estimate.snapshot.temporary_inputs.length ? ` Temporary inputs: ${estimate.snapshot.temporary_inputs.join(", ")}.` : ""}</p>
      {estimate.assessment && <>
        <p>{estimate.assessment.explanation}</p>
        <p className="muted">{estimate.assessment.activitySummary}</p>
      </>}
      <MacroBreakdown plan={estimate.macroPlan} />
      <div><button type="button" className="button update" onClick={applyEstimate} disabled={heraBusy}>Apply suggested targets</button></div>
    </div>
  );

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
            <label>Phase<select className="input" disabled={heraBusy} value={draft.phase} onChange={(e) => { setDraft({ ...draft, phase: e.target.value as PhaseKind }); setEstimate(undefined); }}>
              {Object.entries(PHASE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
            <label>Start date<input className="input" type="date" required value={draft.start_date} onChange={(e) => setDraft({ ...draft, start_date: e.target.value })} /></label>
            <label>Target end date<input className="input" type="date" min={draft.start_date} required value={draft.target_end_date} onChange={(e) => setDraft({ ...draft, target_end_date: e.target.value })} /></label>
          </div>
          <div><button type="button" className="button" onClick={() => void askHera()} disabled={heraBusy}>{heraBusy ? "HERA is reviewing activity…" : "Estimate with HERA"}</button></div>
          {heraError && <p role="alert">{heraError}</p>}
          {estimate?.assessment && targetPreview}
          <details>
            <summary>Manual calculator</summary>
            {loading && <p role="status">Loading current measurements…</p>}
            {profileError && <div className="row wrap">
              <p role="alert">Couldn’t refresh the profile. You can retry or enter targets manually.</p>
              <button type="button" className="button" onClick={retry}>Retry profile</button>
            </div>}
            {!loading && !profileError && missing.length > 0 && <>
              <p className="muted">Missing profile inputs · {missing.join(", ")}. Complete Personal Information or Body Stats, enter values for this estimate, or set targets manually.</p>
              <button type="button" className="button" onClick={dismiss}>Back to Profile</button>
            </>}
            {profile?.bmi != null && <p className="muted">Latest BMI {profile.bmi.toFixed(2)}.</p>}
            {activity && <p className="muted">{describeFitnessActivity(activity)}</p>}
            {observed && <p className="muted">{describeObservedMaintenance(observed)}</p>}
            <div className="grid two-col fitness-phase-history">
              {([["weight", "Weight for BMR (kg)"], ["height", "Height (cm)"], ["age", "Age"]] as const).map(([key, label]) => (
                <label key={key}>{label}<input className="input" inputMode={key === "age" ? "numeric" : "decimal"} value={inputs[key]} onChange={(e) => setInput(key, e.target.value)} /></label>
              ))}
              <label>Sex used by formula<select className="input" value={inputs.sex} onChange={(e) => setInput("sex", e.target.value)}>
                <option value="">Choose</option><option value="female">Female</option><option value="male">Male</option>
              </select></label>
              <label>Activity level<select className="input" value={inputs.activity} onChange={(e) => setInput("activity", e.target.value)}>
                <option value="">Choose</option>{ACTIVITY_LEVELS.map(({ label, factor }) => <option key={factor} value={factor}>{label}</option>)}
              </select></label>
            </div>
            <button type="button" className="button" onClick={calculate} disabled={loading || heraBusy}>Estimate daily targets</button>
            {estimate && !estimate.assessment && targetPreview}
          </details>
          {profile && <p className="muted">{describeBodyComposition(profile)}</p>}
          <MacroPlanFields draft={draft} planner={planner} />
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
