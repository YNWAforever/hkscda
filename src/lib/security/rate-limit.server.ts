import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

import { isProductionRuntime } from "./turnstile.server";

// A sliding-window duration string accepted by @upstash/ratelimit, e.g. "1 m".
export type RateLimitWindow = `${number} ${"ms" | "s" | "m" | "h" | "d"}`;

/**
 * Fail loudly at startup when only one of the two required Upstash env vars
 * is set in production.
 *
 * `getRedis()` below already treats "one set, one missing" the same as
 * "neither set" (rate limiting silently disabled) — that's the right
 * fail-open behavior for a genuinely unconfigured deployment, but a partial
 * pair has no legitimate cause; it's almost always a typo in one of the two
 * variable names. Turning that into an obvious boot failure (mirroring
 * {@link import("./turnstile.server").assertTurnstileConfig}) catches the
 * mistake immediately instead of silently running with rate limiting off.
 */
export function assertUpstashConfig(config: {
  url?: string | null;
  token?: string | null;
  isProduction: boolean;
}): void {
  if (!config.isProduction) return;
  const hasUrl = Boolean(config.url?.trim());
  const hasToken = Boolean(config.token?.trim());
  if (hasUrl === hasToken) return;
  throw new Error(
    "Upstash misconfiguration: set BOTH UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN, " +
      `or neither. Got URL ${hasUrl ? "set" : "MISSING"}, token ${hasToken ? "set" : "MISSING"}. ` +
      "A partial pair almost always means a typo in one of the two variable names.",
  );
}

/** Run {@link assertUpstashConfig} against the live environment at startup. */
export function assertUpstashConfigFromEnv(env: NodeJS.ProcessEnv = process.env): void {
  assertUpstashConfig({
    url: env.UPSTASH_REDIS_REST_URL,
    token: env.UPSTASH_REDIS_REST_TOKEN,
    isProduction: isProductionRuntime(env),
  });
}

export type RateLimitOptions = {
  /** Namespace so different endpoints keep independent counters. */
  prefix: string;
  /** Maximum requests allowed within the window. */
  max: number;
  /** Sliding window size, e.g. "1 m". */
  window: RateLimitWindow;
  /** Public submissions require the limiter in production. */
  requireAvailability?: boolean;
};

export type RateLimitResult = {
  ok: boolean;
  unavailable?: boolean;
  limit?: number;
  remaining?: number;
  /** Unix ms timestamp when the window resets (for Retry-After). */
  reset?: number;
};

// Minimal structural type so call sites and tests can inject a fake limiter
// without depending on the concrete Upstash class.
export type RateLimiter = {
  limit(identifier: string): Promise<{
    success: boolean;
    limit: number;
    remaining: number;
    reset: number;
  }>;
};

/**
 * Resolve the originating client IP from platform-trusted headers.
 *
 * SECURITY: `x-forwarded-for` is partly client-controlled. A client can send
 * its own `x-forwarded-for`, and Vercel APPENDS the real client IP to the end —
 * so the LEFTMOST entry is attacker-supplied and must never be trusted for
 * rate-limiting (trusting index 0 lets an attacker rotate the header to mint a
 * fresh bucket per request and bypass every per-IP limit).
 *
 * We therefore prefer the headers Vercel sets itself (not client-spoofable):
 *   1. `x-vercel-forwarded-for` — Vercel's real client IP.
 *   2. `x-real-ip` — Vercel's real client IP.
 * Only if neither is present (non-Vercel/local dev, where rate-limiting is a
 * no-op because Upstash is unconfigured) do we fall back to the RIGHTMOST
 * `x-forwarded-for` entry (the hop appended closest to our edge) — never the
 * leftmost, attacker-controlled one.
 */
export function getClientIp(request: Request): string {
  return clientIpFromHeaders((name) => request.headers.get(name));
}

/**
 * Same resolution as {@link getClientIp} but driven by a header getter, for
 * server-function contexts that expose headers rather than a `Request`
 * (e.g. `getRequestHeader` from `@tanstack/react-start/server`). Keeping one
 * implementation guarantees the donation and adoption paths resolve the IP
 * identically and stay spoof-resistant.
 */
