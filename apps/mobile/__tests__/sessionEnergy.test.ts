import { calculateSessionCalories, isSessionEnergyInput, workoutVolumeKg } from "../lib/sessionEnergy";

const date = "2026-12-31";

it("estimates active workout calories from elapsed time and recorded volume", () => {
  const volumeKg = workoutVolumeKg([{ reps: 10, weight_kg: 49 }, { reps: 6, weight_kg: 75 }]);
  expect(volumeKg).toBe(940);
  const workout = { kind: "workout", date, durationSeconds: 3600, volumeKg } as const;
  expect(calculateSessionCalories(workout, 75)).toBe(213);
  expect(calculateSessionCalories({ ...workout, volumeKg: 0 }, 75)).toBe(197);
  expect(calculateSessionCalories({ ...workout, durationSeconds: 1800 }, 75)).toBe(115);
  expect(calculateSessionCalories(workout, null)).toBeNull();
});

it("uses distance and duration for walk and run pace and leaves implausible readings unavailable", () => {
  expect(calculateSessionCalories({ kind: "walking", date, durationSeconds: 3600, distanceKm: 5 }, 74)).toBe(218);
  expect(calculateSessionCalories({ kind: "running", date, durationSeconds: 1800, distanceKm: 5 }, 75)).toBe(327);
  expect(calculateSessionCalories({ kind: "walking", date, durationSeconds: 60, distanceKm: 5 }, 75)).toBeNull();
  expect(isSessionEnergyInput({ kind: "workout", date: "2026-02-30", durationSeconds: 60, volumeKg: 10 })).toBe(false);
});
