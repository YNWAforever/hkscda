import { z } from "zod";

const monthKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Month must use YYYY-MM");

/** A save creates at version 0 and replaces an existing row at its loaded version. */
export const adoptionImpactSaveSchema = z
  .object({
    month: monthKey,
    count: z.number().int().min(0).max(100000),
    expectedVersion: z.number().int().min(0),
  })
  .strict();

/** Clearing an existing association figure needs the version that was loaded. */
export const adoptionImpactClearSchema = z
  .object({
    month: monthKey,
    expectedVersion: z.number().int().positive(),
  })
  .strict();

export type AdoptionImpactSaveInput = z.infer<typeof adoptionImpactSaveSchema>;
export type AdoptionImpactClearInput = z.infer<typeof adoptionImpactClearSchema>;
