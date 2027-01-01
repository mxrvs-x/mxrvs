"use client";

import { useRef, useState, type FormEvent } from "react";
import { Modal, type WorkoutSet } from "./shared";
import WorkoutTrackingFields from "./WorkoutTrackingFields";
import type { SavedSetValues } from "../../../mobile/lib/workoutSetData";
import {
  calculateWorkoutSet, convertSetEntry, describeWorkoutSet, formatTrainingNumber, normalizeTracking, setEntryFromRecord, setRepLabel, setVolumeKg, setWeightLabel,
} from "../../../mobile/lib/workoutSetTracking";

export default function EditWorkoutSet({ set, close, save }: {
  set: WorkoutSet; close: () => void; save: (values: SavedSetValues) => Promise<boolean>;
}) {
  const [config, setConfig] = useState(() => normalizeTracking(set.set_tracking));
  const [entry, setEntry] = useState(() => setEntryFromRecord(set));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  let preview;
  try {
    preview = calculateWorkoutSet(entry, config);
  } catch {
    preview = null;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    setError("");
    let values;
    try {
      values = calculateWorkoutSet(entry, config);
    } catch (issue) {
      setError((issue as Error).message);
      return;
    }
    lock.current = true;
    setBusy(true);
    try {
      if (!(await save(values))) setError("Could not save the set. Try again.");
    } catch {
      setError("Could not save the set. Try again.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function field(key: keyof typeof entry, label: string, fractional = false) {
    return <label key={key}>{label}
      <input className="input" type="number" min="0" step={fractional ? "any" : "1"} required
        value={entry[key]} onChange={(event) => { setEntry({ ...entry, [key]: event.target.value }); setError(""); }} />
    </label>;
  }

  return <Modal title={`Edit ${set.exercise_name} · Set ${set.set_number}`} onClose={() => { if (!busy) close(); }}>
    <form className="stack" onSubmit={submit}>
      <details><summary>Set tracking</summary><WorkoutTrackingFields config={config} onChange={(next) => {
        setEntry(convertSetEntry(entry, config, next));
        setConfig(next);
        setError("");
      }} /></details>
      <div className="grid two-col">
        {config.rep_input === "separate" ? [field("left", "Left reps"), field("right", "Right reps")]
          : field("reps", setRepLabel(config))}
        {field("weight", setWeightLabel(config), true)}
      </div>
      {preview && <p className="muted">{describeWorkoutSet(preview)} · {formatTrainingNumber(setVolumeKg(preview))} kg volume</p>}
      {error && <p role="alert">{error}</p>}
      <button className="button primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save set"}</button>
    </form>
  </Modal>;
}
