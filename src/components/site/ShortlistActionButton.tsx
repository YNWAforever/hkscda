import { Check, Plus } from "lucide-react";
import { useContext } from "react";

import type { Animal } from "../../types/animal";
import { intentForAnimalType } from "../../lib/publicAdoption/shortlist";
import { useShortlist } from "./ShortlistContext";
import { SponsorshipAvailabilityNotice } from "./sponsorship/SponsorshipAvailability";
import { SponsorshipSelectionContext } from "./sponsorship/selectionContext";

const ADD_LABEL: Record<"adoption" | "sponsorship", string> = {
  adoption: "加入領養清單",
  sponsorship: "加入助養清單",
};

export function ShortlistActionButton({
  animal,
  compact = false,
  intent: requestedIntent,
}: {
  animal: Animal;
  intent?: "adoption" | "sponsorship";
  compact?: boolean;
}) {
  const { addItem, findItem, removeItem, ready } = useShortlist();
  const sponsorship = useContext(SponsorshipSelectionContext);
  const selected = findItem(animal.id);
  const animalType = animal.type;

  if (animalType !== "cat" && animalType !== "dog" && animalType !== "sponsor") {
    return null;
  }

  const intent = requestedIntent ?? intentForAnimalType(animalType);

  if (intent === "sponsorship" && sponsorship?.state !== "available") {
    return compact || !sponsorship ? null : (
      <SponsorshipAvailabilityNotice
        language="zh-HK"
        state={sponsorship.state}
        onRetry={sponsorship.retry}
      />
    );
  }

  if (selected) {
    return (
      <button
        type="button"
        onClick={() => removeItem(animal.id)}
        className={
          compact
            ? "btn-secondary min-h-11 mt-auto w-full text-xs"
            : "btn-secondary min-h-11 w-full"
        }
      >
        <Check className="h-4 w-4" />
        已加入，按此移除
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={ready === false}
      onClick={() =>
        addItem({
          id: animal.id,
          name: animal.name,
          animalType,
          imageUrl: animal.image_url,
          intent,
        })
      }
      className={
        compact ? "btn-primary min-h-11 mt-auto w-full text-xs" : "btn-primary min-h-11 w-full"
      }
    >
      <Plus className="h-4 w-4" />
      {ADD_LABEL[intent]}
    </button>
  );
}
