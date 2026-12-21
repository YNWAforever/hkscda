import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";

import type { AdminIdentity } from "../../../lib/admin/access";
import type {
  CoverageDomain,
  CoverageDomainKind,
  CoverageOwner,
  TeamCoverage,
} from "../../../lib/operations/teamCoverage.server";
import { teamCoverageQueryOptions } from "../../../lib/operations/teamCoverageQuery";
import { clearDashboardQueueSearch } from "../../../lib/operations/queueNavigation";
import { Button } from "../../ui/button";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminDateTime } from "../i18n/format";
import { LoadFailure } from "../LoadFailure";
import { TeamHandoffDialog } from "./TeamHandoffDialog";
import { teamCoverageCopy } from "./teamCoverageCopy";
import {
  coverageDomain,
  coverageQueueHref,
  inactiveHandoffSource,
  isCoverageClear,
  nextCoverageGap,
  type CoverageGap,
  type HandoffSource,
} from "./teamCoverageLogic";

function handoffKey(domain: CoverageDomainKind, source: HandoffSource) {
  if (source.kind === "unassigned") return `${domain}:unassigned`;
  if (source.kind === "owner") return `${domain}:owner:${source.ownerId}`;
  return `${domain}:inactive:${[...source.ownerIds].sort().join(",")}`;
}

