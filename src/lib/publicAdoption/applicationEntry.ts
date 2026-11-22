import { z } from "zod";

import type { Animal } from "../../types/animal";
import { isPublicAnimalId } from "../animals/publicAnimal";
import type { AddShortlistInput, ShortlistItem } from "./shortlist";

export const adoptionEntrySearchSchema = z.object({
  animalId: z.string().trim().max(80).optional().catch(""),
  type: z.enum(["cat", "dog"]).optional().catch(undefined),
});

type AdoptionEntrySearch = z.output<typeof adoptionEntrySearchSchema>;
export type LinkedAdoptionCandidate = AddShortlistInput & {
  animalType: "cat" | "dog";
  intent: "adoption";
};
export type AdoptionEntry =
  | { kind: "shortlist" }
  | { kind: "linked"; candidate: LinkedAdoptionCandidate }
  | { kind: "unavailable" | "error"; species?: "cat" | "dog" };

export async function loadAdoptionEntry(
  { animalId, type }: AdoptionEntrySearch,
  readAnimal: (input: { id: string; type: "cat" | "dog" }) => Promise<Animal | null>,
): Promise<AdoptionEntry> {
  if (animalId === undefined && type === undefined) return { kind: "shortlist" };
  if (!animalId || !type || !isPublicAnimalId(animalId)) {
    return { kind: "unavailable", species: type };
  }

  try {
    const animal = await readAnimal({ id: animalId, type });
    if (!animal || animal.type !== type || animal.id.toLowerCase() !== animalId.toLowerCase()) {
      return { kind: "unavailable", species: type };
    }
    return {
      kind: "linked",
      candidate: {
        id: animal.id,
        name: animal.name,
        imageUrl: animal.image_url,
        animalType: type,
        intent: "adoption",
      },
    };
  } catch {
    return { kind: "error", species: type };
  }
}

export function initialLinkedAdoptionSelection(
  candidate: LinkedAdoptionCandidate,
  rankedShortlist: ShortlistItem[],
) {
  if (!rankedShortlist.length) return "linked";
  return rankedShortlist[0].id === candidate.id ? "shortlist" : "choice";
}
