import ExportBackgroundPicker from "@/components/ExportBackgroundPicker";
import ExerciseSessionModal, { type CompletedSet } from "@/components/ExerciseSessionModal";
import ThemedAlert from "@/components/ThemedAlert";
import {
  recoveryCheckInLines,
  RECOVERY_METRICS,
  type RecoveryCheckIn,
} from "@/lib/recoveryCheckIn";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";
import { updateTrackedWorkoutSet } from "@/lib/workoutSetData";
import { describeWorkoutSet, setVolumeKg, workoutVolumeKg, type SetTracking } from "@/lib/workoutSetTracking";
import {
  formatMuscleGroup,
  formatWorkoutType,
  isWorkoutType,
  type WorkoutType,
} from "@/lib/workoutPlans";
import * as MediaLibrary from "expo-media-library/legacy";
import {
  Stack,
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from "expo-router";
import * as Sharing from "expo-sharing";
import { Copy, Download, Share2, Trash2, X } from "lucide-react-native";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  ImageBackground,
  Pressable,
  Text,
  View,
} from "react-native";
import { captureRef } from "react-native-view-shot";

type Workout = RecoveryCheckIn & {
  id: string;
  user_id: string;
  workout_date: string;
  workout_type: WorkoutType;
  notes: string | null;
  duration_minutes: number | null;
  calories_burned?: number | null;
  created_at: string;
};

type WorkoutSet = {
  id: string;
  workout_id: string;
  exercise_id: string;
  set_number: number;
  reps: number;
  weight_kg: number;
  set_tracking?: SetTracking | null;
  rest_seconds: number | null;
};

type Exercise = {
  id: string;
  name: string;
  muscle_group: string | null;
};

type DisplaySet = WorkoutSet & {
  exercise_name: string;
  muscle_group: string | null;
};

type GroupedExercise = {
  exercise_id: string;
  exercise_name: string;
  muscle_group: string | null;
  sets: DisplaySet[];
  totalVolume: number;
};

