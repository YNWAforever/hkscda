import { expect, test } from "bun:test";

import { expiredVisibility, oldestExpiredItem } from "./expiredBacklog";

test("expired backlog starts with the oldest item and identifies public visibility", () => {
  const oldest = oldestExpiredItem([
    {
      entity_id: "b",
      title: "Later",
      publication_state: "draft",
      effective_until: "2026-12-02T00:00:00Z",
    },
    {
      entity_id: "a",
      title: "Earlier",
      publication_state: "published",
      effective_until: "2026-12-01T00:00:00Z",
    },
  ]);
  expect(oldest?.entity_id).toBe("a");
  expect(expiredVisibility(oldest!)).toBe("published");
  expect(expiredVisibility({ publication_state: "published", content_class: "demo" })).toBe(
    "hidden",
  );
  expect(expiredVisibility({ publication_state: "draft" })).toBe("draft");
});
