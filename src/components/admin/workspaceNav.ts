export type ContentWorkspaceTab = "pages" | "library" | "review";

const LIBRARY_PATHS = new Set([
  "/admin/content/library",
  "/admin/content/documents",
  "/admin/content/annual-reports",
  "/admin/site/partner-logos",
]);

/**
 * The content workspace has three top-level views. `/admin/content` is the promotional-content
 * list (part of Pages) unless the publication review queue's `quality` filter is active.
 */
export function getContentWorkspaceTab(pathname: string, search = ""): ContentWorkspaceTab {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (LIBRARY_PATHS.has(path)) return "library";
  const query = search.startsWith("?") ? search.slice(1) : search;
  const quality = new URLSearchParams(query).get("quality");
  if (path === "/admin/content" && (quality === "expired" || quality === "scheduled")) {
    return "review";
  }
  return "pages";
}

export const ADOPTION_WORKSPACE_ORDER = [
  "applications",
  "coordinator-inbox",
  "coordinator-tasks",
  "coordinator-intake",
  "coordinator-adopters",
  "coordinator-reports",
] as const;

export const DONATION_WORKSPACE_ORDER = ["payments", "sponsorship-pledges", "supporters"] as const;
