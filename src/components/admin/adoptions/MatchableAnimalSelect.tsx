import type { MatchableAnimalOption } from "../../../lib/adoptions/types";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { useAdminPageCopy } from "../adminPageCopy";
import { useAdminCopy } from "../i18n/copy";
import { matchPanelCopy } from "./copy";
import { animalOptionLabel, useMatchableAnimals } from "./matchableAnimals";

const NO_ANIMAL = "none";

/**
 * Picks an animal by name instead of by a typed id. With `noneLabel` the choice is optional and
 * the first option clears it.
 */
export function MatchableAnimalSelect({
  id,
  value,
  onChange,
  noneLabel,
  invalid,
  describedBy,
}: {
  id: string;
  value: string;
  onChange: (animalId: string, animal: MatchableAnimalOption | undefined) => void;
  noneLabel?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const { pageCopy } = useAdminPageCopy();
  const copy = useAdminCopy(matchPanelCopy);
  const { data: animals = [], isLoading } = useMatchableAnimals();

  return (
    <Select
      value={value || (noneLabel ? NO_ANIMAL : "")}
      onValueChange={(next) => {
        const animalId = next === NO_ANIMAL ? "" : next;
        onChange(
          animalId,
          animals.find((animal) => animal.id === animalId),
        );
      }}
      disabled={isLoading}
    >
      <SelectTrigger
        id={id}
        className="h-9"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      >
        <SelectValue placeholder={isLoading ? copy.loadingAnimals : copy.chooseAnimal} />
      </SelectTrigger>
      <SelectContent>
        {noneLabel && <SelectItem value={NO_ANIMAL}>{noneLabel}</SelectItem>}
        {animals.map((animal) => (
          <SelectItem key={animal.id} value={animal.id}>
            {animalOptionLabel(animal, copy, pageCopy.animalTypes)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
