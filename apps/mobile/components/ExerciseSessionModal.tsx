import { KeyboardFormInput as TextInput, KeyboardFormScrollView } from "@/components/KeyboardForm";
import ThemedAlert from "@/components/ThemedAlert";
import WorkoutTrackingFields from "@/components/WorkoutTrackingFields";
import { toLocalDateKey } from "@/lib/dates";
import { readLatestLoggedWeightKg } from "@/lib/personalFitnessData";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";
import { useSetBodyWeight } from "@/lib/useSetBodyWeight";
import {
  calculateWorkoutSet, convertSetEntry, describeWorkoutSet, emptySetEntry, formatTrainingNumber, normalizeTracking,
  setEntryFromRecord, setRepLabel, setVolumeKg, setWeightLabel, type SetTracking, type SetTrackingConfig, type TrackedSet,
} from "@/lib/workoutSetTracking";
import { useEffect, useState } from "react";
import { Keyboard, KeyboardAvoidingView, Modal, Pressable, Text, View } from "react-native";

type Exercise = {
  id: string;
  name: string;
  muscle_group?: string | null;
  is_compound?: boolean;
  tracking?: SetTrackingConfig | null;
};

export type CompletedSet = {
  exercise_id: string;
  exercise_name: string;
  set_number: number;
  reps: string;
  weight_kg: string;
  rest_seconds: string;
  set_tracking: SetTracking;
};

type Props = {
  visible: boolean;
  exercise: Exercise | null;
  startingSetNumber: number;
  isResting: boolean;
  restRemaining: number;
  nextSetNumber: number;
  onClose: () => void;
  onCompleteSet: (set: CompletedSet) => void;
  onSkipRest: () => void;
  initialSet?: TrackedSet & { rest_seconds?: number | string | null };
  saving?: boolean;
  saveError?: string;
  onSaveTracking?: (config: SetTrackingConfig) => Promise<boolean>;
};

function formatRest(seconds: number) {
  const min = Math.floor(seconds / 60);
  const sec = seconds % 60;
  return `${min}:${String(sec).padStart(2, "0")}`;
}

