/** @jest-environment jsdom */

import { act } from "react";
import { createRoot } from "react-dom/client";
import PersonalInformation from "@/app/components/PersonalInformation";
import { supabase } from "@/lib/supabase";

jest.mock("@/lib/supabase", () => ({
  supabase: { auth: { getUser: jest.fn() }, from: jest.fn(), rpc: jest.fn() },
}));

test("edits date-only profile information and displays the saved value", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(container);
  const { showModal, close } = HTMLDialogElement.prototype;
  const mockShowModal = jest.fn(function (this: HTMLDialogElement) { this.setAttribute("open", ""); });
  const mockClose = jest.fn(function (this: HTMLDialogElement) { this.removeAttribute("open"); });
  Object.assign(HTMLDialogElement.prototype, { showModal: mockShowModal, close: mockClose });
  const row = { id: "stats", date_of_birth: null, gender: "Custom saved value", biological_sex: null };
  const saved = { ...row, date_of_birth: "2000-02-29", gender: "Male", biological_sex: "male" };
  const query = {
    select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(), limit: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockReturnThis(),
    overrideTypes: jest.fn().mockResolvedValueOnce({ data: row }).mockResolvedValue({ data: saved }),
  };
  (supabase.from as jest.Mock).mockReturnValue(query);
  (supabase.auth.getUser as jest.Mock).mockResolvedValue({ data: { user: { id: "owner" } } });
  (supabase.rpc as jest.Mock).mockReturnValue({
    select: jest.fn().mockReturnThis(), single: jest.fn().mockReturnThis(),
    overrideTypes: jest.fn().mockResolvedValue({ data: saved }),
  });

  try {
    await act(async () => root.render(<PersonalInformation userId="owner" />));
    expect(container.textContent).toContain("Unspecified");
    await act(async () => container.querySelector("button")!.click());
    expect(mockShowModal).toHaveBeenCalledTimes(1);
    const dialog = container.querySelector<HTMLDialogElement>("dialog[open]")!;
    const select = dialog.querySelector("#personal-formula-sex")!;
    expect(dialog.querySelector<HTMLSelectElement>("#personal-gender")?.value).toBe("Custom saved value");
    expect(dialog.querySelector(`#${select.getAttribute("aria-describedby")}`)?.textContent).toContain("calories you burn at rest");
    await act(async () => dialog.dispatchEvent(new Event("cancel", { cancelable: true })));
    expect(mockClose).toHaveBeenCalledTimes(1);
    expect(container.querySelector("dialog")).toBeNull();
    await act(async () => container.querySelector("button")!.click());
    const birth = container.querySelector<HTMLInputElement>('input[type="date"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(birth, "2000-02-29");
      birth.dispatchEvent(new Event("input", { bubbles: true }));
      birth.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const gender = container.querySelector<HTMLSelectElement>("#personal-gender")!;
    await act(async () => {
      gender.value = "Male";
      gender.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelector<HTMLSelectElement>("#personal-formula-sex")?.value).toBe("male");
    await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(supabase.rpc).toHaveBeenCalledWith("update_fitness_body_stats", {
      p_user_id: "owner",
      p_personal: { date_of_birth: "2000-02-29", gender: "Male", biological_sex: "male" },
    });
    expect(container.textContent).toContain("Feb 29, 2000");
    expect(container.querySelector("form")).toBeNull();
  } finally {
    act(() => root.unmount());
    container.remove();
    Object.assign(HTMLDialogElement.prototype, { showModal, close });
    Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  }
});
