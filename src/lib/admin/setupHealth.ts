import type { TaskKey } from "../operations/taskCardText";

export const SETUP_HEALTH_SECTION_ORDER = [
  "daily",
  "adoptions",
  "payments",
  "content",
  "volunteers",
] as const;

export type SetupHealthSectionId = (typeof SETUP_HEALTH_SECTION_ORDER)[number];
export type SetupHealthState = "ok" | "attention" | "unavailable" | "info";
export type SetupHealthConfigCheckId =
  | "payment_methods"
  | "adoption_statuses"
  | "volunteer_policy"
  | "volunteer_generation"
  | "volunteer_job";
export type SetupHealthCheckId = TaskKey | SetupHealthConfigCheckId;

export type SetupHealthCheck = {
  id: SetupHealthCheckId;
  section: SetupHealthSectionId;
  state: SetupHealthState;
  href: string;
  /** A count for task checks, or the configured days for volunteer auto-generation. */
  value?: number;
};

export type SetupHealthResponse = {
  checks: SetupHealthCheck[];
  checkedAt: string;
};

export const SETUP_HEALTH_TASK_SECTIONS: Record<TaskKey, SetupHealthSectionId> = {
  animal_missing_photo: "daily",
  media_failed: "daily",
  adoption_unassigned: "adoptions",
  followup_overdue: "adoptions",
  payment_pending: "payments",
  delivery_attention: "payments",
  sponsorship_proof_pending: "payments",
  sponsorship_followup: "payments",
  content_drafts: "content",
  content_expired: "content",
  volunteer_pending: "volunteers",
};

export function isSetupHealthTaskCheckId(id: SetupHealthCheckId): id is TaskKey {
  return Object.hasOwn(SETUP_HEALTH_TASK_SECTIONS, id);
}
