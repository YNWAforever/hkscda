export const FOLLOWUP_DEFERRAL_MIN_LEAD_MS = 24 * 60 * 60 * 1000;
export const FOLLOWUP_DEFERRAL_MAX_DAYS = 30;
export const DEFERRAL_REASON_MAX_LENGTH = 500;

export const DEFERRAL_RETURN_REASONS = [
  "completed",
  "closed",
  "case_closed",
  "reassigned",
  "priority_changed",
  "due_changed",
  "expired",
  "due_soon",
  "overdue",
] as const;

export type DeferralReturnReason = (typeof DEFERRAL_RETURN_REASONS)[number];

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function validDateParts(date: string) {
  const match = DATE_PATTERN.exec(date);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

/** Hong Kong calendar date (`YYYY-MM-DD`) offset from today, independent of the host timezone. */
export function hongKongDatePlusDays(days: number, now = new Date()) {
  const shifted = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const target = new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + days),
  );
  return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(target.getUTCDate())}`;
}

export function isDeferralDateAllowed(date: string, now = new Date()) {
  if (!validDateParts(date)) return false;
  return (
    date >= hongKongDatePlusDays(1, now) &&
    date <= hongKongDatePlusDays(FOLLOWUP_DEFERRAL_MAX_DAYS, now)
  );
}

/** Returns the reminder return instant (09:00 Hong Kong time) for a calendar date. */
export function deferralTimestampForDate(date: string) {
  if (!validDateParts(date)) return null;
  return `${date}T09:00:00+08:00`;
}

/**
 * A follow-up reminder is deferrable only when it is non-urgent and not due within 24 hours.
 * The server repeats every rule authoritatively.
 */
export function isFollowupDeferrable(
  item: { priority?: string | null; dueAt?: string | null },
  now = new Date(),
) {
  if (item.priority !== "low" && item.priority !== "normal") return false;
  if (!item.dueAt) return true;
  const due = Date.parse(item.dueAt);
  return Number.isFinite(due) && due > now.getTime() + FOLLOWUP_DEFERRAL_MIN_LEAD_MS;
}
