/** @jest-environment jsdom */

import { act } from "react";
import { createRoot } from "react-dom/client";
import FitnessPhases from "@/app/components/FitnessPhases";
import { estimatePhaseTargets } from "../../mobile/lib/fitnessPhases";
import { readPersonalFitness } from "../../mobile/lib/personalFitnessData";
import { useFitnessPhases } from "../../mobile/lib/useFitnessPhases";

jest.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: "owner" }, access_token: "session" } } }) } },
}));
jest.mock("../../mobile/lib/useFitnessPhases", () => ({ useFitnessPhases: jest.fn() }));
jest.mock("../../mobile/lib/personalFitnessData", () => ({
  ...jest.requireActual("../../mobile/lib/personalFitnessData"),
  readPersonalFitness: jest.fn(),
  readFitnessActivity: jest.fn().mockResolvedValue(null),
  readObservedMaintenance: jest.fn().mockResolvedValue(null),
}));

const mockSave = jest.fn();
const mockProfile = readPersonalFitness as jest.Mock;

async function exerciseEditor(complete: boolean, useHera = false, configureManually = false) {
  const container = document.createElement("div");
  document.body.append(container);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(container);
  const dialog = HTMLDialogElement.prototype;
  const methods = { showModal: dialog.showModal, close: dialog.close };
  Object.assign(dialog, { showModal: jest.fn(), close: jest.fn() });
  (useFitnessPhases as jest.Mock).mockReturnValue({
    rows: [], loading: false, saving: false, error: "", refresh: jest.fn(), save: mockSave,
  });
  mockSave.mockReset().mockResolvedValue(true);
  mockProfile.mockResolvedValue({
    weightKg: 74, referenceWeightKg: 72.5, latestWeightDiffersFromAverage: true,
    bodyComposition: { averageWeightKg: 72.5, weightCount: 2, averageBodyFatPercent: 22, bodyFatCount: 1,
      averageLeanMassKg: 56.55, pairedCount: 1, from: "2026-12-01", through: "2026-12-30" },
    heightCm: 171, age: complete ? 30 : null, formulaSex: complete ? "male" : null,
    bmi: 24.79, weightDate: "2026-12-29", bodyFatDate: null,
  });
  const originalFetch = globalThis.fetch;
  const hera = useHera ? jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      estimate: estimatePhaseTargets(
        { phase: "cutting", weight: "72.5", height: "171", age: "30", sex: "male", activity: "1.7" },
        "2026-12-31", [], { explanation: "Regular movement and training.", activitySummary: "30 logged step days." },
      ),
    }),
  } as Response) : undefined;
  if (hera) globalThis.fetch = hera;

  const click = (label: string) => act(async () => {
    const button = [...container.querySelectorAll("button")].find((node) => node.textContent === label);
    expect(button).toBeDefined();
    button!.click();
  });
  const change = (input: HTMLInputElement | HTMLSelectElement, value: string) => act(async () => {
    const prototype = input instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLSelectElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });

  try {
    await act(async () => root.render(<FitnessPhases userId="owner" />));
    await click("New phase");
    const selects = container.querySelectorAll("select");
    const input = (label: string) => [...container.querySelectorAll("label")]
      .find((node) => node.firstChild?.textContent === label)?.querySelector("input") as HTMLInputElement;
    expect(container.querySelector<HTMLInputElement>('input[inputmode="decimal"]')?.value).toBe("72.5");
    expect(input("Reference weight (kg)").value).toBe("72.5");
    expect(container.textContent).toContain("22% body fat (1 reading)");
    expect(container.textContent).toContain("Latest weight 74 kg");
    expect(selects[1].value).toBe(complete ? "male" : "");
    if (configureManually) {
      await change(selects[0], "cutting");
      await change(selects[3], "per_kg");
      await change(input("Protein (g/kg)"), "2.2");
      await change(input("Calories (kcal/day)"), "2400");
      expect(container.textContent).toContain("293.69");
      await change(input("Estimated TDEE (optional)"), "2700");
      expect(input("Calories (kcal/day)").value).toBe("2430");
      await change(selects[0], "maintenance");
      expect(input("Calories (kcal/day)").value).toBe("2700");
      await change(input("Reference weight (kg)"), "80");
      await change(input("Calories (kcal/day)"), "2400");
      expect(container.textContent).toContain("176");
    } else if (useHera) {
      await change(selects[0], "cutting");
      await click("Estimate with HERA");
      expect(hera).toHaveBeenCalledWith("/api/assistant", expect.objectContaining({
        body: expect.stringContaining('"phase":"cutting"'),
      }));
      expect(container.textContent).toContain("Regular movement and training.");
      expect(input("Calories (kcal/day)").value).toBe("");
      await click("Apply suggested targets");
      expect(input("Calories (kcal/day)").value).toBe("2520");
    } else if (complete) {
      await change(selects[2], "1.7");
      await click("Estimate daily targets");
      expect(container.textContent).toContain("Estimated TDEE");
      expect(input("Calories (kcal/day)").value).toBe("");
      await click("Apply suggested targets");
      expect(input("Calories (kcal/day)").value).toBe("2800");
    } else {
      expect(container.textContent).toContain("Missing profile inputs");
      expect(container.textContent).toContain("date of birth, formula sex");
      await change(selects[3], "grams");
      await change(input("Protein (g/day)"), "120");
      await change(input("Carbohydrates (g/day)"), "270");
      await change(input("Fat (g/day)"), "80");
      expect(input("Calories (kcal/day)").value).toBe("2280");
    }
    expect(mockSave).not.toHaveBeenCalled();
    await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(mockSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ target_calories: configureManually ? "2400" : useHera ? "2520" : complete ? "2800" : "2280" }),
      undefined,
      configureManually ? expect.objectContaining({
        tdee_kcal: 2700, macro_plan: expect.objectContaining({ method: "per_kg", weightKg: 80 }),
      }) : complete ? expect.objectContaining({
        bmr_kcal: 1649, tdee_kcal: 2803, activity_multiplier: 1.7,
        ...(useHera && { activity_source: "hera" }),
        macro_plan: expect.objectContaining({ method: "automatic", weightKg: 72.5 }),
      }) : expect.objectContaining({ macro_plan: expect.objectContaining({ method: "grams", targetCalories: 2280 }) }),
    );
  } finally {
    act(() => root.unmount());
    container.remove();
    Object.assign(dialog, methods);
    if (hera) {
      if (originalFetch) globalThis.fetch = originalFetch;
      else Reflect.deleteProperty(globalThis, "fetch");
    }
    Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  }
}

test("prefills personal inputs and applies a snapshot only after confirming the estimate", () => exerciseEditor(true));
test("supports manual targets while profile inputs are missing", () => exerciseEditor(false));
test("reviews the HERA recommendation before applying its targets to the form", () => exerciseEditor(true, true));
test("recalculates the phase draft as weight, TDEE, phase, and calorie target change", () => exerciseEditor(true, false, true));
