import type { AdminRole } from "../../../lib/admin/access";
import {
  BACKLOG_FOR_TASK_KEY,
  BACKLOG_TARGETS,
  type BacklogProgress,
} from "../../../lib/operations/backlogProgress";
import type {
  PersonalCollection,
  PersonalFollowupItem,
  PersonalWaitingItem,
  PersonalWorkOverview,
} from "../../../lib/operations/personalWork.server";
import { isFollowupDeferrable } from "../../../lib/operations/followupDeferral";
import type { TaskCard } from "../../../lib/operations/taskOverview.server";
import { taskCardTextFor } from "../../../lib/operations/taskCardText";
import { clearDashboardQueueSearch } from "../../../lib/operations/queueNavigation";
import { taskPreviewHref } from "../../../lib/operations/taskPreviewLinks";
import { Button } from "../../ui/button";
import { useAdminLanguage } from "../adminI18n";
import { useAdminPageCopy } from "../adminPageCopy";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminDateTime, formatAdminMoney } from "../i18n/format";
import { activityActionText, activityCopy } from "./activityCopy";
import { followupDeferralCopy } from "./followupDeferralCopy";
import { personalWorkCopy } from "./personalWorkCopy";
import { activityItemHref, waitingItemHref } from "./personalWorkHrefs";
import {
  buildDoNowEntries,
  doNowEntryHref,
  nextActionable,
  remainingTaskCards,
  uniqueTaskCards,
} from "./personalWorkQueue";
import { orderTaskCards } from "./taskOverviewState";
import {
  DeferReminderDialog,
  DeferredReminders,
  DeferralCompletionBar,
  ReturnedReminderNotices,
  type WorkDeferralController,
} from "./WorkDeferral";

