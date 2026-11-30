import { z } from "zod";

/** Partner logos live under this prefix of the public content-media bucket. */
export const PARTNER_LOGO_PREFIX = "partners/";

export const partnerLogoImagePathSchema = z
  .string()
  .trim()
  .regex(/^partners\/[A-Za-z0-9._-]{1,120}$/u, "invalid_partner_logo_path");

export const partnerLogoSaveSchema = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(120),
    imagePath: partnerLogoImagePathSchema,
    width: z.number().int().min(16).max(2000),
    height: z.number().int().min(16).max(2000),
    sortOrder: z.number().int().min(0).max(999),
    isActive: z.boolean(),
  })
  .strict();

export const partnerLogoCommandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), logo: partnerLogoSaveSchema }).strict(),
  z.object({ action: z.literal("toggle"), id: z.string().uuid(), active: z.boolean() }).strict(),
  z.object({ action: z.literal("delete"), id: z.string().uuid() }).strict(),
  z
    .object({ action: z.literal("reorder"), ids: z.array(z.string().uuid()).min(1).max(100) })
    .strict(),
]);

export const partnerLogoUploadSchema = z
  .object({
    fileName: z.string().trim().min(1).max(120),
    contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    sizeBytes: z
      .number()
      .int()
      .min(1)
      .max(8 * 1024 * 1024),
  })
  .strict();
