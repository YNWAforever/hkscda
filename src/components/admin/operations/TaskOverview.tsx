import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";

import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import { fetchAdminJson } from "../../../lib/admin/http";
import type { TaskCard } from "../../../lib/operations/taskOverview.server";
import { taskCardTextFor } from "../../../lib/operations/taskCardText";
import { cn } from "../../../lib/utils";
import { useAdminLanguage } from "../adminI18n";
import { pickAdminCopy } from "../i18n/copy";
import { LoadFailure } from "../LoadFailure";
import { operationsCopy } from "./copy";
import { hasNoOpenTasks, orderTaskCards } from "./taskOverviewState";

export function TaskOverviewView({ cards }: { cards: TaskCard[] }) {
  const { language } = useAdminLanguage();
  const copy = pickAdminCopy(operationsCopy, language).guidance;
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
            <li key={card.key}>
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
                <Link
                  to={card.href}
                  className="mt-auto inline-flex min-h-11 items-center gap-1 pt-2 text-sm font-medium text-[var(--color-primary)] underline-offset-4 after:absolute after:inset-0 after:rounded-lg group-hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                >
                  <span className="sr-only">{text.label}: </span>
                  {copy.openWorkspace}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
              </article>
            </li>
          );
        })}
      </ul>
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
  const query = useQuery({
    queryKey: ["admin-task-overview", admin?.authUserId, admin?.role, admin?.status],
    queryFn: ({ signal }) =>
      fetchAdminJson<{ cards: TaskCard[] }>("/api/admin/task-overview", { signal }),
    enabled,
    staleTime: 30_000,
    gcTime: 5 * 60_000,
  });
  if (identity.isPending) return <p role="status">{copy.checkingIdentity}</p>;
  if (!enabled) return <p role="alert">{copy.identityUnconfirmed}</p>;
  if (query.isLoading) return <p role="status">{copy.loading}</p>;
  if (query.isError) {
    return (
      <LoadFailure
        error={query.error}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  return <TaskOverviewView cards={query.data?.cards ?? []} />;
}

/** The task overview page: heading, introduction and the cards. */
export function TaskOverviewPage() {
  const { language } = useAdminLanguage();
  const copy = pickAdminCopy(operationsCopy, language).page;
  return (
    <div className="space-y-5 p-4 sm:p-6">
      <h1 className="text-2xl font-bold">{copy.title}</h1>
      <p className="text-[var(--color-text-muted)]">{copy.description}</p>
      <TaskOverview />
    </div>
  );
}
