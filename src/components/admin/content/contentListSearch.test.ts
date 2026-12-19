import { expect, test } from "bun:test";

import { isContentDraftBacklog, parseContentListSearch } from "./contentListSearch";

test("expired backlog navigation survives route parsing", () => {
  const search = parseContentListSearch({
    quality: "expired",
    backlog: "content",
    qualityPage: 2,
  });
  expect(search).toEqual({ quality: "expired", backlog: "content", qualityPage: 2 });
  expect(parseContentListSearch(search)).toEqual(search);
  expect(parseContentListSearch({ quality: "scheduled", backlog: "content" })).toEqual({
    quality: "scheduled",
    backlog: "content",
  });
  expect(parseContentListSearch({ quality: "scheduled", backlog: "other" })).toEqual({
    quality: "scheduled",
  });
});

test("content draft backlog navigation survives route parsing", () => {
  const search = parseContentListSearch({ status: "draft", backlog: "draft" });
  expect(search).toEqual({ status: "draft", backlog: "draft" });
  expect(isContentDraftBacklog(search)).toBe(true);
  expect(
    isContentDraftBacklog(parseContentListSearch({ status: "published", backlog: "draft" })),
  ).toBe(false);
});
