import DateTimeField from "@/components/DateTimeField";
import { KeyboardFormInput as TextInput, KeyboardFormScrollView } from "@/components/KeyboardForm";
import PaginationControls from "@/components/PaginationControls";
import ThemedAlert from "@/components/ThemedAlert";
import { toLocalDateKey } from "@/lib/dates";
import { recordReminderLogChange, refreshLogReminders } from "@/lib/logReminders";
import {
  DEFAULT_SLEEP_CUTOFF_MINUTES, formatMinutes, isSleepDate, parseSleepTime, shiftSleepDate,
  sleepCutoffMinutes, sleepLocalTime, sleepNightDate, sleepNightFromLocalTime, summarizeSleep, validateSleep,
  type ResumeType, type SleepEntry, type SleepLog, type Tracking,
} from "@/lib/sleep";
import { recordedSleepEntry, recordedSleepSeconds, type SleepRecording } from "@/lib/sleepRecording";
import { loadSleepCutoff, loadSleepRecording, saveSleepCutoff, storeSleepRecording } from "@/lib/sleepRecordingStorage";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";
import { useSleepLogs } from "@/lib/useSleepLogs";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { BarChart3 } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, KeyboardAvoidingView, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

type SleepLogChange = { added?: string; removed?: string };

type AwakeningDraft = {
  id: number; woke: string; wokeApproximate: boolean; resume: ResumeType; resumed: string;
  resumedApproximate: boolean; deduct: boolean;
};
type NapDraft = { id: number; start: string; end: string };
type SleepDraft = {
  day: string; zone: string; bedtime: string; onset: string; approximate: boolean;
  wake: string; recorded: string; tracking: Tracking; notes: string;
  awakenings: AwakeningDraft[]; naps: NapDraft[];
};

function cutoffClock(minutes: number) {
  return [Math.floor(minutes / 60), minutes % 60].map((part) => String(part).padStart(2, "0")).join(":");
}

