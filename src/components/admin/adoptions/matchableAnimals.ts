import { useQuery } from "@tanstack/react-query";

import type { MatchableAnimalOption } from "../../../lib/adoptions/types";
import type { useAdminPageCopy } from "../adminPageCopy";
import { fetchCoordinatorJson } from "./api";
import type { matchPanelCopy } from "./copy";

/** The animals a case can be matched to, shared by every picker so they load once. */
export function useMatchableAnimals() {
  return useQuery<MatchableAnimalOption[], Error>({
    queryKey: ["admin-active-animal-options"],
    queryFn: async () =>
      (
        await fetchCoordinatorJson<{ animals: MatchableAnimalOption[] }>(
          "/api/admin/adoptions/animals/match-options",
        )
      ).animals,
  });
}

export function animalOptionLabel(
  animal: MatchableAnimalOption,
  copy: (typeof matchPanelCopy)["zh"],
  animalTypes: ReturnType<typeof useAdminPageCopy>["pageCopy"]["animalTypes"],
) {
  const typeLabel =
    animalTypes[animal.type as keyof typeof animalTypes] ?? animalTypes.unknown ?? animal.type;
  const animalStatusLabels = copy.animalStatuses as Record<string, string>;
  const statusLabel = animalStatusLabels[animal.status] ?? animal.status;

  return copy.animalOption(animal.name, animal.name_en, typeLabel, statusLabel);
}
