import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import type { AdminRole } from "../../../lib/admin/access";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  clearBacklogSkips,
  readBacklogSkipped,
  rememberBacklogProgress,
  type BacklogKey,
} from "../../../lib/operations/backlogProgress";
import { fetchCoordinatorJson } from "./api";
import {
  caseFocusAction,
  futureDueIso,
  oldestWaiting,
  type CaseFocusQueue,
} from "../../../lib/adoptions/caseFocus";
import type { AdoptionCaseSummary, CoordinatorTask } from "../../../lib/adoptions/types";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminDateTime } from "../i18n/format";
import { currentFocusQueueLinks } from "../../../lib/operations/focusQueue";
import { FOCUS_CURRENT_ITEM_ID, FocusCompletion } from "../FocusCompletion";
import { FocusShell, FocusStateMessage } from "../FocusShell";
import { LoadFailure } from "../LoadFailure";
import { CaseAssignment } from "./CaseAssignment";
import { caseFocusCopy } from "./caseFocusCopy";
import { caseRecordHref } from "./caseReturnState";

export type FocusItem = {
  id: string;
  title: string;
  subtitle: string;
  dateLabel: string;
  caseId: string | null;
};

export type CaseFocusViewProps = {
  queue: CaseFocusQueue;
  action: ReturnType<typeof caseFocusAction>;
  item: FocusItem | null;
  remaining: number;
  pending: boolean;
  message: string;
  completion?: { message: string; completedId: string; viewHref?: string } | null;
  backHref?: string;
  locationSearch?: string;
  canSkip: boolean;
  skippedCount: number;
  onAssign: () => void;
  onComplete: () => void;
  onReschedule: (iso: string) => void;
  onSkip: () => void;
  onRestart: () => void;
};