function SleepCutoffEditor({ userId, cutoff, onClose, onSave }: {
  userId: string; cutoff: number; onClose: () => void; onSave: (cutoff: number) => void;
}) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState(cutoffClock(cutoff));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const parsed = sleepCutoffMinutes(draft.trim());

  async function save() {
    if (parsed === null || saving) return;
    setSaving(true);
    try {
      await saveSleepCutoff(userId, parsed);
      onSave(parsed);
    } catch {
      setError("Could not save the morning cutoff. Try again.");
      setSaving(false);
    }
  }

  return (
    <Modal visible animationType="slide" onRequestClose={() => { if (!saving) onClose(); }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
          <KeyboardFormScrollView contentContainerStyle={styles.screen}>
            <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>Morning cutoff</Text>
            <Text style={{ color: colors.textMuted }}>Enter a local time in 24-hour format, such as 06:00. Sleep started earlier belongs to the previous night.</Text>
            <TextInput accessibilityLabel="Morning cutoff (HH:MM)" value={draft} onChangeText={setDraft}
              editable={!saving} maxLength={5} placeholder="06:00" placeholderTextColor={colors.textMuted}
              style={[styles.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border }]} />
            {error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text> : null}
            <View style={styles.choices}>
              <Action label="Cancel" disabled={saving} onPress={onClose} />
              <Action label="Save" primary disabled={saving || parsed === null} onPress={() => void save()} />
            </View>
          </KeyboardFormScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function makeDraft(log: SleepEntry | null): SleepDraft {
  const zone = log?.time_zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const local = (time: string | null | undefined) => sleepLocalTime(time ?? null, zone);
  return {
    day: log?.log_date ?? shiftSleepDate(toLocalDateKey(), -1),
    zone, bedtime: local(log?.bedtime_at), onset: local(log?.sleep_onset_at),
    approximate: log?.onset_approximate ?? false, wake: local(log?.final_wake_at),
    recorded: log?.recorded_total_minutes?.toString() ?? "", tracking: log?.awakening_tracking ?? "complete",
    notes: log?.notes ?? "",
    awakenings: log?.sleep_awakenings.map((a, id) => ({
      id, woke: local(a.woke_at), wokeApproximate: a.woke_approximate, resumed: local(a.resumed_at),
      resumedApproximate: a.resumed_approximate, resume: a.resume_type, deduct: a.deduct_from_sleep,
    })) ?? [],
    naps: log?.sleep_naps.map((nap, id) => ({ id, start: local(nap.started_at), end: local(nap.ended_at) })) ?? [],
  };
}

function prepareEntry(draft: SleepDraft, cutoff: number, originalEntry?: SleepEntry): SleepEntry {
  // The editor shows minutes. Preserve the recorder's seconds when the displayed time is unchanged.
  const time = (value: string, original?: string | null) =>
    original && value.trim() === sleepLocalTime(original, draft.zone) ? original
      : value.trim() ? parseSleepTime(value, draft.zone) : null;
  const bedtime = time(draft.bedtime, originalEntry?.bedtime_at);
  const onset = time(draft.onset, originalEntry?.sleep_onset_at);
  const start = onset ?? bedtime;
  return {
    id: originalEntry?.id, log_date: start ? sleepNightDate(start, draft.zone, cutoff) : draft.day.trim(),
    night_cutoff_minutes: cutoff, time_zone: draft.zone, bedtime_at: bedtime,
    sleep_onset_at: onset, onset_approximate: draft.approximate,
    final_wake_at: time(draft.wake, originalEntry?.final_wake_at),
    recorded_total_minutes: draft.recorded.trim() ? Number(draft.recorded) : null,
    awakening_tracking: draft.tracking, notes: draft.notes.trim() || null,
    sleep_awakenings: draft.awakenings.map((a, position) => ({
      position, woke_at: time(a.woke, originalEntry?.sleep_awakenings[a.id]?.woke_at),
      woke_approximate: a.wokeApproximate, resume_type: a.resume,
      resumed_at: a.resume === "timed" ? time(a.resumed, originalEntry?.sleep_awakenings[a.id]?.resumed_at) : null,
      resumed_approximate: a.resume === "timed" && a.resumedApproximate,
      deduct_from_sleep: a.resume !== "immediate" && a.deduct,
    })),
    sleep_naps: draft.naps.map((nap) => {
      const started_at = time(nap.start, originalEntry?.sleep_naps[nap.id]?.started_at);
      const ended_at = time(nap.end, originalEntry?.sleep_naps[nap.id]?.ended_at);
      if (!started_at || !ended_at) throw new Error("Enter both times for each nap.");
      return { started_at, ended_at };
    }),
  };
}

export default function SleepScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const { review } = useLocalSearchParams<{ review?: string }>();
  const [page, setPage] = useState(1);
  const [history, setHistory] = useState(false);
  const [editor, setEditor] = useState<{ log: SleepLog | null } | null>(null);
  const [notice, setNotice] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [cutoffSetting, setCutoffSetting] = useState<{ owner: string; minutes: number } | null>(null);
  const [cutoffEditor, setCutoffEditor] = useState(false);
  const cutoff = cutoffSetting?.owner === userId ? cutoffSetting.minutes : DEFAULT_SLEEP_CUTOFF_MINUTES;
  const size = history ? 10 : 5;
  const logs = useSleepLogs(supabase, page, size);
  const clearReviewRequest = useCallback(() => router.setParams({ review: undefined }), [router]);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    void loadSleepCutoff(userId).then((saved) => {
      if (active) setCutoffSetting({ owner: userId, minutes: saved });
    }).catch((error) => console.warn("Could not load the sleep cutoff", error));
    return () => { active = false; };
  }, [userId]);

  function refreshLogs() {
    setPage(1);
    logs.refresh();
  }

  function finish(message: string, change: SleepLogChange) {
    if (userId) void recordReminderLogChange(userId, "sleep", change);
    else void refreshLogReminders("sleep");
    setEditor(null);
    refreshLogs();
    setNotice(message);
  }

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView alwaysBounceVertical contentContainerStyle={styles.screen}
        refreshControl={<RefreshControl refreshing={logs.loading} onRefresh={refreshLogs}
          tintColor={colors.primary} colors={[colors.primary]} />}>
        <View style={styles.row}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Sleep</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Sleep reports" onPress={() => router.push("/sleep-reports")}
            style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: colors.surfaceAlt }}>
            <BarChart3 size={20} color={colors.text} />
          </Pressable>
        </View>
        {userId && <SleepRecorder key={userId} userId={userId} cutoff={cutoff} onEditCutoff={() => setCutoffEditor(true)} onSaved={finish}
          reviewRequested={review === "widget"} onReviewHandled={clearReviewRequest} />}
        <Action label="Add sleep entry" onPress={() => setEditor({ log: null })} />
        <View style={styles.row}>
          <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
            {history ? "Sleep History" : "Recent Logs"}
          </Text>
          <Action label={history ? "Recent" : "View history"} onPress={() => { setHistory(!history); setPage(1); }} />
        </View>
        {logs.loading && <Text style={{ color: colors.textMuted }}>Loading sleep logs…</Text>}
        {logs.error ? (
          <Text accessibilityRole="alert" style={{ color: colors.danger }}>{logs.error} Pull down to retry.</Text>
        ) : null}
        {!logs.loading && !logs.error && !logs.rows.length && <Text style={{ color: colors.textMuted }}>No sleep logs yet.</Text>}
        {logs.rows.map((log) => (
          <Pressable key={log.id} accessibilityRole="button" onPress={() => setEditor({ log })}
            style={[styles.card, { backgroundColor: colors.surface }]}>
            <Text style={[styles.heading, { color: colors.text }]}>
              Night of {new Date(`${log.log_date}T00:00:00`).toLocaleDateString(undefined, { dateStyle: "medium" })}
            </Text>
            <SleepSummary entry={log} />
          </Pressable>
        ))}
        {history && <PaginationControls page={page} totalPages={Math.ceil(logs.count / size)} onPageChange={setPage} />}
      </ScrollView>
      {editor && <SleepEditor log={editor.log} cutoff={cutoff} onClose={() => setEditor(null)} onDone={finish} />}
      {userId && cutoffEditor && <SleepCutoffEditor userId={userId} cutoff={cutoff}
        onClose={() => setCutoffEditor(false)} onSave={(saved) => {
          setCutoffSetting({ owner: userId, minutes: saved });
          setCutoffEditor(false);
        }} />}
      <ThemedAlert visible={Boolean(notice)} title={notice} message="Sleep history was updated." onClose={() => setNotice("")} />
    </SafeAreaView>
  );
}

