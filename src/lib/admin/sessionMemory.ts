/**
 * The admin access token lives only in this module's memory.
 *
 * The persistent half of the session is an HttpOnly, Secure, SameSite=Strict refresh cookie
 * scoped to `/api/admin/session` (set by the BFF endpoints), so no admin JWT is written to
 * `localStorage`/`sessionStorage` and an XSS cannot read a long-lived credential. A page load
 * bootstraps by calling `/session/bootstrap`; the returned access token is kept here for the
 * tab's lifetime (Bearer requests to the unchanged data APIs) and re-obtained on reload before
 * it expires. Fallback refreshes during the session continue to use `/refresh`.
 */
import type { AdminIdentity } from "./access";

export type AdminSessionTokenSet = {
  accessToken: string;
  /** Unix epoch milliseconds. */
  expiresAt: number;
  /** The Supabase auth user id, used to fence requests against account switches. */
  authUserId: string;
  /** Short-lived server-signed proof bound to this exact access token. */
  assertion?: string;
  /** Unix epoch milliseconds at which the assertion expires. */
  assertionExpiresAt?: number;
};

export const ADMIN_SESSION_LOGIN_PATH = "/api/admin/session/login";
export const ADMIN_SESSION_BOOTSTRAP_PATH = "/api/admin/session/bootstrap";
export const ADMIN_SESSION_REFRESH_PATH = "/api/admin/session/refresh";
export const ADMIN_SESSION_LOGOUT_PATH = "/api/admin/session/logout";

/** Treat a token this close to expiry as gone, so a request cannot race the clock. */
const EXPIRY_SKEW_MS = 5_000;

let current: AdminSessionTokenSet | null = null;
let refreshInFlight: Promise<AdminSessionTokenSet> | null = null;
let bootstrapInFlight: Promise<AdminSessionBootstrap> | null = null;
let sessionVersion = 0;
const listeners = new Set<() => void>();

/** Why a session request did not produce a usable token. */
export type AdminSessionRequestFailure = "invalid_credentials" | "rate_limited" | "unavailable";

export class AdminSessionRequestError extends Error {
  constructor(readonly reason: AdminSessionRequestFailure) {
    super(`Admin session request failed: ${reason}`);
    this.name = "AdminSessionRequestError";
  }
}

export type AdminSessionBootstrap = {
  tokens: AdminSessionTokenSet;
  /** Present after a cold bootstrap that returned the verified admin identity. */
  admin?: AdminIdentity;
};

export type AdminSessionBootstrapFailure =
  | "not_signed_in"
  | "no_admin_access"
  | "rate_limited"
  | "unavailable";

export class AdminSessionBootstrapError extends Error {
  constructor(
    readonly reason: AdminSessionBootstrapFailure,
    readonly status: number | null = null,
  ) {
    super(`Admin session bootstrap failed: ${reason}`);
    this.name = "AdminSessionBootstrapError";
  }
}

function notify() {
  for (const listener of listeners) listener();
}

export function adminSessionSnapshot(): AdminSessionTokenSet | null {
  return current;
}

/** The token only while it can still be used; an expired one is treated as absent. */
export function adminSessionUsable(): AdminSessionTokenSet | null {
  if (!current || current.expiresAt - EXPIRY_SKEW_MS <= Date.now()) return null;
  return current;
}

export function setAdminSession(tokens: AdminSessionTokenSet) {
  sessionVersion += 1;
  current = tokens;
  notify();
}

export function clearAdminSession() {
  sessionVersion += 1;
  // Any response already in flight belongs to the previous session state.
  refreshInFlight = null;
  bootstrapInFlight = null;
  if (current === null) return;
  current = null;
  notify();
}

/**
 * Test seam: stand in for a completed sign-in without running the BFF or touching storage.
 * The admin fetch tests (and the browser fixtures) use this to seed the in-memory token that
 * production gets from `/api/admin/session/login`; nothing is written to localStorage.
 */
export function seedAdminSessionForTests(
  input: { accessToken?: string; authUserId?: string; expiresAt?: number } = {},
) {
  setAdminSession({
    accessToken: input.accessToken ?? "test-admin-access-token",
    authUserId: input.authUserId ?? "test-admin-auth-user",
    expiresAt: input.expiresAt ?? Date.now() + 3_600_000,
  });
}

/** Test seam: forget a seeded or real session between cases. */
export function resetAdminSessionForTests() {
  clearAdminSession();
}

