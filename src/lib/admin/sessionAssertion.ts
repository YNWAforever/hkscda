/** Shared contract for the short-lived, server-signed admin session assertion. */
export const ADMIN_SESSION_ASSERTION_HEADER = "x-admin-session-assertion";
export const ADMIN_SESSION_ASSERTION_AUDIENCE = "hkscda-admin-api";
export const ADMIN_SESSION_ASSERTION_TTL_MS = 30_000;

export type AdminSessionAssertion = {
  token: string;
  /** Unix epoch milliseconds at which the assertion expires. */
  expiresAt: number;
};
