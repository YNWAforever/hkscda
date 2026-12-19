import { describe, expect, test } from "bun:test";

import {
  ADOPTION_WORKSPACE_ORDER,
  DONATION_WORKSPACE_ORDER,
  getContentWorkspaceTab,
} from "./workspaceNav";

describe("content workspace tabs", () => {
  test("defaults pages, editors and the promotional content list to Pages", () => {
    expect(getContentWorkspaceTab("/admin/content")).toBe("pages");
    expect(getContentWorkspaceTab("/admin/content/pages")).toBe("pages");
    expect(getContentWorkspaceTab("/admin/content/adoption")).toBe("pages");
    expect(getContentWorkspaceTab("/admin/content/new")).toBe("pages");
    expect(getContentWorkspaceTab("/admin/governance")).toBe("pages");
    expect(getContentWorkspaceTab("/admin/faq")).toBe("pages");
  });

  test("maps documents, annual reports and partner logos to Library", () => {
    expect(getContentWorkspaceTab("/admin/content/library")).toBe("library");
    expect(getContentWorkspaceTab("/admin/content/library/")).toBe("library");
    expect(getContentWorkspaceTab("/admin/content/documents")).toBe("library");
    expect(getContentWorkspaceTab("/admin/content/annual-reports")).toBe("library");
    expect(getContentWorkspaceTab("/admin/site/partner-logos")).toBe("library");
  });

  test("marks the review tab for expired and scheduled publication queues only", () => {
    expect(getContentWorkspaceTab("/admin/content", "?quality=expired")).toBe("review");
    expect(getContentWorkspaceTab("/admin/content", "quality=scheduled")).toBe("review");
    expect(getContentWorkspaceTab("/admin/content", "?quality=expired&backlog=content")).toBe(
      "review",
    );
    expect(getContentWorkspaceTab("/admin/content", "?quality=all")).toBe("pages");
    expect(getContentWorkspaceTab("/admin/content/pages", "?quality=expired")).toBe("pages");
  });
});

test("workspace orders put the daily destinations first", () => {
  expect(ADOPTION_WORKSPACE_ORDER).toEqual([
    "applications",
    "coordinator-inbox",
    "coordinator-tasks",
    "coordinator-intake",
    "coordinator-adopters",
    "coordinator-reports",
  ]);
  expect(DONATION_WORKSPACE_ORDER).toEqual(["payments", "sponsorship-pledges", "supporters"]);
});
