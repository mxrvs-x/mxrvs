import LogReportScreen from "@/components/LogReportScreen";
import { REPORT_LOG_LIMIT, sleepReport } from "@/lib/logReports";
import { supabase } from "@/lib/supabase";
import { useSleepLogs } from "@/lib/useSleepLogs";
import { useIsFocused, useRouter } from "expo-router";

export default function SleepReports() {
  return useIsFocused() ? <Report /> : null;
}

function Report() {
  const router = useRouter();
  const logs = useSleepLogs(supabase, 1, REPORT_LOG_LIMIT, "", true, true);
  return <LogReportScreen title="Sleep reports" report={sleepReport(logs.rows)} loading={logs.loading}
    error={logs.error} refresh={logs.refresh} back={() => router.replace("/sleep")} />;
}
