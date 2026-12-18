import type {
  PersonalCollection,
  PersonalFollowupItem,
  PersonalWaitingItem,
  PersonalWaitingKind,
} from "../../../lib/operations/personalWork.server";
import type { TaskCard } from "../../../lib/operations/taskOverview.server";

export type DoNowEntry =
  | { type: "urgent_followup"; item: PersonalFollowupItem }
  | { type: "waiting"; item: PersonalWaitingItem };

const TASK_COVERED_BY_WAITING: Partial<Record<PersonalWaitingKind, readonly TaskCard["key"][]>> = {
  adoption_assignment: ["adoption_unassigned"],
  followup_due: ["followup_overdue"],
  payment_pending: ["payment_pending"],
  sponsorship_proof_pending: ["sponsorship_proof_pending"],
};

/**
 * One ordered list for the dashboard's actionable items: urgent follow-ups first, then
 * the concrete waiting items. A follow-up that is both urgent and already waiting is
 * rendered once.
 */
export function buildDoNowEntries(
  urgentFollowups: PersonalCollection<PersonalFollowupItem>,
  waitingOnMe: PersonalCollection<PersonalWaitingItem>,
): DoNowEntry[] {
  const waitingItems = waitingOnMe.state === "ready" ? waitingOnMe.items : [];
  const waitingFollowupIds = new Set(
    waitingItems.filter((item) => item.kind === "followup_due").map((item) => item.id),
  );
  const entries: DoNowEntry[] = [];
  if (urgentFollowups.state === "ready") {
    for (const item of urgentFollowups.items) {
      if (waitingFollowupIds.has(item.id)) continue;
      entries.push({ type: "urgent_followup", item });
    }
  }
  for (const item of waitingItems) entries.push({ type: "waiting", item });
  return entries;
}

/**
 * Remaining queue cards: empty queues disappear, and a queue whose concrete items are
 * already shown in the prioritized list is not repeated as a second row.
 */
export function remainingTaskCards(
  cards: readonly TaskCard[],
  waitingOnMe: PersonalCollection<PersonalWaitingItem>,
): TaskCard[] {
  const covered = new Set<TaskCard["key"]>();
  if (waitingOnMe.state === "ready") {
    for (const item of waitingOnMe.items) {
      for (const key of TASK_COVERED_BY_WAITING[item.kind] ?? []) covered.add(key);
    }
  }
  return cards.filter(
    (card) =>
      card.metric.state === "unavailable" ||
      (card.metric.state === "ready" && card.metric.count > 0 && !covered.has(card.key)),
  );
}
