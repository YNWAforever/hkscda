import type { RateLimitResult } from "../security/rate-limit.server";
import {
  enforceRateLimitWithFallback,
  type RateLimitFallbackDependencies,
} from "../security/rateLimitFallback.server";

type AdoptionRateLimitScope = "photos" | "application";

const limits = {
  photos: { prefix: "adoption-photo-upload-urls", max: 10 },
  application: { prefix: "adoption", max: 5 },
} as const;

export async function limitAdoptionSubmission(
  ip: string,
  scope: AdoptionRateLimitScope,
  dependencies: RateLimitFallbackDependencies = {},
): Promise<RateLimitResult> {
  return enforceRateLimitWithFallback(
    ip,
    { ...limits[scope], window: "1 m", requireAvailability: true },
    dependencies,
  );
}
