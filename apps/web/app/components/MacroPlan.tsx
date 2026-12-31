"use client";

import { PHASE_LABELS, type PhaseDraft } from "../../../mobile/lib/fitnessPhases";
import {
  describeMacroBalance, formatMacroValue, MACRO_METHODS, MACRONUTRIENTS, type MacroMethod, type MacroPlan,
} from "../../../mobile/lib/macronutrients";
import type { MacroPlanner } from "../../../mobile/lib/useMacroPlanner";

export function MacroBreakdown({ plan }: { plan: MacroPlan }) {
  const { energyBalance, totals } = describeMacroBalance(plan);
  return (
    <div className="stack macro-breakdown">
      <p className="muted">{energyBalance}</p>
      <div className="macro-distribution" aria-hidden="true">
        {plan.rows.map((row) => <span key={row.key} className={`macro-${row.key}`} style={{ flexGrow: row.kcal }} />)}
      </div>
      <table aria-label="Macronutrient breakdown">
        <thead><tr><th scope="col">Macro</th><th scope="col">Grams</th><th scope="col">kcal</th><th scope="col">%</th><th scope="col">g/kg</th></tr></thead>
        <tbody>{plan.rows.map((row) => (
          <tr key={row.key}><th scope="row"><span className={`macro-dot macro-${row.key}`} />{row.label}</th>
            {[row.grams, row.kcal, row.percent, row.perKg].map((value, index) => <td key={index}>{formatMacroValue(value)}</td>)}</tr>
        ))}</tbody>
      </table>
      <p>{totals}</p>
      {plan.assumptions.map((assumption) => <p key={assumption} className="muted">{assumption}</p>)}
    </div>
  );
}

export function MacroPlanFields({ draft, planner }: { draft: PhaseDraft; planner: MacroPlanner }) {
  const gramValues = { protein: draft.target_protein_g, carbs: draft.target_carbs_g, fat: draft.target_fat_g };
  const number = (label: string, value: string, change: (next: string) => void, readOnly = false) => (
    <label key={label}>{label}<input className="input" type="number" step="any" value={value} readOnly={readOnly}
      onChange={(event) => change(event.target.value)} /></label>
  );
  return (
    <section className="stack" aria-labelledby="phase-macros-title">
      <div className="row between wrap"><h3 id="phase-macros-title">Macronutrient breakdown</h3><span className="muted">{PHASE_LABELS[draft.phase]}</span></div>
      <div className="grid two-col">
        <label>Calculation method<select className="input" value={planner.method} onChange={(event) => planner.changeMethod(event.target.value as MacroMethod)}>
          {Object.entries(MACRO_METHODS).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select></label>
        {number("Reference weight (kg)", planner.referenceWeight, planner.setReference)}
        {number("Estimated TDEE (optional)", planner.tdee, planner.changeTdee)}
        {planner.method !== "grams" && number("Calorie adjustment (+/− kcal/day)", planner.adjustment, planner.changeAdjustment)}
        {number("Calories (kcal/day)", planner.calorieText, planner.changeCalories, planner.method === "grams")}
        {planner.method === "grams" && MACRONUTRIENTS.map(({ key, label }) =>
          number(`${label} (g/day)`, gramValues[key], (value) => planner.changeGrams(key, value)))}
        {planner.method === "percentages" && MACRONUTRIENTS.map(({ key, label }) =>
          number(`${label} (%)`, planner.percentages[key], (value) => planner.setPercentages((current) => ({ ...current, [key]: value }))))}
        {planner.method === "per_kg" && (["protein", "fat"] as const).map((key) =>
          number(`${key === "protein" ? "Protein" : "Fat"} (g/kg)`, planner.rates[key], (value) => planner.setRates((current) => ({ ...current, [key]: value }))))}
      </div>
      {planner.plan ? <MacroBreakdown plan={planner.plan} /> : <p className="muted">{planner.problem}</p>}
    </section>
  );
}
