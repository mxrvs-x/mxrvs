import AsyncStorage from "@react-native-async-storage/async-storage";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";
import { DEFAULT_SLEEP_CUTOFF_MINUTES } from "./sleep";

type NativeSleepStorage = {
  setSleepWidgetOwnerAsync?: (owner: string | null, legacy: string | null) => Promise<void>;
  getSleepRecordingAsync?: (owner: string) => Promise<string | null>;
  replaceSleepRecordingAsync?: (owner: string, expected: string | null, next: string | null) => Promise<boolean>;
  getSleepCutoffAsync?: (owner: string) => Promise<number | null>;
  setSleepCutoffAsync?: (owner: string, cutoff: number) => Promise<void>;
};

const native = Platform.OS === "android"
  ? requireOptionalNativeModule<NativeSleepStorage>("MxrvsStepTracker")
  : null;
const storageKey = (owner: string) => `sleep-recording:v1:${owner}`;
const cutoffKey = (owner: string) => `sleep-cutoff:${owner}`;
let ownerUpdate = Promise.resolve();

export function setSleepWidgetOwner(owner: string | null) {
  if (!native?.setSleepWidgetOwnerAsync) return;
  ownerUpdate = ownerUpdate.then(async () => {
    const legacy = owner ? await AsyncStorage.getItem(storageKey(owner)) : null;
    await native.setSleepWidgetOwnerAsync!(owner, legacy);
    if (owner && native.setSleepCutoffAsync) {
      const cutoff = await AsyncStorage.getItem(cutoffKey(owner));
      if (cutoff !== null) {
        await native.setSleepCutoffAsync(owner, Number(cutoff));
        await AsyncStorage.removeItem(cutoffKey(owner));
      }
    }
    if (owner && legacy !== null) await AsyncStorage.removeItem(storageKey(owner));
  }).catch((error) => console.warn("Could not update the sleep widget", error));
}

export async function loadSleepCutoff(owner: string) {
  await ownerUpdate;
  if (native?.getSleepCutoffAsync) {
    return (await native.getSleepCutoffAsync(owner)) ?? DEFAULT_SLEEP_CUTOFF_MINUTES;
  }
  const stored = await AsyncStorage.getItem(cutoffKey(owner));
  return stored === null ? DEFAULT_SLEEP_CUTOFF_MINUTES : Number(stored);
}

export async function saveSleepCutoff(owner: string, cutoff: number) {
  await ownerUpdate;
  if (native?.setSleepCutoffAsync) await native.setSleepCutoffAsync(owner, cutoff);
  else await AsyncStorage.setItem(cutoffKey(owner), String(cutoff));
}

export async function loadSleepRecording(owner: string) {
  await ownerUpdate;
  return native?.getSleepRecordingAsync
    ? native.getSleepRecordingAsync(owner)
    : AsyncStorage.getItem(storageKey(owner));
}

export async function storeSleepRecording(owner: string, expected: string | null, next: string | null) {
  await ownerUpdate;
  if (native?.replaceSleepRecordingAsync) return native.replaceSleepRecordingAsync(owner, expected, next);
  if (next === null) await AsyncStorage.removeItem(storageKey(owner));
  else await AsyncStorage.setItem(storageKey(owner), next);
  return true;
}
