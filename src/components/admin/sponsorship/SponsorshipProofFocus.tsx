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
import { FOCUS_CURRENT_ITEM_ID, FocusCompletion } from "../FocusCompletion";
import { FocusShell, FocusStateMessage } from "../FocusShell";
import { LoadFailure } from "../LoadFailure";
import { TablePager } from "../TablePager";
import { backlogCopy } from "../content/backlogCopy";
import { useAdminCopy } from "../i18n/copy";
import { sponsorshipFormatCopy } from "./formatCopy";
import { pledgeStatusTone } from "./pledgeReviewLogic";
import { PledgeDetailDrawer } from "./PledgeDetailDrawer";
import { currentFocusQueueLinks } from "../../../lib/operations/focusQueue";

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
  const [completion, setCompletion] = useState<{
    message: string;
    completedId: string;
    viewHref?: string;
  } | null>(null);
  const reviewTrigger = useRef<HTMLElement | null>(null);
  const queueLinks = currentFocusQueueLinks({
    pathname: "/admin/sponsorships",
    search: "?proof=pending&backlog=proof",
  });

  useEffect(() => {
    if (!actorId) {
      setSkipped([]);
      setCompletion(null);
      return;
    }
    const stored = readBacklogSkipped("sponsorship-proof", actorId);
    setSkipped(stored);
    rememberBacklogProgress("sponsorship-proof", { actorId, skipped: stored });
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
    setCompletion(null);
    const next = [...skipped, item.id].slice(-100);
    setSkipped(next);
    rememberBacklogProgress("sponsorship-proof", { actorId, skipped: next });
  }

  function restart() {
    setCompletion(null);
    setSkipped([]);
    clearBacklogSkips("sponsorship-proof", { actorId });
  }

  const hasNextItem = Boolean(completion && item && item.id !== completion.completedId);

  if (identity.isLoading) return <p role="status">{focusCopy.loading}</p>;
  if (identity.error) {
    return <LoadFailure error={identity.error} onRetry={() => void identity.refetch()} />;
  }
  if (!canReview) {
    return (
      <FocusShell backLabel={focusCopy.dashboard} title={focusCopy.title}>
        <FocusStateMessage kind="unavailable">{focusCopy.roleUnavailable}</FocusStateMessage>
      </FocusShell>
    );
  }

  return (
    <FocusShell
      backLabel={focusCopy.dashboard}
      title={focusCopy.title}
      intro={focusCopy.intro}
      remainingLabel={item ? focusCopy.remaining(remaining) : undefined}
      skippedCount={skipped.length}
      restartLabel={focusCopy.restart}
      onRestart={restart}
      footerHref="/admin/sponsorships?proof=pending"
      footerLabel={focusCopy.openAll}
    >
      {query.isPending && <p role="status">{focusCopy.loading}</p>}
      {query.error && <LoadFailure error={query.error} onRetry={() => void query.refetch()} />}
      {query.data && !item && (
        <FocusStateMessage kind={skippedOnPage ? "skipped" : "empty"}>
          {skippedOnPage ? focusCopy.pageSkipped : focusCopy.empty}
        </FocusStateMessage>
      )}
      {completion && (
        <FocusCompletion
          message={completion.message}
          focusKey={completion.completedId}
          nextTargetId={FOCUS_CURRENT_ITEM_ID}
          onNext={hasNextItem ? () => undefined : undefined}
          backHref={queueLinks.filteredHref}
          viewHref={completion.viewHref}
        />
      )}
      {item && (
        <article
          id={hasNextItem ? FOCUS_CURRENT_ITEM_ID : undefined}
          tabIndex={hasNextItem ? -1 : undefined}
          className="space-y-4 rounded-lg border border-[var(--color-border)] p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
        >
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
          onProofDecision={(decision) => {
            const completedId = selectedPledgeId;
            setCompletion({
              message: decision === "approved" ? focusCopy.approved : focusCopy.rejected,
              completedId: completedId ?? "",
            });
            setSelectedPledgeId(null);
            void query.refetch();
          }}
        />
      )}
    </FocusShell>
  );
}
