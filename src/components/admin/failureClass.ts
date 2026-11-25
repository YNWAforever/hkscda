export type FailureClass = "session" | "forbidden" | "not_found" | "server" | "network" | "unknown";

function classOfStatus(error: unknown): FailureClass | null {
  if (typeof error !== "object" || error === null || !("status" in error)) return null;
  const status = (error as { status: unknown }).status;
  if (status === null) return "network";
  if (typeof status !== "number") return null;
  if (status === 401) return "session";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status >= 500 && status <= 599) return "server";
  return null;
}

/**
 * Which kind of failure `error` is, from the HTTP status `fetchAdminJson` puts on what it
 * throws: 401 (which is also what an `AdminSessionError` carries, so a lapsed or changed session
 * of any kind) is "session", 403 is "forbidden", 404 is "not_found", 5xx is "server", a request
 * that never got a response (status `null`) is "network". An error with no status of its own is
 * classified by its `cause`, one level down, so a wrapper such as `PipelineLookupError` reads as
 * what it wraps. Anything else is "unknown".
 */
export function failureClass(error: unknown): FailureClass {
  const own = classOfStatus(error);
  if (own) return own;
  if (typeof error === "object" && error !== null && "cause" in error) {
    return classOfStatus((error as { cause: unknown }).cause) ?? "unknown";
  }
  return "unknown";
}

/**
 * Whether `error` says the session has lapsed: an `AdminSessionError` or anything else carrying
 * status 401, read through one level of `cause` exactly as `failureClass` reads it, so a wrapper
 * such as `PipelineLookupError` around a 401 counts. The expiry redirect and the query retry
 * policy share this one rule.
 */
export function isLapsedSession(error: unknown): boolean {
  return failureClass(error) === "session";
}

/** React Query's own default number of query retries in the browser. */
const QUERY_RETRIES = 3;

function numericStatus(value: unknown): number | null {
  if (typeof value !== "object" || value === null || !("status" in value)) return null;
  const status = (value as { status: unknown }).status;
  return typeof status === "number" ? status : null;
}

/**
 * Whether the server answered with a client error that asking again cannot change: a 403, a
 * 404, a 409, a 422 and the like (read through one level of `cause`, like `failureClass`).
 * 408 and 429 are about timing, so they stay retryable.
 */
function isSettledClientError(error: unknown): boolean {
  const status =
    numericStatus(error) ??
    (typeof error === "object" && error !== null && "cause" in error
      ? numericStatus((error as { cause: unknown }).cause)
      : null);
  return status !== null && status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/**
 * The query retry policy: up to three retries as React Query would do by default, but none for
 * a lapsed session, which a retry cannot fix and which only delays the sign-in redirect, and
 * none for any other settled 4xx answer: a missing record or a refused area used to sit on a
 * loading state for about seven seconds of back-off before its failure was shown.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  return failureCount < QUERY_RETRIES && !isLapsedSession(error) && !isSettledClientError(error);
}
