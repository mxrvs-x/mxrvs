import { useCallback, useEffect, useRef, useState } from "react";

export function useSetBodyWeight(initialValue: string, loadWeight: (signal: AbortSignal) => Promise<number | null>) {
  const [weight, setWeight] = useState(initialValue);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const pending = useRef<AbortController | null>(null);

  const cancelLookup = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
  }, []);

  useEffect(() => cancelLookup, [cancelLookup]);

  const editWeight = useCallback((value: string) => {
    cancelLookup();
    setWeight(value);
    setLoading(false);
    setMessage("");
  }, [cancelLookup]);

  const resetWeight = useCallback(() => editWeight(initialValue), [editWeight, initialValue]);

  async function fillBodyWeight() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setMessage("");
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const latest = await loadWeight(controller.signal);
      if (pending.current !== controller) return;
      if (latest === null) {
        setMessage("No saved weigh-in found. Enter a weight or log a weigh-in in Profile.");
      } else {
        setWeight(String(latest));
        setMessage(`Filled from your latest weigh-in (${latest} kg).`);
      }
    } catch {
      if (pending.current === controller) {
        setMessage("Could not load your latest weigh-in. Try again or enter a weight.");
      }
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) {
        pending.current = null;
        setLoading(false);
      }
    }
  }

  return { weight, loading, message, editWeight, resetWeight, fillBodyWeight };
}
