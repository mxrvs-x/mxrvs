import DateTimeField from "@/components/DateTimeField";
import { KeyboardFormInput, KeyboardFormScrollView } from "@/components/KeyboardForm";
import { refreshDailyActivity } from "@/lib/dailyActivity";
import { toLocalDateKey } from "@/lib/dates";
import { recordReminderLogChange } from "@/lib/logReminders";
import { findDailyWeightLog, saveBodyWeightEntry, type BodyWeightLogRecord } from "@/lib/offlineWeight";
import { useTheme } from "@/lib/theme";
import {
  missingWeighInConditions, WEIGH_IN_CONDITIONS, WEIGH_IN_NOTES_LIMIT, weighInValues, type WeighInContext,
} from "@/lib/weighIn";
import { useEffect, useRef, useState } from "react";
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function LogBodyWeightModal({ userId, initialLog, latestWeight, onClose, onSaved }: {
  userId: string;
  initialLog?: BodyWeightLogRecord;
  latestWeight?: number;
  onClose: () => void;
  onSaved: (log: BodyWeightLogRecord, edited: boolean) => void;
}) {
  const { colors } = useTheme();
  const [date, setDate] = useState(() => initialLog?.date ?? toLocalDateKey());
  const [editing, setEditing] = useState(initialLog);
  const [weight, setWeight] = useState(String(initialLog?.weight_kg ?? latestWeight ?? ""));
  const [bodyFat, setBodyFat] = useState(String(initialLog?.body_fat_percent ?? ""));
  const [context, setContext] = useState<WeighInContext>(() => weighInValues(initialLog));
  const [lookup, setLookup] = useState<{ date: string; row: BodyWeightLogRecord | null; error?: true }>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<BodyWeightLogRecord>();
  const busy = useRef(false);
  const checking = !editing && lookup?.date !== date;
  const existing = !editing && lookup?.date === date ? lookup.row : null;
  const checkFailed = !editing && lookup?.date === date && lookup.error;

  useEffect(() => {
    if (editing) return;
    let active = true;
    void findDailyWeightLog(userId, date).then((row) => {
      if (active) setLookup({ date, row });
    }).catch(() => {
      if (active) setLookup({ date, row: null, error: true });
    });
    return () => { active = false; };
  }, [date, userId, editing, attempt]);

  function dismiss() {
    if (busy.current) return;
    Keyboard.dismiss();
    onClose();
  }

  async function submit() {
    if (busy.current || checking || existing || checkFailed) return;
    const weightKg = Number(weight);
    const fat = bodyFat.trim() ? Number(bodyFat) : null;
    if (!Number.isFinite(weightKg) || weightKg <= 0) return setError("Enter a valid weight.");
    if (fat !== null && (!Number.isFinite(fat) || fat < 0 || fat > 100)) return setError("Body fat must be between 0 and 100.");
    const missing = missingWeighInConditions(context);
    if (missing.length) return setError(`Select an answer for ${missing.join(", ")}.`);
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      const now = new Date();
      const loggedAt = editing?.logged_at ?? (date === toLocalDateKey(now) ? now.toISOString() : new Date(`${date}T12:00:00`).toISOString());
      const result = await saveBodyWeightEntry(userId, {
        date, logged_at: loggedAt, weight_kg: weightKg, body_fat_percent: fat, ...weighInValues(context),
      }, editing);
      if (result.existing) {
        setLookup({ date, row: result.existing });
        return;
      }
      if (!result.saved) throw new Error("Weight save failed");
      Keyboard.dismiss();
      void recordReminderLogChange(userId, "weight", { added: date });
      void refreshDailyActivity().catch(() => {});
      if (Platform.OS === "ios") setSaved(result.saved);
      else onSaved(result.saved, Boolean(editing));
    } catch {
      setError("Could not save this weight log. Your values are still here.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal visible={!saved} animationType="fade" transparent onRequestClose={dismiss}
      onDismiss={() => { if (saved) onSaved(saved, Boolean(editing)); }}>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <SafeAreaView style={styles.area}>
          <View accessibilityViewIsModal style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <KeyboardFormScrollView style={{ flexGrow: 0 }} contentContainerStyle={styles.content}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{editing ? "Update weight" : "Log weight"}</Text>
              {editing ? <Text style={{ color: colors.textMuted }}>{date}</Text> : (
                <DateTimeField label="Date" value={date} maximumDate={toLocalDateKey()} disabled={saving} onChange={(value) => {
                  setDate(value);
                  setLookup(undefined);
                  setError("");
                }} />
              )}
              {checking && <Text style={{ color: colors.textMuted }}>Checking this date...</Text>}
              {checkFailed && (
                <>
                  <Text accessibilityRole="alert" style={{ color: colors.danger }}>Could not check this date.</Text>
                  <Action label="Retry" onPress={() => { setLookup(undefined); setAttempt((n) => n + 1); }} />
                </>
              )}
              {existing ? (
                <>
                  <Text accessibilityLiveRegion="polite" style={{ color: colors.textMuted }}>Weight is already logged for this date.</Text>
                  <Action label="Update existing log" onPress={() => {
                    setEditing(existing);
                    setWeight(String(existing.weight_kg));
                    setBodyFat(String(existing.body_fat_percent ?? ""));
                    setContext(weighInValues(existing));
                  }} />
                </>
              ) : (
                <>
                  {([[ "Weight (kg)", weight, setWeight ], [ "Body fat (%)", bodyFat, setBodyFat ]] as const).map(([label, value, setValue]) => (
                    <View key={label} style={styles.field}>
                      <Text style={{ color: colors.text, fontWeight: "700" }}>{label}</Text>
                      <KeyboardFormInput accessibilityLabel={label} keyboardType="decimal-pad" value={value} onChangeText={setValue}
                        editable={!saving} style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]} />
                    </View>
                  ))}
                  <Text accessibilityRole="header" style={{ color: colors.text, fontWeight: "800" }}>Weigh-in conditions (required)</Text>
                  {WEIGH_IN_CONDITIONS.map(({ key, label, yes, no }) => (
                    <View key={key} style={styles.field} accessibilityRole="radiogroup" accessibilityLabel={label}>
                      <Text style={{ color: colors.text, fontWeight: "700" }}>{label}</Text>
                      <View style={styles.chips}>
                        {([true, false] as const).map((value) => {
                          const checked = context[key] === value;
                          return <Pressable key={String(value)} accessibilityRole="radio" accessibilityState={{ checked, disabled: saving }}
                            disabled={saving} onPress={() => setContext((current) => ({ ...current, [key]: value }))}
                            style={[styles.chip, { backgroundColor: colors.surfaceAlt, borderColor: checked ? colors.primary : colors.border }]}>
                            <Text style={{ color: checked ? colors.primary : colors.text, fontWeight: "700" }}>{value ? yes : no}</Text>
                          </Pressable>;
                        })}
                      </View>
                    </View>
                  ))}
                  <View style={styles.field}>
                    <Text style={{ color: colors.text, fontWeight: "700" }}>Additional notes (optional)</Text>
                    <KeyboardFormInput accessibilityLabel="Additional notes" value={context.weigh_in_notes ?? ""} multiline
                      maxLength={WEIGH_IN_NOTES_LIMIT} editable={!saving}
                      onChangeText={(weigh_in_notes) => setContext((current) => ({ ...current, weigh_in_notes }))}
                      style={[styles.input, styles.notes, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]} />
                  </View>
                  {error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text> : null}
                  <Action label={saving ? "Saving..." : editing ? "Save update" : "Save weight"} disabled={saving || checking || Boolean(checkFailed)}
                    onPress={() => void submit()} />
                </>
              )}
              <Action label="Cancel" secondary disabled={saving} onPress={dismiss} />
            </KeyboardFormScrollView>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Action({ label, onPress, disabled, secondary }: { label: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={[styles.action, { backgroundColor: secondary ? colors.surfaceAlt : colors.primaryFill, opacity: disabled ? 0.6 : 1 }]}>
      <Text style={{ color: secondary ? colors.text : colors.textInverse, fontWeight: "800" }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(4,10,18,0.65)" },
  area: { flex: 1, justifyContent: "center", padding: 16 },
  dialog: { width: "100%", maxWidth: 460, maxHeight: "100%", alignSelf: "center", borderWidth: 1, borderRadius: 18 },
  content: { padding: 16, gap: 12 },
  title: { fontSize: 22, fontWeight: "900" },
  field: { gap: 6 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { minHeight: 44, borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, justifyContent: "center" },
  notes: { minHeight: 64, paddingVertical: 8, textAlignVertical: "top" },
  action: { minHeight: 44, justifyContent: "center", alignItems: "center", borderRadius: 12 },
});
