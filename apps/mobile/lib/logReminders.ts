import { getCachedCreatineLogs, getOfflineCreatineLogs } from "@/lib/creatine";
import { toLocalDateKey } from "@/lib/dates";
import { getCachedBodyWeightLogs, getOfflineBodyWeightLogs } from "@/lib/offlineWeight";
import { shiftSleepDate, sleepNightDate } from "@/lib/sleep";
import type { SleepRecording } from "@/lib/sleepRecording";
import { loadSleepRecording } from "@/lib/sleepRecordingStorage";
import { supabase } from "@/lib/supabase";
import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import {
  AndroidImportance,
  SchedulableTriggerInputTypes,
  cancelScheduledNotificationAsync,
  dismissNotificationAsync,
  getAllScheduledNotificationsAsync,
  getPermissionsAsync,
  getPresentedNotificationsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
  type NotificationRequest,
  type NotificationRequestInput,
} from "expo-notifications";
import { Platform } from "react-native";

const rules = {
  sleep: {
    title: "Sleep check-in", body: "Log last night's sleep when you're up.",
    screen: "sleep", hours: [9, 21], table: "sleep_logs", dateColumn: "log_date",
  },
  weight: {
    title: "Weight check-in", body: "Log your weight for today.",
    screen: "profile", hours: [7, 20], table: "body_weight_logs", dateColumn: "date",
    pending: getOfflineBodyWeightLogs, cached: getCachedBodyWeightLogs,
  },
  creatine: {
    title: "Creatine check-in", body: "Mark your creatine intake for today.",
    screen: "creatine", hours: [9, 21], table: "creatine_logs", dateColumn: "date",
    pending: getOfflineCreatineLogs, cached: getCachedCreatineLogs,
  },
  macros: {
    title: "Macros check-in", body: "Log your calories, protein, carbs, and fat.",
    screen: "macros", hours: [21], table: "daily_macro_logs", dateColumn: "log_date",
  },
} as const;

type Reminder = keyof typeof rules;
const reminders = Object.keys(rules) as Reminder[];
const channelId = (kind: Reminder) => `${kind}-reminders`;
const reminderType = (kind: Reminder) => `${kind}-reminder`;
const statusKey = (userId: string, kind: Reminder) =>
  `log-reminder-dates:${userId}:${kind === "sleep" ? "sleep-night" : kind}`;
const reminderLogDate = (kind: Reminder, day: Date) => {
  const date = toLocalDateKey(day);
  return kind === "sleep" ? shiftSleepDate(date, -1) : date;
};
const OWNER_KEY = "log-reminder-owner";
const REMINDER_DAYS = 7;

let activeUserId: string | null | undefined;
let channelsReady = false;
let queue = Promise.resolve();

export function configureLogReminders() {
  setNotificationHandler({
    handleNotification: async ({ request }) => {
      const show = ownedKind(request) !== "sleep" || await shouldShowSleepReminder(request);
      return { shouldPlaySound: show, shouldSetBadge: false, shouldShowBanner: show, shouldShowList: show };
    },
  });
}

async function shouldShowSleepReminder(request: NotificationRequest) {
  const { userId, logDate, sleepNight } = request.content.data ?? {};
  if (sleepNight !== true || typeof userId !== "string" || typeof logDate !== "string") return false;
  if (activeUserId !== undefined && activeUserId !== userId) return false;
  if (logDate !== reminderLogDate("sleep", new Date())) return false;
  try {
    const raw = await loadSleepRecording(userId);
    const recording = raw ? JSON.parse(raw) as SleepRecording : null;
    return !(recording && !recording.finishedAt &&
      sleepNightDate(recording.startedAt, recording.zone, recording.cutoffMinutes) === logDate);
  } catch {
    return true;
  }
}

function enqueue(work: () => Promise<void>) {
  queue = queue.then(work).catch((error) => {
    console.warn("Log reminder update failed:", error);
  });
  return queue;
}

export function setLogReminderUser(userId: string | null) {
  if (userId === activeUserId) return queue;
  activeUserId = userId;
  return enqueue(async () => {
    if (userId) await AsyncStorage.setItem(OWNER_KEY, userId);
    else await AsyncStorage.removeItem(OWNER_KEY);
    await reconcile(reminders, true);
  });
}

export function getLastLogReminderUser() {
  return AsyncStorage.getItem(OWNER_KEY);
}

export function refreshLogReminders(kind?: Reminder) {
  return enqueue(() => reconcile(kind ? [kind] : reminders, true));
}

export function recordReminderLogChange(
  userId: string,
  kind: Reminder,
  change: { added?: string; removed?: string },
) {
  return enqueue(async () => {
    const key = statusKey(userId, kind);
    const dates = await readDates(key);
    if (change.removed) dates.delete(change.removed);
    if (change.added) dates.add(change.added);
    await storeDates(key, dates);
    if (activeUserId === userId) await reconcile([kind], false);
  });
}

async function prepareChannels() {
  if (Platform.OS !== "android" || channelsReady) return;
  for (const kind of reminders) {
    await setNotificationChannelAsync(channelId(kind), {
      name: `${kind[0].toUpperCase()}${kind.slice(1)} reminders`,
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
    });
  }
  channelsReady = true;
}

async function readDates(key: string): Promise<Set<string>> {
  const json = await AsyncStorage.getItem(key);
  return new Set(json ? JSON.parse(json) as string[] : []);
}

