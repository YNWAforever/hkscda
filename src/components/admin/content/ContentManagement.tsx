import { ContentReviewQueue } from "./ContentReview";
import { useCallback, useMemo, useState, type ReactNode, type InputHTMLAttributes } from "react";
import { Edit3, Filter, RefreshCw, Search } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
  ContentStatus,
  ContentSummary,
  ContentType,
  NotificationDraftStatus,
} from "../../../lib/content/types";
import { fetchAdminJson } from "../../../lib/admin/http";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import { adminErrorMessage } from "../../../lib/admin/session";
import {
  parseListPage,
  useListQueryState,
  type ListRouteState,
} from "../../../lib/admin/useListQueryState";
import { useAdminLanguage } from "../adminI18n";
import { ActiveFilterChips, type ActiveFilterChip } from "../ActiveFilterChips";
import { ContentBulkTable } from "./ContentBulkTable";
import { type DataTableColumn } from "../DataTable";
import { useAdminCopy } from "../i18n/copy";
import { STAT_UNAVAILABLE, StatFigure } from "../LoadFailure";
import { TablePager } from "../TablePager";
import { StatusPill, type StatusTone } from "../StatusBadge";
import { SavedFilterControls } from "../SavedFilterControls";
import {
  buildContentSearchParams,
  contentStatusTone,
  formatContentTypeLabel,
  type ContentSummaryTotals,
} from "./contentAdminLogic";
import { contentCommonCopy } from "./contentCommonCopy";
import { managementCopy } from "./managementCopy";
import { timingReviewCopy } from "./timingReviewCopy";

export type ContentListResponse = {
  content: ContentSummary[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    pageCount: number;
  };
};

type AdminContentListApiResponse = {
  items: ContentSummary[];
  total: number;
  summary?: ContentSummaryTotals;
};

type ContentManagementProps = {
  initialData?: ContentListResponse;
};

const contentTypeOptions: Array<ContentType | "all"> = [
  "all",
  "rescue_story",
  "event",
  "charity_market",
  "report",
];
const contentStatusOptions: Array<ContentStatus | "all"> = [
  "all",
  "draft",
  "published",
  "archived",
];

const toneMap: Record<ReturnType<typeof contentStatusTone>, StatusTone> = {
  success: "success",
  warning: "warning",
  muted: "neutral",
};

type ContentFilters = {
  type: ContentType | "all";
  status: ContentStatus | "all";
  rescueRegion: string;
  publishedFrom: string;
  publishedTo: string;
  mapVisibility: "all" | "on" | "off";
  hasUpdate: "all" | "yes" | "no";
  draftState: "all" | NotificationDraftStatus;
};
const DEFAULT_FILTERS: ContentFilters = {
  type: "all",
  status: "all",
  rescueRegion: "",
  publishedFrom: "",
  publishedTo: "",
  mapVisibility: "all",
  hasUpdate: "all",
  draftState: "all",
};
const CONTENT_ROUTE: ListRouteState<ContentFilters> = {
  key: "admin-content",
  read(params, defaults) {
    const type = params.get("type");
    const status = params.get("status");
    const map = params.get("map");
    const update = params.get("hasUpdate");
    const draft = params.get("draftState");
    const date = (value: string | null) =>
      value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
    return {
      filters: {
        ...defaults,
        type: contentTypeOptions.includes(type as ContentType) ? (type as ContentType) : "all",
        status: contentStatusOptions.includes(status as ContentStatus)
          ? (status as ContentStatus)
          : "all",
        publishedFrom: date(params.get("publishedFrom")),
        publishedTo: date(params.get("publishedTo")),
        mapVisibility: map === "on" || map === "off" ? map : "all",
        hasUpdate: update === "yes" || update === "no" ? update : "all",
        draftState:
          draft === "draft" ||
          draft === "copied" ||
          draft === "sent_manually" ||
          draft === "dismissed"
            ? draft
            : "all",
      },
      page: parseListPage(params.get("page")),
    };
  },
  write(params, filters, page) {
    for (const [key, value] of [
      ["type", filters.type],
      ["status", filters.status],
      ["publishedFrom", filters.publishedFrom],
      ["publishedTo", filters.publishedTo],
      ["map", filters.mapVisibility],
      ["hasUpdate", filters.hasUpdate],
      ["draftState", filters.draftState],
    ] as const) {
      if (!value || value === "all") params.delete(key);
      else params.set(key, value);
    }
    if (page === 1) params.delete("page");
    else params.set("page", String(page));
    params.delete("rescueRegion");
  },
};

