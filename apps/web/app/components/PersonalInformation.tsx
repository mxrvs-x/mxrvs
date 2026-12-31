"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { MiniStat, formatDate, toDateKey } from "@/app/components/shared";
import { supabase } from "@/lib/supabase";
import { ageOnDate, genderOptions, updatePersonalGender, type PersonalInformation as Fields } from "../../../mobile/lib/personalFitness";
import { usePersonalInformation } from "../../../mobile/lib/usePersonalInformation";

export default function PersonalInformation({ userId }: { userId: string }) {
  const { value, error, refresh, save } = usePersonalInformation(supabase, userId);
  const [draft, setDraft] = useState<Fields | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const editing = draft !== null;

  useEffect(() => {
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!editing || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [editing]);

  function dismiss() {
    if (!saving) setDraft(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      await save(draft);
      setDraft(null);
    } catch (problem) {
      setSaveError((problem as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card stack" aria-labelledby="personal-information">
      <div className="row between wrap">
        <h2 id="personal-information">Personal Information</h2>
        {value && <button className="button update" type="button" onClick={() => { setSaveError(""); setDraft(value); }}>Edit Personal Information</button>}
      </div>
      {!value && (error ? <div className="row wrap"><p role="alert">{error}</p><button type="button" className="button" onClick={refresh}>Retry</button></div>
        : <p className="muted" role="status">Loading personal information…</p>)}
      {value && <div className="grid two-col">
        <MiniStat label="Date of birth" value={value.date_of_birth ? formatDate(value.date_of_birth) : "Unspecified"} />
        <MiniStat label="Age" value={ageOnDate(value.date_of_birth)?.toString() ?? "Unspecified"} />
        <MiniStat label="Gender" value={value.gender ?? "Unspecified"} />
        <MiniStat label="Sex for calorie estimates" value={value.biological_sex === "male" ? "Male" : value.biological_sex === "female" ? "Female" : "Unspecified"} />
      </div>}
      {draft && <dialog ref={dialogRef} className="personal-information-dialog" aria-labelledby="personal-information-editor-title"
        onCancel={(event) => { event.preventDefault(); dismiss(); }}>
        <form className="stack" onSubmit={submit}>
          <div className="row between">
            <h2 id="personal-information-editor-title">Edit Personal Information</h2>
            <button className="icon-button" onClick={dismiss} aria-label="Close" type="button" disabled={saving}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <fieldset className="stack fitness-phase-fields" disabled={saving}>
            <label>Date of birth<input className="input" type="date" max={toDateKey()} value={draft.date_of_birth ?? ""}
              onChange={(event) => setDraft({ ...draft, date_of_birth: event.target.value || null })} /></label>
            <label>Gender (optional)<select id="personal-gender" className="input" value={draft.gender ?? ""}
              onChange={(event) => setDraft(updatePersonalGender(draft, event.target.value))}>
              {genderOptions(value?.gender).map((option) => <option key={option} value={option}>{option || "Unspecified"}</option>)}
            </select></label>
            <div className="stack">
              <label htmlFor="personal-formula-sex">Sex for calorie estimates</label>
              <small id="personal-formula-sex-help" className="muted">BMR estimates calories you burn at rest. Selecting Male or Female above preselects an equation. You can change the choice or leave it unspecified.</small>
              <select id="personal-formula-sex" className="input" aria-describedby="personal-formula-sex-help" value={draft.biological_sex ?? ""}
                onChange={(event) => setDraft({ ...draft, biological_sex: (event.target.value || null) as Fields["biological_sex"] })}>
                <option value="">Unspecified</option><option value="female">Female equation</option><option value="male">Male equation</option>
              </select>
            </div>
          </fieldset>
          {saveError && <p role="alert">{saveError}</p>}
          <button className="button primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save personal information"}</button>
        </form>
      </dialog>}
    </section>
  );
}
