import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { toLocalDateKey } from "./dates";
import { parsePhase, PHASE_COLUMNS, type FitnessPhase, type PhaseCalculationSnapshot, type PhaseDraft } from "./fitnessPhases";

export function useFitnessPhases(client: SupabaseClient, enabled = true) {
  const [rows, setRows] = useState<FitnessPhase[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const busy = useRef(false);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    async function load() {
      try {
        const result = await client.from("fitness_phases").select(PHASE_COLUMNS)
          .order("start_date", { ascending: false }).abortSignal(controller.signal).overrideTypes<FitnessPhase[]>();
        if (result.error) throw result.error;
        if (!controller.signal.aborted) {
          setRows(result.data);
          setError("");
        }
      } catch {
        if (!controller.signal.aborted) setError("Couldn’t load fitness phases. Check your connection and try again.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [client, enabled, revision]);

  async function save(draft: PhaseDraft, id?: string, snapshot?: PhaseCalculationSnapshot) {
    const values = parsePhase(draft);
    if (busy.current) return false;
    busy.current = true;
    setSaving(true);
    try {
      const table = client.from("fitness_phases");
      const query = id ? table.update(values).eq("id", id)
        : table.insert({ ...values, calculation_snapshot: snapshot ? { ...snapshot, selected_calories: values.target_calories } : null });
      const { error: problem } = await query.select("id").single();
      if (problem?.code === "23505") throw new Error("A phase already starts on that date. Edit that entry or choose another date.");
      if (problem) throw new Error("Couldn’t save the phase. Check your connection and try again.");
      refresh();
      return true;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  const today = toLocalDateKey();
  return { rows, current: rows.find((row) => row.start_date <= today), today, loading, saving, error, refresh, save };
}
