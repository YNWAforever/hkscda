import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { fetchAdminJson } from "../../../lib/admin/http";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  clearBacklogSkips,
  readBacklogSkipped,
  rememberBacklogProgress,
} from "../../../lib/operations/backlogProgress";
import type { ContentSummary } from "../../../lib/content/types";
import { Button } from "../../ui/button";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminDateTime } from "../i18n/format";
import { LoadFailure } from "../LoadFailure";
import { TablePager } from "../TablePager";
import { backlogCopy } from "./backlogCopy";
import { formatContentTypeLabel } from "./contentAdminLogic";
import { contentCommonCopy } from "./contentCommonCopy";

const PAGE_SIZE = 25;

export function ContentDraftBacklog() {
  const copy = useAdminCopy(backlogCopy).drafts;
  const common = useAdminCopy(contentCommonCopy);
  const { language } = useAdminLanguage();
  const navigate = useNavigate();
  const identity = useQuery(adminIdentityQueryOptions());
  const actorId = identity.data?.admin.authUserId ?? "";
  const [skipped, setSkipped] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  useEffect(() => {
    setSkipped(actorId ? readBacklogSkipped("content-drafts", actorId) : []);
  }, [actorId]);
  const query = useQuery({
    queryKey: ["admin-content", "draft-backlog", page],
    queryFn: ({ signal }) =>
      fetchAdminJson<{ items: ContentSummary[]; total: number }>(
        `/api/admin/content?status=draft&page=${page}&pageSize=${PAGE_SIZE}`,
        { signal },
      ),
  });
  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  useEffect(() => {
    if (query.data && !query.isFetching && !query.isError && page > lastPage) setPage(lastPage);
  }, [lastPage, page, query.data, query.isError, query.isFetching]);
  const item = items.find((row) => !skipped.includes(row.id)) ?? null;
  const skippedOnPage = items.length > 0 && items.every((row) => skipped.includes(row.id));
  const remaining = Math.max(item ? 1 : 0, total - skipped.length);

  function skipCurrent() {
    if (!item) return;
    const next = [...skipped, item.id].slice(-100);
    setSkipped(next);
    rememberBacklogProgress("content-drafts", { actorId, skipped: next });
  }

  function restart() {
    setSkipped([]);
    clearBacklogSkips("content-drafts", { actorId });
  }

  return (
    <section className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
      <Link to="/admin/tasks" className="inline-flex min-h-11 items-center underline">
        {copy.dashboard}
      </Link>
      <h1 tabIndex={-1} className="text-2xl font-bold">
        {copy.title}
      </h1>
      <p>{copy.intro}</p>
      {query.isPending && <p role="status">{copy.loading}</p>}
      {query.error && <LoadFailure error={query.error} onRetry={() => void query.refetch()} />}
      {query.data && !item && (
        <div className="space-y-3">
          <p role="status">{skippedOnPage ? copy.pageSkipped : copy.empty}</p>
          {skipped.length > 0 && (
            <Button type="button" variant="outline" onClick={restart}>
              {copy.restart}
            </Button>
          )}
        </div>
      )}
      {item && (
        <article className="space-y-4 rounded-lg border border-[var(--color-border)] p-4">
          <p role="status">{copy.remaining(remaining)}</p>
          <h2 className="text-xl font-semibold">{item.title}</h2>
          <p className="text-sm text-[var(--color-text-muted)]">
            {formatContentTypeLabel(item.type, language)} · {common.statuses[item.status]} ·{" "}
            {copy.updated(formatAdminDateTime(item.updatedAt, language))}
          </p>
          <p className="text-sm">{item.summary || item.subtitle || item.slug}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => {
                rememberBacklogProgress("content-drafts", { actorId, skipped });
                void navigate({
                  to: "/admin/content/$id",
                  params: { id: item.id },
                  search: { status: "draft", backlog: "draft" },
                  hash: "content-panel-basic",
                });
              }}
            >
              {copy.review}
            </Button>
            <Button type="button" variant="outline" onClick={skipCurrent}>
              {copy.skip}
            </Button>
            {skipped.length > 0 && (
              <Button type="button" variant="outline" onClick={restart}>
                {copy.restart}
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
          label={copy.title}
          onPageChange={setPage}
          busy={query.isFetching}
        />
      )}
      <Link
        to="/admin/content"
        search={{ status: "draft" }}
        className="inline-flex min-h-11 items-center underline"
      >
        {copy.openAll}
      </Link>
    </section>
  );
}
