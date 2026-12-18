import { useBulkSelectionRequest } from "../../../lib/admin/useBulkSelectionRequest";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ListChecks, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import { adminErrorMessage } from "../../../lib/admin/session";
import { cn } from "../../../lib/utils";
import {
  addCaseSelection,
  collectMatchingCaseIds,
} from "../../../lib/adoptions/assignmentBulkSelection";
import type { AdoptionCaseSummary, CoordinatorStatus } from "../../../lib/adoptions/types";
import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { statusDisplayName, useAdminPageCopy } from "../adminPageCopy";
import { DataTable, type DataTableColumn } from "../DataTable";
import { useAdminCopy } from "../i18n/copy";
import { LoadFailure, STAT_UNAVAILABLE } from "../LoadFailure";
import { StatusBadge } from "../StatusBadge";
import { TablePager } from "../TablePager";
import { coordinatorStatusesQuery } from "./coordinatorStatusesQuery";
import { fetchCoordinatorJson } from "./api";
import {
  buildCaseListSearchParams,
  filterStatusesByCategory,
  formatFallback,
} from "./caseWorkflowLogic";
import { caseSelectionCopy } from "./copy";
import { ExportButton } from "./ExportButton";
import { adoptionFormatCopy } from "./formatCopy";
import { AdoptionAssignmentBulkPanel } from "./AdoptionAssignmentBulkPanel";
import { CaseAssignment } from "./CaseAssignment";
import {
  parseListPage,
  useListQueryState,
  type ListRouteState,
} from "../../../lib/admin/useListQueryState";

type CaseListResponse = {
  cases: AdoptionCaseSummary[];
  total: number;
};

const CASE_PAGE_SIZE_OPTIONS = [10, 25, 50] as const;

const ANIMAL_TYPE_OPTIONS = ["all", "cat", "dog", "sponsor", "unknown"] as const;

export function CaseListStatusFilterError({
  label,
  message,
  error,
  onRetry,
}: {
  label: string;
  message: string;
  error: unknown;
  onRetry: () => void;
}) {
  return (
    <LoadFailure
      error={error}
      onRetry={onRetry}
      title={`${label}: ${message}`}
      className="rounded-none border-0 border-t"
    />
  );
}

type CaseFilters = {
  owner: "all" | "mine" | "unassigned";
  overdue: boolean;
  statusId: string;
  animalType: string;
  openOnly: boolean;
  pageSize: (typeof CASE_PAGE_SIZE_OPTIONS)[number];
};
const CASE_ROUTE: ListRouteState<CaseFilters> = {
  key: "adoption-cases",
  read(params) {
    const status = params.get("status");
    const animal = params.get("animal");
    const size = Number(params.get("pageSize"));
    const owner = params.get("owner");
    return {
      filters: {
        owner: owner === "mine" || owner === "unassigned" ? owner : "all",
        overdue: params.get("overdue") === "true",
        statusId: status && /^[0-9a-f-]{36}$/i.test(status) ? status : "all",
        animalType: ANIMAL_TYPE_OPTIONS.includes(animal as (typeof ANIMAL_TYPE_OPTIONS)[number])
          ? animal!
          : "all",
        openOnly: params.get("open") !== "false",
        pageSize: CASE_PAGE_SIZE_OPTIONS.includes(size as CaseFilters["pageSize"])
          ? (size as CaseFilters["pageSize"])
          : 25,
      },
      page: parseListPage(params.get("page")),
    };
  },
  write(params, filters, page) {
    if (filters.owner === "all") params.delete("owner");
    else params.set("owner", filters.owner);
    if (filters.overdue) params.set("overdue", "true");
    else params.delete("overdue");
    if (filters.statusId === "all") params.delete("status");
    else params.set("status", filters.statusId);
    if (filters.animalType === "all") params.delete("animal");
    else params.set("animal", filters.animalType);
    if (filters.openOnly) params.delete("open");
    else params.set("open", "false");
    if (filters.pageSize === 25) params.delete("pageSize");
    else params.set("pageSize", String(filters.pageSize));
    if (page === 1) params.delete("page");
    else params.set("page", String(page));
  },
};

