import { describe, expect, test } from "bun:test";

import {
  buildSavedViewHref,
  isPinnedView,
  readPinnedViews,
  removePinnedView,
  sanitizeSavedViewPreset,
  writePinnedView,
  type PinnedViewStorage,
} from "./savedViewCatalog";

function memoryStorage(): PinnedViewStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

describe("saved view presets", () => {
  test("keep only allow-listed filter fields and drop search, paging and record ids", () => {
    expect(
      sanitizeSavedViewPreset(
        "content",
        "status=draft&type=event&q=private&page=4&id=00000000-0000-4000-8000-000000000001&status=published",
      ),
    ).toBe("status=draft&type=event");
    expect(
      sanitizeSavedViewPreset(
        "animals-cat",
        "status=available&q=private&page=3&missingPhoto=true&unknown=x",
      ),
    ).toBe("status=available&missingPhoto=true");
    expect(
      sanitizeSavedViewPreset(
        "adoption-cases",
        "owner=unassigned&q=private&status=not-a-uuid&overdue=true",
      ),
    ).toBe("owner=unassigned&overdue=true");
  });

  test("builds safe screen links with the screen's required view", () => {
    expect(buildSavedViewHref("payments", "pstatus=pending&q=private")).toBe(
      "/admin/payments?view=records&pstatus=pending",
    );
    expect(buildSavedViewHref("volunteer-tasks", "pending_scope=overdue")).toBe(
      "/admin/volunteers/tasks?pending_scope=overdue",
    );
    expect(buildSavedViewHref("content", "q=private")).toBe("/admin/content");
  });
});

describe("pinned views", () => {
  test("persists, overwrites and removes one pin per screen per actor", () => {
    const storage = memoryStorage();
    expect(writePinnedView("content", "a1", "status=draft&q=private", { storage, now: 1 })).toBe(
      true,
    );
    expect(writePinnedView("payments", "a1", "pstatus=pending", { storage, now: 2 })).toBe(true);
    expect(readPinnedViews("admin", "a1", storage)).toEqual([
      { screen: "payments", preset: "pstatus=pending", pinnedAt: new Date(2).toISOString() },
      { screen: "content", preset: "status=draft", pinnedAt: new Date(1).toISOString() },
    ]);
    expect(readPinnedViews("admin", "a2", storage)).toEqual([]);
    expect(isPinnedView("content", "a1", storage)).toBe(true);
    expect(writePinnedView("content", "a1", "status=published", { storage, now: 3 })).toBe(true);
    expect(isPinnedView("content", "a1", storage)).toBe(true);
    expect(readPinnedViews("admin", "a1", storage)[0]).toMatchObject({
      screen: "content",
      preset: "status=published",
    });
    expect(removePinnedView("content", "a1", storage)).toBe(true);
    expect(isPinnedView("content", "a1", storage)).toBe(false);
    expect(readPinnedViews("admin", "a1", storage)).toEqual([
      { screen: "payments", preset: "pstatus=pending", pinnedAt: new Date(2).toISOString() },
    ]);
  });

  test("filters pins by role and allows a default view to be pinned", () => {
    const storage = memoryStorage();
    writePinnedView("media" as never, "a1", "", { storage });
    writePinnedView("content", "a1", "", { storage, now: 1 });
    writePinnedView("payments", "a1", "", { storage, now: 2 });
    expect(readPinnedViews("treasurer", "a1", storage).map((view) => view.screen)).toEqual([
      "payments",
    ]);
    expect(readPinnedViews("staff", "a1", storage).map((view) => view.screen)).toEqual([
      "payments",
      "content",
    ]);
  });

  test("rejects unavailable storage without throwing", () => {
    const blocked: PinnedViewStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readPinnedViews("admin", "a1", blocked)).toEqual([]);
    expect(writePinnedView("content", "a1", "status=draft", { storage: blocked })).toBe(false);
    expect(removePinnedView("content", "a1", blocked)).toBe(false);
  });
});
