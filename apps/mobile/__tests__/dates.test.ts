import { pickerDate, pickerValue, toLocalDateKey } from "../lib/dates";
import { parseSleepTime } from "../lib/sleep";

describe("toLocalDateKey", () => {
  it("formats a local calendar date as YYYY-MM-DD", () => {
    expect(toLocalDateKey(new Date(2026, 10, 21, 23, 59, 59))).toBe(
      "2026-11-21",
    );
  });

  it("pads single-digit months and days", () => {
    expect(toLocalDateKey(new Date(2026, 0, 2))).toBe("2026-01-02");
  });

  it("uses the supplied date instead of the current clock", () => {
    expect(toLocalDateKey(new Date(1999, 11, 31))).toBe("1999-12-31");
  });
});

describe("date and time picker values", () => {
  it("retains calendar dates without shifting for a device time zone", () => {
    const date = pickerDate("2026-11-30")!;
    expect(pickerValue(date, false)).toBe("2026-11-30");
    expect(pickerDate("2026-02-30")).toBeUndefined();
    expect(pickerDate("2026-11-30 24:00")).toBeUndefined();
  });

  it("preserves the dates and wall times of an overnight sleep log", () => {
    const bedtime = pickerValue(pickerDate("2026-11-30 23:30")!, true);
    const wake = pickerValue(pickerDate("2026-12-01 07:00")!, true);
    expect(parseSleepTime(bedtime, "Asia/Manila")).toBe("2026-11-30T15:30:00.000Z");
    expect(parseSleepTime(wake, "Asia/Manila")).toBe("2026-11-30T23:00:00.000Z");
  });
});
