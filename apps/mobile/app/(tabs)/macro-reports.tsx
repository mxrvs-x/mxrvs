import LogReportScreen from "@/components/LogReportScreen";
import { macroReport, REPORT_LOG_LIMIT } from "@/lib/logReports";
import { supabase } from "@/lib/supabase";
import { useDailyMacroHistory } from "@/lib/useDailyMacros";
import { useIsFocused, useRouter } from "expo-router";

export default function MacroReports() {
  return useIsFocused() ? <Report /> : null;
}

function Report() {
  const router = useRouter();
  const logs = useDailyMacroHistory(supabase, REPORT_LOG_LIMIT);
  return <LogReportScreen title="Macro reports" report={macroReport(logs.rows)} loading={logs.loading}
    error={logs.error} refresh={logs.refresh} back={() => router.replace("/macros")} />;
}
