import type { AdminRole } from "../../../lib/admin/access";
import type { BacklogProgress } from "../../../lib/operations/backlogProgress";
import type {
  PersonalCollection,
  PersonalFollowupItem,
  PersonalWaitingItem,
  PersonalWorkOverview,
} from "../../../lib/operations/personalWork.server";
import type { TaskCard } from "../../../lib/operations/taskOverview.server";
import { taskCardTextFor } from "../../../lib/operations/taskCardText";
import { useAdminLanguage } from "../adminI18n";
import { useAdminPageCopy } from "../adminPageCopy";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminDateTime, formatAdminMoney } from "../i18n/format";
import { activityActionText, activityCopy } from "./activityCopy";
import { activityItemHref, waitingItemHref } from "./personalWorkHrefs";
import { orderTaskCards } from "./taskOverviewState";
import { personalWorkCopy } from "./personalWorkCopy";

export function PersonalWorkOverviewView({
  role,
  data,
  cards,
  progress,
}: {
  role: AdminRole;
  data: PersonalWorkOverview;
  cards: readonly TaskCard[];
  progress: BacklogProgress | null;
}) {
  const copy = useAdminCopy(personalWorkCopy);
  const activity = useAdminCopy(activityCopy);
  const { language } = useAdminLanguage();
  const { pageCopy } = useAdminPageCopy();
  const showAdoptionWork = role === "admin" || role === "staff";
  const urgent =
    data.urgentFollowups.state === "ready" && data.urgentFollowups.count > 0
      ? data.urgentFollowups
      : null;
  const attentionCards = orderTaskCards(cards).filter(
    (card) => card.metric.state === "ready" && card.metric.count > 0,
  );
  const hasUnavailableCards = cards.some((card) => card.metric.state === "unavailable");
  const hasAttention = Boolean(urgent) || attentionCards.length > 0;

  function waitingSubject(item: PersonalWaitingItem) {
    if (item.kind === "payment_pending" || item.kind === "sponsorship_proof_pending") {
      const provider = item.provider
        ? (copy.waitingProviders[item.provider as keyof typeof copy.waitingProviders] ??
          item.provider)
        : null;
      const amount =
        item.amountCents === null ? null : formatAdminMoney(item.amountCents / 100, language);
      return [provider, amount].filter(Boolean).join(" · ") || item.label;
    }
    if (item.kind === "followup_due" && item.at) {
      return `${item.label} · ${copy.due(formatAdminDateTime(item.at, language))}`;
    }
    return item.label;
  }

  function followupLine(item: PersonalFollowupItem) {
    const priority = item.priority
      ? (pageCopy.priority[item.priority as keyof typeof pageCopy.priority] ?? item.priority)
      : null;
    return (
      <>
        <a href={item.href} className="font-medium underline underline-offset-4">
          {item.title}
        </a>
        <span className="text-[var(--color-text-muted)]">
          {[priority, item.dueAt ? copy.due(formatAdminDateTime(item.dueAt, language)) : null]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </>
    );
  }

  function collectionState<T>(collection: PersonalCollection<T>) {
    return collection.state === "ready" ? null : (
      <p className="text-sm text-[var(--color-warning)]">{copy.unavailable}</p>
    );
  }

  return (
    <div className="space-y-5">
      {showAdoptionWork && (
        <section aria-labelledby="my-work-heading" className="space-y-3">
          <h2 id="my-work-heading" className="text-xl font-semibold text-[var(--color-panel)]">
            {copy.myWork}
          </h2>
          <div className="grid gap-3 lg:grid-cols-2">
            <article className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold text-[var(--color-panel)]">
                  {copy.myCases}
                </h3>
                <p className="shrink-0 rounded-full bg-[var(--color-primary-highlight)] px-2.5 py-0.5 text-sm font-bold tabular-nums text-[var(--color-primary)]">
                  {data.myCases.state === "ready" ? data.myCases.count : copy.unavailable}
                </p>
              </div>
              {collectionState(data.myCases)}
              {data.myCases.state === "ready" && data.myCases.count === 0 && (
                <p className="mt-2 text-sm text-[var(--color-text-muted)]">{copy.myCasesEmpty}</p>
              )}
              {data.myCases.state === "ready" && data.myCases.items.length > 0 && (
                <ul className="mt-3 space-y-2 text-sm">
                  {data.myCases.items.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-baseline gap-x-2">
                      <a href={item.href} className="font-medium underline underline-offset-4">
                        {item.applicantName}
                      </a>
                      <span className="text-[var(--color-text-muted)]">
                        {pageCopy.animalTypes[
                          item.animalType as keyof typeof pageCopy.animalTypes
                        ] ?? item.animalType}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {data.myCases.state === "ready" && data.myCases.count > data.myCases.items.length && (
                <a href="/admin/applications?owner=mine" className="mt-3 inline-flex underline">
                  {copy.openWorkspace}
                </a>
              )}
            </article>
            <article className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold text-[var(--color-panel)]">
                  {copy.myFollowups}
                </h3>
                <p className="shrink-0 rounded-full bg-[var(--color-primary-highlight)] px-2.5 py-0.5 text-sm font-bold tabular-nums text-[var(--color-primary)]">
                  {data.myFollowups.state === "ready" ? data.myFollowups.count : copy.unavailable}
                </p>
              </div>
              {collectionState(data.myFollowups)}
              {data.myFollowups.state === "ready" && data.myFollowups.count === 0 && (
                <p className="mt-2 text-sm text-[var(--color-text-muted)]">
                  {copy.myFollowupsEmpty}
                </p>
              )}
              {data.myFollowups.state === "ready" && data.myFollowups.items.length > 0 && (
                <ul className="mt-3 space-y-2 text-sm">
                  {data.myFollowups.items.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-baseline gap-x-2">
                      {followupLine(item)}
                    </li>
                  ))}
                </ul>
              )}
              {data.myFollowups.state === "ready" &&
                data.myFollowups.count > data.myFollowups.items.length && (
                  <a href="/admin/coordinator/tasks" className="mt-3 inline-flex underline">
                    {copy.openWorkspace}
                  </a>
                )}
            </article>
          </div>
        </section>
      )}

      <section aria-labelledby="waiting-on-me-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="waiting-on-me-heading"
            className="text-xl font-semibold text-[var(--color-panel)]"
          >
            {copy.waitingOnMe}
          </h2>
          <p className="shrink-0 rounded-full bg-[var(--color-primary-highlight)] px-2.5 py-0.5 text-sm font-bold tabular-nums text-[var(--color-primary)]">
            {data.waitingOnMe.state === "ready" ? data.waitingOnMe.count : copy.unavailable}
          </p>
        </div>
        {data.waitingOnMe.state === "unavailable" ? (
          <p role="alert" className="text-sm text-[var(--color-warning)]">
            {copy.waitingUnavailable}
          </p>
        ) : data.waitingOnMe.count === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">{copy.waitingEmpty}</p>
        ) : (
          <ul className="grid gap-2 lg:grid-cols-2">
            {data.waitingOnMe.items.map((item) => (
              <li key={`${item.kind}:${item.id}`}>
                <a
                  href={waitingItemHref(item)}
                  className="flex min-h-16 items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 hover:border-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                >
                  <span className="min-w-0">
                    <span className="block font-semibold text-[var(--color-panel)]">
                      {copy.waitingTitles[item.kind] ?? item.kind}
                    </span>
                    <span className="mt-0.5 block break-words text-sm text-[var(--color-text-muted)]">
                      {waitingSubject(item)}
                    </span>
                    <span className="mt-0.5 block text-xs text-[var(--color-text-muted)]">
                      {copy.waitingDescriptions[item.kind] ?? ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-medium text-[var(--color-primary)]">
                    {copy.waitingOpen}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="needs-attention-heading" className="space-y-3">
        <h2
          id="needs-attention-heading"
          className="text-xl font-semibold text-[var(--color-panel)]"
        >
          {copy.attention}
        </h2>
        {!hasAttention && !hasUnavailableCards && (
          <p className="text-sm text-[var(--color-text-muted)]">{copy.attentionEmpty}</p>
        )}
        {!hasAttention && hasUnavailableCards && (
          <p role="alert" className="text-sm text-[var(--color-warning)]">
            {copy.attentionUnavailable}
          </p>
        )}
        {hasAttention && (
          <ul className="grid gap-2 lg:grid-cols-2">
            {urgent && (
              <li className="rounded-lg border border-[var(--color-warning)] bg-[var(--color-warning-highlight)] p-4">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-semibold text-[var(--color-panel)]">
                    {copy.urgentFollowups}
                  </h3>
                  <span className="shrink-0 rounded-full bg-[var(--color-surface)] px-2.5 py-0.5 text-sm font-bold tabular-nums text-[var(--color-warning)]">
                    {urgent.count}
                  </span>
                </div>
                <ul className="mt-2 space-y-2 text-sm">
                  {urgent.items.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-baseline gap-x-2">
                      {followupLine(item)}
                    </li>
                  ))}
                </ul>
              </li>
            )}
            {attentionCards.map((card) => {
              const text = taskCardTextFor(card, language);
              const count = card.metric.state === "ready" ? card.metric.count : 0;
              return (
                <li
                  key={card.key}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3"
                >
                  <a
                    href={card.href}
                    className="font-medium text-[var(--color-panel)] underline-offset-4 hover:underline"
                  >
                    {text.label}
                  </a>
                  <span className="shrink-0 rounded-full bg-[var(--color-primary-highlight)] px-2.5 py-0.5 text-sm font-bold tabular-nums text-[var(--color-primary)]">
                    {count}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {hasAttention && hasUnavailableCards && (
          <p className="text-xs text-[var(--color-text-muted)]">{copy.attentionPartial}</p>
        )}
      </section>

      <section aria-labelledby="completed-today-heading" className="space-y-3">
        <h2
          id="completed-today-heading"
          className="text-xl font-semibold text-[var(--color-panel)]"
        >
          {copy.completedToday}
        </h2>
        {data.completedToday.state === "unavailable" ? (
          <p className="text-sm text-[var(--color-warning)]">{copy.completedUnavailable}</p>
        ) : data.completedToday.total === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">{copy.completedEmpty}</p>
        ) : (
          <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <p className="text-sm text-[var(--color-panel)]">
              {copy.completedTotal(data.completedToday.total)}
            </p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {data.completedToday.categories.map((category) => (
                <li
                  key={category.key}
                  className="rounded-full bg-[var(--color-surface-2)] px-3 py-1 text-sm"
                >
                  {copy.completedCategories[category.key]}: {category.count}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section aria-labelledby="recent-activity-heading" className="space-y-3">
        <h2
          id="recent-activity-heading"
          className="text-xl font-semibold text-[var(--color-panel)]"
        >
          {copy.recentActivity}
        </h2>
        {data.activityTrail.state === "unavailable" ? (
          <p role="alert" className="text-sm text-[var(--color-warning)]">
            {copy.activityUnavailable}
          </p>
        ) : data.activityTrail.items.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">{copy.activityEmpty}</p>
        ) : (
          <ol className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
            {data.activityTrail.items.map((item) => {
              const href = activityItemHref(item);
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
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
        )}
      </section>

      {progress && showAdoptionWork && (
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
    </div>
  );
}
