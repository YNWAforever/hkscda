import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Check, Star, Trash2 } from "lucide-react";

import { useAdminCopy } from "./i18n/copy";
import { pinnedViewsCopy } from "./pinnedViewsCopy";
import {
  movePinnedView,
  removePinnedView,
  renamePinnedView,
  setDefaultPinnedView,
  type PinnedView,
  type SavedViewScreen,
} from "./savedViewCatalog";

const ROW_BUTTON =
  "inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--color-border)] px-2 text-xs font-medium text-[var(--color-panel)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:opacity-50";
const ICON_BUTTON =
  "inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--color-border)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-offset)] hover:text-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:opacity-50";

export function PinnedViewsManager({
  actorId,
  views,
  onDone,
}: {
  actorId: string;
  views: readonly PinnedView[];
  onDone?: () => void;
}) {
  const copy = useAdminCopy(pinnedViewsCopy);
  const [draftNames, setDraftNames] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setDraftNames((current) =>
      Object.fromEntries(views.map((view) => [view.id, current[view.id] ?? view.name ?? ""])),
    );
  }, [views]);

  function report(ok: boolean, success: string) {
    setFailed(!ok);
    setNotice(ok ? success : copy.manageError);
    requestAnimationFrame(() => {
      const section = sectionRef.current;
      if (!section) return;
      const active = document.activeElement as HTMLElement | null;
      if (section.contains(active) && !active?.matches(":disabled")) return;
      const focusable = section.querySelector<HTMLElement>(
        "input:not([disabled]), button:not([disabled])",
      );
      (focusable ?? section).focus();
    });
  }

  function saveName(event: FormEvent<HTMLFormElement>, view: PinnedView) {
    event.preventDefault();
    const value = (draftNames[view.id] ?? "").trim().slice(0, 80);
    const ok = renamePinnedView(view.id, value, actorId);
    if (ok) setDraftNames((current) => ({ ...current, [view.id]: value }));
    report(ok, copy.renamed);
  }

  const screens = Array.from(new Set(views.map((view) => view.screen)));

  return (
    <section ref={sectionRef} tabIndex={-1} aria-label={copy.manageTitle} className="space-y-4 p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--color-panel)]">{copy.manageTitle}</h3>
          <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{copy.manageHint}</p>
        </div>
        {onDone && (
          <button
            type="button"
            onClick={onDone}
            className="inline-flex min-h-11 items-center rounded-lg border border-[var(--color-border)] px-3 text-sm font-medium text-[var(--color-panel)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
          >
            {copy.manageDone}
          </button>
        )}
      </div>
      {notice && (
        <p
          role={failed ? "alert" : "status"}
          className={
            failed ? "text-sm text-[var(--color-error)]" : "text-sm text-[var(--color-text-muted)]"
          }
        >
          {notice}
        </p>
      )}
      {views.length === 0 ? (
        <p className="px-2 py-6 text-sm text-[var(--color-text-muted)]">{copy.manageEmpty}</p>
      ) : (
        <div className="space-y-4">
          {screens.map((screen) => {
            const group = views.filter((view) => view.screen === screen);
            return (
              <div key={screen} className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                  {copy.screens[screen as SavedViewScreen]}
                </h4>
                <ul className="space-y-2">
                  {group.map((view, index) => {
                    const label = view.name ?? copy.screens[view.screen];
                    const nameValue = draftNames[view.id] ?? "";
                    return (
                      <li
                        key={view.id}
                        className="space-y-2 rounded-lg border border-[var(--color-border)] p-3"
                      >
                        <form
                          className="flex flex-wrap items-center gap-2"
                          onSubmit={(event) => saveName(event, view)}
                        >
                          <input
                            aria-label={copy.renameLabel(label)}
                            value={nameValue}
                            placeholder={copy.renamePlaceholder}
                            maxLength={80}
                            onChange={(event) =>
                              setDraftNames((current) => ({
                                ...current,
                                [view.id]: event.target.value,
                              }))
                            }
                            className="min-h-11 min-w-0 flex-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-sm text-[var(--color-panel)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-highlight)]"
                          />
                          <button
                            type="submit"
                            aria-label={copy.saveName(label)}
                            disabled={nameValue.trim().slice(0, 80) === (view.name ?? "")}
                            className={ROW_BUTTON}
                          >
                            {copy.saveNameShort}
                          </button>
                        </form>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="mr-auto break-all text-xs text-[var(--color-text-muted)]">
                            {view.preset || copy.screens[view.screen]}
                          </span>
                          <button
                            type="button"
                            aria-label={
                              view.isDefault ? copy.defaultApplied(label) : copy.setDefault(label)
                            }
                            aria-pressed={view.isDefault}
                            onClick={() =>
                              report(setDefaultPinnedView(view.id, actorId), copy.defaultChanged)
                            }
                            className={
                              view.isDefault
                                ? "inline-flex min-h-11 items-center gap-1 rounded-lg bg-[var(--color-primary-highlight)] px-2 text-xs font-semibold text-[var(--color-primary)]"
                                : ROW_BUTTON
                            }
                          >
                            {view.isDefault ? (
                              <Check className="h-3.5 w-3.5" aria-hidden />
                            ) : (
                              <Star className="h-3.5 w-3.5" aria-hidden />
                            )}
                            {view.isDefault ? copy.defaultBadge : copy.makeDefault}
                          </button>
                          <button
                            type="button"
                            aria-label={copy.moveUp(label)}
                            disabled={index === 0}
                            onClick={() =>
                              report(movePinnedView(view.id, "up", actorId), copy.moved)
                            }
                            className={ICON_BUTTON}
                          >
                            <ArrowUp className="h-4 w-4" aria-hidden />
                          </button>
                          <button
                            type="button"
                            aria-label={copy.moveDown(label)}
                            disabled={index === group.length - 1}
                            onClick={() =>
                              report(movePinnedView(view.id, "down", actorId), copy.moved)
                            }
                            className={ICON_BUTTON}
                          >
                            <ArrowDown className="h-4 w-4" aria-hidden />
                          </button>
                          <button
                            type="button"
                            aria-label={copy.unpin(label)}
                            onClick={() =>
                              report(removePinnedView(view.id, actorId), copy.unpinnedDone)
                            }
                            className={ICON_BUTTON}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
