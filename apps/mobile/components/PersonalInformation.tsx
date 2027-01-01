import DateTimeField from "@/components/DateTimeField";
import { KeyboardFormScrollView } from "@/components/KeyboardForm";
import { pickerDate, toLocalDateKey } from "@/lib/dates";
import { ageOnDate, genderOptions, updatePersonalGender, type PersonalInformation as Fields } from "@/lib/personalFitness";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";
import { usePersonalInformation } from "@/lib/usePersonalInformation";
import { useIsFocused } from "expo-router";
import { ChevronDown } from "lucide-react-native";
import { useEffect, useState } from "react";
import { AppState, KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function PersonalInformation({ userId }: { userId: string }) {
  const { colors } = useTheme();
  const focused = useIsFocused();
  const { value, error, refresh, save } = usePersonalInformation(supabase, userId, focused);
  const [draft, setDraft] = useState<Fields | null>(null);
  const [genderOpen, setGenderOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const today = toLocalDateKey();

  useEffect(() => {
    if (!focused) return;
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") refresh(); });
    return () => subscription.remove();
  }, [focused, refresh]);

  async function submit() {
    if (!draft || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      await save(draft);
      setDraft(null);
    } catch (problem) {
      setSaveError((problem as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function action(label: string, onPress: () => void, selected = false) {
    return <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected, disabled: saving }}
      disabled={saving} onPress={onPress}
      style={[styles.button, { borderColor: selected ? colors.primary : colors.border, backgroundColor: colors.surfaceAlt }]}>
      <Text style={{ color: selected ? colors.primary : colors.text, fontWeight: "700" }}>{label}</Text>
    </Pressable>;
  }

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>Personal Information</Text>
      {value ? <>
        <Text style={{ color: colors.text }}>Date of birth · {pickerDate(value.date_of_birth ?? "")?.toLocaleDateString(undefined, { timeZone: "UTC", dateStyle: "medium" }) ?? "Unspecified"}</Text>
        <Text style={{ color: colors.text }}>Age · {ageOnDate(value.date_of_birth, today) ?? "Unspecified"}</Text>
        <Text style={{ color: colors.text }}>Gender · {value.gender ?? "Unspecified"}</Text>
        <Text style={{ color: colors.text }}>Sex for calorie estimates · {value.biological_sex === "male" ? "Male" : value.biological_sex === "female" ? "Female" : "Unspecified"}</Text>
        {action("Edit Personal Information", () => { setGenderOpen(false); setSaveError(""); setDraft(value); })}
      </> : error ? <>
        <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>
        {action("Retry", refresh)}
      </> : <Text style={{ color: colors.textMuted }}>Loading personal information…</Text>}
      {draft && <Modal visible transparent animationType="fade" onRequestClose={() => {
        if (genderOpen) setGenderOpen(false);
        else if (!saving) setDraft(null);
      }}>
        <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
          <SafeAreaView style={styles.modalArea}>
            <KeyboardFormScrollView style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}
              contentContainerStyle={styles.content}>
              <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>Edit Personal Information</Text>
              <DateTimeField label="Date of birth" clearable maximumDate={today} value={draft.date_of_birth ?? ""} disabled={saving}
                onChange={(date_of_birth) => setDraft({ ...draft, date_of_birth: date_of_birth || null })} />
              <Text style={{ color: colors.text }}>Gender (optional)</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Gender"
                accessibilityValue={{ text: draft.gender || "Unspecified" }}
                accessibilityState={{ expanded: genderOpen, disabled: saving }} disabled={saving}
                onPress={() => setGenderOpen(!genderOpen)}
                style={[styles.button, styles.dropdown, { borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}>
                <Text style={{ color: colors.text }}>{draft.gender || "Unspecified"}</Text>
                <ChevronDown size={18} color={colors.textMuted} />
              </Pressable>
              {genderOpen && <View style={{ gap: 4 }}>
                {genderOptions(value?.gender).map((gender) => action(gender || "Unspecified", () => {
                  setDraft(updatePersonalGender(draft, gender));
                  setGenderOpen(false);
                }, (draft.gender ?? "") === gender))}
              </View>}
              <Text style={{ color: colors.text }}>Sex for calorie estimates</Text>
              <View style={styles.row}>
                {([null, "female", "male"] as const).map((sex) => action(sex === null ? "Unspecified" : sex === "female" ? "Female" : "Male",
                  () => setDraft({ ...draft, biological_sex: sex }), draft.biological_sex === sex))}
              </View>
              <Text style={{ color: colors.textMuted }}>BMR estimates calories you burn at rest. Selecting Male or Female above preselects an equation. You can change the choice or leave it unspecified.</Text>
              {saveError ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{saveError}</Text> : null}
              <View style={styles.row}>
                {action(saving ? "Saving…" : "Save personal information", () => void submit())}
                {action("Cancel", () => setDraft(null))}
              </View>
            </KeyboardFormScrollView>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 18, marginTop: 20, padding: 14, gap: 10 },
  heading: { fontSize: 18, fontWeight: "900" },
  button: { borderWidth: 1, borderRadius: 10, minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, justifyContent: "center" },
  dropdown: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  backdrop: { flex: 1, backgroundColor: "rgba(4,10,18,0.65)" },
  modalArea: { flex: 1, justifyContent: "center", padding: 12 },
  dialog: { width: "100%", maxWidth: 560, maxHeight: "100%", borderWidth: 1, borderRadius: 18, flexGrow: 0, alignSelf: "center" },
  content: { padding: 16, gap: 12 },
});
