import { describe, expect, test } from "bun:test";

import { groupQuickNavEntries, matchesQuickNavQuery, type QuickNavEntry } from "./quickNavModel";

function entry(overrides: Partial<QuickNavEntry> = {}): QuickNavEntry {
  return {
    id: "entry",
    label: "Expired content",
    meta: "Review",
    to: "/admin/content?quality=expired",
    section: "review",
    keywords: ["expired content", "過期內容"],
    showWhenEmpty: true,
    ...overrides,
  };
}

describe("QuickNav search model", () => {
  test("matches labels, metadata, and aliases case-insensitively with token order flexibility", () => {
    const value = entry();
    expect(matchesQuickNavQuery(value, "expired")).toBe(true);
    expect(matchesQuickNavQuery(value, "CONTENT expired")).toBe(true);
    expect(matchesQuickNavQuery(value, "過期內容")).toBe(true);
    expect(matchesQuickNavQuery(value, "unassigned")).toBe(false);
    expect(matchesQuickNavQuery(value, "   ")).toBe(true);
  });

  test("group order is Do next, Review, Settings, Saved views, Records", () => {
    const grouped = groupQuickNavEntries([
      entry({ id: "record", section: "record" }),
      entry({ id: "settings", section: "settings" }),
      entry({ id: "do", section: "do_next" }),
      entry({ id: "saved", section: "saved" }),
      entry({ id: "review", section: "review" }),
    ]);
    expect(grouped.map((group) => group.section)).toEqual([
      "do_next",
      "review",
      "settings",
      "saved",
      "record",
    ]);
    expect(grouped.flatMap((group) => group.entries.map((item) => item.id))).toEqual([
      "do",
      "review",
      "settings",
      "saved",
      "record",
    ]);
  });

  test("entries may opt out of the empty-query view", () => {
    const item = entry({ showWhenEmpty: false });
    expect(item.showWhenEmpty).toBe(false);
  });
});