function DomainFrame({
  domainKey,
  title,
  description,
  stats,
  informational,
  owners,
  handoffAllowed,
  allowOverdue,
  readOnly,
  footer,
  onHandoff,
}: {
  domainKey: CoverageDomainKind;
  title: string;
  description: string;
  stats: ReactNode;
  informational?: string;
  owners: CoverageOwner[];
  handoffAllowed: boolean;
  allowOverdue: boolean;
  readOnly?: string;
  footer?: ReactNode;
  onHandoff: (
    domain: CoverageDomainKind,
    source: HandoffSource,
    trigger: HTMLElement | null,
  ) => void;
}) {
  const copy = useAdminCopy(teamCoverageCopy);
  const { language } = useAdminLanguage();
  const domainTitleId = `team-coverage-${domainKey}`;
  return (
    <article
      aria-labelledby={domainTitleId}
      className="flex flex-col gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      <div>
        <h3 id={domainTitleId} className="text-base font-semibold text-[var(--color-panel)]">
          {title}
        </h3>
        <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{description}</p>
      </div>
      <ul className="flex flex-wrap gap-2 text-sm">{stats}</ul>
      {informational ? (
        <p className="text-xs text-[var(--color-text-muted)]">{informational}</p>
      ) : null}
      {owners.length > 0 ? (
        <ul className="space-y-2">
          {owners.map((owner) => {
            const label = owner.email || copy.dialog.unknownOwner;
            const needsReassignment = owner.accountState !== "active";
            const queueHref = coverageQueueHref(domainKey, {
              owner: { userId: owner.ownerId },
            });
            const ownerOverdueHref =
              allowOverdue && owner.overdueCount
                ? coverageQueueHref(domainKey, {
                    owner: { userId: owner.ownerId },
                    overdue: true,
                  })
                : null;
            return (
              <li
                key={owner.ownerId}
                className="rounded-md border border-[var(--color-border)] p-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-all text-sm font-medium text-[var(--color-panel)]">
                      {label}
                    </p>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      {copy.owner.accountStates[owner.accountState]}
                      {" · "}
                      {copy.owner.count(owner.count)}
                      {owner.overdueCount ? ` · ${copy.owner.overdue(owner.overdueCount)}` : ""}
                      {owner.oldestAt
                        ? ` · ${copy.owner.oldest(formatAdminDateTime(owner.oldestAt, language))}`
                        : ""}
                    </p>
                  </div>
                  {needsReassignment ? (
                    <span className="rounded-full bg-[var(--color-warning-highlight)] px-2 py-0.5 text-xs font-medium text-[var(--color-warning)]">
                      {copy.owner.needsReassignment}
                    </span>
                  ) : null}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <a
                    href={queueHref}
                    onClick={() => clearDashboardQueueSearch(queueHref)}
                    aria-label={copy.owner.queueLink(label)}
                    className="inline-flex min-h-9 items-center text-sm font-medium text-[var(--color-primary)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                  >
                    {copy.openQueue}
                  </a>
                  {ownerOverdueHref ? (
                    <a
                      href={ownerOverdueHref}
                      onClick={() => clearDashboardQueueSearch(ownerOverdueHref)}
                      aria-label={copy.owner.overdueLink(label)}
                      className="inline-flex min-h-9 items-center text-sm font-medium text-[var(--color-warning)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                    >
                      {copy.owner.overdue(owner.overdueCount ?? 0)}
                    </a>
                  ) : null}
                  {handoffAllowed ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-9"
                      aria-label={copy.handoffOwner(label)}
                      onClick={(event) =>
                        onHandoff(
                          domainKey,
                          { kind: "owner", ownerId: owner.ownerId },
                          event.currentTarget,
                        )
                      }
                    >
                      {copy.handoff}
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-xs text-[var(--color-text-muted)]">{copy.noOwners}</p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        {footer}
        {readOnly ? <p className="text-xs text-[var(--color-text-muted)]">{readOnly}</p> : null}
      </div>
    </article>
  );
}

export function TeamCoverageView({
  coverage,
  onHandoff,
}: {
  coverage: TeamCoverage;
  onHandoff: (
    domain: CoverageDomainKind,
    source: HandoffSource,
    trigger: HTMLElement | null,
  ) => void;
}) {
  const copy = useAdminCopy(teamCoverageCopy);
  const cards = (
    <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
      {coverage.domains.map((domain) => {
        const inactiveSource = inactiveHandoffSource(domain);
        if (domain.domain === "adoption") {
          const domainCopy = copy.domains.adoption;
          const unassignedHref = coverageQueueHref("adoption", { owner: "unassigned" });
          const overdueHref = coverageQueueHref("adoption", { overdue: true });
          return (
            <DomainFrame
              key="adoption"
              domainKey="adoption"
              title={domainCopy.label}
              description={domainCopy.description}
              owners={domain.owners}
              handoffAllowed={domain.handoffAllowed}
              allowOverdue
              readOnly={domain.handoffAllowed ? undefined : domainCopy.readOnly}
              onHandoff={onHandoff}
              stats={
                <>
                  <li className="rounded-full bg-[var(--color-surface-2)] px-2.5 py-1 text-[var(--color-panel)]">
                    {domainCopy.openCases(domain.totalOpenCount)}
                  </li>
                  <li>
                    <a
                      href={unassignedHref}
                      onClick={() => clearDashboardQueueSearch(unassignedHref)}
                      className="inline-flex min-h-9 items-center rounded-full bg-[var(--color-primary-highlight)] px-2.5 text-[var(--color-primary)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                    >
                      {domainCopy.unassigned(domain.unassignedCount)}
                    </a>
                  </li>
                  <li>
                    <a
                      href={overdueHref}
                      onClick={() => clearDashboardQueueSearch(overdueHref)}
                      className="inline-flex min-h-9 items-center rounded-full bg-[var(--color-warning-highlight)] px-2.5 text-[var(--color-warning)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                    >
                      {domainCopy.overdue(domain.overdueCount)}
                    </a>
                  </li>
                  {domain.inactiveAssignedCount > 0 ? (
                    <li className="rounded-full bg-[var(--color-warning-highlight)] px-2.5 py-1 text-[var(--color-warning)]">
                      {domainCopy.needsReassignment(domain.inactiveAssignedCount)}
                    </li>
                  ) : null}
                </>
              }
              footer={
                <>
                  {domain.handoffAllowed && domain.unassignedCount > 0 ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-9"
                      onClick={(event) =>
                        onHandoff("adoption", { kind: "unassigned" }, event.currentTarget)
                      }
                    >
                      {domainCopy.assignUnassigned}
                    </Button>
                  ) : null}
                  {domain.handoffAllowed && inactiveSource ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-9"
                      onClick={(event) =>
                        onHandoff("adoption", inactiveSource, event.currentTarget)
                      }
                    >
                      {domainCopy.handoffInactive(domain.inactiveAssignedCount)}
                    </Button>
                  ) : null}
                </>
              }
            />
          );
        }
        if (domain.domain === "supporter") {
          const domainCopy = copy.domains.supporter;
          const unassignedHref = coverageQueueHref("supporter", { owner: "unassigned" });
          return (
            <DomainFrame
              key="supporter"
              domainKey="supporter"
              title={domainCopy.label}
              description={domainCopy.description}
              informational={domainCopy.informational}
              owners={domain.owners}
              handoffAllowed={domain.handoffAllowed}
              allowOverdue={false}
              onHandoff={onHandoff}
              stats={
                <>
                  <li className="rounded-full bg-[var(--color-surface-2)] px-2.5 py-1 text-[var(--color-panel)]">
                    {domainCopy.total(domain.totalCount)}
                  </li>
                  <li>
                    <a
                      href={unassignedHref}
                      onClick={() => clearDashboardQueueSearch(unassignedHref)}
                      className="inline-flex min-h-9 items-center rounded-full bg-[var(--color-primary-highlight)] px-2.5 text-[var(--color-primary)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                    >
                      {domainCopy.unassigned(domain.unassignedCount)}
                    </a>
                  </li>
                  {domain.inactiveAssignedCount > 0 ? (
                    <li className="rounded-full bg-[var(--color-warning-highlight)] px-2.5 py-1 text-[var(--color-warning)]">
                      {domainCopy.needsReassignment(domain.inactiveAssignedCount)}
                    </li>
                  ) : null}
                </>
              }
              footer={
                <>
                  {domain.handoffAllowed && domain.unassignedCount > 0 ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-9"
                      onClick={(event) =>
                        onHandoff("supporter", { kind: "unassigned" }, event.currentTarget)
                      }
                    >
                      {domainCopy.assignUnassigned}
                    </Button>
                  ) : null}
                  {domain.handoffAllowed && inactiveSource ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-9"
                      onClick={(event) =>
                        onHandoff("supporter", inactiveSource, event.currentTarget)
                      }
                    >
                      {domainCopy.handoffInactive(domain.inactiveAssignedCount)}
                    </Button>
                  ) : null}
                </>
              }
            />
          );
        }
        const domainCopy = copy.domains.sponsorship;
        const unassignedHref = coverageQueueHref("sponsorship", { owner: "unassigned" });
        return (
          <DomainFrame
            key="sponsorship"
            domainKey="sponsorship"
            title={domainCopy.label}
            description={domainCopy.description}
            owners={domain.owners}
            handoffAllowed={domain.handoffAllowed}
            allowOverdue={false}
            readOnly={domain.handoffAllowed ? undefined : domainCopy.readOnly}
            onHandoff={onHandoff}
            stats={
              <>
                <li className="rounded-full bg-[var(--color-surface-2)] px-2.5 py-1 text-[var(--color-panel)]">
                  {domainCopy.openCases(domain.totalOpenCount)}
                </li>
                <li>
                  <a
                    href={unassignedHref}
                    onClick={() => clearDashboardQueueSearch(unassignedHref)}
                    className="inline-flex min-h-9 items-center rounded-full bg-[var(--color-primary-highlight)] px-2.5 text-[var(--color-primary)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                  >
                    {domainCopy.unassigned(domain.unassignedCount)}
                  </a>
                </li>
                {domain.inactiveAssignedCount > 0 ? (
                  <li className="rounded-full bg-[var(--color-warning-highlight)] px-2.5 py-1 text-[var(--color-warning)]">
                    {domainCopy.needsReassignment(domain.inactiveAssignedCount)}
                  </li>
                ) : null}
              </>
            }
            footer={
              <>
                {domain.handoffAllowed && domain.unassignedCount > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-9"
                    onClick={(event) =>
                      onHandoff("sponsorship", { kind: "unassigned" }, event.currentTarget)
                    }
                  >
                    {domainCopy.assignUnassigned}
                  </Button>
                ) : null}
                {domain.handoffAllowed && inactiveSource ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-9"
                    onClick={(event) =>
                      onHandoff("sponsorship", inactiveSource, event.currentTarget)
                    }
                  >
                    {domainCopy.handoffInactive(domain.inactiveAssignedCount)}
                  </Button>
                ) : null}
              </>
            }
          />
        );
      })}
    </div>
  );
  if (isCoverageClear(coverage)) {
    return (
      <section aria-labelledby="team-coverage-heading">
        <details className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
          <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
            <h2
              id="team-coverage-heading"
              className="text-base font-semibold text-[var(--color-panel)]"
            >
              {copy.clearHeading}
            </h2>
            <span className="text-sm text-[var(--color-text-muted)]">{copy.clearDetail}</span>
          </summary>
          <div className="mt-3">{cards}</div>
        </details>
      </section>
    );
  }
  return (
    <section aria-labelledby="team-coverage-heading" className="space-y-3">
      <div>
        <h2 id="team-coverage-heading" className="text-xl font-semibold text-[var(--color-panel)]">
          {copy.heading}
        </h2>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">{copy.description}</p>
      </div>
      {cards}
    </section>
  );
}

type ActiveHandoff = {
  domain: CoverageDomainKind;
  source: HandoffSource;
  sourceLabel: string;
  ownerLabels: Record<string, string>;
  trigger: HTMLElement | null;
};

function ownerLabelMap(domain: CoverageDomain | undefined) {
  const labels: Record<string, string> = {};
  for (const owner of domain?.owners ?? []) {
    if (owner.email) labels[owner.ownerId] = owner.email;
  }
  return labels;
}

export function TeamCoverageSection({
  admin,
}: {
  admin: Pick<AdminIdentity, "authUserId" | "role" | "status">;
}) {
  const copy = useAdminCopy(teamCoverageCopy);
  const query = useQuery(teamCoverageQueryOptions(admin, { live: true }));
  const cache = useQueryClient();
  const [handoff, setHandoff] = useState<ActiveHandoff | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const coverage = query.data?.coverage;
  const activeDomain = handoff ? coverageDomain(coverage, handoff.domain) : undefined;
  const currentKey = handoff ? handoffKey(handoff.domain, handoff.source) : null;
  const nextGap = handoff ? nextCoverageGap(coverage, currentKey) : null;

  function sourceLabel(source: HandoffSource, domain: CoverageDomain | undefined) {
    if (source.kind === "unassigned") return copy.dialog.fromUnassigned;
    if (source.kind === "owner") {
      const email = domain?.owners.find((owner) => owner.ownerId === source.ownerId)?.email;
      return copy.dialog.fromOwner(email || copy.dialog.unknownOwner);
    }
    return copy.dialog.fromInactive(source.ownerIds.length);
  }

  function nextGapLabelFor(gap: CoverageGap) {
    if (gap.source.kind === "unassigned") return copy.dialog.fromUnassigned;
    if (gap.source.kind === "inactive") {
      return copy.dialog.fromInactive(gap.source.ownerIds.length);
    }
    const ownerId = gap.source.ownerId;
    const email = coverageDomain(coverage, gap.domain)?.owners.find(
      (owner) => owner.ownerId === ownerId,
    )?.email;
    return email || copy.dialog.unknownOwner;
  }

  if (!coverage && !query.isLoading && !query.isError) return null;
  if (query.isLoading && !coverage) {
    return (
      <section aria-labelledby="team-coverage-heading" className="space-y-2">
        <h2 id="team-coverage-heading" className="text-xl font-semibold text-[var(--color-panel)]">
          {copy.heading}
        </h2>
        <p role="status" className="text-sm text-[var(--color-text-muted)]">
          {copy.loading}
        </p>
      </section>
    );
  }
  if (query.isError && !coverage) {
    return (
      <section
        aria-labelledby="team-coverage-heading"
        className="space-y-2 rounded-lg border border-[var(--color-warning)] bg-[var(--color-warning-highlight)] p-4"
      >
        <h2 id="team-coverage-heading" className="text-xl font-semibold text-[var(--color-panel)]">
          {copy.heading}
        </h2>
        <p role="alert" className="text-sm text-[var(--color-warning)]">
          {copy.unavailable}
        </p>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {copy.retry}
        </Button>
      </section>
    );
  }
  if (!coverage || coverage.domains.length === 0) return null;

  function openHandoff(
    domain: CoverageDomainKind,
    source: HandoffSource,
    trigger: HTMLElement | null,
  ) {
    const domainData = coverageDomain(coverage, domain);
    triggerRef.current = trigger;
    setHandoff({
      domain,
      source,
      sourceLabel: sourceLabel(source, domainData),
      ownerLabels: ownerLabelMap(domainData),
      trigger,
    });
  }

  function closeHandoff() {
    const trigger = handoff?.trigger ?? triggerRef.current;
    setHandoff(null);
    window.requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus();
    });
  }

  function switchGap(gap: CoverageGap) {
    const domainData = coverageDomain(coverage, gap.domain);
    const source: HandoffSource = gap.source;
    setHandoff({
      domain: gap.domain,
      source,
      sourceLabel: sourceLabel(source, domainData),
      ownerLabels: ownerLabelMap(domainData),
      trigger: handoff?.trigger ?? triggerRef.current,
    });
  }

  function invalidateAfterHandoff() {
    for (const queryKey of [
      ["admin-team-coverage"],
      ["admin-task-overview"],
      ["adoption-cases"],
      ["crm-supporters"],
      ["sponsorship-pledges"],
      ["admin-operations"],
    ]) {
      void cache.invalidateQueries({ queryKey });
    }
  }

  return (
    <>
      {query.isError ? (
        <LoadFailure
          error={query.error}
          onRetry={() => void query.refetch()}
          title={copy.unavailable}
          retrying={query.isFetching}
        />
      ) : null}
      <TeamCoverageView coverage={coverage} onHandoff={openHandoff} />
      {handoff && activeDomain ? (
        <TeamHandoffDialog
          key={handoffKey(handoff.domain, handoff.source)}
          actorId={admin.authUserId}
          domain={handoff.domain}
          source={handoff.source}
          sourceLabel={handoff.sourceLabel}
          ownerLabels={handoff.ownerLabels}
          nextGapLabel={nextGap ? nextGapLabelFor(nextGap) : null}
          onSwitchGap={nextGap ? () => switchGap(nextGap) : undefined}
          onClose={closeHandoff}
          onApplied={invalidateAfterHandoff}
        />
      ) : null}
    </>
  );
}
