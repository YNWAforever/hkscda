import { ChevronRight } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { useAdminCopy } from "../i18n/copy";
import { paymentsCopy } from "./copy";
import { hashOpensFinanceTools } from "./financeToolsHash";

function currentHashOpens() {
  return typeof window !== "undefined" && hashOpensFinanceTools(window.location.hash);
}

/**
 * The bank statement, failed job and import tools below the payment list, collapsed by default
 * so the list a treasurer works from comes first. They are mounted on first open (or when a
 * deep link targets them), then stay mounted while collapsed so their drafts and queries keep
 * their state without paying for two extra data requests on every payments page load.
 */
export function FinanceToolsDisclosure({
  children,
  defaultOpen = false,
}: {
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const copy = useAdminCopy(paymentsCopy);
  const opensInitially = defaultOpen || currentHashOpens();
  const [open, setOpen] = useState(opensInitially);
  const [mounted, setMounted] = useState(opensInitially);

  useEffect(() => {
    const onHashChange = () => {
      if (currentHashOpens()) {
        setOpen(true);
        setMounted(true);
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  return (
    <details
      open={open}
      onToggle={(event) => {
        const next = event.currentTarget.open;
        setOpen(next);
        if (next) setMounted(true);
      }}
      className="group rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]"
    >
      <summary className="grid cursor-pointer list-none grid-cols-[auto_1fr] items-start gap-x-2 gap-y-1 p-5 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden
          className="mt-1.5 h-4 w-4 text-[var(--color-text-muted)] transition-transform group-open:rotate-90"
        />
        <h2 className="text-lg font-semibold text-[var(--color-panel)]">{copy.toolsHeading}</h2>
        <span className="col-start-2 text-sm text-[var(--color-text-muted)]">
          {copy.toolsSummary}
        </span>
      </summary>
      {mounted ? (
        <div className="space-y-5 border-t border-[var(--color-border)] p-5">{children}</div>
      ) : null}
    </details>
  );
}