export default function ExerciseSessionModal({
  visible,
  exercise,
  startingSetNumber,
  isResting,
  restRemaining,
  nextSetNumber,
  onClose,
  onCompleteSet,
  onSkipRest,
  initialSet,
  saving = false,
  saveError,
  onSaveTracking,
}: Props) {
  const theme = useTheme();

  const [setNumber, setSetNumber] = useState(startingSetNumber);
  const [repDraft, setRepDraft] = useState(emptySetEntry);
  const [tracking, setTracking] = useState(() => normalizeTracking(exercise?.tracking));
  const [trackingVisible, setTrackingVisible] = useState(false);
  const [trackingNotice, setTrackingNotice] = useState("");
  const [savingTracking, setSavingTracking] = useState(false);
  const { weight: weightKg, loading: loadingBodyWeight, message: bodyWeightMessage, editWeight, resetWeight, fillBodyWeight } =
    useSetBodyWeight("", async (signal) => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sign in to look up your weight.");
      return readLatestLoggedWeightKg(supabase, session.user.id, toLocalDateKey(), signal);
    });
  const [restSeconds, setRestSeconds] = useState("90");
  const [validationMessage, setValidationMessage] = useState<string | null>(
    null,
  );
  const weightActionStyle = {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 12,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceAlt,
  } as const;

  useEffect(() => {
    resetWeight();
    if (!visible) return;

    const initial = initialSet ? setEntryFromRecord(initialSet) : emptySetEntry;
    setSetNumber(startingSetNumber);
    Keyboard.dismiss();
    setRepDraft(initial);
    if (initialSet) editWeight(initial.weight);
    setRestSeconds(initialSet ? String(initialSet.rest_seconds ?? "") : "90");
    setValidationMessage(null);
  }, [visible, exercise?.id, startingSetNumber, initialSet, editWeight, resetWeight]);

  useEffect(() => {
    setTracking(normalizeTracking(initialSet?.set_tracking ?? exercise?.tracking));
    setTrackingVisible(false);
    setTrackingNotice("");
  }, [visible, exercise, initialSet]);

  const draft = { ...repDraft, weight: weightKg };
  let preview;
  try {
    preview = calculateWorkoutSet(draft, tracking);
  } catch {
    preview = null;
  }

  function completeSet() {
    if (!exercise || loadingBodyWeight || saving) return;
    let calculated;
    try {
      calculated = calculateWorkoutSet(draft, tracking);
    } catch (error) {
      setValidationMessage((error as Error).message);
      return;
    }

    const rest = initialSet ? restSeconds.trim() : String(Number(restSeconds) || 90);
    if (rest && (!Number.isInteger(Number(rest)) || Number(rest) < 0)) {
      setValidationMessage("Enter a whole number of rest seconds.");
      return;
    }

    onCompleteSet({
      exercise_id: exercise.id,
      exercise_name: exercise.name,
      set_number: setNumber,
      reps: String(calculated.reps),
      weight_kg: String(calculated.weight_kg),
      rest_seconds: rest,
      set_tracking: calculated.set_tracking,
    });

    Keyboard.dismiss();
    if (!initialSet) {
      setRepDraft(emptySetEntry);
      resetWeight();
    }
  }

  if (!exercise) return null;

  return (
    <Modal visible={visible} animationType="fade" transparent>
      <KeyboardAvoidingView
        behavior="padding"
        style={{
          flex: 1,
          backgroundColor:
            theme.mode === "dark"
              ? "rgba(0,0,0,0.65)"
              : "rgba(15,23,42,0.35)",
          justifyContent: "center",
          alignItems: "center",
          padding: 18,
        }}
      >
        <KeyboardFormScrollView
          style={{
            width: "100%",
            flexGrow: 0,
            maxHeight: "100%",
            maxWidth: 420,
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.xl,
            borderWidth: 1,
            borderColor: theme.colors.border,
            ...theme.shadow.card,
          }}
          contentContainerStyle={{ padding: 20 }}
          showsVerticalScrollIndicator={false}
        >
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "flex-start",
              gap: 12,
            }}
          >
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  fontSize: 22,
                  fontWeight: "900",
                  color: theme.colors.text,
                }}
              >
                {exercise.name}
              </Text>

              <Text
                style={{
                  color: theme.colors.textMuted,
                  marginTop: 4,
                  textTransform: "capitalize",
                }}
              >
                {exercise.muscle_group} •{" "}
                {exercise.is_compound ? "Compound" : "Isolation"}
              </Text>
            </View>

            <Pressable
              onPress={onClose}
              style={{
                backgroundColor: theme.colors.surfaceAlt,
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: theme.radius.pill,
                borderWidth: 1,
                borderColor: theme.colors.border,
              }}
            >
              <Text style={{ fontWeight: "800", color: theme.colors.text }}>
                Close
              </Text>
            </Pressable>
          </View>

          {isResting ? (
            <View
              style={{
                flex: 1,
                justifyContent: "center",
                alignItems: "center",
                paddingVertical: 32,
              }}
            >
              <Text style={{ fontSize: 48 }}>⏱️</Text>

              <Text
                style={{
                  fontSize: 44,
                  fontWeight: "900",
                  marginTop: 12,
                  color: theme.colors.text,
                }}
              >
                {formatRest(restRemaining)}
              </Text>

              <Text style={{ color: theme.colors.textMuted, marginTop: 8 }}>
                Rest before Set {nextSetNumber}
              </Text>

              <Text
                style={{
                  color: theme.colors.textFaint,
                  marginTop: 8,
                  textAlign: "center",
                  lineHeight: 20,
                }}
              >
                Another set cannot start until the rest timer is done.
              </Text>

              <Pressable
                onPress={onSkipRest}
                style={{
                  marginTop: 24,
                  backgroundColor: theme.colors.primaryFill,
                  paddingHorizontal: 24,
                  paddingVertical: 14,
                  borderRadius: theme.radius.pill,
                }}
              >
                <Text
                  style={{
                    color: theme.colors.textInverse,
                    fontWeight: "800",
                  }}
                >
                  Skip Rest
                </Text>
              </Pressable>
            </View>
          ) : (
            <>
              <View
                style={{
                  backgroundColor: theme.colors.primaryFill,
                  borderRadius: 20,
                  padding: 18,
                  marginTop: 20,
                }}
              >
                <Text style={{ color: theme.colors.textInverse }}>
                  Current Set
                </Text>

                <Text
                  style={{
                    color: theme.colors.textInverse,
                    fontSize: 34,
                    fontWeight: "900",
                    marginTop: 6,
                  }}
                >
                  Set {setNumber}
                </Text>

                <Text style={{ color: theme.colors.textInverse, marginTop: 8 }}>
                  {initialSet ? "Update the recorded reps and load." : "Log reps and weight, then start rest."}
                </Text>
              </View>

              <Pressable accessibilityRole="button" accessibilityState={{ expanded: trackingVisible }}
                onPress={() => setTrackingVisible(!trackingVisible)} style={{ minHeight: 44, justifyContent: "center" }}>
                <Text style={{ color: theme.colors.primary, fontWeight: "700" }}>
                  {tracking.mode === "standard" ? "Set tracking" : "Per-side tracking"}
                </Text>
              </Pressable>
              {trackingVisible && <>
                <WorkoutTrackingFields config={tracking} onChange={(config) => {
                  const next = convertSetEntry(draft, tracking, config);
                  if (next !== draft) {
                    setRepDraft(next);
                    editWeight(next.weight);
                  }
                  setTracking(config);
                  setValidationMessage(null);
                  setTrackingNotice("");
                }} />
                {onSaveTracking && <Pressable accessibilityRole="button" disabled={savingTracking}
                  onPress={async () => {
                    setSavingTracking(true);
                    try {
                      const saved = await onSaveTracking(tracking);
                      setTrackingNotice(saved ? "Exercise defaults saved." : "Could not save exercise defaults.");
                    } catch {
                      setTrackingNotice("Could not save exercise defaults.");
                    } finally {
                      setSavingTracking(false);
                    }
                  }} style={{ minHeight: 44, justifyContent: "center" }}>
                  <Text style={{ color: theme.colors.primary, fontWeight: "700" }}>
                    {savingTracking ? "Saving defaults…" : "Save as exercise defaults"}
                  </Text>
                </Pressable>}
                {trackingNotice ? <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.textMuted }}>{trackingNotice}</Text> : null}
              </>}
              <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
                {(tracking.rep_input === "separate" ? ["left", "right"] as const : ["reps"] as const).map((key) => (
                <View key={key} style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontWeight: "700",
                      marginBottom: 8,
                      color: theme.colors.text,
                    }}
                  >
                    {key === "reps" ? setRepLabel(tracking) : key === "left" ? "Left reps" : "Right reps"}
                  </Text>

                  <TextInput
                    value={repDraft[key]}
                    onChangeText={(value) => { setRepDraft((current) => ({ ...current, [key]: value })); setValidationMessage(null); }}
                    keyboardType="numeric"
                    placeholder="8"
                    placeholderTextColor={theme.colors.textFaint}
                    style={{
                      backgroundColor: theme.colors.surfaceAlt,
                      borderRadius: theme.radius.lg,
                      padding: 14,
                      color: theme.colors.text,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                    }}
                  />
                </View>
                ))}

                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontWeight: "700",
                      marginBottom: 8,
                      color: theme.colors.text,
                    }}
                  >
                    {setWeightLabel(tracking)}
                  </Text>

                  <TextInput
                    value={weightKg}
                    onChangeText={(value) => { editWeight(value); setValidationMessage(null); }}
                    keyboardType="decimal-pad"
                    placeholder="80"
                    placeholderTextColor={theme.colors.textFaint}
                    style={{
                      backgroundColor: theme.colors.surfaceAlt,
                      borderRadius: theme.radius.lg,
                      padding: 14,
                      color: theme.colors.text,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                    }}
                  />
                </View>
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
                {tracking.dumbbells === 0 && <Pressable
                  accessibilityRole="button"
                  disabled={loadingBodyWeight}
                  onPress={() => void fillBodyWeight()}
                  style={weightActionStyle}
                >
                  <Text style={{ color: theme.colors.primary, fontWeight: "700" }}>
                    {loadingBodyWeight ? "Loading body weight…" : "Use body weight"}
                  </Text>
                </Pressable>}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear weight"
                  disabled={!weightKg && !loadingBodyWeight}
                  onPress={() => editWeight("")}
                  style={[weightActionStyle, { opacity: weightKg || loadingBodyWeight ? 1 : 0.5 }]}
                >
                  <Text style={{ color: theme.colors.text, fontWeight: "700" }}>Clear</Text>
                </Pressable>
              </View>
              {bodyWeightMessage ? (
                <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.textMuted, marginTop: 6, textAlign: "right" }}>
                  {bodyWeightMessage}
                </Text>
              ) : null}
              {tracking.mode !== "standard" && preview && (
                <Text style={{ color: theme.colors.textMuted, marginTop: 8 }}>
                  {describeWorkoutSet(preview)} · {formatTrainingNumber(setVolumeKg(preview))} kg volume
                </Text>
              )}
              {saveError ? <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.danger }}>{saveError}</Text> : null}

              <Text
                style={{
                  fontWeight: "700",
                  marginTop: 18,
                  color: theme.colors.text,
                }}
              >
                Rest Seconds
              </Text>

              <TextInput
                value={restSeconds}
                onChangeText={setRestSeconds}
                keyboardType="numeric"
                placeholder="90"
                placeholderTextColor={theme.colors.textFaint}
                style={{
                  backgroundColor: theme.colors.surfaceAlt,
                  borderRadius: theme.radius.lg,
                  padding: 14,
                  marginTop: 8,
                  color: theme.colors.text,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                }}
              />

              <Pressable
                onPress={completeSet}
                disabled={loadingBodyWeight || saving}
                style={{
                  backgroundColor: theme.colors.primaryFill,
                  borderRadius: theme.radius.lg,
                  padding: 18,
                  alignItems: "center",
                  marginTop: 24,
                }}
              >
                <Text
                  style={{
                    color: theme.colors.textInverse,
                    fontWeight: "900",
                  }}
                >
                  {saving ? "Saving…" : initialSet ? "Save set" : "Complete Set & Start Rest"}
                </Text>
              </Pressable>

              <Pressable
                onPress={onClose}
                style={{
                  backgroundColor: theme.colors.surfaceAlt,
                  borderRadius: theme.radius.lg,
                  padding: 16,
                  alignItems: "center",
                  marginTop: 10,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                }}
              >
                <Text style={{ fontWeight: "800", color: theme.colors.text }}>
                  End Exercise
                </Text>
              </Pressable>
            </>
          )}
        </KeyboardFormScrollView>

        <ThemedAlert
          visible={Boolean(validationMessage)}
          title="Invalid Set"
          message={validationMessage || "Check the set details and try again."}
          confirmText="OK"
          danger
          onClose={() => setValidationMessage(null)}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
}
