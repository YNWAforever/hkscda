import type { AdminRole } from "../admin/access";
import type { AdoptionCaseDetail, CoordinatorStatus, CoordinatorTask } from "./types";

export type AdoptionWorkflowStage =
  | "hidden"
  | "assign"
  | "waiting_assignment"
  | "review"
  | "assessment"
  | "followup"
  | "matching"
  | "adoption"
  | "completed"
  | "closed";

/** The primary path shown by the guided workflow's non-interactive progress indicator. */
export const ADOPTION_WORKFLOW_PROGRESS_STAGES = [
  "assign",
  "review",
  "assessment",
  "followup",
  "matching",
  "adoption",
  "completed",
] as const;

export type AdoptionWorkflowProgressStage = (typeof ADOPTION_WORKFLOW_PROGRESS_STAGES)[number];

export function workflowProgressIndex(stage: AdoptionWorkflowStage): number | null {
  switch (stage) {
    case "assign":
    case "waiting_assignment":
      return 0;
    case "review":
      return 1;
    case "assessment":
      return 2;
    case "followup":
      return 3;
    case "matching":
      return 4;
    case "adoption":
      return 5;
    case "completed":
    case "closed":
      return 6;
    case "hidden":
      return null;
  }
}

const FOLLOWUP_PRIORITY: Record<string, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
};

export function isOpenFollowup(task: CoordinatorTask): boolean {
  return !task.completedAt && !task.status.isFinal && !task.status.isClosing;
}

export function openFollowups(tasks: readonly CoordinatorTask[]): CoordinatorTask[] {
  return tasks.filter(isOpenFollowup).sort((left, right) => {
    const leftDue = left.dueAt ? Date.parse(left.dueAt) : Number.POSITIVE_INFINITY;
    const rightDue = right.dueAt ? Date.parse(right.dueAt) : Number.POSITIVE_INFINITY;
    if (leftDue !== rightDue) return leftDue - rightDue;
    const priority =
      (FOLLOWUP_PRIORITY[left.priority] ?? 99) - (FOLLOWUP_PRIORITY[right.priority] ?? 99);
    if (priority !== 0) return priority;
    return left.id.localeCompare(right.id);
  });
}

export function nextOpenFollowup(tasks: readonly CoordinatorTask[]): CoordinatorTask | null {
  return openFollowups(tasks)[0] ?? null;
}

export function hasActivePlacement(adoptionCase: AdoptionCaseDetail): boolean {
  const placements =
    adoptionCase.successfulAdoptions ??
    (adoptionCase.successfulAdoption ? [adoptionCase.successfulAdoption] : []);
  return placements.some((placement) => !placement.returnedAt);
}

export function hasApprovedMatch(adoptionCase: AdoptionCaseDetail): boolean {
  return adoptionApprovalReady(adoptionCase.matches, null);
}

function isApprovedMatch(match: AdoptionCaseDetail["matches"][number]): boolean {
  return (
    match.isApproved &&
    match.status.key === "approved" &&
    match.status.isActive &&
    match.status.isFinal
  );
}

/** One approved match, or exactly one approved match for each animal in a joint adoption. */
export function adoptionApprovalReady(
  matches: AdoptionCaseDetail["matches"],
  jointAnimalIds: readonly [string, string] | null,
): boolean {
  const approved = matches.filter(isApprovedMatch);
  if (!jointAnimalIds) return approved.length > 0;
  return jointAnimalIds.every(
    (animalId) =>
      approved.filter((match) => match.animalId.toLowerCase() === animalId.toLowerCase()).length ===
      1,
  );
}

function laterActiveCaseStatuses(statuses: CoordinatorStatus[], current: CoordinatorStatus) {
  return statuses
    .filter(
      (status) =>
        status.category === "adoption_case" &&
        status.isActive &&
        !status.isClosing &&
        status.sortOrder > current.sortOrder,
    )
    .sort(
      (left, right) =>
        left.sortOrder - right.sortOrder || left.labelZh.localeCompare(right.labelZh),
    );
}

/** New application: the recommended next active stage to start assessment. */
export function recommendedNextCaseStatus(
  statuses: CoordinatorStatus[],
  current: CoordinatorStatus,
): CoordinatorStatus | null {
  const later = laterActiveCaseStatuses(statuses, current);
  return later.find((status) => status.key === "screening") ?? later[0] ?? null;
}

/** Under assessment: the active, non-closing stages after the current one. */
export function assessmentNextCaseStatuses(
  statuses: CoordinatorStatus[],
  current: CoordinatorStatus,
): CoordinatorStatus[] {
  return laterActiveCaseStatuses(statuses, current);
}

export function approvedCaseStatus(statuses: CoordinatorStatus[]): CoordinatorStatus | null {
  return (
    statuses.find(
      (status) =>
        status.category === "adoption_case" && status.key === "approved" && status.isActive,
    ) ?? null
  );
}

export function completedFollowupStatus(statuses: CoordinatorStatus[]): CoordinatorStatus | null {
  return (
    statuses.find(
      (status) => status.category === "followup" && status.key === "completed" && status.isActive,
    ) ?? null
  );
}

export function adoptionWorkflowStage({
  role,
  adoptionCase,
  now = Date.now(),
}: {
  role: AdminRole;
  adoptionCase: AdoptionCaseDetail;
  now?: number;
}): AdoptionWorkflowStage {
  if (role === "treasurer") return "hidden";
  if (hasActivePlacement(adoptionCase)) return "completed";
  if (adoptionCase.status.key === "approved") return "adoption";
  if (adoptionCase.status.isClosing) return "closed";
  if (!adoptionCase.assignedTo) return role === "admin" ? "assign" : "waiting_assignment";

  const status = adoptionCase.status;
  if (status.key === "new") return "review";

  const open = openFollowups(adoptionCase.followups);
  const hasOverdue = open.some((task) => task.dueAt && Date.parse(task.dueAt) < now);
  if (hasOverdue) return "followup";
  if (status.key === "home_visit") return "followup";
  if (status.key === "screening" || status.key === "contacted") return "assessment";
  if (status.key === "matching") return "matching";
  if (hasApprovedMatch(adoptionCase)) return "matching";
  return "assessment";
}

/** The guided stage a case will show once a coordinator is assigned. */
export function nextStageAfterAssignment({
  role,
  adoptionCase,
}: {
  role: AdminRole;
  adoptionCase: AdoptionCaseDetail;
}): AdoptionWorkflowStage {
  if (role === "treasurer") return "hidden";
  if (adoptionCase.assignedTo) return adoptionWorkflowStage({ role, adoptionCase });
  return adoptionWorkflowStage({
    role,
    adoptionCase: { ...adoptionCase, assignedTo: "assigned-preview" },
  });
}
