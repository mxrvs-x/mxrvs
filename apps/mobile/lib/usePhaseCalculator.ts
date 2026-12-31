import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useRef, useState } from "react";
import { toLocalDateKey } from "./dates";
import { estimatePhaseTargets, type PhaseEstimate, type PhaseKind } from "./fitnessPhases";
import { fitnessMacroContext, readFitnessActivity, readObservedMaintenance, readPersonalFitness, type FitnessActivity, type PersonalFitness } from "./personalFitnessData";

const profileFields = { weight: "weight", height: "height", age: "date of birth", sex: "formula sex" } as const;
type Inputs = Record<keyof typeof profileFields | "activity", string>;

export function usePhaseCalculator(client: SupabaseClient, userId: string, assistantEndpoint: string) {
  const [profile, setProfile] = useState<PersonalFitness | null>(null);
  const [activity, setActivity] = useState<FitnessActivity | null>(null);
  const [observed, setObserved] = useState<Awaited<ReturnType<typeof readObservedMaintenance>>>(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [overrides, setOverrides] = useState<Partial<Inputs>>({});
  const [heraBusy, setHeraBusy] = useState(false);
  const [heraError, setHeraError] = useState("");
  const heraRequest = useRef<AbortController | null>(null);

  useEffect(() => () => heraRequest.current?.abort(), []);

  useEffect(() => {
    let active = true;
    void readPersonalFitness(client, userId).then((value) => {
      if (active) setProfile(value);
    }).catch(() => {
      if (active) setProfileError(true);
    }).finally(() => { if (active) setLoading(false); });
    void readFitnessActivity(client, userId).then((value) => { if (active) setActivity(value); }).catch(() => {});
    void readObservedMaintenance(client, userId).then((value) => { if (active) setObserved(value); }).catch(() => {});
    return () => { active = false; };
  }, [client, revision, userId]);

  const defaults: Inputs = {
    weight: String(profile?.referenceWeightKg ?? ""), height: String(profile?.heightCm ?? ""),
    age: String(profile?.age ?? ""), sex: profile?.formulaSex ?? "", activity: "",
  };
  const inputs = { ...defaults, ...overrides };
  const fields = Object.keys(profileFields) as (keyof typeof profileFields)[];
  const missing = fields.filter((key) => !defaults[key]).map((key) => profileFields[key]);

  function estimate(phase: PhaseKind) {
    return estimatePhaseTargets({ ...inputs, phase, macroContext: fitnessMacroContext(profile, activity, Number(inputs.weight)) }, toLocalDateKey(),
      fields.filter((key) => inputs[key] !== defaults[key]).map((key) => profileFields[key]));
  }

  async function estimateWithHera(phase: PhaseKind): Promise<PhaseEstimate | undefined> {
    if (heraRequest.current) return;
    if (!assistantEndpoint) {
      setHeraError("HERA is awaiting setup on this device. You can use the manual calculator.");
      return;
    }
    const controller = new AbortController();
    heraRequest.current = controller;
    setHeraBusy(true);
    setHeraError("");
    try {
      const { data: { session } } = await client.auth.getSession();
      if (controller.signal.aborted) return;
      if (!session || session.user.id !== userId) throw new Error("Sign in to estimate targets with HERA.");
      const response = await fetch(assistantEndpoint, {
        method: "POST", signal: controller.signal,
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ type: "phase_estimate", phase, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
      });
      const result = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok || !result?.estimate?.assessment || !result.estimate.targets) {
        throw new Error(typeof result?.error === "string" ? result.error : "HERA couldn’t finish the estimate. Try again.");
      }
      if (!result.estimate.macroPlan || !Array.isArray(result.estimate.macroPlan.rows)) {
        throw new Error("This HERA server needs an update to calculate macros. You can use the manual calculator.");
      }
      return result.estimate;
    } catch (problem) {
      if (!controller.signal.aborted) {
        setHeraError(problem instanceof Error && !(problem instanceof TypeError)
          ? problem.message : "Couldn’t reach HERA. Check your connection and try again.");
      }
    } finally {
      heraRequest.current = null;
      if (!controller.signal.aborted) setHeraBusy(false);
    }
  }

  function retry() {
    setLoading(true);
    setProfileError(false);
    setRevision((n) => n + 1);
  }

  return { profile, activity, observed, inputs, missing, loading, profileError, retry, estimate,
    heraBusy, heraError, estimateWithHera,
    edit: (key: keyof Inputs, value: string) => setOverrides((current) => ({ ...current, [key]: value })) };
}
