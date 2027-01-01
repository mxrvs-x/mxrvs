/** @jest-environment jsdom */

import { act } from "react";
import { createRoot } from "react-dom/client";
import { useLocalState } from "@/app/components/shared";
import { WebAccountContext } from "@/lib/webAccount";
import { loadWebWorkoutBodyWeight, loadWebWorkouts, saveWebWorkout } from "@/lib/webData";
import { appConfirm } from "@/lib/sweetAlert";
import WorkoutSessionPage from "@/app/pages/workouts/session/page";
import { readStoredWorkoutSession, writeStoredWorkoutSession } from "@/lib/workoutSessionStore";
import { trackingDefaults } from "../../mobile/lib/workoutSetTracking";

jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
jest.mock("@/lib/webData", () => ({
  loadWebWorkouts: jest.fn().mockResolvedValue({ exercises: [], workouts: [] }),
  loadWebWorkoutBodyWeight: jest.fn(),
  saveWebWorkout: jest.fn(),
}));
jest.mock("@/lib/sweetAlert", () => ({ appConfirm: jest.fn(), appToast: jest.fn() }));

test("catches up after a hidden-tab interval delay and preserves pause and resume", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  jest.useFakeTimers();
  const start = new Date("2026-12-01T10:00:00Z").getTime();
  jest.setSystemTime(start);
  const play = jest.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  writeStoredWorkoutSession("user-1", {
    selectedType: "push",
    selectedExerciseIds: [],
    started: true,
    paused: false,
    elapsedSeconds: 0,
    elapsedUpdatedAt: start,
    restRemaining: 30,
    restUpdatedAt: start,
    restExerciseId: "exercise-1",
    sets: [],
    notes: "",
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const refreshVisibility = () => document.dispatchEvent(new Event("visibilitychange"));
  const click = (label: string) =>
    [...container.querySelectorAll("button")].find((button) => button.textContent === label)!.click();
  const elapsed = () => container.querySelector(".session-panel strong")?.textContent;
  const remaining = () => container.querySelector(".session-panel .soft-panel p")?.textContent;

  try {
    await act(async () => root.render(<WebAccountContext.Provider value="user-1"><WorkoutSessionPage /></WebAccountContext.Provider>));
    expect(remaining()).toBe("0:30");

    // Jump the clock without running any of the background interval callbacks.
    act(() => {
      jest.setSystemTime(start + 10_500);
      refreshVisibility();
    });
    expect(elapsed()).toBe("0:10");
    expect(remaining()).toBe("0:20");
    expect(readStoredWorkoutSession("user-1")?.restUpdatedAt).toBe(start);

    act(() => { click("Pause"); });
    act(() => {
      jest.setSystemTime(start + 70_500);
      refreshVisibility();
    });
    expect(elapsed()).toBe("0:10");
    expect(remaining()).toBe("0:20");

    act(() => { click("Resume"); });
    act(() => { jest.advanceTimersByTime(19_499); });
    expect(remaining()).toBe("0:01");
    expect(play).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(1); });
    expect(elapsed()).toBe("0:30");
    expect(remaining()).toBeUndefined();
    expect(play).toHaveBeenCalledTimes(1);
    act(() => { refreshVisibility(); });
    expect(play).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    play.mockRestore();
    jest.useRealTimers();
    Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  }
});

test("an account switch remounts the cache with only the current account's records", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement("div");
  const root = createRoot(container);
  const key = "mxrvs-web-profile";
  localStorage.setItem(key, JSON.stringify("Legacy profile"));
  localStorage.setItem(`${key}:user-1`, JSON.stringify("First profile"));

  function CachedProfile() {
    const [value] = useLocalState(key, "Empty profile");
    return <div>{value}</div>;
  }

  const render = (userId: string) => act(async () => {
    root.render(
      <WebAccountContext.Provider key={userId} value={userId}>
        <CachedProfile />
      </WebAccountContext.Provider>,
    );
  });

  try {
    await render("user-1");
    expect(container.textContent).toBe("First profile");
    await render("user-2");
    expect(container.textContent).toBe("Empty profile");
    expect(localStorage.getItem(`${key}:user-1`)).toBe(JSON.stringify("First profile"));
  } finally {
    act(() => root.unmount());
    localStorage.clear();
    Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  }
});

