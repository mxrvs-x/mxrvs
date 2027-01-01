"use client";

import Link from "next/link";
import { ExerciseCoverageChart } from "@/app/components/LogReportChart";
import Pagination from "@/app/components/Pagination";
import RecordsTable from "@/app/components/RecordsTable";
import ReportTabs from "@/app/components/ReportTabs";
import WorkoutTrackingFields from "@/app/components/WorkoutTrackingFields";
import { normalizeTracking, type SetTrackingConfig } from "../../../../../mobile/lib/workoutSetTracking";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { History, Pencil, Play, Plus, Trash2 } from "lucide-react";
import {
  emptyExercises,
  formatMuscleGroup,
  Modal,
  MUSCLE_GROUPS,
  type Exercise,
  type MuscleGroup,
} from "@/app/components/shared";
import {
  deleteWebExercise,
  dedupeWebExercises,
  loadWebExercises,
  saveWebExercise,
  type SyncState,
} from "@/lib/webData";
import { appAlert, appConfirm, appToast } from "@/lib/sweetAlert";

type ExerciseForm = {
  id?: string;
  name: string;
  muscle_group: MuscleGroup;
  is_compound: boolean;
  tracking?: SetTrackingConfig | null;
};

const emptyExerciseForm: ExerciseForm = {
  name: "",
  muscle_group: "chest",
  is_compound: false,
};
const PAGE_SIZE = 8;