export type ContentListSearch = Partial<
  Record<
    | "type"
    | "status"
    | "publishedFrom"
    | "publishedTo"
    | "map"
    | "hasUpdate"
    | "draftState"
    | "quality",
    string
  >
> & { page?: number; qualityPage?: number; backlog?: "content" | "draft" };

function contentListSearch(
  filters: ContentFilters,
  page: number,
  quality?: string | null,
  qualityPage = 1,
  backlog?: string | null,
): ContentListSearch {
  const params = new URLSearchParams();
  CONTENT_ROUTE.write(params, filters, 1);
  const search: ContentListSearch = Object.fromEntries(params);
  // The router JSON-quotes numeric strings. Keep pages numeric so the list can read its URL.
  if (page > 1) search.page = page;
  if (quality === "demo" || quality === "expired" || quality === "missing_source") {
    search.quality = quality;
    if (qualityPage > 1) search.qualityPage = qualityPage;
  }
  if (filters.status === "draft" && backlog === "draft") search.backlog = "draft";
  return search;
}

export function parseContentListSearch(search: Record<string, unknown>): ContentListSearch {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (
      typeof value === "string" ||
      ((key === "page" || key === "qualityPage") && typeof value === "number")
    )
      params.set(key, String(value));
  }
  const { filters, page } = CONTENT_ROUTE.read(params, DEFAULT_FILTERS);
  return contentListSearch(
    filters,
    page,
    params.get("quality"),
    parseListPage(params.get("qualityPage")),
    params.get("backlog"),
  );
}

export function ContentManagement({ initialData }: ContentManagementProps) {
  if (initialData) {
    // A fixed list handed in as a prop has nothing to load, so it can never fail or refresh.
    return <ContentManagementView data={initialData} loading={false} onRefresh={() => {}} />;
  }

  return <ContentManagementRuntime />;
}

