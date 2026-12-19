import { useQuery } from "@tanstack/react-query";
import { RefreshCw, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  parseListPage,
  useListQueryState,
  type ListRouteState,
} from "../../../lib/admin/useListQueryState";
import type { CoordinatorTask, CoordinatorTaskPriority } from "../../../lib/adoptions/types";
import { adminErrorMessage } from "../../../lib/admin/session";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { Switch } from "../../ui/switch";
import { useAdminPageCopy } from "../adminPageCopy";
import { LoadFailure, STAT_UNAVAILABLE } from "../LoadFailure";
import { SavedFilterControls } from "../SavedFilterControls";
import { TablePager } from "../TablePager";
import { coordinatorStatusesQuery } from "./coordinatorStatusesQuery";
import { fetchCoordinatorJson } from "./api";
import { ExportButton } from "./ExportButton";
import { TaskPanel } from "./TaskPanel";
import {
  TASK_CENTER_DUE_FILTER_OPTIONS,
  buildTaskCenterSummary,
  buildTaskListSearchParams,
  clampTaskCenterPage,
  TASK_CENTER_PAGE_SIZE,
  type TaskCenterDueFilter,
  type TaskCenterPriorityFilter,
} from "./taskCenterLogic";

type TaskListResponse = {
  tasks: CoordinatorTask[];
  total: number;
};

const PRIORITY_OPTIONS: TaskCenterPriorityFilter[] = ["all", "urgent", "high", "normal", "low"];

const EMPTY_TASKS: CoordinatorTask[] = [];

const SUMMARY_ITEMS = ["overdue", "today", "upcoming", "none", "done", "urgent"] as const;

type TaskCenterListFilters = {
  due: TaskCenterDueFilter;
  priority: TaskCenterPriorityFilter;
  openOnly: boolean;
};
const TASK_CENTER_DEFAULTS: TaskCenterListFilters = {
  due: "all",
  priority: "all",
  openOnly: true,
};
const TASK_CENTER_DUE_VALUES = ["all", "overdue", "today", "upcoming", "none"] as const;
const TASK_CENTER_PRIORITY_VALUES = ["all", "urgent", "high", "normal", "low"] as const;
const TASK_CENTER_ROUTE: ListRouteState<TaskCenterListFilters> = {
  key: "coordinator-tasks",
  read(params) {
    const due = params.get("due");
    const priority = params.get("priority");
    return {
      filters: {
        due: TASK_CENTER_DUE_VALUES.includes(due as TaskCenterDueFilter)
          ? (due as TaskCenterDueFilter)
          : "all",
        priority: TASK_CENTER_PRIORITY_VALUES.includes(priority as CoordinatorTaskPriority | "all")
          ? (priority as TaskCenterPriorityFilter)
          : "all",
        openOnly: params.get("openOnly") !== "false",
      },
      page: parseListPage(params.get("page")),
    };
  },
  write(params, filters, page) {
    if (filters.due === "all") params.delete("due");
    else params.set("due", filters.due);
    if (filters.priority === "all" || filters.priority === "") params.delete("priority");
    else params.set("priority", filters.priority);
    if (filters.openOnly) params.delete("openOnly");
    else params.set("openOnly", "false");
    if (page === 1) params.delete("page");
    else params.set("page", String(page));
  },
};