/** Notifies on every session change (token set, refreshed token, cleared session). */
export function subscribeAdminSession(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Notifies `listener` only when a session that existed is gone — the admin shell uses this as
 * the sign-out/expiry signal that used to come from Supabase's `SIGNED_OUT` event.
 */
export function subscribeAdminSessionCleared(listener: () => void) {
  let hadSession = current !== null;
  return subscribeAdminSession(() => {
    const hasSession = current !== null;
    if (hadSession && !hasSession) listener();
    hadSession = hasSession;
  });
}

function parseTokenSet(value: unknown): AdminSessionTokenSet {
  const body = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  if (
    !body ||
    typeof body.accessToken !== "string" ||
    !body.accessToken ||
    typeof body.expiresAt !== "number" ||
    !Number.isFinite(body.expiresAt) ||
    typeof body.authUserId !== "string" ||
    !body.authUserId
  ) {
    throw new AdminSessionRequestError("unavailable");
  }
  const tokenSet: AdminSessionTokenSet = {
    accessToken: body.accessToken,
    expiresAt: body.expiresAt,
    authUserId: body.authUserId,
  };
  if (
    typeof body.assertion === "string" &&
    body.assertion &&
    typeof body.assertionExpiresAt === "number" &&
    Number.isFinite(body.assertionExpiresAt)
  ) {
    tokenSet.assertion = body.assertion;
    tokenSet.assertionExpiresAt = body.assertionExpiresAt;
  }
  return tokenSet;
}

function parseAdminIdentity(value: unknown, expectedAuthUserId: string): AdminIdentity {
  if (!value || typeof value !== "object") {
    throw new AdminSessionBootstrapError("unavailable", 503);
  }
  const admin = value as Record<string, unknown>;
  if (
    typeof admin.id !== "string" ||
    !admin.id ||
    typeof admin.authUserId !== "string" ||
    !admin.authUserId ||
    typeof admin.email !== "string" ||
    !admin.email ||
    !["staff", "treasurer", "admin"].includes(admin.role as string) ||
    !["pending", "active", "disabled"].includes(admin.status as string)
  ) {
    throw new AdminSessionBootstrapError("unavailable", 503);
  }
  if (admin.authUserId !== expectedAuthUserId || admin.status !== "active") {
    throw new AdminSessionBootstrapError("no_admin_access", 403);
  }
  return {
    id: admin.id,
    authUserId: admin.authUserId,
    email: admin.email,
    role: admin.role as AdminIdentity["role"],
    status: admin.status as AdminIdentity["status"],
  };
}

async function postSession(path: string, body?: Record<string, unknown>): Promise<Response> {
  return fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

function failureFor(status: number): AdminSessionRequestError {
  // 400 is a sign-in request the BFF would not accept (an address it does not take as an
  // email): to the person signing in, that is still a wrong email or password.
  if (status === 400 || status === 401) return new AdminSessionRequestError("invalid_credentials");
  if (status === 429) return new AdminSessionRequestError("rate_limited");
  return new AdminSessionRequestError("unavailable");
}

/** Single-flight: concurrent callers share one `/refresh` request. */
export async function refreshAdminSession(): Promise<AdminSessionTokenSet> {
  if (!refreshInFlight) {
    const startedVersion = sessionVersion;
    const request = (async () => {
      const response = await postSession(ADMIN_SESSION_REFRESH_PATH);
      if (!response.ok) {
        const failure = failureFor(response.status);
        // Only a refused refresh token ends the session. A rate limit or an auth outage says
        // nothing about the session itself: the BFF keeps the refresh cookie for those, so the
        // next attempt can still succeed, and clearing here would sign the tab out (and send
        // staff to sign-in, past any unsaved-changes guard) over a transient failure.
        if (failure.reason === "invalid_credentials") clearAdminSession();
        throw failure;
      }
      const tokens = parseTokenSet(await response.json());
      if (sessionVersion !== startedVersion) {
        const latest = adminSessionUsable();
        if (latest) return latest;
        throw new AdminSessionRequestError("invalid_credentials");
      }
      setAdminSession(tokens);
      return tokens;
    })();
    refreshInFlight = request;
    const clearRequest = () => {
      if (refreshInFlight === request) refreshInFlight = null;
    };
    request.then(clearRequest, clearRequest);
  }
  return refreshInFlight;
}

/** A token for a request: the cached one while usable, otherwise a refresh. */
export async function ensureAdminSession(): Promise<AdminSessionTokenSet> {
  const usable = adminSessionUsable();
  if (usable) return usable;
  return refreshAdminSession();
}

/**
 * Page-load bootstrap: refreshes + resolves the admin identity in one BFF call when this tab
 * has no usable token. Concurrent callers (route guard and layout watcher) share one request.
 */
export async function bootstrapAdminSessionDetailed(): Promise<AdminSessionBootstrap> {
  // Any admin page load is a migration point away from the old persisted-browser-session
  // model; drop those legacy entries so an upgraded browser does not keep an old JWT.
  clearLegacyAdminTokenStorage();
  const usable = adminSessionUsable();
  if (usable) return { tokens: usable };
  if (!bootstrapInFlight) {
    const startedVersion = sessionVersion;
    const request = (async () => {
      try {
        const response = await postSession(ADMIN_SESSION_BOOTSTRAP_PATH);
        if (!response.ok) {
          if (response.status === 401) {
            clearAdminSession();
            throw new AdminSessionBootstrapError("not_signed_in", 401);
          }
          if (response.status === 403) {
            clearAdminSession();
            throw new AdminSessionBootstrapError("no_admin_access", 403);
          }
          if (response.status === 429) {
            throw new AdminSessionBootstrapError("rate_limited", 429);
          }
          throw new AdminSessionBootstrapError("unavailable", response.status || 503);
        }
        let body: unknown;
        try {
          body = await response.json();
        } catch {
          throw new AdminSessionBootstrapError("unavailable", 503);
        }
        let tokens: AdminSessionTokenSet;
        try {
          tokens = parseTokenSet(body);
        } catch {
          throw new AdminSessionBootstrapError("unavailable", 503);
        }
        const admin = parseAdminIdentity(
          body && typeof body === "object" ? (body as { admin?: unknown }).admin : undefined,
          tokens.authUserId,
        );
        if (sessionVersion !== startedVersion) {
          const latest = adminSessionUsable();
          if (latest) return { tokens: latest };
          throw new AdminSessionBootstrapError("not_signed_in", 401);
        }
        setAdminSession(tokens);
        return { tokens, admin };
      } catch (error) {
        if (error instanceof AdminSessionBootstrapError) {
          if (error.reason === "no_admin_access") clearAdminSession();
          throw error;
        }
        throw new AdminSessionBootstrapError(
          "unavailable",
          error instanceof TypeError ? null : 503,
        );
      }
    })();
    bootstrapInFlight = request;
    const clearRequest = () => {
      if (bootstrapInFlight === request) bootstrapInFlight = null;
    };
    request.then(clearRequest, clearRequest);
  }
  return bootstrapInFlight;
}

/** Page-load token bootstrap for the layout actor watcher. Never throws. */
export async function bootstrapAdminSession(): Promise<AdminSessionTokenSet | null> {
  try {
    return (await bootstrapAdminSessionDetailed()).tokens;
  } catch {
    return null;
  }
}

/** Sign-in: the BFF sets the cookies and this tab keeps the short-lived access token. */
export async function loginAdminSession(
  email: string,
  password: string,
): Promise<AdminSessionTokenSet> {
  const response = await postSession(ADMIN_SESSION_LOGIN_PATH, { email, password });
  if (!response.ok) throw failureFor(response.status);
  const tokens = parseTokenSet(await response.json());
  setAdminSession(tokens);
  return tokens;
}

/**
 * Sign-out: the BFF revokes the refresh token and clears the cookies even if that fails; the
 * in-memory token is dropped in every case. Legacy `sb-*-auth-token` web-storage entries from
 * the old browser-session model are removed too, so an upgrade cannot keep a stale JWT there.
 */
export async function logoutAdminSession(): Promise<void> {
  try {
    await postSession(ADMIN_SESSION_LOGOUT_PATH);
  } catch {
    /* Clearing local state below is what makes the sign-out reliable. */
  } finally {
    clearAdminSession();
    clearLegacyAdminTokenStorage();
  }
}

/**
 * Removes pre-BFF Supabase session entries from `localStorage`. Admin code no longer reads
 * them; this is the migration cleanup so no old admin JWT lingers in web storage.
 */
export function clearLegacyAdminTokenStorage() {
  if (typeof window === "undefined") return;
  try {
    const storage = window.localStorage;
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key && key.startsWith("sb-") && key.endsWith("-auth-token")) storage.removeItem(key);
    }
  } catch {
    /* Optional storage. */
  }
}
