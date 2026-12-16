import { volunteerErrorMessage } from "../volunteers/apiResult";
import type { QueryClient } from "@tanstack/react-query";
import { redirect } from "@tanstack/react-router";

import {
  canRoleAccessAdminArea,
  getFirstAllowedAdminRoute,
  type AdminAccessArea,
  type AdminIdentity,
} from "./access";
import { ADMIN_IDENTITY_QUERY_KEY, adminIdentityQueryOptions } from "./identity";
import type { AdminLanguage } from "./language";
import { ADMIN_SESSION_ASSERTION_HEADER } from "./sessionAssertion";
import {
  adminSessionSnapshot,
  bootstrapAdminSessionDetailed,
  clearAdminSession,
  ensureAdminSession,
  logoutAdminSession,
  refreshAdminSession,
  type AdminSessionBootstrap,
} from "./sessionMemory";

export type AdminMeResponse = {
  admin: AdminIdentity;
};

/**
 * The `reason` the sign-in page shows when the server refused the signed-in account itself:
 * its admin row was removed, or it was disabled or demoted out of every area (AUTH-02). It is
 * a plain search value so the redirect can carry it, and any other value is ignored.
 */
export const NO_ADMIN_ACCESS_LOGIN_REASON = "no_admin_access";
export type AdminLoginReason = typeof NO_ADMIN_ACCESS_LOGIN_REASON;

export type AdminApiErrorFields = Record<string, string[]>;

/**
 * Why the browser could not get an admin access token. The error's `message` stays zh-HK,
 * as it always was, so code that matches on it keeps working; a screen shows the text for
 * the active language with `adminErrorMessage`.
 */
export type AdminSessionErrorCode = "not_signed_in" | "identity_changed";

const SESSION_ERROR_TEXT: Record<AdminSessionErrorCode, Record<AdminLanguage, string>> = {
  not_signed_in: { zh: "未登入", en: "Not signed in. Sign in again." },
  identity_changed: {
    zh: "登入身份已變更，請重新載入頁面。",
    en: "Your signed-in account has changed. Reload the page.",
  },
};

export function adminSessionErrorText(
  code: AdminSessionErrorCode,
  language: AdminLanguage = "zh",
): string {
  return SESSION_ERROR_TEXT[code][language];
}

export class AdminSessionError extends Error {
  /** A lapsed session is what a 401 means, so a failure screen can treat the two alike. */
  readonly status = 401;

  constructor(readonly code: AdminSessionErrorCode) {
    super(adminSessionErrorText(code));
    this.name = "AdminSessionError";
  }
}

/**
 * An error `fetchAdminJson` throws for a response that carried no structured error. Its
 * message is exactly what the plain `Error` it replaces carried; `status` is the HTTP status.
 */
export class AdminHttpError extends Error {
  /** The machine-readable code of a flat `{ error, code }` body, when the route sends one. */
  readonly code?: string;

  constructor(
    message: string,
    readonly status: number | null,
    code?: string,
  ) {
    super(message);
    this.name = "AdminHttpError";
    if (code) this.code = code;
  }
}

/**
 * The message to show for a caught error in `language`: the translated text for a session
 * error, the error's own message for any other `Error`, and `null` for anything else so
 * the caller can use its own fallback. Messages that come from the server are shown as sent.
 */
export function adminErrorMessage(error: unknown, language: AdminLanguage = "zh"): string | null {
  if (error instanceof AdminSessionError) return adminSessionErrorText(error.code, language);
  return error instanceof Error ? error.message : null;
}

