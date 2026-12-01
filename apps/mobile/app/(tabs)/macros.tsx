import DateTimeField from "@/components/DateTimeField";
import { KeyboardFormInput as TextInput, KeyboardFormScrollView } from "@/components/KeyboardForm";
import PaginationControls from "@/components/PaginationControls";
import ThemedAlert from "@/components/ThemedAlert";
import { recordReminderLogChange } from "@/lib/logReminders";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";
import { BarChart3, Pencil, Trash2, X } from "lucide-react-native";
import { useRouter } from "expo-router";
import { useState, type ReactNode } from "react";
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { formatMacroDate, isMacroDate, macroFields, macroToday, type DailyMacroLog } from "@/lib/dailyMacros";
import { useDailyMacroHistory, useDailyMacros, useMacroLogEditor } from "@/lib/useDailyMacros";

export default function MacrosScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const history = useDailyMacroHistory(supabase, 5);
  const [selectedLog, setSelectedLog] = useState<{ row: DailyMacroLog; edit?: boolean } | null>(null);
  const [notice, setNotice] = useState<"logged" | "deleted" | null>(null);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView alwaysBounceVertical contentContainerStyle={{ padding: 16, paddingBottom: 20, gap: 16 }}
        refreshControl={<RefreshControl refreshing={history.loading} onRefresh={history.refresh}
          tintColor={colors.primary} colors={[colors.primary]} />}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 28, fontWeight: "800" }}>Daily Macros</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Macro reports" onPress={() => router.push("/macro-reports")}
            style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: colors.surfaceAlt }}>
            <BarChart3 size={20} color={colors.text} />
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setAdding(true)}
            style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.primaryFill }}>
            <Text style={{ color: colors.textInverse, fontWeight: "800" }}>Add macros</Text>
          </Pressable>
        </View>
        <View style={{ gap: 12 }}>
          <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 20, fontWeight: "800" }}>Macro History</Text>
          {history.loading && <Text style={{ color: colors.textMuted }}>Loading history…</Text>}
          {history.error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{history.error} Pull down to retry.</Text> : null}
          {!history.loading && !history.error && history.rows.length === 0 && (
            <Text style={{ color: colors.textMuted }}>No macro logs yet.</Text>
          )}
          {history.rows.map((row) => (
            <Pressable
              key={row.log_date}
              accessibilityRole="button"
              accessibilityHint="Opens this day's macro log"
              onPress={() => setSelectedLog({ row })}
              style={{ padding: 16, gap: 10, borderRadius: 18, backgroundColor: colors.surface }}
            >
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: "800" }}>{formatMacroDate(row.log_date)}</Text>
              <MacroValues row={row} />
            </Pressable>
          ))}
          <PaginationControls page={history.page} totalPages={history.totalPages} onPageChange={history.setPage} />
        </View>
      </ScrollView>
      {adding && <AddMacrosModal onClose={() => setAdding(false)} onEdit={(row) => {
        setAdding(false);
        setSelectedLog({ row, edit: true });
      }} onSaved={() => {
        setAdding(false);
        history.refresh();
        setNotice("logged");
      }} />}
      {selectedLog && (
        <MacroLogModal
          row={selectedLog.row}
          startInEditMode={selectedLog.edit}
          onClose={() => setSelectedLog(null)}
          onSaved={history.refreshPage}
          onDeleted={() => {
            setSelectedLog(null);
            history.refresh();
            setNotice("deleted");
          }}
        />
      )}
      <ThemedAlert
        visible={notice !== null}
        title={notice === "deleted" ? "Deleted" : "Logged"}
        message={notice === "deleted" ? "Your macro log was deleted." : "Your daily macros were saved."}
        onClose={() => setNotice(null)}
      />
    </SafeAreaView>
  );
}

function inputStyle(colors: ReturnType<typeof useTheme>["colors"]) {
  return {
    color: colors.text,
    backgroundColor: colors.surfaceAlt,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 48,
    fontSize: 16,
  };
}

