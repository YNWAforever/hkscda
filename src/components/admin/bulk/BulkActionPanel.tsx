import type { ReactNode } from "react";

import { cn } from "../../../lib/utils";

/**
 * One frame for every preview-first bulk action: heading, action inputs, selected count,
 * preview/recovery controls, one error region, then the shared review/results panel.
 */
export function BulkActionPanel({
  panelLabel,
  heading,
  intro,
  controls,
  hint,
  selectedCountLabel,
  previewLabel,
  processingLabel,
  busy,
  previewDisabled,
  onPreview,
  errorMessage,
  recoveryId,
  reloadLabel,
  onReload,
  children,
  className,
}: {
  panelLabel: string;
  heading: string;
  intro: string;
  controls?: ReactNode;
  hint?: ReactNode;
  selectedCountLabel: string;
  previewLabel: string;
  processingLabel: string;
  busy: boolean;
  previewDisabled: boolean;
  onPreview: () => void;
  errorMessage?: string;
  recoveryId?: string | null;
  reloadLabel?: string;
  onReload?: () => void;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={panelLabel}
      className={cn(
        "space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4",
        className,
      )}
    >
      <div>
        <h2 className="text-lg font-bold text-[var(--color-panel)]">{heading}</h2>
        <p className="text-sm text-[var(--color-text-muted)]">{intro}</p>
      </div>
      {controls}
      {hint}
      <div className="flex flex-wrap items-center gap-3">
        <p
          aria-live="polite"
          aria-atomic="true"
          className="rounded-full bg-[var(--color-surface-2)] px-2.5 py-1 text-xs font-semibold tabular-nums text-[var(--color-text-muted)]"
        >
          {selectedCountLabel}
        </p>
        <button
          type="button"
          className="btn-secondary min-h-11"
          disabled={previewDisabled}
          onClick={onPreview}
        >
          {busy ? processingLabel : previewLabel}
        </button>
        {recoveryId && onReload && reloadLabel ? (
          <button
            type="button"
            className="btn-secondary min-h-11"
            disabled={busy}
            onClick={onReload}
          >
            {reloadLabel}
          </button>
        ) : null}
      </div>
      {errorMessage ? (
        <p role="alert" className="text-sm text-[var(--color-error)]">
          {errorMessage}
        </p>
      ) : null}
      {children}
    </section>
  );
}
