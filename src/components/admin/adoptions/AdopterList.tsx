import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { RefreshCw, Search } from "lucide-react";
import { useMemo } from "react";

import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  parseListPage,
  useListQueryState,
  type ListRouteState,
} from "../../../lib/admin/useListQueryState";
import type { AdopterSummary } from "../../../lib/adoptions/types";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { formatAdminNumber, statusDisplayName, useAdminPageCopy } from "../adminPageCopy";
import { DataTable, type DataTableColumn } from "../DataTable";
import { STAT_UNAVAILABLE } from "../LoadFailure";
import { SavedFilterControls } from "../SavedFilterControls";
import { TablePager } from "../TablePager";
import { fetchCoordinatorJson } from "./api";
import { formatFallback } from "./caseWorkflowLogic";
import { adoptionFormatCopy } from "./formatCopy";
import { buildAdopterListSearchParams } from "./adopterWorkflowLogic";
import { ExportButton } from "./ExportButton";

type AdopterListResponse = {
  adopters: AdopterSummary[];
  total: number;
};

type BlacklistFilter = "all" | "yes" | "no";

const ADOPTER_PAGE_SIZE_OPTIONS = [10, 25, 50] as const;

const BLACKLIST_FILTER_OPTIONS: BlacklistFilter[] = ["all", "yes", "no"];

type AdopterFilters = {
  blacklisted: BlacklistFilter;
  hasOpenCases: boolean;
  hasOpenTasks: boolean;
  pageSize: (typeof ADOPTER_PAGE_SIZE_OPTIONS)[number];
};
const ADOPTER_DEFAULTS: AdopterFilters = {
  blacklisted: "all",
  hasOpenCases: false,
  hasOpenTasks: false,
  pageSize: 25,
};
const ADOPTER_ROUTE: ListRouteState<AdopterFilters> = {
  key: "coordinator-adopters",
  read(params) {
    const blacklisted = params.get("blacklisted");
    const size = Number(params.get("pageSize"));
    return {
      filters: {
        blacklisted: blacklisted === "yes" || blacklisted === "no" ? blacklisted : "all",
        hasOpenCases: params.get("hasOpenCases") === "true",
        hasOpenTasks: params.get("hasOpenTasks") === "true",
        pageSize: ADOPTER_PAGE_SIZE_OPTIONS.includes(size as AdopterFilters["pageSize"])
          ? (size as AdopterFilters["pageSize"])
          : 25,
      },
      page: parseListPage(params.get("page")),
    };
  },
  write(params, filters, page) {
    if (filters.blacklisted === "all") params.delete("blacklisted");
    else params.set("blacklisted", filters.blacklisted);
    if (filters.hasOpenCases) params.set("hasOpenCases", "true");
    else params.delete("hasOpenCases");
    if (filters.hasOpenTasks) params.set("hasOpenTasks", "true");
    else params.delete("hasOpenTasks");
    if (filters.pageSize === 25) params.delete("pageSize");
    else params.set("pageSize", String(filters.pageSize));
    if (page === 1) params.delete("page");
    else params.set("page", String(page));
  },
};

function BlacklistBadge({ isBlacklisted }: { isBlacklisted: boolean }) {
  const { pageCopy } = useAdminPageCopy();
  const copy = pageCopy.adopters;

  if (isBlacklisted) {
    return (
      <Badge
        variant="outline"
        className="border-[var(--color-error)] bg-[var(--color-surface-2)] text-[var(--color-error)]"
      >
        {copy.blacklisted}
      </Badge>
    );
  }

  return (
    <Badge
      variant="outline"
      className="border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-panel)]"
    >
      {copy.clear}
    </Badge>
  );
}

function formatCount(value: number, language: ReturnType<typeof useAdminPageCopy>["language"]) {
  return formatAdminNumber(value, language);
}

function latestCaseStatusText(
  latestCase: AdopterSummary["latestCase"],
  language: ReturnType<typeof useAdminPageCopy>["language"],
) {
  if (!latestCase) return null;
  return statusDisplayName(latestCase.status, language);
}

function LatestCaseCell({ latestCase }: { latestCase: AdopterSummary["latestCase"] }) {
  const { language, pageCopy } = useAdminPageCopy();

  if (!latestCase) {
    return <span className="text-[var(--color-text-muted)]">{formatFallback(null)}</span>;
  }

  return (
    <div className="space-y-1 text-sm">
      <Link
        to="/admin/applications/$id"
        params={{ id: latestCase.id }}
        className="font-medium text-[var(--color-primary)] hover:underline"
      >
        {adoptionFormatCopy[language].listDay(latestCase.createdAt)}
      </Link>
      <div className="text-xs text-[var(--color-text-muted)]">
        {latestCaseStatusText(latestCase, language)} ·{" "}
        {latestCase.animalType in pageCopy.animalTypes
          ? pageCopy.animalTypes[latestCase.animalType as keyof typeof pageCopy.animalTypes]
          : latestCase.animalType}
        {latestCase.requestedAnimalName ? ` · ${latestCase.requestedAnimalName}` : ""}
      </div>
    </div>
  );
}

