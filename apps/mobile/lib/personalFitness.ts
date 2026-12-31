import { toLocalDateKey } from "./dates";

export type FormulaSex = "female" | "male";
export type PersonalInformation = {
  date_of_birth: string | null;
  gender: string | null;
  biological_sex: FormulaSex | null;
};

export const EMPTY_PERSONAL: PersonalInformation = {
  date_of_birth: null, gender: null, biological_sex: null,
};

const GENDER_OPTIONS = ["", "Male", "Female", "Nonbinary", "Other", "Prefer not to say"];

export function genderOptions(saved: string | null | undefined) {
  return saved && !GENDER_OPTIONS.includes(saved) ? [...GENDER_OPTIONS, saved] : GENDER_OPTIONS;
}

function formulaSexFromGender(gender: string | null): FormulaSex | null {
  const label = gender?.trim().toLowerCase();
  if (label === "female" || label === "woman") return "female";
  if (label === "male" || label === "man") return "male";
  return null;
}

export function updatePersonalGender(draft: PersonalInformation, gender: string): PersonalInformation {
  const previousMatch = formulaSexFromGender(draft.gender);
  const independentSelection = draft.biological_sex === previousMatch ? null : draft.biological_sex;
  return { ...draft, gender, biological_sex: formulaSexFromGender(gender) ?? independentSelection };
}

export const BMI_NOTE = "BMI is a screening measure. It cannot distinguish muscle from fat.";

export function ageOnDate(birth: string | null, today = toLocalDateKey()) {
  if (!birth || !/^\d{4}-\d{2}-\d{2}$/.test(birth) || birth < "0001-01-01" || birth > today) return null;
  const date = new Date(birth + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== birth) return null;
  // A Feb 29 birthday advances on March 1 in a non-leap year.
  return Number(today.slice(0, 4)) - Number(birth.slice(0, 4)) - Number(today.slice(5) < birth.slice(5));
}

export function parsePersonalInformation(input: PersonalInformation, today = toLocalDateKey()): PersonalInformation {
  const birth = input.date_of_birth || null;
  const gender = input.gender?.trim() || null;
  if (birth && ageOnDate(birth, today) === null) throw new Error("Enter a valid date of birth on or before today.");
  if (gender && gender.length > 80) throw new Error("Use up to 80 characters for gender.");
  if (input.biological_sex !== null && input.biological_sex !== "female" && input.biological_sex !== "male") {
    throw new Error("Choose one of the formula parameters or leave it unspecified.");
  }
  return { date_of_birth: birth, gender, biological_sex: input.biological_sex };
}

export function validWeight(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 500;
}

export function validHeight(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 300;
}

export function validBodyFat(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value < 100;
}

export function calculateBmi(weight: unknown, height: unknown) {
  return validWeight(weight) && validHeight(height) ? Number((weight / (height / 100) ** 2).toFixed(2)) : null;
}

export function calculateLeanMass(weight: unknown, bodyFat: unknown) {
  return validWeight(weight) && validBodyFat(bodyFat) ? Number((weight * (1 - bodyFat / 100)).toFixed(2)) : null;
}

export function calculateBmr(weight: unknown, height: unknown, age: number | null, sex: string | null) {
  if (!validWeight(weight) || !validHeight(height) || age === null || !Number.isInteger(age) ||
      age < 19 || age > 78 || (sex !== "female" && sex !== "male")) return null;
  const bmr = 10 * weight + 6.25 * height - 5 * age + (sex === "male" ? 5 : -161);
  return bmr > 0 ? bmr : null;
}

export const BMR_EQUATION = "Mifflin–St Jeor";

export function estimateTdee(bmr: number, activityMultiplier: number) {
  return Math.round(bmr * activityMultiplier);
}