function SleepRecorder({ userId, cutoff, onEditCutoff, onSaved, reviewRequested, onReviewHandled }: {
  userId: string; cutoff: number; onEditCutoff: () => void;
  onSaved: (message: string, change: SleepLogChange) => void; reviewRequested: boolean; onReviewHandled: () => void;
}) {
  const { colors } = useTheme();
  const [recording, setRecording] = useState<SleepRecording | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now);
  const [review, setReview] = useState(false);
  const [discard, setDiscard] = useState(false);
  const pending = useRef(false);
  const rawRecording = useRef<string | null>(null);
  const storageRevision = useRef(0);
  const running = Boolean(recording && !recording.finishedAt && !recording.awakeSince);

  useFocusEffect(useCallback(() => {
    let active = true;
    async function refresh() {
      if (pending.current) return;
      const request = ++storageRevision.current;
      try {
        const value = await loadSleepRecording(userId);
        if (!active || request !== storageRevision.current) return;
        const latest = value ? JSON.parse(value) as SleepRecording : null;
        setRecording(latest);
        rawRecording.current = value;
        setNow(Date.now());
        setLoadFailed(false);
        setLoading(false);
        if (reviewRequested) {
          if (latest?.finishedAt) setReview(true);
          onReviewHandled();
        }
      } catch {
        if (active && request === storageRevision.current) {
          setLoadFailed(true);
          setLoading(false);
        }
      }
    }
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
    });
    void refresh();
    return () => {
      active = false;
      subscription.remove();
    };
  }, [userId, revision, reviewRequested, onReviewHandled]));

  useFocusEffect(useCallback(() => {
    if (!running) return;

    // Only the display needs ticks. Elapsed sleep comes from saved timestamps.
    let interval: ReturnType<typeof setInterval> | undefined;
    function stopClock() {
      clearInterval(interval);
      interval = undefined;
    }
    const update = () => setNow(Date.now());
    function syncClock(active: boolean) {
      stopClock();
      if (!active) return;
      update();
      interval = setInterval(update, 1000);
    }

    const subscription = AppState.addEventListener("change", (state) => syncClock(state === "active"));
    syncClock(AppState.currentState === "active");
    return () => {
      subscription.remove();
      stopClock();
    };
  }, [running]));

  async function persist(next: SleepRecording | null) {
    if (pending.current) return false;
    pending.current = true;
    storageRevision.current++;
    setBusy(true);
    setError("");
    try {
      const value = next ? JSON.stringify(next) : null;
      if (!await storeSleepRecording(userId, rawRecording.current, value)) {
        setError("The recording changed on the home screen. Check its latest state and try again.");
        setRevision((current) => current + 1);
        return false;
      }
      rawRecording.current = value;
      setRecording(next);
      setNow(Date.now());
      return true;
    } catch {
      setError("Could not update the recording on this device. Try again.");
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function record(action: "start" | "wake" | "resume" | "finish") {
    const at = new Date().toISOString();
    if (action === "start") {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      void persist({ startedAt: at, zone, cutoffMinutes: cutoff, awakenings: [], awakeSince: null, finishedAt: null });
      return;
    }
    if (!recording || recording.finishedAt) return;
    const lastEvent = recording.awakeSince ?? recording.awakenings.at(-1)?.resumedAt ?? recording.startedAt;
    if (at <= lastEvent) {
      setError("Wait a moment before recording the next event.");
      return;
    }
    if (action === "wake") void persist({ ...recording, awakeSince: at });
    if (action === "resume" && recording.awakeSince) {
      void persist({
        ...recording,
        awakeSince: null,
        awakenings: [...recording.awakenings, { wokeAt: recording.awakeSince, resumedAt: at }],
      });
    }
    if (action === "finish") {
      void persist({ ...recording, finishedAt: recording.awakeSince ?? at }).then((saved) => {
        if (saved) {
          setDiscard(false);
          setReview(true);
        }
      });
    }
  }

  const seconds = recording ? recordedSleepSeconds(recording, now) : 0;
  const timer = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, "0")).join(":");
  const reviewEntry = review && recording ? recordedSleepEntry(recording) : null;

  return (
    <View style={[styles.card, { backgroundColor: colors.surface }]}>
      <View style={styles.row}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>Sleep timer</Text>
        <Action label="Morning cutoff" onPress={onEditCutoff} disabled={busy} />
      </View>
      {loading ? <Text style={{ color: colors.textMuted }}>Loading recording…</Text>
        : loadFailed ? <>
          <Text accessibilityRole="alert" style={{ color: colors.danger }}>Could not load the saved recording.</Text>
          <Action label="Retry" onPress={() => {
            setLoadFailed(false);
            setLoading(true);
            setRevision((current) => current + 1);
          }} />
        </> : !recording ? <>
          <Text style={{ color: colors.textMuted }}>Start when you’re ready to fall asleep.</Text>
          <Action label="Start sleep" primary disabled={busy} onPress={() => record("start")} />
        </> : <>
          <Text style={{ fontSize: 32, fontWeight: "900", fontVariant: ["tabular-nums"], color: colors.text }}>{timer}</Text>
          <Text style={{ color: colors.textMuted }}>
            {recording.finishedAt ? "Ready to review" : recording.awakeSince ? "Awake · timer paused" : "Recording estimated sleep"}
            {" · "}{recording.awakenings.length} completed {recording.awakenings.length === 1 ? "awakening" : "awakenings"}
          </Text>
          {discard ? <>
            <Text style={{ color: colors.text }}>Discard this unsaved recording?</Text>
            <View style={styles.choices}>
              <Action label="Discard recording" danger disabled={busy} onPress={() => {
                void persist(null).then((saved) => { if (saved) setDiscard(false); });
              }} />
              <Action label="Keep recording" disabled={busy} onPress={() => setDiscard(false)} />
            </View>
          </> : <View style={styles.choices}>
            {recording.finishedAt
              ? <Action label="Review sleep" primary disabled={busy} onPress={() => setReview(true)} />
              : <>
                <Action label={recording.awakeSince ? "Back to sleep" : "Woke up"} primary disabled={busy}
                  onPress={() => record(recording.awakeSince ? "resume" : "wake")} />
                <Action label="Finish sleep" disabled={busy} onPress={() => record("finish")} />
              </>}
            <Action label="Discard" disabled={busy} onPress={() => setDiscard(true)} />
          </View>}
        </>}
      {error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text> : null}
      {reviewEntry && <SleepEditor log={null} recording={reviewEntry} cutoff={cutoff} onClose={() => setReview(false)} onDone={(message, change, editedExisting) => {
        setReview(false);
        onSaved(message, change);
        if (!editedExisting) void persist(null);
      }} />}
    </View>
  );
}