export default function WorkoutSetupPage() {
  const [syncState, setSyncState] = useState<SyncState>("local");
  const [exercises, setExercises] = useState<Exercise[]>(emptyExercises);
  const [filter, setFilter] = useState<"all" | MuscleGroup>("all");
  const [page, setPage] = useState(1);
  const [exerciseForm, setExerciseForm] = useState<ExerciseForm | null>(null);

  useEffect(() => {
    let active = true;

    loadWebExercises().then((data) => {
      if (!active) return;
      if (!data) {
        void appAlert(
          "Exercise Load Failed",
          "Could not load your exercise library from Supabase.",
          "error",
        );
        return;
      }
      setExercises(data);
      setSyncState("supabase");
    });

    return () => {
      active = false;
    };
  }, []);

  const visibleExercises = useMemo(() => exercises.filter((exercise) => filter === "all" || exercise.muscle_group === filter)
    .sort((a, b) => MUSCLE_GROUPS.indexOf(a.muscle_group) - MUSCLE_GROUPS.indexOf(b.muscle_group)
      || Number(b.is_compound) - Number(a.is_compound) || a.name.localeCompare(b.name)), [exercises, filter]);
  const totalPages = Math.max(1, Math.ceil(visibleExercises.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageExercises = visibleExercises.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const groups = MUSCLE_GROUPS.map((group) => ({
    label: formatMuscleGroup(group),
    count: exercises.filter((exercise) => exercise.muscle_group === group).length,
  }));

  async function saveExercise(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!exerciseForm?.name.trim()) {
      await appAlert("Missing Name", "Please enter an exercise name.", "warning");
      return;
    }

    const savedExercise = await saveWebExercise(exerciseForm);
    if (!savedExercise) {
      await appAlert(
        "Exercise Not Saved",
        "Something went wrong while saving this exercise. Please try again.",
        "error",
      );
      return;
    }

    if (exerciseForm.id) {
      setExercises((current) =>
        dedupeWebExercises(
          current.map((exercise) =>
            exercise.id === exerciseForm.id ? savedExercise : exercise,
          ),
        ),
      );
    } else {
      setExercises((current) => dedupeWebExercises([...current, savedExercise]));
    }

    const refreshed = await loadWebExercises();
    if (refreshed) {
      setExercises(refreshed);
    }

    setExerciseForm(null);
    await appToast(exerciseForm.id ? "Exercise updated" : "Exercise added");
  }

  async function removeExercise(exercise: Exercise) {
    const confirmed = await appConfirm({
      title: "Delete Exercise?",
      text: `${exercise.name} will be removed from your exercise library.`,
      confirmButtonText: "Delete",
      destructive: true,
    });

    if (!confirmed) return;

    const deleted = await deleteWebExercise(exercise.id);
    if (!deleted) {
      await appAlert(
        "Delete Failed",
        "Could not delete this exercise. Please try again.",
        "error",
      );
      return;
    }

    setExercises((current) =>
      current.filter((item) => item.id !== exercise.id),
    );
    await appToast("Exercise deleted");
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">Training</p>
          <h1>Exercise Setup</h1>
          <p className="muted">
            Data source:{" "}
            {syncState === "supabase" ? "Supabase" : "Waiting for session"}
          </p>
        </div>
        <div className="row responsive">
          <Link
            className="button"
            href="/pages/workouts/history"
          >
            <History size={18} aria-hidden="true" />
            History
          </Link>
          <Link
            className="button primary"
            href="/pages/workouts/session"
          >
            <Play size={18} aria-hidden="true" />
            Start
          </Link>
          <button className="button" onClick={() => setExerciseForm(emptyExerciseForm)} type="button">
            <Plus size={18} aria-hidden="true" /> Add exercise
          </button>
        </div>
      </header>

      <ReportTabs reports={(
        <section className="card stack">
          <div className="row between wrap"><h2>Exercises by target muscle</h2><strong className="muted">{exercises.length} exercises</strong></div>
          {exercises.length ? <ExerciseCoverageChart groups={groups} /> : <p className="muted">Add exercises to see your library breakdown.</p>}
        </section>
      )} recordsLabel="Exercises" records={(
        <section className="card stack">
          <div className="row between wrap">
            <h2>Exercise library <span className="muted record-count">({visibleExercises.length})</span></h2>
            <div className="row wrap">
              <label htmlFor="exercise-filter">Target muscle</label>
              <select id="exercise-filter" className="select" value={filter} onChange={(event) => {
                setFilter(event.target.value as typeof filter);
                setPage(1);
              }}>
                <option value="all">All muscles</option>
                {MUSCLE_GROUPS.map((group) => <option key={group} value={group}>{formatMuscleGroup(group)}</option>)}
              </select>
            </div>
          </div>
          {visibleExercises.length === 0 ? <p className="muted">No exercises for this filter.</p> : (
            <RecordsTable label="Exercise library" columns={["Exercise", "Target muscle", "Movement", "Actions"]}>
              {pageExercises.map((exercise) => (
                <tr key={exercise.id}>
                  <th scope="row">{exercise.name}</th>
                  <td>{formatMuscleGroup(exercise.muscle_group)}</td>
                  <td>{exercise.is_compound ? "Compound" : "Isolation"}</td>
                  <td><div className="row exercise-actions">
                    <button className="icon-button update" onClick={() => setExerciseForm(exercise)} aria-label={`Edit ${exercise.name}`} type="button">
                      <Pencil size={17} aria-hidden="true" />
                    </button>
                    <button className="icon-button danger" onClick={() => removeExercise(exercise)} aria-label={`Delete ${exercise.name}`} type="button">
                      <Trash2 size={17} aria-hidden="true" />
                    </button>
                  </div></td>
                </tr>
              ))}
            </RecordsTable>
          )}
          <Pagination label="Exercise library pages" page={currentPage} totalPages={totalPages} onPageChange={setPage} />
        </section>
      )} />

      {exerciseForm ? (
        <Modal
          title={exerciseForm.id ? "Edit Exercise" : "Add Exercise"}
          onClose={() => setExerciseForm(null)}
        >
          <form className="stack" onSubmit={saveExercise}>
            <div className="field">
              <label htmlFor="exercise-name">Name</label>
              <input
                className="input"
                id="exercise-name"
                onChange={(event) =>
                  setExerciseForm({ ...exerciseForm, name: event.target.value })
                }
                required
                value={exerciseForm.name}
              />
            </div>
            <div className="field">
              <label htmlFor="muscle-group">Muscle group</label>
              <select
                className="select"
                id="muscle-group"
                onChange={(event) =>
                  setExerciseForm({
                    ...exerciseForm,
                    muscle_group: event.target.value as MuscleGroup,
                  })
                }
                value={exerciseForm.muscle_group}
              >
                {MUSCLE_GROUPS.map((group) => (
                  <option key={group} value={group}>
                    {formatMuscleGroup(group)}
                  </option>
                ))}
              </select>
            </div>
            <label className="row">
              <input
                checked={exerciseForm.is_compound}
                onChange={(event) =>
                  setExerciseForm({
                    ...exerciseForm,
                    is_compound: event.target.checked,
                  })
                }
                type="checkbox"
              />
              Compound movement
            </label>
            <WorkoutTrackingFields config={normalizeTracking(exerciseForm.tracking)}
              onChange={(tracking) => setExerciseForm({ ...exerciseForm, tracking })} />
            <button className={exerciseForm.id ? "button update" : "button primary"} type="submit">
              Save Exercise
            </button>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
