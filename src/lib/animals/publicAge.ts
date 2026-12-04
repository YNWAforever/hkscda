/**
 * The one canonical age presentation for an animal, shared by the public projection and the
 * admin saved-version preview.
 *
 * Public pages show an age derived from `public_profile.birthday` when one is recorded, and
 * otherwise the manually entered `animals.age` / `animals.age_en`. The admin preview used to
 * print the stored columns and the public page the derived value, so staff could not use the
 * preview to check what visitors would see. Both sides now call the functions below.
 *
 * Dates are calendar dates in Hong Kong, not UTC instants: an age changes at Hong Kong midnight,
 * and the public projection already used an injected clock with `Asia/Hong_Kong`. The clock is a
 * parameter so tests do not rot on a calendar date.
 */

export const AGE_UNIT_YEARS = "歲";
export const AGE_UNIT_MONTHS = "個月";

/** Matches manually entered zh ages stored on `animals.age`, e.g. `6歲` / `4個月`. */
export const simpleEstimatedAge = new RegExp(
  `^(\\d+)\\s*(${AGE_UNIT_YEARS}|${AGE_UNIT_MONTHS})$`,
);

export type PublicAge = { zh: string; en: string };

export const UNKNOWN_PUBLIC_AGE: PublicAge = { zh: "不詳", en: "Unknown" };

export type PublicDateStatus = "valid" | "invalid" | "future";

const hongKongDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Hong_Kong",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

type HongKongToday = { year: number; month: number; day: number };

function hongKongToday(now: () => Date): HongKongToday {
  const parts = hongKongDate.formatToParts(now());
  const part = (type: "year" | "month" | "day") =>
    Number(parts.find((item) => item.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day") };
}

/** Whether a stored value is a real calendar date in `YYYY-MM-DD` form (same rule as the reader). */
export function isValidPublicDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * Classifies a date the public page would display. "future" is separate from "invalid" because
 * a future birthday is a typo staff can fix, while a malformed one can never be a birthday.
 */
export function publicDateStatus(
  value: string | null | undefined,
  now: () => Date = () => new Date(),
): PublicDateStatus {
  if (!isValidPublicDate(value)) return "invalid";
  const [year, month, day] = value.split("-").map(Number);
  const today = hongKongToday(now);
  return year * 10000 + month * 100 + day > today.year * 10000 + today.month * 100 + today.day
    ? "future"
    : "valid";
}

/**
 * The age a recorded birthday implies, as the public page shows it: completed years, or completed
 * months while under one year. Returns `null` when the date is not a valid past calendar date, so
 * callers decide between "unknown" and falling back to the manually entered age.
 */
export function derivedPublicAge(
  birthday: string | null | undefined,
  now: () => Date = () => new Date(),
): PublicAge | null {
  if (publicDateStatus(birthday, now) !== "valid") return null;
  const [bornYear, bornMonth, bornDay] = birthday!.split("-").map(Number);
  const { year, month, day } = hongKongToday(now);
  const years =
    year - bornYear - Number(month < bornMonth || (month === bornMonth && day < bornDay));
  const months = (year - bornYear) * 12 + month - bornMonth - Number(day < bornDay);
  if (years > 0) {
    return { zh: `${years} 歲`, en: `${years} ${years === 1 ? "year" : "years"} old` };
  }
  const completedMonths = Math.max(0, months);
  return {
    zh: `${completedMonths} 個月`,
    en: `${completedMonths} ${completedMonths === 1 ? "month" : "months"} old`,
  };
}

/**
 * The age a visitor sees for one animal.
 *
 * - A valid past birthday wins: the derived age is what the public page renders.
 * - A future birthday renders as unknown (and the public projection hides it); staff cannot make
 *   a negative age appear.
 * - No birthday (or a malformed one, which the reader drops) falls back to the manually entered
 *   columns. The English side uses `age_en` when recorded and otherwise the Chinese text as
 *   recorded, because a manual age has no automatic translation.
 */
export function publicAgePresentation(input: {
  birthday?: string | null;
  age?: string | null;
  age_en?: string | null;
  now?: () => Date;
}): PublicAge {
  const now = input.now ?? (() => new Date());
  const birthdayStatus = publicDateStatus(input.birthday, now);
  if (birthdayStatus === "valid") return derivedPublicAge(input.birthday, now)!;
  if (birthdayStatus === "future") return UNKNOWN_PUBLIC_AGE;

  const zh = input.age?.trim() || UNKNOWN_PUBLIC_AGE.zh;
  const numericAge = simpleEstimatedAge.exec(zh);
  const unit = numericAge?.[2] === AGE_UNIT_YEARS ? "year" : "month";
  const fallback = numericAge
    ? `${numericAge[1]} ${unit}${Number(numericAge[1]) === 1 ? "" : "s"} old`
    : zh === UNKNOWN_PUBLIC_AGE.zh
      ? UNKNOWN_PUBLIC_AGE.en
      : zh;
  const en = input.age_en?.trim() || fallback;
  return { zh, en };
}