/**
 * `bulkInitiallyOpen` starts with the bulk-assign panel expanded; the page leaves it collapsed until
 * an administrator opens it or ticks a case.
 */
export function CaseList({ bulkInitiallyOpen = false }: { bulkInitiallyOpen?: boolean } = {}) {
  const { language, pageCopy } = useAdminPageCopy();
  const copy = pageCopy.caseList;
  const selection = useAdminCopy(caseSelectionCopy);
  const format = useAdminCopy(adoptionFormatCopy);
  const listState = useListQueryState<CaseFilters>({
    key: "adoption-cases",
    initialFilters: {
      owner: "all",
      overdue: false,
      statusId: "all",
      animalType: "all",
      openOnly: true,
      pageSize: 25 as CaseFilters["pageSize"],
    },
    routeState: CASE_ROUTE,
  });
  const { query, page, setPage, filters, changeFilter } = listState;
  const { statusId, animalType, openOnly, pageSize, owner, overdue } = filters;
  const identity = useQuery(adminIdentityQueryOptions());
  const isAdmin = identity.data?.admin.role === "admin";
  const actor = identity.data?.admin.authUserId;
  const [assigning, setAssigning] = useState<{
    item: AdoptionCaseSummary;
    actor: string;
    trigger: HTMLButtonElement;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const presetKey = `hkscda.admin.list.query.case-preset.${actor}`;
  const [preset, setPreset] = useState<string | null>(null);
  useEffect(() => {
    try {
      setPreset(actor ? sessionStorage.getItem(presetKey) : null);
    } catch {
      setPreset(null);
    }
  }, [actor, presetKey]);
  const returnParams = new URLSearchParams();
  CASE_ROUTE.write(returnParams, filters, page);
  const returnSearch = Object.fromEntries(
    [...returnParams].map(([key, value]) => [
      key,
      key === "page" || key === "pageSize"
        ? Number(value)
        : key === "overdue" || key === "open"
          ? value === "true"
          : value,
    ]),
  );
  const [minAgeDays, setMinAgeDays] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedScope, setSelectedScope] = useState("");
  const [selectionError, setSelectionError] = useState("");
  const filterKey = JSON.stringify([
    query,
    statusId,
    animalType,
    openOnly,
    minAgeDays,
    owner,
    overdue,
  ]);
  const effectiveSelectedIds = selectedScope === filterKey ? selectedIds : [];
  const [bulkOpen, setBulkOpen] = useState(bulkInitiallyOpen);
  const bulkVisible = bulkOpen || effectiveSelectedIds.length > 0;
  const { selectionBusy, collectSelection } = useBulkSelectionRequest(filterKey);
  useEffect(() => {
    setSelectedIds([]);
    setSelectedScope(filterKey);
    setSelectionError("");
  }, [filterKey]);

  const {
    data: statusesData,
    error: statusesError,
    refetch: refetchStatuses,
  } = useQuery(coordinatorStatusesQuery);

  const caseStatuses = useMemo(
    () => filterStatusesByCategory(statusesData?.statuses ?? [], "adoption_case"),
    [statusesData?.statuses],
  );
  const selectedStage = caseStatuses.find((item) => item.id === statusId);
  const statusEligible = Boolean(
    selectedStage?.isActive && !selectedStage.isClosing && !selectedStage.isFinal,
  );

  const searchParams = useMemo(
    () =>
      buildCaseListSearchParams({
        q: query,
        owner,
        overdue,
        statusId: statusId === "all" ? "" : statusId,
        animalType: animalType === "all" ? "" : animalType,
        openOnly,
        page,
        pageSize,
      }),
    [animalType, openOnly, page, pageSize, query, statusId, owner, overdue],
  );

  const { data, error, isLoading, isFetching, refetch } = useQuery<CaseListResponse, Error>({
    queryKey: ["adoption-cases", searchParams.toString(), actor],
    queryFn: ({ signal }) =>
      fetchCoordinatorJson<CaseListResponse>("/api/admin/adoptions/cases?" + searchParams, {
        signal,
      }),
    enabled: listState.hydrated,
    placeholderData: keepPreviousData,
  });

  const cases = data?.cases ?? [];
  const total = data?.total ?? 0;
  useEffect(() => {
    if (data && !isFetching && !error && page > Math.max(1, Math.ceil(total / pageSize))) {
      setPage(Math.max(1, Math.ceil(total / pageSize)));
    }
  }, [data, error, isFetching, page, pageSize, setPage, total]);
  const selectionDisabled =
    selectionBusy || isFetching || listState.isDebouncing || !data || Boolean(error);
  function toggleSelected(id: string) {
    setSelectedScope(filterKey);
    setSelectionError("");
    try {
      setSelectedIds(
        effectiveSelectedIds.includes(id)
          ? effectiveSelectedIds.filter((item) => item !== id)
          : addCaseSelection(effectiveSelectedIds, [id], language),
      );
    } catch (cause) {
      setSelectionError(adminErrorMessage(cause, language) ?? selection.cannotSelect);
    }
  }
  function selectVisible() {
    if (selectionDisabled || !statusEligible) return;
    setSelectedScope(filterKey);
    setSelectionError("");
    try {
      setSelectedIds(
        addCaseSelection(
          effectiveSelectedIds,
          cases.map((item) => item.id),
          language,
        ),
      );
    } catch (cause) {
      setSelectionError(adminErrorMessage(cause, language) ?? selection.cannotSelect);
    }
  }
  async function selectAllMatching() {
    if (selectionDisabled || !statusEligible) return;
    setSelectionError("");
    await collectSelection(
      (signal) =>
        collectMatchingCaseIds(
          total,
          async (nextPage, limit) => {
            const params = buildCaseListSearchParams({
              q: query,
              owner,
              overdue,
              statusId,
              animalType,
              openOnly,
              page: nextPage,
              pageSize: limit,
            });
            return fetchCoordinatorJson<CaseListResponse>("/api/admin/adoptions/cases?" + params, {
              signal,
            });
          },
          undefined,
          language,
        ),
      setSelectedIds,
      (cause) =>
        setSelectionError(adminErrorMessage(cause, language) ?? selection.cannotLockSelection),
    );
  }

  function animalTypeLabel(value: string | null | undefined) {
    const key =
      value && value in pageCopy.animalTypes
        ? (value as keyof typeof pageCopy.animalTypes)
        : "unknown";
    return pageCopy.animalTypes[key];
  }

  function ownerAction(item: AdoptionCaseSummary) {
    if (item.assignedTo) return item.assignedTo === actor ? selection.mine : selection.assigned;
    if (
      !isAdmin ||
      !actor ||
      item.assignedTo !== null ||
      item.closedAt ||
      !item.status.isActive ||
      item.status.isClosing ||
      item.status.isFinal
    )
      return selection.unassigned;
    return (
      <Button
        type="button"
        variant="outline"
        aria-haspopup="dialog"
        disabled={selectionDisabled}
        onClick={(event) => {
          setNotice("");
          setAssigning({ item, actor, trigger: event.currentTarget });
        }}
      >
        {selection.assign}
      </Button>
    );
  }
  const selectionColumn: DataTableColumn<AdoptionCaseSummary> = {
    id: "bulk-select",
    header: selection.select,
    nowrap: true,
    className: "w-16",
    cell: (item) => (
      <label className="inline-flex min-h-11 min-w-11 items-center justify-center">
        <input
          type="checkbox"
          className="h-5 w-5 accent-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
          aria-label={selection.selectCase(item.applicantName)}
          checked={effectiveSelectedIds.includes(item.id)}
          disabled={selectionDisabled || !statusEligible}
          onChange={() => toggleSelected(item.id)}
        />
      </label>
    ),
  };
  const caseColumns: DataTableColumn<AdoptionCaseSummary>[] = [
    ...(isAdmin ? [selectionColumn] : []),
    {
      id: "applicant",
      header: copy.columns.applicant,
      className: "px-4",
      cell: (c) => (
        <div>
          <Link
            to="/admin/applications/$id"
            params={{ id: c.id }}
            search={returnSearch}
            className="font-semibold text-[var(--color-primary)] hover:underline"
          >
            {c.applicantName}
          </Link>
          <div className="text-xs text-[var(--color-text-muted)]">
            {formatFallback(c.applicantEmail)}
          </div>
        </div>
      ),
    },
    {
      id: "animal",
      header: copy.columns.animal,
      cell: (c) => (
        <div>
          <div className="font-medium text-[var(--color-panel)]">
            {formatFallback(c.requestedAnimalName)}
          </div>
          <div className="text-xs text-[var(--color-text-muted)]">
            {animalTypeLabel(c.animalType)}
          </div>
        </div>
      ),
    },
    {
      id: "phone",
      header: copy.columns.phone,
      nowrap: true,
      cell: (c) => (
        <span className="text-[var(--color-panel)]">{formatFallback(c.applicantPhone)}</span>
      ),
    },
    {
      id: "created",
      header: copy.columns.created,
      nowrap: true,
      cell: (c) => (
        <span className="text-[var(--color-text-muted)]">{format.date(c.createdAt)}</span>
      ),
    },
    {
      id: "status",
      header: copy.columns.status,
      nowrap: true,
      className: "w-40",
      cell: (c) => <StatusBadge status={c.status} />,
    },
    { id: "owner", header: selection.owner, cell: ownerAction },
  ];

  function renderCaseCard(c: AdoptionCaseSummary) {
    return (
      <div className="space-y-2">
        {isAdmin && (
          <label className="inline-flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={effectiveSelectedIds.includes(c.id)}
              disabled={selectionDisabled || !statusEligible}
              onChange={() => toggleSelected(c.id)}
            />
            {selection.selectThisCase}
          </label>
        )}
        <div className="flex items-start justify-between gap-2">
          <div>
            <Link
              to="/admin/applications/$id"
              params={{ id: c.id }}
              search={returnSearch}
              className="font-semibold text-[var(--color-primary)] hover:underline"
            >
              {c.applicantName}
            </Link>
            <div className="text-xs text-[var(--color-text-muted)]">
              {formatFallback(c.applicantEmail)}
            </div>
          </div>
          <StatusBadge status={c.status} />
        </div>
        <div className="text-xs text-[var(--color-text-muted)]">
          {formatFallback(c.requestedAnimalName)} · {animalTypeLabel(c.animalType)}
        </div>
        <div className="text-xs text-[var(--color-text-muted)]">
          {formatFallback(c.applicantPhone)} · {format.date(c.createdAt)}
        </div>
        <div>{ownerAction(c)}</div>
      </div>
    );
  }

  return (
    <div className="space-y-5 p-6">
      {assigning && isAdmin && actor && actor === assigning.actor && (
        <CaseAssignment
          item={assigning.item}
          actor={actor}
          onClose={(saved) => {
            setAssigning(null);
            if (saved) setNotice(selection.saved);
            window.requestAnimationFrame(() =>
              (assigning.trigger.isConnected
                ? assigning.trigger
                : document.getElementById("case-queue-title")
              )?.focus(),
            );
          }}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1
            id="case-queue-title"
            tabIndex={-1}
            className="text-2xl font-bold text-[var(--color-panel)]"
          >
            {copy.title}
          </h1>
          <p className="text-sm text-[var(--color-text-muted)]">{copy.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ExportButton
            kind="cases"
            searchParams={searchParams}
            label={pageCopy.common.export}
            busy={isFetching || listState.isDebouncing}
          />
          <Button type="button" variant="outline" onClick={() => refetch()} disabled={isFetching}>
            <ListChecks className="h-4 w-4" />
            {pageCopy.common.refresh}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label={selection.owner}>
        {(["all", "unassigned", "mine"] as const).map((scope) => (
          <Button
            key={scope}
            type="button"
            variant={scope === owner ? "default" : "outline"}
            aria-pressed={owner === scope}
            onClick={() => {
              setNotice("");
              changeFilter({ owner: scope });
            }}
          >
            {selection[scope]}
          </Button>
        ))}
        <Button
          type="button"
          variant={overdue ? "default" : "outline"}
          aria-pressed={overdue}
          onClick={() => {
            setNotice("");
            changeFilter({ overdue: !overdue });
          }}
        >
          {selection.overdue}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={!actor}
          onClick={() => {
            try {
              const params = new URLSearchParams();
              CASE_ROUTE.write(params, filters, 1);
              sessionStorage.setItem(presetKey, params.toString());
              setPreset(params.toString());
              setNotice(selection.filtersSaved);
            } catch {
              setNotice(selection.storageError);
            }
          }}
        >
          {selection.saveFilters}
        </Button>
        {preset !== null && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setNotice("");
              listState.clearQuery();
              changeFilter(CASE_ROUTE.read(new URLSearchParams(preset), filters).filters);
            }}
          >
            {selection.restoreFilters}
          </Button>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      {owner === "unassigned" && statusId === "all" && data && !error && cases.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label={selection.unassignedStages}
        >
          <span className="text-sm font-medium text-[var(--color-text-muted)]">
            {selection.unassignedStages}
          </span>
          {caseStatuses.map((status) => {
            const count = cases.filter((item) => item.status.id === status.id).length;
            if (count === 0) return null;
            return (
              <Button
                key={status.id}
                type="button"
                variant="outline"
                onClick={() => {
                  setNotice("");
                  changeFilter({ statusId: status.id });
                }}
              >
                {statusDisplayName(status, language)}
                <span className="ml-2 rounded-full bg-[var(--color-surface-2)] px-2 py-0.5 text-xs font-bold tabular-nums">
                  {count}
                </span>
              </Button>
            );
          })}
          {total > cases.length && (
            <span className="text-xs text-[var(--color-text-muted)]">{selection.onThisPage}</span>
          )}
        </div>
      )}
      <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
        {/* Two columns until xl: at 1024px beside the sidebar the four fixed columns clipped the last one. */}
        <div className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-[minmax(260px,1fr)_220px_180px_auto]">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]" />
            <Input
              {...listState.queryInput}
              aria-label={copy.searchLabel}
              className="h-9 pl-9"
              placeholder={copy.searchPlaceholder}
            />
          </label>

          <Select
            value={statusId}
            onValueChange={(value) => {
              changeFilter({ statusId: value });
            }}
          >
            <SelectTrigger aria-label={copy.statusLabel} className="h-9">
              <SelectValue placeholder={copy.statusPlaceholder} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{copy.allStatuses}</SelectItem>
              {caseStatuses.map((status) => (
                <SelectItem key={status.id} value={status.id}>
                  {statusDisplayName(status, language)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={animalType}
            onValueChange={(value) => {
              changeFilter({ animalType: value });
            }}
          >
            <SelectTrigger aria-label={copy.animalTypeLabel} className="h-9">
              <SelectValue placeholder={copy.animalTypePlaceholder} />
            </SelectTrigger>
            <SelectContent>
              {ANIMAL_TYPE_OPTIONS.map((option) => (
                <SelectItem key={option} value={option}>
                  {pageCopy.animalTypes[option]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <label className="flex h-9 items-center gap-2 rounded-md border border-[var(--color-border)] px-3 text-sm text-[var(--color-panel)]">
            <Checkbox
              checked={openOnly}
              onCheckedChange={(checked) => {
                changeFilter({ openOnly: checked === true });
              }}
              aria-label={copy.openOnlyLabel}
            />
            {copy.openOnly}
          </label>
        </div>
        {/* admin-load-failure-ok: CaseListStatusFilterError renders a LoadFailure with the retry */}
        {statusesError && (
          <CaseListStatusFilterError
            label={copy.filterError}
            // admin-load-failure-ok: only the heading of the LoadFailure that CaseListStatusFilterError renders
            message={adminErrorMessage(statusesError, language) ?? ""}
            error={statusesError}
            onRetry={() => void refetchStatuses()}
          />
        )}
      </section>

      {isAdmin && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              aria-expanded={bulkVisible}
              aria-controls="case-bulk-assign"
              onClick={() => setBulkOpen(!bulkVisible)}
              disabled={bulkVisible && effectiveSelectedIds.length > 0}
            >
              {bulkVisible ? selection.hideBulk : selection.showBulk}
            </Button>
            <span
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums",
                effectiveSelectedIds.length > 0
                  ? "bg-[var(--color-primary-highlight)] text-[var(--color-primary)]"
                  : "bg-[var(--color-surface-2)] text-[var(--color-text-muted)]",
              )}
              aria-live="polite"
              aria-atomic="true"
            >
              {selection.selectedCount(effectiveSelectedIds.length)}
            </span>
          </div>
          {!statusEligible && (
            <p className="text-xs text-[var(--color-text-muted)]">{selection.lockedRowsStage}</p>
          )}
        </div>
      )}
      {/* Collapsed until wanted, so the cases themselves start above the fold. Ticking a row opens it. */}
      {isAdmin && bulkVisible && (
        <section
          id="case-bulk-assign"
          className="space-y-3 rounded-lg border border-[var(--color-border)] p-4"
        >
          <p className="text-sm text-[var(--color-text-muted)]">{selection.selectionHint}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={selectVisible}
              disabled={selectionDisabled || !statusEligible || cases.length === 0}
            >
              {selection.selectPage}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={selectAllMatching}
              disabled={selectionDisabled || !statusEligible || total < 1 || total > 1000}
            >
              {selection.selectAllMatching}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSelectedIds([])}
              disabled={selectionBusy || effectiveSelectedIds.length === 0}
            >
              {selection.clearSelection}
            </Button>
          </div>
          {selectionBusy && <p role="status">{selection.lockingSelection}</p>}
          {selectionError && (
            <p role="alert" className="text-[var(--color-error)]">
              {selectionError}
            </p>
          )}
          <AdoptionAssignmentBulkPanel
            selectedIds={effectiveSelectedIds}
            filterKey={filterKey}
            selectionDisabled={selectionDisabled || !statusEligible}
            statusId={statusId}
            statusEligible={statusEligible}
            minAgeDays={minAgeDays}
            onMinAgeDaysChange={setMinAgeDays}
            onApplied={() => void refetch()}
          />
        </section>
      )}
      <section
        aria-busy={isLoading || isFetching || listState.isDebouncing}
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
            <Label htmlFor="case-page-size" className="text-xs text-[var(--color-text-muted)]">
              {pageCopy.common.rows}
            </Label>
            <Select
              value={String(pageSize)}
              onValueChange={(value) => {
                changeFilter({ pageSize: Number(value) as CaseFilters["pageSize"] });
              }}
            >
              <SelectTrigger id="case-page-size" className="h-8 w-20">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CASE_PAGE_SIZE_OPTIONS.map((option) => (
                  <SelectItem key={option} value={String(option)}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {(isFetching || listState.isDebouncing) && data ? (
          <p role="status" className="px-4 text-xs text-[var(--color-text-muted)]">
            {pageCopy.common.loading}
          </p>
        ) : null}
        <DataTable<AdoptionCaseSummary>
          columns={caseColumns}
          rows={cases}
          getRowKey={(c) => c.id}
          loading={isLoading || !listState.hydrated}
          skeletonRows={5}
          empty={openOnly ? copy.emptyOpenOnly : copy.empty}
          error={error}
          onRetry={() => void refetch()}
          accessibleLabel={copy.tableTitle}
          renderMobileCard={renderCaseCard}
        />

        <div className="px-4 py-2">
          <TablePager
            page={page}
            pageSize={pageSize}
            total={error ? undefined : total}
            onPageChange={setPage}
            busy={isFetching || listState.isDebouncing}
            label={copy.tableTitle}
            failed={Boolean(error)}
          />
        </div>
      </section>
    </div>
  );
}
