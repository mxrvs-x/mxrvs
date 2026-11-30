import { REPORT_LOG_LIMIT, reportAverage, reportDate, reportValue, type LogReport } from "@/lib/logReports";
import { useTheme } from "@/lib/theme";
import { ArrowLeft } from "lucide-react-native";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Circle, Line, Path } from "react-native-svg";

export default function LogReportScreen({ title, report, loading, error, refresh, back }: {
  title: string; report: LogReport; loading: boolean; error: string; refresh: () => void; back: () => void;
}) {
  const { colors } = useTheme();
  const [selected, setSelected] = useState(0);
  const metric = report.metrics[selected];
  const { count, average } = reportAverage(metric.values);

  return (
    <SafeAreaView edges={["top"]} style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" style={styles.back} onPress={back}>
          <ArrowLeft size={24} color={colors.text} />
        </Pressable>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{title}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} />}>
        {error ? (
          <View style={styles.row}>
            <Text accessibilityRole="alert" style={{ color: colors.danger, flexShrink: 1 }}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={refresh} style={styles.chip}><Text style={{ color: colors.primary }}>Retry</Text></Pressable>
          </View>
        ) : loading ? <Text style={{ color: colors.textMuted }}>Loading reports…</Text> : report.dates.length === 0 ? (
          <Text style={{ color: colors.textMuted }}>No records to chart yet.</Text>
        ) : (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.row}>
              {report.metrics.map(({ label }, index) => (
                <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: index === selected }}
                  onPress={() => setSelected(index)} style={[styles.chip, { backgroundColor: colors.surfaceAlt, borderColor: selected === index ? colors.primary : colors.border }]}>
                  <Text style={{ color: selected === index ? colors.primary : colors.text, fontWeight: "700" }}>{label}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={{ color: colors.textMuted }}>Average · {count} logs with data</Text>
            <Text style={[styles.title, { color: colors.text }]}>{reportValue(average, metric.unit)}</Text>
            <Text style={{ color: colors.textMuted }}>Up to {REPORT_LOG_LIMIT} latest logs</Text>
            {count === 0 ? <Text style={{ color: colors.textMuted }}>No recorded values for this metric.</Text> : (
              <TrendChart title={metric.label} values={metric.values} unit={metric.unit} dates={report.dates} />
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function TrendChart({ title, values, unit, dates }: {
  title: string; values: (number | null)[]; unit: LogReport["metrics"][number]["unit"]; dates: string[];
}) {
  const { colors } = useTheme();
  const max = Math.max(1, ...values.map((value) => value !== null && Number.isFinite(value) ? value : 0));
  const points = values.map((value, index) => value === null || !Number.isFinite(value) ? null : ({
    x: values.length === 1 ? 150 : 5 + index * 290 / (values.length - 1),
    y: 142 - value * 132 / max,
  }));
  const path = points.map((point, index) => point ? `${points[index - 1] ? "L" : "M"}${point.x},${point.y}` : "").join(" ");

  return (
    <View accessible accessibilityLabel={`${title} trend, from ${reportDate(dates[0])} to ${reportDate(dates[dates.length - 1])}`}>
      <Text style={{ color: colors.textMuted }}>{reportValue(max, unit)}</Text>
      <Svg width="100%" height={160} viewBox="0 0 300 150">
        {[10, 76, 142].map((y) => <Line key={y} x1={5} x2={295} y1={y} y2={y} stroke={colors.border} />)}
        <Path d={path} fill="none" stroke={colors.primary} strokeWidth={2} />
        {points.map((point, index) => point && <Circle key={dates[index]} cx={point.x} cy={point.y} r={3} fill={colors.primary} />)}
      </Svg>
      <View style={styles.dates}>
        <Text style={{ color: colors.textMuted }}>{reportDate(dates[0])}</Text>
        {dates.length > 1 && <Text style={{ color: colors.textMuted }}>{reportDate(dates[dates.length - 1])}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12 },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 24, fontWeight: "900", flexShrink: 1 },
  content: { padding: 16, paddingBottom: 20 },
  card: { borderWidth: 1, borderRadius: 18, padding: 14, gap: 12 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  dates: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  chip: { minHeight: 44, justifyContent: "center", borderWidth: 1, borderColor: "transparent", paddingHorizontal: 12, borderRadius: 12 },
});
