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
  nextDisabled?: boolean;
  nextLabel?: string;
  nextTargetId?: string;
  backHref?: string;
  onBack?: () => void;
  backLabel?: string;
  variant?: "queue" | "record";
  /** Set false when another live region on the page already announces the result. */
  announce?: boolean;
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
  nextDisabled = false,
  nextLabel,
  nextTargetId = FOCUS_CURRENT_ITEM_ID,
  backHref,
  onBack,
  backLabel,
  variant = "queue",
  announce = true,
  viewHref,
  viewLabel,
  className,
  focusKey,
}: FocusCompletionProps) {
  const copy = useSharedAdminCopy(focusCompletionCopy);
  const resultRef = useRef<HTMLElement>(null);
  const resolvedNextLabel = nextLabel ?? (variant === "record" ? copy.nextRecord : copy.nextItem);
  const resolvedBackLabel =
    backLabel ?? (variant === "record" ? copy.backToRecordList : copy.backToQueue);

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
      <p
        role={announce ? "status" : undefined}
        className="text-sm font-semibold text-[var(--color-success)]"
      >
        {message}
      </p>
      {detail && <p className="text-sm text-[var(--color-text-muted)]">{detail}</p>}
      {(onNext || nextHref || onBack || backHref || viewHref) && (
        <div className="flex flex-wrap items-center gap-2">
          {onNext ? (
            <Button type="button" disabled={nextDisabled} onClick={focusNextItem}>
              {resolvedNextLabel}
            </Button>
          ) : nextHref ? (
            <Button asChild>
              <a href={nextHref}>{resolvedNextLabel}</a>
            </Button>
          ) : null}
          {onBack ? (
            <Button type="button" variant="outline" onClick={onBack}>
              {resolvedBackLabel}
            </Button>
          ) : backHref ? (
            <Button asChild variant="outline">
              <a href={backHref}>{resolvedBackLabel}</a>
            </Button>
          ) : null}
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
