import { Button } from "@/components/ui/button";

import { cn } from "../../../lib/utils";

export function BulkSelectionBar({
  label,
  selectedCountLabel,
  selectPageLabel,
  onSelectPage,
  selectPageDisabled = false,
  selectAllLabel,
  onSelectAllMatching,
  selectAllDisabled = false,
  clearLabel,
  onClear,
  clearDisabled = false,
  busy = false,
  busyLabel,
  notice,
  error,
  className,
}: {
  label: string;
  selectedCountLabel: string;
  selectPageLabel: string;
  onSelectPage: () => void;
  selectPageDisabled?: boolean;
  selectAllLabel?: string;
  onSelectAllMatching?: () => void;
  selectAllDisabled?: boolean;
  clearLabel: string;
  onClear: () => void;
  clearDisabled?: boolean;
  busy?: boolean;
  busyLabel?: string;
  notice?: string;
  error?: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={selectPageDisabled}
          onClick={onSelectPage}
        >
          {selectPageLabel}
        </Button>
        {onSelectAllMatching && selectAllLabel ? (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={selectAllDisabled}
            onClick={onSelectAllMatching}
          >
            {selectAllLabel}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={clearDisabled}
          onClick={onClear}
        >
          {clearLabel}
        </Button>
        <span
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="rounded-full bg-[var(--color-surface-2)] px-2.5 py-1 text-xs font-semibold tabular-nums text-[var(--color-text-muted)]"
        >
          {selectedCountLabel}
        </span>
      </div>
      {busy && busyLabel ? (
        <p role="status" className="text-sm text-[var(--color-text-muted)]">
          {busyLabel}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-[var(--color-text-muted)]">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-[var(--color-error)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
