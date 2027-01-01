import { supabase } from "@/lib/supabase";
import { loadWebCardio, loadWebWorkouts } from "@/lib/webData";

jest.mock("@/lib/supabase", () => ({
  supabaseConfigError: null,
  supabase: { auth: { getUser: jest.fn() }, from: jest.fn() },
}));

type Row = Record<string, string | number>;

function mockPagedTables(tables: Record<string, Row[]>) {
  const page = jest.fn((name: string, start: number, end: number) => ({
    data: tables[name].slice(start, Math.min(end + 1, start + 2)),
    error: null,
  }));
  const order = jest.fn();
  (supabase.from as jest.Mock).mockImplementation((name: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      order: (column: string) => {
        order(name, column);
        return query;
      },
      range: (start: number, end: number) => Promise.resolve(page(name, start, end)),
    };
    return query;
  });
  return { page, order };
}

beforeEach(() => {
  (supabase.auth.getUser as jest.Mock).mockResolvedValue({ data: { user: { id: "user-1" } } });
});

test("loads all cardio sessions when the server returns fewer rows than requested", async () => {
  const sessions = [1, 2, 3, 4, 5].map((index) => ({ id: String(index), distance_km: 2 }));
  const { page, order } = mockPagedTables({ cardio_sessions: sessions });

  expect((await loadWebCardio("user-1"))?.map((session) => session.id)).toEqual(["1", "2", "3", "4", "5"]);
  expect(page.mock.calls.map(([, start]) => start)).toEqual([0, 2, 4, 5]);
  expect(order).toHaveBeenCalledWith("cardio_sessions", "id");
  await expect(loadWebCardio("user-2")).resolves.toBeNull();
});

test("combines all workout pages with all set pages", async () => {
  const workouts = [1, 2, 3].map((index) => ({ id: String(index), workout_type: "push" }));
  const sets = [1, 2, 3, 4].map((index) => ({
    id: String(index), workout_id: index < 3 ? "1" : "3", exercise_id: "bench", set_number: index,
  }));
  mockPagedTables({
    workouts,
    workout_sets: sets,
    exercises: [{ id: "bench", name: "Bench press", muscle_group: "chest" }],
  });

  const history = await loadWebWorkouts();
  expect(history?.workouts.map((workout) => [workout.id, workout.sets.length])).toEqual([
    ["1", 2], ["2", 0], ["3", 2],
  ]);
  expect(history?.workouts[2].sets[1].exercise_name).toBe("Bench press");
});