test("fills and clears the weight field and saves the exact decimal weight after refilling", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const loadWeight = jest.mocked(loadWebWorkoutBodyWeight);
  loadWeight.mockResolvedValueOnce(null).mockResolvedValueOnce(72.55).mockResolvedValueOnce(72.55);
  jest.mocked(loadWebWorkouts).mockResolvedValueOnce({
    workouts: [],
    exercises: [{ id: "push-up", name: "Push-up", muscle_group: "chest", is_compound: true }],
  });
  writeStoredWorkoutSession("user-1", {
    selectedType: "push", selectedExerciseIds: ["push-up"], started: true, paused: false,
    elapsedSeconds: 0, elapsedUpdatedAt: Date.now(), restRemaining: 0, restUpdatedAt: 0, restExerciseId: null,
    sets: [], notes: "",
  });

  try {
    await act(async () => root.render(<WebAccountContext.Provider value="user-1"><WorkoutSessionPage /></WebAccountContext.Provider>));
    const exercise = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("Push-up"));
    await act(async () => exercise!.click());
    const weight = container.querySelector<HTMLInputElement>('input[name="weight"]')!;
    const fill = [...container.querySelectorAll("button")].find((button) => button.textContent === "Use body weight")!;
    await act(async () => fill.click());
    expect(weight.value).toBe("40");
    expect(container.textContent).toContain("No saved weigh-in found");
    await act(async () => fill.click());
    expect(loadWeight).toHaveBeenCalledWith("user-1", expect.any(AbortSignal));
    expect(weight.value).toBe("72.55");
    expect(weight.validity.stepMismatch).toBe(false);
    const clear = container.querySelector<HTMLButtonElement>('button[aria-label="Clear weight"]')!;
    await act(async () => clear.click());
    expect(weight.value).toBe("");
    expect(weight.validity.valueMissing).toBe(true);
    expect(container.textContent).not.toContain("Filled from your latest weigh-in");
    expect(container.querySelector<HTMLInputElement>('input[name="reps"]')!.value).toBe("8");
    expect(container.querySelector<HTMLButtonElement>('.rest-picker button[aria-pressed="true"]')?.textContent).toBe("1:30");
    await act(async () => fill.click());
    const submit = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => submit.click());
    expect(readStoredWorkoutSession("user-1")?.sets[0]?.weight_kg).toBe(72.55);
  } finally {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    loadWeight.mockReset();
    Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  }
});

test.each([false, true])("discards a workout without saving after confirmation (paused=%s)", async (paused) => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const confirm = jest.mocked(appConfirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const draft = {
    selectedType: "push" as const, selectedExerciseIds: ["push-up"], started: true, paused,
    elapsedSeconds: 120, elapsedUpdatedAt: paused ? 0 : Date.now(),
    restRemaining: paused ? 30 : 0, restUpdatedAt: 0, restExerciseId: paused ? "push-up" : null,
    sets: paused ? [{ id: "one", exercise_id: "push-up", exercise_name: "Push-up",
      set_number: 1, reps: 8, weight_kg: 72.5, rest_seconds: 90 }] : [],
    notes: "Unsaved workout draft",
  };
  writeStoredWorkoutSession("user-1", draft);
  writeStoredWorkoutSession("user-2", draft);

  try {
    await act(async () => root.render(<WebAccountContext.Provider value="user-1"><WorkoutSessionPage /></WebAccountContext.Provider>));
    const discard = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Discard session")!;
    await act(async () => discard.click());
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
    expect(readStoredWorkoutSession("user-1")).toEqual(draft);
    expect(discard.isConnected).toBe(true);

    await act(async () => discard.click());
    expect(readStoredWorkoutSession("user-1")).toBeNull();
    expect(readStoredWorkoutSession("user-2")).toEqual(draft);
    expect(saveWebWorkout).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Start Workout");
    expect(container.textContent).not.toContain("Rest timer active");
    expect(container.textContent).not.toContain("Set 1 - 8 reps");
    expect(container.querySelector("textarea")?.value ?? "").toBe("");
  } finally {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    confirm.mockReset();
    Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  }
});

test("logs a simultaneous dumbbell set using the exercise defaults and displays the per-side preview", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  jest.mocked(loadWebWorkouts).mockResolvedValueOnce({
    workouts: [],
    exercises: [{ id: "incline", name: "Incline dumbbell press", muscle_group: "chest", is_compound: true,
      tracking: trackingDefaults("simultaneous") }],
  });
  writeStoredWorkoutSession("user-1", {
    selectedType: "push", selectedExerciseIds: ["incline"], started: true, paused: false,
    elapsedSeconds: 0, elapsedUpdatedAt: Date.now(), restRemaining: 0, restUpdatedAt: 0, restExerciseId: null,
    sets: [], notes: "",
  });
  try {
    await act(async () => root.render(<WebAccountContext.Provider value="user-1"><WorkoutSessionPage /></WebAccountContext.Provider>));
    const exercise = [...container.querySelectorAll("button")].find((button) => button.textContent?.includes("Incline dumbbell press"))!;
    await act(async () => exercise.click());
    expect(container.textContent).toContain("8 reps/side · 20 kg per dumbbell (40 kg held)");
    expect(container.textContent).toContain("320 kg volume");
    await act(async () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
    expect(readStoredWorkoutSession("user-1")?.sets[0]).toMatchObject({
      weight_kg: 40, reps: 8, set_tracking: { version: 1, mode: "simultaneous", left_reps: 8, right_reps: 8 },
    });
  } finally {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  }
});
