import type {
  CoverageDomain,
  CoverageDomainKind,
  CoverageOwner,
  TeamCoverage,
} from "../../../lib/operations/teamCoverage.server";

export type HandoffSource =
  | { kind: "unassigned" }
  | { kind: "owner"; ownerId: string }
  | { kind: "inactive"; ownerIds: string[] };

export type CoverageGap = {
  key: string;
  domain: CoverageDomainKind;
  source: HandoffSource;
};

export function coverageQueueHref(
  domain: CoverageDomainKind,
  options: { owner?: "unassigned" | { userId: string }; overdue?: boolean } = {},
) {
  const params = new URLSearchParams();
  if (domain === "sponsorship") params.set("status", "needs_followup");
  if (options.owner === "unassigned") params.set("owner", "unassigned");
  else if (options.owner) {
    params.set("owner", "user");
    params.set("ownerUser", options.owner.userId);
  }
  if (domain === "adoption") {
    if (options.overdue) params.set("overdue", "true");
    const query = params.toString();
    return query ? `/admin/applications?${query}` : "/admin/applications";
  }
  if (domain === "supporter") {
    const query = params.toString();
    return query ? `/admin/supporters?${query}` : "/admin/supporters";
  }
  return `/admin/sponsorships?${params.toString()}`;
}

export function ownerNeedsReassignment(owner: CoverageOwner) {
  return owner.accountState !== "active" && owner.count > 0;
}

export function inactiveOwners(domain: CoverageDomain) {
  return domain.owners.filter(ownerNeedsReassignment);
}

export function inactiveHandoffSource(domain: CoverageDomain): HandoffSource | null {
  const ownerIds = inactiveOwners(domain).map((owner) => owner.ownerId);
  return ownerIds.length > 0 ? { kind: "inactive", ownerIds } : null;
}

/**
 * Handoff gaps a manager can start from, in priority order: records left with a disabled
 * or removed account first, then unassigned work. Only domains whose role can hand off.
 */
export function collectHandoffGaps(coverage: TeamCoverage): CoverageGap[] {
  const gaps: CoverageGap[] = [];
  for (const domain of coverage.domains) {
    if (!domain.handoffAllowed) continue;
    for (const owner of inactiveOwners(domain)) {
      gaps.push({
        key: `${domain.domain}:owner:${owner.ownerId}`,
        domain: domain.domain,
        source: { kind: "owner", ownerId: owner.ownerId },
      });
    }
    if (domain.unassignedCount > 0) {
      gaps.push({
        key: `${domain.domain}:unassigned`,
        domain: domain.domain,
        source: { kind: "unassigned" },
      });
    }
  }
  return gaps;
}

export function nextCoverageGap(
  coverage: TeamCoverage | undefined,
  currentKey: string | null,
): CoverageGap | null {
  if (!coverage) return null;
  return collectHandoffGaps(coverage).find((gap) => gap.key !== currentKey) ?? null;
}

export function coverageDomain(
  coverage: TeamCoverage | undefined,
  domain: CoverageDomainKind,
): CoverageDomain | undefined {
  return coverage?.domains.find((entry) => entry.domain === domain);
}

/**
 * Whether a domain needs management attention. Unassigned supporter records are informational
 * assignment distribution, not urgent workload, so they do not expand the Today page on their own.
 */
export function coverageDomainHasGap(domain: CoverageDomain) {
  if (domain.inactiveAssignedCount > 0) return true;
  if (domain.domain === "adoption") {
    return domain.unassignedCount > 0 || domain.overdueCount > 0;
  }
  if (domain.domain === "sponsorship") return domain.unassignedCount > 0;
  return false;
}

export function isCoverageClear(coverage: TeamCoverage) {
  return (
    coverage.domains.length > 0 && coverage.domains.every((domain) => !coverageDomainHasGap(domain))
  );
}

export function coverageOwnerLabel(
  owners: readonly CoverageOwner[],
  ownerId: string,
  fallback: string,
) {
  const owner = owners.find((entry) => entry.ownerId === ownerId);
  return owner?.email || fallback;
}
