import { z } from "zod";
import { readAdminJson } from "../../http/adminJson.server";
import { RequestBodyTooLargeError } from "../../http/publicJson.server";

import type { AdminUser } from "../../donations/supabase.server";

export type AdoptionCoordinatorService = ReturnType<
  typeof import("../service").createAdoptionCoordinatorService
>;
export type CoordinatorAuthorizer = (request: Request) => Promise<AdminUser>;
export type HandlerContext = {
  request: Request;
  params?: Record<string, string | undefined>;
};

/** The supporter holding an email, including a soft-deleted row (OPS-04). */
export type SupporterEmailLookup = (email: string) => Promise<{ deletedAt: string | null } | null>;

export type WithErrorsOptions = {
  /**
   * OPS-04: wired for manual intake only. When the new-supporter insert hits the email unique
   * constraint, this service-role lookup finds the existing supporter including a soft-deleted
   * one, so the response can name that case instead of the generic "choose the existing
   * supporter" advice.
   */
  lookupSupporterByEmail?: SupporterEmailLookup;
};

export function queryParams(request: Request) {
  return Object.fromEntries(new URL(request.url).searchParams);
}

export function jsonResponse(body: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("cache-control", "no-store");
  return Response.json(body, { ...init, headers });
}

export function csvResponse(csv: string, filename: string) {
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}

export async function jsonBody(request: Request) {
  try {
    return await readAdminJson(request);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError)
      throw jsonResponse({ error: "Request body too large" }, { status: 413 });
    throw jsonResponse({ error: "Invalid JSON body" }, { status: 400 });
  }
}

export function requiredUuid(params: HandlerContext["params"], key: string) {
  const value = params?.[key];
  if (!value || !z.string().uuid().safeParse(value).success) {
    throw jsonResponse({ error: `Invalid ${key}` }, { status: 400 });
  }
  return value;
}

export const badRequestDomainErrors = new Set([
  "Invalid case status",
  "Inactive case status",
  "Closing case status not allowed at intake",
  "reason_required",
  "Invalid match status",
  "Invalid assessment payload",
  "Assessment summary required",
  "Assessment note required",
  "Assessment field too long",
  "Invalid assessment next status",
  "Match notes too long",
  "Inactive match status",
  "Invalid followup status",
  "Inactive followup status",
  "Invalid coordinator task links",
  "Completed tasks require a completed date",
  "Completed tasks require an outcome or remarks",
  "Cancelled tasks require an outcome or remarks",
  "Invalid adoption outcome status",
  "Inactive adoption outcome status",
  "Invalid successful adoption outcome status",
  "Invalid joint adoption request",
  "Adopter filters match too many records",
  "Too many animal pipeline candidates; narrow the search or filters",
  "Invalid manual intake identity",
  "Unsupported coordinator export audit",
]);

export const notFoundDomainErrors = new Set([
  "Status not found",
  "Task not found",
  "Adoption case not found",
  "Adopter profile not found",
  "Supporter not found",
  "Export audit not found",
  "Match not found for adoption case",
  "Match not found",
]);

export const conflictDomainErrors = new Set([
  "System statuses cannot be deleted",
  "System status keys cannot be changed",
  "System status categories cannot be changed",
  // A system status's semantic flags are part of its identity (OPS-02): changing them can
  // block adoption finalisation or leave a closed case open.
  "System status flags cannot be changed",
  "Match must be approved before finalization",
  "Joint adoption requires both animals matched and approved",
  "Match does not belong to this joint adoption",
  "Adoption case is missing adopter profile",
  "Adoption case is missing supporter",
  "Approved match has no animal",
  // finalize_successful_adoption refusals (BUG-02, migration 20261029160000).
  "Animal already has a successful adoption",
  "Adoption case already finalized",
  "Adoption case is closed",
  // change_adoption_case_status refusal (BUG-34, migration 20261030100000). Its other new
  // refusal, a reopen without a note, raises the existing "reason_required" (400).
  "Finalized adoption case status cannot change",
  // animal_match create refusals (BUG-42, migration 20261030103000). A closed or finalised
  // case reuses "Adoption case is closed" and "Adoption case already finalized" above.
  "Animal is not available for matching",
  "Animal already has an active match for this case",
  // record_adoption_return_with_audit refusal (BUG-33, migration 20261030104000). An unknown
  // adoption is P0002 (404) and a blank reason is "reason_required" (400).
  "Adoption already returned",
]);

export async function responseError(error: Response) {
  const status = error.status;
  const contentType = error.headers.get("content-type") ?? "";

  if (contentType.includes("application/json")) {
    try {
      const body = await error.clone().json();
      if (body && typeof body === "object") {
        return jsonResponse(body, { status });
      }
    } catch {
      // Fall through to text/status normalization.
    }
  }

  let message = "";
  try {
    message = (await error.clone().text()).trim();
  } catch {
    message = "";
  }

  return jsonResponse({ error: message || error.statusText || "Request failed" }, { status });
}

/**
 * Conflicts the admin screens translate by code rather than showing the server's English text.
 * The body is `{ error: { code, message } }`, which `fetchAdminJson` turns into an
 * `AdminApiError` carrying the code.
 */
export const codedConflictDomainErrors = new Map([
  // match-create refusal (migration 20261125170000): an archived animal cannot be matched.
  ["Archived animal cannot be matched", "animal_archived"],
  ["assessment_conflict", "assessment_conflict"],
  ["match_conflict", "match_conflict"],
]);

