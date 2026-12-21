import { useBulkSelectionRequest } from "../../../lib/admin/useBulkSelectionRequest";
import { useLiveAdminActor } from "../../../lib/admin/useLiveAdminActor";
import { useEffect, useState } from "react";
import { TablePager } from "../TablePager";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Search } from "lucide-react";

import { supporterRoles, type SupporterRole, type SupporterSummary } from "../../../lib/crm/types";
import { adminIdentityQueryOptions } from "../../../lib/admin/pageAccess";
import {
  recordListHref,
  rememberRecordListSelection,
  verifiedRecordListActor,
} from "../../../lib/admin/recordListContext";
import { adminErrorMessage } from "../../../lib/admin/session";
import {
  addSupporterSelection,
  collectMatchingSupporterIds,
  MAX_SELECTED_SUPPORTERS,
} from "../../../lib/crm/tagBulkSelection";
import {
  parseListPage,
  useListQueryState,
  type ListRouteState,
} from "../../../lib/admin/useListQueryState";
import { Input } from "../../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { useAdminPageCopy } from "../adminPageCopy";
import { BulkActionChooser } from "../bulk/BulkActionChooser";
import { BulkSelectionBar } from "../bulk/BulkSelectionBar";
import { DataTable, type DataTableColumn } from "../DataTable";
import { SavedFilterControls } from "../SavedFilterControls";
import { useAdminCopy } from "../i18n/copy";
import { fetchAdminJson } from "./api";
import { supporterListCopy } from "./copy";
import { ExportBar } from "./ExportBar";
import { crmFormatCopy } from "./formatCopy";
import { SupporterFormDialog } from "./SupporterFormDialog";
import { contactFormatCopy, supporterAssignmentCopy, tagBulkCopy } from "./bulkCopy";
import { CrmTagBulkPanel } from "./CrmTagBulkPanel";
import { CrmAssignmentBulkPanel } from "./CrmAssignmentBulkPanel";
import { CrmContactFormatPreviewPanel } from "./CrmContactFormatPreviewPanel";
import { OwnerFilterSelect } from "../operations/OwnerFilterSelect";
import { ownerFilterCopy } from "../operations/ownerFilterCopy";
import { useCoverageOwners } from "../operations/useCoverageOwners";

type SupporterListResponse = {
  supporters: SupporterSummary[];
  total: number;
};

/** Keep the cause so a visible selection error follows the active language. */
type SelectionError = { code: "too_many" } | { code: "lock_failed"; cause: unknown };

type SupporterFilters = {
  roleFilter: SupporterRole | "all";
  owner: "all" | "unassigned" | "user";
  ownerUser: string;
};

const OWNER_USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SUPPORTER_ROUTE: ListRouteState<SupporterFilters> = {
  key: "supporters",
  read(params) {
    const role = params.get("role");
    const owner = params.get("owner");
    const ownerUser = params.get("ownerUser");
    const ownerFilter: SupporterFilters["owner"] =
      owner === "user" && ownerUser && OWNER_USER_ID.test(ownerUser)
        ? "user"
        : owner === "unassigned"
          ? "unassigned"
          : "all";
    return {
      filters: {
        roleFilter: supporterRoles.includes(role as SupporterRole)
          ? (role as SupporterRole)
          : "all",
        owner: ownerFilter,
        ownerUser: ownerFilter === "user" ? (ownerUser ?? "") : "",
      },
      page: parseListPage(params.get("page")),
    };
  },
  write(params, filters, page) {
    if (filters.roleFilter === "all") params.delete("role");
    else params.set("role", filters.roleFilter);
    if (filters.owner === "all") params.delete("owner");
    else params.set("owner", filters.owner);
    if (filters.owner === "user" && filters.ownerUser) params.set("ownerUser", filters.ownerUser);
    else params.delete("ownerUser");
    if (page === 1) params.delete("page");
    else params.set("page", String(page));
  },
};

