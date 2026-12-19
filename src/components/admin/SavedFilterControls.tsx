import { useEffect, useState } from "react";

import { cn } from "../../lib/utils";
import { useAdminCopy } from "./i18n/copy";
import { clearSavedFilter, readSavedFilter, writeSavedFilter } from "./savedFilters";
import { savedFiltersCopy } from "./savedFiltersCopy";
import {
  isPinnedView,
  removePinnedView,
  writePinnedView,
  type SavedViewScreen,
} from "./savedViewCatalog";

const BUTTON_CLASS =
  "inline-flex min-h-11 items-center rounded-lg border border-[var(--color-border)] px-3 text-sm font-medium text-[var(--color-panel)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:opacity-50";

export function SavedFilterControls({
  screen,
  actorId,
  buildPreset,
  onRestore,
  className,
}: {
  screen: SavedViewScreen;
  actorId?: string;
  buildPreset: () => string;
  onRestore: (preset: string) => void;
  className?: string;
}) {
  const copy = useAdminCopy(savedFiltersCopy);
  const [preset, setPreset] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setPreset(actorId ? readSavedFilter(screen, actorId) : null);
    setPinned(actorId ? isPinnedView(screen, actorId) : false);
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

  function togglePin() {
    if (!actorId) return;
    if (pinned) {
      if (!removePinnedView(screen, actorId)) {
        setNotice(copy.pinStorageError);
        return;
      }
      setPinned(false);
      setNotice(copy.viewUnpinned);
      return;
    }
    if (!writePinnedView(screen, actorId, buildPreset())) {
      setNotice(copy.pinStorageError);
      return;
    }
    setPinned(true);
    setNotice(copy.viewPinned);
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
      <button
        type="button"
        className={BUTTON_CLASS}
        disabled={!actorId}
        aria-pressed={pinned}
        onClick={togglePin}
      >
        {pinned ? copy.unpinView : copy.pinView}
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
