import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import {
  ADMIN_SESSION_ASSERTION_AUDIENCE,
  ADMIN_SESSION_ASSERTION_TTL_MS,
  type AdminSessionAssertion,
} from "./sessionAssertion";

const ASSERTION_VERSION = "v1";
const ASSERTION_ISSUER = "hkscda-admin-session";
const MIN_SECRET_BYTES = 32;
const MAX_CLOCK_SKEW_SECONDS = 5;
const TOKEN_HASH_PATTERN = /^[0-9a-f]{64}$/;

type AssertionClaims = {
  v: 1;
  iss: string;
  aud: string;
  sub: string;
  tok: string;
  iat: number;
  exp: number;
};

export type IssueAdminSessionAssertionInput = {
  accessToken: string;
  authUserId: string;
  /** Unix epoch milliseconds at which the bearer access token expires. */
  expiresAt: number;
  now?: number;
  /** Test override. `undefined` reads `ADMIN_SESSION_ASSERTION_SECRET`; `null` disables signing. */
  secret?: string | null;
};

export type VerifyAdminSessionAssertionInput = {
  assertion: string;
  accessToken: string;
  now?: number;
  /** Test override. `undefined` reads `ADMIN_SESSION_ASSERTION_SECRET`; `null` disables verification. */
  secret?: string | null;
};

export type VerifiedAdminSessionAssertion = {
  authUserId: string;
  expiresAt: number;
};

function configuredSecret(explicit: string | null | undefined): string | null {
  const secret = explicit === undefined ? process.env.ADMIN_SESSION_ASSERTION_SECRET : explicit;
  return typeof secret === "string" && Buffer.byteLength(secret, "utf8") >= MIN_SECRET_BYTES
    ? secret
    : null;
}

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function accessTokenPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as unknown;
    return payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Read `sub` from a bearer token without treating its payload as verified. */
export function accessTokenSubject(token: string): string | null {
  const payload = accessTokenPayload(token);
  return typeof payload?.sub === "string" && payload.sub ? payload.sub : null;
}

/** Read the expiry ceiling from a bearer token without treating its payload as verified. */
export function accessTokenExpiresAt(token: string): number | null {
  const payload = accessTokenPayload(token);
  return typeof payload?.exp === "number" && Number.isFinite(payload.exp)
    ? payload.exp * 1000
    : null;
}

function equalBuffers(left: Buffer, right: Buffer) {
  return left.length === right.length && timingSafeEqual(left, right);
}

function equalStrings(left: string, right: string) {
  return equalBuffers(Buffer.from(left, "utf8"), Buffer.from(right, "utf8"));
}

/**
 * Sign a narrow claim that this exact bearer token was verified by the session BFF for this
 * subject. The assertion deliberately carries no role: every accepted request still reads the
 * current `admin_user` row before authorization.
 */
export function issueAdminSessionAssertion({
  accessToken,
  authUserId,
  expiresAt,
  now = Date.now(),
  secret,
}: IssueAdminSessionAssertionInput): AdminSessionAssertion | null {
  const signingSecret = configuredSecret(secret);
  if (!signingSecret || !authUserId) return null;

  const issuedAtSeconds = Math.floor(now / 1000);
  const expiresAtSeconds = Math.floor(
    Math.min(now + ADMIN_SESSION_ASSERTION_TTL_MS, expiresAt) / 1000,
  );
  if (expiresAtSeconds <= issuedAtSeconds) return null;

  const claims: AssertionClaims = {
    v: 1,
    iss: ASSERTION_ISSUER,
    aud: ADMIN_SESSION_ASSERTION_AUDIENCE,
    sub: authUserId,
    tok: tokenHash(accessToken),
    iat: issuedAtSeconds,
    exp: expiresAtSeconds,
  };
  const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const signingInput = `${ASSERTION_VERSION}.${payload}`;
  const signature = createHmac("sha256", signingSecret).update(signingInput).digest("base64url");
  return {
    token: `${signingInput}.${signature}`,
    expiresAt: expiresAtSeconds * 1000,
  };
}

/**
 * Verify an assertion locally and bind it to the exact bearer token and subject. Any failure
 * returns `null` so callers fall back to the regular Supabase token verification path.
 */
export function verifyAdminSessionAssertion({
  assertion,
  accessToken,
  now = Date.now(),
  secret,
}: VerifyAdminSessionAssertionInput): VerifiedAdminSessionAssertion | null {
  const signingSecret = configuredSecret(secret);
  if (!signingSecret) return null;

  const parts = assertion.split(".");
  if (parts.length !== 3 || parts[0] !== ASSERTION_VERSION) return null;
  const [version, payloadPart, signaturePart] = parts;
  if (!payloadPart || !signaturePart) return null;

  const signingInput = `${version}.${payloadPart}`;
  const expectedSignature = createHmac("sha256", signingSecret).update(signingInput).digest();
  let suppliedSignature: Buffer;
  try {
    suppliedSignature = Buffer.from(signaturePart, "base64url");
  } catch {
    return null;
  }
  if (!equalBuffers(expectedSignature, suppliedSignature)) return null;

  let claims: AssertionClaims;
  try {
    const parsed = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    claims = parsed as AssertionClaims;
  } catch {
    return null;
  }

  if (
    claims.v !== 1 ||
    claims.iss !== ASSERTION_ISSUER ||
    claims.aud !== ADMIN_SESSION_ASSERTION_AUDIENCE ||
    typeof claims.sub !== "string" ||
    !claims.sub ||
    claims.sub.length > 128 ||
    typeof claims.tok !== "string" ||
    !TOKEN_HASH_PATTERN.test(claims.tok) ||
    !Number.isInteger(claims.iat) ||
    !Number.isInteger(claims.exp)
  ) {
    return null;
  }

  const nowSeconds = Math.floor(now / 1000);
  if (
    claims.exp <= nowSeconds ||
    claims.iat > nowSeconds + MAX_CLOCK_SKEW_SECONDS ||
    claims.exp - claims.iat > Math.ceil(ADMIN_SESSION_ASSERTION_TTL_MS / 1000) + 1
  ) {
    return null;
  }

  const subject = accessTokenSubject(accessToken);
  if (!subject || subject !== claims.sub) return null;
  const tokenExpiresAt = accessTokenExpiresAt(accessToken);
  if (tokenExpiresAt !== null && tokenExpiresAt <= now) return null;
  if (!equalStrings(tokenHash(accessToken), claims.tok)) return null;

  return {
    authUserId: claims.sub,
    expiresAt: claims.exp * 1000,
  };
}
