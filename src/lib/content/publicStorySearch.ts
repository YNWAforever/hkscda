import { z } from "zod";

import { animalStoryTypes, rescuePublicStatuses } from "./types";

export const publicStorySearchSchema = z.object({
  animalType: z.enum(animalStoryTypes).optional().catch(undefined),
  publicStatus: z.enum(rescuePublicStatuses).optional().catch(undefined),
  rescueRegion: z.string().trim().min(1).max(80).optional().catch(undefined),
});

export type PublicStorySearch = z.output<typeof publicStorySearchSchema>;
