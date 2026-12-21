export type ContentWorkspaceTab = "pages" | "library" | "review" | "site";

const LIBRARY_PATHS = new Set([
  "/admin/content/library",
  "/admin/content/documents",
  "/admin/content/annual-reports",
]);

const SITE_CONTENT_PATHS = new Set([
  "/admin/content/site",
  "/admin/faq",
  "/admin/content/adoption",
  "/admin/content/adoption-guides",
  "/admin/content/adoption-impact",
  "/admin/content/knowledge",
  "/admin/governance",
  "/admin/content/about",
  "/admin/site/partner-logos",
]);

/**
 * The content workspace has four top-level views. `/admin/content` is the promotional-content
 * list (part of Pages) unless a publication review focus route is active.
 */
export function getContentWorkspaceTab(pathname: string, search = ""): ContentWorkspaceTab {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (SITE_CONTENT_PATHS.has(path)) return "site";
  if (LIBRARY_PATHS.has(path)) return "library";
  if (path === "/admin/content/pages") return "pages";
  const query = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(query);
  const quality = params.get("quality");
  const backlog = params.get("backlog");
  if (
    quality === "expired" ||
    quality === "scheduled" ||
    backlog === "content" ||
    backlog === "draft"
  ) {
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
