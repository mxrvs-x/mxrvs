import PaginationControls from "@/components/PaginationControls";
import { useTheme } from "@/lib/theme";
import { formatOverallActivity, type useOverallActivityHistory } from "@/lib/useOverallActivityHistory";
import { StyleSheet, Text, View } from "react-native";

export default function DailyActivityHistory({ history, page, onPageChange }: {
  history: ReturnType<typeof useOverallActivityHistory>;
  page: number;
  onPageChange: (page: number) => void;
}) {
  const { colors } = useTheme();

  return (
    <View style={[styles.content, { backgroundColor: colors.surface }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Daily totals</Text>
      {history.loading && <Text accessibilityLiveRegion="polite" style={{ color: colors.textMuted }}>Loading activity records…</Text>}
      {history.error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>Could not load activity records. Pull down to retry.</Text> : null}
      {!history.loading && !history.error && history.rows.length === 0 && (
        <Text style={{ color: colors.textMuted }}>{page === 1 ? "No daily activity has synced yet." : "No records on this page."}</Text>
      )}
      {history.rows.map((record) => {
        const activity = formatOverallActivity(record);
        const stats = [
          ["Steps", activity.steps],
          ["Moving time", activity.movingTime],
          ["Est. calories", activity.calories],
        ];

        return (
          <View key={record.id} style={[styles.record, { borderColor: colors.border }]}>
            <Text accessibilityRole="header" style={[styles.date, { color: colors.text }]}>{activity.date}</Text>
            <View style={styles.stats}>
              {stats.map(([label, value]) => (
                <View key={label} style={styles.stat}>
                  <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
                  <Text style={[styles.value, { color: colors.text }]}>{value}</Text>
                </View>
              ))}
            </View>
          </View>
        );
      })}
      <PaginationControls page={page} totalPages={Math.max(page, history.totalPages)} onPageChange={onPageChange} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, borderRadius: 20, gap: 8 },
  title: { fontSize: 18, fontWeight: "900" },
  record: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 10, gap: 6 },
  date: { fontSize: 15, fontWeight: "800" },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  stat: { flexGrow: 1, flexBasis: 78, paddingVertical: 2 },
  label: { fontSize: 12, fontWeight: "700" },
  value: { fontSize: 15, fontWeight: "800", marginTop: 2 },
});
