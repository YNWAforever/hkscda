import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { fetchAdminJson } from "../../../lib/admin/http";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  clearBacklogSkips,
  readBacklogSkipped,
  rememberBacklogProgress,
} from "../../../lib/operations/backlogProgress";
import { volunteerQueryKeys } from "../../../lib/volunteers/queryKeys";
import {
  parseListPage,
  useListQueryState,
  type ListRouteState,
} from "../../../lib/admin/useListQueryState";
import type { PendingCounts, PendingScope } from "../../../lib/volunteers/pending";
import { StatusPill } from "../StatusBadge";
import { Button } from "../../ui/button";
import { useAdminLanguage } from "../adminI18n";
import { pickAdminCopy } from "../i18n/copy";
import { LoadFailure } from "../LoadFailure";
import { TablePager } from "../TablePager";
import { VolunteerPageHeading } from "../VolunteerPageHeading";
import { VolunteerLink } from "./VolunteerLink";
import { backlogCopy } from "../content/backlogCopy";
import { buildTaskRegistrationHref, readRegistrationReturnState } from "./registrationReturnState";
import { volunteerFormatCopy } from "./volunteerFormatCopy";
import { volunteerTasksCopy } from "./volunteerTasksCopy";

type PendingRow = {
  id: string;
  registration_id?: string;
  activity_id: string;
  contact_name: string;
  title: string;
  starts_at: string;
  ends_at?: string | null;
  location?: string;
  participant_count?: number;
  capacity?: number;
  approved_participants?: number;
  remaining_capacity?: number;
};

type Data = {
  pending: PendingRow[];
  pendingCounts?: PendingCounts;
  page?: number;
  pageSize?: number;
  filteredTotal?: number;
};

const focusRoute: ListRouteState<{ scope: PendingScope }> = {
  key: "volunteer-tasks",
  read: (params) => ({
    filters: {
      scope:
        params.get("pending_scope") === "upcoming"
          ? "upcoming"
          : params.get("pending_scope") === "overdue"
            ? "overdue"
            : "all",
    },
    page: parseListPage(params.get("page")),
  }),
  write: (params, filters, page) => {
    params.set("pending_scope", filters.scope);
    params.set("page", String(page));
  },
};