export function CaseFocusView({
  queue,
  action,
  item,
  remaining,
  pending,
  message,
  completion = null,
  backHref,
  locationSearch = "",
  canSkip,
  skippedCount,
  onAssign,
  onComplete,
  onReschedule,
  onSkip,
  onRestart,
}: CaseFocusViewProps) {
  const copy = useAdminCopy(caseFocusCopy);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [due, setDue] = useState("");
  const [dueError, setDueError] = useState("");
  const title = queue === "overdue" ? copy.overdueTitle : copy.unassignedTitle;
  const intro = queue === "overdue" ? copy.overdueIntro : copy.unassignedIntro;
  const listHref =
    queue === "overdue"
      ? "/admin/coordinator/tasks?due=overdue"
      : "/admin/applications?owner=unassigned";
  const hasNextItem = Boolean(completion && item && item.id !== completion.completedId);

  useEffect(() => {
    setScheduleOpen(false);
    setDue("");
    setDueError("");
  }, [item?.id]);

  return (
    <FocusShell
      backLabel={copy.dashboard}
      title={title}
      intro={action === "hidden" ? undefined : intro}
      remainingLabel={action !== "hidden" && item ? copy.remaining(remaining) : undefined}
      skippedCount={skippedCount}
      restartLabel={copy.restart}
      onRestart={onRestart}
    >
      {action === "hidden" ? (
        <FocusStateMessage kind="unavailable">{copy.unavailable}</FocusStateMessage>
      ) : (
        <>
          {message && (
            <p role="alert" className="text-sm text-[var(--color-error)]">
              {message}
            </p>
          )}
          {completion && (
            <FocusCompletion
              message={completion.message}
              focusKey={completion.completedId}
              nextTargetId={FOCUS_CURRENT_ITEM_ID}
              onNext={hasNextItem ? () => undefined : undefined}
              backHref={backHref}
              viewHref={completion.viewHref}
            />
          )}
          {item ? (
            <article
              id={hasNextItem ? FOCUS_CURRENT_ITEM_ID : undefined}
              tabIndex={hasNextItem ? -1 : undefined}
              className="space-y-4 rounded-lg border border-[var(--color-border)] p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            >
              <h2 className="text-xl font-semibold">{item.title}</h2>
              {item.subtitle && (
                <p className="text-sm text-[var(--color-text-muted)]">{item.subtitle}</p>
              )}
              <p className="text-sm text-[var(--color-text-muted)]">{item.dateLabel}</p>
              {action === "assign" && (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" disabled={pending} onClick={onAssign}>
                    {copy.assign}
                  </Button>
                </div>
              )}
              {action === "wait-for-admin" && (
                <div className="space-y-3">
                  <p>{copy.adminOnly}</p>
                  {canSkip && (
                    <Button type="button" variant="outline" onClick={onSkip}>
                      {copy.skip}
                    </Button>
                  )}
                </div>
              )}
              {action === "followup" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" disabled={pending} onClick={onComplete}>
                      {copy.complete}
                    </Button>
                    {!scheduleOpen && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={pending}
                        onClick={() => setScheduleOpen(true)}
                      >
                        {copy.reschedule}
                      </Button>
                    )}
                  </div>
                  {scheduleOpen && (
                    <form
                      className="space-y-3 rounded-lg border border-[var(--color-border)] p-4"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const iso = futureDueIso(due);
                        if (!iso) {
                          setDueError(copy.invalidDue);
                          return;
                        }
                        setDueError("");
                        setScheduleOpen(false);
                        onReschedule(iso);
                      }}
                    >
                      <Label htmlFor="case-focus-due">{copy.dueLabel}</Label>
                      <Input
                        id="case-focus-due"
                        type="datetime-local"
                        value={due}
                        onChange={(event) => setDue(event.target.value)}
                      />
                      {dueError && <p role="alert">{dueError}</p>}
                      <div className="flex flex-wrap gap-2">
                        <Button type="submit" disabled={pending}>
                          {copy.saveDue}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={pending}
                          onClick={() => {
                            setScheduleOpen(false);
                            setDueError("");
                          }}
                        >
                          {copy.cancel}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              )}
              {item.caseId && (
                <a
                  href={caseRecordHref(item.caseId, locationSearch, {
                    guided: true,
                    focusQueue: queue,
                  })}
                  className="inline-flex min-h-11 items-center font-semibold text-[var(--color-primary)] underline"
                >
                  {copy.continueCase}
                </a>
              )}
              <details className="rounded-lg border border-[var(--color-border)] p-4">
                <summary className="min-h-11 cursor-pointer font-medium">{copy.history}</summary>
                <div className="mt-3 flex flex-wrap gap-3">
                  {item.caseId && (
                    <a
                      href={caseRecordHref(item.caseId, locationSearch, {
                        guided: false,
                        focusQueue: queue,
                      })}
                      className="inline-flex min-h-11 items-center underline"
                    >
                      {copy.fullCase}
                    </a>
                  )}
                  <a href={listHref} className="inline-flex min-h-11 items-center underline">
                    {copy.openList}
                  </a>
                </div>
              </details>
            </article>
          ) : (
            <FocusStateMessage kind={remaining > 0 && skippedCount > 0 ? "skipped" : "empty"}>
              {remaining > 0 && skippedCount > 0 ? copy.pageSkipped : copy.empty}
            </FocusStateMessage>
          )}
        </>
      )}
    </FocusShell>
  );
}

function caseFocusItem(
  adoptionCase: AdoptionCaseSummary,
  createdAtLabel: string,
  copy: (typeof caseFocusCopy)["zh"],
): FocusItem {
  return {
    id: adoptionCase.id,
    title: adoptionCase.applicantName,
    subtitle: adoptionCase.requestedAnimalName
      ? copy.animal(adoptionCase.requestedAnimalName)
      : adoptionCase.animalType,
    dateLabel: copy.submitted(createdAtLabel),
    caseId: adoptionCase.id,
  };
}

