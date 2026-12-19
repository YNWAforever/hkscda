import { expect, test } from "bun:test";

import {
  BACKLOG_FOR_TASK_KEY,
  BACKLOG_PROGRESS_STORAGE_KEY,
  clearBacklogSkips,
  readBacklogProgress,
  readBacklogSkipped,
  rememberBacklogProgress,
} from "./backlogProgress";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
  };
}

test("remembers the last backlog with skipped items only for permitted roles", () => {
  const storage = memoryStorage();
  rememberBacklogProgress("photo-missing", {
    actorId: "staff-1",
    skipped: ["animal-1", "animal-2"],
    now: Date.parse("2026-12-18T09:00:00Z"),
    storage,
  });
  expect(readBacklogProgress("staff", "staff-1", storage)).toEqual({
    key: "photo-missing",
    href: "/admin?section=cat&missingPhoto=true&combined=true&backlog=photo",
    updatedAt: "2026-12-18T09:00:00.000Z",
    skipped: ["animal-1", "animal-2"],
  });
  expect(readBacklogProgress("treasurer", "staff-1", storage)).toBeNull();
  expect(readBacklogProgress("staff", "other-staff", storage)).toBeNull();
  expect(readBacklogSkipped("photo-missing", "staff-1", storage)).toEqual(["animal-1", "animal-2"]);
  expect(readBacklogSkipped("case-overdue", "staff-1", storage)).toEqual([]);
});

test("keeps skipped history for each queue and actor", () => {
  const storage = memoryStorage();
  rememberBacklogProgress("photo-missing", {
    actorId: "staff-1",
    skipped: ["animal-1"],
    storage,
  });
  rememberBacklogProgress("case-unassigned", {
    actorId: "staff-1",
    skipped: ["case-1"],
    storage,
  });
  expect(readBacklogSkipped("photo-missing", "staff-1", storage)).toEqual(["animal-1"]);
  clearBacklogSkips("case-unassigned", { actorId: "staff-1", storage });
  expect(readBacklogSkipped("case-unassigned", "staff-1", storage)).toEqual([]);
  expect(readBacklogSkipped("photo-missing", "staff-1", storage)).toEqual(["animal-1"]);
});

test("ignores unknown or malformed stored backlog progress", () => {
  const storage = memoryStorage();
  storage.setItem(`${BACKLOG_PROGRESS_STORAGE_KEY}.admin-1`, "not-json");
  expect(readBacklogProgress("admin", "admin-1", storage)).toBeNull();
  storage.setItem(
    `${BACKLOG_PROGRESS_STORAGE_KEY}.admin-1`,
    JSON.stringify({ actorId: "admin-1", lastKey: "unknown", updatedAt: "x", queues: {} }),
  );
  expect(readBacklogProgress("admin", "admin-1", storage)).toBeNull();
});

test("caps the remembered skipped list", () => {
  const storage = memoryStorage();
  rememberBacklogProgress("case-unassigned", {
    actorId: "admin-1",
    skipped: Array.from({ length: 130 }, (_, index) => `case-${index}`),
    storage,
  });
  expect(readBacklogSkipped("case-unassigned", "admin-1", storage)).toHaveLength(100);
  expect(readBacklogSkipped("case-unassigned", "admin-1", storage)[0]).toBe("case-30");
});

test("remembers payment and scheduled-content backlogs for their permitted roles", () => {
  const storage = memoryStorage();
  rememberBacklogProgress("payment-manual", {
    actorId: "treasurer-1",
    skipped: ["payment-1"],
    now: Date.parse("2026-12-19T02:00:00Z"),
    storage,
  });
  expect(readBacklogProgress("treasurer", "treasurer-1", storage)).toEqual({
    key: "payment-manual",
    href: "/admin/payments?backlog=payment",
    updatedAt: "2026-12-19T02:00:00.000Z",
    skipped: ["payment-1"],
  });
  expect(readBacklogProgress("staff", "treasurer-1", storage)).toBeNull();
  rememberBacklogProgress("content-scheduled", {
    actorId: "staff-1",
    storage,
    now: Date.parse("2026-12-19T02:00:00Z"),
  });
  expect(readBacklogProgress("staff", "staff-1", storage)?.href).toBe(
    "/admin/content?quality=scheduled&backlog=content",
  );
  expect(BACKLOG_FOR_TASK_KEY.payment_pending).toBe("payment-manual");
});