export class AdminApiError extends Error {
  constructor({
    status,
    code,
    message,
    fields,
  }: {
    status: number;
    code?: string;
    message: string;
    fields?: AdminApiErrorFields;
  }) {
    super(message);
    this.name = "AdminApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }

  readonly status: number;
  readonly code?: string;
  readonly fields?: AdminApiErrorFields;
}

const ASSERTION_CLOCK_SKEW_MS = 2_000;

async function getAdminSessionCredentials(expectedActorUserId?: string) {
  let session;
  try {
    session = await ensureAdminSession();
  } catch (error) {
    throw sessionFailure(error);
  }
  if (expectedActorUserId && session.authUserId !== expectedActorUserId)
    throw new AdminSessionError("identity_changed");
  const assertion =
    session.assertion &&
    typeof session.assertionExpiresAt === "number" &&
    session.assertionExpiresAt - ASSERTION_CLOCK_SKEW_MS > Date.now()
      ? session.assertion
      : undefined;
  return { accessToken: session.accessToken, assertion };
}

export async function getAdminAccessToken(expectedActorUserId?: string) {
  // The token lives only in this tab's memory; the persistent half of the session is the
  // HttpOnly refresh cookie behind the session BFF endpoints.
  return (await getAdminSessionCredentials(expectedActorUserId)).accessToken;
}

/**
 * What a failed token refresh means to the caller. Only a refused refresh token (or no session
 * at all) is a lapsed session. A rate-limited or unavailable session service, or a request that
 * never got a response, is a temporary failure: it keeps its 429/503/no status so the screen
 * shows a retry, instead of reading as a 401 that clears the cache and sends staff to sign-in.
 */
function sessionFailure(error: unknown): Error {
  if (error instanceof TypeError) return new AdminHttpError(error.message, null);
  const reason =
    error instanceof Error && error.name === "AdminSessionRequestError"
      ? (error as { reason?: unknown }).reason
      : undefined;
  if (reason === "rate_limited" || reason === "unavailable")
    return new AdminHttpError(
      "Sign-in is temporarily unavailable. Please try again later.",
      reason === "rate_limited" ? 429 : 503,
    );
  return new AdminSessionError("not_signed_in");
}

/** Puts `status` on `error` if it can; `false`, never a throw, when it cannot. */
function attachStatus(error: Error, status: number | null): boolean {
  // defineProperty throws on a frozen or non-extensible error and on a non-configurable own
  // `status`; any of those means the error keeps what it has.
  try {
    Object.defineProperty(error, "status", { value: status, configurable: true });
  } catch {
    return false;
  }
  return (error as { status?: unknown }).status === status;
}

function isSameOriginAdminApiPath(path: string) {
  try {
    const base = typeof window === "undefined" ? "https://admin.invalid" : window.location.origin;
    const url = new URL(path, base);
    return url.origin === base && url.pathname.startsWith("/api/admin/");
  } catch {
    return false;
  }
}

async function requestAdminJson(
  path: string,
  init: RequestInit | undefined,
  credentials: { accessToken: string; assertion?: string },
) {
  const isFormData = init?.body instanceof FormData;
  const assertionHeaders: Record<string, string> =
    credentials.assertion && isSameOriginAdminApiPath(path)
      ? { [ADMIN_SESSION_ASSERTION_HEADER]: credentials.assertion }
      : {};
  return fetch(path, {
    ...init,
    headers: {
      ...(isFormData ? {} : { "content-type": "application/json" }),
      authorization: `Bearer ${credentials.accessToken}`,
      ...init?.headers,
      ...assertionHeaders,
    },
  }).catch((error: unknown) => {
    // A request that never got a response has no status. The error is rethrown as it was, so
    // its message and class are unchanged.
    if (!(error instanceof Error) || error.name === "AbortError") throw error;
    if (attachStatus(error, null)) throw error;
    // A frozen error, or one whose own `status` cannot be redefined, cannot carry this status,
    // so it is wrapped with the same message.
    throw new AdminHttpError(error.message, null);
  });
}

export async function fetchAdminJson<T>(
  path: string,
  init?: RequestInit,
  expectedActorUserId?: string,
): Promise<T> {
  let credentials = await getAdminSessionCredentials(expectedActorUserId);
  let response = await requestAdminJson(path, init, credentials);
  if (response.status === 401 && adminSessionSnapshot()) {
    // The access token expired between the memory check and the request (or was revoked):
    // the refresh cookie may still be valid, so rotate once and retry once. A second 401 is
    // a real session failure and flows into the normal error mapping below.
    try {
      await refreshAdminSession();
    } catch (error) {
      const failure = sessionFailure(error);
      if (failure instanceof AdminSessionError) clearAdminSession();
      throw failure;
    }
    credentials = await getAdminSessionCredentials(expectedActorUserId);
    response = await requestAdminJson(path, init, credentials);
  }

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const structuredError = structuredAdminApiError(response.status, body);
    if (structuredError) throw structuredError;
    if (path.includes("/volunteers"))
      throw new AdminApiError({
        status: response.status,
        message: volunteerErrorMessage(body, response.status),
      });

    throw new AdminHttpError(
      body && typeof body === "object" && typeof body.error === "string"
        ? body.error
        : "API request failed",
      response.status,
      body && typeof body === "object"
        ? safeErrorCode((body as { code?: unknown }).code)
        : undefined,
    );
  }

  const result = (await response.json()) as T;
  if (expectedActorUserId) await getAdminAccessToken(expectedActorUserId);
  return result;
}

export async function fetchAdminIdentity() {
  return fetchAdminJson<AdminMeResponse>("/api/admin/me");
}

function structuredAdminApiError(status: number, body: unknown): AdminApiError | null {
  if (!body || typeof body !== "object") return null;
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== "object" || Array.isArray(error)) return null;

  const details = error as {
    code?: unknown;
    message?: unknown;
    fields?: unknown;
  };
  const message =
    typeof details.message === "string" && details.message.trim()
      ? details.message
      : "API request failed";

  return new AdminApiError({
    status,
    code: safeErrorCode(details.code),
    message,
    fields: safeErrorFields(details.fields),
  });
}

function safeErrorCode(value: unknown) {
  return typeof value === "string" && /^[a-z_]{1,64}$/.test(value) ? value : undefined;
}

function safeErrorFields(value: unknown): AdminApiErrorFields | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;

  const fields = Object.entries(value).reduce<AdminApiErrorFields>((result, [key, messages]) => {
    if (
      key.length > 0 &&
      Array.isArray(messages) &&
      messages.every((message) => typeof message === "string")
    ) {
      result[key] = messages;
    }
    return result;
  }, {});

  return Object.keys(fields).length > 0 ? fields : undefined;
}

