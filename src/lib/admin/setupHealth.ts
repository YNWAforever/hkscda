import type { AdminRole } from "./access";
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
export const SETUP_HEALTH_CONFIG_CHECK_IDS = [
  "payment_methods",
  "adoption_statuses",
  "volunteer_policy",
  "volunteer_generation",
  "volunteer_job",
] as const;
export type SetupHealthConfigCheckId = (typeof SETUP_HEALTH_CONFIG_CHECK_IDS)[number];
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

export function groupSetupHealthChecks(checks: readonly SetupHealthCheck[]) {
  return {
    attention: checks.filter((check) => check.state === "attention"),
    unavailable: checks.filter((check) => check.state === "unavailable"),
    info: checks.filter((check) => check.state === "info"),
    healthy: checks.filter((check) => check.state === "ok"),
  };
}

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

const SETUP_HEALTH_TASK_CHECK_IDS = Object.keys(SETUP_HEALTH_TASK_SECTIONS) as TaskKey[];

export function isSetupHealthTaskCheckId(id: SetupHealthCheckId): id is TaskKey {
  return Object.hasOwn(SETUP_HEALTH_TASK_SECTIONS, id);
}

export function isSetupHealthConfigCheckId(id: string): id is SetupHealthConfigCheckId {
  return (SETUP_HEALTH_CONFIG_CHECK_IDS as readonly string[]).includes(id);
}

export function isSetupHealthCheckId(id: string): id is SetupHealthCheckId {
  return isSetupHealthConfigCheckId(id) || SETUP_HEALTH_TASK_CHECK_IDS.includes(id as TaskKey);
}

/**
 * Roles whose Setup response includes the check. This mirrors the role-filtered task catalogue
 * and the server's config-check gates so help links never jump to a check the role cannot see.
 */
export const SETUP_HEALTH_CHECK_ROLES: Record<SetupHealthCheckId, readonly AdminRole[]> = {
  animal_missing_photo: ["staff", "admin"],
  media_failed: ["admin"],
  adoption_unassigned: ["staff", "admin"],
  followup_overdue: ["staff", "admin"],
  payment_pending: ["treasurer", "admin"],
  delivery_attention: ["treasurer", "admin"],
  sponsorship_proof_pending: ["treasurer", "admin"],
  sponsorship_followup: ["treasurer", "admin"],
  content_drafts: ["admin"],
  content_expired: ["admin"],
  volunteer_pending: ["staff", "admin"],
  payment_methods: ["staff", "treasurer", "admin"],
  adoption_statuses: ["admin"],
  volunteer_policy: ["admin"],
  volunteer_generation: ["admin"],
  volunteer_job: ["staff", "admin"],
};

export function setupCheckVisibleToRole(id: SetupHealthCheckId, role: AdminRole) {
  return SETUP_HEALTH_CHECK_ROLES[id].includes(role);
}
