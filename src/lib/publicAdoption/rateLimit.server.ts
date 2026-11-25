import { createHash } from "node:crypto";

import { createSupabaseServiceClient } from "../donations/supabase.server";
import { enforceRateLimit, type RateLimitResult } from "../security/rate-limit.server";

type AdoptionRateLimitScope = "photos" | "application";

const limits = {
  photos: { prefix: "adoption-photo-upload-urls", max: 10 },
  application: { prefix: "adoption", max: 5 },
} as const;

async function consumeFallback(scope: AdoptionRateLimitScope, subjectHash: string) {
  const { data, error } = await createSupabaseServiceClient()
    .rpc("consume_adoption_rate_limit", { p_scope: scope, p_subject_hash: subjectHash })
    .abortSignal(AbortSignal.timeout(3000));
  if (error) throw error;
  return data as unknown;
}

export async function limitAdoptionSubmission(
  ip: string,
  scope: AdoptionRateLimitScope,
  { primary = enforceRateLimit, fallback = consumeFallback } = {},
): Promise<RateLimitResult> {
  const result = await primary(ip, { ...limits[scope], window: "1 m", requireAvailability: true });
  // An actual limit denial still takes precedence. Use the database only when Redis is unavailable.
  if (!result.unavailable) return result;

  const subjectHash = createHash("sha256").update(ip).digest("hex");
  try {
    const decision = await fallback(scope, subjectHash);
    if (
      decision &&
      typeof decision === "object" &&
      "ok" in decision &&
      typeof decision.ok === "boolean" &&
      "reset" in decision &&
      typeof decision.reset === "number" &&
      Number.isSafeInteger(decision.reset)
    ) {
      return { ok: decision.ok, reset: decision.reset };
    }
  } catch {
    console.error("Adoption fallback rate limit check failed", { scope });
  }
  return result;
}
