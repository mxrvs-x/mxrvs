"use client";

import { BarChart3, Pencil, Ruler, Scale, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import ReportTabs from "@/app/components/ReportTabs";
import RecordsTable from "@/app/components/RecordsTable";
import Pagination from "@/app/components/Pagination";
import { useWebAccountId } from "@/lib/webAccount";
import AccountSettings from "@/app/components/AccountSettings";
import PersonalInformation from "@/app/components/PersonalInformation";
import { BMI_NOTE, calculateBmi, validBodyFat, validHeight, validWeight } from "../../../../mobile/lib/personalFitness";
import { missingWeighInConditions, WEIGH_IN_CONDITIONS, weighInDetails, type WeighInContext } from "../../../../mobile/lib/weighIn";
import FitnessPhases from "@/app/components/FitnessPhases";
import WeighInFields from "@/app/components/WeighInFields";
import {
  BodyWeightLog,
  emptyProfile,
  formatDate,
  Modal,
  toDateKey,
  useLocalState,
  WeightChart,
} from "@/app/components/shared";
import {
  getWebUser,
  loadWebProfile,
  saveWebHeight,
  saveWebWeightLog,
  signOutWeb,
  type SyncState,
} from "@/lib/webData";
import { appAlert, appConfirm, appToast } from "@/lib/sweetAlert";

const PAGE_SIZE = 10;

function formatNumber(value?: number | null, unit = "") {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "--";
  return `${Number(value).toFixed(Number(value) % 1 === 0 ? 0 : 1)}${unit}`;
}

export default function ProfilePage() {
  const userId = useWebAccountId();
  const router = useRouter();
  const [profile, setProfile] = useLocalState("mxrvs-web-profile", emptyProfile);
  const [weightEditor, setWeightEditor] = useState<{ date: string; log?: BodyWeightLog; existing?: BodyWeightLog } | null>(null);
  const [weightDetails, setWeightDetails] = useState<BodyWeightLog | null>(null);
  const [savingWeight, setSavingWeight] = useState(false);
  const weightOperation = useRef(false);
  const [heightModalOpen, setHeightModalOpen] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>("local");
  const [weightPage, setWeightPage] = useState(1);

  useEffect(() => {
    let active = true;
    let revision = 0;

    function refreshMeasurements() {
      const request = ++revision;
      void loadWebProfile(emptyProfile, userId).then((data) => {
        if (!active || request !== revision) return;
        if (!data) {
          if (request === 1) void appAlert("Profile Load Failed", "Could not load your profile from Supabase.", "error");
          return;
        }
        setProfile(data);
        setSyncState("supabase");
      });
    }
    refreshMeasurements();
    window.addEventListener("focus", refreshMeasurements);

    return () => {
      active = false;
      window.removeEventListener("focus", refreshMeasurements);
    };
  }, [setProfile, userId]);

  useEffect(() => {
    let active = true;
    function refreshEmail() {
      void getWebUser().then((user) => {
        const email = user?.email;
        if (active && user?.id === userId && email) {
          setProfile((current) => current.email === email ? current : { ...current, email });
        }
      }).catch(() => {});
    }
    window.addEventListener("focus", refreshEmail);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshEmail);
    };
  }, [setProfile, userId]);

  const recentLogs = useMemo(() => {
    return [...profile.weightLogs].filter((log) => log.date <= toDateKey())
      .sort((a, b) => b.logged_at.localeCompare(a.logged_at));
  }, [profile.weightLogs]);
  const latestLog = recentLogs.find((log) => validWeight(log.weight_kg));
  const latestFat = recentLogs.find((log) => validBodyFat(log.body_fat_percent));
  const bmi = calculateBmi(latestLog?.weight_kg, profile.height_cm);
  const weightTotalPages = Math.max(
    1,
    Math.ceil(profile.weightLogs.length / PAGE_SIZE),
  );
  const safeWeightPage = Math.min(weightPage, weightTotalPages);
  const paginatedWeightLogs = profile.weightLogs.slice(
    (safeWeightPage - 1) * PAGE_SIZE,
    safeWeightPage * PAGE_SIZE,
  );

  const previouslyLogged = weightEditor && !weightEditor.log
    ? weightEditor.existing ?? profile.weightLogs.find((log) => log.date === weightEditor.date)
    : undefined;
  const detailConditions = weightDetails ? weighInDetails(weightDetails) : [];

  async function logWeight(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!weightEditor || previouslyLogged || weightOperation.current) return;
    const form = new FormData(event.currentTarget);
    const weight = Number(form.get("weight_kg"));
    const bodyFatValue = String(form.get("body_fat_percent") || "").trim();
    const bodyFat = bodyFatValue ? Number(bodyFatValue) : null;
    const { date, log } = weightEditor;
    const context: WeighInContext = {};
    for (const { key } of WEIGH_IN_CONDITIONS) {
      const selected = form.get(key);
      if (selected !== null) context[key] = selected === "true" ? true : selected === "false" ? false : null;
    }
    const notes = form.get("weigh_in_notes");
    if (typeof notes === "string") context.weigh_in_notes = notes;

    if (!Number.isFinite(weight) || weight <= 0) {
      await appAlert("Invalid Weight", "Please enter a valid body weight.", "warning");
      return;
    }
    if (bodyFat !== null && (!Number.isFinite(bodyFat) || bodyFat < 0 || bodyFat > 100)) {
      await appAlert(
        "Invalid Body Fat",
        "Body fat must be between 0 and 100.",
        "warning",
      );
      return;
    }
    const missing = missingWeighInConditions(context);
    if (missing.length) {
      await appAlert("Choose your weigh-in conditions", `Select an answer for ${missing.join(", ")}.`, "warning");
      return;
    }

    const draftLog: Omit<BodyWeightLog, "id"> = {
      date,
      logged_at: new Date(`${date}T12:00:00`).toISOString(),
      weight_kg: weight,
      body_fat_percent: bodyFat,
      ...context,
    };
    weightOperation.current = true;
    setSavingWeight(true);
    try {
      const result = await saveWebWeightLog(userId, draftLog, log?.id);
      if (result?.existing) {
        setWeightEditor({ date, existing: result.existing });
        return;
      }
      if (!result?.saved) throw new Error("Weight save failed");
      const nextLog = result.saved;
      setProfile((current) => ({
        ...current,
        weightLogs: [nextLog, ...current.weightLogs.filter((row) => row.id !== nextLog.id)]
          .sort((a, b) => b.date.localeCompare(a.date) || b.logged_at.localeCompare(a.logged_at)),
      }));
      setWeightEditor(null);
      await appToast(log ? "Weight updated" : "Weight logged");
    } catch {
      await appAlert("Save Failed", "Could not save your weight log. Please try again.", "error");
    } finally {
      weightOperation.current = false;
      setSavingWeight(false);
    }
  }

  async function updateHeight(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const height = Number(form.get("height_cm"));
    if (!Number.isFinite(height) || height <= 0) {
      await appAlert("Invalid Height", "Please enter a valid height.", "warning");
      return;
    }

    const savedHeight = await saveWebHeight(height, userId);
    if (!savedHeight) {
      await appAlert(
        "Update Failed",
        "Could not save your height. Please try again.",
        "error",
      );
      return;
    }

    setProfile((current) => ({ ...current, height_cm: savedHeight }));
    setHeightModalOpen(false);
    await appToast("Height updated");
  }

  async function signOut() {
    const confirmed = await appConfirm({
      title: "Sign Out?",
      text: "You will need to sign back in to sync with Supabase.",
      confirmButtonText: "Sign Out",
      icon: "info",
    });

    if (!confirmed) return;

    await signOutWeb();
    setSyncState("local");
    await appToast("Signed out");
    router.replace("/login");
  }

  return (
    <div className="page">
      <header className="page-header">
        <div className="row">
          <span className="check-dot" style={{ height: 64, width: 64 }}>
            <UserRound size={28} />
          </span>
          <div>
            <p className="eyebrow">Profile</p>
            <h1>{profile.display_name}</h1>
            <p className="muted">{profile.email}</p>
          </div>
        </div>
      </header>

      <ReportTabs reports={(
        <div className="stack">
          <PersonalInformation userId={userId} />
          {syncState === "supabase" && <FitnessPhases userId={userId} />}

          <div className="card stack">
            <div className="row between">
              <h2>Body Stats</h2>
              <BarChart3 size={20} aria-hidden="true" />
            </div>
            <div className="grid three-col">
              <div className="stat">
                <Scale size={18} color="var(--primary)" />
                <span>Current Weight</span>
                <strong>{formatNumber(latestLog?.weight_kg, " kg")}</strong>
                <small className="faint">{latestLog ? formatDate(latestLog.date) : "No log yet"}</small>
              </div>
              <div className="stat">
                <Ruler size={18} color="var(--primary)" />
                <span>Height</span>
                <strong>{formatNumber(validHeight(profile.height_cm) ? profile.height_cm : null, " cm")}</strong>
                <small className="faint">Used for indoor distance</small>
              </div>
              <div className="stat">
                <span>Body Fat</span>
                <strong>{formatNumber(latestFat?.body_fat_percent, "%")}</strong>
                <small className="faint">{latestFat ? formatDate(latestFat.date) : "No log yet"}</small>
              </div>
            </div>
            <div className="stat">
              <span>BMI</span>
              <strong>{bmi === null ? "--" : `${bmi.toFixed(2)} kg/m²`}</strong>
              <small className="faint">{BMI_NOTE}</small>
            </div>
            <div className="row responsive">
              <button className="button primary" onClick={() => setWeightEditor({ date: toDateKey() })} type="button">
                <Scale size={17} aria-hidden="true" />
                Log Weight
              </button>
              <button className="button update" onClick={() => setHeightModalOpen(true)} type="button">
                <Ruler size={17} aria-hidden="true" />
                Edit Height
              </button>
            </div>
          </div>

          <div className="card">
            <h2>Weight Reports</h2>
            <div className="chart-wrap">
              <WeightChart logs={profile.weightLogs} />
            </div>
          </div>

          <div className="card stack">
            <div className="row between responsive">
              <div>
                <h2>Supabase Session</h2>
                <p className="muted">{syncState === "supabase" ? "Signed in and syncing with the mobile database." : "Sign in with the same account used on mobile."}</p>
              </div>
              {syncState === "supabase" ? (
                <button className="button" onClick={signOut} type="button">Sign Out</button>
              ) : null}
            </div>
          </div>

          {syncState === "supabase" && (
            <AccountSettings email={profile.email} onEmailChanged={(email) => setProfile((current) => ({ ...current, email }))} />
          )}
        </div>
      )} records={(
        <section className="card stack">
          <div className="row between wrap"><h2>Weight history</h2><strong className="muted">{profile.weightLogs.length} logs</strong></div>
          {profile.weightLogs.length === 0 ? <p className="muted">No weight logs yet.</p> : (
            <RecordsTable label="Weight history" columns={["Date", "Weight", "Body fat", "Actions"]}>
              {paginatedWeightLogs.map((log) => (
                <tr key={log.id}>
                  <th scope="row"><button type="button" className="record-link" aria-haspopup="dialog"
                    aria-label={`View weigh-in for ${formatDate(log.date)}`} onClick={() => setWeightDetails(log)}>{formatDate(log.date)}</button></th>
                  <td>{log.weight_kg} kg</td>
                  <td>{log.body_fat_percent == null ? "Unavailable" : `${log.body_fat_percent}%`}</td>
                  <td>
                    <button
                      className="button update"
                      type="button"
                      aria-label={`Update weight for ${formatDate(log.date)}`}
                      title="Update weight"
                      onClick={() => setWeightEditor({ date: log.date, log })}
                    >
                      <Pencil size={18} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </RecordsTable>
          )}
          <Pagination page={safeWeightPage} totalPages={weightTotalPages} onPageChange={setWeightPage} />
        </section>
      )} />

      {weightDetails && (
        <Modal title="Weigh-in details" onClose={() => setWeightDetails(null)}>
          <p className="muted">{formatDate(weightDetails.date)}</p>
          <p>{weightDetails.weight_kg} kg{weightDetails.body_fat_percent == null ? "" : ` · ${weightDetails.body_fat_percent}% body fat`}</p>
          {detailConditions.map(({ label, value }) => <p key={label}>{label} · {value}</p>)}
          {weightDetails.weigh_in_notes && <div><strong>Additional notes</strong><p className="weigh-in-note">{weightDetails.weigh_in_notes}</p></div>}
          {detailConditions.length === 0 && !weightDetails.weigh_in_notes && <p className="muted">No conditions recorded.</p>}
          <button className="button update" type="button" onClick={() => {
            setWeightEditor({ date: weightDetails.date, log: weightDetails });
            setWeightDetails(null);
          }}>Update weigh-in</button>
        </Modal>
      )}

      {weightEditor && (
        <Modal title={weightEditor.log ? "Update Weight" : "Log Weight"} onClose={() => { if (!weightOperation.current) setWeightEditor(null); }}>
          <form className="stack" key={weightEditor.log?.id ?? weightEditor.date} onSubmit={logWeight}>
            <div className="field">
              <label htmlFor="weight-date">Date</label>
              <input className="input" value={weightEditor.date} id="weight-date" required type="date"
                readOnly={Boolean(weightEditor.log)} disabled={savingWeight} onChange={(event) => setWeightEditor({ date: event.target.value })} />
            </div>
            {previouslyLogged ? (
              <>
                <p role="status">Weight is already logged for this date.</p>
                <button className="button update" type="button"
                  onClick={() => setWeightEditor({ date: previouslyLogged.date, log: previouslyLogged })}>Update existing log</button>
              </>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="weight_kg">Weight kg</label>
                  <input className="input" defaultValue={weightEditor.log?.weight_kg ?? latestLog?.weight_kg ?? ""} id="weight_kg"
                    min="1" name="weight_kg" required step="0.01" type="number" disabled={savingWeight} />
                </div>
                <div className="field">
                  <label htmlFor="body_fat_percent">Body fat %</label>
                  <input className="input" defaultValue={weightEditor.log ? weightEditor.log.body_fat_percent ?? "" : latestLog?.body_fat_percent ?? ""}
                    id="body_fat_percent" min="0" max="100" name="body_fat_percent" step="0.01" type="number" disabled={savingWeight} />
                </div>
                <WeighInFields initial={weightEditor.log} disabled={savingWeight} />
                <button className={weightEditor.log ? "button update" : "button primary"} type="submit" disabled={savingWeight || !weightEditor.date}>
                  {savingWeight ? "Saving?" : weightEditor.log ? "Save update" : "Save weight"}
                </button>
              </>
            )}
          </form>
        </Modal>
      )}

      {heightModalOpen ? (
        <Modal title="Edit Height" onClose={() => setHeightModalOpen(false)}>
          <form className="stack" onSubmit={updateHeight}>
            <div className="field">
              <label htmlFor="height_cm">Height cm</label>
              <input className="input" defaultValue={profile.height_cm || ""} id="height_cm" min="1" name="height_cm" required step="0.1" type="number" />
            </div>
            <button className="button update" type="submit">Save Height</button>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