export function AdopterList() {
  const { language, pageCopy } = useAdminPageCopy();
  const copy = pageCopy.adopters;
  const identity = useQuery(adminIdentityQueryOptions());
  const list = useListQueryState({
    key: "coordinator-adopters",
    initialFilters: ADOPTER_DEFAULTS,
    routeState: ADOPTER_ROUTE,
  });
  const { query, page, setPage, filters, changeFilter } = list;
  const { blacklisted, hasOpenCases, hasOpenTasks, pageSize } = filters;

  const searchParams = useMemo(
    () =>
      buildAdopterListSearchParams({
        q: query,
        blacklisted,
        hasOpenCases,
        hasOpenTasks,
        page,
        pageSize,
      }),
    [blacklisted, hasOpenCases, hasOpenTasks, page, pageSize, query],
  );

  const { data, error, isLoading, isFetching, refetch } = useQuery<AdopterListResponse, Error>({
    queryKey: ["adopters", searchParams.toString()],
    queryFn: ({ signal }) =>
      fetchCoordinatorJson<AdopterListResponse>(`/api/admin/adoptions/adopters?${searchParams}`, {
        signal,
      }),
  });

  const adopters = data?.adopters ?? [];
  const total = data?.total ?? 0;

  const adopterColumns: DataTableColumn<AdopterSummary>[] = [
    {
      id: "nameArea",
      header: copy.columns.nameArea,
      className: "min-w-64 px-4",
      cell: (a) => (
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/admin/coordinator/adopters/$id"
              params={{ id: a.id }}
              className="font-semibold text-[var(--color-primary)] hover:underline"
            >
              {a.displayName}
            </Link>
            <BlacklistBadge isBlacklisted={a.isBlacklisted} />
          </div>
          <div className="mt-1 text-xs text-[var(--color-text-muted)]">
            {formatFallback(a.livingArea)}
            {a.supporterId ? ` · ${a.supporterId}` : ""}
          </div>
        </div>
      ),
    },
    {
      id: "contact",
      header: copy.columns.contact,
      className: "min-w-52",
      cell: (a) => (
        <div>
          <div className="break-words text-[var(--color-panel)]">{formatFallback(a.phone)}</div>
          <div className="break-words text-xs text-[var(--color-text-muted)]">
            {formatFallback(a.email)}
          </div>
        </div>
      ),
    },
    {
      id: "history",
      header: copy.columns.history,
      className: "min-w-56",
      cell: (a) => (
        <div className="flex flex-wrap gap-1.5">
          <Badge
            variant="outline"
            className="border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-panel)]"
          >
            {formatCount(a.openCaseCount, language)} {copy.badges.openCases}
          </Badge>
          <Badge
            variant="outline"
            className="border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-panel)]"
          >
            {formatCount(a.successfulAdoptionCount, language)} {copy.badges.adoptions}
          </Badge>
          <Badge
            variant="outline"
            className="border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-panel)]"
          >
            {formatCount(a.openTaskCount, language)} {copy.badges.openTasks}
          </Badge>
        </div>
      ),
    },
    {
      id: "latestCase",
      header: copy.columns.latestCase,
      className: "min-w-32",
      cell: (a) => <LatestCaseCell latestCase={a.latestCase} />,
    },
    {
      id: "action",
      header: copy.columns.action,
      className: "w-32",
      cell: (a) => (
        <Link
          to="/admin/coordinator/adopters/$id"
          params={{ id: a.id }}
          className="inline-flex h-8 items-center justify-center rounded-md border border-[var(--color-border)] px-3 text-xs font-medium text-[var(--color-panel)] hover:bg-[var(--color-surface-2)]"
        >
          {pageCopy.common.open}
        </Link>
      ),
    },
  ];

  function renderAdopterCard(a: AdopterSummary) {
    return (
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <Link
              to="/admin/coordinator/adopters/$id"
              params={{ id: a.id }}
              className="font-semibold text-[var(--color-primary)] hover:underline"
            >
              {a.displayName}
            </Link>
            <div className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              {formatFallback(a.livingArea)}
            </div>
          </div>
          <BlacklistBadge isBlacklisted={a.isBlacklisted} />
        </div>
        <div className="text-xs text-[var(--color-text-muted)]">
          {formatFallback(a.phone)} · {formatFallback(a.email)}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge
            variant="outline"
            className="border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-panel)]"
          >
            {formatCount(a.openCaseCount, language)} {copy.badges.open}
          </Badge>
          <Badge
            variant="outline"
            className="border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-panel)]"
          >
            {formatCount(a.successfulAdoptionCount, language)} {copy.badges.adopted}
          </Badge>
          <Badge
            variant="outline"
            className="border-[var(--color-border)] bg-[var(--color-surface-2)] text-[var(--color-panel)]"
          >
            {formatCount(a.openTaskCount, language)} {copy.badges.tasks}
          </Badge>
        </div>
        <LatestCaseCell latestCase={a.latestCase} />
      </div>
    );
  }

  return (
    <div className="space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-panel)]">{copy.title}</h1>
          <p className="text-sm text-[var(--color-text-muted)]">{copy.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ExportButton
            kind="adopters"
            busy={list.isDebouncing}
            searchParams={searchParams}
            label={copy.exportCsv}
          />
          <Button type="button" variant="outline" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className="h-4 w-4" />
            {pageCopy.common.refresh}
          </Button>
        </div>
      </div>

      <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
        <div className="grid gap-3 p-4 lg:grid-cols-[minmax(260px,1fr)_220px_160px_160px]">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]" />
            <Input
              {...list.queryInput}
              aria-label={copy.searchLabel}
              className="h-9 pl-9"
              placeholder={copy.searchPlaceholder}
            />
          </label>

          <Select
            value={blacklisted}
            onValueChange={(value) => {
              changeFilter({ blacklisted: value as BlacklistFilter });
            }}
          >
            <SelectTrigger aria-label={copy.blacklistLabel} className="h-9">
              <SelectValue placeholder={copy.blacklistPlaceholder} />
            </SelectTrigger>
            <SelectContent>
              {BLACKLIST_FILTER_OPTIONS.map((option) => (
                <SelectItem key={option} value={option}>
                  {option === "all"
                    ? copy.allBlacklistStates
                    : option === "yes"
                      ? copy.blacklisted
                      : copy.notBlacklisted}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <label className="flex h-9 items-center gap-2 rounded-md border border-[var(--color-border)] px-3 text-sm text-[var(--color-panel)]">
            <Checkbox
              checked={hasOpenCases}
              onCheckedChange={(checked) => {
                changeFilter({ hasOpenCases: checked === true });
              }}
              aria-label={copy.openCasesLabel}
            />
            {copy.openCases}
          </label>

          <label className="flex h-9 items-center gap-2 rounded-md border border-[var(--color-border)] px-3 text-sm text-[var(--color-panel)]">
            <Checkbox
              checked={hasOpenTasks}
              onCheckedChange={(checked) => {
                changeFilter({ hasOpenTasks: checked === true });
              }}
              aria-label={copy.openTasksLabel}
            />
            {copy.openTasks}
          </label>
        </div>
      </section>
      <SavedFilterControls
        screen="coordinator-adopters"
        actorId={identity?.data?.admin?.authUserId}
        buildPreset={() => {
          const params = new URLSearchParams();
          ADOPTER_ROUTE.write(params, filters, 1);
          return params.toString();
        }}
        onRestore={(preset) => {
          list.clearQuery();
          changeFilter(ADOPTER_ROUTE.read(new URLSearchParams(preset), ADOPTER_DEFAULTS).filters);
        }}
      />

      <section
        aria-busy={isLoading || isFetching}
        className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]"
      >
        <div className="flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--color-panel)]">{copy.tableTitle}</h2>
            <p
              aria-live="polite"
              aria-atomic="true"
              className="text-xs text-[var(--color-text-muted)]"
            >
              {isLoading
                ? pageCopy.common.loading
                : error
                  ? STAT_UNAVAILABLE
                  : pageCopy.common.totalCount(total)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="adopter-page-size" className="text-xs text-[var(--color-text-muted)]">
              {pageCopy.common.rows}
            </Label>
            <Select
              value={String(pageSize)}
              onValueChange={(value) => {
                changeFilter({
                  pageSize: Number(value) as (typeof ADOPTER_PAGE_SIZE_OPTIONS)[number],
                });
              }}
            >
              <SelectTrigger id="adopter-page-size" className="h-8 w-20">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ADOPTER_PAGE_SIZE_OPTIONS.map((option) => (
                  <SelectItem key={option} value={String(option)}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <DataTable<AdopterSummary>
          columns={adopterColumns}
          rows={adopters}
          getRowKey={(a) => a.id}
          loading={isLoading}
          skeletonRows={5}
          empty={copy.empty}
          error={error}
          onRetry={() => void refetch()}
          renderMobileCard={renderAdopterCard}
        />

        <div className="px-4 py-2">
          <TablePager
            page={page}
            pageSize={pageSize}
            total={error ? undefined : total}
            onPageChange={setPage}
            busy={isFetching}
            label={copy.tableTitle}
            failed={Boolean(error)}
          />
        </div>
      </section>
    </div>
  );
}
