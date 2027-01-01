/** @jest-environment jsdom */

import { act } from "react";
import { createRoot } from "react-dom/client";
import WeighInFields from "@/app/components/WeighInFields";
import ProfilePage from "@/app/pages/profile/page";
import { WebAccountContext } from "@/lib/webAccount";
import { loadWebProfile, saveWebWeightLog } from "@/lib/webData";

jest.mock("next/navigation", () => ({ useRouter: () => ({ replace: jest.fn() }) }));
jest.mock("@/app/components/shared", () => ({
  ...jest.requireActual("@/app/components/shared"),
  WeightChart: () => null,
}));
jest.mock("@/app/components/AccountSettings", () => () => null);
jest.mock("@/app/components/PersonalInformation", () => () => null);
jest.mock("@/app/components/FitnessPhases", () => () => null);
jest.mock("@/lib/sweetAlert", () => ({ appToast: jest.fn(), appAlert: jest.fn() }));
jest.mock("@/lib/webData", () => ({ loadWebProfile: jest.fn(), saveWebWeightLog: jest.fn() }));

test("prefills recorded conditions and requires an answer for every condition", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

  try {
    await act(async () => root.render(<form><WeighInFields disabled={false}
      initial={{ fasted: true, had_fluids: false, weigh_in_notes: "Before morning training" }} /></form>));
    const form = container.querySelector("form")!;
    const find = (name: string, value: boolean) => form.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)!;
    expect(find("fasted", true).checked).toBe(true);
    expect(find("had_fluids", false).checked).toBe(true);
    expect(form.checkValidity()).toBe(false);

    await act(async () => {
      find("fasted", true).click();
      find("urinated", true).click();
      find("bowel_movement", false).click();
      const notes = form.querySelector("textarea")!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(notes, " ");
      notes.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(Object.fromEntries(new FormData(form))).toEqual({
      fasted: "true", had_fluids: "false", urinated: "true", bowel_movement: "false", weigh_in_notes: " ",
    });
    expect(form.checkValidity()).toBe(true);
  } finally {
    act(() => root.unmount());
    container.remove();
    Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  }
});

test("keeps history compact, opens weigh-in details, and saves edited conditions", async () => {
  const recorded = {
    id: "measurement", date: "2026-12-29", logged_at: "2026-12-29T07:00:00Z",
    weight_kg: 72.5, body_fat_percent: 22.8, fasted: true, had_fluids: false, weigh_in_notes: "After a rest day",
  };
  jest.mocked(loadWebProfile).mockResolvedValue({
    email: "", display_name: "Profile", height_cm: 171, weightLogs: [recorded],
  });
  jest.mocked(saveWebWeightLog).mockResolvedValue({ saved: { ...recorded, fasted: false } });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const click = (label: string) => act(async () => {
    [...container.querySelectorAll("button")].find((button) => button.textContent === label)!.click();
  });

  try {
    await act(async () => root.render(<WebAccountContext.Provider value="owner"><ProfilePage /></WebAccountContext.Provider>));
    await click("Records");
    expect(container.textContent).not.toContain(recorded.weigh_in_notes);
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label^="View weigh-in for"]')!.click());
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain(recorded.weigh_in_notes);
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("No fluid intake yet");
    await click("Update weigh-in");
    await act(async () => container.querySelector<HTMLInputElement>('input[name="fasted"][value="false"]')!.click());
    await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(saveWebWeightLog).not.toHaveBeenCalled();
    await act(async () => {
      container.querySelector<HTMLInputElement>('input[name="urinated"][value="true"]')!.click();
      container.querySelector<HTMLInputElement>('input[name="bowel_movement"][value="false"]')!.click();
    });
    await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(saveWebWeightLog).toHaveBeenCalledWith("owner", expect.objectContaining({
      fasted: false, had_fluids: false, urinated: true, bowel_movement: false,
      weigh_in_notes: recorded.weigh_in_notes, weight_kg: 72.5,
    }), recorded.id);
  } finally {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  }
});
