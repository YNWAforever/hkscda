import type { AdminRole } from "../admin/access";

export type CaseFocusQueue = "unassigned" | "overdue";
export type CaseFocusAction = "assign" | "followup" | "wait-for-admin" | "hidden";

type Waiting = {
  id: string;
  at: string | null | undefined;
};

/** Oldest waiting item first, skipping items already handled in this visit. */
export function oldestWaiting<T extends Waiting>(
  items: T[],
  skip: readonly string[] = [],
): T | null {
  const skipped = new Set(skip);
  const waiting = items.filter((item) => !skipped.has(item.id) && item.at);
  waiting.sort(
    (left, right) =>
      Date.parse(left.at!) - Date.parse(right.at!) || left.id.localeCompare(right.id),
  );
  return waiting[0] ?? null;
}

export function caseFocusAction(queue: CaseFocusQueue, role: AdminRole): CaseFocusAction {
  if (role === "treasurer") return "hidden";
  if (queue === "overdue") return "followup";
  return role === "admin" ? "assign" : "wait-for-admin";
}

export function caseFocusQueueFromSearch(
  search: string,
  allowed: readonly CaseFocusQueue[],
): CaseFocusQueue | null {
  const params = new URLSearchParams(search);
  if (params.get("backlog") !== "case") return null;
  const queue: CaseFocusQueue | null =
    params.get("owner") === "unassigned"
      ? "unassigned"
      : params.get("due") === "overdue"
        ? "overdue"
        : null;
  return queue && allowed.includes(queue) ? queue : null;
}

/** A rescheduled due date must be a real local date in the future. */
export function futureDueIso(datetimeLocal: string, now = Date.now()): string | null {
  if (!datetimeLocal.trim()) return null;
  const date = new Date(datetimeLocal);
  if (!Number.isFinite(date.getTime()) || date.getTime() <= now) return null;
  return date.toISOString();
}
