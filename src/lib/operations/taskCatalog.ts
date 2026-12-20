import type { AdminRole } from "../admin/access";
import { taskCardText, type TaskKey } from "./taskCardText";

export type TaskDefinition = {
  key: TaskKey;
  label: string;
  guidance: string;
  href: string;
};

export const TASK_HREFS: Record<TaskKey, string> = {
  adoption_unassigned: "/admin/applications?owner=unassigned&backlog=case",
  followup_overdue: "/admin/coordinator/tasks?due=overdue&backlog=case",
  volunteer_pending: "/admin/volunteers/tasks?pending_scope=all",
  animal_missing_photo: "/admin?section=cat&missingPhoto=true&combined=true&backlog=photo",
  sponsorship_proof_pending: "/admin/sponsorships?proof=pending",
  sponsorship_followup: "/admin/sponsorships?status=needs_followup",
  payment_pending: "/admin?section=payments#manual-confirmations",
  delivery_attention: "/admin?section=payments#delivery-jobs",
  content_drafts: "/admin/content?status=draft",
  content_expired: "/admin/content?quality=expired&backlog=content",
  media_failed: "/admin?section=cat#media-repairs",
};

const ROLE_TASK_KEYS: Record<AdminRole, TaskKey[]> = {
  staff: [
    "adoption_unassigned",
    "followup_overdue",
    "volunteer_pending",
    "animal_missing_photo",
    // No sponsorship_proof_pending: reviewing proof is treasurer/admin, and the drawer hides
    // its controls from staff, so the card led nowhere (BUG-28).
  ],
  treasurer: [
    "payment_pending",
    "delivery_attention",
    "sponsorship_proof_pending",
    "sponsorship_followup",
  ],
  admin: [
    "followup_overdue",
    "volunteer_pending",
    "animal_missing_photo",
    "payment_pending",
    "sponsorship_proof_pending",
    "sponsorship_followup",
    "content_drafts",
    "content_expired",
    "media_failed",
    "adoption_unassigned",
    "delivery_attention",
  ],
};

export function selectTaskDefinitions(role: AdminRole): TaskDefinition[] {
  return ROLE_TASK_KEYS[role].map((key) => ({
    key,
    ...taskCardText(key),
    href: TASK_HREFS[key],
  }));
}
