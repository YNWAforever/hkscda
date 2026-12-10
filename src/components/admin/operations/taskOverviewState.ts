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
