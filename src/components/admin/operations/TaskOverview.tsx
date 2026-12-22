import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";

import type { AdminRole } from "../../../lib/admin/access";
import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import { readBacklogProgress, type BacklogProgress } from "../../../lib/operations/backlogProgress";
import {
  unavailablePersonalWork,
  type PersonalWorkOverview,
} from "../../../lib/operations/personalWork.server";
import type { TaskCard } from "../../../lib/operations/taskOverview.server";
import { taskCardTextFor } from "../../../lib/operations/taskCardText";
import { clearDashboardQueueSearch } from "../../../lib/operations/queueNavigation";
import { taskOverviewQueryOptions } from "../../../lib/operations/taskOverviewQuery";
import { cn } from "../../../lib/utils";
import { useAdminLanguage } from "../adminI18n";
import { failureClass } from "../failureClass";
import { pickAdminCopy } from "../i18n/copy";
import { LoadFailure } from "../LoadFailure";
import { PinnedViewsSection } from "../PinnedViewsSection";
import { operationsCopy } from "./copy";
import { personalWorkCopy } from "./personalWorkCopy";
import { PersonalWorkOverviewView } from "./PersonalWorkOverviewView";
import { TeamCoverageSection } from "./TeamCoverage";
import { useWorkDeferralController } from "./WorkDeferral";
import { AdminCatchUpCard } from "./AdminCatchUpCard";
import { StartHereCard } from "../onboarding/StartHereCard";
import { hasNoOpenTasks, orderTaskCards } from "./taskOverviewState";

