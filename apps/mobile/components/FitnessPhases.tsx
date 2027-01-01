import { mobileAssistantEndpoint } from "@/lib/assistantEndpoint";
import DateTimeField from "@/components/DateTimeField";
import { MacroBreakdown, MacroPlanFields } from "@/components/MacroPlan";
import { useMacroPlanner } from "@/lib/useMacroPlanner";
import { KeyboardFormInput, KeyboardFormScrollView } from "@/components/KeyboardForm";
import { ACTIVITY_LEVELS, phaseCalculationSummary, phaseDraft, PHASE_LABELS, TARGET_FIELDS,
  type FitnessPhase, type PhaseCalculationSnapshot, type PhaseDraft, type PhaseKind } from "@/lib/fitnessPhases";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";
import { useFitnessPhases } from "@/lib/useFitnessPhases";
import { usePhaseCalculator } from "@/lib/usePhaseCalculator";
import { describeBodyComposition, describeFitnessActivity, describeObservedMaintenance, fitnessMacroContext } from "@/lib/personalFitnessData";
import { useIsFocused } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, Keyboard, KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function FitnessPhases({ userId }: { userId: string }) {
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
          {current.calculation_snapshot && <Text style={{ color: colors.textMuted }}>{phaseCalculationSummary(current.calculation_snapshot)}</Text>}
          <Action label="Edit current phase" onPress={() => setEditor({ row: current })} />
        </>
      )}
      {editor && <PhaseEditor row={editor.row} userId={userId} saving={saving} save={save} close={() => setEditor(null)} />}
      {otherPhases.length > 0 && <Action label={history ? "Hide other phases" : "Show other phases"} onPress={() => setHistory(!history)} />}
      {history && otherPhases.map((row) => (
        <View key={row.id} style={[styles.pastPhase, { borderColor: colors.border }]}>
          <Text style={[styles.strong, { color: colors.text }]}>{PHASE_LABELS[row.phase]} · {row.start_date > today ? "Scheduled" : "Past"}</Text>
          <Text style={{ color: colors.textMuted }}>{row.start_date} · Target end {row.target_end_date}</Text>
          <Text style={{ color: colors.textMuted }}>{TARGET_FIELDS.map(({ key, label, unit }) => `${label} ${row[key]} ${unit}`).join(" · ")}</Text>
          {row.calculation_snapshot && <Text style={{ color: colors.textMuted }}>{phaseCalculationSummary(row.calculation_snapshot)}</Text>}
          <Action label="Edit phase" onPress={() => setEditor({ row })} />
        </View>
      ))}
    </View>
  );
}

