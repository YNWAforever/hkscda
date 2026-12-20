import type { RequestTiming, RequestTimingStage } from "../operations/requestTiming.server";
import { createRequestTiming } from "../operations/requestTiming.server";

export function createAdminTiming(now = () => performance.now()): RequestTiming {
  return createRequestTiming(now);
}

export function isAdminApiPath(pathname: string): boolean {
  return pathname.startsWith("/api/admin/");
}

const ADMIN_API_STATIC_SEGMENTS = new Set([
  "about-pages",
  "access",
  "activities",
  "activity",
  "adopters",
  "adopters.csv",
  "adoption-guide-releases",
  "adoption-impact",
  "adoption-information",
  "adoption-instructions",
  "adoptions",
  "animals",
  "animals.csv",
  "annual-reports",
  "applications",
  "archive",
  "arrival-sources",
  "assessments",
  "assignment-assignees",
  "assignment-bulk",
  "assignments",
  "attendance",
  "audit",
  "bank-match-operations",
  "bank-statement-preview",
  "bootstrap",
  "bulk",
  "calendar",
  "cancel",
  "cases",
  "cases.csv",
  "catch-up",
  "clone",
  "consents",
  "content",
  "content-review",
  "daily-settings",
  "deliveries",
  "delivery",
  "delivery-jobs",
  "documents",
  "donations",
  "donations.csv",
  "download",
  "draft",
  "draft-photo-upload-url",
  "end",
  "exports",
  "faq",
  "finalize",
  "finance",
  "followup-assignees",
  "followup-assignment",
  "followup-bulk",
  "followups",
  "format-preview",
  "governance",
  "group-enquiries",
  "history",
  "identity-search",
  "imports",
  "intake",
  "internal",
  "internships",
  "invites",
  "items",
  "jobs",
  "knowledge",
  "link-search",
  "links",
  "list",
  "login",
  "logout",
  "manual",
  "match-options",
  "matches",
  "me",
  "media",
  "media-finalize",
  "media-preview",
  "media-repairs",
  "media-upload-target",
  "notification-drafts",
  "onboarding",
  "operations",
  "overview",
  "partner-logos",
  "payment-methods",
  "payments",
  "payments.csv",
  "people",
  "photo-upload-url",
  "photo-framing",
  "photos",
  "pipeline",
  "pledges",
  "positions",
  "preview",
  "proof",
  "proof-url",
  "publication",
  "publication-metadata",
  "publish",
  "qualifications",
  "receipts",
  "reconcile",
  "refresh",
  "reference-data",
  "registrations",
  "reminder-draft",
  "reports",
  "resend",
  "restore",
  "resume",
  "retry",
  "return",
  "return-to-draft",
  "review",
  "review-bulk",
  "reviewer-bulk",
  "revisions",
  "rows",
  "runtime",
  "search-gaps",
  "session",
  "settings",
  "setup-history",
  "setup-health",
  "simulation",
  "site",
  "social-copy",
  "sources",
  "sponsorships",
  "status",
  "statuses",
  "story-profile",
  "submit",
  "successful-adoptions",
  "successful-adoptions.csv",
  "summary",
  "supporters",
  "supporters.csv",
  "tag-bulk",
  "task-overview",
  "tasks",
  "tasks.csv",
  "updates",
  "upload-target",
  "users",
  "void",
  "volunteers",
  "withdraw",
]);

const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEGMENT = /^\d+$/;

/** Keep log/Server-Timing labels static and free of record ids or query strings. */
export function adminTimingAction(pathname: string): string {
  const clean = pathname.split(/[?#]/, 1)[0]?.replace(/\/+$/, "") ?? "";
  const segments = clean.split("/").filter(Boolean);
  if (segments.length < 3 || segments[0] !== "api" || segments[1] !== "admin") {
    return "/api/admin";
  }
  const labels = segments.slice(2).map((segment) => {
    const lower = segment.toLowerCase();
    if (ADMIN_API_STATIC_SEGMENTS.has(lower)) return lower;
    if (UUID_SEGMENT.test(segment) || NUMERIC_SEGMENT.test(segment)) return ":id";
    return ":param";
  });
  return `/api/admin/${labels.join("/")}`.slice(0, 120);
}

export function serverTimingFields(
  totalDurationMs: number,
  stages: Partial<Record<RequestTimingStage, number>>,
  prefix = "admin",
): string[] {
  return [
    `${prefix};dur=${totalDurationMs.toFixed(1)}`,
    ...Object.entries(stages).map(([stage, duration]) => `${stage};dur=${duration.toFixed(1)}`),
  ];
}

/** Append Server-Timing without dropping cache-control or set-cookie headers. */
export function withServerTiming(response: Response, fields: string[]): Response {
  const headers = new Headers(response.headers);
  headers.set(
    "server-timing",
    [headers.get("server-timing"), ...fields].filter(Boolean).join(", "),
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function logAdminRequest(input: {
  action: string;
  method: string;
  status: number;
  durationMs: number;
  stages: Partial<Record<RequestTimingStage, number>>;
}) {
  console.info(
    JSON.stringify({
      event: "admin_request",
      action: input.action,
      method: input.method,
      status: input.status,
      duration_ms: Math.round(input.durationMs * 10) / 10,
      stages: input.stages,
    }),
  );
}