export function VolunteerPendingBacklog() {
  const { language } = useAdminLanguage();
  const copy = pickAdminCopy(volunteerTasksCopy, language);
  const format = pickAdminCopy(volunteerFormatCopy, language);
  const focusCopy = pickAdminCopy(backlogCopy, language).volunteer;
  const identity = useQuery(adminIdentityQueryOptions());
  const actorId = identity.data?.admin.authUserId ?? "";
  const listState = useListQueryState({
    key: "volunteer-tasks",
    initialFilters: { scope: "all" as PendingScope },
    routeState: focusRoute,
  });
  const { page, setPage } = listState;
  const [skipped, setSkipped] = useState<string[]>([]);
  useEffect(() => {
    if (!actorId) {
      setSkipped([]);
      return;
    }
    const stored = readBacklogSkipped("volunteer-pending", actorId);
    setSkipped(stored);
    rememberBacklogProgress("volunteer-pending", { actorId, skipped: stored });
  }, [actorId]);
  const query = useQuery({
    queryKey: volunteerQueryKeys.key("tasks", "backlog-focus", page, listState.query),
    enabled: listState.hydrated,
    queryFn: ({ signal }) =>
      fetchAdminJson<Data>("/api/admin/volunteers/tasks", {
        method: "POST",
        body: JSON.stringify({
          action: "list",
          scope: "all",
          page,
          q: listState.query,
        }),
        signal,
      }),
    refetchInterval: 30000,
  });
  const rows = query.isError ? [] : (query.data?.pending ?? []);
  const numericTotal = query.data?.filteredTotal ?? query.data?.pendingCounts?.total ?? rows.length;
  const pageSize = query.data?.pageSize || 25;
  const lastPage = Math.max(1, Math.ceil(numericTotal / pageSize));
  useEffect(() => {
    if (query.data && !query.isFetching && !query.isError && page > lastPage) {
      setPage(lastPage);
    }
  }, [lastPage, page, setPage, query.data, query.isError, query.isFetching]);
  const item = rows.find((row) => !skipped.includes(row.registration_id ?? row.id)) ?? null;
  const itemId = item ? (item.registration_id ?? item.id) : null;
  const skippedOnPage =
    rows.length > 0 && rows.every((row) => skipped.includes(row.registration_id ?? row.id));
  const remaining = Math.max(item ? 1 : 0, numericTotal - skipped.length);
  const returnParams = new URLSearchParams(
    typeof window === "undefined" ? "" : window.location.search,
  );
  returnParams.set("return_from", "tasks");
  returnParams.set("pending_scope", "all");
  returnParams.set("page", String(page));
  returnParams.set("backlog", "volunteer");
  const registrationReturn = readRegistrationReturnState(returnParams);

  function skipCurrent() {
    if (!item) return;
    const id = item.registration_id ?? item.id;
    const next = [...skipped, id].slice(-100);
    setSkipped(next);
    rememberBacklogProgress("volunteer-pending", { actorId, skipped: next });
  }

  function restart() {
    setSkipped([]);
    clearBacklogSkips("volunteer-pending", { actorId });
  }

  return (
    <section className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
      <VolunteerPageHeading pageId="tasks">
        <h1 className="text-2xl font-bold">{focusCopy.title}</h1>
        <p>{focusCopy.intro}</p>
      </VolunteerPageHeading>
      <VolunteerLink href="/admin/tasks" className="inline-flex min-h-11 items-center underline">
        {focusCopy.dashboard}
      </VolunteerLink>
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
      {item && itemId && (
        <article className="space-y-4 rounded-lg border border-[var(--color-border)] p-4">
          <p role="status" className="text-sm text-[var(--color-text-muted)]">
            {focusCopy.remaining(remaining)}
          </p>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="text-xl font-semibold break-words">{item.contact_name}</h2>
            <StatusPill tone="warning">{copy.pending.status}</StatusPill>
          </div>
          <p className="font-medium break-words">{item.title || copy.pending.unavailable}</p>
          <p className="break-words text-sm">
            {format.sessionTime(item.starts_at)}
            {item.ends_at ? ` – ${format.sessionTime(item.ends_at)}` : ""}
            {item.location ? ` · ${item.location}` : ""}
          </p>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
            {item.participant_count !== undefined && (
              <span>{copy.pending.participants(item.participant_count)}</span>
            )}
            <span>
              {item.capacity === undefined ||
              item.approved_participants === undefined ||
              item.remaining_capacity === undefined
                ? copy.pending.unavailable
                : copy.pending.capacity(
                    item.capacity,
                    item.approved_participants,
                    item.remaining_capacity,
                  )}
            </span>
          </div>
          <p className="text-sm text-[var(--color-text-muted)]">{copy.pending.notReserved}</p>
          <div className="flex flex-wrap gap-2">
            <VolunteerLink
              href={buildTaskRegistrationHref(itemId, registrationReturn)}
              className="inline-flex min-h-11 items-center rounded-md bg-[var(--color-primary)] px-3 text-sm font-semibold text-white"
            >
              {copy.pending.process}
            </VolunteerLink>
            {item.activity_id && (
              <VolunteerLink
                href={`/admin/volunteers/activities?date_scope=all&selected=${encodeURIComponent(item.activity_id)}`}
                className="inline-flex min-h-11 items-center underline"
              >
                {copy.pending.openSession}
              </VolunteerLink>
            )}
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
      {query.data && (numericTotal > pageSize || page > 1) && (
        <TablePager
          page={page}
          pageSize={pageSize}
          total={numericTotal}
          label={focusCopy.title}
          onPageChange={setPage}
          busy={query.isFetching}
        />
      )}
      <VolunteerLink
        href="/admin/volunteers/tasks?pending_scope=all"
        className="inline-flex min-h-11 items-center underline"
      >
        {focusCopy.openAll}
      </VolunteerLink>
    </section>
  );
}