export function SupporterList() {
  const liveActor = useLiveAdminActor();
  const { data: identity, isError: identityError } = useQuery(adminIdentityQueryOptions());
  const { language, pageCopy } = useAdminPageCopy();
  const copy = pageCopy.supporters;
  const listCopy = useAdminCopy(supporterListCopy);
  const tagBulk = useAdminCopy(tagBulkCopy);
  const assignmentBulk = useAdminCopy(supporterAssignmentCopy);
  const formatBulk = useAdminCopy(contactFormatCopy);
  const format = useAdminCopy(crmFormatCopy);
  const ownerCopy = useAdminCopy(ownerFilterCopy);
  const listState = useListQueryState({
    key: "supporters",
    initialFilters: {
      roleFilter: "all" as SupporterRole | "all",
      owner: "all" as const,
      ownerUser: "",
    },
    routeState: SUPPORTER_ROUTE,
  });
  const { page, setPage, query, filters, changeFilter } = listState;
  const roleFilter = filters.roleFilter;
  const { owner, ownerUser } = filters;
  const coverageOwners = useCoverageOwners(identity?.admin, "supporter");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedScope, setSelectedScope] = useState("");
  const [selectionError, setSelectionError] = useState<SelectionError | null>(null);
  const [bulkAction, setBulkAction] = useState("tag");
  const selectionScope = JSON.stringify([query, roleFilter, owner, ownerUser]);
  const effectiveSelectedIds = selectedScope === selectionScope ? selectedIds : [];
  const { selectionBusy, collectSelection } = useBulkSelectionRequest(selectionScope);
  useEffect(() => {
    setSelectedIds([]);
    setSelectedScope(selectionScope);
    setSelectionError(null);
  }, [selectionScope]);
  const search = new URLSearchParams({ page: String(page), pageSize: "25" });
  if (query) search.set("q", query);
  if (roleFilter !== "all") search.set("role", roleFilter);
  if (owner !== "all") search.set("owner", owner);
  if (owner === "user" && ownerUser) search.set("ownerUser", ownerUser);
  const roleLabels = copy.roleLabels as Record<SupporterRole, string>;
  const detailSearch = {
    ...(roleFilter !== "all" ? { role: roleFilter } : {}),
    ...(owner !== "all" ? { owner } : {}),
    ...(owner === "user" && ownerUser ? { ownerUser } : {}),
    ...(page > 1 ? { page } : {}),
  };
  const listParams = new URLSearchParams();
  if (roleFilter !== "all") listParams.set("role", roleFilter);
  if (owner !== "all") listParams.set("owner", owner);
  if (owner === "user" && ownerUser) listParams.set("ownerUser", ownerUser);
  if (page > 1) listParams.set("page", String(page));
  const listHref = recordListHref(
    "supporters",
    `/admin/supporters${listParams.size ? `?${listParams}` : ""}`,
  );
  const canAssignFollowup =
    !identityError &&
    identity?.admin.status === "active" &&
    liveActor === identity.admin.authUserId &&
    ["treasurer", "admin"].includes(identity.admin.role);
  const assignmentActor = canAssignFollowup ? (identity?.admin.authUserId ?? null) : null;
  const assignmentRole = canAssignFollowup ? (identity?.admin.role ?? null) : null;
  const bulkOptions = [
    { id: "tag", label: tagBulk.heading },
    ...(canAssignFollowup ? [{ id: "assignment", label: assignmentBulk.heading }] : []),
    { id: "format", label: formatBulk.heading },
  ];
  const activeBulkAction = bulkAction === "assignment" && !canAssignFollowup ? "tag" : bulkAction;
  const selectionErrorMessage = selectionError
    ? selectionError.code === "too_many"
      ? listCopy.tooMany
      : (adminErrorMessage(selectionError.cause, language) ?? listCopy.lockFailed)
    : undefined;

  function renderRoles(roles: SupporterRole[]) {
    if (roles.length === 0)
      return <span className="text-xs text-[var(--color-text-muted)]">-</span>;
    return (
      <div className="flex flex-wrap gap-1.5">
        {roles.map((role) => (
          <span
            key={role}
            className="rounded-full bg-[var(--color-accent-soft)] px-2 py-0.5 text-xs font-medium text-[var(--color-panel)]"
          >
            {roleLabels[role]}
          </span>
        ))}
      </div>
    );
  }

  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["crm-supporters", search.toString()],
    queryFn: ({ signal }) =>
      fetchAdminJson<SupporterListResponse>("/api/admin/supporters?" + search, { signal }),
    enabled: listState.hydrated,
    placeholderData: keepPreviousData,
  });

  const visibleData = error ? undefined : data;
  const recordListActorId = verifiedRecordListActor(identity ?? undefined, liveActor ?? null);
  function rememberRecordOpen(supporterId: string) {
    if (!listHref || !visibleData || isFetching || listState.isDebouncing) return;
    rememberRecordListSelection(
      "supporters",
      recordListActorId,
      listHref,
      visibleData.supporters.map((supporter) => supporter.id),
      supporterId,
    );
  }
  const selectionDisabled =
    selectionBusy || isFetching || listState.isDebouncing || !listState.hydrated || !visibleData;
  function addSelected(ids: string[]) {
    const next = addSupporterSelection(effectiveSelectedIds, ids);
    if (!next) {
      setSelectionError({ code: "too_many" });
      return;
    }
    setSelectionError(null);
    setSelectedIds(next);
  }
  function toggleSelected(id: string) {
    if (selectionDisabled) return;
    if (effectiveSelectedIds.includes(id)) {
      setSelectionError(null);
      setSelectedIds(effectiveSelectedIds.filter((item) => item !== id));
    } else addSelected([id]);
  }
  function selectVisible() {
    if (!visibleData || selectionDisabled) return;
    addSelected(visibleData.supporters.map((item) => item.id));
  }
  async function selectAllMatching() {
    if (!visibleData || selectionDisabled) return;
    setSelectionError(null);
    await collectSelection(
      (signal) =>
        collectMatchingSupporterIds(visibleData.total, (nextPage, pageSize) => {
          const params = new URLSearchParams(search);
          params.set("page", String(nextPage));
          params.set("pageSize", String(pageSize));
          return fetchAdminJson<SupporterListResponse>("/api/admin/supporters?" + params, {
            signal,
          });
        }),
      setSelectedIds,
      (cause) => setSelectionError({ code: "lock_failed", cause }),
    );
  }

  const supporterColumns: DataTableColumn<SupporterSummary>[] = [
    {
      id: "select",
      header: listCopy.select,
      cell: (supporter) => (
        <input
          type="checkbox"
          aria-label={listCopy.selectSupporter(supporter.name)}
          checked={effectiveSelectedIds.includes(supporter.id)}
          disabled={selectionDisabled}
          onChange={() => toggleSelected(supporter.id)}
        />
      ),
    },
    {
      id: "supporter",
      header: copy.columns.supporter,
      cell: (s) => (
        <div>
          <Link
            to="/admin/supporters/$id"
            params={{ id: s.id }}
            search={detailSearch}
            onClick={() => rememberRecordOpen(s.id)}
            className="font-semibold text-[var(--color-primary)] hover:underline"
          >
            {s.name}
          </Link>
          <div className="text-xs text-[var(--color-text-muted)]">{s.email}</div>
        </div>
      ),
    },
    {
      id: "consent",
      header: copy.columns.consent,
      cell: (s) => (
        <span className="text-xs">
          {copy.email} {listCopy.consentStatus(s.emailConsent)} / {copy.whatsapp}{" "}
          {listCopy.consentStatus(s.whatsappConsent)}
        </span>
      ),
    },
    {
      id: "roles",
      header: copy.columns.roles,
      cell: (s) => renderRoles(s.roles),
    },
    {
      id: "lifetime",
      header: copy.columns.lifetime,
      cell: (s) => format.money(s.lifetimeAmountCents),
    },
    {
      id: "lastGift",
      header: copy.columns.lastGift,
      cell: (s) => format.money(s.lastGiftAmountCents),
    },
    {
      id: "receipts",
      header: copy.columns.receipts,
      cell: (s) => (s.receiptNeeded ? copy.needsReview : copy.clear),
    },
    {
      id: "action",
      header: pageCopy.common.action,
      cell: (s) => (
        <Link
          to="/admin/supporters/$id"
          params={{ id: s.id }}
          search={detailSearch}
          onClick={() => rememberRecordOpen(s.id)}
          className="inline-flex h-8 items-center justify-center rounded-md border border-[var(--color-border)] px-3 text-xs font-medium text-[var(--color-panel)] hover:bg-[var(--color-surface-2)]"
        >
          {pageCopy.common.open}
        </Link>
      ),
    },
  ];

  function renderSupporterCard(s: SupporterSummary) {
    return (
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <input
            type="checkbox"
            aria-label={listCopy.selectSupporter(s.name)}
            checked={effectiveSelectedIds.includes(s.id)}
            disabled={selectionDisabled}
            onChange={() => toggleSelected(s.id)}
          />
          <div>
            <Link
              to="/admin/supporters/$id"
              params={{ id: s.id }}
              search={detailSearch}
              onClick={() => rememberRecordOpen(s.id)}
              className="font-semibold text-[var(--color-primary)] hover:underline"
            >
              {s.name}
            </Link>
            <div className="text-xs text-[var(--color-text-muted)]">{s.email}</div>
          </div>
          <div className="text-right text-sm font-medium text-[var(--color-panel)]">
            {format.money(s.lifetimeAmountCents)}
          </div>
        </div>
        <div className="text-xs text-[var(--color-text-muted)]">
          {copy.lastGift}: {format.money(s.lastGiftAmountCents)} · {copy.email}{" "}
          {listCopy.consentStatus(s.emailConsent)} / {copy.whatsapp}{" "}
          {listCopy.consentStatus(s.whatsappConsent)}
        </div>
        <div className="text-xs text-[var(--color-text-muted)]">
          {copy.receipts}: {s.receiptNeeded ? copy.needsReview : copy.clear}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {renderRoles(s.roles)}
          <Link
            to="/admin/supporters/$id"
            params={{ id: s.id }}
            search={detailSearch}
            onClick={() => rememberRecordOpen(s.id)}
            className="inline-flex h-8 items-center justify-center rounded-md border border-[var(--color-border)] px-3 text-xs font-medium text-[var(--color-panel)] hover:bg-[var(--color-surface-2)]"
          >
            {pageCopy.common.open}
          </Link>
        </div>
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
          <ExportBar search={search} busy={isFetching || listState.isDebouncing} />
          <SupporterFormDialog mode="create" />
        </div>
      </div>

      <div className="flex max-w-3xl flex-col gap-3 sm:flex-row">
        <label className="relative block flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-muted)]" />
          <Input
            {...listState.queryInput}
            aria-label={copy.searchLabel}
            className="pl-9"
            placeholder={copy.searchPlaceholder}
          />
        </label>
        <Select
          value={roleFilter}
          onValueChange={(value) => {
            changeFilter({ roleFilter: value as SupporterRole | "all" });
          }}
        >
          <SelectTrigger className="sm:w-48" aria-label={copy.roleFilterLabel}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{copy.allRoles}</SelectItem>
            {supporterRoles.map((role) => (
              <SelectItem key={role} value={role}>
                {roleLabels[role]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <OwnerFilterSelect
          label={ownerCopy.label}
          value={owner === "user" ? ownerUser : owner}
          onChange={(value) => {
            if (value === "all" || value === "unassigned") {
              changeFilter({ owner: value, ownerUser: "" });
            } else {
              changeFilter({ owner: "user", ownerUser: value });
            }
          }}
          owners={coverageOwners}
          allLabel={ownerCopy.allOwners}
          includeUnassigned
          unassignedLabel={ownerCopy.unassigned}
          fallbackLabel={ownerCopy.selectedOwner}
          className="sm:w-56"
        />
      </div>
      <SavedFilterControls
        screen="supporters"
        actorId={identity?.admin.authUserId}
        buildPreset={() => {
          const params = new URLSearchParams();
          SUPPORTER_ROUTE.write(params, filters, 1);
          return params.toString();
        }}
        onRestore={(preset) => {
          listState.clearQuery();
          changeFilter(
            SUPPORTER_ROUTE.read(new URLSearchParams(preset), {
              roleFilter: "all",
              owner: "all",
              ownerUser: "",
            }).filters,
          );
        }}
      />

      {(isFetching || listState.isDebouncing) && data && (
        <p role="status" className="text-xs text-[var(--color-text-muted)]">
          {listCopy.refreshing}
        </p>
      )}

      <BulkSelectionBar
        label={listCopy.bulkActionsLabel}
        selectedCountLabel={listCopy.selectedCount(effectiveSelectedIds.length)}
        selectPageLabel={listCopy.selectPage}
        onSelectPage={selectVisible}
        selectPageDisabled={selectionDisabled || !visibleData?.supporters.length}
        selectAllLabel={listCopy.selectAllMatching}
        onSelectAllMatching={selectAllMatching}
        selectAllDisabled={
          selectionDisabled ||
          !visibleData ||
          visibleData.total < 1 ||
          visibleData.total > MAX_SELECTED_SUPPORTERS
        }
        clearLabel={listCopy.clearSelection}
        onClear={() => {
          setSelectedIds([]);
          setSelectionError(null);
        }}
        clearDisabled={selectionBusy || effectiveSelectedIds.length === 0}
        busy={selectionBusy}
        busyLabel={listCopy.lockingSelection}
        error={selectionErrorMessage}
      />
      <BulkActionChooser
        label={listCopy.bulkActionLabel}
        options={bulkOptions}
        value={activeBulkAction}
        onChange={setBulkAction}
      />
      <div hidden={activeBulkAction !== "tag"}>
        <CrmTagBulkPanel
          selectedIds={effectiveSelectedIds}
          query={query}
          roleFilter={roleFilter}
          selectionDisabled={selectionDisabled}
        />
      </div>
      {assignmentActor && (
        <div hidden={activeBulkAction !== "assignment"}>
          <CrmAssignmentBulkPanel
            key={`${assignmentActor}:${assignmentRole}`}
            actorUserId={assignmentActor}
            selectedIds={effectiveSelectedIds}
            query={query}
            roleFilter={roleFilter}
            selectionDisabled={selectionDisabled}
          />
        </div>
      )}
      <div hidden={activeBulkAction !== "format"}>
        <CrmContactFormatPreviewPanel
          selectedIds={effectiveSelectedIds}
          query={query}
          roleFilter={roleFilter}
          selectionDisabled={selectionDisabled}
        />
      </div>
      <div className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
        <DataTable<SupporterSummary>
          columns={supporterColumns}
          rows={visibleData?.supporters ?? []}
          getRowKey={(s) => s.id}
          loading={isLoading || !listState.hydrated}
          skeletonRows={5}
          empty={copy.empty}
          error={error}
          onRetry={() => void refetch()}
          failureTitle={copy.loadError}
          renderMobileCard={renderSupporterCard}
          resultCount={visibleData ? pageCopy.common.totalSupporters(visibleData.total) : undefined}
        />
      </div>
      {visibleData && (
        <TablePager
          page={page}
          pageSize={25}
          total={visibleData.total}
          onPageChange={setPage}
          busy={isFetching || listState.isDebouncing}
          label={listCopy.pagerLabel}
        />
      )}
    </div>
  );
}
