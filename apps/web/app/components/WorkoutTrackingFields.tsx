"use client";

import {
  normalizeTracking, TRACKING_MODES, trackingDefaults, type SetTrackingConfig, type TrackingMode,
} from "../../../mobile/lib/workoutSetTracking";

export default function WorkoutTrackingFields({ config, onChange }: {
  config: SetTrackingConfig; onChange: (config: SetTrackingConfig) => void;
}) {
  return (
    <div className="grid two-col">
      <div className="field">
        <label htmlFor="tracking-mode">Tracking mode</label>
        <select className="input" id="tracking-mode" value={config.mode}
          onChange={(event) => onChange(trackingDefaults(event.target.value as TrackingMode))}>
          {Object.entries(TRACKING_MODES).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        </select>
      </div>
      {config.mode !== "standard" && <>
        <div className="field">
          <label htmlFor="tracking-dumbbells">Dumbbells held</label>
          <select className="input" id="tracking-dumbbells" value={config.dumbbells}
            onChange={(event) => onChange(normalizeTracking({ ...config, dumbbells: Number(event.target.value) as SetTrackingConfig["dumbbells"] }))}>
            <option value={0}>None</option><option value={1}>One</option><option value={2}>Two</option>
          </select>
        </div>
        {config.mode === "unilateral" && config.dumbbells === 2 &&
          <div className="field">
            <label htmlFor="tracking-load">Load used per rep</label>
            <select className="input" id="tracking-load" value={config.load_rule}
              onChange={(event) => onChange({ ...config, load_rule: event.target.value as SetTrackingConfig["load_rule"] })}>
              <option value="all_held">Both dumbbells</option><option value="working_dumbbell">Working dumbbell only</option>
            </select>
          </div>}
        {config.dumbbells > 0 &&
          <div className="field">
            <label htmlFor="tracking-weight">Weight entry</label>
            <select className="input" id="tracking-weight" value={config.weight_input}
              onChange={(event) => onChange({ ...config, weight_input: event.target.value as SetTrackingConfig["weight_input"] })}>
              <option value="combined">Combined dumbbell weight</option><option value="per_dumbbell">Weight per dumbbell</option>
            </select>
          </div>}
        {config.mode === "unilateral" &&
          <div className="field">
            <label htmlFor="tracking-reps">Rep entry</label>
            <select className="input" id="tracking-reps" value={config.rep_input}
              onChange={(event) => onChange({ ...config, rep_input: event.target.value as SetTrackingConfig["rep_input"] })}>
              <option value="per_side">Reps per side</option><option value="combined">Combined reps</option>
              <option value="separate">Separate left and right reps</option>
            </select>
          </div>}
      </>}
    </div>
  );
}
