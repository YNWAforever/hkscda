import { expect, test } from "bun:test";

import { isKnownPublishIssueField, publishIssueAnchor } from "./contentPublishIssues";

test("each publish field the server can name points at the editor panel that fixes it", () => {
  expect(publishIssueAnchor("title")).toBe("#content-panel-basic");
  expect(publishIssueAnchor("slug")).toBe("#content-panel-basic");
  expect(publishIssueAnchor("summary")).toBe("#content-panel-basic");
  expect(publishIssueAnchor("coverMediaId")).toBe("#content-panel-media");
  for (const field of [
    "storyProfile",
    "animalType",
    "publicStatus",
    "rescueRegion",
    "publicMapLabel",
    "publicLat",
    "publicLng",
  ])
    expect(publishIssueAnchor(field)).toBe("#content-panel-storyWall");
});

test("an unknown server field has no jump target but is still identified", () => {
  expect(isKnownPublishIssueField("somethingNew")).toBe(false);
  expect(publishIssueAnchor("somethingNew")).toBeUndefined();
  expect(isKnownPublishIssueField("toString")).toBe(false);
});
