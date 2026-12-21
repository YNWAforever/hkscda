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
    expect(getContentWorkspaceTab("/admin/content/new")).toBe("pages");
  });

  test("maps documents and annual reports to Library", () => {
    expect(getContentWorkspaceTab("/admin/content/library")).toBe("library");
    expect(getContentWorkspaceTab("/admin/content/library/")).toBe("library");
    expect(getContentWorkspaceTab("/admin/content/documents")).toBe("library");
    expect(getContentWorkspaceTab("/admin/content/annual-reports")).toBe("library");
  });

  test("maps site information and settings pages to Site content", () => {
    for (const path of [
      "/admin/content/site",
      "/admin/faq",
      "/admin/content/adoption",
      "/admin/content/adoption-guides",
      "/admin/content/adoption-impact",
      "/admin/content/knowledge",
      "/admin/governance",
      "/admin/content/about",
      "/admin/site/partner-logos",
    ]) {
      expect(getContentWorkspaceTab(path), path).toBe("site");
    }
  });

  test("marks the review tab for expired and scheduled publication queues only", () => {
    expect(getContentWorkspaceTab("/admin/content", "?quality=expired")).toBe("review");
    expect(getContentWorkspaceTab("/admin/content", "quality=scheduled")).toBe("review");
    expect(getContentWorkspaceTab("/admin/content", "?quality=expired&backlog=content")).toBe(
      "review",
    );
    expect(getContentWorkspaceTab("/admin/content", "?quality=all")).toBe("pages");
    expect(getContentWorkspaceTab("/admin/content/pages", "?quality=expired")).toBe("pages");
    expect(getContentWorkspaceTab("/admin/content/content-1", "?quality=expired")).toBe("review");
    expect(getContentWorkspaceTab("/admin/content/content-1", "?backlog=draft")).toBe("review");
    expect(getContentWorkspaceTab("/admin/content", "?status=draft&backlog=draft")).toBe("review");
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
