import { expect, test } from "bun:test";

import {
  caseFocusAction,
  caseFocusQueueFromSearch,
  futureDueIso,
  oldestWaiting,
} from "./caseFocus";

test("oldest waiting case is first and skips locally skipped items", () => {
  const items = [
    { id: "newer", at: "2026-12-02T10:00:00Z" },
    { id: "older", at: "2026-12-01T10:00:00Z" },
    { id: "no-date", at: null },
  ];
  expect(oldestWaiting(items)?.id).toBe("older");
  expect(oldestWaiting(items, ["older"])?.id).toBe("newer");
  expect(oldestWaiting(items, ["older", "newer"])).toBeNull();
});

test("assignment stays admin-only while staff and admins can handle overdue follow-ups", () => {
  expect(caseFocusAction("unassigned", "admin")).toBe("assign");
  expect(caseFocusAction("unassigned", "staff")).toBe("wait-for-admin");
  expect(caseFocusAction("overdue", "admin")).toBe("followup");
  expect(caseFocusAction("overdue", "staff")).toBe("followup");
  expect(caseFocusAction("unassigned", "treasurer")).toBe("hidden");
  expect(caseFocusAction("overdue", "treasurer")).toBe("hidden");
});

test("only the matching focused queue opens from its route", () => {
  expect(caseFocusQueueFromSearch("?owner=unassigned&backlog=case", ["unassigned"])).toBe(
    "unassigned",
  );
  expect(caseFocusQueueFromSearch("?due=overdue&backlog=case", ["overdue"])).toBe("overdue");
  expect(caseFocusQueueFromSearch("?owner=unassigned&backlog=case", ["overdue"])).toBeNull();
  expect(caseFocusQueueFromSearch("?owner=unassigned", ["unassigned"])).toBeNull();
  expect(caseFocusQueueFromSearch("?backlog=photo&owner=unassigned", ["unassigned"])).toBeNull();
});

test("rescheduling requires a valid future date", () => {
  const now = Date.parse("2026-12-18T08:00:00Z");
  expect(futureDueIso("", now)).toBeNull();
  expect(futureDueIso("not-a-date", now)).toBeNull();
  expect(futureDueIso("2026-12-18T07:59", now)).toBeNull();
  expect(futureDueIso("2026-12-19T10:30", now)).toBe(new Date("2026-12-19T10:30").toISOString());
});
