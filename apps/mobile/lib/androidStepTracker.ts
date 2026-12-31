import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";

export type NativeStepSnapshot = {
  date: string;
  steps: number;
  movingSeconds: number;
  distanceKm: number;
  caloriesBurned: number;
  weightKg: number | null;
  heightCm: number | null;
  trackingEnabled: boolean;
  inVehicle: boolean;
  vehicleActivityUpdatedAt: number;
};

export type NativeArchivedActivity = {
  activityDate: string;
  steps: number;
  durationSeconds: number;
  caloriesBurned: number;
};

type MxrvsStepTrackerModule = {
  isAvailableAsync(): Promise<boolean>;
  hasActivityPermissionAsync(): Promise<boolean>;
  getSnapshotAsync(): Promise<NativeStepSnapshot>;
  startAsync(): Promise<NativeStepSnapshot>;
  stopAsync(): Promise<NativeStepSnapshot>;
  setBodyMetricsAsync(
    weightKg: number | null,
    heightCm: number | null,
  ): Promise<NativeStepSnapshot>;
  setActivityOwnerAsync?(owner: string | null): Promise<void>;
  archiveOwnedActivityAsync?(owner: string): Promise<void>;
  getOwnedArchivedActivitiesAsync?(owner: string): Promise<NativeArchivedActivity[]>;
  removeOwnedArchivedActivityAsync?(
    owner: string,
    activityDate: string,
    syncedSteps: number,
  ): Promise<void>;
};

const nativeModule =
  Platform.OS === "android"
    ? requireOptionalNativeModule<MxrvsStepTrackerModule>("MxrvsStepTracker")
    : null;

export function hasNativeAndroidStepTracker() {
  return nativeModule !== null;
}

export function hasOwnedNativeAndroidActivity() {
  return typeof nativeModule?.setActivityOwnerAsync === "function";
}

export async function isNativeAndroidStepTrackerAvailable() {
  return (await nativeModule?.isAvailableAsync().catch(() => false)) ?? false;
}

export async function hasNativeAndroidActivityPermission() {
  return (
    (await nativeModule?.hasActivityPermissionAsync().catch(() => false)) ??
    false
  );
}

export async function getNativeAndroidStepSnapshot() {
  return nativeModule?.getSnapshotAsync() ?? null;
}

export async function startNativeAndroidStepTracker() {
  return nativeModule?.startAsync() ?? null;
}

export async function stopNativeAndroidStepTracker() {
  return nativeModule?.stopAsync() ?? null;
}

export async function setNativeAndroidBodyMetrics(
  weightKg: number | null,
  heightCm: number | null,
) {
  return nativeModule?.setBodyMetricsAsync(weightKg, heightCm) ?? null;
}

export async function setNativeAndroidActivityOwner(owner: string | null) {
  await nativeModule?.setActivityOwnerAsync?.(owner);
}

export async function archiveCurrentNativeAndroidActivity(owner: string) {
  await nativeModule?.archiveOwnedActivityAsync?.(owner);
}

export async function getNativeAndroidArchivedActivities(owner: string) {
  return nativeModule?.getOwnedArchivedActivitiesAsync?.(owner) ?? [];
}

export async function removeNativeAndroidArchivedActivity(
  owner: string,
  activityDate: string,
  syncedSteps: number,
) {
  await nativeModule?.removeOwnedArchivedActivityAsync?.(owner, activityDate, syncedSteps);
}
