"use client";

import { WEIGH_IN_CONDITIONS, WEIGH_IN_NOTES_LIMIT, type WeighInContext } from "../../../mobile/lib/weighIn";

export default function WeighInFields({ initial, disabled }: { initial?: WeighInContext; disabled: boolean }) {
  return (
    <fieldset className="stack fitness-phase-fields weigh-in-fields" disabled={disabled}>
      <legend>Weigh-in conditions (required)</legend>
      {WEIGH_IN_CONDITIONS.map(({ key, label, yes, no }) => (
        <fieldset key={key} className="fitness-phase-fields">
          <legend>{label}</legend>
          <div className="chips">
            {([true, false] as const).map((value) => (
              <label key={String(value)} className="chip">
                <input type="radio" name={key} value={String(value)} defaultChecked={initial?.[key] === value} required />
                {value ? yes : no}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <label className="field">Additional notes (optional)
        <textarea className="input" rows={2} maxLength={WEIGH_IN_NOTES_LIMIT} name="weigh_in_notes"
          defaultValue={initial?.weigh_in_notes ?? ""} />
      </label>
    </fieldset>
  );
}