function AddMacrosModal({ onClose, onSaved, onEdit }: { onClose: () => void; onSaved: () => void; onEdit: (row: DailyMacroLog) => void }) {
  const { colors } = useTheme();
  const [date, setDate] = useState(macroToday);
  const [saving, setSaving] = useState(false);
  const [outcome, setOutcome] = useState<"saved" | DailyMacroLog | null>(null);
  const today = macroToday();

  function dismiss() {
    if (saving) return;
    Keyboard.dismiss();
    onClose();
  }

  function complete(result: "saved" | DailyMacroLog) {
    Keyboard.dismiss();
    if (Platform.OS === "ios") setOutcome(result);
    else if (result === "saved") onSaved();
    else onEdit(result);
  }

  return (
    <MacroSheet title="Add macros" visible={!outcome} onDismiss={() => {
      if (outcome === "saved") onSaved();
      else if (outcome) onEdit(outcome);
    }}
      onBack={dismiss} onClose={dismiss} busy={saving}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ color: colors.text, fontWeight: "700" }}>Date</Text>
        <Pressable accessibilityRole="button" hitSlop={8} disabled={saving} onPress={() => setDate(today)}>
          <Text style={{ color: colors.primary, fontWeight: "800" }}>Today</Text>
        </Pressable>
      </View>
      <DateTimeField label="Macro log date" value={date} onChange={setDate} maximumDate={today} disabled={saving} hideLabel />
      {isMacroDate(date) && date <= today ? (
        <MacroForm key={date} date={date} onSaved={() => complete("saved")} onEdit={complete} setSaving={setSaving} />
      ) : <Text style={{ color: colors.textMuted }}>Choose today or an earlier date.</Text>}
    </MacroSheet>
  );
}