export function PersonalWorkOverviewView({
  role,
  data,
  cards,
  progress,
  deferrals,
}: {
  role: AdminRole;
  data: PersonalWorkOverview;
  cards: readonly TaskCard[];
  progress: BacklogProgress | null;
  deferrals?: WorkDeferralController;
}) {
  const copy = useAdminCopy(personalWorkCopy);
  const activity = useAdminCopy(activityCopy);
  const deferCopy = useAdminCopy(followupDeferralCopy);
  const { language } = useAdminLanguage();
  const { pageCopy } = useAdminPageCopy();
  const showAdoptionWork = role === "admin" || role === "staff";
  const doNowEntries = buildDoNowEntries(data.urgentFollowups, data.waitingOnMe);
  const doNowFollowupIds = new Set(
    doNowEntries.flatMap((entry) =>
      entry.type === "urgent_followup" || entry.item.kind === "followup_due" ? [entry.item.id] : [],
    ),
  );
  const doNowCaseIds = new Set(
    doNowEntries.flatMap((entry) =>
      entry.type === "waiting" &&
      (entry.item.kind === "adoption_assignment" ||
        entry.item.kind === "adoption_approval" ||
        entry.item.kind === "case_review")
        ? [entry.item.id]
        : [],
    ),
  );
  const myCaseItems =
    data.myCases.state === "ready"
      ? data.myCases.items.filter((item) => !doNowCaseIds.has(item.id))
      : [];
  const myFollowupItems =
    data.myFollowups.state === "ready"
      ? data.myFollowups.items.filter((item) => !doNowFollowupIds.has(item.id))
      : [];
  const hasMyWorkItems = myCaseItems.length > 0 || myFollowupItems.length > 0;
  const otherCards = uniqueTaskCards(orderTaskCards(remainingTaskCards(cards, data.waitingOnMe)));
  const next = nextActionable(doNowEntries, otherCards);
  const otherCardKeys = new Set(otherCards.map((card) => card.key));
  const doNowHrefs = new Set(doNowEntries.map((entry) => doNowEntryHref(entry)));
  const hiddenFocusCards = uniqueTaskCards(
    cards.filter((card) => {
      if (otherCardKeys.has(card.key) || card.metric.state !== "ready" || card.metric.count < 1)
        return false;
      const key = BACKLOG_FOR_TASK_KEY[card.key];
      return Boolean(
        key &&
        BACKLOG_TARGETS[key].roles.includes(role) &&
        progress?.key !== key &&
        !doNowHrefs.has(BACKLOG_TARGETS[key].href),
      );
    }),
  );
  const resumeAvailable = Boolean(progress && BACKLOG_TARGETS[progress.key].roles.includes(role));
  const hasUnavailable =
    data.waitingOnMe.state === "unavailable" ||
    data.urgentFollowups.state === "unavailable" ||
    cards.some((card) => card.metric.state === "unavailable");
  const myWorkCounts =
    data.myCases.state === "ready" && data.myFollowups.state === "ready"
      ? { cases: data.myCases.count, followups: data.myFollowups.count }
      : null;
  const myWorkTotal = myWorkCounts ? myWorkCounts.cases + myWorkCounts.followups : null;
  const readyCards = cards.filter((card) => card.metric.state === "ready");
  const clearQueues = readyCards.filter(
    (card) => card.metric.state === "ready" && card.metric.count === 0,
  ).length;
  const openQueues = readyCards.length - clearQueues;
  const hasUnavailableCards = cards.some((card) => card.metric.state === "unavailable");

  function followupDetails(item: PersonalFollowupItem) {
    const priority = item.priority
      ? (pageCopy.priority[item.priority as keyof typeof pageCopy.priority] ?? item.priority)
      : null;
    return [priority, item.dueAt ? copy.due(formatAdminDateTime(item.dueAt, language)) : null]
      .filter(Boolean)
      .join(" · ");
  }

  function waitingSubject(item: PersonalWaitingItem) {
    if (item.kind === "payment_pending" || item.kind === "sponsorship_proof_pending") {
      const provider = item.provider
        ? (copy.waitingProviders[item.provider as keyof typeof copy.waitingProviders] ??
          item.provider)
        : null;
      const amount =
        item.amountCents === null ? null : formatAdminMoney(item.amountCents / 100, language);
      const details = [provider, amount].filter(Boolean).join(" · ") || item.label;
      return item.at
        ? `${details} · ${copy.since(formatAdminDateTime(item.at, language))}`
        : details;
    }
    if (item.kind === "followup_due" && item.at) {
      return `${item.label} · ${copy.due(formatAdminDateTime(item.at, language))}`;
    }
    return item.at
      ? `${item.label} · ${copy.since(formatAdminDateTime(item.at, language))}`
      : item.label;
  }

  function previewPresentation(
    key: TaskCard["key"],
    item: NonNullable<TaskCard["previews"]>[number],
  ) {
    let title = item.title?.trim() ?? "";
    const details: string[] = [];
    if (key === "media_failed") {
      title = item.kind === "content" ? copy.previewMedia.content : copy.previewMedia.animal;
    }
    if (!title) title = copy.previewFallback;
    if (item.amountCents !== null) {
      details.push(formatAdminMoney(item.amountCents / 100, language));
    }
    if (item.provider) {
      details.push(
        copy.waitingProviders[item.provider as keyof typeof copy.waitingProviders] ?? item.provider,
      );
    }
    if (item.subtitle) {
      const animalType = pageCopy.animalTypes[item.subtitle as keyof typeof pageCopy.animalTypes];
      const priority = pageCopy.priority[item.subtitle as keyof typeof pageCopy.priority];
      if (animalType) details.push(animalType);
      else if (key === "followup_overdue" && priority) details.push(priority);
      else if (key === "content_drafts" || key === "content_expired") {
        details.push(
          copy.previewContentStatuses[item.subtitle as keyof typeof copy.previewContentStatuses] ??
            item.subtitle,
        );
      } else if (key === "delivery_attention") {
        details.push(
          copy.previewDelivery[item.subtitle as keyof typeof copy.previewDelivery] ?? item.subtitle,
        );
      } else if (
        key !== "payment_pending" &&
        key !== "sponsorship_proof_pending" &&
        key !== "sponsorship_followup" &&
        key !== "media_failed"
      ) {
        details.push(item.subtitle);
      }
    }
    if (item.at) details.push(formatAdminDateTime(item.at, language));
    return { title, detail: details.filter(Boolean).join(" · ") };
  }

  function collectionState<T>(collection: PersonalCollection<T>) {
    return collection.state === "ready" ? null : (
      <p role="alert" className="text-sm text-[var(--color-warning)]">
        {copy.unavailable}
      </p>
    );
  }

  const nextTarget = next
    ? next.kind === "entry"
      ? {
          href: doNowEntryHref(next.entry),
          title:
            next.entry.type === "urgent_followup"
              ? next.entry.item.title
              : (copy.waitingTitles[next.entry.item.kind] ?? next.entry.item.kind),
          detail:
            next.entry.type === "urgent_followup"
              ? followupDetails(next.entry.item)
              : [waitingSubject(next.entry.item), copy.waitingDescriptions[next.entry.item.kind]]
                  .filter(Boolean)
                  .join(" · "),
        }
      : {
          href: next.card.href,
          title: taskCardTextFor(next.card, language).label,
          detail: taskCardTextFor(next.card, language).guidance,
        }
    : null;

  const myWorkSection = showAdoptionWork ? (
    <section aria-labelledby="my-work-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="my-work-heading" className="text-xl font-semibold text-[var(--color-panel)]">
          {copy.myWork}
        </h2>
        <p className="shrink-0 rounded-full bg-[var(--color-primary-highlight)] px-2.5 py-0.5 text-sm font-bold tabular-nums text-[var(--color-primary)]">
          {myWorkCounts
            ? copy.myWorkSummary(myWorkCounts.cases, myWorkCounts.followups)
            : copy.unavailable}
        </p>
      </div>
      {collectionState(data.myCases)}
      {collectionState(data.myFollowups)}
      {deferrals ? (
        <ReturnedReminderNotices
          items={deferrals.announcedReturns}
          onDismiss={deferrals.dismissReturn}
        />
      ) : null}
      {deferrals ? <DeferralCompletionBar controller={deferrals} /> : null}
      {myWorkTotal === 0 ? (
        <p className="text-sm text-[var(--color-text-muted)]">{copy.myWorkEmpty}</p>
      ) : !hasMyWorkItems ? (
        <p className="text-sm text-[var(--color-text-muted)]">{copy.myWorkAllShown}</p>
      ) : null}
      {hasMyWorkItems ? (
        <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
          {myCaseItems.map((item) => (
            <li key={`case:${item.id}`}>
              <a
                href={item.href}
                className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                <span className="min-w-0">
                  <span className="block font-medium text-[var(--color-panel)]">
                    {item.applicantName}
                  </span>
                  <span className="block text-xs text-[var(--color-text-muted)]">
                    {pageCopy.animalTypes[item.animalType as keyof typeof pageCopy.animalTypes] ??
                      item.animalType}{" "}
                    · {copy.since(formatAdminDateTime(item.createdAt, language))}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-medium text-[var(--color-primary)]">
                  {copy.actionContinueCase}
                </span>
              </a>
            </li>
          ))}
          {myFollowupItems.map((item) => {
            const eligible =
              item.canDefer === true || (item.canDefer === undefined && isFollowupDeferrable(item));
            return (
              <li
                key={`followup:${item.id}`}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"
              >
                <a
                  href={item.href}
                  className="flex min-h-14 min-w-0 flex-1 items-center justify-between gap-3 py-1 hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                >
                  <span className="min-w-0">
                    <span className="block font-medium text-[var(--color-panel)]">
                      {item.title}
                    </span>
                    <span className="block text-xs text-[var(--color-text-muted)]">
                      {followupDetails(item)}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-medium text-[var(--color-primary)]">
                    {copy.actionWorkFollowup}
                  </span>
                </a>
                {deferrals && eligible ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 shrink-0"
                    aria-label={deferCopy.actionAria(item.title)}
                    onClick={() => deferrals.openDialog(item)}
                  >
                    {deferCopy.action}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {(data.myCases.state === "ready" && data.myCases.count > myCaseItems.length) ||
      (data.myFollowups.state === "ready" && data.myFollowups.count > myFollowupItems.length) ? (
        <div className="flex flex-wrap gap-4 text-sm">
          {data.myCases.state === "ready" && data.myCases.count > myCaseItems.length && (
            <a href="/admin/applications?owner=mine" className="underline">
              {copy.allCases}
            </a>
          )}
          {data.myFollowups.state === "ready" &&
            data.myFollowups.count > myFollowupItems.length && (
              <a href="/admin/coordinator/tasks" className="underline">
                {copy.allFollowups}
              </a>
            )}
        </div>
      ) : null}
      <DeferredReminders
        collection={data.deferredFollowups ?? { state: "ready", count: 0, items: [] }}
        onRestore={(item) =>
          deferrals
            ? deferrals.restore({ id: item.id, title: item.title }, "list")
            : Promise.resolve(false)
        }
      />
    </section>
  ) : null;

  return (
    <>
      <div className="space-y-5">
        {cards.length > 0 && (
          <section
            aria-labelledby="clear-today-heading"
            className="space-y-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
          >
            <h2
              id="clear-today-heading"
              className="text-lg font-semibold text-[var(--color-panel)]"
            >
              {copy.clearToday}
            </h2>
            <p className="text-sm text-[var(--color-panel)]">
              {copy.clearTodaySummary(openQueues, clearQueues)}
            </p>
            {readyCards.length > 0 && (
              <progress
                className="h-2 w-full max-w-md"
                value={clearQueues}
                max={Math.max(1, readyCards.length)}
                aria-label={copy.clearTodayProgress}
              />
            )}
            {hasUnavailableCards && (
              <p role="status" className="text-xs text-[var(--color-warning)]">
                {copy.clearTodayUnavailable}
              </p>
            )}
          </section>
        )}
        <section aria-labelledby="start-next-heading" className="space-y-3">
          <h2 id="start-next-heading" className="text-xl font-semibold text-[var(--color-panel)]">
            {copy.startNext}
          </h2>
          {nextTarget ? (
            <article className="rounded-lg border border-[var(--color-primary)] bg-[var(--color-surface)] p-4">
              <p className="text-xs text-[var(--color-text-muted)]">{copy.startNextContext}</p>
              <h3 className="mt-1 text-lg font-semibold text-[var(--color-panel)]">
                {nextTarget.title}
              </h3>
              {nextTarget.detail && (
                <p className="mt-1 text-sm text-[var(--color-text-muted)]">{nextTarget.detail}</p>
              )}
              <a
                href={nextTarget.href}
                onClick={() => clearDashboardQueueSearch(nextTarget.href)}
                className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-[var(--color-primary)] px-4 text-sm font-semibold text-[var(--color-primary-foreground)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                {copy.startNextAction}
              </a>
            </article>
          ) : (
            <p className="text-sm text-[var(--color-text-muted)]">{copy.startNextEmpty}</p>
          )}
        </section>
        {resumeAvailable && progress && (
          <section aria-labelledby="continue-review-heading" className="space-y-3">
            <h2
              id="continue-review-heading"
              className="text-xl font-semibold text-[var(--color-panel)]"
            >
              {copy.continueReview}
            </h2>
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
              <a
                href={progress.href}
                className="inline-flex min-h-11 items-center font-semibold text-[var(--color-primary)] underline underline-offset-4"
              >
                {copy.continueAction(copy.backlogs[progress.key])}
              </a>
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                {copy.lastReviewed(formatAdminDateTime(progress.updatedAt, language))}
              </p>
            </div>
          </section>
        )}
        <section aria-labelledby="work-queue-heading" className="space-y-3">
          <h2 id="work-queue-heading" className="text-xl font-semibold text-[var(--color-panel)]">
            {copy.workQueue}
          </h2>
          {hasUnavailable && (
            <p role="alert" className="text-sm text-[var(--color-warning)]">
              {copy.queueUnavailable}
            </p>
          )}
          {doNowEntries.length === 0 && otherCards.length === 0 && !hasUnavailable && (
            <p className="text-sm text-[var(--color-text-muted)]">{copy.queueEmpty}</p>
          )}
          {doNowEntries.length > 0 && (
            <div aria-labelledby="do-now-heading" className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 id="do-now-heading" className="text-lg font-semibold text-[var(--color-panel)]">
                  {copy.doNow}
                </h3>
                <span className="shrink-0 rounded-full bg-[var(--color-primary-highlight)] px-2.5 py-0.5 text-sm font-bold tabular-nums text-[var(--color-primary)]">
                  {doNowEntries.length}
                </span>
              </div>
              <ul className="grid gap-2 lg:grid-cols-2">
                {doNowEntries.map((entry) =>
                  entry.type === "urgent_followup" ? (
                    <li key={`urgent:${entry.item.id}`}>
                      <article className="rounded-lg border border-[var(--color-warning)] bg-[var(--color-warning-highlight)] p-4">
                        <a
                          href={entry.item.href}
                          className="flex min-h-11 items-center justify-between gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                        >
                          <span className="min-w-0">
                            <span className="block font-semibold text-[var(--color-panel)]">
                              {entry.item.title}
                            </span>
                            <span className="mt-0.5 block text-sm text-[var(--color-text-muted)]">
                              {followupDetails(entry.item)}
                            </span>
                          </span>
                          <span className="shrink-0 text-sm font-medium text-[var(--color-primary)]">
                            {copy.waitingOpen}
                          </span>
                        </a>
                      </article>
                    </li>
                  ) : (
                    <li key={`waiting:${entry.item.kind}:${entry.item.id}`}>
                      <article className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
                        <a
                          href={waitingItemHref(entry.item)}
                          onClick={() => clearDashboardQueueSearch(waitingItemHref(entry.item))}
                          className="flex min-h-16 items-center justify-between gap-3 px-4 py-3 hover:border-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                        >
                          <span className="min-w-0">
                            <span className="block font-semibold text-[var(--color-panel)]">
                              {copy.waitingTitles[entry.item.kind] ?? entry.item.kind}
                            </span>
                            <span className="mt-0.5 block break-words text-sm text-[var(--color-text-muted)]">
                              {waitingSubject(entry.item)}
                            </span>
                            <span className="mt-0.5 block text-xs text-[var(--color-text-muted)]">
                              {copy.waitingDescriptions[entry.item.kind] ?? ""}
                            </span>
                          </span>
                          <span className="shrink-0 text-sm font-medium text-[var(--color-primary)]">
                            {copy.waitingOpen}
                          </span>
                        </a>
                      </article>
                    </li>
                  ),
                )}
              </ul>
            </div>
          )}
          {otherCards.length > 0 && (
            <div aria-labelledby="other-queues-heading" className="space-y-2">
              <h3
                id="other-queues-heading"
                className="text-lg font-semibold text-[var(--color-panel)]"
              >
                {copy.otherQueues}
              </h3>
              <ul className="grid gap-2 lg:grid-cols-2">
                {otherCards.map((card) => {
                  const text = taskCardTextFor(card, language);
                  const unavailable = card.metric.state === "unavailable";
                  const count = card.metric.state === "ready" ? card.metric.count : null;
                  const backlogKey = BACKLOG_FOR_TASK_KEY[card.key];
                  const backlog = backlogKey ? BACKLOG_TARGETS[backlogKey] : null;
                  return (
                    <li key={card.key}>
                      <article
                        className={
                          unavailable
                            ? "rounded-lg border border-[var(--color-warning)] bg-[var(--color-warning-highlight)] p-4"
                            : "rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
                        }
                      >
                        <a
                          href={card.href}
                          onClick={() => clearDashboardQueueSearch(card.href)}
                          className="flex min-h-11 items-start justify-between gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                        >
                          <span className="min-w-0">
                            <span className="block font-semibold text-[var(--color-panel)]">
                              {text.label}
                            </span>
                            <span className="mt-0.5 block text-sm text-[var(--color-text-muted)]">
                              {text.guidance}
                            </span>
                            {card.metric.state === "ready" && card.metric.oldestAt && (
                              <span className="mt-1 block text-xs font-medium text-[var(--color-text-muted)]">
                                {copy.oldest(formatAdminDateTime(card.metric.oldestAt, language))}
                              </span>
                            )}
                          </span>
                          <span
                            className={
                              unavailable
                                ? "shrink-0 rounded-full bg-[var(--color-surface)] px-2.5 py-0.5 text-sm font-bold tabular-nums text-[var(--color-warning)]"
                                : "shrink-0 rounded-full bg-[var(--color-primary-highlight)] px-2.5 py-0.5 text-sm font-bold tabular-nums text-[var(--color-primary)]"
                            }
                          >
                            {unavailable ? copy.unavailable : count}
                          </span>
                        </a>
                        {card.previews && card.previews.length > 0 && (
                          <ul
                            aria-label={copy.queuePreviews(text.label)}
                            className="mt-3 space-y-1 border-t border-[var(--color-border)] pt-2"
                          >
                            {card.previews.slice(0, 2).map((preview, index) => {
                              const href = taskPreviewHref(card.key, preview);
                              const presented = previewPresentation(card.key, preview);
                              const body = (
                                <>
                                  <span className="block truncate text-sm font-medium text-[var(--color-panel)]">
                                    {presented.title}
                                  </span>
                                  {presented.detail && (
                                    <span className="block break-words text-xs text-[var(--color-text-muted)]">
                                      {presented.detail}
                                    </span>
                                  )}
                                </>
                              );
                              return (
                                <li key={`${preview.id}:${index}`}>
                                  {href ? (
                                    <a
                                      href={href}
                                      onClick={() => clearDashboardQueueSearch(href)}
                                      className="block min-h-11 rounded-md px-1 py-1 hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                                    >
                                      {body}
                                    </a>
                                  ) : (
                                    <div className="px-1 py-1">{body}</div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                        {backlog && (
                          <a
                            href={backlog.href}
                            onClick={() => clearDashboardQueueSearch(backlog.href)}
                            className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-[var(--color-primary)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                          >
                            {copy.startFocus}
                          </a>
                        )}
                      </article>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {hiddenFocusCards.length > 0 && (
            <div
              aria-labelledby="more-focus-heading"
              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
            >
              <h3
                id="more-focus-heading"
                className="text-base font-semibold text-[var(--color-panel)]"
              >
                {copy.focusMoreQueues}
              </h3>
              <ul className="mt-2 flex flex-wrap gap-2">
                {hiddenFocusCards.map((card) => {
                  const backlogKey = BACKLOG_FOR_TASK_KEY[card.key]!;
                  const backlog = BACKLOG_TARGETS[backlogKey];
                  return (
                    <li key={card.key}>
                      <a
                        href={backlog.href}
                        onClick={() => clearDashboardQueueSearch(backlog.href)}
                        className="inline-flex min-h-11 items-center rounded-lg border border-[var(--color-border)] px-3 text-sm font-medium text-[var(--color-primary)] hover:bg-[var(--color-primary-highlight)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                      >
                        {copy.startFocus} · {taskCardTextFor(card, language).label}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>

        {myWorkSection}

        <section
          id="recent-activity"
          aria-labelledby="today-activity-heading"
          className="space-y-2"
        >
          <h2
            id="today-activity-heading"
            className="text-xl font-semibold text-[var(--color-panel)]"
          >
            {copy.todayActivity}
          </h2>
          {data.completedToday.state === "unavailable" ? (
            <p role="alert" className="text-sm text-[var(--color-warning)]">
              {copy.completedUnavailable}
            </p>
          ) : data.completedToday.total === 0 ? (
            <p className="text-sm text-[var(--color-text-muted)]">{copy.completedEmpty}</p>
          ) : (
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
              <p className="text-sm text-[var(--color-panel)]">
                {copy.completedTotal(data.completedToday.total)}
              </p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {data.completedToday.categories.map((category) => (
                  <li
                    key={category.key}
                    className="rounded-full bg-[var(--color-surface-2)] px-3 py-1 text-xs"
                  >
                    {copy.completedCategories[category.key]}: {category.count}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.activityTrail.state === "unavailable" ? (
            <p role="alert" className="text-sm text-[var(--color-warning)]">
              {copy.activityUnavailable}
            </p>
          ) : data.activityTrail.items.length === 0 ? (
            <p className="text-sm text-[var(--color-text-muted)]">{copy.activityEmpty}</p>
          ) : (
            <details className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-[var(--color-panel)]">
                {copy.recentActivityCount(data.activityTrail.items.length)}
              </summary>
              <ol className="mt-2 divide-y divide-[var(--color-border)]">
                {data.activityTrail.items.map((item) => {
                  const href = activityItemHref(item);
                  return (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                    >
                      <span className="min-w-0">
                        <span className="block font-medium text-[var(--color-panel)]">
                          {activityActionText(activity, item.action)}
                        </span>
                        <span className="block text-xs text-[var(--color-text-muted)]">
                          {formatAdminDateTime(item.occurredAt, language)}
                        </span>
                      </span>
                      {href && (
                        <a
                          href={href}
                          className="inline-flex min-h-11 shrink-0 items-center text-sm font-medium text-[var(--color-primary)] underline underline-offset-4"
                        >
                          {copy.activityOpen}
                        </a>
                      )}
                    </li>
                  );
                })}
              </ol>
            </details>
          )}
        </section>
      </div>
      {deferrals?.dialogItem ? (
        <DeferReminderDialog
          key={deferrals.dialogItem.id}
          item={deferrals.dialogItem}
          submitting={deferrals.submitting}
          onClose={deferrals.closeDialog}
          onSubmit={deferrals.submitDefer}
        />
      ) : null}
    </>
  );
}
