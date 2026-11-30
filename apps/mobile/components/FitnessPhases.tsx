import DateTimeField from "@/components/DateTimeField";
import { KeyboardFormInput, KeyboardFormScrollView } from "@/components/KeyboardForm";
import { ACTIVITY_LEVELS, calculateTargets, estimatedPhaseDraft, phaseDraft, PHASE_LABELS, TARGET_FIELDS,
  type FitnessPhase, type PhaseDraft, type PhaseKind } from "@/lib/fitnessPhases";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";
import { useFitnessPhases } from "@/lib/useFitnessPhases";
import { useIsFocused } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, Keyboard, KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function FitnessPhases({ weight, height }: { weight?: number | null; height?: number | null }) {
  const { colors } = useTheme();
  const focused = useIsFocused();
  const { rows, current, today, loading, saving, error, refresh, save } = useFitnessPhases(supabase, focused);
  const [editor, setEditor] = useState<{ row?: FitnessPhase } | null>(null);
  const [history, setHistory] = useState(false);
  const otherPhases = rows.filter((row) => row.id !== current?.id);

  useEffect(() => {
    if (!focused) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh();
    });
    return () => subscription.remove();
  }, [focused, refresh]);

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.row}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>Fitness phase</Text>
        {!loading && !error && <Action label="New phase" primary onPress={() => setEditor({})} />}
      </View>
      {loading && <Text style={{ color: colors.textMuted }}>Loading fitness phases…</Text>}
      {error ? <View style={styles.row}><Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text><Action label="Retry" onPress={refresh} /></View> : null}
      {!loading && !error && !current && <Text style={{ color: colors.textMuted }}>Set a phase to give HERA your daily targets.</Text>}
      {current && (
        <>
          <Text style={[styles.heading, { color: colors.text }]}>{PHASE_LABELS[current.phase]}</Text>
          <Text style={{ color: colors.textMuted }}>{current.start_date} · Target end {current.target_end_date}</Text>
          <View style={styles.row}>
            {TARGET_FIELDS.map(({ key, label, unit }) => (
              <View key={key} style={[styles.stat, { backgroundColor: colors.surfaceAlt }]}>
                <Text style={{ color: colors.textMuted }}>{label}</Text>
                <Text style={[styles.strong, { color: colors.text }]}>{current[key]} {unit}</Text>
              </View>
            ))}
          </View>
          <Action label="Edit current phase" onPress={() => setEditor({ row: current })} />
        </>
      )}
      {editor && <PhaseEditor row={editor.row} weight={weight} height={height} saving={saving} save={save} close={() => setEditor(null)} />}
      {otherPhases.length > 0 && <Action label={history ? "Hide other phases" : "Show other phases"} onPress={() => setHistory(!history)} />}
      {history && otherPhases.map((row) => (
        <View key={row.id} style={[styles.pastPhase, { borderColor: colors.border }]}>
          <Text style={[styles.strong, { color: colors.text }]}>{PHASE_LABELS[row.phase]} · {row.start_date > today ? "Scheduled" : "Past"}</Text>
          <Text style={{ color: colors.textMuted }}>{row.start_date} · Target end {row.target_end_date}</Text>
          <Text style={{ color: colors.textMuted }}>{TARGET_FIELDS.map(({ key, label, unit }) => `${label} ${row[key]} ${unit}`).join(" · ")}</Text>
          <Action label="Edit phase" onPress={() => setEditor({ row })} />
        </View>
      ))}
    </View>
  );
}

