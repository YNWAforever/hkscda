import { z } from "zod";
import { policyValidationMessage } from "./messages";
import { credentialsSchema, policyDraftSchema } from "./schemas";

const templateKey = z.string().regex(/^[a-z][a-z0-9_-]{0,79}$/);
const uuid = z.string().uuid();
export const policyCommandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }).strict(),
  z
    .object({
      action: z.literal("save"),
      template_key: templateKey,
      expected_revision: z.number().int().nonnegative(),
      body: policyDraftSchema,
    })
    .strict(),
  z
    .object({
      action: z.literal("preview"),
      template_key: templateKey,
      expected_revision: z.number().int().positive(),
      effective_from: z.string().datetime({ offset: true }),
      effective_until: z.string().datetime({ offset: true }).nullable(),
      activity_ids: z.array(uuid).max(100),
    })
    .strict(),
  z
    .object({
      action: z.literal("publish"),
      preview_id: uuid,
      idempotency_key: uuid,
      reason: z.string().trim().min(1).max(1000),
    })
    .strict(),
  z
    .object({
      action: z.literal("preview_shift"),
      template_key: templateKey,
      date: z.iso.date(),
    })
    .strict(),
  z
    .object({
      action: z.literal("generate"),
      template_key: templateKey,
      date: z.iso.date(),
      expected_policy_version_id: uuid,
      idempotency_key: uuid,
    })
    .strict(),
  z
    .object({
      action: z.literal("copy"),
      version_id: uuid,
      expected_revision: z.number().int().nonnegative(),
    })
    .strict(),
]);
export type PolicyCommand = z.infer<typeof policyCommandSchema>;
export type PolicyResult = { kind?: string; [key: string]: unknown };

export const shiftPreviewSchema = z.object({
  kind: z.literal("shift_preview"),
  policy_version_id: uuid,
  template_key: templateKey,
  date: z.iso.date(),
  title: z.string(),
  starts_at: z.string(),
  ends_at: z.string(),
  location: z.string(),
  capacity: z.number().int(),
  minimum_age: z.number().int(),
  eligible_tiers: z.array(z.enum(["newcomer", "regular", "senior"])),
  credentials: credentialsSchema,
  auto_approve: z.boolean(),
  registration_modes: z.tuple([z.literal("individual")]),
});
export type ShiftPreview = z.infer<typeof shiftPreviewSchema>;

export function createPolicyService(
  execute: (actorUserId: string, command: PolicyCommand) => Promise<PolicyResult>,
) {
  return {
    async command(actorUserId: string, raw: unknown) {
      const command = policyCommandSchema.parse(raw);
      if (command.action === "save" && command.body.template_key !== command.template_key) {
        throw new z.ZodError([
          {
            code: "custom",
            path: ["template_key"],
            message: policyValidationMessage("template_mismatch"),
          },
        ]);
      }
      return execute(actorUserId, command);
    },
  };
}
