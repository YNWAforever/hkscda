import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchAdminJson } from "../../../lib/admin/http";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import type { ReviewQueueRow } from "../../../lib/contentReview/service";
import { useAdminLanguage } from "../adminI18n";
import { SavedFilterControls } from "../SavedFilterControls";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminDateTime } from "../i18n/format";
import { LoadFailure } from "../LoadFailure";
import { TablePager } from "../TablePager";
import { timingReviewTargets, type ContentListSearch } from "./contentListSearch";
import { timingReviewCopy } from "./timingReviewCopy";

export function ContentTimingQueue({
  quality,
  search,
}: {
  quality: "expired" | "scheduled";
  search: ContentListSearch;
}) {
  const copy = useAdminCopy(timingReviewCopy);
  const { language } = useAdminLanguage();
  const navigate = useNavigate();
  const identity = useQuery(adminIdentityQueryOptions());
  const focusResults = useLocation({
    select: (location) => location.hash === "content-timing-results",
  });
  const heading = useRef<HTMLHeadingElement>(null);
  const page = search.qualityPage ?? 1;
  const query = useQuery({
    queryKey: ["editorial-review", "content", quality, page],
    queryFn: ({ signal }) =>
      fetchAdminJson<{ items: ReviewQueueRow[]; total: number }>(
        `/api/admin/content-review?kind=content&quality=${quality}&page=${page}`,
        { signal },
      ),
  });
  const tabSearch = { ...search, qualityPage: undefined };
  useEffect(() => {
    if (!focusResults || query.isFetching) return;
    const next =
      heading.current?.parentElement?.querySelector<HTMLAnchorElement>("[data-timing-review]");
    (next ?? heading.current)?.focus();
  }, [focusResults, query.isFetching]);

  return (
    <section className="space-y-4 p-4 sm:p-6">
      <Link
        to="/admin/content"
        search={{ ...tabSearch, quality: undefined }}
        className="inline-flex min-h-11 items-center underline"
      >
        {copy.allContent}
      </Link>
      <h1 id="content-timing-results" ref={heading} tabIndex={-1} className="text-2xl font-bold">
        {copy.title}
      </h1>
      <nav aria-label={copy.title} className="flex flex-wrap gap-2">
        {(["expired", "scheduled"] as const).map((tab) => (
          <Link
            key={tab}
            to="/admin/content"
            search={{ ...tabSearch, quality: tab }}
            aria-current={tab === quality ? "page" : undefined}
            className="inline-flex min-h-11 items-center rounded border border-[var(--color-border)] px-3 aria-[current=page]:bg-[var(--color-primary)] aria-[current=page]:text-[var(--color-primary-foreground)]"
          >
            {copy[tab]}
          </Link>
        ))}
      </nav>
      <SavedFilterControls
        screen="content-review"
        actorId={identity?.data?.admin?.authUserId}
        buildPreset={() => {
          const params = new URLSearchParams();
          params.set("review_kind", "content");
          params.set("review_quality", quality);
          return params.toString();
        }}
        onRestore={(preset) => {
          const next = new URLSearchParams(preset).get("review_quality");
          const nextQuality =
            next === "all" || next === "demo" || next === "expired" || next === "missing_source"
              ? next
              : "all";
          void navigate({
            to: "/admin/content",
            search: {
              ...tabSearch,
              quality: undefined,
              review_kind: "content",
              review_quality: nextQuality,
            },
          });
        }}
      />
      {query.isPending && <p role="status">{copy.loading}</p>}
      {query.error && <LoadFailure error={query.error} onRetry={() => void query.refetch()} />}
      {query.data?.items.length === 0 && <p>{copy.empty}</p>}
      <ul className="space-y-3">
        {query.data?.items.map((row) => (
          <li
            key={row.entity_id}
            className="space-y-2 rounded-lg border border-[var(--color-border)] p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">{row.title}</h2>
              <span className="rounded bg-[var(--color-surface-2)] px-2 py-1 text-sm font-medium">
                {row.content_class === "demo"
                  ? copy.hidden
                  : row.publication_state === "draft"
                    ? copy.draft
                    : quality === "scheduled"
                      ? copy.willGoLive
                      : copy.published}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 text-sm text-[var(--color-text-muted)]">
              {row.effective_from && (
                <span>{copy.starts(formatAdminDateTime(row.effective_from, language))}</span>
              )}
              {row.effective_until && (
                <span>{copy.ends(formatAdminDateTime(row.effective_until, language))}</span>
              )}
            </div>
            {quality === "scheduled" && row.publication_state === "draft" && (
              <p className="text-sm">{copy.draftNote}</p>
            )}
            <Link
              to="/admin/content/$id"
              data-timing-review
              params={{ id: row.entity_id }}
              search={search}
              hash={timingReviewTargets.preview}
              aria-label={`${copy.review} · ${row.title}`}
              className="inline-flex min-h-11 items-center rounded border border-[var(--color-primary)] px-3 text-sm font-semibold"
            >
              {copy.review}
            </Link>
          </li>
        ))}
      </ul>
      {query.data && (query.data.total > 25 || page > 1) && (
        <TablePager
          page={page}
          pageSize={25}
          total={query.data.total}
          label={copy.title}
          onPageChange={(next) =>
            void navigate({ to: "/admin/content", search: { ...search, qualityPage: next } })
          }
        />
      )}
    </section>
  );
}