export function clientIpFromHeaders(get: (name: string) => string | null | undefined): string {
  const vercel = firstHeaderEntry(get("x-vercel-forwarded-for"));
  if (vercel) return vercel;

  const realIp = get("x-real-ip")?.trim();
  if (realIp && realIp.length > 0) return realIp;

  const forwarded = get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    if (parts.length > 0) return parts[parts.length - 1]!;
  }

  return "unknown";
}

function firstHeaderEntry(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const first = value.split(",")[0]?.trim();
  return first && first.length > 0 ? first : undefined;
}

let warnedUpstashDisabled = false;
function warnUpstashDisabledOnce(): void {
  if (warnedUpstashDisabled) return;
  warnedUpstashDisabled = true;
  if (isProductionRuntime()) {
    console.error(
      "UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN not set in production: rate limiting is " +
        "DISABLED (failing open). This should only happen when rate limiting is intentionally " +
        "turned off.",
    );
  }
}

let cachedRedis: Redis | null | undefined;
export const RATE_LIMIT_REQUEST_TIMEOUT_MS = 2_000;

export function createRateLimitRedis(
  url: string,
  token: string,
  { timeoutMs = RATE_LIMIT_REQUEST_TIMEOUT_MS }: { timeoutMs?: number } = {},
): Redis {
  return new Redis({
    url,
    token,
    retry: { retries: 0 },
    signal: () => AbortSignal.timeout(timeoutMs),
  });
}

function getRedis(): Redis | null {
  if (cachedRedis !== undefined) return cachedRedis;
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!(url && token)) warnUpstashDisabledOnce();
  cachedRedis = url && token ? createRateLimitRedis(url, token) : null;
  return cachedRedis;
}

const limiterCache = new Map<string, Ratelimit>();
function getLimiter(opts: RateLimitOptions): RateLimiter | null {
  const redis = getRedis();
  if (!redis) return null;
  const cacheKey = `${opts.prefix}:${opts.max}:${opts.window}`;
  let limiter = limiterCache.get(cacheKey);
  if (!limiter) {
    limiter = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(opts.max, opts.window),
      prefix: `rl:${opts.prefix}`,
      analytics: false,
      timeout: 0,
    });
    limiterCache.set(cacheKey, limiter);
  }
  return limiter;
}

export type RateLimitFailureKind =
  | "auth"
  | "quota"
  | "timeout"
  | "network"
  | "invalid_url"
  | "upstream"
  | "unknown";

export type RateLimitFailureDetails = {
  kind: RateLimitFailureKind;
  name: string;
  status?: number;
  code?: string;
  causeCode?: string;
};

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function safeIdentifier(value: unknown, fallback: string): string {
  return typeof value === "string" && /^[a-z0-9_.:-]{1,64}$/iu.test(value) ? value : fallback;
}

function safeCode(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-z0-9_.:-]{1,64}$/iu.test(value) ? value : undefined;
}

function causeCodeOf(value: unknown, depth = 0): string | undefined {
  if (depth > 3) return undefined;
  const record = recordOf(value);
  if (!record) return undefined;
  const errors = Array.isArray(record.errors) ? record.errors : [];
  for (const nested of errors) {
    const code = safeCode(recordOf(nested)?.code);
    if (code) return code;
  }
  const direct = safeCode(record.code);
  if (direct) return direct;
  return causeCodeOf(record.cause, depth + 1);
}

