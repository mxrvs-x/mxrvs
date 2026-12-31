import {
  archiveCurrentNativeAndroidActivity,
  getNativeAndroidArchivedActivities,
  hasOwnedNativeAndroidActivity,
  removeNativeAndroidArchivedActivity,
  type NativeArchivedActivity,
} from "@/lib/androidStepTracker";
import {
  getDailyActivityOwner,
  getDailyActivitySnapshot,
  refreshDailyActivity,
  type DailyActivity,
} from "@/lib/dailyActivity";
import { isOnline } from "@/lib/offlineCardio";
import { supabase } from "@/lib/supabase";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

const activityQueueKey = (owner: string) => `pending_overall_activity_v2:${owner}`;
type SyncResult = { synced: number; remaining: number };

const syncByOwner = new Map<string, Promise<SyncResult>>();
let queueUpdate = Promise.resolve();
let archiveTimer: ReturnType<typeof setTimeout> | null = null;

async function getJavaScriptQueue(owner: string) {
  const raw = await AsyncStorage.getItem(activityQueueKey(owner));
  return raw ? (JSON.parse(raw) as NativeArchivedActivity[]) : [];
}

function updateJavaScriptQueue(
  owner: string,
  change: (queue: NativeArchivedActivity[]) => NativeArchivedActivity[],
) {
  const update = queueUpdate.then(async () => {
    const queue = change(await getJavaScriptQueue(owner));
    await AsyncStorage.setItem(activityQueueKey(owner), JSON.stringify(queue));
  });
  queueUpdate = update.catch(() => {});
  return update;
}

function queueJavaScriptSnapshot(owner: string, activity: DailyActivity) {
  const archived = {
    activityDate: activity.date,
    steps: activity.steps,
    durationSeconds: activity.movingSeconds,
    caloriesBurned: activity.caloriesBurned,
  };
  return updateJavaScriptQueue(owner, (queue) => {
    const previous = queue.find((item) => item.activityDate === archived.activityDate);
    if (previous && previous.steps > archived.steps) return queue;
    return [...queue.filter((item) => item.activityDate !== archived.activityDate), archived];
  });
}

function hasNativeArchive() {
  return Platform.OS === "android" && hasOwnedNativeAndroidActivity();
}

async function collectPendingActivities(owner: string) {
  const [javascript, native] = await Promise.all([
    getJavaScriptQueue(owner),
    hasNativeArchive() ? getNativeAndroidArchivedActivities(owner) : [],
  ]);
  const byDate = new Map<string, NativeArchivedActivity>();
  for (const item of [...javascript, ...native]) {
    const previous = byDate.get(item.activityDate);
    if (!previous || item.steps >= previous.steps) byDate.set(item.activityDate, item);
  }
  return [...byDate.values()].sort((a, b) => a.activityDate.localeCompare(b.activityDate));
}

async function removeSyncedActivity(owner: string, activity: NativeArchivedActivity) {
  await updateJavaScriptQueue(owner, (queue) => queue.filter(
    (item) => item.activityDate !== activity.activityDate || item.steps > activity.steps,
  ));
  if (hasNativeArchive()) {
    await removeNativeAndroidArchivedActivity(owner, activity.activityDate, activity.steps);
  }
}

async function runSync(owner: string): Promise<SyncResult> {
  const pending = await collectPendingActivities(owner);
  if (!(await isOnline())) return { synced: 0, remaining: pending.length };

  let synced = 0;
  for (const activity of pending) {
    if (getDailyActivityOwner() !== owner) break;
    try {
      const { error } = await supabase.rpc("sync_overall_activity", {
        p_user_id: owner,
        p_activity_date: activity.activityDate,
        p_steps: Math.max(0, Math.floor(activity.steps)),
        p_duration_seconds: Math.max(0, Math.floor(activity.durationSeconds)),
        p_calories_burned: Math.max(0, activity.caloriesBurned),
      });
      if (error) throw error;
      await removeSyncedActivity(owner, activity);
      synced++;
    } catch (error) {
      console.log("Overall activity sync error:", error);
    }
  }
  return { synced, remaining: (await collectPendingActivities(owner)).length };
}

export async function syncArchivedOverallActivities() {
  const owner = getDailyActivityOwner();
  if (!owner) return { synced: 0, remaining: 0 };

  const active = syncByOwner.get(owner);
  if (active) return active;
  const sync = runSync(owner).finally(() => syncByOwner.delete(owner));
  syncByOwner.set(owner, sync);
  return sync;
}

export async function archiveCurrentOverallActivity() {
  const owner = getDailyActivityOwner();
  if (!owner) return { synced: 0, remaining: 0 };

  if (hasNativeArchive()) {
    await archiveCurrentNativeAndroidActivity(owner);
  } else {
    const refreshed = await refreshDailyActivity().catch(() => null);
    if (getDailyActivityOwner() === owner) {
      await queueJavaScriptSnapshot(owner, refreshed ?? getDailyActivitySnapshot());
    }
  }
  return syncArchivedOverallActivities();
}

function millisecondsUntilArchive() {
  const now = new Date();
  const target = new Date(now);
  target.setHours(23, 59, 59, 0);
  if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
  return target.getTime() - now.getTime();
}

export function startOverallActivityArchiveScheduler() {
  if (archiveTimer) clearTimeout(archiveTimer);

  const schedule = () => {
    archiveTimer = setTimeout(async () => {
      await archiveCurrentOverallActivity().catch((error) => {
        console.log("Archive overall activity error:", error);
      });
      schedule();
    }, millisecondsUntilArchive());
  };

  schedule();
  return () => {
    if (archiveTimer) clearTimeout(archiveTimer);
    archiveTimer = null;
  };
}
