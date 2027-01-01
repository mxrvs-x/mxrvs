import { Pressable, Text, View } from "react-native";
import { useTheme } from "@/lib/theme";
import { normalizeTracking, TRACKING_MODES, trackingDefaults, type SetTrackingConfig, type TrackingMode } from "@/lib/workoutSetTracking";

export default function WorkoutTrackingFields({ config, onChange }: {
  config: SetTrackingConfig; onChange: (config: SetTrackingConfig) => void;
}) {
  const { colors, radius } = useTheme();
  function choices<T extends string | number>(label: string, selected: T, options: readonly (readonly [T, string])[], pick: (value: T) => void) {
    return (
      <View style={{ gap: 6 }}>
        <Text style={{ color: colors.text, fontWeight: "700" }}>{label}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {options.map(([value, title]) => (
            <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: value === selected }}
              onPress={() => pick(value)} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 10,
                borderWidth: 1, borderColor: value === selected ? colors.primary : colors.border, borderRadius: radius.lg }}>
              <Text style={{ color: value === selected ? colors.primary : colors.text }}>{title}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      {choices("Tracking mode", config.mode, Object.entries(TRACKING_MODES) as [TrackingMode, string][],
        (mode) => onChange(trackingDefaults(mode)))}
      {config.mode !== "standard" && <>
        {choices("Dumbbells held", config.dumbbells, [[0, "None"], [1, "One"], [2, "Two"]],
          (dumbbells) => onChange(normalizeTracking({ ...config, dumbbells })))}
        {config.mode === "unilateral" && config.dumbbells === 2 && choices("Load used per rep", config.load_rule,
          [["all_held", "Both dumbbells"], ["working_dumbbell", "Working dumbbell only"]],
          (load_rule) => onChange({ ...config, load_rule }))}
        {config.dumbbells > 0 && choices("Weight entry", config.weight_input,
          [["combined", "Combined weight"], ["per_dumbbell", "Per dumbbell"]],
          (weight_input) => onChange({ ...config, weight_input }))}
        {config.mode === "unilateral" && choices("Rep entry", config.rep_input,
          [["per_side", "Per side"], ["combined", "Combined reps"], ["separate", "Left and right"]],
          (rep_input) => onChange({ ...config, rep_input }))}
      </>}
    </View>
  );
}
