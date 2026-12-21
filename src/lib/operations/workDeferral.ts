import { z } from "zod";

import { DEFERRAL_REASON_MAX_LENGTH } from "./followupDeferral";

export const workDeferralCommandSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("defer"),
      itemId: z.string().uuid(),
      until: z.string().datetime({ offset: true }),
      reason: z.string().trim().min(1).max(DEFERRAL_REASON_MAX_LENGTH),
    })
    .strict(),
  z
    .object({
      action: z.literal("restore"),
      itemId: z.string().uuid(),
    })
    .strict(),
]);

export type WorkDeferralCommand = z.infer<typeof workDeferralCommandSchema>;

export const workDeferralResultSchema = z.discriminatedUnion("deferred", [
  z
    .object({
      itemId: z.string().uuid(),
      deferred: z.literal(true),
      deferredUntil: z.string().datetime({ offset: true }),
    })
    .strict(),
  z
    .object({
      itemId: z.string().uuid(),
      deferred: z.literal(false),
      cleared: z.boolean(),
    })
    .strict(),
]);

export type WorkDeferralResult = z.infer<typeof workDeferralResultSchema>;
