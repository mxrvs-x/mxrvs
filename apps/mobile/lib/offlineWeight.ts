import { cacheOfflineBodyWeightKg, isOnline } from "@/lib/offlineCardio";
import {
  cacheOfflineUser,
  getOfflineUserEmail,
  getOfflineUserId,
  resolveOfflineUserId,
} from "@/lib/offlineUser";
import { supabase } from "@/lib/supabase";
import { sameWeighInContext, weighInValues, WEIGH_IN_COLUMNS, type WeighInContext } from "@/lib/weighIn";
import AsyncStorage from "@react-native-async-storage/async-storage";

const OFFLINE_WEIGHT_KEY = "offline_body_weight_logs";
const CACHED_WEIGHT_LOGS_KEY = "cached_body_weight_logs";
const CACHED_BODY_STATS_KEY = "cached_body_stats";
const CACHED_WEIGHT_LOG_KEY = "cached_latest_body_weight_log";

type SyncResult = { synced: number; remaining: number };

let syncPromise: Promise<SyncResult> | null = null;
let pendingWrite = Promise.resolve();

export type BodyStatsCache = {
  id: string;
  user_id: string;
  height_cm: number | null;
  created_at?: string;
  updated_at?: string | null;
};

export type OfflineBodyWeightLog = WeighInContext & {
  temp_id: string;
  user_id: string;
  date: string;
  logged_at: string;
  weight_kg: number;
  body_fat_percent: number | null;
  created_at: string;
  target_id?: string;
};

export type BodyWeightLogRecord = OfflineBodyWeightLog & {
  id: string;
  offline?: boolean;
};

async function getAllOfflineBodyWeightLogs() {
  const raw = await AsyncStorage.getItem(OFFLINE_WEIGHT_KEY);
  return raw ? (JSON.parse(raw) as OfflineBodyWeightLog[]) : [];
}

export async function getOfflineBodyWeightLogs() {
  const userId = await getOfflineUserId();
  if (!userId) return [];
  return (await getAllOfflineBodyWeightLogs()).filter(
    (log) => log.user_id === userId,
  );
}

export async function getCachedBodyWeightLogs() {
  const raw = await AsyncStorage.getItem(CACHED_WEIGHT_LOGS_KEY);
  return raw ? (JSON.parse(raw) as BodyWeightLogRecord[]) : [];
}

export async function cacheBodyWeightLogs(logs: BodyWeightLogRecord[]) {
  await AsyncStorage.setItem(CACHED_WEIGHT_LOGS_KEY, JSON.stringify(logs));
}

async function setOfflineBodyWeightLogs(logs: OfflineBodyWeightLog[]) {
  await AsyncStorage.setItem(OFFLINE_WEIGHT_KEY, JSON.stringify(logs));
}

function updatePendingLogs(change: (logs: OfflineBodyWeightLog[]) => OfflineBodyWeightLog[]) {
  const write = pendingWrite.then(async () => setOfflineBodyWeightLogs(change(await getAllOfflineBodyWeightLogs())));
  pendingWrite = write.catch(() => {});
  return write;
}

export async function saveOfflineBodyWeightLog(log: OfflineBodyWeightLog) {
  await updatePendingLogs((existing) => [
    log,
    ...existing.filter((item) => item.user_id !== log.user_id || item.date !== log.date),
  ]);
}

async function completePendingWeight(synced: OfflineBodyWeightLog, remoteId: string) {
  await updatePendingLogs((existing) => existing.flatMap((log) => {
    if (log.user_id !== synced.user_id || log.temp_id !== synced.temp_id) return [log];
    if (log.weight_kg === synced.weight_kg && log.body_fat_percent === synced.body_fat_percent &&
        sameWeighInContext(log, synced)) return [];
    // An edit saved while the upload was running still needs to reach the same row.
    return [{ ...log, target_id: remoteId }];
  }));
}

export async function cacheBodyStats(stats: BodyStatsCache | null) {
  if (!stats) return;
  await AsyncStorage.setItem(CACHED_BODY_STATS_KEY, JSON.stringify(stats));
}

export async function getCachedBodyStats() {
  const raw = await AsyncStorage.getItem(CACHED_BODY_STATS_KEY);
  return raw ? (JSON.parse(raw) as BodyStatsCache) : null;
}

export async function cacheLatestBodyWeightLog(log: BodyWeightLogRecord | null) {
  if (!log) return;
  await cacheBodyWeightForWidget(log);
}

/**
 * Keep exactly one weight record for native/widget calorie estimates. A newly
 * logged weight replaces the previous record; it is not expired by local date.
 */
export async function cacheBodyWeightForWidget(log: { weight_kg: number }) {
  await AsyncStorage.setItem(CACHED_WEIGHT_LOG_KEY, JSON.stringify(log));
  await cacheOfflineBodyWeightKg(Number(log.weight_kg));
}