export function TaskOverviewView({ cards }: { cards: TaskCard[] }) {
  const { language } = useAdminLanguage();
  const copy = pickAdminCopy(operationsCopy, language).guidance;
  const shortcuts = pickAdminCopy(operationsCopy, language).shortcuts;
  const [showEmpty, setShowEmpty] = useState(false);
  const hasEmpty = cards.some((card) => card.metric.state === "ready" && !card.metric.count);
  // Every queue read and empty: one "nothing to do" instead of a card per empty queue.
  if (hasNoOpenTasks(cards)) {
    return (
      <section
        aria-labelledby="task-guidance-title"
        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5"
      >
        <h2 id="task-guidance-title" className="text-xl font-semibold text-[var(--color-panel)]">
          {copy.nothingToDo}
        </h2>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">{copy.nothingToDoDetail}</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="task-guidance-title">
      <h2 id="task-guidance-title" className="text-xl font-semibold text-[var(--color-panel)]">
        {copy.heading}
      </h2>
      {/* The queues are independent, so they are a list, not a numbered sequence. */}
      <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {orderTaskCards(cards).map((card) => {
          // The server sends zh-HK text; the card key finds the text in the active language, and an
          // unknown key (version skew after a deploy) falls back to the server text.
          const text = taskCardTextFor(card, language);
          const unavailable = card.metric.state === "unavailable";
          const empty = card.metric.state === "ready" && card.metric.count === 0;
          return (
            <li key={card.key} hidden={empty && !showEmpty}>
              <article
                className={cn(
                  "group relative flex h-full flex-col rounded-lg border p-4 transition-colors",
                  unavailable
                    ? "border-[var(--color-warning)] bg-[var(--color-warning-highlight)]"
                    : empty
                      ? "border-[var(--color-border)] bg-[var(--color-surface)]"
                      : "border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-primary)]",
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-base font-semibold text-[var(--color-panel)]">
                    {text.label}
                  </h3>
                  <p
                    className={cn(
                      "shrink-0 rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums",
                      unavailable
                        ? "bg-[var(--color-surface)] text-[var(--color-warning)]"
                        : empty
                          ? "bg-[var(--color-surface-2)] text-[var(--color-text-muted)]"
                          : "bg-[var(--color-primary-highlight)] text-[var(--color-primary)]",
                    )}
                    role="status"
                  >
                    {card.metric.state === "ready" ? card.metric.count : copy.unavailable}
                  </p>
                </div>
                <p className="mt-2 text-sm text-[var(--color-text-muted)]">{text.guidance}</p>
                {card.metric.state === "ready" && card.metric.count > 0 && card.metric.oldestAt ? (
                  <p className="mt-2 text-xs font-medium text-[var(--color-text-muted)]">
                    {copy.oldest(card.metric.oldestAt)}
                  </p>
                ) : null}
                <a
                  href={card.href}
                  onClick={() => clearDashboardQueueSearch(card.href)}
                  className="mt-auto inline-flex min-h-11 items-center gap-1 pt-2 text-sm font-medium text-[var(--color-primary)] underline-offset-4 after:absolute after:inset-0 after:rounded-lg group-hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                >
                  <span className="sr-only">{text.label}: </span>
                  {copy.openWorkspace}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </a>
              </article>
            </li>
          );
        })}
      </ul>
      {hasEmpty && (
        <label className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={showEmpty}
            onChange={(event) => setShowEmpty(event.target.checked)}
          />
          {shortcuts.empty}
        </label>
      )}
    </section>
  );
}

export function TaskOverview() {
  const { language } = useAdminLanguage();
  const copy = pickAdminCopy(operationsCopy, language).states;
  const identity = useQuery(adminIdentityQueryOptions());
  const admin = identity.data?.admin;
  // The identity already confirmed stays confirmed when a background refetch of it fails (a
  // refocused tab during a network blip): `isError` with data on hand replaced every card with
  // "could not confirm an active staff account". An account refused outright is signed out by
  // the session watcher; the task API still checks the role on every read.
  const enabled = admin?.status === "active";
  const query = useQuery(taskOverviewQueryOptions(admin));
  const [progress, setProgress] = useState<BacklogProgress | null>(null);
  const actorId = admin?.authUserId;
  const actorRole = admin?.role;
  useEffect(() => {
    setProgress(actorId && actorRole ? readBacklogProgress(actorRole, actorId) : null);
  }, [actorId, actorRole]);
  if (identity.isPending) return <p role="status">{copy.checkingIdentity}</p>;
  if (!enabled) return <p role="alert">{copy.identityUnconfirmed}</p>;
  const retry = () => void query.refetch();
  const failure = failureClass(query.error);
  const accessFailed = query.isError && (failure === "session" || failure === "forbidden");
  const loadFailure = query.isError ? (
    <LoadFailure
      error={query.error}
      onRetry={retry}
      retrying={query.isFetching}
      title={
        query.data && !accessFailed ? pickAdminCopy(personalWorkCopy, language).stale : undefined
      }
    />
  ) : null;
  if (accessFailed) return loadFailure;
  const actions = pickAdminCopy(operationsCopy, language).shortcuts;
  const links = [
    ...(admin.role === "treasurer"
      ? [[actions.transfers, "/admin?section=payments#unmatched-transfers"]]
      : [
          [actions.mine, "/admin/applications?owner=mine"],
          [actions.cases, "/admin/applications"],
          [actions.intake, "/admin/coordinator/intake"],
          admin.role === "admin"
            ? [actions.transfers, "/admin?section=payments#unmatched-transfers"]
            : [actions.volunteers, "/admin/volunteers"],
        ]),
    [actions.actionCenter, "/admin/operations"],
  ];
  return (
    <>
      <nav className="flex flex-wrap gap-2" aria-label={actions.heading}>
        {links.map(([label, href]) => (
          <a
            key={href}
            href={href}
            onClick={() => clearDashboardQueueSearch(href)}
            className="inline-flex min-h-11 items-center rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-sm font-medium hover:bg-[var(--color-primary-highlight)]"
          >
            {label}
          </a>
        ))}
      </nav>
      <PinnedViewsSection role={admin.role} actorId={admin.authUserId} />
      {query.isLoading && <p role="status">{copy.loading}</p>}
      {loadFailure}
      {query.data && (
        <PersonalWorkPanel
          key={`${admin.authUserId}:${admin.role}`}
          actorId={admin.authUserId}
          role={admin.role}
          data={query.data.personal ?? unavailablePersonalWork(admin.role)}
          cards={query.data.cards}
          progress={progress}
          onRetry={query.isError ? undefined : retry}
          retrying={query.isFetching}
        />
      )}
      <TeamCoverageSection admin={admin} />
    </>
  );
}

function PersonalWorkPanel({
  actorId,
  role,
  data,
  cards,
  progress,
  onRetry,
  retrying,
}: {
  actorId: string;
  role: AdminRole;
  data: PersonalWorkOverview;
  cards: readonly TaskCard[];
  progress: BacklogProgress | null;
  onRetry?: () => void;
  retrying: boolean;
}) {
  const deferrals = useWorkDeferralController(
    actorId,
    data.returnedFollowups ?? { state: "ready", count: 0, items: [] },
  );
  return (
    <PersonalWorkOverviewView
      role={role}
      data={data}
      cards={cards}
      progress={progress}
      deferrals={deferrals}
      onRetry={onRetry}
      retrying={retrying}
    />
  );
}

/** The task overview page: heading, introduction and the cards. */
export function TaskOverviewPage() {
  const { language } = useAdminLanguage();
  const copy = pickAdminCopy(operationsCopy, language).page;
  return (
    <div className="space-y-5 p-4 sm:p-6">
      <h1 className="text-2xl font-bold">{copy.title}</h1>
      <p className="text-[var(--color-text-muted)]">{copy.description}</p>
      <StartHereCard />
      <AdminCatchUpCard />
      <TaskOverview />
    </div>
  );
}
