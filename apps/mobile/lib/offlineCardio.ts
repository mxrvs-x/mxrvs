import { mobileAssistantEndpoint } from "@/lib/assistantEndpoint";
import { requestSessionCalories } from "@/lib/sessionEnergy";
import { supabase } from "@/lib/supabase";
import { getOfflineUserId } from "@/lib/offlineUser";
import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";

const OFFLINE_CARDIO_KEY = "offline_cardio_sessions";
const CACHED_CARDIO_KEY = "cached_cardio_sessions";
const OFFLINE_CARDIO_USER_ID_KEY = "offline_cardio_user_id";
const OFFLINE_CARDIO_WEIGHT_KG_KEY = "offline_cardio_weight_kg";

type SyncResult = { synced: number; remaining: number };

let syncPromise: Promise<SyncResult> | null = null;

export type OfflineCardioSession = {
  temp_id: string;
  user_id: string;
  session_date: string;
  cardio_type: "walking" | "running";
  cardio_source: "outdoor" | "treadmill" | "manual";
  distance_km: number;
  duration_seconds: number;
  steps: number;
  calories_burned: number | null;
  avg_heart_rate: number | null;
  notes: string | null;
  route: any[] | null;
  is_mock: boolean;
  created_at: string;
};

export type CachedCardioSession = Omit<OfflineCardioSession, "temp_id"> & {
  id: string;
};

export function estimateCardioSubmission(session: Pick<OfflineCardioSession,
  "user_id" | "session_date" | "cardio_type" | "duration_seconds" | "distance_km">) {
  return requestSessionCalories(supabase, mobileAssistantEndpoint(), session.user_id, {
    kind: session.cardio_type, date: session.session_date, durationSeconds: session.duration_seconds, distanceKm: session.distance_km,
  });
}

export async function isOnline() {
  const state = await NetInfo.fetch();
  return Boolean(state.isConnected && state.isInternetReachable !== false);
}

async function getAllOfflineCardioSessions() {
  const raw = await AsyncStorage.getItem(OFFLINE_CARDIO_KEY);
  return raw ? (JSON.parse(raw) as OfflineCardioSession[]) : [];
}

export async function getOfflineCardioSessions() {
  const userId = (await getOfflineUserId()) ?? (await getOfflineCardioUserId());
  if (!userId) return [];
  return (await getAllOfflineCardioSessions()).filter(
    (session) => session.user_id === userId,
  );
}

export async function getCachedCardioSessions() {
  const raw = await AsyncStorage.getItem(CACHED_CARDIO_KEY);
  return raw ? (JSON.parse(raw) as CachedCardioSession[]) : [];
}

export async function cacheCardioSessions(sessions: CachedCardioSession[]) {
  await AsyncStorage.setItem(CACHED_CARDIO_KEY, JSON.stringify(sessions));
}

export function mapOfflineCardioSession(session: OfflineCardioSession) {
  return {
    ...session,
    id: session.temp_id,
    offline: true,
  };
}

function isSamePendingCardioSession(
  a: OfflineCardioSession,
  b: OfflineCardioSession,
) {
  return (
    a.temp_id === b.temp_id ||
    (a.user_id === b.user_id &&
      a.session_date === b.session_date &&
      a.created_at === b.created_at &&
      a.cardio_type === b.cardio_type &&
      a.cardio_source === b.cardio_source &&
      a.distance_km === b.distance_km &&
      a.duration_seconds === b.duration_seconds &&
      a.steps === b.steps &&
      a.calories_burned === b.calories_burned &&
      (a.notes ?? null) === (b.notes ?? null))
  );
}

export async function saveOfflineCardioSession(session: OfflineCardioSession) {
  const existing = await getAllOfflineCardioSessions();
  const updated = [
    session,
    ...existing.filter((item) => !isSamePendingCardioSession(item, session)),
  ];

  await AsyncStorage.setItem(OFFLINE_CARDIO_KEY, JSON.stringify(updated));
}

type CardioSessionIdentity = {
  id?: string;
  temp_id?: string;
  session_date: string;
  created_at?: string | null;
};

function cardioSessionKey(session: CardioSessionIdentity) {
  return session.created_at || session.id || session.temp_id;
}

export function mergeCardioSessions<T extends CardioSessionIdentity>(
  offlineSessions: T[],
  storedSessions: T[],
) {
  const offlineKeys = new Set(
    offlineSessions.map(cardioSessionKey).filter(Boolean),
  );

  return [
    ...offlineSessions,
    ...storedSessions.filter((session) => {
      const key = cardioSessionKey(session);
      return !key || !offlineKeys.has(key);
    }),
  ].sort((a, b) => {
    const dateOrder = b.session_date.localeCompare(a.session_date);
    if (dateOrder !== 0) return dateOrder;
    return (b.created_at || "").localeCompare(a.created_at || "");
  });
}

export async function cacheOfflineCardioUserId(userId: string) {
  await AsyncStorage.setItem(OFFLINE_CARDIO_USER_ID_KEY, userId);
}

export async function getOfflineCardioUserId() {
  return AsyncStorage.getItem(OFFLINE_CARDIO_USER_ID_KEY);
}

export async function cacheOfflineBodyWeightKg(weightKg: number | null) {
  const safeWeight = Number(weightKg);

  if (!Number.isFinite(safeWeight) || safeWeight <= 0) return;

  await AsyncStorage.setItem(OFFLINE_CARDIO_WEIGHT_KG_KEY, String(safeWeight));
}

export async function getOfflineBodyWeightKg() {
  const raw = await AsyncStorage.getItem(OFFLINE_CARDIO_WEIGHT_KG_KEY);
  const weight = Number(raw);

  return Number.isFinite(weight) && weight > 0 ? weight : null;
}

export async function resolveCardioUserId() {
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user?.id) {
      await cacheOfflineCardioUserId(user.id);
      return user.id;
    }
  } catch (error) {
    console.log("Resolve cardio user error:", error);
  }

  return getOfflineCardioUserId();
}

export async function removeOfflineCardioSession(tempId: string) {
  const existing = await getAllOfflineCardioSessions();
  const updated = existing.filter((s) => s.temp_id !== tempId);

  await AsyncStorage.setItem(OFFLINE_CARDIO_KEY, JSON.stringify(updated));
}

async function runOfflineCardioSync(): Promise<SyncResult> {
  const online = await isOnline();
  if (!online) {
    return { synced: 0, remaining: (await getOfflineCardioSessions()).length };
  }

  const sessions = await getOfflineCardioSessions();
  if (sessions.length === 0) return { synced: 0, remaining: 0 };

  let synced = 0;

  for (const session of sessions) {
    const { temp_id, ...payload } = session;

    const { data: existing, error: existingError } = await supabase
      .from("cardio_sessions")
      .select("id")
      .eq("user_id", session.user_id)
      .eq("created_at", session.created_at)
      .limit(1);

    if (!existingError && existing && existing.length > 0) {
      await removeOfflineCardioSession(temp_id);
      continue;
    }

    const calories = payload.calories_burned ?? await estimateCardioSubmission(payload);
    const { error } = await supabase.from("cardio_sessions").insert({ ...payload, calories_burned: calories });

    if (!error) {
      await removeOfflineCardioSession(temp_id);
      synced++;
    } else {
      console.log("Offline cardio sync error:", error);
    }
  }

  const remaining = await getOfflineCardioSessions();

  return {
    synced,
    remaining: remaining.length,
  };
}

export async function syncOfflineCardioSessions() {
  if (syncPromise) return syncPromise;

  syncPromise = runOfflineCardioSync().finally(() => {
    syncPromise = null;
  });

  return syncPromise;
}