export async function getCachedLatestBodyWeightLog() {
  const raw = await AsyncStorage.getItem(CACHED_WEIGHT_LOG_KEY);
  return raw ? (JSON.parse(raw) as BodyWeightLogRecord) : null;
}

/**
 * Refresh the latest weight from Supabase when possible, while retaining the
 * cached value for offline launches and widget updates before auth is ready.
 */
export async function loadLatestBodyWeightLog() {
  const cached = await getCachedLatestBodyWeightLog();
  const online = await isOnline();
  if (!online) return cached;

  const userId = await resolveOfflineUserId();
  if (!userId) return cached;

  const { data, error } = await supabase
    .from("body_weight_logs")
    .select(WEIGHT_COLUMNS)
    .eq("user_id", userId)
    .order("logged_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.log("Load latest body weight error:", error);
    return cached;
  }

  if (!data) return cached;

  const latest = data as BodyWeightLogRecord;
  const [visible] = mergeBodyWeightLogs(
    (await getOfflineBodyWeightLogs()).map(pendingRecord),
    [latest],
  );
  await cacheLatestBodyWeightLog(visible);
  return visible;
}

function pendingRecord(log: OfflineBodyWeightLog): BodyWeightLogRecord {
  return { ...log, id: log.target_id ?? log.temp_id, offline: true };
}

const WEIGHT_COLUMNS = `id,user_id,date,logged_at,weight_kg,body_fat_percent,created_at,${WEIGH_IN_COLUMNS}`;
type WeightValues = Pick<OfflineBodyWeightLog, "weight_kg" | "body_fat_percent"> & WeighInContext;