function SleepEditor({ log: originalLog, recording: originalRecording, cutoff, onClose, onDone }: {
  log: SleepLog | null; recording?: SleepEntry; cutoff: number; onClose: () => void;
  onDone: (message: string, change: SleepLogChange, editedExisting: boolean) => void;
}) {
  const { colors } = useTheme();
  const [log, setLog] = useState(originalLog);
  const recording = log ? undefined : originalRecording;
  const [draft, setDraft] = useState(() => makeDraft(log ?? recording ?? null));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const operation = useRef(false);
  const nextId = useRef(Math.max(draft.awakenings.length, draft.naps.length));
  const nightCutoff = (log ?? recording)?.night_cutoff_minutes ?? cutoff;
  const derivedDay = sleepNightFromLocalTime(draft.onset || draft.bedtime, nightCutoff);
  const night = derivedDay ?? draft.day;
  const checkDate = isSleepDate(night) && night !== log?.log_date;
  const matchingLogs = useSleepLogs(supabase, 1, 1, night, checkDate);
  const existingLog = matchingLogs.rows[0];
  const dateBlocked = matchingLogs.loading || Boolean(matchingLogs.error || existingLog);

  function editExisting(row: SleepLog) {
    const next = makeDraft(row);
    setLog(row);
    setDraft(next);
    setConfirmDelete(false);
    setError("");
    nextId.current = Math.max(next.awakenings.length, next.naps.length);
  }

  function change(fields: Partial<SleepDraft>) {
    setDraft((current) => ({ ...current, ...fields }));
    setError("");
  }
  function changeAwakening(id: number, fields: Partial<AwakeningDraft>) {
    change({ awakenings: draft.awakenings.map((item) => item.id === id ? { ...item, ...fields } : item) });
  }
  function changeNap(id: number, fields: Partial<NapDraft>) {
    change({ naps: draft.naps.map((item) => item.id === id ? { ...item, ...fields } : item) });
  }
  let entry: SleepEntry | null = null;
  let validation = "";
  try {
    entry = prepareEntry(draft, nightCutoff, log ?? recording);
    validation = validateSleep(entry) ?? "";
  } catch (problem) {
    validation = problem instanceof Error ? problem.message : "Check the sleep times.";
  }

  async function submit(remove = false) {
    if (operation.current) return;
    if (!remove && dateBlocked) return;
    if (!remove && (!entry || validation)) { setError(validation); return; }
    if (remove && !log) return;
    operation.current = true;
    setBusy(true);
    setError("");
    try {
      if (remove && log) {
        const { data, error: problem } = await supabase.from("sleep_logs").delete().eq("id", log.id).select("id").single();
        if (problem || !data) throw problem ?? new Error("Sleep log not found.");
      } else {
        const { error: problem } = await supabase.rpc("save_sleep_log", { entry });
        if (problem) throw problem;
      }
      onDone(
        remove ? "Sleep log deleted" : "Sleep logged",
        remove ? { removed: log?.log_date } : { removed: log?.log_date, added: entry?.log_date },
        Boolean(log),
      );
    } catch (problem) {
      const code = (problem as { code?: string } | null)?.code;
      if (code === "23505") matchingLogs.refresh();
      setError(code === "23505" ? "A sleep log already exists for this date. Open it from Sleep History to edit it."
        : remove ? "Could not delete the sleep log." : "Could not save the sleep log. Your entries are still here.");
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal visible animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
            <KeyboardFormScrollView contentContainerStyle={styles.screen}>
              <View style={styles.row}>
                <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
                  {recording ? "Review sleep" : log ? "Edit sleep" : "Add sleep entry"}
                </Text>
                <Action label="Close" onPress={onClose} disabled={busy} />
              </View>
              <Text style={{ color: colors.textMuted }}>Times use {draft.zone}. Sleep that starts before {cutoffClock(nightCutoff)} belongs to the previous night.</Text>
              <DateTimeField label="Night of" value={night} onChange={(day) => change({ day })} disabled={busy || Boolean(derivedDay)} />
              {matchingLogs.loading && <Text accessibilityLiveRegion="polite" style={{ color: colors.textMuted }}>Checking log date…</Text>}
              {matchingLogs.error ? (
                <View style={styles.row}>
                  <Text accessibilityRole="alert" style={{ color: colors.danger, flexShrink: 1 }}>Could not check this date.</Text>
                  <Action label="Retry" disabled={busy} onPress={matchingLogs.refresh} />
                </View>
              ) : null}
              {existingLog && (
                <View style={[styles.card, { backgroundColor: colors.surface }]}>
                  <Text accessibilityLiveRegion="polite" style={{ color: colors.textMuted }}>Sleep is already logged for this date.</Text>
                  <Action label="Edit existing log" primary disabled={busy} onPress={() => editExisting(existingLog)} />
                </View>
              )}
              <DateTimeField includeTime clearable defaultDate={draft.day} label="Bedtime (optional)" value={draft.bedtime} onChange={(bedtime) => change({ bedtime })} disabled={busy} />
              <DateTimeField includeTime clearable defaultDate={draft.bedtime.slice(0, 10) || draft.day} label="Fell asleep" value={draft.onset} onChange={(onset) => change({ onset })} disabled={busy} />
              <Toggle label="Sleep onset is approximate" value={draft.approximate} onChange={(approximate) => change({ approximate })} disabled={busy} />
              <DateTimeField includeTime clearable defaultDate={isSleepDate(night) ? shiftSleepDate(night, 1) : undefined}
                label="Final wake-up" value={draft.wake} onChange={(wake) => change({ wake })} disabled={busy} />

              <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>Awakenings</Text>
              <Choices value={draft.tracking} choices={[["complete", "Complete"], ["partial", "Partial"], ["unknown", "Unknown"]]}
                onChange={(tracking) => change({ tracking })} disabled={busy} />
              {draft.awakenings.map((item, index) => (
                <View key={item.id} style={[styles.card, { backgroundColor: colors.surface }]}>
                  <View style={styles.row}>
                    <Text style={[styles.heading, { color: colors.text }]}>Awakening {index + 1}</Text>
                    <Action label="Remove" disabled={busy} onPress={() => change({ awakenings: draft.awakenings.filter((a) => a.id !== item.id) })} />
                  </View>
                  <DateTimeField includeTime clearable defaultDate={draft.onset.slice(0, 10) || draft.day} label="Woke up at (blank if unknown)" value={item.woke} disabled={busy} onChange={(woke) => changeAwakening(item.id, { woke })} />
                  <Toggle label="Wake time is approximate" value={item.wokeApproximate} disabled={busy} onChange={(wokeApproximate) => changeAwakening(item.id, { wokeApproximate })} />
                  <Text style={{ color: colors.text, fontWeight: "700" }}>Fell back asleep</Text>
                  <Choices value={item.resume} choices={[["timed", "Enter time"], ["immediate", "Immediately"], ["unknown", "Unknown"]]}
                    onChange={(resume) => changeAwakening(item.id, { resume, deduct: resume === "timed" })} disabled={busy} />
                  {item.resume === "timed" && <>
                    <DateTimeField includeTime defaultDate={item.woke.slice(0, 10) || draft.day} label="Fell back asleep at" value={item.resumed} disabled={busy} onChange={(resumed) => changeAwakening(item.id, { resumed })} />
                    <Toggle label="Return time is approximate" value={item.resumedApproximate} disabled={busy} onChange={(resumedApproximate) => changeAwakening(item.id, { resumedApproximate })} />
                  </>}
                  {item.resume !== "immediate" && <Toggle label="Deduct time from sleep" value={item.deduct} disabled={busy} onChange={(deduct) => changeAwakening(item.id, { deduct })} />}
                </View>
              ))}
              <Action label="Add awakening" disabled={busy} onPress={() => change({
                awakenings: [...draft.awakenings, { id: nextId.current++, woke: "", wokeApproximate: false, resumed: "", resumedApproximate: false, resume: "timed", deduct: true }],
              })} />

              <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>Naps</Text>
              {draft.naps.map((nap, index) => (
                <View key={nap.id} style={[styles.card, { backgroundColor: colors.surface }]}>
                  <View style={styles.row}>
                    <Text style={[styles.heading, { color: colors.text }]}>Nap {index + 1}</Text>
                    <Action label="Remove" disabled={busy} onPress={() => change({ naps: draft.naps.filter((n) => n.id !== nap.id) })} />
                  </View>
                  <DateTimeField includeTime defaultDate={draft.day} label="Nap started" value={nap.start} disabled={busy} onChange={(start) => changeNap(nap.id, { start })} />
                  <DateTimeField includeTime defaultDate={nap.start.slice(0, 10) || draft.day} label="Nap ended" value={nap.end} disabled={busy} onChange={(end) => changeNap(nap.id, { end })} />
                </View>
              ))}
              <Action label="Add nap" disabled={busy} onPress={() => change({ naps: [...draft.naps, { id: nextId.current++, start: "", end: "" }] })} />
              <Field label="Recorded total in minutes (optional, including naps)" value={draft.recorded}
                onChange={(recorded) => change({ recorded })} disabled={busy} placeholder="Use calculated total" numeric />
              <Field label="Notes (optional)" value={draft.notes} disabled={busy} onChange={(notes) => change({ notes })} placeholder="" multiline />
              {entry && !validation && <View style={[styles.card, { backgroundColor: colors.surface }]}><SleepSummary entry={entry} /></View>}
              {error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text> : null}
              {confirmDelete ? (
                <>
                  <Text style={{ color: colors.text }}>Delete this log, its awakenings, and its naps?</Text>
                  <View style={styles.row}>
                    <Action label={busy ? "Deleting…" : "Delete log"} disabled={busy} danger onPress={() => void submit(true)} />
                    <Action label="Cancel" disabled={busy} onPress={() => setConfirmDelete(false)} />
                  </View>
                </>
              ) : (
                <>
                  <Action label={busy ? "Saving…" : "Save sleep"} disabled={busy || dateBlocked} primary onPress={() => void submit()} />
                  {log && <Action label="Delete log" disabled={busy} danger onPress={() => { setError(""); setConfirmDelete(true); }} />}
                </>
              )}
            </KeyboardFormScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function SleepSummary({ entry }: { entry: SleepEntry }) {
  const { colors } = useTheme();
  const summary = summarizeSleep(entry);
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: colors.text, fontWeight: "800" }}>{summary.totalLabel} · {formatMinutes(summary.total)}</Text>
      <Text style={{ color: colors.textMuted }}>Awakenings · {summary.awakenings}</Text>
      <Text style={{ color: colors.textMuted }}>Overnight · {formatMinutes(summary.overnight)} · Naps · {formatMinutes(summary.naps)}</Text>
      <Text style={{ color: colors.textMuted }}>Deducted awake time · {formatMinutes(summary.awake)}</Text>
    </View>
  );
}

