import { describe, expect, test } from "bun:test";
import { renderAdminInChinese } from "../i18n/testing";

import { AnnualReportManagement, AnnualReportManagementView } from "./AnnualReportManagement";

const draftReport = {
  id: "22222222-3333-4444-8555-666666666666",
  title: "Annual Report 2025/26",
  yearLabel: "2025/26",
  isPublished: false,
  sortOrder: 1,
  createdAt: "2026-07-18T00:00:00.000Z",
  updatedAt: "2026-07-18T00:00:00.000Z",
  document: {
    id: "11111111-2222-4333-8444-555555555555",
    kind: "annual_report" as const,
    title: "Annual Report 2025/26",
    language: "bilingual" as const,
    bucketName: "site-documents",
    objectPath: "annual-reports/2025-26.pdf",
    fileUrl: null,
    mimeType: "application/pdf" as const,
    byteSize: 1024,
    checksumSha256: null,
    isPublished: false,
    sortOrder: 0,
    createdAt: "2026-07-18T00:00:00.000Z",
    updatedAt: "2026-07-18T00:00:00.000Z",
  },
};

describe("AnnualReportManagement", () => {
  test("disables report publication while its PDF asset is unpublished", () => {
    const markup = renderAdminInChinese(<AnnualReportManagement initialRows={[draftReport]} />);

    expect(markup).toContain("年度報告");
    expect(markup).toContain("Annual Report 2025/26");
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>發佈<\/button>/);
    expect(markup).toContain("請先發佈 PDF");
  });

  test("locks ordering while a report action is pending", () => {
    const markup = renderAdminInChinese(
      <AnnualReportManagementView rows={[draftReport]} actionPending onAction={() => undefined} />,
    );

    expect(markup).toMatch(/<input[^>]*disabled=""[^>]*aria-label="Annual Report 2025\/26 次序"/);
  });

  test("does not claim no reports exist underneath a load error", () => {
    // rows=[] on a failed fetch used to render "尚未建立年度報告" directly
    // below the error banner -- a failure asserted as a confirmed empty list.
    const markup = renderAdminInChinese(<AnnualReportManagementView rows={[]} error="boom" />);

    expect(markup).toContain("boom");
    expect(markup).not.toContain("尚未建立年度報告");
  });

  test("offers a correction only when a report edit handler is available", () => {
    const editable = renderAdminInChinese(
      <AnnualReportManagementView
        rows={[draftReport]}
        onAction={() => undefined}
        onEditStart={() => undefined}
      />,
    );
    expect(editable).toContain(`aria-label="編輯 ${draftReport.title}"`);

    const readOnly = renderAdminInChinese(
      <AnnualReportManagementView rows={[draftReport]} onAction={() => undefined} />,
    );
    expect(readOnly).not.toContain('aria-label="編輯 ');
  });

  test("shows the saved order and never renders a rejected one", () => {
    const markup = renderAdminInChinese(
      <AnnualReportManagementView rows={[draftReport]} onAction={() => undefined} />,
    );

    expect(markup).toMatch(/aria-label="Annual Report 2025\/26 次序"[^>]*value="1"/);
  });

  test("edits the title, year and an eligible PDF of a published report", () => {
    const publishedPdf = {
      ...draftReport.document,
      id: "22222222-aaaa-4444-8555-666666666666",
      title: "Published PDF",
      isPublished: true,
    };
    const draftPdf = {
      ...draftReport.document,
      id: "33333333-bbbb-4444-8555-666666666666",
      title: "Draft PDF",
      isPublished: false,
    };
    const publishedReport = {
      ...draftReport,
      id: "44444444-cccc-4444-8555-666666666666",
      isPublished: true,
      document: publishedPdf,
    };

    const markup = renderAdminInChinese(
      <AnnualReportManagementView
        rows={[publishedReport]}
        assets={[publishedPdf, draftPdf]}
        editingId={publishedReport.id}
        editTitle="Corrected annual report"
        editYearLabel="2024/25"
        editDocumentAssetId={publishedPdf.id}
        onEditStart={() => undefined}
        onEditTitleChange={() => undefined}
        onEditYearLabelChange={() => undefined}
        onEditDocumentAssetChange={() => undefined}
        onSaveEdit={() => undefined}
        onCancelEdit={() => undefined}
        onAction={() => undefined}
      />,
    );

    expect(markup).toContain("編輯「Annual Report 2025/26」");
    expect(markup).toContain('value="Corrected annual report"');
    expect(markup).toContain('value="2024/25"');
    expect(markup).toContain("Published PDF · 已發佈");
    expect(markup).not.toContain("Draft PDF · 草稿");
    expect(markup).toContain("已發佈的年報只可選用已發佈的 PDF。");
    expect(markup).toContain("取消</button>");
    expect(markup.slice(markup.indexOf('<button type="submit"'))).not.toContain('disabled=""');
  });

  test("a draft report may point at a draft PDF, and an unchanged form cannot be saved", () => {
    const draftPdf = {
      ...draftReport.document,
      id: "55555555-dddd-4444-8555-666666666666",
      title: "Draft PDF",
      isPublished: false,
    };

    const markup = renderAdminInChinese(
      <AnnualReportManagementView
        rows={[draftReport]}
        assets={[draftPdf]}
        editingId={draftReport.id}
        editTitle={draftReport.title}
        editYearLabel={draftReport.yearLabel}
        editDocumentAssetId={draftReport.document.id}
        onSaveEdit={() => undefined}
        onCancelEdit={() => undefined}
        onAction={() => undefined}
      />,
    );

    expect(markup).toContain("Draft PDF · 草稿");
    expect(markup).not.toContain("已發佈的年報只可選用已發佈的 PDF。");
    const saveStart = markup.indexOf('<button type="submit"');
    const saveButton = markup.slice(saveStart, markup.indexOf("</button>", saveStart));
    expect(saveButton).toContain('disabled=""');
  });
});