async function findRemoteWeightLog(userId: string, date: string) {
  const { data, error } = await supabase.from("body_weight_logs")
    .select(WEIGHT_COLUMNS).eq("user_id", userId).eq("date", date)
    .order("logged_at", { ascending: false }).order("created_at", { ascending: false, nullsFirst: false })
    .order("id", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data as BodyWeightLogRecord | null;
}

export async function findDailyWeightLog(userId: string, date: string) {
  const pending = (await getOfflineBodyWeightLogs()).find((log) => log.user_id === userId && log.date === date);
  if (pending) return pendingRecord(pending);
  if (await isOnline()) return findRemoteWeightLog(userId, date);
  const cached = [await getCachedLatestBodyWeightLog(), ...await getCachedBodyWeightLogs()]
    .filter((log): log is BodyWeightLogRecord => log?.user_id === userId && log.date === date);
  return cached[0] ?? null;
}

export async function saveBodyWeightEntry(
  userId: string, log: Pick<OfflineBodyWeightLog, "date" | "logged_at"> & WeightValues, editing?: BodyWeightLogRecord,
) {
  const pending = (await getOfflineBodyWeightLogs()).find((row) => row.user_id === userId && row.date === log.date);
  const online = await isOnline();
  if (!editing) {
    const existing = pending ? pendingRecord(pending) : await findDailyWeightLog(userId, log.date);
    if (existing) return { existing };
  }

  const targetId = pending?.target_id ?? (editing?.offline
    ? online ? (await findRemoteWeightLog(userId, log.date))?.id : undefined
    : editing?.id);
  const values = { weight_kg: log.weight_kg, body_fat_percent: log.body_fat_percent, ...weighInValues(log) };
  if (online) {
    const table = supabase.from("body_weight_logs");
    const query = targetId ? table.update(values).eq("user_id", userId).eq("id", targetId)
      : table.insert({ date: log.date, logged_at: log.logged_at, ...values, user_id: userId });
    const { data, error } = await query.select(WEIGHT_COLUMNS).single();
    if (error?.code === "23505" && !targetId) {
      const existing = await findRemoteWeightLog(userId, log.date);
      if (existing) return { existing };
    }
    if (!error && data) {
      if (pending) await completePendingWeight(pending, data.id);
      const saved = data as BodyWeightLogRecord;
      const cached = await getCachedBodyWeightLogs();
      await cacheBodyWeightLogs([saved, ...cached.filter((row) => row.id !== saved.id)]);
      await cacheWeightIfLatest(saved);
      return { saved };
    }
    if (await isOnline()) throw error ?? new Error("Could not save this weight log.");
  }

  const queued: OfflineBodyWeightLog = {
    ...log, ...values, user_id: userId,
    temp_id: pending?.temp_id ?? `offline_weight_${log.date}_${Date.now()}`,
    created_at: pending?.created_at ?? new Date().toISOString(),
    target_id: targetId,
  };
  if (editing) {
    await saveOfflineBodyWeightLog(queued);
  } else {
    let collision: OfflineBodyWeightLog | undefined;
    await updatePendingLogs((logs) => {
      collision = logs.find((row) => row.user_id === userId && row.date === log.date);
      return collision ? logs : [queued, ...logs];
    });
    if (collision) return { existing: pendingRecord(collision) };
  }
  const saved = pendingRecord(queued);
  await cacheWeightIfLatest(saved);
  return { saved };
}

async function cacheWeightIfLatest(log: BodyWeightLogRecord) {
  const cached = await getCachedLatestBodyWeightLog();
  if (!cached || cached.user_id !== log.user_id || Date.parse(cached.logged_at) <= Date.parse(log.logged_at)) {
    await cacheLatestBodyWeightLog(log);
  }
}

function mergeBodyWeightLogs(
  offlineLogs: BodyWeightLogRecord[],
  storedLogs: BodyWeightLogRecord[],
) {
  const pendingDates = new Set(offlineLogs.map((log) => log.date));

  return [
    ...offlineLogs,
    ...storedLogs.filter((log) => !pendingDates.has(log.date)),
  ].sort((a, b) => b.logged_at.localeCompare(a.logged_at));
}

export async function loadBodyWeightLogs() {
  const online = await isOnline();

  if (online) {
    await syncOfflineBodyWeightLogs();
  }

  const offlineLogs = (await getOfflineBodyWeightLogs()).map(pendingRecord);
  const cachedLogs = await getCachedBodyWeightLogs();

  const userId = await resolveOfflineUserId();
  if (!userId) return [];
  const ownCachedLogs = cachedLogs.filter((log) => log.user_id === userId);
  if (!online) return mergeBodyWeightLogs(offlineLogs, ownCachedLogs);

  const { data, error } = await supabase
    .from("body_weight_logs")
    .select(WEIGHT_COLUMNS)
    .eq("user_id", userId)
    .order("logged_at", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) {
    console.log("Load body weight logs error:", error);
    return mergeBodyWeightLogs(offlineLogs, ownCachedLogs);
  }

  const onlineLogs = (data || []) as BodyWeightLogRecord[];
  await cacheBodyWeightLogs(onlineLogs);
  const merged = mergeBodyWeightLogs(offlineLogs, onlineLogs);

  if (merged[0]) {
    await cacheLatestBodyWeightLog(merged[0]);
  }

  return merged;
}

export async function loadOfflineProfileFallback() {
  const [email, stats, latestWeightLog] = await Promise.all([
    getOfflineUserEmail(),
    getCachedBodyStats(),
    getCachedLatestBodyWeightLog(),
  ]);

  return {
    email,
    stats,
    latestWeightLog,
  };
}

async function runOfflineBodyWeightSync(): Promise<SyncResult> {
  const online = await isOnline();
  if (!online) {
    return { synced: 0, remaining: (await getOfflineBodyWeightLogs()).length };
  }

  const logs = await getOfflineBodyWeightLogs();
  if (logs.length === 0) return { synced: 0, remaining: 0 };

  let synced = 0;

  for (const log of logs) {
    const { temp_id: _tempId, target_id, ...payload } = log;
    const context = weighInValues(log);
    let remoteId = target_id;

    if (!remoteId) {
      const { data: existing, error: existingError } = await supabase
        .from("body_weight_logs")
        .select("id")
        .eq("user_id", log.user_id)
        .eq("logged_at", log.logged_at)
        .limit(1);

      if (!existingError && existing && existing.length > 0) {
        remoteId = existing[0].id;
        if (Object.keys(context).length === 0) {
          await completePendingWeight(log, existing[0].id);
          synced++;
          continue;
        }
      }
    }

    const table = supabase.from("body_weight_logs");
    const query = remoteId ? table.update({ weight_kg: log.weight_kg, body_fat_percent: log.body_fat_percent, ...context })
      .eq("user_id", log.user_id).eq("id", remoteId) : table.insert({ ...payload, ...context });
    const { data, error } = await query.select(WEIGHT_COLUMNS).single();

    if (!error && data) {
      await completePendingWeight(log, data.id);
      await cacheWeightIfLatest(data as BodyWeightLogRecord);
      synced++;
    } else {
      console.log("Offline body weight sync error:", error);
    }
  }

  const remaining = await getOfflineBodyWeightLogs();

  return {
    synced,
    remaining: remaining.length,
  };
}

export async function syncOfflineBodyWeightLogs() {
  if (syncPromise) return syncPromise;

  syncPromise = runOfflineBodyWeightSync().finally(() => {
    syncPromise = null;
  });

  return syncPromise;
}

export async function cacheCurrentSessionUser() {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (session?.user) {
    await cacheOfflineUser(session.user);
  }
}
