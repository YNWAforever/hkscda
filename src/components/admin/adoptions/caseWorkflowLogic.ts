import type {
  AnimalMatchSummary,
  CoordinatorStatus,
  CoordinatorStatusCategory,
} from "../../../lib/adoptions/types";

export type CaseListFilters = {
  owner?: "all" | "mine" | "unassigned" | "user";
  ownerUser?: string;
  overdue?: boolean;
  q?: string;
  statusId?: string;
  animalType?: string;
  openOnly?: boolean;
  page?: number;
  pageSize?: number;
};

export type FinalizationFormState = {
  matchId: string;
  outcomeStatusId: string;
  caseNumber: string;
  adoptionFeeHkd: string;
  approvalDate: string;
  pickupDate: string;
};

export type FinalizationPayload = {
  matchId: string;
  outcomeStatusId: string;
  caseNumber: string;
  adoptionFeeCents: number | null;
  approvalDate: string;
  pickupDate: string | null;
};

function trimmed(value: string | null | undefined) {
  const nextValue = value?.trim();
  return nextValue ? nextValue : "";
}

function normalizedPositiveInteger(value: number | undefined, fallback: number) {
  return Number.isInteger(value) && value && value > 0 ? value : fallback;
}

export function buildCaseListSearchParams(filters: CaseListFilters) {
  const params = new URLSearchParams();
  const q = trimmed(filters.q);
  const statusId = trimmed(filters.statusId);
  const animalType = trimmed(filters.animalType);

  if (q) params.set("q", q);
  if (statusId) params.set("statusId", statusId);
  if (animalType && animalType !== "all") params.set("animalType", animalType);
  if (filters.openOnly) params.set("openOnly", "true");
  if (filters.owner === "user" && trimmed(filters.ownerUser)) {
    params.set("owner", "user");
    params.set("ownerUser", trimmed(filters.ownerUser));
  } else if (filters.owner && filters.owner !== "all" && filters.owner !== "user") {
    params.set("owner", filters.owner);
  }
  if (filters.overdue) params.set("overdue", "true");
  params.set("page", String(normalizedPositiveInteger(filters.page, 1)));
  params.set("pageSize", String(normalizedPositiveInteger(filters.pageSize, 25)));
  return params;
}

export function filterStatusesByCategory(
  statuses: CoordinatorStatus[],
  category: CoordinatorStatusCategory,
  options: { activeOnly?: boolean } = {},
) {
  const activeOnly = options.activeOnly ?? true;
  return statuses
    .filter((status) => status.category === category)
    .filter((status) => !activeOnly || status.isActive)
    .sort(
      (left, right) =>
        left.sortOrder - right.sortOrder || left.labelZh.localeCompare(right.labelZh),
    );
}

export function formatFallback(value: string | null | undefined) {
  return trimmed(value) || "-";
}

function parseHkdDollarsToCents(value: string) {
  const nextValue = value.trim();
  if (!nextValue) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(nextValue)) return undefined;

  const [dollars, cents = ""] = nextValue.split(".");
  return Number(dollars) * 100 + Number(cents.padEnd(2, "0"));
}

export function buildFinalizationPayload(form: FinalizationFormState): FinalizationPayload | null {
  const matchId = trimmed(form.matchId);
  const outcomeStatusId = trimmed(form.outcomeStatusId);
  const caseNumber = trimmed(form.caseNumber);
  const approvalDate = trimmed(form.approvalDate);
  const pickupDate = trimmed(form.pickupDate);
  const adoptionFeeCents = parseHkdDollarsToCents(form.adoptionFeeHkd);

  if (!matchId || !outcomeStatusId || !caseNumber || !approvalDate) return null;
  if (adoptionFeeCents === undefined) return null;
  // The animal cannot be collected before the adoption was approved.
  if (pickupDate && pickupDate < approvalDate) return null;

  return {
    matchId,
    outcomeStatusId,
    caseNumber,
    adoptionFeeCents,
    approvalDate,
    pickupDate: pickupDate || null,
  };
}

export type FinalizationIssue =
  | "caseNumberMissing"
  | "approvalDateMissing"
  | "approvalDateInFuture"
  | "pickupBeforeApproval"
  | "invalidFee";

/**
 * What stops the finalisation form from being submitted, one entry per field, so each field can
 * say what is wrong instead of a single "fill in the required fields". `today` is the local
 * calendar date as `YYYY-MM-DD`, passed in so the rule does not depend on the test's clock.
 */
export function finalizationIssues(
  form: FinalizationFormState,
  today: string,
): FinalizationIssue[] {
  const issues: FinalizationIssue[] = [];
  const approvalDate = trimmed(form.approvalDate);
  const pickupDate = trimmed(form.pickupDate);
  if (!trimmed(form.caseNumber)) issues.push("caseNumberMissing");
  if (!approvalDate) issues.push("approvalDateMissing");
  else if (approvalDate > today) issues.push("approvalDateInFuture");
  if (approvalDate && pickupDate && pickupDate < approvalDate) issues.push("pickupBeforeApproval");
  if (parseHkdDollarsToCents(form.adoptionFeeHkd) === undefined) issues.push("invalidFee");
  return issues;
}

/** Case stages that come before the home visit: approving or finalising there skips the checks. */
const PRE_HOME_VISIT_CASE_KEYS: ReadonlySet<string> = new Set(["new", "screening", "contacted"]);

export function isBeforeHomeVisit(caseStatusKey: string | null | undefined): boolean {
  return !!caseStatusKey && PRE_HOME_VISIT_CASE_KEYS.has(caseStatusKey);
}

export function findApprovedMatches(matches: AnimalMatchSummary[]) {
  return matches.filter(
    (match) =>
      match.isApproved &&
      match.status.key === "approved" &&
      match.status.isActive &&
      match.status.isFinal,
  );
}

export function findJointApprovedMatches(
  approvedMatches: AnimalMatchSummary[],
  animalIds: readonly [string, string],
) {
  const pairMatches = animalIds.map((id) =>
    approvedMatches.filter((match) => match.animalId.toLowerCase() === id),
  );
  return pairMatches.every((matches) => matches.length === 1)
    ? pairMatches.map(([match]) => match)
    : [];
}

export function findDefaultAdoptedOutcomeStatus(statuses: CoordinatorStatus[]) {
  return (
    statuses.find(
      (status) =>
        status.category === "final_outcome" &&
        status.key === "adopted" &&
        status.isActive &&
        status.isFinal,
    ) ?? null
  );
}
