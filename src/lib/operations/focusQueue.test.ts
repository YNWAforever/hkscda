import { expect, test } from "bun:test";

import { focusQueueLinks, hrefWithQuery } from "./focusQueue";

test("filtered queue links preserve filters, sorting, pagination and saved-view parameters", () => {
  const links = focusQueueLinks(
    "/admin/content",
    "?quality=expired&backlog=content&sort=oldest&page=3&review_kind=content",
  );
  expect(links.focusHref).toBe(
    "/admin/content?quality=expired&backlog=content&sort=oldest&page=3&review_kind=content",
  );
  expect(links.filteredHref).toBe(
    "/admin/content?quality=expired&sort=oldest&page=3&review_kind=content",
  );
});

test("filtered queue links keep hash anchors such as media repairs", () => {
  const links = focusQueueLinks("/admin", "?section=cat&backlog=media", "#media-repairs");
  expect(links.filteredHref).toBe("/admin?section=cat#media-repairs");
  expect(links.focusHref).toBe("/admin?section=cat&backlog=media#media-repairs");
});

test("hrefWithQuery keeps existing parameters and updates only the named keys", () => {
  expect(
    hrefWithQuery("/admin/animals/animal-1/edit", "?section=cat&missingPhoto=true&page=2", {
      combined: true,
      page: null,
    }),
  ).toBe("/admin/animals/animal-1/edit?section=cat&missingPhoto=true&combined=true");
});
