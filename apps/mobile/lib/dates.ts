export function toLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

// The native pickers use UTC as a carrier for wall-clock fields. The form
// interprets the selected components in its own zone when it saves.
export function pickerDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(value)) return undefined;
  const date = new Date(value.includes(" ") ? value.replace(" ", "T") + ":00Z" : value + "T12:00:00Z");
  return Number.isFinite(date.getTime()) && pickerValue(date, value.includes(" ")) === value ? date : undefined;
}

export function pickerValue(date: Date, includeTime: boolean) {
  const iso = date.toISOString();
  return includeTime ? iso.slice(0, 16).replace("T", " ") : iso.slice(0, 10);
}
