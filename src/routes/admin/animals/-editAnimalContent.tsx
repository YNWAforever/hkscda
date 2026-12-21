import { AnimalForm } from "../../../components/admin/AnimalForm";
import { useAdminLanguage } from "../../../components/admin/adminI18n";
import type { Animal } from "../../../types/animal";
import { DestinationHeading } from "../../../components/admin/DestinationHeading";
import { LoadFailure } from "../../../components/admin/LoadFailure";

import type { AnimalEditorSearch } from "../../../lib/animals/adminListState";

export function EditAnimalContent({
  animal,
  returnSearch,
  isLoading,
  error,
  onRetry,
  requestedPanel,
  recordListActorId,
}: {
  animal?: Animal | null;
  returnSearch?: AnimalEditorSearch;
  recordListActorId?: string | null;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  requestedPanel?: string;
}) {
  const { copy } = useAdminLanguage();

  // Until the animal loads, the heading is the tab the breadcrumb names (the first tab by default).
  const destination = returnSearch?.section ?? animal?.type ?? "cat";
  if (isLoading)
    return (
      <div className="space-y-3 p-6">
        <DestinationHeading id={destination} className="text-xl font-bold" />
        <p className="text-[var(--color-text-faint)]">{copy.common.loading}</p>
      </div>
    );
  // A failed read is not a missing animal: say which it was, and offer the retry.
  if (error)
    return (
      <div className="space-y-3 p-6">
        <DestinationHeading id={destination} className="text-xl font-bold" />
        <LoadFailure error={error} onRetry={onRetry} />
      </div>
    );
  if (!animal)
    return (
      <div className="space-y-3 p-6">
        <DestinationHeading id={destination} className="text-xl font-bold" />
        <p className="text-[var(--color-text-faint)]">{copy.form.notFound}</p>
      </div>
    );

  return (
    <div className="p-6 space-y-4">
      <h1 className="text-xl font-bold">
        {copy.form.editTitle}
        {animal.name}
      </h1>
      <AnimalForm
        key={animal.id}
        existing={animal}
        returnSearch={returnSearch}
        requestedPanel={requestedPanel}
        recordListActorId={recordListActorId}
      />
    </div>
  );
}
