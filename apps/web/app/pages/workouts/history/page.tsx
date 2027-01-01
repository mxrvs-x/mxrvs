"use client";

import Link from "next/link";
import { describeTrackingConvention, workoutSetDetails } from "../../../../../mobile/lib/workoutSetTracking";
import { Play, Settings } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import ReportTabs from "@/app/components/ReportTabs";
import RecordsTable from "@/app/components/RecordsTable";
import RecordDateFilter from "@/app/components/RecordDateFilter";
import Pagination from "@/app/components/Pagination";
import {
  emptyWorkouts,
  formatDate,
  formatWorkoutType,
  MiniStat,
  totalVolume,
  type Workout,
  WorkoutVolumeChart,
} from "@/app/components/shared";
import { loadWebWorkouts, type SyncState } from "@/lib/webData";
import { getStrengthPersonalRecords } from "@/lib/personalRecords";
import { appAlert } from "@/lib/sweetAlert";

const PAGE_SIZE = 8;

export default function WorkoutHistoryPage() {
  const [syncState, setSyncState] = useState<SyncState>("local");
  const [workouts, setWorkouts] = useState<Workout[]>(emptyWorkouts);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [selectedExerciseKey, setSelectedExerciseKey] = useState("");

  useEffect(() => {
    let active = true;

    loadWebWorkouts().then((data) => {
      if (!active) return;
      if (!data) {
        void appAlert(
          "History Load Failed",
          "Could not load workout history from Supabase.",
          "error",
        );
        return;
      }
      setWorkouts(data.workouts);
      setSyncState("supabase");
    });

    return () => {
      active = false;
    };
  }, []);

  const filteredWorkouts = useMemo(() => {
    const sorted = [...workouts].sort((a, b) => {
      const dateCompare = b.workout_date.localeCompare(a.workout_date);
      if (dateCompare !== 0) return dateCompare;
      return b.created_at.localeCompare(a.created_at);
    });

    return selectedDate
      ? sorted.filter((workout) => workout.workout_date === selectedDate)
      : sorted;
  }, [selectedDate, workouts]);
  const totalPages = Math.max(
    1,
    Math.ceil(filteredWorkouts.length / PAGE_SIZE),
  );
  const paginatedWorkouts = filteredWorkouts.slice(
    (page - 1) * PAGE_SIZE,
    page * PAGE_SIZE,
  );
  const exerciseRecords = useMemo(() => {
    const grouped = new Map<
      string,
      Array<Workout["sets"][number]>
    >();

    workouts.forEach((workout) => {
      workout.sets.forEach((set) => {
        if (Number(set.reps) <= 0) return;
        const key = `${set.exercise_name.trim().toLowerCase() || set.exercise_id}|${workoutSetDetails(set).comparison}`;
        grouped.set(key, [...(grouped.get(key) || []), set]);
      });
    });

    return Array.from(grouped.entries())
      .map(([key, sets]) => ({
        key,
        name: `${sets[0].exercise_name} · ${describeTrackingConvention(sets[0])}`,
        perDumbbell: workoutSetDetails(sets[0]).dumbbellKg !== null,
        perSide: workoutSetDetails(sets[0]).left !== null,
        ...getStrengthPersonalRecords(sets.map((set) => {
          const details = workoutSetDetails(set);
          return { ...set, weight_kg: details.comparisonWeight, reps: details.comparisonReps };
        })),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [workouts]);
  const selectedExerciseRecord =
    exerciseRecords.find((record) => record.key === selectedExerciseKey) ||
    exerciseRecords[0] ||
    null;

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Training</p>
          <h1>Workout History</h1>
          <p className="muted">
            Data source:{" "}
            {syncState === "supabase" ? "Supabase" : "Waiting for session"}
          </p>
        </div>
        <div className="row responsive">
          <Link
            className="button"
            href="/pages/workouts/setup"
          >
            <Settings size={18} aria-hidden="true" />
            Setup
          </Link>
          <Link
            className="button primary"
            href="/pages/workouts/session"
          >
            <Play size={18} aria-hidden="true" />
            Start
          </Link>
        </div>
      </header>

      <ReportTabs reports={(
          <div className="card">
            <div className="row between">
              <h2>Progress Reports</h2>
              <strong className="muted">{workouts.length} total</strong>
            </div>
            <div className="chart-wrap">
              <WorkoutVolumeChart workouts={workouts} />
            </div>
            {selectedExerciseRecord ? (
              <div className="stack" style={{ marginTop: 16 }}>
                <div className="field">
                  <label htmlFor="workout-pr-exercise">Exercise PR</label>
                  <select
                    className="select"
                    id="workout-pr-exercise"
                    onChange={(event) => setSelectedExerciseKey(event.target.value)}
                    value={selectedExerciseRecord.key}
                  >
                    {exerciseRecords.map((record) => (
                      <option key={record.key} value={record.key}>
                        {record.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="row wrap">
                  <MiniStat
                    label={
                      Number(selectedExerciseRecord.weight?.weight_kg) > 0
                        ? "Weight PR"
                        : "Rep PR"
                    }
                    value={
                      selectedExerciseRecord.weight
                        ? Number(selectedExerciseRecord.weight.weight_kg) > 0
                          ? `${selectedExerciseRecord.weight.weight_kg} kg${selectedExerciseRecord.perDumbbell ? " per dumbbell" : ""}`
                          : `${selectedExerciseRecord.weight.reps} reps`
                        : "--"
                    }
                  />
                  <MiniStat
                    label={
                      Number(selectedExerciseRecord.weight?.weight_kg) > 0
                        ? selectedExerciseRecord.perSide ? "Reps per side at PR" : "Reps at PR"
                        : "Exercise"
                    }
                    value={
                      selectedExerciseRecord.weight
                        ? Number(selectedExerciseRecord.weight.weight_kg) > 0
                          ? `${selectedExerciseRecord.weight.reps}`
                          : "Bodyweight"
                        : "--"
                    }
                  />
                </div>
              </div>
            ) : null}
          </div>
      )} records={(
        <section className="card stack">
          <div className="row between wrap">
            <h2>Workout sessions <span className="muted record-count">({filteredWorkouts.length})</span></h2>
            <RecordDateFilter date={selectedDate ?? ""} onChange={(date) => { setSelectedDate(date || null); setPage(1); }} />
          </div>
          {filteredWorkouts.length === 0 ? <p className="muted">{selectedDate ? "No workout sessions on this date." : "No workout sessions yet."}</p> : (
            <RecordsTable label="Workout sessions" columns={["Date", "Workout", "Duration", "Sets", "Volume"]}>
              {paginatedWorkouts.map((workout) => (
                <tr key={workout.id}>
                  <td>{formatDate(workout.workout_date)}</td>
                  <th scope="row"><Link href={`/pages/workouts/${workout.id}`}>{formatWorkoutType(workout.workout_type)}</Link></th>
                  <td>{workout.duration_minutes || 0} min</td>
                  <td>{workout.sets.length}</td>
                  <td>{totalVolume(workout).toLocaleString()} kg</td>
                </tr>
              ))}
            </RecordsTable>
          )}
          <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
        </section>
      )} />
    </div>
  );
}
