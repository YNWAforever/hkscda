import type { AdminRole } from "./access";
import { isSetupHealthConfigCheckId, type SetupHealthCheck } from "./setupHealth";

export const CATCH_UP_GROUP_ORDER = [
  "assigned_cases",
  "followups_overdue",
  "payments_waiting",
  "proofs_waiting",
  "content_expired",
  "volunteer_registrations",
  "worked_by_you",
  "setup_health_changes",
] as const;

export type CatchUpGroupId = (typeof CATCH_UP_GROUP_ORDER)[number];

export const CATCH_UP_GROUPS_BY_ROLE: Record<AdminRole, readonly CatchUpGroupId[]> = {
  admin: [...CATCH_UP_GROUP_ORDER],
  staff: [
    "assigned_cases",
    "followups_overdue",
    "volunteer_registrations",
    "worked_by_you",
    "setup_health_changes",
  ],
  treasurer: ["payments_waiting", "proofs_waiting", "worked_by_you", "setup_health_changes"],
};

export const CATCH_UP_GROUP_HREFS: Record<CatchUpGroupId, string> = {
  assigned_cases: "/admin/applications?owner=mine",
  followups_overdue: "/admin/coordinator/tasks?due=overdue&backlog=case",
  payments_waiting: "/admin/payments?backlog=payment",
  proofs_waiting: "/admin/sponsorships?proof=pending&backlog=proof",
  content_expired: "/admin/content?quality=expired&backlog=content",
  volunteer_registrations: "/admin/volunteers/tasks?pending_scope=all&backlog=volunteer",
  worked_by_you: "/admin/tasks#recent-activity",
  setup_health_changes: "/admin/setup",
};

export type CatchUpGroupResult =
  | { id: CatchUpGroupId; state: "ready"; count: number }
  | { id: CatchUpGroupId; state: "unavailable" };

export type CatchUpResponse = {
  role: AdminRole;
  status: "first_visit" | "ready";
  lastCaughtUpAt: string | null;
  checkedAt: string;
  complete: boolean;
  groups: CatchUpGroupResult[];
};

export type CatchUpCursor = {
  role: AdminRole;
  lastCaughtUpAt: string;
  healthSnapshot: Record<string, string>;
};

export type CatchUpWaitingIds = {
  caseIds: string[];
  followupIds: string[];
  paymentIds: string[];
  proofIds: string[];
};

export function emptyCatchUpWaitingIds(): CatchUpWaitingIds {
  return { caseIds: [], followupIds: [], paymentIds: [], proofIds: [] };
}

export function sanitizeHealthSnapshot(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const snapshot: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw).slice(0, 32)) {
    if (key.length > 64 || typeof value !== "string" || value.length > 32) continue;
    if (!/^[a-z][a-z0-9_]*(?::[0-9]+)?$/.test(value)) continue;
    snapshot[key] = value;
  }
  return snapshot;
}

function healthSnapshotValue(check: SetupHealthCheck): string {
  const suffix =
    check.id === "volunteer_generation" && typeof check.value === "number" ? `:${check.value}` : "";
  return `${check.state}${suffix}`;
}

export function healthSnapshotFromChecks(
  checks: readonly SetupHealthCheck[],
): Record<string, string> {
  const snapshot: Record<string, string> = {};
  for (const check of checks) {
    if (!isSetupHealthConfigCheckId(check.id) || check.state === "unavailable") continue;
    snapshot[check.id] = healthSnapshotValue(check);
  }
  return snapshot;
}

export function countHealthSnapshotChanges(
  previous: Record<string, string>,
  checks: readonly SetupHealthCheck[],
): { unavailable: boolean; count: number } {
  let count = 0;
  for (const check of checks) {
    if (!isSetupHealthConfigCheckId(check.id)) continue;
    if (check.state === "unavailable") return { unavailable: true, count: 0 };
    const before = previous[check.id];
    if (typeof before === "string" && before !== healthSnapshotValue(check)) count++;
  }
  return { unavailable: false, count };
}
