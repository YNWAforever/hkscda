import type { Animal } from "../../types/animal";
import { isPublicAnimalId } from "../animals/publicAnimal";
import type { AddShortlistInput, ShortlistItem } from "./shortlist";
import { jointAdoptionAnimalIds, jointAdoptionPartnerId } from "./jointAdoption";

export type AdoptionEntrySearch = {
  animalId?: string;
  type?: "cat" | "dog";
};

export function parseAdoptionEntrySearch(input: unknown): AdoptionEntrySearch {
  const value =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const animalId =
    typeof value.animalId === "string" ? value.animalId.trim().slice(0, 80) : undefined;
  return {
    ...(animalId ? { animalId } : {}),
    ...(value.type === "cat" || value.type === "dog" ? { type: value.type } : {}),
  };
}

export const adoptionEntrySearchSchema = { parse: parseAdoptionEntrySearch };
export type LinkedAdoptionCandidate = AddShortlistInput & {
  animalType: "cat" | "dog";
  intent: "adoption";
};
export type JointCandidatePair = readonly [LinkedAdoptionCandidate, LinkedAdoptionCandidate];
export type AdoptionEntry =
  | { kind: "shortlist"; jointPair?: JointCandidatePair }
  | { kind: "linked"; candidate: LinkedAdoptionCandidate; jointPair?: JointCandidatePair }
  | { kind: "unavailable" | "error"; species?: "cat" | "dog" };

type ReadAdoptionAnimal = (input: { id: string; type: "cat" | "dog" }) => Promise<Animal | null>;

function candidateFromPublicAnimal(animal: Animal | null, id: string, type: "cat" | "dog") {
  if (!animal || animal.type !== type || animal.id.toLowerCase() !== id.toLowerCase()) return null;
  return {
    id: animal.id.toLowerCase(),
    name: animal.name,
    imageUrl: animal.image_url,
    animalType: type,
    intent: "adoption",
  } satisfies LinkedAdoptionCandidate;
}

export async function loadJointPair(
  readAnimal: ReadAdoptionAnimal,
  candidate?: LinkedAdoptionCandidate,
) {
  const [first, second] = await Promise.all(
    jointAdoptionAnimalIds.map(async (id) =>
      candidate?.id === id
        ? candidate
        : candidateFromPublicAnimal(await readAnimal({ id, type: "cat" }), id, "cat"),
    ),
  );
  return first && second ? ([first, second] as const) : undefined;
}

export async function loadAdoptionEntry(
  { animalId, type }: AdoptionEntrySearch,
  readAnimal: ReadAdoptionAnimal,
  { includeShortlistPair = false }: { includeShortlistPair?: boolean } = {},
): Promise<AdoptionEntry> {
  if (animalId === undefined && type === undefined) {
    const jointPair = includeShortlistPair
      ? await loadJointPair(readAnimal).catch(() => undefined)
      : undefined;
    return jointPair ? { kind: "shortlist", jointPair } : { kind: "shortlist" };
  }
  if (!animalId || !type || !isPublicAnimalId(animalId)) {
    return { kind: "unavailable", species: type };
  }

  try {
    const candidate = candidateFromPublicAnimal(
      await readAnimal({ id: animalId, type }),
      animalId,
      type,
    );
    if (!candidate) return { kind: "unavailable", species: type };
    const jointPair =
      jointAdoptionPartnerId(candidate.id) || includeShortlistPair
        ? await loadJointPair(readAnimal, candidate).catch(() => undefined)
        : undefined;
    return jointPair ? { kind: "linked", candidate, jointPair } : { kind: "linked", candidate };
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
