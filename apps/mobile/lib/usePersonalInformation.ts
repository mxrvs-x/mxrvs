import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { EMPTY_PERSONAL, type PersonalInformation } from "./personalFitness";
import { readFitnessBodyStats, saveFitnessBodyStats } from "./personalFitnessData";

export function usePersonalInformation(client: SupabaseClient, userId: string, enabled = true) {
  const [value, setValue] = useState<PersonalInformation | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((n) => n + 1), []);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void readFitnessBodyStats(client, userId).then((stats) => {
      if (!active) return;
      setValue(stats ?? EMPTY_PERSONAL);
      setError("");
    }).catch(() => {
      if (!active) return;
      setValue(null);
      setError("Couldn’t load personal information.");
    });
    return () => { active = false; };
  }, [client, enabled, revision, userId]);

  async function save(personal: PersonalInformation) {
    setValue(await saveFitnessBodyStats(client, userId, { personal }));
    refresh();
  }

  return { value, error, refresh, save };
}