function PhaseEditor({ row, weight, height, saving, save, close }: {
  row?: FitnessPhase; weight?: number | null; height?: number | null; saving: boolean;
  save: (draft: PhaseDraft, id?: string) => Promise<boolean>; close: () => void;
}) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState(() => phaseDraft(row));
  const [inputs, setInputs] = useState({ weight: String(weight ?? ""), height: String(height ?? ""), age: "", sex: "", activity: "" });
  const [calculator, setCalculator] = useState(false);
  const [estimate, setEstimate] = useState<number>();
  const [error, setError] = useState("");

  function calculate() {
    setError("");
    setEstimate(undefined);
    try {
      const result = calculateTargets({ ...inputs, phase: draft.phase });
      setEstimate(result.maintenance);
      setDraft(estimatedPhaseDraft(draft, result.targets));
      Keyboard.dismiss();
    } catch (problem) {
      setError((problem as Error).message);
    }
  }

  function dismiss() {
    if (saving) return;
    Keyboard.dismiss();
    close();
  }

  async function submit() {
    setError("");
    try {
      if (await save(draft, row?.id)) {
        Keyboard.dismiss();
        close();
      }
    } catch (problem) {
      setError((problem as Error).message);
    }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={dismiss}>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <SafeAreaView style={styles.modalArea}>
          <View accessibilityViewIsModal style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <KeyboardFormScrollView style={styles.dialogScroll} contentContainerStyle={styles.dialogContent}>
              <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>{row ? "Edit phase" : "New phase"}</Text>
              <Text style={{ color: colors.textMuted }}>HERA uses the latest phase that has started. The target end date is a planning milestone.</Text>
              <View style={styles.row}>
                {Object.entries(PHASE_LABELS).map(([key, label]) => (
                  <Action key={key} label={label} selected={draft.phase === key} disabled={saving}
                    onPress={() => { setDraft({ ...draft, phase: key as PhaseKind }); setEstimate(undefined); }} />
                ))}
              </View>
              <DateTimeField label="Start date" value={draft.start_date} onChange={(start_date) => setDraft({ ...draft, start_date })} disabled={saving} />
              <DateTimeField label="Target end date" value={draft.target_end_date} onChange={(target_end_date) => setDraft({ ...draft, target_end_date })} minimumDate={draft.start_date} disabled={saving} />
              <Action label={calculator ? "Hide calculator" : "Calculate daily targets"} disabled={saving} onPress={() => setCalculator(!calculator)} />
              {calculator && (
                <View style={[styles.pastPhase, { borderColor: colors.border }]}>
                  {([["weight", "Weight (kg)"], ["height", "Height (cm)"], ["age", "Age"]] as const).map(([key, label]) => (
                    <Field key={key} label={label} value={inputs[key]} onChange={(value) => setInputs({ ...inputs, [key]: value })} disabled={saving} />
                  ))}
                  <Text style={[styles.strong, { color: colors.text }]}>Sex used by formula</Text>
                  <View style={styles.row}>
                    {(["female", "male"] as const).map((sex) => (
                      <Action key={sex} label={sex === "female" ? "Female" : "Male"} selected={inputs.sex === sex} disabled={saving} onPress={() => setInputs({ ...inputs, sex })} />
                    ))}
                  </View>
                  <Text style={[styles.strong, { color: colors.text }]}>Activity level</Text>
                  {ACTIVITY_LEVELS.map(({ label, factor }) => (
                    <Action key={factor} label={label} selected={inputs.activity === String(factor)} disabled={saving} onPress={() => setInputs({ ...inputs, activity: String(factor) })} />
                  ))}
                  <Text style={{ color: colors.textMuted }}>The estimate splits calories into 25% protein, 50% carbs, and 25% fat. You can edit the targets before saving.</Text>
                  <Action label="Fill targets from estimate" disabled={saving} onPress={calculate} />
                  {estimate !== undefined && <Text accessibilityLiveRegion="polite" style={{ color: colors.text }}>Estimated maintenance {estimate.toLocaleString()} kcal/day</Text>}
                </View>
              )}
              {TARGET_FIELDS.map(({ key, label, unit }) => (
                <Field key={key} label={`${label} (${unit}/day)`} value={draft[key]} onChange={(value) => setDraft({ ...draft, [key]: value })} disabled={saving} />
              ))}
              {error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text> : null}
              <View style={styles.row}>
                <Action label={saving ? "Saving…" : "Save phase"} primary disabled={saving} onPress={() => void submit()} />
                <Action label="Cancel" disabled={saving} onPress={dismiss} />
              </View>
            </KeyboardFormScrollView>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Field({ label, value, onChange, disabled }: {
  label: string; value: string; onChange: (value: string) => void; disabled: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.strong, { color: colors.text }]}>{label}</Text>
      <KeyboardFormInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={!disabled}
        keyboardType="decimal-pad" autoCorrect={false}
        style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceAlt, borderColor: colors.border }]} />
    </View>
  );
}

function Action({ label, onPress, primary, selected, disabled }: {
  label: string; onPress: () => void; primary?: boolean; selected?: boolean; disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress}
      style={[styles.action, { borderColor: selected ? colors.primary : colors.border, backgroundColor: primary ? colors.primaryFill : colors.surfaceAlt, opacity: disabled ? 0.6 : 1 }]}>
      <Text style={[styles.strong, { color: primary ? colors.textInverse : selected ? colors.primary : colors.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(4,10,18,0.65)" },
  modalArea: { flex: 1, justifyContent: "center", padding: 12 },
  dialog: { width: "100%", maxWidth: 560, maxHeight: "100%", alignSelf: "center", borderWidth: 1, borderRadius: 18 },
  dialogScroll: { flexGrow: 0 },
  dialogContent: { padding: 16, gap: 12 },
  card: { borderWidth: 1, borderRadius: 18, marginTop: 20, padding: 14, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  heading: { fontSize: 18, fontWeight: "900", flexShrink: 1 },
  strong: { fontWeight: "800" },
  stat: { padding: 9, borderRadius: 10, gap: 4 },
  pastPhase: { borderTopWidth: 1, paddingTop: 12, gap: 10 },
  action: { borderWidth: 1, borderRadius: 10, minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, justifyContent: "center", alignSelf: "flex-start" },
  field: { gap: 5 },
  input: { borderWidth: 1, borderRadius: 10, minHeight: 44, paddingHorizontal: 10 },
});
