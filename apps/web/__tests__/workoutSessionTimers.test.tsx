/** @jest-environment jsdom */

import { act } from "react";
import { createRoot } from "react-dom/client";
import { useLocalState } from "@/app/components/shared";
import { WebAccountContext } from "@/lib/webAccount";
import WorkoutSessionPage from "@/app/pages/workouts/session/page";
import { readStoredWorkoutSession, writeStoredWorkoutSession } from "@/lib/workoutSessionStore";

jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
jest.mock("@/lib/webData", () => ({
  loadWebWorkouts: async () => ({ exercises: [], workouts: [] }),
}));
jest.mock("@/lib/sweetAlert", () => ({}));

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