export function TaskCenter() {
  const { language, pageCopy } = useAdminPageCopy();
  const copy = pageCopy.taskCenter;
  const identity = useQuery(adminIdentityQueryOptions());
  const listState = useListQueryState({
    key: "coordinator-tasks",
    initialFilters: TASK_CENTER_DEFAULTS,
    routeState: TASK_CENTER_ROUTE,
  });
  const { query: q, page, setPage, filters, changeFilter } = listState;
  const { due, priority, openOnly } = filters;
  const [assignedTo, setAssignedTo] = useState("");

  const searchParams = useMemo(
    () =>
      buildTaskListSearchParams({
        q,
        due,
        priority,
        assignedTo,
        openOnly,
        page,
      }),
    [assignedTo, due, openOnly, page, priority, q],
  );

  const statusesQuery = useQuery(coordinatorStatusesQuery);

  const tasksQuery = useQuery<TaskListResponse, Error>({
    queryKey: ["coordinator-tasks", searchParams.toString()],
    queryFn: () =>
      fetchCoordinatorJson<TaskListResponse>(`/api/admin/adoptions/tasks?${searchParams}`),
    enabled: listState.hydrated,
  });

  const statuses = statusesQuery.data?.statuses ?? [];
  const tasks = tasksQuery.data?.tasks ?? EMPTY_TASKS;
  const total = tasksQuery.data?.total ?? 0;
  const summary = useMemo(() => buildTaskCenterSummary(tasks), [tasks]);
  const isFetching = statusesQuery.isFetching || tasksQuery.isFetching;

  useEffect(() => {
    if (!tasksQuery.data) return;
    const next = clampTaskCenterPage(page, tasksQuery.data.total);
    if (next !== page) setPage(next);
  }, [page, setPage, tasksQuery.data]);

  return (
    <div className="space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--color-panel)]">{copy.title}</h1>
          <p className="text-sm text-[var(--color-text-muted)]">{copy.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ExportButton kind="tasks" searchParams={searchParams} label={pageCopy.common.export} />
          <Button
            type="button"
            variant="outline"
            onClick={() => tasksQuery.refetch()}
            disabled={isFetching}
          >
            <RefreshCw className="h-4 w-4" />
            {pageCopy.common.refresh}
          </Button>
        </div>
      </div>

      <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
        <div className="grid gap-3 p-4 xl:grid-cols-[minmax(260px,1fr)_180px_180px_220px_170px_auto]">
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
            value={due}
            onValueChange={(value) => changeFilter({ due: value as TaskCenterDueFilter })}
          >
            <SelectTrigger aria-label={copy.dueLabel} className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TASK_CENTER_DUE_FILTER_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {copy.dueOptions[option.value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={priority || "all"}
            onValueChange={(value) =>
              changeFilter({ priority: value as CoordinatorTaskPriority | "all" })
            }
          >
            <SelectTrigger aria-label={copy.priorityLabel} className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRIORITY_OPTIONS.map((option) => (
                <SelectItem key={option || "empty"} value={option || "all"}>
                  {pageCopy.priority[option || "all"]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Input
            value={assignedTo}
            onChange={(event) => {
              setAssignedTo(event.target.value);
              setPage(1);
            }}
            aria-label={copy.assignedToLabel}
            className="h-9"
            placeholder={copy.assignedToPlaceholder}
          />

          <label className="flex h-9 items-center justify-between gap-3 rounded-md border border-[var(--color-border)] px-3 text-sm text-[var(--color-panel)]">
            <span>{copy.openOnly}</span>
            <Switch
              checked={openOnly}
              onCheckedChange={(checked) => {
                changeFilter({ openOnly: checked });
              }}
              aria-label={copy.openOnlyLabel}
            />
          </label>

          <Button
            type="button"
            variant="outline"
            onClick={() => {
              listState.clearQuery();
              changeFilter(TASK_CENTER_DEFAULTS);
              setAssignedTo("");
            }}
            disabled={isFetching}
          >
            {pageCopy.common.clear}
          </Button>
        </div>
        {statusesQuery.error && (
          <LoadFailure
            error={statusesQuery.error}
            onRetry={() => void statusesQuery.refetch()}
            title={`${copy.loadStatusesError}: ${adminErrorMessage(statusesQuery.error, language) ?? ""}`}
          />
        )}
      </section>
      <SavedFilterControls
        screen="coordinator-tasks"
        actorId={identity?.data?.admin?.authUserId || undefined}
        buildPreset={() => {
          const params = new URLSearchParams();
          TASK_CENTER_ROUTE.write(params, filters, 1);
          return params.toString();
        }}
        onRestore={(preset) => {
          listState.clearQuery();
          changeFilter(
            TASK_CENTER_ROUTE.read(new URLSearchParams(preset), TASK_CENTER_DEFAULTS).filters,
          );
          setAssignedTo("");
        }}
      />

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6" aria-label={copy.summaryLabel}>
        {SUMMARY_ITEMS.map((item) => (
          <div
            key={item}
            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3"
          >
            <div className="text-xs font-medium text-[var(--color-text-muted)]">
              {copy.summary[item]}
            </div>
            <div className="text-2xl font-bold text-[var(--color-panel)]">
              {/* buildTaskCenterSummary seeds every bucket at 0, so a failed
                  tasksQuery reads as "genuinely nothing outstanding" unless
                  the error is shown here instead of the coerced count. */}
              {tasksQuery.isError ? STAT_UNAVAILABLE : summary[item]}
            </div>
          </div>
        ))}
      </section>

      <section>
        {!listState.hydrated && !tasksQuery.data && !tasksQuery.error ? (
          <p role="status">{pageCopy.common.loading}</p>
        ) : tasksQuery.error ? (
          <LoadFailure
            error={tasksQuery.error}
            onRetry={() => void tasksQuery.refetch()}
            title={`${copy.loadTasksError}: ${adminErrorMessage(tasksQuery.error, language) ?? ""}`}
          />
        ) : (
          <TaskPanel
            title={copy.tasks}
            subtitle={
              tasksQuery.isLoading ? pageCopy.common.loading : pageCopy.common.totalCount(total)
            }
            tasks={tasks}
            statuses={statuses}
            showCreateForm={false}
            emptyMessage={copy.empty}
            onChanged={async () => {
              await tasksQuery.refetch();
            }}
          />
        )}
      </section>

      <TablePager
        page={page}
        pageSize={TASK_CENTER_PAGE_SIZE}
        total={tasksQuery.isError ? undefined : total}
        onPageChange={setPage}
        busy={isFetching}
        label={copy.tasks}
        failed={tasksQuery.isError}
      />
    </div>
  );
}