function storeDates(key: string, dates: Set<string>) {
  const oldest = new Date();
  oldest.setDate(oldest.getDate() - REMINDER_DAYS);
  const cutoff = toLocalDateKey(oldest);
  return AsyncStorage.setItem(key, JSON.stringify([...dates].filter((date) => date >= cutoff)));
}

async function getLoggedDates(
  userId: string, kind: Reminder, from: string, to: string, online: boolean,
) {
  const rule = rules[kind];
  const key = statusKey(userId, kind);
  // Read pending writes first so a sync completing during the server query cannot hide a log.
  const pending = "pending" in rule ? await rule.pending() : [];
  let dates = await readDates(key);
  let loaded = false;
  if (online) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const { data, error } = await supabase.from(rule.table)
        .select(rule.dateColumn).eq("user_id", userId)
        .gte(rule.dateColumn, from).lte(rule.dateColumn, to)
        .abortSignal(controller.signal);
      if (!error && data) {
        dates = new Set([
          ...[...dates].filter((date) => date < from || date > to),
          ...data.map((row) => "date" in row ? row.date : row.log_date),
        ]);
        await storeDates(key, dates);
        loaded = true;
      }
    } catch {
      // A connection can drop during the query. Keep the local dates.
    } finally {
      clearTimeout(timeout);
    }
  }

  if ("pending" in rule) {
    for (const log of pending) if (log.user_id === userId) dates.add(log.date);
    if (!loaded) {
      for (const log of await rule.cached()) if (log.user_id === userId) dates.add(log.date);
    }
  }
  return dates;
}

function ownedKind(request: NotificationRequest) {
  return reminders.find((kind) => {
    const rule = rules[kind];
    const { title, data } = request.content;
    return data?.reminderType === reminderType(kind) ||
      (title === rule.title && data?.screen === rule.screen);
  });
}

function makeRequest(userId: string, kind: Reminder, date: Date, logDate: string) {
  const rule = rules[kind];
  return {
    identifier: `mxrvs:${userId}:${kind}:${date.getTime()}`,
    content: {
      title: rule.title, body: rule.body, sound: true,
      data: { screen: rule.screen, reminderType: reminderType(kind), logDate, userId, sleepNight: kind === "sleep" },
    },
    trigger: { type: SchedulableTriggerInputTypes.DATE, date, channelId: channelId(kind) },
  } satisfies NotificationRequestInput;
}

async function reconcile(kinds: Reminder[], checkRemote: boolean) {
  const userId = activeUserId;
  if (userId === undefined) return;
  if (userId) {
    await prepareChannels();
    if (!(await getPermissionsAsync()).granted) return;
  }

  const desired = new Map<string, ReturnType<typeof makeRequest>>();
  const loggedDates = new Map<Reminder, Set<string>>();
  if (userId) {
    const now = new Date();
    const days = Array.from({ length: REMINDER_DAYS }, (_, offset) => {
      const day = new Date(now);
      day.setDate(day.getDate() + offset);
      day.setHours(0, 0, 0, 0);
      return day;
    });
    const network = checkRemote ? await NetInfo.fetch().catch(() => null) : null;
    const online = Boolean(network?.isConnected && network.isInternetReachable !== false);
    await Promise.all(kinds.map(async (kind) => {
      const dates = await getLoggedDates(userId, kind, reminderLogDate(kind, days[0]),
        reminderLogDate(kind, days[days.length - 1]), online);
      loggedDates.set(kind, dates);
      for (const day of days) {
        const logDate = reminderLogDate(kind, day);
        if (dates.has(logDate)) continue;
        for (const hour of rules[kind].hours) {
          const date = new Date(day);
          date.setHours(hour);
          const request = makeRequest(userId, kind, date, logDate);
          desired.set(request.identifier, request);
        }
      }
    }));
  }

  const scheduled = await getAllScheduledNotificationsAsync();
  if (activeUserId !== userId) return;
  for (const request of scheduled) {
    const kind = ownedKind(request);
    if (!kind || (userId && !kinds.includes(kind))) continue;
    const replacement = desired.get(request.identifier);
    if (replacement && replacement.content.data.logDate === request.content.data?.logDate &&
      (kind !== "sleep" || request.content.data?.sleepNight === true)) {
      desired.delete(request.identifier);
    } else {
      await cancelScheduledNotificationAsync(request.identifier);
    }
  }
  for (const request of desired.values()) {
    if (activeUserId !== userId) return;
    // Keep a pending alarm if Android delayed delivery, but never schedule a missed slot.
    if (request.trigger.date.getTime() <= Date.now()) continue;
    await scheduleNotificationAsync(request);
  }

  for (const { date, request } of await getPresentedNotificationsAsync()) {
    if (activeUserId !== userId) return;
    const kind = ownedKind(request);
    if (!kind || (userId && !kinds.includes(kind))) continue;
    const data = request.content.data;
    const logDate = typeof data?.logDate === "string" ? data.logDate : reminderLogDate(kind, new Date(date));
    if (!userId || (data?.userId && data.userId !== userId) || loggedDates.get(kind)?.has(logDate) ||
      (kind === "sleep" && (data?.sleepNight !== true || logDate < reminderLogDate(kind, new Date())))) {
      await dismissNotificationAsync(request.identifier);
    }
  }
}
