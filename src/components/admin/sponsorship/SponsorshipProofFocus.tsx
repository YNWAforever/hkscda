import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  clearBacklogSkips,
  readBacklogSkipped,
  rememberBacklogProgress,
} from "../../../lib/operations/backlogProgress";
import { pledgeReference } from "../../../lib/sponsorship/statusSummary";
import type { PledgeSummary } from "../../../lib/sponsorshipAdmin/types";
import { fetchCoordinatorJson } from "../adoptions/api";
import { useAdminPageCopy } from "../adminPageCopy";
import { Button } from "../../ui/button";
import { StatusPill } from "../StatusBadge";
import { LoadFailure } from "../LoadFailure";
import { TablePager } from "../TablePager";
import { backlogCopy } from "../content/backlogCopy";
import { useAdminCopy } from "../i18n/copy";
import { sponsorshipFormatCopy } from "./formatCopy";
import { pledgeStatusTone } from "./pledgeReviewLogic";
import { PledgeDetailDrawer } from "./PledgeDetailDrawer";

type PledgeListResponse = {
  pledges: PledgeSummary[];
  total: number;
};

const PAGE_SIZE = 25;

export function SponsorshipProofFocus() {
  const focusCopy = useAdminCopy(backlogCopy).sponsorProof;
  const format = useAdminCopy(sponsorshipFormatCopy);
  const { pageCopy } = useAdminPageCopy();
  const pledgeCopy = pageCopy.pledgeReview;
  const identity = useQuery(adminIdentityQueryOptions());
  const role = identity.data?.admin.role;
  const actorId = identity.data?.admin.authUserId ?? "";
  const canReview = role === "admin" || role === "treasurer";
  const [skipped, setSkipped] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [selectedPledgeId, setSelectedPledgeId] = useState<string | null>(null);
  const reviewTrigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setSkipped(actorId ? readBacklogSkipped("sponsorship-proof", actorId) : []);
  }, [actorId]);

  const query = useQuery({
    queryKey: ["sponsorship-proof-focus", page, actorId],
    enabled: canReview && Boolean(actorId),
    queryFn: ({ signal }) =>
      fetchCoordinatorJson<PledgeListResponse>(
        `/api/admin/sponsorships/pledges?proof=pending&page=${page}&pageSize=${PAGE_SIZE}`,
        { signal },
      ),
  });
  const pledges = query.data?.pledges ?? [];
  const total = query.data?.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  useEffect(() => {
    if (query.data && !query.isFetching && !query.isError && page > lastPage) setPage(lastPage);
  }, [lastPage, page, query.data, query.isError, query.isFetching]);
  const item = pledges.find((pledge) => !skipped.includes(pledge.id)) ?? null;
  const skippedOnPage =
    pledges.length > 0 && pledges.every((pledge) => skipped.includes(pledge.id));
  const remaining = Math.max(item ? 1 : 0, total - skipped.length);

  function skipCurrent() {
    if (!item) return;
    const next = [...skipped, item.id].slice(-100);
    setSkipped(next);
    rememberBacklogProgress("sponsorship-proof", { actorId, skipped: next });
  }

  function restart() {
    setSkipped([]);
    clearBacklogSkips("sponsorship-proof", { actorId });
  }

  if (identity.isLoading) return <p role="status">{focusCopy.loading}</p>;
  if (identity.error) {
    return <LoadFailure error={identity.error} onRetry={() => void identity.refetch()} />;
  }
  if (!canReview) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <a href="/admin/tasks" className="inline-flex min-h-11 items-center underline">
          {focusCopy.dashboard}
        </a>
        <h2 className="text-2xl font-bold">{focusCopy.title}</h2>
        <p role="alert">{focusCopy.roleUnavailable}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
      <a href="/admin/tasks" className="inline-flex min-h-11 items-center underline">
        {focusCopy.dashboard}
      </a>
      <h2 className="text-2xl font-bold">{focusCopy.title}</h2>
      <p>{focusCopy.intro}</p>
      {query.isPending && <p role="status">{focusCopy.loading}</p>}
      {query.error && <LoadFailure error={query.error} onRetry={() => void query.refetch()} />}
      {query.data && !item && (
        <div className="space-y-3">
          <p role="status">{skippedOnPage ? focusCopy.pageSkipped : focusCopy.empty}</p>
          {skipped.length > 0 && (
            <Button type="button" variant="outline" onClick={restart}>
              {focusCopy.restart}
            </Button>
          )}
        </div>
      )}
      {item && (
        <article className="space-y-4 rounded-lg border border-[var(--color-border)] p-4">
          <p role="status" className="text-sm text-[var(--color-text-muted)]">
            {focusCopy.remaining(remaining)}
          </p>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="text-xl font-semibold">{item.supporterName}</h3>
            <StatusPill tone={pledgeStatusTone(item.status)}>
              {pledgeCopy.statuses[item.status]}
            </StatusPill>
          </div>
          <p className="font-mono text-xs">{pledgeReference(item.id)}</p>
          <p className="text-sm">
            {format.monthly(item.amountCents)} · {format.date(item.createdAt)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={(event) => {
                reviewTrigger.current = event.currentTarget;
                setSelectedPledgeId(item.id);
              }}
            >
              {focusCopy.review}
            </Button>
            <Button type="button" variant="outline" onClick={skipCurrent}>
              {focusCopy.skip}
            </Button>
            {skipped.length > 0 && (
              <Button type="button" variant="outline" onClick={restart}>
                {focusCopy.restart}
              </Button>
            )}
          </div>
        </article>
      )}
      {query.data && (total > PAGE_SIZE || page > 1) && (
        <TablePager
          page={page}
          pageSize={PAGE_SIZE}
          total={total}
          label={focusCopy.title}
          onPageChange={setPage}
          busy={query.isFetching}
        />
      )}
      <a
        href="/admin/sponsorships?proof=pending"
        className="inline-flex min-h-11 items-center underline"
      >
        {focusCopy.openAll}
      </a>
      {selectedPledgeId && (
        <PledgeDetailDrawer
          pledgeId={selectedPledgeId}
          onClose={() => {
            setSelectedPledgeId(null);
            requestAnimationFrame(() => reviewTrigger.current?.focus());
          }}
          onChanged={() => {
            void query.refetch();
          }}
        />
      )}
    </div>
  );
}
