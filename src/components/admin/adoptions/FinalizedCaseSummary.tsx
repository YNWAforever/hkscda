import { CheckCircle2 } from "lucide-react";
import type { ReactNode } from "react";

import type { CoordinatorStatus } from "../../../lib/adoptions/types";
import { StatusBadge } from "../StatusBadge";
import { useAdminCopy } from "../i18n/copy";
import { caseDetailCopy } from "./caseDetailCopy";
import type { CaseFinalizationSummary } from "./caseFinalization";
import { findDefaultAdoptedOutcomeStatus, formatFallback } from "./caseWorkflowLogic";
import { adoptionFormatCopy } from "./formatCopy";

type FinalizedCaseSummaryProps = {
  summary: Extract<CaseFinalizationSummary, { finalized: true }>;
  caseStatus: CoordinatorStatus;
  statuses: CoordinatorStatus[];
};

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-h-16 border-b border-[var(--color-border)] px-4 py-3 md:border-r xl:[&:nth-child(3n)]:border-r-0">
      <div className="text-xs text-[var(--color-text-muted)]">{label}</div>
      <div className="mt-1 break-words text-sm font-medium text-[var(--color-panel)]">
        {children}
      </div>
    </div>
  );
}

/**
 * The read-only view that replaces the status controls once a case is finalised: the
 * server refuses a status change, a new match and a second finalisation from then on.
 */
export function FinalizedCaseSummary({ summary, caseStatus, statuses }: FinalizedCaseSummaryProps) {
  const copy = useAdminCopy(caseDetailCopy);
  const format = useAdminCopy(adoptionFormatCopy);
  const adoptedOutcome = findDefaultAdoptedOutcomeStatus(statuses);

  return (
    <section
      aria-labelledby="finalized-case-title"
      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]"
    >
      <div className="flex min-h-14 items-center gap-3 border-b border-[var(--color-border)] px-4">
        <CheckCircle2 className="h-5 w-5 text-[var(--color-success)]" aria-hidden="true" />
        <div>
          <h2
            id="finalized-case-title"
            className="text-base font-semibold text-[var(--color-panel)]"
          >
            {copy.finalizedCase.title}
          </h2>
          <p className="text-xs text-[var(--color-text-muted)]">{copy.finalizedCase.subtitle}</p>
        </div>
      </div>
      <div className="grid md:grid-cols-2 xl:grid-cols-3">
        <Item label={copy.finalizedCase.finalOutcome}>
          {adoptedOutcome ? <StatusBadge status={adoptedOutcome} /> : copy.finalizedCase.adopted}
        </Item>
        <Item label={copy.finalizedCase.finalizedOn}>{format.date(summary.finalizedOn)}</Item>
        <Item label={copy.labels.currentStatus}>
          <StatusBadge status={caseStatus} />
        </Item>
        <Item label={copy.finalizedCase.animals}>{summary.animalNames.join(" / ")}</Item>
        <Item label={copy.finalizedCase.approvedMatch}>
          {summary.approvedMatches.length ? (
            <ul className="space-y-1">
              {summary.approvedMatches.map((match) => (
                <li key={match.id} className="flex flex-wrap items-center gap-2">
                  <span>{formatFallback(match.animalName)}</span>
                  <StatusBadge status={match.status} />
                </li>
              ))}
            </ul>
          ) : (
            formatFallback(null)
          )}
        </Item>
        <Item label={copy.finalizedCase.caseNumber}>{summary.caseNumbers.join(" / ")}</Item>
      </div>
      <p className="px-4 py-3 text-sm text-[var(--color-text-muted)]">
        {copy.finalizedCase.locked}
      </p>
    </section>
  );
}