function formatDate(date: string) {
  return new Date(date).toLocaleDateString("en-PH", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function formatRest(seconds: number | null) {
  if (!seconds) return "—";

  const min = Math.floor(seconds / 60);
  const sec = seconds % 60;

  return `${min}:${String(sec).padStart(2, "0")}`;
}

function hasExportableSet(set: DisplaySet) {
  return Number(set.set_number || 0) > 0 && Number(set.reps || 0) > 0;
}

function groupWorkoutSets(sets: DisplaySet[]): GroupedExercise[] {
  const grouped = sets.reduce<Record<string, GroupedExercise>>(
    (acc, set) => {
      const volume = setVolumeKg(set);

      if (!acc[set.exercise_id]) {
        acc[set.exercise_id] = {
          exercise_id: set.exercise_id,
          exercise_name: set.exercise_name,
          muscle_group: set.muscle_group,
          sets: [],
          totalVolume: 0,
        };
      }

      acc[set.exercise_id].sets.push(set);
      acc[set.exercise_id].totalVolume += volume;

      return acc;
    },
    {},
  );

  return Object.values(grouped).map((exercise) => ({
    ...exercise,
    sets: exercise.sets.sort((a, b) => a.set_number - b.set_number),
  }));
}

export default function WorkoutDetailsScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { setSessionTheme } = theme;
  const exportRef = useRef<any>(null);

  const params = useLocalSearchParams<{
    id: string;
    split?: WorkoutType;
  }>();

  const { id } = params;

  const currentSplit: WorkoutType = isWorkoutType(params.split)
    ? params.split
    : "push";

  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [workout, setWorkout] = useState<Workout | null>(null);
  const [sets, setSets] = useState<DisplaySet[]>([]);
  const [editing, setEditing] = useState<DisplaySet>();
  const [savingSet, setSavingSet] = useState(false);
  const [setSaveError, setSetSaveError] = useState("");
  const setSaveLock = useRef(false);
  const editingExercise = useMemo(() => editing
    ? { id: editing.exercise_id, name: editing.exercise_name, tracking: editing.set_tracking }
    : null, [editing]);
  const [exportBackgroundUri, setExportBackgroundUri] = useState<string | null>(
    null,
  );
  const [exportAction, setExportAction] = useState<"save" | "share" | null>(
    null,
  );

  const [alertOpen, setAlertOpen] = useState(false);
  const [alertTitle, setAlertTitle] = useState("");
  const [alertMessage, setAlertMessage] = useState("");
  const [alertConfirmText, setAlertConfirmText] = useState("OK");
  const [alertCancelText, setAlertCancelText] = useState<string | undefined>();
  const [alertDanger, setAlertDanger] = useState(false);
  const [alertOnConfirm, setAlertOnConfirm] = useState<
    (() => void) | undefined
  >();
  const showExportDetails = false;

  const exportSets = useMemo(() => sets.filter(hasExportableSet), [sets]);

  const exportTotalVolume = workoutVolumeKg(exportSets);

  const exportTotalReps = exportSets.reduce((sum, set) => {
    return sum + Number(set.reps || 0);
  }, 0);

  const exportExerciseCount = useMemo(() => {
    return new Set(exportSets.map((set) => set.exercise_id)).size;
  }, [exportSets]);

  const groupedExercises = useMemo(() => groupWorkoutSets(exportSets), [exportSets]);
  const allExercises = useMemo(() => groupWorkoutSets(sets), [sets]);

  function showAlert({
    title,
    message,
    confirmText = "OK",
    cancelText,
    danger = false,
    onConfirm,
  }: {
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    danger?: boolean;
    onConfirm?: () => void;
  }) {
    setAlertTitle(title);
    setAlertMessage(message);
    setAlertConfirmText(confirmText);
    setAlertCancelText(cancelText);
    setAlertDanger(danger);
    setAlertOnConfirm(() => onConfirm);
    setAlertOpen(true);
  }

  function handleClosePress() {
    router.back();
  }

  function openExportCustomizer(type: "save" | "share") {
    if (exporting) return;
    setExportAction(type);
  }

  function buildWorkoutClipboardText() {
    if (!workout) return "";

    const lines = [
      `${formatWorkoutType(workout.workout_type)} Workout`,
      formatDate(workout.workout_date),
      "",
      `Total Volume: ${(exportTotalVolume || 0).toLocaleString()} kg`,
      `Total Reps: ${exportTotalReps}`,
      `Sets: ${exportSets.length}`,
      `Exercises: ${exportExerciseCount}`,
    ];

    if (workout.calories_burned != null) lines.push(`Estimated active calories: ${workout.calories_burned} kcal`);
    if (workout.duration_minutes) {
      lines.push(`Duration: ${workout.duration_minutes} min`);
    }

    if (workout.notes) {
      lines.push("", "Notes:", workout.notes);
    }

    const recoveryLines = recoveryCheckInLines(workout);
    if (recoveryLines.length > 0) {
      lines.push("", "Recovery Check-in:", ...recoveryLines);
    }

    lines.push("", "Exercises:");

    if (groupedExercises.length === 0) {
      lines.push("No exercises found.");
    } else {
      groupedExercises.forEach((exercise) => {
        lines.push(
          "",
          `${exercise.exercise_name} (${formatMuscleGroup(
            exercise.muscle_group,
          )})`,
        );

        exercise.sets.forEach((set) => {
          const setVolume = setVolumeKg(set);

          lines.push(
            `- Set ${set.set_number} · ${describeWorkoutSet(set)} (${setVolume.toLocaleString()} kg volume)`,
          );
        });
      });
    }

    return lines.join("\n");
  }

  async function copyWorkoutDetails() {
    try {
      const { requireOptionalNativeModule } = await import("expo-modules-core");
      const nativeClipboard = requireOptionalNativeModule("ExpoClipboard");

      if (!nativeClipboard) {
        showAlert({
          title: "Update Required",
          message:
            "Install the latest preview build to copy workout details. EAS Update cannot add this native clipboard module to an older app build.",
          danger: true,
        });

        return;
      }

      const Clipboard = await import("expo-clipboard");

      await Clipboard.setStringAsync(buildWorkoutClipboardText());

      showAlert({
        title: "Copied",
        message: "Workout exercises copied to clipboard.",
      });
    } catch (error) {
      console.log("Copy workout details error:", error);

      showAlert({
        title: "Copy Failed",
        message: "Something went wrong while copying workout details.",
        danger: true,
      });
    }
  }

  async function deleteWorkout() {
    if (!workout || deleting) return;

    setDeleting(true);
    const { error } = await supabase
      .from("workouts")
      .delete()
      .eq("id", workout.id)
      .eq("user_id", workout.user_id);

    if (error) {
      console.log("Delete workout error:", error);
      setDeleting(false);
      showAlert({
        title: "Delete Failed",
        message: "Could not delete this workout. Please try again.",
        danger: true,
      });
      return;
    }

    router.back();
  }

  function confirmDeleteWorkout() {
    if (deleting) return;

    showAlert({
      title: "Delete Workout?",
      message:
        "This permanently deletes the workout and all of its logged sets.",
      confirmText: "Delete Workout",
      cancelText: "Cancel",
      danger: true,
      onConfirm: () => void deleteWorkout(),
    });
  }

  async function confirmExport() {
    if (!exportAction) return;

    const action = exportAction;
    setExportAction(null);

    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });

    await exportWorkoutImage(action);
  }

  async function exportWorkoutImage(type: "save" | "share") {
    try {
      if (!exportRef.current || exporting) return;

      setExporting(true);

      const uri = await captureRef(exportRef.current, {
        format: "png",
        quality: 1,
        result: "tmpfile",
      });

      if (type === "save") {
        const permission = await MediaLibrary.requestPermissionsAsync(false, [
          "photo",
        ]);

        if (!permission.granted) {
          setExporting(false);

          showAlert({
            title: "Permission Required",
            message:
              "Please allow photo library access to save your workout summary.",
            danger: true,
          });

          return;
        }

        await MediaLibrary.saveToLibraryAsync(uri);

        showAlert({
          title: "Saved",
          message: "Workout summary saved to gallery.",
        });
      } else {
        const canShare = await Sharing.isAvailableAsync();

        if (!canShare) {
          setExporting(false);

          showAlert({
            title: "Sharing Unavailable",
            message: "Sharing is not available here.",
            danger: true,
          });

          return;
        }

        await Sharing.shareAsync(uri, {
          mimeType: "image/png",
          dialogTitle: "Share Workout Summary",
        });
      }

      setExporting(false);
    } catch (error) {
      console.log("Export workout image error:", error);
      setExporting(false);

      showAlert({
        title: "Export Failed",
        message: "Something went wrong while exporting workout summary.",
        danger: true,
      });
    }
  }

  async function saveEditedSet(set: CompletedSet) {
    if (!editing || !workout || setSaveLock.current) return;
    setSaveLock.current = true;
    setSavingSet(true);
    setSetSaveError("");
    const values = { reps: Number(set.reps), weight_kg: Number(set.weight_kg), rest_seconds: set.rest_seconds ? Number(set.rest_seconds) : null,
      set_tracking: set.set_tracking };
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session || !(await updateTrackedWorkoutSet(supabase, session.user.id, workout.id, editing.id, values))) {
        throw new Error();
      }
      setSets((current) => current.map((row) => row.id === editing.id ? { ...row, ...values } : row));
      setEditing(undefined);
    } catch {
      setSetSaveError("Could not save the set. Try again.");
    } finally {
      setSaveLock.current = false;
      setSavingSet(false);
    }
  }

  const loadWorkoutDetails = useCallback(async () => {
    if (!id) return;

    setLoading(true);

    const [{ data: workoutData, error: workoutError }, { data: setData }] =
      await Promise.all([
        supabase.from("workouts").select("*").eq("id", id).single(),

        supabase
          .from("workout_sets")
          .select("*")
          .eq("workout_id", id)
          .order("exercise_id", { ascending: true })
          .order("set_number", { ascending: true }),
      ]);

    if (workoutError || !workoutData) {
      console.log("Load workout details error:", workoutError);
      setWorkout(null);
      setSets([]);
      setLoading(false);
      return;
    }

    const currentWorkout = workoutData as Workout;
    setSessionTheme(currentWorkout.workout_type);

    const workoutSets = (setData || []) as WorkoutSet[];

    const exerciseIds = Array.from(
      new Set(workoutSets.map((set) => set.exercise_id)),
    );

    let exerciseRows: Exercise[] = [];

    if (exerciseIds.length > 0) {
      const { data: exercises } = await supabase
        .from("exercises")
        .select("id, name, muscle_group")
        .in("id", exerciseIds);

      exerciseRows = (exercises || []) as Exercise[];
    }

    const mappedSets: DisplaySet[] = workoutSets.map((set) => {
      const exercise = exerciseRows.find((item) => item.id === set.exercise_id);

      return {
        ...set,
        exercise_name: exercise?.name || "Unknown Exercise",
        muscle_group: exercise?.muscle_group || null,
      };
    });

    setWorkout(currentWorkout);
    setSets(mappedSets);
    setLoading(false);
  }, [id, setSessionTheme]);

  useFocusEffect(
    useCallback(() => {
      if (currentSplit) {
        setSessionTheme(currentSplit);
      }

      void loadWorkoutDetails();

      return () => {
        setSessionTheme("default");
      };
    }, [currentSplit, loadWorkoutDetails, setSessionTheme]),
  );

  const themedAlert = (
    <ThemedAlert
      visible={alertOpen}
      title={alertTitle}
      message={alertMessage}
      confirmText={alertConfirmText}
      cancelText={alertCancelText}
      danger={alertDanger}
      onClose={() => setAlertOpen(false)}
      onConfirm={() => {
        setAlertOpen(false);

        if (alertOnConfirm) {
          alertOnConfirm();
        }
      }}
    />
  );

  if (loading) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.colors.background,
          justifyContent: "center",
        }}
      >
        <Stack.Screen
          options={{
            headerShown: true,
            headerShadowVisible: false,
            headerBackVisible: false,
            headerTitle: "",
            headerStyle: {
              backgroundColor: theme.colors.surface,
            },
            headerTintColor: theme.colors.text,
            headerLeft: () => (
              <Pressable
                onPress={handleClosePress}
                style={{
                  width: 42,
                  height: 42,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <X size={30} color={theme.colors.text} />
              </Pressable>
            ),
          }}
        />

        <ActivityIndicator color={theme.colors.primary} />

        {themedAlert}
      </View>
    );
  }

  if (!workout) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.colors.background,
          justifyContent: "center",
          alignItems: "center",
          padding: 24,
        }}
      >
        <Stack.Screen
          options={{
            headerShown: true,
            headerShadowVisible: false,
            headerBackVisible: false,
            headerTitle: "",
            headerStyle: {
              backgroundColor: theme.colors.surface,
            },
            headerTintColor: theme.colors.text,
            headerLeft: () => (
              <Pressable
                onPress={handleClosePress}
                style={{
                  width: 42,
                  height: 42,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <X size={30} color={theme.colors.text} />
              </Pressable>
            ),
          }}
        />

        <Text
          style={{
            fontSize: 18,
            fontWeight: "900",
            color: theme.colors.text,
          }}
        >
          Workout not found
        </Text>

        <Pressable
          onPress={handleClosePress}
          style={{
            marginTop: 18,
            backgroundColor: theme.colors.primaryFill,
            paddingHorizontal: 20,
            paddingVertical: 12,
            borderRadius: 999,
          }}
        >
          <Text style={{ color: theme.colors.textInverse, fontWeight: "900" }}>
            Go Back
          </Text>
        </Pressable>

        {themedAlert}
      </View>
    );
  }

  const recovery = RECOVERY_METRICS.filter(({ key }) => typeof workout[key] === "number");

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          headerShadowVisible: false,
          headerBackVisible: false,
          headerTitle: "",
          headerStyle: {
            backgroundColor: theme.colors.surface,
          },
          headerTintColor: theme.colors.text,
          headerLeft: () => (
            <Pressable
              onPress={handleClosePress}
              style={{
                width: 42,
                height: 42,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <X size={30} color={theme.colors.text} />
            </Pressable>
          ),
          headerRight: () => (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
              }}
            >
              <Pressable
                onPress={copyWorkoutDetails}
                disabled={exporting}
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 21,
                  backgroundColor: theme.colors.background,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: exporting ? 0.5 : 1,
                }}
              >
                <Copy size={20} color={theme.colors.text} />
              </Pressable>

              <Pressable
                onPress={() => openExportCustomizer("share")}
                disabled={exporting}
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 21,
                  backgroundColor: theme.colors.background,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: exporting ? 0.5 : 1,
                }}
              >
                <Share2 size={20} color={theme.colors.text} />
              </Pressable>

              <Pressable
                onPress={() => openExportCustomizer("save")}
                disabled={exporting}
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 21,
                  backgroundColor: theme.colors.primaryFill,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: exporting ? 0.5 : 1,
                }}
              >
                <Download size={20} color={theme.colors.textInverse} />
              </Pressable>
            </View>
          ),
        }}
      />

      <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
        <FlatList
          style={{ flex: 1, backgroundColor: theme.colors.background }}
          data={allExercises}
          keyExtractor={(item) => item.exercise_id}
          removeClippedSubviews={false}
          contentContainerStyle={{ padding: 16, paddingBottom: 20 }}
          ListHeaderComponent={
            <View>
              <View
                ref={exportRef}
                collapsable={false}
                style={{
                  backgroundColor: theme.mode === "dark" ? "#111827" : "#F8FAFC",
                  borderRadius: 24,
                  overflow: "hidden",
                }}
              >
                <ImageBackground
                  source={
                    exportBackgroundUri ? { uri: exportBackgroundUri } : undefined
                  }
                  resizeMode="cover"
                  style={{
                    minHeight: 520,
                    padding: 22,
                    justifyContent: "space-between",
                  }}
                >
                  <View
                    style={{
                      position: "absolute",
                      top: 0,
                      right: 0,
                      bottom: 0,
                      left: 0,
                      backgroundColor: exportBackgroundUri
                        ? "rgba(0,0,0,0.45)"
                        : theme.colors.background,
                    }}
                  />
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                    }}
                  >
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 34,
                        fontWeight: "900",
                        color: exportBackgroundUri ? "#FFFFFF" : theme.colors.text,
                      }}
                    >
                      {formatWorkoutType(workout.workout_type)}
                    </Text>

                    <Text
                      style={{
                        color: exportBackgroundUri
                          ? "rgba(255,255,255,0.78)"
                          : theme.colors.textMuted,
                        marginTop: 4,
                        fontWeight: "700",
                      }}
                    >
                      {formatDate(workout.workout_date)}
                    </Text>
                    {workout.calories_burned != null && (
                      <Text style={{ color: exportBackgroundUri ? "#FFFFFF" : theme.colors.textMuted, marginTop: 4 }}>
                        Estimated active calories · {workout.calories_burned} kcal
                      </Text>
                    )}
                  </View>

                  <Text
                    style={{
                      color: exportBackgroundUri ? "#FFFFFF" : theme.colors.primary,
                      fontSize: 13,
                      fontWeight: "900",
                    }}
                  >
                    mxrvs
                  </Text>
                </View>

                <View
                  style={{
                    backgroundColor: theme.colors.primaryFill,
                    borderRadius: 20,
                    padding: 18,
                    marginTop: 20,
                  }}
                >
                  <Text style={{ color: theme.colors.textInverse }}>
                    Total Volume
                  </Text>

                  <Text
                    style={{
                      color: theme.colors.textInverse,
                      fontSize: 34,
                      fontWeight: "900",
                      marginTop: 6,
                    }}
                  >
                    {(exportTotalVolume || 0).toLocaleString()} kg
                  </Text>

                  <Text
                    style={{ color: theme.colors.textInverse, marginTop: 8 }}
                  >
                    {exportTotalReps} reps across {exportSets.length} sets
                  </Text>
                </View>

                <View
                  style={{
                    flexDirection: "row",
                    gap: 8,
                    marginTop: 12,
                  }}
                >
                  <ExportStat label="Sets" value={`${exportSets.length}`} />
                  <ExportStat label="Reps" value={`${exportTotalReps}`} />
                  <ExportStat
                    label="Exercises"
                    value={`${exportExerciseCount}`}
                  />
                </View>

                <Text
                  style={{
                    marginTop: 28,
                    textAlign: "center",
                    color: exportBackgroundUri
                      ? "rgba(255,255,255,0.78)"
                      : theme.colors.textMuted,
                    fontWeight: "800",
                  }}
                >
                  Logged with mxrvs
                </Text>
                </ImageBackground>

                <ExportBackgroundPicker
                  action={exportAction}
                  exporting={exporting}
                  selectedUri={exportBackgroundUri}
                  visible={Boolean(exportAction)}
                  onClose={() => setExportAction(null)}
                  onExport={confirmExport}
                  onSelect={setExportBackgroundUri}
                />

                {showExportDetails && (
                  <>

                <Text
                  style={{
                    fontSize: 18,
                    fontWeight: "900",
                    marginTop: 22,
                    marginBottom: 10,
                    color: theme.colors.text,
                  }}
                >
                  Exercises
                </Text>

                {groupedExercises.length === 0 ? (
                  <Text style={{ color: theme.colors.textMuted }}>
                    No exercises found.
                  </Text>
                ) : (
                  groupedExercises.map((exercise) => (
                    <View
                      key={exercise.exercise_id}
                      style={{
                        backgroundColor: theme.colors.surface,
                        borderRadius: 16,
                        padding: 14,
                        borderWidth: 1,
                        borderColor: theme.colors.border,
                        marginBottom: 10,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          justifyContent: "space-between",
                          gap: 12,
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              fontWeight: "900",
                              fontSize: 16,
                              color: theme.colors.text,
                            }}
                          >
                            {exercise.exercise_name}
                          </Text>

                          <Text
                            style={{
                              color: theme.colors.textMuted,
                              marginTop: 3,
                              textTransform: "capitalize",
                            }}
                          >
                            {formatMuscleGroup(exercise.muscle_group)}
                          </Text>
                        </View>

                        <View style={{ alignItems: "flex-end" }}>
                          <Text
                            style={{
                              color: theme.colors.text,
                              fontWeight: "900",
                            }}
                          >
                            {exercise.sets.length} sets
                          </Text>

                          <Text
                            style={{
                              color: theme.colors.textMuted,
                              marginTop: 3,
                              fontSize: 12,
                            }}
                          >
                            {exercise.totalVolume.toLocaleString()} kg
                          </Text>
                        </View>
                      </View>

                      <View style={{ marginTop: 12, gap: 8 }}>
                        {exercise.sets.map((set) => {
                          const setVolume =
                            setVolumeKg(set);

                          return (
                            <View
                              key={set.id}
                              style={{
                                flexDirection: "row",
                                justifyContent: "space-between",
                                alignItems: "center",
                                backgroundColor: theme.colors.surfaceAlt,
                                borderRadius: 12,
                                paddingVertical: 8,
                                paddingHorizontal: 10,
                                gap: 10,
                              }}
                            >
                              <Text
                                style={{
                                  color: theme.colors.text,
                                  fontWeight: "900",
                                  width: 48,
                                }}
                              >
                                Set {set.set_number}
                              </Text>

                              <Text
                                style={{
                                  color: theme.colors.textMuted,
                                  flex: 1,
                                }}
                              >
                                {describeWorkoutSet(set)}
                              </Text>

                              <Text
                                style={{
                                  color: theme.colors.text,
                                  fontWeight: "900",
                                }}
                              >
                                {setVolume.toLocaleString()} kg
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  ))
                )}

                <Text
                  style={{
                    marginTop: 10,
                    textAlign: "center",
                    color: theme.colors.textMuted,
                    fontWeight: "800",
                  }}
                >
                  Logged with mxrvs
                </Text>
                  </>
                )}
              </View>

              {recovery.length > 0 ? (
                <View
                  style={{
                    backgroundColor: theme.colors.surface,
                    borderRadius: 16,
                    padding: 16,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    marginTop: 18,
                  }}
                >
                  <Text
                    style={{
                      color: theme.colors.text,
                      fontWeight: "900",
                      fontSize: 18,
                    }}
                  >
                    Recovery Check-in
                  </Text>
                  <View style={reviewStyles.recovery}>
                    {recovery.map(({ key, label }) => (
                      <MiniStat label={label} value={`${workout[key]}/5`} key={key} />
                    ))}
                  </View>
                </View>
              ) : null}

              <Text
                style={{
                  fontSize: 18,
                  fontWeight: "900",
                  marginTop: 24,
                  marginBottom: 10,
                  color: theme.colors.text,
                }}
              >
                Exercises ({allExercises.length})
              </Text>
            </View>
          }
          ListEmptyComponent={
            <View
              style={{
                backgroundColor: theme.colors.surface,
                borderRadius: 16,
                padding: 20,
                alignItems: "center",
                borderWidth: 1,
                borderColor: theme.colors.border,
              }}
            >
              <Text style={{ color: theme.colors.textMuted }}>
                No sets found.
              </Text>
            </View>
          }
          ListFooterComponent={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete workout"
              disabled={deleting}
              onPress={confirmDeleteWorkout}
              style={{
                minHeight: 52,
                borderRadius: 18,
                borderWidth: 1,
                borderColor: theme.colors.danger ?? "#ef4444",
                alignItems: "center",
                justifyContent: "center",
                flexDirection: "row",
                gap: 10,
                marginTop: 14,
                opacity: deleting ? 0.55 : 1,
              }}
            >
              {deleting ? (
                <ActivityIndicator color={theme.colors.danger ?? "#ef4444"} />
              ) : (
                <Trash2
                  size={20}
                  color={theme.colors.danger ?? "#ef4444"}
                />
              )}
              <Text
                style={{
                  color: theme.colors.danger ?? "#ef4444",
                  fontWeight: "900",
                  fontSize: 16,
                }}
              >
                {deleting ? "Deleting..." : "Delete Workout"}
              </Text>
            </Pressable>
          }
          renderItem={({ item }) => (
            <View style={[reviewStyles.exercise, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
              <Text accessibilityRole="header" style={[reviewStyles.exerciseTitle, { color: theme.colors.text }]}>
                {item.exercise_name}
              </Text>
              <Text style={{ color: theme.colors.textMuted }}>
                {formatMuscleGroup(item.muscle_group)} ? {item.totalVolume.toLocaleString()} kg volume
              </Text>
              <View style={reviewStyles.setRow} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                {["Set", "Reps and load", "Rest"].map((label) => (
                  <Text key={label} style={[reviewStyles.setCell, { color: theme.colors.textMuted }]}>{label}</Text>
                ))}
              </View>
              {item.sets.map((set) => (
                <View key={set.id} style={{ borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.colors.border }}>
                  <View style={reviewStyles.setRow}>
                    <Text style={{ color: theme.colors.text }}>{set.set_number}</Text>
                    <Text style={{ color: theme.colors.text, flex: 1 }}>
                      {describeWorkoutSet(set)}{!set.set_tracking && " · Legacy logging"}
                    </Text>
                    <Text style={{ color: theme.colors.text }}>{formatRest(set.rest_seconds)}</Text>
                  </View>
                  {set.set_tracking?.version === 1 && (
                    <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${set.exercise_name} set ${set.set_number}`}
                      onPress={() => { setSetSaveError(""); setEditing(set); }}
                      style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-end", paddingHorizontal: 12 }}>
                      <Text style={{ color: theme.colors.primary, fontWeight: "700" }}>Edit</Text>
                    </Pressable>
                  )}
                </View>
              ))}
            </View>
          )}
        />

        {editing && <ExerciseSessionModal visible exercise={editingExercise} initialSet={editing} saving={savingSet}
          saveError={setSaveError} startingSetNumber={editing.set_number} nextSetNumber={editing.set_number}
          isResting={false} restRemaining={0} onClose={() => { if (!setSaveLock.current) setEditing(undefined); }}
          onSkipRest={() => undefined} onCompleteSet={(set) => void saveEditedSet(set)} />}
        {themedAlert}
      </View>
    </>
  );
}

const reviewStyles = StyleSheet.create({
  exercise: { borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 10 },
  exerciseTitle: { fontWeight: "900", fontSize: 16, marginBottom: 2 },
  recovery: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  setRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8 },
  setCell: { flex: 1, fontVariant: ["tabular-nums"] },
});

function MiniStat({ label, value }: { label: string; value: string }) {
  const theme = useTheme();

  return (
    <View
      style={{
        backgroundColor: theme.colors.surfaceAlt,
        borderRadius: 10,
        paddingVertical: 6,
        paddingHorizontal: 8,
      }}
    >
      <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
        {label}
      </Text>

      <Text style={{ fontWeight: "900", color: theme.colors.text }}>
        {value}
      </Text>
    </View>
  );
}

function ExportStat({ label, value }: { label: string; value: string }) {
  const theme = useTheme();

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.colors.surface,
        borderRadius: 14,
        padding: 12,
        borderWidth: 1,
        borderColor: theme.colors.border,
      }}
    >
      <Text style={{ fontSize: 11, color: theme.colors.textMuted }}>
        {label}
      </Text>

      <Text
        style={{
          fontWeight: "900",
          color: theme.colors.text,
          marginTop: 4,
        }}
      >
        {value}
      </Text>
    </View>
  );
}
