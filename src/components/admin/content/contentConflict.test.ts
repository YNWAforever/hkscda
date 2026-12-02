import { describe, expect, test } from "bun:test";

import {
  CONTENT_CONFLICT_DATETIME_FIELDS,
  contentConflictChanges,
  type ContentConflictSource,
} from "./contentConflict";

function source(overrides: Partial<ContentConflictSource> = {}): ContentConflictSource {
  return {
    title: "春日同樂日",
    slug: "spring-fun-day",
    type: "event",
    subtitle: null,
    summary: "一起來玩",
    body: "活動內容",
    ctaLabel: null,
    ctaUrl: null,
    seoTitle: null,
    seoDescription: null,
    ogTitle: null,
    ogDescription: null,
    contentClass: "verified",
    sourceReference: null,
    contentOwner: "陳小姐",
    effectiveFrom: null,
    effectiveUntil: null,
    ...overrides,
  };
}

describe("contentConflictChanges", () => {
  test("names the publication owner another editor changed", () => {
    const changes = contentConflictChanges(source(), source({ contentOwner: "黃先生" }));
    expect(changes).toEqual([{ field: "contentOwner", before: "陳小姐", latest: "黃先生" }]);
  });

  test("reports only real differences, by field, for content and metadata", () => {
    const changes = contentConflictChanges(
      source(),
      source({
        title: "春日同樂日 2026",
        body: "更新後的活動內容",
        contentClass: "demo",
        effectiveFrom: "2026-12-01T04:00:00.000Z",
      }),
    );
    expect(changes.map((change) => change.field)).toEqual([
      "title",
      "body",
      "contentClass",
      "effectiveFrom",
    ]);
    expect(changes.find((change) => change.field === "title")).toEqual({
      field: "title",
      before: "春日同樂日",
      latest: "春日同樂日 2026",
    });
  });

  test("shows no field when nothing the comparison covers changed", () => {
    expect(contentConflictChanges(source(), source())).toEqual([]);
  });

  test("a null stored field and its empty value count as the same", () => {
    expect(contentConflictChanges(source(), source({ subtitle: null, ctaLabel: null }))).toEqual(
      [],
    );
    expect(
      contentConflictChanges(source({ subtitle: null }), source({ subtitle: "副標" })),
    ).toEqual([{ field: "subtitle", before: "", latest: "副標" }]);
  });

  test("effective dates are the datetime fields the screen formats on the Hong Kong clock", () => {
    expect(CONTENT_CONFLICT_DATETIME_FIELDS).toEqual(["effectiveFrom", "effectiveUntil"]);
  });
});
