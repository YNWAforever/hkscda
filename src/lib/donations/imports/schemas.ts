import { z } from "zod";

import { IMPORT_MAX_BYTES } from "./parseFile";
import { IMPORT_PLATFORMS } from "./profiles";

const base64Pattern = /^[A-Za-z0-9+/]+={0,2}$/u;

export const importPreviewRequestSchema = z
  .object({
    platform: z.enum(IMPORT_PLATFORMS),
    fileName: z.string().trim().min(1).max(200),
    contentBase64: z
      .string()
      .min(1)
      .refine((value) => base64Pattern.test(value), {
        message: "contentBase64 must be base64",
      }),
    fxRate: z.number().positive().max(10_000).nullish(),
  })
  .strict();

export const importApplyRequestSchema = importPreviewRequestSchema
  .extend({
    ordinals: z.array(z.number().int().positive()).max(2000).optional(),
  })
  .strict();

export const importReceiptsRequestSchema = z
  .object({
    rowIds: z.array(z.string().uuid()).min(1).max(2000).optional(),
  })
  .strict();

export type ImportPreviewRequest = z.infer<typeof importPreviewRequestSchema>;
export type ImportApplyRequest = z.infer<typeof importApplyRequestSchema>;

/** Base64 decodes to at most the same ceiling the bank statement importer enforces. */
export function decodeImportContent(contentBase64: string): Uint8Array {
  const bytes = Uint8Array.from(Buffer.from(contentBase64, "base64"));
  if (bytes.byteLength === 0) throw new Error("empty import file");
  if (bytes.byteLength > IMPORT_MAX_BYTES) throw new Error("import file too large");
  return bytes;
}
