import { KeyboardFormInput } from "@/components/KeyboardForm";
import { PHASE_LABELS, type PhaseDraft } from "@/lib/fitnessPhases";
import {
  describeMacroBalance, formatMacroValue, MACRO_METHODS, MACRONUTRIENTS, type MacroMethod, type MacroPlan,
} from "@/lib/macronutrients";
import { useTheme } from "@/lib/theme";
import type { MacroPlanner } from "@/lib/useMacroPlanner";
import { Pressable, StyleSheet, Text, View } from "react-native";

export function MacroBreakdown({ plan }: { plan: MacroPlan }) {
  const { colors } = useTheme();
  const palette = { protein: colors.primary, carbs: colors.success, fat: colors.warning };
  const { energyBalance, totals } = describeMacroBalance(plan);
  return (
    <View style={styles.group}>
      <Text style={{ color: colors.textMuted }}>{energyBalance}</Text>
      <View accessible={false} style={[styles.distribution, { backgroundColor: colors.surfaceAlt }]}>
        {plan.rows.map((row) => <View key={row.key} style={{ flexBasis: 0, flexGrow: row.kcal, backgroundColor: palette[row.key] }} />)}
      </View>
      <View style={styles.line}>
        <Text style={[styles.macro, { color: colors.textMuted }]}>Macro</Text>
        {["Grams", "kcal", "%", "g/kg"].map((unit) => <Text key={unit} style={[styles.cell, { color: colors.textMuted }]}>{unit}</Text>)}
      </View>
      {plan.rows.map((row) => <View key={row.key} accessible
        accessibilityLabel={`${row.label}, ${formatMacroValue(row.grams)} grams, ${formatMacroValue(row.kcal)} calories, ${formatMacroValue(row.percent)} percent, ${formatMacroValue(row.perKg)} grams per kilogram`}
        style={[styles.line, { borderTopWidth: 1, borderTopColor: colors.border }]}>
        <View style={[styles.macro, styles.legend]}>
          <View style={[styles.dot, { backgroundColor: palette[row.key] }]} />
          <Text style={[styles.macroName, { color: colors.text }]}>{row.label}</Text>
        </View>
        {[row.grams, row.kcal, row.percent, row.perKg].map((value, index) =>
          <Text key={index} style={[styles.cell, { color: colors.text }]}>{formatMacroValue(value)}</Text>)}
      </View>)}
      <Text style={{ color: colors.text }}>{totals}</Text>
      {plan.assumptions.map((assumption) => <Text key={assumption} style={{ color: colors.textMuted }}>{assumption}</Text>)}
    </View>
  );
}

export function MacroPlanFields({ draft, planner, disabled }: { draft: PhaseDraft; planner: MacroPlanner; disabled: boolean }) {
  const { colors } = useTheme();
  const grams = { protein: draft.target_protein_g, carbs: draft.target_carbs_g, fat: draft.target_fat_g };

  function number(label: string, value: string, change: (next: string) => void, readOnly = false, signed = false) {
    return (
      <View key={label} style={styles.field}>
        <Text style={{ color: colors.text, fontWeight: "700" }}>{label}</Text>
        <KeyboardFormInput accessibilityLabel={label} value={value} onChangeText={change}
          editable={!disabled && !readOnly} keyboardType={signed ? "default" : "decimal-pad"}
          style={[styles.input, { color: colors.text, backgroundColor: colors.surfaceAlt, borderColor: colors.border }]} />
      </View>
    );
  }

  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={{ color: colors.text, fontSize: 18, fontWeight: "900" }}>Macronutrient breakdown</Text>
      <Text style={{ color: colors.textMuted }}>{PHASE_LABELS[draft.phase]}</Text>
      <View style={styles.methods}>
        {(Object.entries(MACRO_METHODS) as [MacroMethod, string][]).map(([key, label]) => {
          const selected = planner.method === key;
          return <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled }} disabled={disabled}
            onPress={() => planner.changeMethod(key)} style={[styles.input, styles.method,
              { borderColor: selected ? colors.primary : colors.border, backgroundColor: colors.surfaceAlt }]}>
            <Text style={{ color: selected ? colors.primary : colors.text, fontWeight: "700" }}>{label}</Text>
          </Pressable>;
        })}
      </View>
      {number("Reference weight (kg)", planner.referenceWeight, planner.setReference)}
      {number("Estimated TDEE (optional)", planner.tdee, planner.changeTdee)}
      {planner.method !== "grams" && number("Calorie adjustment (+/− kcal/day)", planner.adjustment, planner.changeAdjustment, false, true)}
      {number("Calories (kcal/day)", planner.calorieText, planner.changeCalories, planner.method === "grams")}
      {planner.method === "grams" && MACRONUTRIENTS.map(({ key, label }) => number(`${label} (g/day)`, grams[key], (value) => planner.changeGrams(key, value)))}
      {planner.method === "percentages" && MACRONUTRIENTS.map(({ key, label }) =>
        number(`${label} (%)`, planner.percentages[key], (value) => planner.setPercentages((current) => ({ ...current, [key]: value }))))}
      {planner.method === "per_kg" && (["protein", "fat"] as const).map((key) =>
        number(`${key === "protein" ? "Protein" : "Fat"} (g/kg)`, planner.rates[key], (value) => planner.setRates((current) => ({ ...current, [key]: value }))))}
      {planner.plan ? <MacroBreakdown plan={planner.plan} /> : <Text style={{ color: colors.textMuted }}>{planner.problem}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 9 },
  distribution: { height: 8, borderRadius: 8, overflow: "hidden", flexDirection: "row" },
  line: { flexDirection: "row", alignItems: "center", gap: 3, paddingVertical: 5 },
  macro: { flex: 1.9, fontWeight: "700", fontSize: 12 },
  legend: { flexDirection: "row", alignItems: "center", gap: 3 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  macroName: { flexShrink: 1, fontWeight: "700", fontSize: 12 },
  cell: { flex: 1, fontSize: 12, textAlign: "right" },
  field: { gap: 5 },
  input: { borderWidth: 1, borderRadius: 10, minHeight: 44, paddingHorizontal: 10 },
  methods: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  method: { justifyContent: "center", paddingVertical: 5 },
});