function Field({ label, value, onChange, disabled, placeholder, numeric, multiline }: {
  label: string; value: string; onChange: (value: string) => void; disabled: boolean;
  placeholder?: string; numeric?: boolean; multiline?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: colors.text, fontWeight: "700" }}>{label}</Text>
      <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={!disabled}
        autoCorrect={false} autoCapitalize={multiline ? "sentences" : "none"} multiline={multiline}
        keyboardType={numeric ? "number-pad" : "default"} placeholder={placeholder} placeholderTextColor={colors.textMuted}
        style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceAlt, borderColor: colors.border }]} />
    </View>
  );
}

function Toggle({ label, value, onChange, disabled }: {
  label: string; value: boolean; onChange: (value: boolean) => void; disabled: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <Text style={{ flex: 1, color: colors.text }}>{label}</Text>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: colors.primary }} />
    </View>
  );
}

function Choices<T extends string>({ choices, value, onChange, disabled }: {
  choices: readonly (readonly [T, string])[]; value: T; onChange: (value: T) => void; disabled: boolean;
}) {
  return (
    <View style={styles.choices}>
      {choices.map(([key, label]) => <Action key={key} label={label} selected={key === value}
        primary={key === value} disabled={disabled} onPress={() => onChange(key)} />)}
    </View>
  );
}

function Action({ label, onPress, primary, danger, disabled, selected }: {
  label: string; onPress: () => void; primary?: boolean; danger?: boolean; disabled?: boolean; selected?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled, selected }} disabled={disabled} onPress={onPress}
      style={[styles.button, { backgroundColor: danger ? colors.danger : primary ? colors.primaryFill : colors.surfaceAlt, opacity: disabled ? 0.6 : 1 }]}>
      <Text style={{ color: primary || danger ? colors.textInverse : colors.text, fontWeight: "800" }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16, paddingBottom: 20, gap: 14 },
  title: { fontSize: 28, fontWeight: "900" },
  heading: { fontSize: 18, fontWeight: "800" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 },
  choices: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  card: { padding: 16, borderRadius: 16, gap: 10 },
  input: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1, fontSize: 16 },
  button: { minHeight: 44, justifyContent: "center", alignItems: "center", paddingHorizontal: 14, borderRadius: 12 },
});
