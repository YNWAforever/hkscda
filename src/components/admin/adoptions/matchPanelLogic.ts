import type { CoordinatorStatus } from "../../../lib/adoptions/types";

type AnimalOptionLabelInput = {
  name: string;
  name_en: string | null;
  type: string;
  status: string;
};

export function formatAnimalOptionLabel(animal: AnimalOptionLabelInput) {
  const englishName = animal.name_en ? ` / ${animal.name_en}` : "";
  return `${animal.name}${englishName} (${animal.type} · ${animal.status})`;
}

export function getDefaultMatchStatusId(statuses: CoordinatorStatus[]) {
  return (
    statuses.find((status) => status.key === "proposed")?.id ??
    statuses.find((status) => status.key === "suggested")?.id ??
    statuses[0]?.id ??
    ""
  );
}

/**
 * The admin copy for a match-create refusal the server reports with a structured code
 * (`animal_archived`), or null so the caller shows the server's own message.
 */
export function codedMatchErrorMessage(
  error: unknown,
  copy: { animalArchived: string; matchConflict: string },
): string | null {
  if (!error || typeof error !== "object" || !("code" in error)) return null;
  if (error.code === "animal_archived") return copy.animalArchived;
  return error.code === "match_conflict" ? copy.matchConflict : null;
}
