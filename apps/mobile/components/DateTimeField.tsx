import { pickerDate, pickerValue, toLocalDateKey } from "@/lib/dates";
import { useTheme } from "@/lib/theme";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { CalendarDays } from "lucide-react-native";
import { createElement, useState } from "react";
import { Alert, Keyboard, Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  includeTime?: boolean;
  clearable?: boolean;
  defaultDate?: string;
  minimumDate?: string;
  maximumDate?: string;
  hideLabel?: boolean;
};

export default function DateTimeField({
  label, value, onChange, disabled, includeTime = false, clearable, defaultDate,
  minimumDate, maximumDate, hideLabel,
}: Props) {
  const theme = useTheme();
  const { colors } = theme;
  const [selection, setSelection] = useState<Date | null>(null);
  const [step, setStep] = useState<"date" | "time">("date");
  const selected = pickerDate(value);
  const min = pickerDate(minimumDate ?? "");
  const max = pickerDate(maximumDate ?? "");
  min?.setUTCHours(0, 0, 0, 0);
  max?.setUTCHours(23, 59, 59, 999);

  function open() {
    Keyboard.dismiss();
    const now = new Date();
    const fallback = pickerDate(defaultDate ?? "") ?? new Date(`${toLocalDateKey(now)}T12:00:00Z`);
    fallback.setUTCHours(now.getHours(), now.getMinutes());
    const initial = selected ?? fallback;
    const date = min && initial < min ? min : max && initial > max ? max : initial;
    if (Platform.OS === "android") {
      const onError = () => Alert.alert("Picker unavailable", "Could not open the date or time picker. Try again.");
      DateTimePickerAndroid.open({
        value: date, mode: "date", timeZoneName: "UTC", minimumDate: min, maximumDate: max, onError,
        onValueChange: (_event, day) => {
          if (!includeTime) {
            onChange(pickerValue(day, false));
            return;
          }
          DateTimePickerAndroid.open({
            value: day, mode: "time", timeZoneName: "UTC", is24Hour: true, onError,
            onValueChange: (_timeEvent, time) => onChange(`${pickerValue(day, false)} ${pickerValue(time, true).slice(11)}`),
          });
        },
      });
      return;
    }
    setStep("date");
    setSelection(date);
  }

  const display = selected
    ? selected.toLocaleDateString(undefined, { timeZone: "UTC", dateStyle: "medium" }) + (includeTime ? ` · ${value.slice(11)}` : "")
    : includeTime ? "Select date and time" : "Select date";

  return (
    <View style={styles.field}>
      {!hideLabel && <Text style={[styles.label, { color: colors.text }]}>{label}</Text>}
      <View style={styles.row}>
        {Platform.OS === "web" ? createElement("input", {
          "aria-label": label, type: includeTime ? "datetime-local" : "date",
          value: value.replace(" ", "T"), disabled, min: minimumDate, max: maximumDate,
          onChange: (event: { target: { value: string } }) => onChange(event.target.value.replace("T", " ")),
          style: { flex: 1, minHeight: 44, padding: 8, backgroundColor: colors.surfaceAlt, color: colors.text, border: `1px solid ${colors.border}`, borderRadius: 10 },
        }) : (
          <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: display }}
            disabled={disabled} onPress={open}
            style={[styles.control, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, opacity: disabled ? 0.6 : 1 }]}>
            <CalendarDays size={19} color={colors.primary} />
            <Text style={{ flexShrink: 1, color: selected ? colors.text : colors.textMuted }}>{display}</Text>
          </Pressable>
        )}
        {clearable && value ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Clear ${label}`} disabled={disabled}
            style={styles.action} onPress={() => onChange("")}>
            <Text style={[styles.label, { color: colors.primary, opacity: disabled ? 0.6 : 1 }]}>Clear</Text>
          </Pressable>
        ) : null}
      </View>
      {Platform.OS === "ios" && selection && (
        <Modal transparent animationType="fade" onRequestClose={() => setSelection(null)}>
          <SafeAreaView style={styles.overlay}>
            <View accessibilityViewIsModal style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text accessibilityRole="header" style={[styles.label, { color: colors.text }]}>{label}</Text>
              <DateTimePicker key={step} value={selection} mode={step} timeZoneName="UTC"
                display={step === "date" ? "inline" : "spinner"} themeVariant={theme.mode}
                minimumDate={step === "date" ? min : undefined} maximumDate={step === "date" ? max : undefined}
                onValueChange={(_event, date) => setSelection(date)} />
              <View style={styles.actions}>
                <Pressable accessibilityRole="button" style={styles.action} onPress={() => setSelection(null)}>
                  <Text style={[styles.label, { color: colors.textMuted }]}>Cancel</Text>
                </Pressable>
                <Pressable accessibilityRole="button" style={styles.action} onPress={() => {
                  if (step === "date" && includeTime) setStep("time");
                  else {
                    setSelection(null);
                    onChange(pickerValue(selection, includeTime));
                  }
                }}>
                  <Text style={[styles.label, { color: colors.primary }]}>{step === "date" && includeTime ? "Choose time" : "Done"}</Text>
                </Pressable>
              </View>
            </View>
          </SafeAreaView>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  row: { flexDirection: "row", gap: 8, alignItems: "center" },
  label: { fontWeight: "700" },
  control: { flex: 1, minHeight: 46, flexDirection: "row", alignItems: "center", gap: 10, padding: 11, borderWidth: 1, borderRadius: 10 },
  action: { minHeight: 44, paddingHorizontal: 10, justifyContent: "center" },
  actions: { flexDirection: "row", justifyContent: "flex-end" },
  overlay: { flex: 1, justifyContent: "center", padding: 12, backgroundColor: "rgba(0,0,0,0.55)" },
  dialog: { width: "100%", maxWidth: 420, alignSelf: "center", borderRadius: 18, borderWidth: 1, padding: 10, gap: 6 },
});