export async function requireSignedInAdminIdentity(queryClient: QueryClient) {
  let bootstrapped: AdminSessionBootstrap;
  try {
    bootstrapped = await bootstrapAdminSessionDetailed();
  } catch (error) {
    const reason = bootstrapFailureReason(error);
    if (reason === "no_admin_access") {
      queryClient.removeQueries({ queryKey: ADMIN_IDENTITY_QUERY_KEY });
      clearAdminSession();
      await logoutAdminSession().catch(() => undefined);
      throw redirect({
        to: "/admin/login",
        search: { reason: NO_ADMIN_ACCESS_LOGIN_REASON },
      });
    }
    if (reason === "not_signed_in" || error instanceof AdminSessionError) {
      queryClient.removeQueries({ queryKey: ADMIN_IDENTITY_QUERY_KEY });
      clearAdminSession();
      throw redirect({ to: "/admin/login" });
    }
    if (reason === "rate_limited" || reason === "unavailable") {
      const status = (error as { status?: unknown }).status;
      throw new AdminHttpError(
        "Sign-in is temporarily unavailable. Please try again later.",
        status === null
          ? null
          : typeof status === "number"
            ? status
            : reason === "rate_limited"
              ? 429
              : 503,
      );
    }
    throw error;
  }

  const session = bootstrapped.tokens;
  if (bootstrapped.admin) {
    if (
      bootstrapped.admin.authUserId !== session.authUserId ||
      bootstrapped.admin.status !== "active"
    ) {
      queryClient.removeQueries({ queryKey: ADMIN_IDENTITY_QUERY_KEY });
      clearAdminSession();
      throw new AdminSessionError("identity_changed");
    }
    // The cold bootstrap already verified this identity, so the layout and page queries can
    // start immediately without a second GET /api/admin/me.
    const response: AdminMeResponse = { admin: bootstrapped.admin };
    queryClient.setQueryData(ADMIN_IDENTITY_QUERY_KEY, response);
    return response;
  }
  const cachedIdentity = queryClient.getQueryData<AdminMeResponse>(ADMIN_IDENTITY_QUERY_KEY);
  if (cachedIdentity && cachedIdentity.admin.authUserId !== session.authUserId) {
    queryClient.removeQueries({ queryKey: ADMIN_IDENTITY_QUERY_KEY });
  }
  // ensureQueryData is what makes AdminLayout's later useQuery a cache hit
  // instead of a second GET /api/admin/me.
  try {
    return await queryClient.ensureQueryData(adminIdentityQueryOptions());
  } catch (error) {
    // The tab still holds a session token the server no longer accepts (401): revoked, signed
    // out elsewhere, or tampered with (BUG-31). Or the server accepted the account and then
    // refused it admin access (403) because its admin row was removed, disabled or demoted
    // while it was signed in (AUTH-02). Neither can recover on this browser, so both sign out
    // locally; without that the route rendered a full-page load failure whose retry could
    // never succeed and which offered no way to sign out.
    const forbidden = isForbiddenIdentityError(error);
    if (!forbidden && !isLapsedSessionError(error)) throw error;
    queryClient.removeQueries({ queryKey: ADMIN_IDENTITY_QUERY_KEY });
    clearAdminSession();
    await logoutAdminSession().catch(() => undefined);
    // A lapsed session just needs signing in again; a refused account is told why, using the
    // same bilingual refusal message completeSignIn shows for a refused sign-in (BUG-57).
    throw forbidden
      ? redirect({
          to: "/admin/login",
          search: { reason: NO_ADMIN_ACCESS_LOGIN_REASON },
        })
      : redirect({ to: "/admin/login" });
  }
}

function bootstrapFailureReason(error: unknown) {
  if (!error || typeof error !== "object" || !("reason" in error)) return null;
  const reason = (error as { reason?: unknown }).reason;
  return reason === "not_signed_in" ||
    reason === "no_admin_access" ||
    reason === "rate_limited" ||
    reason === "unavailable"
    ? reason
    : null;
}

/**
 * A 403 from the identity fetch means the account is refused, not that one area is
 * forbidden, so only the identity fetch classifies it this way. A 403 from an ordinary
 * mutation keeps its usual "forbidden" meaning and must not sign anyone out.
 */
function isForbiddenIdentityError(error: unknown) {
  return error instanceof Error && (error as { status?: unknown }).status === 403;
}

function isLapsedSessionError(error: unknown) {
  return (
    error instanceof AdminSessionError ||
    (error instanceof Error && (error as { status?: unknown }).status === 401)
  );
}

export async function requireAdminPageAccess(area: AdminAccessArea, queryClient: QueryClient) {
  const { admin } = await requireSignedInAdminIdentity(queryClient);
  if (!canRoleAccessAdminArea(admin.role, area)) {
    throw redirect({
      to: "/admin/access-denied",
      search: { area },
    } as never);
  }
  return admin;
}

export function firstAllowedAdminRouteForIdentity(admin: AdminIdentity | null | undefined) {
  return admin ? getFirstAllowedAdminRoute(admin.role) : "/admin/login";
}
