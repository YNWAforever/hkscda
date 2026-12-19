import { useEffect, useState } from "react";

import { cn } from "../../lib/utils";
import { useAdminCopy } from "./i18n/copy";
import { clearSavedFilter, readSavedFilter, writeSavedFilter } from "./savedFilters";
import { savedFiltersCopy } from "./savedFiltersCopy";

const BUTTON_CLASS =
  "inline-flex min-h-11 items-center rounded-lg border border-[var(--color-border)] px-3 text-sm font-medium text-[var(--color-panel)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:opacity-50";

export function SavedFilterControls({
  screen,
  actorId,
  buildPreset,
  onRestore,
  className,
}: {
  screen: string;
  actorId?: string;
  buildPreset: () => string;
  onRestore: (preset: string) => void;
  className?: string;
}) {
  const copy = useAdminCopy(savedFiltersCopy);
  const [preset, setPreset] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setPreset(actorId ? readSavedFilter(screen, actorId) : null);
    setNotice("");
  }, [screen, actorId]);

  function save() {
    if (!actorId) return;
    const value = buildPreset();
    if (!writeSavedFilter(screen, actorId, value)) {
      setNotice(copy.storageError);
      return;
    }
    setPreset(value);
    setNotice(copy.filtersSaved);
  }

  function restore() {
    if (preset === null) return;
    onRestore(preset);
    setNotice(copy.filtersRestored);
  }

  function clear() {
    if (!actorId) return;
    clearSavedFilter(screen, actorId);
    setPreset(null);
    setNotice(copy.filtersCleared);
  }

  return (
    <div
      role="group"
      aria-label={copy.groupLabel}
      className={cn("flex flex-wrap items-center gap-2", className)}
    >
      <button type="button" className={BUTTON_CLASS} disabled={!actorId} onClick={save}>
        {copy.saveFilters}
      </button>
      {preset !== null && (
        <>
          <button type="button" className={BUTTON_CLASS} onClick={restore}>
            {copy.restoreFilters}
          </button>
          <button type="button" className={BUTTON_CLASS} onClick={clear}>
            {copy.clearSaved}
          </button>
        </>
      )}
      {notice && (
        <span role="status" className="text-xs text-[var(--color-text-muted)]">
          {notice}
        </span>
      )}
    </div>
  );
}
