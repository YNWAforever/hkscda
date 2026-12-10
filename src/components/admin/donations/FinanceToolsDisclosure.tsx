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
 * so the list a treasurer works from comes first. The tools stay mounted while collapsed, so
 * their queries and in-progress state behave as before. A deep link into them opens it.
 */
export function FinanceToolsDisclosure({ children }: { children: ReactNode }) {
  const copy = useAdminCopy(paymentsCopy);
  const [open, setOpen] = useState(currentHashOpens);

  useEffect(() => {
    const onHashChange = () => {
      if (currentHashOpens()) setOpen(true);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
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
      <div className="space-y-5 border-t border-[var(--color-border)] p-5">{children}</div>
    </details>
  );
}
