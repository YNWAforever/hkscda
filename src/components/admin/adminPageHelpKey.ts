import type { AdminNavGroup } from "./adminNav";

export type AdminPageHelpKey =
  | "tasks"
  | "operations"
  | "animals"
  | "adoptions"
  | "volunteers"
  | "payments"
  | "supporters"
  | "content"
  | "setup"
  | "access";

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
  if (path === "/admin/access" || path.startsWith("/admin/access/")) return "access";
  if (path.startsWith("/admin/coordinator/")) return "adoptions";
  if (path.startsWith("/admin/payment-methods") || path.startsWith("/admin/payments")) {
    return "payments";
  }
  if (path.startsWith("/admin/sponsorships")) return "payments";
  if (path.startsWith("/admin/supporters")) return "supporters";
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
