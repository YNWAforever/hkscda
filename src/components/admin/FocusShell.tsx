import { useRef, type ReactNode } from "react";

import { Button } from "../ui/button";

type FocusShellProps = {
  backHref?: string;
  backLabel: string;
  title: string;
  intro?: string;
  remainingLabel?: string;
  skippedCount?: number;
  restartLabel?: string;
  onRestart?: () => void;
  footerHref?: string;
  footerLabel?: string;
  children: ReactNode;
};

/** Shared layout for one-at-a-time backlog flows: consistent back link, context, count and reset. */
export function FocusShell({
  backHref = "/admin/tasks",
  backLabel,
  title,
  intro,
  remainingLabel,
  skippedCount = 0,
  restartLabel,
  onRestart,
  footerHref,
  footerLabel,
  children,
}: FocusShellProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  function restart() {
    onRestart?.();
    requestAnimationFrame(() => headingRef.current?.focus());
  }
  return (
    <section className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
      <a href={backHref} className="inline-flex min-h-11 items-center underline">
        {backLabel}
      </a>
      <div className="space-y-1">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold text-[var(--color-panel)]">
          {title}
        </h1>
        {intro && <p className="text-sm text-[var(--color-text-muted)]">{intro}</p>}
      </div>
      {(remainingLabel || (skippedCount > 0 && restartLabel && onRestart)) && (
        <div className="flex flex-wrap items-center gap-3">
          {remainingLabel && (
            <p role="status" className="text-sm font-medium text-[var(--color-text-muted)]">
              {remainingLabel}
            </p>
          )}
          {skippedCount > 0 && restartLabel && onRestart && (
            <Button type="button" variant="outline" onClick={restart}>
              {restartLabel}
            </Button>
          )}
        </div>
      )}
      {children}
      {footerHref && footerLabel && (
        <a href={footerHref} className="inline-flex min-h-11 items-center underline">
          {footerLabel}
        </a>
      )}
    </section>
  );
}

export function FocusStateMessage({
  kind,
  children,
}: {
  kind: "empty" | "skipped" | "unavailable";
  children: ReactNode;
}) {
  return (
    <div className="space-y-3">
      <p
        role={kind === "unavailable" ? "alert" : "status"}
        className={
          kind === "unavailable"
            ? "text-sm text-[var(--color-warning)]"
            : kind === "skipped"
              ? "text-sm text-[var(--color-text-muted)]"
              : "text-sm text-[var(--color-text-muted)]"
        }
      >
        {children}
      </p>
    </div>
  );
}
