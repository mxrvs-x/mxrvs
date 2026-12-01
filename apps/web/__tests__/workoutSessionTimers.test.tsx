/** @jest-environment jsdom */

import { act } from "react";
import { createRoot } from "react-dom/client";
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
  writeStoredWorkoutSession({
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
    await act(async () => root.render(<WorkoutSessionPage />));
    expect(remaining()).toBe("0:30");

    // Jump the clock without running any of the background interval callbacks.
    act(() => {
      jest.setSystemTime(start + 10_500);
      refreshVisibility();
    });
    expect(elapsed()).toBe("0:10");
    expect(remaining()).toBe("0:20");
    expect(readStoredWorkoutSession()?.restUpdatedAt).toBe(start);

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
