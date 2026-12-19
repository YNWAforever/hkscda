import { useEffect, useState } from "react";

import { cn } from "../../lib/utils";
import { useSharedAdminCopy } from "./i18n/copy";
import { clearSavedFilter, readSavedFilter, writeSavedFilter } from "./savedFilters";
import { savedFiltersCopy } from "./savedFiltersCopy";
import {
  PINNED_VIEWS_EVENT,
  defaultPinnedView,
  findPinnedView,
  pinView,
  readActorPinnedViews,
  removePinnedView,
  sanitizeSavedViewPreset,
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
  const copy = useSharedAdminCopy(savedFiltersCopy);
  const [preset, setPreset] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [, setPinRevision] = useState(0);
  const currentPreset = buildPreset();
  const safeCurrentPreset = sanitizeSavedViewPreset(screen, currentPreset);
  const currentPin = actorId ? findPinnedView(screen, safeCurrentPreset, actorId) : null;
  const defaultView = actorId ? defaultPinnedView(screen, readActorPinnedViews(actorId)) : null;

  useEffect(() => {
    setPreset(actorId ? readSavedFilter(screen, actorId) : null);
    setNotice("");
  }, [screen, actorId]);

  useEffect(() => {
    const refresh = () => setPinRevision((current) => current + 1);
    window.addEventListener(PINNED_VIEWS_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(PINNED_VIEWS_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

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
    if (currentPin) {
      if (!removePinnedView(currentPin.id, actorId)) {
        setNotice(copy.pinStorageError);
        return;
      }
      setNotice(copy.viewUnpinned);
      return;
    }
    const view = pinView(screen, actorId, currentPreset);
    if (!view) {
      setNotice(copy.pinStorageError);
      return;
    }
    setNotice(copy.viewPinned);
  }

  function restoreDefault() {
    if (!defaultView) return;
    onRestore(defaultView.preset);
    setNotice(copy.defaultRestored);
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
        aria-pressed={currentPin !== null}
        onClick={togglePin}
      >
        {currentPin !== null ? copy.unpinView : copy.pinView}
      </button>
      {defaultView && currentPin?.id !== defaultView.id && (
        <button type="button" className={BUTTON_CLASS} onClick={restoreDefault}>
          {copy.restoreDefaultView}
        </button>
      )}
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