export function domainError(error: { message: string }) {
  const normalizedMessage = error.message.toLowerCase();

  const conflictCode = codedConflictDomainErrors.get(error.message);
  if (conflictCode) {
    return jsonResponse({ error: { code: conflictCode, message: error.message } }, { status: 409 });
  }
  if (notFoundDomainErrors.has(error.message)) {
    return jsonResponse({ error: error.message }, { status: 404 });
  }
  if (
    conflictDomainErrors.has(error.message) ||
    (error instanceof Error &&
      normalizedMessage.includes("protected") &&
      (normalizedMessage.includes("status") ||
        normalizedMessage.includes("delete") ||
        normalizedMessage.includes("mutation")))
  ) {
    return jsonResponse({ error: error.message }, { status: 409 });
  }
  if (badRequestDomainErrors.has(error.message)) {
    return jsonResponse({ error: error.message }, { status: 400 });
  }

  return null;
}

// PostgREST names the constraint in the message (`… unique constraint "<name>"`);
// the details carry the clashing values, which stay private.
const uniqueViolationMessages = new Map([
  [
    "successful_adoption_case_number_key",
    "This case number is already in use. Use another number or reload.",
  ],
  [
    "coordinator_status_category_key_key",
    "A status with this key already exists in this category. Use another key.",
  ],
  [
    "supporter_email_key",
    "A supporter with this email already exists. Choose the existing supporter instead.",
  ],
]);

function uniqueViolationMessage(error: object) {
  const constraint = uniqueViolationConstraint(error);
  return (
    uniqueViolationMessages.get(constraint) ?? "This record already exists. Reload and try again."
  );
}

function uniqueViolationConstraint(error: object) {
  const message = "message" in error && typeof error.message === "string" ? error.message : "";
  return /unique constraint "([^"]+)"/.exec(message)?.[1] ?? "";
}

// OPS-04: the email belongs to a soft-deleted supporter. Both identity paths hide deleted
// rows and staff do not have CRM access, so "choose the existing supporter instead" was a
// dead end. The code lets the manual-intake screen show actionable copy in both languages.
const ARCHIVED_SUPPORTER_CODE = "supporter_archived";
const ARCHIVED_SUPPORTER_MESSAGE =
  "This email belongs to an archived supporter. Ask a treasurer or admin to unarchive that supporter, or record the intake without the email.";

/** PostgREST puts the clashing values in DETAIL, which never reaches the caller. */
function uniqueViolationEmail(error: object) {
  const details = "details" in error && typeof error.details === "string" ? error.details : "";
  return /Key \(email\)=\(([^)]+)\) already exists\./.exec(details)?.[1] ?? null;
}

async function archivedSupporterConflict(
  error: object,
  lookupSupporterByEmail: SupporterEmailLookup,
): Promise<Response | null> {
  const email = uniqueViolationEmail(error);
  if (!email) return null;
  try {
    const supporter = await lookupSupporterByEmail(email);
    if (!supporter?.deletedAt) return null;
  } catch (lookupError) {
    // A failed lookup must not turn a known 409 into a 500; fall back to the generic message.
    console.error(lookupError);
    return null;
  }
  return jsonResponse(
    { error: { code: ARCHIVED_SUPPORTER_CODE, message: ARCHIVED_SUPPORTER_MESSAGE } },
    { status: 409 },
  );
}

export async function withErrors(
  operation: () => Promise<Response>,
  options: WithErrorsOptions = {},
) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof Response) return responseError(error);
    if (error instanceof z.ZodError) {
      return jsonResponse({ error: "Invalid coordinator request" }, { status: 400 });
    }
    if (error && typeof error === "object" && "code" in error && error.code === "42501") {
      return jsonResponse({ error: "Forbidden" }, { status: 403 });
    }
    if (error && typeof error === "object" && "code" in error && error.code === "P0002") {
      return jsonResponse({ error: "Coordinator item not found" }, { status: 404 });
    }
    // A unique violation is a 409 (BUG-15), worded for the constraint that was hit (BUG-40).
    if (error && typeof error === "object" && "code" in error && error.code === "23505") {
      if (
        options.lookupSupporterByEmail &&
        uniqueViolationConstraint(error) === "supporter_email_key"
      ) {
        const archived = await archivedSupporterConflict(error, options.lookupSupporterByEmail);
        if (archived) return archived;
      }
      return jsonResponse({ error: uniqueViolationMessage(error) }, { status: 409 });
    }
    // A match or follow-up on an unknown case/animal id was a 500 (BUG-42). The
    // constraint text names private columns and values, so only a fixed message goes out.
    if (error && typeof error === "object" && "code" in error && error.code === "23503") {
      return jsonResponse({ error: "Linked record not found" }, { status: 404 });
    }
    if (error && typeof error === "object" && "code" in error && error.code === "23514") {
      // A trigger may raise one of the known domain refusals as 23514 (a status identity
      // guard, for example). Those carry a clear, fixed message and get their proper status;
      // any other check-constraint text stays private.
      const message = "message" in error && typeof error.message === "string" ? error.message : "";
      const known = domainError({ message });
      if (known) return known;
      return jsonResponse({ error: "Invalid coordinator request" }, { status: 400 });
    }
    if (error instanceof Error) {
      const response = domainError(error);
      if (response) return response;
    } else if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P0001" &&
      "message" in error &&
      typeof error.message === "string"
    ) {
      // RPC exceptions are plain PostgREST objects. Only exact, known domain
      // messages are public; arbitrary database text and details stay private.
      const response = domainError({ message: error.message });
      if (response) return response;
    }

    console.error(error);
    return jsonResponse({ error: "Could not process coordinator request" }, { status: 500 });
  }
}
