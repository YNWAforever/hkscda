import { z } from "zod";

export const animalListingSearchSchema = z.object({
  page: z.number().int().positive().catch(1),
  filter: z.enum(["all", "bb", "adult", "senior"]).catch("all"),
  gender: z.enum(["all", "female", "male"]).catch("all"),
  q: z.string().trim().max(80).catch(""),
  neutered: z.enum(["all", "yes", "no", "unknown"]).catch("all"),
  suitability: z.enum(["all", "newbie", "experienced", "unknown"]).catch("all"),
});

export const animalDetailSearchSchema = animalListingSearchSchema.partial();
export type AnimalDetailSearch = z.output<typeof animalDetailSearchSchema>;