function PhaseEditor({ row, userId, saving, save, close }: {
  row?: FitnessPhase; userId: string; saving: boolean;
  save: (draft: PhaseDraft, id?: string, snapshot?: PhaseCalculationSnapshot) => Promise<boolean>; close: () => void;
}) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState(() => phaseDraft(row));
  const calculatorData = usePhaseCalculator(supabase, userId, mobileAssistantEndpoint());
  const { inputs, profile, activity, observed, missing, loading, profileError, retry, heraBusy, heraError } = calculatorData;
  const planner = useMacroPlanner(row, draft, setDraft, {
    ...fitnessMacroContext(profile, activity, Number(inputs.weight) || null),
    age: inputs.age.trim() ? Number(inputs.age) : null,
  });
  function setInput(key: keyof typeof inputs, value: string) {
    calculatorData.edit(key, value);
    setEstimate(undefined);
  }
  const [calculator, setCalculator] = useState(false);
  const [estimate, setEstimate] = useState<ReturnType<typeof calculatorData.estimate>>();
  const [error, setError] = useState("");

  function calculate() {
    setError("");
    setEstimate(undefined);
    try {
      setEstimate(calculatorData.estimate(draft.phase));
      Keyboard.dismiss();
    } catch (problem) {
      setError((problem as Error).message);
    }
  }

  async function askHera() {
    setEstimate(undefined);
    setError("");
    const suggestion = await calculatorData.estimateWithHera(draft.phase);
    if (suggestion) setEstimate(suggestion);
  }

  function applyEstimate() {
    if (!estimate) return;
    planner.applyEstimate(estimate);
  }

  function dismiss() {
    if (saving) return;
    Keyboard.dismiss();
    close();
  }

  async function submit() {
    setError("");
    try {
      const prepared = planner.prepareSave();
      if (await save(prepared.draft, row?.id, prepared.snapshot)) {
        Keyboard.dismiss();
        close();
      }
    } catch (problem) {
      setError((problem as Error).message);
    }
  }

  const targetPreview = estimate && (
    <View style={{ gap: 8 }}>
      <Text accessibilityLiveRegion="polite" style={{ color: colors.text }}>{estimate.snapshot.equation} · BMR {estimate.bmr.toLocaleString()} kcal/day × {estimate.multiplier} · Estimated TDEE {estimate.maintenance.toLocaleString()} kcal/day</Text>
      <Text style={{ color: colors.textMuted }}>Suggested target {estimate.targets.target_calories.toLocaleString()} kcal/day.{estimate.snapshot.temporary_inputs.length ? ` Temporary inputs: ${estimate.snapshot.temporary_inputs.join(", ")}.` : ""}</Text>
      {estimate.assessment && <>
        <Text style={{ color: colors.text }}>{estimate.assessment.explanation}</Text>
        <Text style={{ color: colors.textMuted }}>{estimate.assessment.activitySummary}</Text>
      </>}
      <MacroBreakdown plan={estimate.macroPlan} />
      <Action label="Apply suggested targets" disabled={saving || heraBusy} onPress={applyEstimate} />
    </View>
  );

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
                  <Action key={key} label={label} selected={draft.phase === key} disabled={saving || heraBusy}
                    onPress={() => { setDraft({ ...draft, phase: key as PhaseKind }); setEstimate(undefined); }} />
                ))}
              </View>
              <DateTimeField label="Start date" value={draft.start_date} onChange={(start_date) => setDraft({ ...draft, start_date })} disabled={saving} />
              <DateTimeField label="Target end date" value={draft.target_end_date} onChange={(target_end_date) => setDraft({ ...draft, target_end_date })} minimumDate={draft.start_date} disabled={saving} />
              <Action label={heraBusy ? "HERA is reviewing activity…" : "Estimate with HERA"} disabled={saving || heraBusy} onPress={() => void askHera()} />
              {heraError ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{heraError}</Text> : null}
              {estimate?.assessment && targetPreview}
              <Action label={calculator ? "Hide calculator" : "Manual calculator"} disabled={saving} onPress={() => setCalculator(!calculator)} />
              {calculator && (
                <View style={[styles.pastPhase, { borderColor: colors.border }]}>
                  {loading && <Text style={{ color: colors.textMuted }}>Loading current measurements…</Text>}
                  {profileError && <View style={styles.row}>
                    <Text style={{ color: colors.danger }} accessibilityRole="alert">Couldn’t refresh the profile. You can retry or enter targets manually.</Text>
                    <Action label="Retry profile" onPress={retry} />
                  </View>}
                  {!loading && !profileError && missing.length > 0 && <>
                    <Text style={{ color: colors.textMuted }}>Missing profile inputs · {missing.join(", ")}. Complete Personal Information or Body Stats, enter values for this estimate, or set targets manually.</Text>
                    <Action label="Back to Profile" disabled={saving} onPress={dismiss} />
                  </>}
                  {profile?.bmi != null && <Text style={{ color: colors.textMuted }}>Latest BMI {profile.bmi.toFixed(2)}.</Text>}
                  {activity && <Text style={{ color: colors.textMuted }}>{describeFitnessActivity(activity)}</Text>}
                  {observed && <Text style={{ color: colors.textMuted }}>{describeObservedMaintenance(observed)}</Text>}
                  {([["weight", "Weight for BMR (kg)"], ["height", "Height (cm)"], ["age", "Age"]] as const).map(([key, label]) => (
                    <Field key={key} label={label} value={inputs[key]} onChange={(value) => setInput(key, value)} disabled={saving} />
                  ))}
                  <Text style={[styles.strong, { color: colors.text }]}>Sex used by formula</Text>
                  <View style={styles.row}>
                    {(["female", "male"] as const).map((sex) => (
                      <Action key={sex} label={sex === "female" ? "Female" : "Male"} selected={inputs.sex === sex} disabled={saving} onPress={() => setInput("sex", sex)} />
                    ))}
                  </View>
                  <Text style={[styles.strong, { color: colors.text }]}>Activity level</Text>
                  {ACTIVITY_LEVELS.map(({ label, factor }) => (
                    <Action key={factor} label={label} selected={inputs.activity === String(factor)} disabled={saving} onPress={() => setInput("activity", String(factor))} />
                  ))}
                  <Action label="Estimate daily targets" disabled={saving || loading || heraBusy} onPress={calculate} />
                  {estimate && !estimate.assessment && targetPreview}
                </View>
              )}
              {profile && <Text style={{ color: colors.textMuted }}>{describeBodyComposition(profile)}</Text>}
              <MacroPlanFields draft={draft} planner={planner} disabled={saving} />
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