function MacroForm({ date, onSaved, setSaving, onEdit }: {
  date: string; onSaved: () => void; setSaving: (saving: boolean) => void; onEdit: (row: DailyMacroLog) => void;
}) {
  const { colors } = useTheme();
  const log = useDailyMacros(supabase, date, (userId, savedDate) => {
    void recordReminderLogChange(userId, "macros", { added: savedDate });
    onSaved();
  });

  if (log.loading) return <Text style={{ color: colors.textMuted }}>Loading macros…</Text>;
  const existingLog = log.existingLog;
  if (log.existing) return (
    <View style={{ gap: 10 }}>
      <Text accessibilityLiveRegion="polite" style={{ color: colors.textMuted }}>{log.error || "Macros are already logged for this date."}</Text>
      {existingLog && (
        <View style={{ flexDirection: "row" }}>
          <MacroModalAction label="Edit existing log" primary disabled={log.saving} onPress={() => onEdit(existingLog)} />
        </View>
      )}
    </View>
  );
  const disabled = log.saving || (log.ready && !log.canSave);

  async function submit() {
    if (disabled) return;
    setSaving(true);
    try {
      await log.save();
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {log.ready && macroFields.map(({ key, label, unit }) => (
        <View key={key} style={{ gap: 6 }}>
          <Text style={{ color: colors.text, fontWeight: "700" }}>{label} ({unit})</Text>
          <TextInput
            accessibilityLabel={`${label} (${unit})`}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={colors.textMuted}
            value={log.draft[key]}
            editable={!log.saving}
            onChangeText={(value) => log.edit(key, value)}
            style={inputStyle(colors)}
          />
        </View>
      ))}
      {log.error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{log.error}</Text> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={log.ready ? () => void submit() : log.reload}
        style={{
          minHeight: 48,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: colors.primaryFill,
          borderRadius: 12,
          opacity: disabled ? 0.6 : 1,
        }}
      >
        <Text style={{ color: colors.textInverse, fontWeight: "800" }}>
          {log.saving ? "Saving…" : !log.ready ? "Retry" : "Save macros"}
        </Text>
      </Pressable>
    </>
  );
}

function MacroValues({ row }: { row: DailyMacroLog }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {macroFields.map(({ key, label, unit }) => (
        <Text key={key} style={{ color: colors.textMuted, width: "47%" }}>
          {label} <Text style={{ color: colors.text, fontWeight: "700" }}>{row[key]} {unit}</Text>
        </Text>
      ))}
    </View>
  );
}

function MacroLogModal({ row, onClose, onSaved, onDeleted, startInEditMode }: {
  row: DailyMacroLog;
  startInEditMode?: boolean;
  onClose: () => void;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const { colors } = useTheme();
  const editor = useMacroLogEditor(supabase, row, (userId, date) => {
    void recordReminderLogChange(userId, "macros", { added: date });
    onSaved();
  }, (userId, date) => {
    void recordReminderLogChange(userId, "macros", { removed: date });
    onDeleted();
  }, startInEditMode);

  function dismiss() {
    if (editor.saving || editor.deleting) return;
    if (editor.confirmingDelete) editor.setDeleteConfirmation(false);
    else if (editor.editing) {
      Keyboard.dismiss();
      editor.cancel();
    }
    else onClose();
  }

  return (
    <MacroSheet title={formatMacroDate(row.log_date)} onBack={dismiss} onClose={onClose} busy={editor.saving || editor.deleting}>
      {editor.editing ? macroFields.map(({ key, label, unit }) => (
        <View key={key} style={{ gap: 6 }}>
          <Text style={{ color: colors.text, fontWeight: "700" }}>{label} ({unit})</Text>
          <TextInput
            accessibilityLabel={`${label} (${unit})`}
            style={inputStyle(colors)}
            value={editor.draft[key]}
            keyboardType="decimal-pad"
            editable={!editor.saving}
            onChangeText={(value) => editor.edit(key, value)}
          />
        </View>
      )) : <MacroValues row={editor.row} />}
      {editor.confirmingDelete && <Text style={{ color: colors.text }}>Delete this day’s macro log? This can’t be undone.</Text>}
      {editor.error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{editor.error}</Text> : null}
      {editor.confirmingDelete ? (
        <View style={{ flexDirection: "row", gap: 10 }}>
          <MacroModalAction
            label={editor.deleting ? "Deleting…" : "Delete log"}
            danger
            disabled={editor.deleting}
            onPress={() => void editor.remove()}
          />
          <MacroModalAction label="Cancel" disabled={editor.deleting} onPress={dismiss} />
        </View>
      ) : <View style={{ flexDirection: "row", gap: 10 }}>
        <MacroModalAction
          label={editor.saving ? "Saving…" : editor.editing ? "Save" : "Update"}
          icon={editor.editing ? undefined : Pencil}
          primary
          disabled={editor.saving}
          onPress={editor.editing ? () => void editor.save() : editor.startEditing}
        />
        {editor.editing ? (
          <MacroModalAction label="Cancel" disabled={editor.saving} onPress={dismiss} />
        ) : (
          <MacroModalAction label="Delete" icon={Trash2} danger disabled={false} onPress={() => editor.setDeleteConfirmation(true)} />
        )}
      </View>}
    </MacroSheet>
  );
}

function MacroSheet({ title, onBack, onClose, busy, children, visible = true, onDismiss }: {
  title: string; onBack: () => void; onClose: () => void; busy: boolean; children: ReactNode;
  visible?: boolean; onDismiss?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onBack} onDismiss={onDismiss}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)" }}>
        <SafeAreaView style={{ flex: 1, justifyContent: "center", padding: 16 }}>
          <View
            accessibilityViewIsModal
            style={{
              width: "100%", maxWidth: 460, maxHeight: "100%", alignSelf: "center",
              backgroundColor: colors.surface, borderRadius: 18,
              borderWidth: 1, borderColor: colors.border,
            }}
          >
            <KeyboardFormScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 16, gap: 14 }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <Text accessibilityRole="header" style={{ flex: 1, color: colors.text, fontSize: 22, fontWeight: "800" }}>
                  {title}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  disabled={busy}
                  onPress={onClose}
                  style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
                >
                  <X size={22} color={colors.text} />
                </Pressable>
              </View>
              {children}
            </KeyboardFormScrollView>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function MacroModalAction({ label, icon: Icon, primary = false, danger = false, disabled, onPress }: {
  label: string;
  icon?: typeof Pencil;
  primary?: boolean;
  danger?: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const color = primary || danger ? colors.textInverse : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{
        flex: 1, minHeight: 48, borderRadius: 12, borderWidth: 1,
        borderColor: danger ? colors.danger : primary ? colors.primary : colors.border,
        backgroundColor: danger ? colors.danger : primary ? colors.primaryFill : colors.surfaceAlt,
        alignItems: "center", justifyContent: "center", opacity: disabled ? 0.6 : 1,
      }}
    >
      {Icon ? <Icon color={color} size={20} /> : <Text style={{ color, fontWeight: "800" }}>{label}</Text>}
    </Pressable>
  );
}
