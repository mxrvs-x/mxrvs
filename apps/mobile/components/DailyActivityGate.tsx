import {
  refreshDailyActivity,
  setDailyActivityOwner,
  startDailyActivityTracking,
  stopDailyActivityTracking,
} from "@/lib/dailyActivity";
import {
  startOverallActivityArchiveScheduler,
  syncArchivedOverallActivities,
} from "@/lib/overallActivity";
import { supabase } from "@/lib/supabase";
import { useEffect } from "react";
import { AppState } from "react-native";

const ACTIVE_REFRESH_INTERVAL_MS = 5_000;

export default function DailyActivityGate() {
  useEffect(() => {
    let appIsActive = AppState.currentState === "active";
    let refreshInFlight = false;
    let stopped = false;
    let owner: string | null = null;

    const refreshWhileActive = async () => {
      if (!appIsActive || !owner || refreshInFlight) return;
      refreshInFlight = true;
      try {
        await refreshDailyActivity({ syncBodyMetrics: false });
      } finally {
        refreshInFlight = false;
      }
    };

    const startTracking = () => startDailyActivityTracking()
      .then(() => syncArchivedOverallActivities())
      .then(() => refreshWhileActive());
    const reportError = (error: unknown) => console.warn("Daily activity tracking failed:", error);

    const { data: { subscription: authSubscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "INITIAL_SESSION" && event !== "SIGNED_IN" && event !== "SIGNED_OUT") return;
      const nextOwner = session?.user.id ?? null;
      if (event !== "INITIAL_SESSION" && owner === nextOwner) return;
      owner = nextOwner;
      // Supabase auth methods must run after its auth callback has returned.
      void setDailyActivityOwner(nextOwner).then(() => {
        if (nextOwner && !stopped && owner === nextOwner && appIsActive) {
          setTimeout(() => {
            if (!stopped && owner === nextOwner && appIsActive) void startTracking().catch(reportError);
          }, 0);
        }
      }).catch(reportError);
    });
    const stopArchiveScheduler = startOverallActivityArchiveScheduler();
    const refreshInterval = setInterval(
      () => void refreshWhileActive().catch(reportError),
      ACTIVE_REFRESH_INTERVAL_MS,
    );

    const subscription = AppState.addEventListener("change", (state) => {
      appIsActive = state === "active";
      if (state === "active" && owner) {
        void startTracking().catch(reportError);
      } else {
        void stopDailyActivityTracking();
        if (owner) void refreshDailyActivity().catch(reportError);
      }
    });

    return () => {
      stopped = true;
      authSubscription.unsubscribe();
      subscription.remove();
      clearInterval(refreshInterval);
      stopArchiveScheduler();
      void stopDailyActivityTracking();
    };
  }, []);

  return null;
}
