import type { ReactNode } from "react";

import { cn } from "../../lib/utils";

/**
 * A compact disclosure for secondary actions on an admin record page. The primary action stays
 * visible beside it, so a record state has one obvious next step.
 */
export function RecordMoreActions({
  label,
  children,
  className,
  open,
}: {
  label: string;
  children: ReactNode;
  className?: string;
  open?: boolean;
}) {
  return (
    <details open={open} className={cn("relative inline-block text-left", className)}>
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm font-semibold text-[var(--color-panel)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] [&::-webkit-details-marker]:hidden">
        {label}
      </summary>
      <div className="mt-2 flex flex-wrap gap-2 sm:absolute sm:right-0 sm:z-30 sm:min-w-max sm:rounded-lg sm:border sm:border-[var(--color-border)] sm:bg-[var(--color-surface)] sm:p-2 sm:shadow-lg">
        {children}
      </div>
    </details>
  );
}
