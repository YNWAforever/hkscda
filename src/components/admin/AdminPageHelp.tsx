import { CircleHelp } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";

import type { AdminPageHelpKey } from "./adminPageHelpKey";
import { adminPageHelpCopy } from "./adminPageHelpCopy";
import { useAdminCopy } from "./i18n/copy";

export function AdminPageHelp({
  helpKey,
  onOpenStartHere,
  openingStartHere = false,
  startHereError = false,
}: {
  helpKey: AdminPageHelpKey | null;
  onOpenStartHere?: () => void;
  openingStartHere?: boolean;
  startHereError?: boolean;
}) {
  const copy = useAdminCopy(adminPageHelpCopy);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (detailsRef.current) detailsRef.current.open = false;
  }, [helpKey]);

  if (!helpKey) return null;
  const help = copy.entries[helpKey];

  function closeOnEscape(event: ReactKeyboardEvent<HTMLDetailsElement>) {
    if (event.key !== "Escape" || !event.currentTarget.open) return;
    event.preventDefault();
    event.currentTarget.open = false;
    requestAnimationFrame(() => summaryRef.current?.focus());
  }

  return (
    <details ref={detailsRef} onKeyDown={closeOnEscape} className="relative shrink-0 text-sm">
      <summary
        ref={summaryRef}
        className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-md px-2 font-semibold text-[var(--color-primary)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] [&::-webkit-details-marker]:hidden"
      >
        <CircleHelp className="h-4 w-4 shrink-0" aria-hidden />
        {copy.trigger}
      </summary>
      <div className="mt-2 w-[min(21rem,calc(100vw-2rem))] rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-lg sm:absolute sm:right-0 sm:top-full sm:z-30">
        <p className="font-semibold text-[var(--color-panel)]">{copy.panelTitle}</p>
        <dl className="mt-3 space-y-3 text-sm">
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-[var(--color-text-muted)]">
              {copy.purposeLabel}
            </dt>
            <dd className="mt-0.5 text-[var(--color-panel)]">{help.purpose}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-[var(--color-text-muted)]">
              {copy.primaryLabel}
            </dt>
            <dd className="mt-0.5 text-[var(--color-panel)]">{help.primaryAction}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-[var(--color-text-muted)]">
              {copy.effectLabel}
            </dt>
            <dd className="mt-0.5 text-[var(--color-panel)]">{help.sideEffect}</dd>
          </div>
        </dl>
        {onOpenStartHere ? (
          <div className="mt-3 border-t border-[var(--color-border)] pt-3">
            <button
              type="button"
              onClick={onOpenStartHere}
              disabled={openingStartHere}
              className="inline-flex min-h-11 items-center rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-sm font-semibold text-[var(--color-primary)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] disabled:opacity-60"
            >
              {openingStartHere ? copy.startHereOpening : copy.startHereLabel}
            </button>
            {startHereError ? (
              <p role="alert" className="mt-2 text-sm text-[var(--color-error)]">
                {copy.startHereFailed}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </details>
  );
}
