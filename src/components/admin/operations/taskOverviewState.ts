import type { TaskCard } from "../../../lib/operations/taskOverview.server";

/**
 * Whether the task overview has nothing for this staff member to do: every queue was read and
 * every count is 0. A queue that could not be read is not "nothing to do", so its card still
 * shows. No cards at all means nothing was read (every role has queues), so it is not "nothing
 * to do" either.
 */
export function hasNoOpenTasks(cards: readonly TaskCard[]): boolean {
  return (
    cards.length > 0 &&
    cards.every((card) => card.metric.state === "ready" && card.metric.count === 0)
  );
}

function taskRank(card: TaskCard) {
  if (card.metric.state === "unavailable") return 1;
  return card.metric.count > 0 ? 0 : 2;
}

/** Actionable queues first, unreadable queues next, and confirmed empty queues last. */
export function orderTaskCards(cards: readonly TaskCard[]): TaskCard[] {
  return [...cards].sort((left, right) => {
    const rank = taskRank(left) - taskRank(right);
    if (rank !== 0) return rank;
    if (left.metric.state === "ready" && right.metric.state === "ready") {
      if (left.metric.count && right.metric.count) {
        const urgency = (card: TaskCard) =>
          card.key === "followup_overdue"
            ? 0
            : [
                  "adoption_unassigned",
                  "payment_pending",
                  "volunteer_pending",
                  "delivery_attention",
                ].includes(card.key)
              ? 1
              : 2;
        if (urgency(left) !== urgency(right)) return urgency(left) - urgency(right);
      }
      if (right.metric.count !== left.metric.count) return right.metric.count - left.metric.count;
      const leftOldest = left.metric.oldestAt ?? "";
      const rightOldest = right.metric.oldestAt ?? "";
      if (leftOldest !== rightOldest) return leftOldest.localeCompare(rightOldest);
    }
    return 0;
  });
}