export function classifyRateLimitFailure(error: unknown): RateLimitFailureDetails {
  const record = recordOf(error);
  const name = safeIdentifier(record?.name, "Error");
  const status =
    typeof record?.status === "number" && Number.isInteger(record.status)
      ? record.status
      : undefined;
  const code = safeCode(record?.code);
  const cause = recordOf(record?.cause);
  const causeCode = causeCodeOf(record?.cause);
  const causeName = safeIdentifier(cause?.name, "");
  const message = typeof record?.message === "string" ? record.message.toLowerCase() : "";
  let kind: RateLimitFailureKind = "unknown";
  if (
    name === "AbortError" ||
    name === "TimeoutError" ||
    causeName === "AbortError" ||
    causeName === "TimeoutError" ||
    causeCode === "UND_ERR_CONNECT_TIMEOUT" ||
    causeCode === "UND_ERR_HEADERS_TIMEOUT" ||
    causeCode === "UND_ERR_BODY_TIMEOUT"
  ) {
    kind = "timeout";
  } else if (causeCode === "ERR_INVALID_URL" || message.includes("invalid url")) {
    kind = "invalid_url";
  } else if (
    status === 401 ||
    status === 403 ||
    message.includes("wrongpass") ||
    message.includes("unauthorized") ||
    message.includes("invalid or missing auth token")
  ) {
    kind = "auth";
  } else if (status === 429 || message.includes("max requests limit exceeded")) {
    kind = "quota";
  } else if (name === "UpstashError" || message.includes("command was:")) {
    kind = "upstream";
  } else if (message.includes("fetch failed") || causeCode || causeName === "Error") {
    kind = "network";
  }
  return {
    kind,
    name,
    ...(status === undefined ? {} : { status }),
    ...(code === undefined ? {} : { code }),
    ...(causeCode === undefined ? {} : { causeCode }),
  };
}

export function summarizeUpstashEndpoint(url?: string): {
  configured: boolean;
  https: boolean;
  hostKind: "absent" | "invalid" | "upstash" | "other";
  whitespace: boolean;
  hasPath: boolean;
  hasPort: boolean;
} {
  const raw = url ?? "";
  if (!raw) {
    return {
      configured: false,
      https: false,
      hostKind: "absent",
      whitespace: false,
      hasPath: false,
      hasPort: false,
    };
  }
  const whitespace = /\s/u.test(raw);
  try {
    const parsed = new URL(raw.trim());
    const hostname = parsed.hostname.toLowerCase();
    return {
      configured: true,
      https: parsed.protocol === "https:",
      hostKind: hostname === "upstash.io" || hostname.endsWith(".upstash.io") ? "upstash" : "other",
      whitespace,
      hasPath: parsed.pathname !== "/" && parsed.pathname !== "",
      hasPort: Boolean(parsed.port),
    };
  } catch {
    return {
      configured: true,
      https: false,
      hostKind: "invalid",
      whitespace,
      hasPath: false,
      hasPort: false,
    };
  }
}

/**
 * Enforce a rate limit for `identifier` (typically a client IP).
 *
 * Public submissions marked `requireAvailability` fail closed in production
 * when Upstash is absent or unavailable. Other callers retain their own policy,
 * including signed webhooks and status reads.
 *
 * Pass `deps.limiter` to inject a fake limiter in tests (or `null` to force the
 * unconfigured path).
 */
export async function enforceRateLimit(
  identifier: string,
  opts: RateLimitOptions,
  deps: { limiter?: RateLimiter | null; isProduction?: boolean } = {},
): Promise<RateLimitResult> {
  const failClosed = opts.requireAvailability && (deps.isProduction ?? isProductionRuntime());
  const limiter = deps.limiter !== undefined ? deps.limiter : getLimiter(opts);
  if (!limiter) return failClosed ? { ok: false, unavailable: true } : { ok: true };

  try {
    const { success, limit, remaining, reset } = await limiter.limit(identifier);
    return { ok: success, limit, remaining, reset };
  } catch (error) {
    console.error("Rate limit check failed", {
      failClosed: Boolean(failClosed),
      ...classifyRateLimitFailure(error),
      endpoint: summarizeUpstashEndpoint(process.env.UPSTASH_REDIS_REST_URL),
    });
    return failClosed ? { ok: false, unavailable: true } : { ok: true };
  }
}

/** Seconds until the window resets, for a `Retry-After` header. */
export function retryAfterSeconds(result: RateLimitResult, now = Date.now()): number {
  if (!result.reset) return 60;
  return Math.max(1, Math.ceil((result.reset - now) / 1000));
}
