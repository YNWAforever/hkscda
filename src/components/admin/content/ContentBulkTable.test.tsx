import { describe, expect, test } from "bun:test";

import type { ContentSummary } from "../../../lib/content/types";
import { expectNoChineseText, renderAdminInChinese, renderAdminInEnglish } from "../i18n/testing";
import { ContentBulkTable } from "./ContentBulkTable";
import { managementCopy } from "./managementCopy";

function row(id: string, editable = true): ContentSummary {
  return {
    ...(editable
      ? {
          version: 1,
          contentClass: "verified" as const,
          effectiveFrom: null,
          effectiveUntil: null,
          sourceReference: null,
          contentOwner: null,
        }
      : {}),
    id,
    slug: `story-${id}`,
    type: "rescue_story",
    title: `Story ${id}`,
    subtitle: null,
    summary: "",
    coverMediaId: null,
    coverImageUrl: null,
    status: "draft",
    publishedAt: null,
    ctaLabel: null,
    ctaUrl: null,
    storyProfile: null,
    latestPublicUpdate: null,
    createdAt: "2026-10-01T00:00:00Z",
    updatedAt: "2026-10-01T00:00:00Z",
  };
}

function table(rows: ContentSummary[], options: { loading?: boolean } = {}) {
  return (
    <ContentBulkTable
      rows={rows}
      columns={[{ id: "title", header: "Title", cell: (item) => item.title }]}
      empty="Empty"
      renderMobileContent={(item) => item.title}
      loading={options.loading ?? false}
      onRefresh={() => {}}
      onSaved={() => {}}
      busy={false}
      setBusy={() => {}}
    />
  );
}

function bulkButton(markup: string, label: string) {
  return markup.match(new RegExp(`<button[^>]*>${label}</button>`))?.[0] ?? "";
}

describe("bulk edit control", () => {
  test("is a neutral outline button, not the magenta secondary action", () => {
    const button = bulkButton(renderAdminInEnglish(table([row("a")])), "Bulk edit");
    expect(button).not.toBe("");
    expect(button).not.toContain("btn-secondary");
    expect(button).toContain("border-input");
    expect(button).not.toMatch(/\sdisabled=""/);
    expect(button).not.toContain("aria-describedby");
  });

  test("is enabled without a hint when there are items to edit", () => {
    const markup = renderAdminInEnglish(table([row("a"), row("b", false)]));
    expect(markup).not.toContain(managementCopy.en.bulk.nothingToEdit);
  });

  test("is disabled with a hint when nothing on the page can be edited", () => {
    for (const rows of [[], [row("x", false)]]) {
      const markup = renderAdminInEnglish(table(rows));
      expectNoChineseText(markup);
      const button = bulkButton(markup, "Bulk edit");
      expect(button).toMatch(/\sdisabled=""/);
      const describedBy = button.match(/aria-describedby="([^"]+)"/)?.[1];
      expect(describedBy).toBeTruthy();
      expect(markup).toContain(`id="${describedBy}"`);
      expect(markup).toContain("There is nothing on this page to bulk edit.");
    }
    expect(renderAdminInChinese(table([]))).toContain("本頁沒有可批次編輯的內容。");
  });

  test("shows no hint while the list is still loading", () => {
    const markup = renderAdminInEnglish(table([], { loading: true }));
    expect(bulkButton(markup, "Bulk edit")).toMatch(/\sdisabled=""/);
    expect(markup).not.toContain(managementCopy.en.bulk.nothingToEdit);
  });

  test("keeps its accessible name for the end-to-end selector", () => {
    expect(managementCopy.zh.bulk.edit).toBe("批次編輯");
    expect(bulkButton(renderAdminInChinese(table([row("a")])), "批次編輯")).not.toBe("");
  });
});
