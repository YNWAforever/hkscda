import { expect, test } from "bun:test";

import type {
  PersonalCollection,
  PersonalFollowupItem,
  PersonalWaitingItem,
} from "../../../lib/operations/personalWork.server";
import type { TaskCard } from "../../../lib/operations/taskOverview.server";
import {
  buildDoNowEntries,
  doNowEntryHref,
  nextActionable,
  remainingTaskCards,
  uniqueTaskCards,
} from "./personalWorkQueue";

const followup = (id: string): PersonalFollowupItem => ({
  id,
  caseId: "case-1",
  title: `Follow-up ${id}`,
  dueAt: "2026-12-18T01:00:00Z",
  priority: "urgent",
  href: "/admin/applications/case-1?workflow=case",
});

const waiting = (kind: PersonalWaitingItem["kind"], id: string): PersonalWaitingItem => ({
  kind,
  id,
  label: "Fixture",
  at: "2026-12-17T08:00:00Z",
  amountCents: null,
  provider: null,
});

const ready = <T>(items: T[]): PersonalCollection<T> => ({
  state: "ready",
  count: items.length,
  items,
});

const card = (key: TaskCard["key"], count: number): TaskCard => ({
  key,
  label: key,
  guidance: key,
  href: "/admin/tasks",
  metric: { state: "ready", count, oldestAt: null },
});

test("do-now entries render an urgent follow-up once when it is also waiting", () => {
  const entries = buildDoNowEntries(
    ready([followup("task-1"), followup("task-2")]),
    ready([waiting("followup_due", "task-2"), waiting("adoption_assignment", "case-1")]),
  );
  expect(entries.map((entry) => `${entry.type}:${entry.item.id}`)).toEqual([
    "urgent_followup:task-1",
    "waiting:task-2",
    "waiting:case-1",
  ]);
});

test("other queues drop empty cards and queues already shown as concrete items", () => {
  const cards = [
    card("adoption_unassigned", 5),
    card("followup_overdue", 4),
    card("content_drafts", 0),
    card("animal_missing_photo", 3),
    {
      ...card("media_failed", 0),
      metric: { state: "unavailable" as const },
    },
  ];
  const remaining = remainingTaskCards(
    cards,
    ready([waiting("adoption_assignment", "case-1"), waiting("followup_due", "task-1")]),
  );
  expect(remaining.map((item) => item.key)).toEqual(["animal_missing_photo", "media_failed"]);
});

test("deduplicates queue destinations and picks the next actionable item", () => {
  const entries = buildDoNowEntries(
    ready([followup("task-1")]),
    ready([waiting("adoption_assignment", "case-1")]),
  );
  expect(entries.map((entry) => doNowEntryHref(entry))).toEqual([
    "/admin/applications/case-1?workflow=case",
    "/admin/applications/case-1?workflow=case",
  ]);
  expect(nextActionable(entries, [])).toEqual({ kind: "entry", entry: entries[0] });

  const first = { ...card("animal_missing_photo", 3), href: "/admin/animals?missing" };
  const duplicate = { ...card("content_drafts", 2), href: "/admin/animals?missing#extra" };
  const other = { ...card("payment_pending", 1), href: "/admin/payments" };
  expect(uniqueTaskCards([first, duplicate, other]).map((item) => item.key)).toEqual([
    "animal_missing_photo",
    "payment_pending",
  ]);
  expect(nextActionable([], [duplicate, other])).toEqual({ kind: "card", card: duplicate });
  expect(nextActionable([], [card("content_drafts", 0)])).toBeNull();
});