function taskFocusItem(
  task: CoordinatorTask,
  dueLabel: string,
  copy: (typeof caseFocusCopy)["zh"],
): FocusItem {
  return {
    id: task.id,
    title: task.title,
    subtitle: task.adoptionCase?.applicantName ?? "",
    dateLabel: copy.due(dueLabel),
    caseId: task.adoptionCase?.id ?? null,
  };
}

export function CaseFocus({ queue }: { queue: CaseFocusQueue }) {
  const copy = useAdminCopy(caseFocusCopy);
  const { language } = useAdminLanguage();
  const queryClient = useQueryClient();
  const identity = useQuery(adminIdentityQueryOptions());
  const role: AdminRole | undefined = identity.data?.admin.role;
  const actorId = identity.data?.admin.authUserId ?? "";
  const action: ReturnType<typeof caseFocusAction> = role ? caseFocusAction(queue, role) : "hidden";
  const backlogKey: BacklogKey = queue === "unassigned" ? "case-unassigned" : "case-overdue";
  const [assigning, setAssigning] = useState<{
    item: AdoptionCaseSummary;
    actor: string;
  } | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  useEffect(() => {
    if (!actorId) {
      setSkipped([]);
      return;
    }
    const stored = readBacklogSkipped(backlogKey, actorId);
    setSkipped(stored);
    rememberBacklogProgress(backlogKey, { actorId, skipped: stored });
  }, [actorId, backlogKey]);
  const [message, setMessage] = useState("");
  const [completion, setCompletion] = useState<{
    message: string;
    completedId: string;
    viewHref?: string;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const locationSearch = typeof window === "undefined" ? "" : window.location.search;
  const queueLinks = currentFocusQueueLinks({
    pathname: queue === "unassigned" ? "/admin/applications" : "/admin/coordinator/tasks",
    search: queue === "unassigned" ? "?owner=unassigned" : "?due=overdue",
  });
  const casesQuery = useQuery({
    queryKey: ["adoption-case-focus", "unassigned", identity.data?.admin.id, skipped],
    enabled: queue === "unassigned" && role != null && role !== "treasurer",
    queryFn: async ({ signal }) => {
      const collected: AdoptionCaseSummary[] = [];
      let total = 0;
      for (let page = 1; page <= 5; page++) {
        const response = await fetchCoordinatorJson<{
          cases: AdoptionCaseSummary[];
          total: number;
        }>(`/api/admin/adoptions/cases?owner=unassigned&openOnly=true&page=${page}&pageSize=100`, {
          signal,
        });
        total = response.total;
        collected.push(...response.cases);
        if (
          response.cases.length === 0 ||
          collected.length >= total ||
          collected.some((candidate) => !skipped.includes(candidate.id))
        ) {
          break;
        }
      }
      return { cases: collected, total };
    },
  });
  const tasksQuery = useQuery({
    queryKey: ["adoption-case-focus", "overdue", identity.data?.admin.id],
    enabled: queue === "overdue" && role != null && role !== "treasurer",
    queryFn: ({ signal }) =>
      fetchCoordinatorJson<{ tasks: CoordinatorTask[]; total: number }>(
        "/api/admin/adoptions/tasks?due=overdue&openOnly=true&page=1&pageSize=25",
        { signal },
      ),
  });
  const activeQuery = queue === "unassigned" ? casesQuery : tasksQuery;
  const cases = casesQuery.data?.cases ?? [];
  const tasks = tasksQuery.data?.tasks ?? [];
  const oldestCase = oldestWaiting(
    cases.map((item) => ({ ...item, at: item.createdAt })),
    skipped,
  );
  const oldestTask = oldestWaiting(
    tasks.map((item) => ({ ...item, at: item.dueAt })),
    skipped,
  );
  const item: FocusItem | null =
    queue === "unassigned"
      ? oldestCase
        ? caseFocusItem(oldestCase, formatAdminDateTime(oldestCase.createdAt, language), copy)
        : null
      : oldestTask
        ? taskFocusItem(oldestTask, formatAdminDateTime(oldestTask.dueAt ?? "", language), copy)
        : null;
  const total = activeQuery.data?.total ?? 0;
  const skippedInQueue = skipped.filter((id) =>
    queue === "unassigned"
      ? cases.some((candidate) => candidate.id === id)
      : tasks.some((task) => task.id === id),
  ).length;
  const remaining = Math.max(item ? 1 : 0, total - skippedInQueue);
  const canSkip =
    queue === "unassigned" &&
    role === "staff" &&
    cases.some((candidate) => !skipped.includes(candidate.id) && candidate.id !== oldestCase?.id);

  useEffect(() => {
    setMessage("");
  }, [item?.id]);

  useEffect(() => {
    setMessage("");
    setCompletion(null);
    inFlight.current = false;
  }, [actorId, queue]);

  async function invalidate() {
    await Promise.all(
      [
        ["adoption-case-focus"],
        ["admin-task-overview"],
        ["adoption-cases"],
        ["adoption-case"],
        ["coordinator-tasks"],
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
  }

  if (identity.isLoading) {
    return (
      <p role="status" className="p-6">
        {copy.loading}
      </p>
    );
  }
  if (identity.error) {
    return <LoadFailure error={identity.error} onRetry={() => void identity.refetch()} />;
  }
  if (action !== "hidden" && activeQuery.isLoading) {
    return (
      <p role="status" className="p-6">
        {copy.loading}
      </p>
    );
  }
  if (action !== "hidden" && activeQuery.error) {
    return <LoadFailure error={activeQuery.error} onRetry={() => void activeQuery.refetch()} />;
  }

  async function updateTask(body: Record<string, string>) {
    if (!oldestTask || pending || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setMessage("");
    try {
      const completed = oldestTask;
      await fetchCoordinatorJson(
        `/api/admin/adoptions/tasks/${encodeURIComponent(oldestTask.id)}`,
        { method: "PATCH", body: JSON.stringify(body) },
      );
      setSkipped([]);
      rememberBacklogProgress(backlogKey, { actorId, skipped: [] });
      await invalidate();
      setCompletion({
        message: copy.followupSaved,
        completedId: completed.id,
        viewHref: completed.adoptionCase?.id
          ? caseRecordHref(completed.adoptionCase.id, locationSearch, {
              guided: true,
              focusQueue: queue,
            })
          : undefined,
      });
    } catch {
      setMessage(copy.failed);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <>
      <CaseFocusView
        queue={queue}
        action={action}
        item={item}
        remaining={remaining}
        pending={pending}
        message={message}
        completion={completion}
        backHref={queueLinks.filteredHref}
        locationSearch={locationSearch}
        canSkip={canSkip}
        skippedCount={skipped.length}
        onAssign={() => {
          if (!oldestCase || !identity.data?.admin.authUserId) return;
          setAssigning({ item: oldestCase, actor: identity.data.admin.authUserId });
        }}
        onSkip={() => {
          if (item) {
            setCompletion(null);
            const next = [...skipped, item.id].slice(-100);
            setSkipped(next);
            rememberBacklogProgress(backlogKey, { actorId, skipped: next });
          }
        }}
        onRestart={() => {
          setCompletion(null);
          setSkipped([]);
          clearBacklogSkips(backlogKey, { actorId });
        }}
        onComplete={() => void updateTask({ completedAt: new Date().toISOString() })}
        onReschedule={(iso) => void updateTask({ dueAt: iso })}
      />
      {assigning && (
        <CaseAssignment
          item={assigning.item}
          actor={assigning.actor}
          onClose={(saved) => {
            const assignedItem = assigning.item;
            setAssigning(null);
            if (saved) {
              setSkipped([]);
              rememberBacklogProgress("case-unassigned", { actorId, skipped: [] });
              setCompletion({
                message: copy.assignSaved,
                completedId: assignedItem.id,
                viewHref: caseRecordHref(assignedItem.id, locationSearch, {
                  guided: true,
                  focusQueue: "unassigned",
                }),
              });
              void invalidate();
            }
          }}
        />
      )}
    </>
  );
}
