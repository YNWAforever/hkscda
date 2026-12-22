import { createHash } from "node:crypto";

import { createSupabaseServiceClient } from "../donations/supabase.server";
import { enforceRateLimit, type RateLimitOptions, type RateLimitResult } from "./rate-limit.server";
import { isProductionRuntime } from "./turnstile.server";

const WINDOW_UNITS_SECONDS = { ms: 0.001, s: 1, m: 60, h: 3600, d: 86400 } as const;

/**
 * In production the shared database counter is authoritative so rate limiting does not
 * depend on an external Redis endpoint. The bounded Redis limiter is the fallback when
 * the database cannot return a decision. Outside production, keep the lighter Redis-first
 * behaviour so local and test runs do not require a service-role database connection.
 */
const SCOPE_PATTERN = /^[a-z0-9_.:-]{1,64}$/u;

/** Whole seconds for a limiter window, or null when the window cannot be expressed. */
export function rateLimitWindowSeconds(window: RateLimitOptions["window"]): number | null {
  const match = /^(\d+)\s*(ms|s|m|h|d)$/u.exec(window);
  if (!match) return null;
  const seconds =
    Number(match[1]) * WINDOW_UNITS_SECONDS[match[2] as keyof typeof WINDOW_UNITS_SECONDS];
  const rounded = Math.ceil(seconds);
  return rounded >= 1 && rounded <= 86_400 ? rounded : null;
}

/** A stable database scope for one limiter prefix. */
export function fallbackRateLimitScope(prefix: string): string | null {
  const scope = prefix.toLowerCase().replace(/[^a-z0-9_.:-]+/gu, "-");
  return SCOPE_PATTERN.test(scope) ? scope : null;
}

function readDecision(value: unknown): RateLimitResult | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const decision = value as Record<string, unknown>;
  if (typeof decision.ok !== "boolean") return null;
  if (typeof decision.reset !== "number" || !Number.isSafeInteger(decision.reset)) return null;
  return { ok: decision.ok, reset: decision.reset };
}

async function consumeFallback(input: {
  scope: string;
  subjectHash: string;
  limit: number;
  windowSeconds: number;
}): Promise<unknown> {
  const { data, error } = await createSupabaseServiceClient()
    .rpc("consume_public_rate_limit", {
      p_scope: input.scope,
      p_subject_hash: input.subjectHash,
      p_limit: input.limit,
      p_window_seconds: input.windowSeconds,
    })
    .abortSignal(AbortSignal.timeout(3000));
  if (error) throw error;
  return data as unknown;
}

export type RateLimitFallbackDependencies = {
  upstream?: typeof enforceRateLimit;
  database?: typeof consumeFallback;
  isProduction?: boolean;
  logger?: Pick<Console, "error">;
};

export async function enforceRateLimitWithFallback(
  identifier: string,
  options: RateLimitOptions,
  {
    upstream = enforceRateLimit,
    database = consumeFallback,
    isProduction = isProductionRuntime(),
    logger = console,
  }: RateLimitFallbackDependencies = {},
): Promise<RateLimitResult> {
  const scope = fallbackRateLimitScope(options.prefix);
  const windowSeconds = rateLimitWindowSeconds(options.window);

  async function databaseDecision(): Promise<RateLimitResult | null> {
    if (!scope || windowSeconds === null) return null;
    try {
      const decision = readDecision(
        await database({
          scope,
          subjectHash: createHash("sha256").update(identifier).digest("hex"),
          limit: options.max,
          windowSeconds,
        }),
      );
      if (decision) return decision;
      logger.error("Database rate limit check returned an invalid decision", { scope });
    } catch {
      logger.error("Database rate limit check failed", { scope });
    }
    return null;
  }

  if (isProduction) {
    const durableDecision = await databaseDecision();
    if (durableDecision) return durableDecision;
  }

  const result = await upstream(identifier, options);
  if (!result.unavailable) return result;

  if (!isProduction) {
    const fallbackDecision = await databaseDecision();
    if (fallbackDecision) return fallbackDecision;
  }
  return result;
}
