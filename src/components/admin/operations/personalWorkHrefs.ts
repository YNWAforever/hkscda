import type {
  PersonalActivityItem,
  PersonalWaitingItem,
} from "../../../lib/operations/personalWork.server";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function waitingItemHref(item: PersonalWaitingItem) {
  switch (item.kind) {
    case "adoption_assignment":
    case "adoption_approval":
    case "case_review":
      return `/admin/applications/${encodeURIComponent(item.id)}?workflow=case`;
    case "followup_due": {
      const due = item.at ? Date.parse(item.at) : Number.NaN;
      return Number.isFinite(due) && due < Date.now()
        ? "/admin/coordinator/tasks?due=overdue&openOnly=true"
        : "/admin/coordinator/tasks?due=upcoming&openOnly=true";
    }
    case "payment_pending":
      return "/admin?section=payments#manual-confirmations";
    case "sponsorship_proof_pending":
      return "/admin/sponsorships?proof=pending";
  }
}

export function activityItemHref(item: PersonalActivityItem) {
  if (item.caseId) {
    return `/admin/applications/${encodeURIComponent(item.caseId)}?workflow=case`;
  }
  if (!UUID_PATTERN.test(item.entityId)) return null;
  const id = encodeURIComponent(item.entityId);
  switch (item.entity) {
    case "adopter_profile":
      return `/admin/coordinator/adopters/${id}`;
    case "animal":
    case "animals":
      return `/admin/animals/${id}/edit`;
    case "content_item":
    case "content":
      return `/admin/content/${id}`;
    case "supporter":
      return `/admin/supporters/${id}`;
    case "volunteer_profile":
      return `/admin/volunteers/people/${id}`;
    case "volunteer_registration":
      return `/admin/volunteers/registrations/${id}`;
    default:
      return null;
  }
}
