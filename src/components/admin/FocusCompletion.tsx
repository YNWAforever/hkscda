import { useEffect, useRef } from "react";

import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { useSharedAdminCopy } from "./i18n/copy";
import { focusCompletionCopy } from "./focusCompletionCopy";

export const FOCUS_CURRENT_ITEM_ID = "focus-current-item";

export type FocusCompletionProps = {
  message: string;
  detail?: string;
  nextHref?: string;
  onNext?: () => void;
  nextTargetId?: string;
  backHref?: string;
  viewHref?: string;
  viewLabel?: string;
  className?: string;
  focusKey?: string | number;
};

/**
 * Shared completion bar for one-at-a-time admin queues and record workflows. It explains what
 * changed, moves focus to the result, and offers the three consistent next steps.
 */
export function FocusCompletion({
  message,
  detail,
  nextHref,
  onNext,
  nextTargetId = FOCUS_CURRENT_ITEM_ID,
  backHref,
  viewHref,
  viewLabel,
  className,
  focusKey,
}: FocusCompletionProps) {
  const copy = useSharedAdminCopy(focusCompletionCopy);
  const resultRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => resultRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [message, detail, focusKey]);

  function focusNextItem() {
    onNext?.();
    window.requestAnimationFrame(() => {
      const target = document.getElementById(nextTargetId);
      target?.scrollIntoView?.({ block: "nearest" });
      target?.focus();
    });
  }

  return (
    <section
      ref={resultRef}
      tabIndex={-1}
      aria-label={copy.regionLabel}
      className={cn(
        "space-y-2 rounded-lg border border-[var(--color-success)] bg-[var(--color-surface)] p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
        className,
      )}
    >
      <p role="status" className="text-sm font-semibold text-[var(--color-success)]">
        {message}
      </p>
      {detail && <p className="text-sm text-[var(--color-text-muted)]">{detail}</p>}
      {(onNext || nextHref || backHref || viewHref) && (
        <div className="flex flex-wrap items-center gap-2">
          {onNext ? (
            <Button type="button" onClick={focusNextItem}>
              {copy.nextItem}
            </Button>
          ) : nextHref ? (
            <Button asChild>
              <a href={nextHref}>{copy.nextItem}</a>
            </Button>
          ) : null}
          {backHref && (
            <Button asChild variant="outline">
              <a href={backHref}>{copy.backToQueue}</a>
            </Button>
          )}
          {viewHref && (
            <a
              href={viewHref}
              className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-[var(--color-primary)] underline"
            >
              {viewLabel ?? copy.viewRecord}
            </a>
          )}
        </div>
      )}
    </section>
  );
}