function ContentManagementRuntime() {
  const params = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  const qualityParam = params.get("quality");
  const initialQualityPage = parseListPage(params.get("qualityPage"));
  const initialQuality =
    qualityParam === "demo" || qualityParam === "expired" || qualityParam === "missing_source"
      ? qualityParam
      : "all";
  const { language } = useAdminLanguage();
  const queryClient = useQueryClient();
  const identity = useQuery(adminIdentityQueryOptions());
  const savedFilterActorId = identity.data?.admin.authUserId;
  const listState = useListQueryState({
    key: "admin-content",
    initialFilters: DEFAULT_FILTERS,
    routeState: CONTENT_ROUTE,
  });
  const { query, page, setPage, filters, changeFilter } = listState;
  const returnSearch = useMemo(
    () => contentListSearch(filters, page, initialQuality, initialQualityPage),
    [filters, page, initialQuality, initialQualityPage],
  );
  const {
    type,
    status,
    rescueRegion,
    publishedFrom,
    publishedTo,
    mapVisibility,
    hasUpdate,
    draftState,
  } = filters;
  const search = useMemo(
    () =>
      buildContentSearchParams({
        q: query,
        type,
        status,
        rescueRegion,
        publishedFrom,
        publishedTo,
        mapVisibility,
        hasUpdate,
        draftState,
        page,
      }).toString(),
    [
      query,
      rescueRegion,
      status,
      type,
      publishedFrom,
      publishedTo,
      mapVisibility,
      hasUpdate,
      draftState,
      page,
    ],
  );

  const contentQuery = useQuery({
    queryKey: ["admin-content", search],
    queryFn: async ({ signal }) => {
      const response = await fetchAdminJson<AdminContentListApiResponse>(
        `/api/admin/content?${search}${search ? "&" : ""}includeSummary=1`,
        { signal },
      );
      return { ...normalizeListResponse(response, search), summary: response.summary };
    },
    enabled: listState.hydrated,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  return (
    <ContentManagementView
      review={
        initialQuality !== "all" && (
          <ContentReviewQueue
            key={`${initialQuality}-${initialQualityPage}`}
            initialQuality={initialQuality}
            initialPage={initialQualityPage}
            returnSearch={returnSearch}
          />
        )
      }
      listKey={search}
      returnSearch={returnSearch}
      onSaved={() => {
        for (const key of [
          "admin-content",
          "admin-content-detail",
          "admin-content-revisions",
          "editorial-review",
        ])
          void queryClient.invalidateQueries({ queryKey: [key] });
      }}
      data={contentQuery.data}
      loading={contentQuery.isLoading || !listState.hydrated}
      summary={contentQuery.data?.summary}
      // A filter change keeps the previous page's rows on screen, but a total from the
      // previous filters (or the previous page's row count) must not be shown as this list's
      // total. While the list query is settling for the new filters the cards show loading.
      summaryLoading={
        contentQuery.isLoading || contentQuery.isPlaceholderData || !listState.hydrated
      }
      summaryFailed={Boolean(contentQuery.error)}
      query={listState.draftQuery}
      queryInput={listState.queryInput}
      type={type}
      status={status}
      rescueRegion={rescueRegion}
      publishedFrom={publishedFrom}
      publishedTo={publishedTo}
      mapVisibility={mapVisibility}
      hasUpdate={hasUpdate}
      draftState={draftState}
      // admin-load-failure-ok: the view passes this to its DataTable, which shows a LoadFailure with onRefresh as the retry
      error={adminErrorMessage(contentQuery.error, language)}
      onClearFilters={() => {
        listState.clearQuery();
        changeFilter(DEFAULT_FILTERS);
      }}
      onClearQuery={listState.clearQuery}
      onTypeChange={(value) => changeFilter({ type: value })}
      onStatusChange={(value) => changeFilter({ status: value })}
      onRescueRegionChange={(value) => changeFilter({ rescueRegion: value })}
      onPublishedFromChange={(value) => changeFilter({ publishedFrom: value })}
      onPublishedToChange={(value) => changeFilter({ publishedTo: value })}
      onMapVisibilityChange={(value) => changeFilter({ mapVisibility: value })}
      onHasUpdateChange={(value) => changeFilter({ hasUpdate: value })}
      onDraftStateChange={(value) => changeFilter({ draftState: value })}
      onPageChange={setPage}
      fetching={contentQuery.isFetching || listState.isDebouncing}
      onRefresh={() => void queryClient.invalidateQueries({ queryKey: ["admin-content"] })}
      savedFilterActorId={savedFilterActorId}
      buildSavedFilter={() => {
        const params = new URLSearchParams();
        CONTENT_ROUTE.write(params, filters, 1);
        return params.toString();
      }}
      onRestoreSavedFilters={(preset) => {
        const restored = CONTENT_ROUTE.read(new URLSearchParams(preset), DEFAULT_FILTERS);
        listState.clearQuery();
        changeFilter(restored.filters);
        setPage(1);
      }}
    />
  );
}

type ContentManagementViewProps = {
  review?: ReactNode;
  listKey?: string;
  returnSearch?: ContentListSearch;
  onSaved?: () => void;
  data?: ContentListResponse;
  loading: boolean;
  /** Filtered totals for the published/drafts/rescue-story cards (CMS-04). */
  summary?: ContentSummaryTotals;
  summaryLoading?: boolean;
  summaryFailed?: boolean;
  query?: string;
  queryInput?: InputHTMLAttributes<HTMLInputElement>;
  type?: ContentType | "all";
  status?: ContentStatus | "all";
  rescueRegion?: string;
  publishedFrom?: string;
  publishedTo?: string;
  mapVisibility?: "all" | "on" | "off";
  hasUpdate?: "all" | "yes" | "no";
  draftState?: "all" | NotificationDraftStatus;
  error?: string | null;
  onClearFilters?: () => void;
  onClearQuery?: () => void;
  onQueryChange?: (value: string) => void;
  onTypeChange?: (value: ContentType | "all") => void;
  onStatusChange?: (value: ContentStatus | "all") => void;
  onRescueRegionChange?: (value: string) => void;
  onPublishedFromChange?: (value: string) => void;
  onPublishedToChange?: (value: string) => void;
  onMapVisibilityChange?: (value: "all" | "on" | "off") => void;
  onHasUpdateChange?: (value: "all" | "yes" | "no") => void;
  onDraftStateChange?: (value: "all" | NotificationDraftStatus) => void;
  onPageChange?: (page: number) => void;
  fetching?: boolean;
  onRefresh: () => void;
  savedFilterActorId?: string;
  buildSavedFilter?: () => string;
  onRestoreSavedFilters?: (preset: string) => void;
};

function ContentManagementView({
  review,
  listKey,
  returnSearch,
  onSaved,
  data,
  loading,
  summary,
  summaryLoading = false,
  summaryFailed = false,
  query = "",
  queryInput,
  type = "all",
  status = "all",
  rescueRegion = "",
  publishedFrom = "",
  publishedTo = "",
  mapVisibility = "all",
  hasUpdate = "all",
  draftState = "all",
  error,
  onClearFilters,
  onClearQuery,
  onQueryChange,
  onTypeChange,
  onStatusChange,
  onRescueRegionChange,
  onPublishedFromChange,
  onPublishedToChange,
  onMapVisibilityChange,
  onHasUpdateChange,
  onDraftStateChange,
  onPageChange,
  fetching,
  onRefresh,
  savedFilterActorId,
  buildSavedFilter,
  onRestoreSavedFilters,
}: ContentManagementViewProps) {
  const timing = useAdminCopy(timingReviewCopy);
  const copy = useAdminCopy(managementCopy);
  const common = useAdminCopy(contentCommonCopy);
  const { language } = useAdminLanguage();
  const rows = data?.content ?? [];
  const [bulkBusy, setBulkBusy] = useState(false);
  // A rejected query leaves `data` (and so `rows`) empty, and a summary computed from an
  // empty array would read as real zeros -- not a signal that nothing could be loaded.
  // Show the cards as unavailable/loading instead, never as "all clear" (CMS-04).
  const failed = Boolean(error);
  const cardsFailed = failed || summaryFailed;
  const cardsLoading = loading || summaryLoading;
  const advancedCount = [
    rescueRegion,
    publishedFrom,
    publishedTo,
    mapVisibility !== "all",
    hasUpdate !== "all",
    draftState !== "all",
  ].filter(Boolean).length;
  const filtered = Boolean(query.trim() || type !== "all" || status !== "all" || advancedCount);
  const activeChips: ActiveFilterChip[] = [];
  if (query.trim()) {
    activeChips.push({
      key: "query",
      label: copy.filters.search,
      value: query.trim(),
      onRemove: () => onClearQuery?.(),
    });
  }
  if (type !== "all") {
    activeChips.push({
      key: "type",
      label: copy.filters.type,
      value: formatContentTypeLabel(type, language),
      onRemove: () => onTypeChange?.("all"),
    });
  }
  if (status !== "all") {
    activeChips.push({
      key: "status",
      label: copy.filters.status,
      value: common.statuses[status],
      onRemove: () => onStatusChange?.("all"),
    });
  }
  if (rescueRegion) {
    activeChips.push({
      key: "rescueRegion",
      label: copy.filters.rescueRegion,
      value: rescueRegion,
      onRemove: () => onRescueRegionChange?.(""),
    });
  }
  if (publishedFrom) {
    activeChips.push({
      key: "publishedFrom",
      label: copy.filters.publishedFrom,
      value: publishedFrom,
      onRemove: () => onPublishedFromChange?.(""),
    });
  }
  if (publishedTo) {
    activeChips.push({
      key: "publishedTo",
      label: copy.filters.publishedTo,
      value: publishedTo,
      onRemove: () => onPublishedToChange?.(""),
    });
  }
  if (mapVisibility !== "all") {
    activeChips.push({
      key: "mapVisibility",
      label: copy.filters.mapVisibility,
      value: mapVisibility === "on" ? copy.filters.mapOn : copy.filters.mapOff,
      onRemove: () => onMapVisibilityChange?.("all"),
    });
  }
  if (hasUpdate !== "all") {
    activeChips.push({
      key: "hasUpdate",
      label: copy.filters.updates,
      value: hasUpdate === "yes" ? copy.filters.withUpdates : copy.filters.withoutUpdates,
      onRemove: () => onHasUpdateChange?.("all"),
    });
  }
  if (draftState !== "all") {
    activeChips.push({
      key: "draftState",
      label: copy.filters.drafts,
      value: copy.filters.draftStates[draftState],
      onRemove: () => onDraftStateChange?.("all"),
    });
  }
  const editTitle = useCallback(
    (item: ContentSummary) => {
      return (
        <Link
          to="/admin/content/$id"
          params={{ id: item.id }}
          search={returnSearch}
          className="inline-flex min-h-11 items-center gap-2 break-words rounded-sm font-semibold text-[var(--color-primary)] underline-offset-4 hover:underline focus-visible:underline"
        >
          <span className="break-words">{item.title}</span>
          <span
            aria-hidden="true"
            className="inline-flex shrink-0 items-center gap-1 rounded border border-[var(--color-border)] px-1.5 py-0.5 text-[11px] font-semibold"
          >
            <Edit3 className="h-3 w-3" />
            {copy.table.edit}
          </span>
        </Link>
      );
    },
    [copy.table.edit, returnSearch],
  );
  const columns = useMemo<DataTableColumn<ContentSummary>[]>(
    () => [
      {
        id: "title",
        header: copy.table.title,
        cell: (item) => (
          <div className="min-w-[14rem]">
            {editTitle(item)}
            <p className="text-xs text-[var(--color-text-muted)]">{item.slug}</p>
          </div>
        ),
      },
      {
        id: "type",
        header: copy.table.type,
        cell: (item) => formatContentTypeLabel(item.type, language),
      },
      {
        id: "status",
        header: copy.table.status,
        cell: (item) => (
          <StatusPill tone={toneMap[contentStatusTone(item.status)]}>
            {common.statuses[item.status]}
          </StatusPill>
        ),
      },
      {
        id: "publishedAt",
        header: copy.table.publishedAt,
        cell: (item) =>
          item.publishedAt ? common.date(item.publishedAt) : copy.table.notPublished,
      },
      {
        id: "rescueRegion",
        header: copy.table.rescueRegion,
        cell: (item) => item.storyProfile?.rescueRegion ?? copy.table.notApplicable,
      },
    ],
    [copy, common, language, editTitle],
  );

  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 p-3 sm:space-y-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tabular-nums sm:text-2xl text-[var(--color-panel)]">
            {copy.title}
          </h1>
          <p className="text-sm text-[var(--color-text-muted)]">{copy.intro}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/content"
            search={{ ...returnSearch, quality: "expired", qualityPage: undefined }}
            className="inline-flex min-h-11 items-center rounded-md border border-[var(--color-border)] px-3 text-sm font-semibold"
          >
            {timing.title}
          </Link>
          <Link
            to="/admin/content/new"
            search={returnSearch}
            className="rounded-md bg-[var(--color-primary)] px-3 py-2 text-sm font-bold text-[var(--color-primary-foreground)]"
          >
            {copy.actions.create}
          </Link>
          {onRefresh ? (
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-2 rounded-md border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-panel)]"
            >
              <RefreshCw className="h-4 w-4" />
              {copy.actions.refresh}
            </button>
          ) : null}
        </div>
      </div>

      {buildSavedFilter && onRestoreSavedFilters && (
        <SavedFilterControls
          screen="content"
          actorId={savedFilterActorId}
          buildPreset={buildSavedFilter}
          onRestore={onRestoreSavedFilters}
        />
      )}
      <ActiveFilterChips chips={activeChips} onClearAll={onClearFilters} />

      <details className="text-sm">
        <summary className="w-fit cursor-pointer rounded-sm py-2 font-semibold text-[var(--color-primary)]">
          {copy.actions.related}
        </summary>
        <nav aria-label={copy.actions.related} className="flex flex-wrap gap-2 py-2">
          <Link
            to="/admin/content/adoption"
            className="rounded-md border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-panel)]"
          >
            {copy.actions.adoptionInformation}
          </Link>
          <Link
            to="/admin/content/adoption-guides"
            className="rounded-md border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-panel)]"
          >
            {copy.actions.guideReleases}
          </Link>
          <Link
            to="/admin/content/documents"
            className="rounded-md border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-panel)]"
          >
            {copy.actions.documents}
          </Link>
          <Link
            to="/admin/content/annual-reports"
            className="rounded-md border border-[var(--color-border)] px-3 py-2 text-sm font-semibold text-[var(--color-panel)]"
          >
            {copy.actions.annualReports}
          </Link>
        </nav>
      </details>
      {review}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-border)] sm:grid-cols-4">
        <SummaryCard
          label={copy.cards.all}
          value={data?.pagination.total}
          failed={failed}
          loading={cardsLoading}
        />
        <SummaryCard
          label={copy.cards.published}
          value={summary?.published}
          failed={cardsFailed}
          loading={cardsLoading}
        />
        <SummaryCard
          label={copy.cards.drafts}
          value={summary?.drafts}
          failed={cardsFailed}
          loading={cardsLoading}
        />
        <SummaryCard
          label={copy.cards.rescueStories}
          value={summary?.rescueStories}
          failed={cardsFailed}
          loading={cardsLoading}
        />
      </div>

      <section className="space-y-3">
        <fieldset
          disabled={bulkBusy}
          className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 md:grid-cols-[2fr_1fr_1fr]"
        >
          <label className="col-span-2 space-y-1 md:col-span-1 text-sm font-semibold text-[var(--color-panel)]">
            <span className="inline-flex items-center gap-2">
              <Search className="h-4 w-4" />
              {copy.filters.search}
            </span>
            <input
              {...(queryInput ?? {
                value: query,
                onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
                  onQueryChange?.(event.target.value),
              })}
              placeholder={copy.filters.searchPlaceholder}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm font-normal"
            />
          </label>
          <label className="space-y-1 text-sm font-semibold text-[var(--color-panel)]">
            <span className="inline-flex items-center gap-2">
              <Filter className="h-4 w-4" />
              {copy.filters.type}
            </span>
            <select
              aria-label={copy.filters.type}
              value={type}
              onChange={(event) => onTypeChange?.(event.target.value as ContentType | "all")}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm font-normal"
            >
              {contentTypeOptions.map((option) => (
                <option key={option} value={option}>
                  {option === "all"
                    ? copy.filters.allTypes
                    : formatContentTypeLabel(option, language)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm font-semibold text-[var(--color-panel)]">
            {copy.filters.status}
            <select
              aria-label={copy.filters.status}
              value={status}
              onChange={(event) => onStatusChange?.(event.target.value as ContentStatus | "all")}
              className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm font-normal"
            >
              {contentStatusOptions.map((option) => (
                <option key={option} value={option}>
                  {option === "all" ? copy.filters.allStatuses : common.statuses[option]}
                </option>
              ))}
            </select>
          </label>
          {filtered && onClearFilters && (
            <button
              type="button"
              onClick={onClearFilters}
              className="col-span-full w-fit rounded-sm py-2 text-sm font-semibold text-[var(--color-primary)] underline"
            >
              {copy.filters.clear}
            </button>
          )}
          <details className="col-span-full" open={advancedCount > 0}>
            <summary className="cursor-pointer py-2 font-semibold">
              {copy.filters.more}
              {advancedCount > 0 && ` (${advancedCount})`}
            </summary>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="space-y-1 text-sm font-semibold text-[var(--color-panel)]">
                {copy.filters.rescueRegion}
                <input
                  value={rescueRegion}
                  onChange={(event) => onRescueRegionChange?.(event.target.value)}
                  placeholder={copy.filters.rescueRegionPlaceholder}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm font-normal"
                />
              </label>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <label className="space-y-1 text-sm font-semibold text-[var(--color-panel)]">
                {copy.filters.publishedFrom}
                <input
                  type="date"
                  value={publishedFrom}
                  onChange={(e) => onPublishedFromChange?.(e.target.value)}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-normal"
                />
              </label>
              <label className="space-y-1 text-sm font-semibold text-[var(--color-panel)]">
                {copy.filters.publishedTo}
                <input
                  type="date"
                  value={publishedTo}
                  onChange={(e) => onPublishedToChange?.(e.target.value)}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-normal"
                />
              </label>
              <label className="space-y-1 text-sm font-semibold text-[var(--color-panel)]">
                {copy.filters.mapVisibility}
                <select
                  value={mapVisibility}
                  onChange={(e) => onMapVisibilityChange?.(e.target.value as "all" | "on" | "off")}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-normal"
                >
                  <option value="all">{copy.filters.all}</option>
                  <option value="on">{copy.filters.mapOn}</option>
                  <option value="off">{copy.filters.mapOff}</option>
                </select>
              </label>
              <label className="space-y-1 text-sm font-semibold text-[var(--color-panel)]">
                {copy.filters.updates}
                <select
                  value={hasUpdate}
                  onChange={(e) => onHasUpdateChange?.(e.target.value as "all" | "yes" | "no")}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-normal"
                >
                  <option value="all">{copy.filters.all}</option>
                  <option value="yes">{copy.filters.withUpdates}</option>
                  <option value="no">{copy.filters.withoutUpdates}</option>
                </select>
              </label>
              <label className="space-y-1 text-sm font-semibold text-[var(--color-panel)]">
                {copy.filters.drafts}
                <select
                  value={draftState}
                  onChange={(e) =>
                    onDraftStateChange?.(e.target.value as "all" | NotificationDraftStatus)
                  }
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 font-normal"
                >
                  <option value="all">{copy.filters.all}</option>
                  <option value="draft">{copy.filters.draftStates.draft}</option>
                  <option value="copied">{copy.filters.draftStates.copied}</option>
                  <option value="sent_manually">{copy.filters.draftStates.sent_manually}</option>
                  <option value="dismissed">{copy.filters.draftStates.dismissed}</option>
                </select>
              </label>
            </div>
          </details>
        </fieldset>
        <ContentBulkTable
          key={listKey}
          rows={rows}
          columns={columns}
          empty={filtered ? copy.table.noMatches : copy.table.empty}
          renderMobileContent={(item) => (
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <StatusPill tone={toneMap[contentStatusTone(item.status)]}>
                  {common.statuses[item.status]}
                </StatusPill>
                <span>{formatContentTypeLabel(item.type, language)}</span>
              </div>
              <div className="text-base [overflow-wrap:anywhere]">{editTitle(item)}</div>
              <p className="break-all text-xs text-[var(--color-text-muted)]">{item.slug}</p>
              <p className="text-sm text-[var(--color-text-muted)]">
                {item.publishedAt ? common.date(item.publishedAt) : copy.table.notPublished}
                {item.storyProfile?.rescueRegion && ` · ${item.storyProfile.rescueRegion}`}
              </p>
            </div>
          )}
          loading={loading}
          fetching={fetching}
          error={error}
          onRefresh={onRefresh}
          onSaved={onSaved}
          busy={bulkBusy}
          setBusy={setBulkBusy}
        />
        {!failed && data?.pagination && onPageChange ? (
          <TablePager
            page={data.pagination.page}
            pageSize={data.pagination.pageSize}
            total={data.pagination.total}
            onPageChange={onPageChange}
            busy={fetching || bulkBusy}
            label={copy.table.pager}
          />
        ) : null}
      </section>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  failed = false,
  loading = false,
}: {
  label: string;
  value: number | undefined;
  failed?: boolean;
  loading?: boolean;
}) {
  const copy = useAdminCopy(managementCopy).cards;
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 bg-[var(--color-surface)] px-3 py-2 sm:block sm:px-4">
      <p className="text-sm font-semibold text-[var(--color-text-muted)]">{label}</p>
      <p className="text-xl font-bold tabular-nums sm:text-2xl text-[var(--color-panel)]">
        <StatFigure
          value={value === undefined ? STAT_UNAVAILABLE : copy.count(value)}
          failed={failed}
          loading={loading}
        />
      </p>
    </div>
  );
}

function normalizeListResponse(
  response: AdminContentListApiResponse,
  search: string,
): ContentListResponse {
  const params = new URLSearchParams(search);
  const page = Number(params.get("page") ?? "1");
  const pageSize = Number(params.get("pageSize") ?? "25");
  return {
    content: response.items,
    pagination: {
      page,
      pageSize,
      total: response.total,
      pageCount: Math.max(1, Math.ceil(response.total / pageSize)),
    },
  };
}
