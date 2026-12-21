import { describe, expect, test } from "bun:test";

import {
  buildSavedViewHref,
  defaultPinnedView,
  findPinnedView,
  movePinnedView,
  pinView,
  readActorPinnedViews,
  readPinnedViews,
  removePinnedView,
  renamePinnedView,
  sanitizeSavedViewPreset,
  setDefaultPinnedView,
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
    expect(
      sanitizeSavedViewPreset(
        "adoption-cases",
        "owner=user&ownerUser=00000000-0000-4000-8000-000000000001&overdue=true&q=private",
      ),
    ).toBe("owner=user&ownerUser=00000000-0000-4000-8000-000000000001&overdue=true");
    expect(
      sanitizeSavedViewPreset("adoption-cases", "owner=user&ownerUser=not-a-uuid&overdue=true"),
    ).toBe("owner=user&overdue=true");
    expect(
      sanitizeSavedViewPreset(
        "supporters",
        "owner=user&ownerUser=00000000-0000-4000-8000-000000000001&q=private",
      ),
    ).toBe("owner=user&ownerUser=00000000-0000-4000-8000-000000000001");
    expect(
      sanitizeSavedViewPreset(
        "sponsorship-pledges",
        "status=needs_followup&owner=unassigned&q=private",
      ),
    ).toBe("status=needs_followup&owner=unassigned");
    expect(
      sanitizeSavedViewPreset(
        "coordinator-animals",
        "status=available&positionId=not-a-uuid&type=cat&groupBy=position",
      ),
    ).toBe("status=available&type=cat&groupBy=position");
    expect(
      sanitizeSavedViewPreset(
        "coordinator-animals",
        "status=available&positionId=00000000-0000-4000-8000-000000000001&type=cat",
      ),
    ).toBe("status=available&positionId=00000000-0000-4000-8000-000000000001&type=cat");
    expect(
      sanitizeSavedViewPreset("content-review", "review_kind=animal&review_quality=all&q=private"),
    ).toBe("review_kind=animal&review_quality=all");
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
  test("keeps multiple named views per screen with exact pin identity", () => {
    const storage = memoryStorage();
    const draft = pinView("content", "a1", "status=draft&q=private", { storage, now: 1 });
    const published = pinView("content", "a1", "status=published", { storage, now: 2 });
    expect(draft).toMatchObject({
      id: "content:status=draft",
      name: null,
      isDefault: true,
    });
    expect(published).toMatchObject({
      id: "content:status=published",
      isDefault: false,
    });
    expect(findPinnedView("content", "status=draft&type=event", "a1", storage)).toBeNull();
    expect(findPinnedView("content", "q=private&status=draft", "a1", storage)?.id).toBe(draft?.id);
    expect(readPinnedViews("admin", "a1", storage).map((view) => view.id)).toEqual([
      "content:status=published",
      "content:status=draft",
    ]);
    expect(readActorPinnedViews("a1", storage)).toHaveLength(2);
  });

  test("renames, reorders within a screen and moves the default", () => {
    const storage = memoryStorage();
    const first = pinView("content", "a1", "status=draft", { storage, now: 1 })!;
    const second = pinView("content", "a1", "status=published", { storage, now: 2 })!;
    const payments = pinView("payments", "a1", "pstatus=pending", { storage, now: 3 })!;

    expect(renamePinnedView(first.id, "  My drafts  ", "a1", storage)).toBe(true);
    expect(findPinnedView("content", "status=draft", "a1", storage)?.name).toBe("My drafts");

    expect(movePinnedView(second.id, "down", "a1", storage)).toBe(true);
    expect(readActorPinnedViews("a1", storage).map((view) => view.id)).toEqual([
      payments.id,
      first.id,
      second.id,
    ]);
    expect(movePinnedView(second.id, "down", "a1", storage)).toBe(false);

    expect(setDefaultPinnedView(second.id, "a1", storage)).toBe(true);
    const views = readActorPinnedViews("a1", storage);
    expect(defaultPinnedView("content", views)?.id).toBe(second.id);
    expect(views.filter((view) => view.screen === "content" && view.isDefault)).toHaveLength(1);
    expect(views.find((view) => view.screen === "payments")?.isDefault).toBe(true);
  });

  test("migrates the legacy one-pin-per-screen storage format", () => {
    const storage = memoryStorage();
    storage.setItem(
      "hkscda.admin.pinned-views.a1",
      JSON.stringify({
        actorId: "a1",
        views: [
          { screen: "content", preset: "status=draft&q=private", pinnedAt: "2026-01-01" },
          { screen: "payments", preset: "pstatus=pending", pinnedAt: "2026-01-02" },
        ],
      }),
    );
    expect(readActorPinnedViews("a1", storage)).toEqual([
      {
        id: "content:status=draft",
        screen: "content",
        preset: "status=draft",
        name: null,
        isDefault: true,
        pinnedAt: "2026-01-01",
      },
      {
        id: "payments:pstatus=pending",
        screen: "payments",
        preset: "pstatus=pending",
        name: null,
        isDefault: true,
        pinnedAt: "2026-01-02",
      },
    ]);
  });

  test("bounds per-screen pins and removes by id without touching another screen", () => {
    const storage = memoryStorage();
    const ids: string[] = [];
    for (const preset of [
      "status=draft",
      "status=published",
      "status=archived",
      "type=event",
      "status=draft&type=event",
    ]) {
      const view = pinView("content", "a1", preset, { storage });
      expect(view).not.toBeNull();
      ids.push(view!.id);
    }
    expect(pinView("content", "a1", "type=report", { storage })).toBeNull();
    const payments = pinView("payments", "a1", "pstatus=pending", { storage })!;
    expect(removePinnedView(ids[0], "a1", storage)).toBe(true);
    expect(removePinnedView(payments.id, "a1", storage)).toBe(true);
    expect(readActorPinnedViews("a1", storage)).toHaveLength(4);
    expect(removePinnedView("missing", "a1", storage)).toBe(false);
  });

  test("filters pins by role and keeps storage failures non-throwing", () => {
    const storage = memoryStorage();
    pinView("content", "a1", "", { storage, now: 1 });
    pinView("payments", "a1", "", { storage, now: 2 });
    expect(readPinnedViews("treasurer", "a1", storage).map((view) => view.screen)).toEqual([
      "payments",
    ]);
    expect(readPinnedViews("staff", "a1", storage).map((view) => view.screen)).toEqual(
      expect.arrayContaining(["content", "payments"]),
    );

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
    expect(pinView("content", "a1", "status=draft", { storage: blocked })).toBeNull();
    expect(removePinnedView("content:status=draft", "a1", blocked)).toBe(false);
  });
});
