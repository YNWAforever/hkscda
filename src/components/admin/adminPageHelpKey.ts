import type { AdminRole } from "../../lib/admin/access";
import type { SetupHealthCheckId } from "../../lib/admin/setupHealth";
import type { AdminNavGroup } from "./adminNav";

export type AdminPageHelpKey =
  | "tasks"
  | "operations"
  | "animals"
  | "animal-editor"
  | "adoptions"
  | "adoption-statuses"
  | "volunteers"
  | "volunteer-policy"
  | "payments"
  | "payment-methods"
  | "sponsorship-proofs"
  | "supporters"
  | "content"
  | "content-editor"
  | "setup"
  | "access";

export const PAGE_HELP_ACTORS: Record<AdminPageHelpKey, readonly AdminRole[]> = {
  tasks: ["admin", "staff", "treasurer"],
  operations: ["admin", "staff", "treasurer"],
  animals: ["admin", "staff"],
  "animal-editor": ["admin", "staff"],
  adoptions: ["admin", "staff"],
  "adoption-statuses": ["admin"],
  volunteers: ["admin", "staff"],
  "volunteer-policy": ["admin"],
  payments: ["admin", "treasurer"],
  "payment-methods": ["admin", "treasurer"],
  "sponsorship-proofs": ["staff", "admin"],
  supporters: ["admin", "treasurer"],
  content: ["admin", "staff"],
  "content-editor": ["admin", "staff"],
  setup: ["admin", "staff", "treasurer"],
  access: ["admin"],
};

export const PAGE_HELP_SETUP_CHECK: Partial<Record<AdminPageHelpKey, SetupHealthCheckId>> = {
  animals: "animal_missing_photo",
  "animal-editor": "animal_missing_photo",
  adoptions: "adoption_unassigned",
  "adoption-statuses": "adoption_statuses",
  volunteers: "volunteer_pending",
  "volunteer-policy": "volunteer_policy",
  payments: "payment_pending",
  "payment-methods": "payment_methods",
  "sponsorship-proofs": "sponsorship_proof_pending",
  content: "content_expired",
  "content-editor": "content_expired",
};

const CONTENT_STATIC_PREFIXES = new Set([
  "pages",
  "library",
  "site",
  "documents",
  "annual-reports",
  "adoption",
  "adoption-guides",
  "adoption-impact",
  "knowledge",
  "about",
]);

const VOLUNTEER_POLICY_PATHS = [
  "/admin/volunteers/settings",
  "/admin/volunteers/daily-settings",
  "/admin/volunteers/assessments",
  "/admin/volunteers/sources",
  "/admin/volunteers/simulation",
] as const;

function matchesPath(path: string, prefix: string) {
  return path === prefix || path.startsWith(`${prefix}/`);
}

export function resolveAdminPageHelpKey({
  pathname,
  activeGroupId,
}: {
  pathname: string;
  activeGroupId: AdminNavGroup | null;
}): AdminPageHelpKey | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/admin/tasks") return "tasks";
  if (path === "/admin/operations") return "operations";
  if (path === "/admin/setup") return "setup";
  if (matchesPath(path, "/admin/access")) return "access";
  if (matchesPath(path, "/admin/coordinator/statuses")) return "adoption-statuses";
  if (path.startsWith("/admin/coordinator/")) return "adoptions";
  if (matchesPath(path, "/admin/payment-methods")) return "payment-methods";
  if (path.startsWith("/admin/payments")) return "payments";
  if (path.startsWith("/admin/sponsorships")) return "sponsorship-proofs";
  if (VOLUNTEER_POLICY_PATHS.some((prefix) => matchesPath(path, prefix))) {
    return "volunteer-policy";
  }
  if (path.startsWith("/admin/supporters")) return "supporters";
  if (path.startsWith("/admin/animals/")) return "animal-editor";
  if (path.startsWith("/admin/content/")) {
    const firstSegment = path.slice("/admin/content/".length).split("/")[0] ?? "";
    if (firstSegment && !CONTENT_STATIC_PREFIXES.has(firstSegment)) return "content-editor";
  }
  if (path.startsWith("/admin/volunteers") || path.startsWith("/admin/internships")) {
    return "volunteers";
  }
  switch (activeGroupId) {
    case "animals":
      return "animals";
    case "adoptions":
      return "adoptions";
    case "volunteers":
      return "volunteers";
    case "donations":
      return "payments";
    case "promotion":
      return "content";
    case "system":
      return "setup";
    default:
      return path === "/admin" ? "animals" : null;
  }
}
