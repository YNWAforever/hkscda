import { describe, expect, mock, test } from "bun:test";

import type { DocumentAsset } from "../../../lib/documents/types";
import {
  annualReportUpdateBody,
  documentTitleUpdate,
  eligibleAnnualReportPdfs,
  fetchAllAnnualReportAssets,
  pageAfterDelete,
} from "./documentManagementLogic";

function asset(over: Partial<DocumentAsset> = {}): DocumentAsset {
  return {
    id: "pdf-1",
    kind: "annual_report",
    title: "Annual Report PDF",
    language: "bilingual",
    bucketName: "site-documents",
    objectPath: "annual_report/report.pdf",
    fileUrl: null,
    mimeType: "application/pdf",
    byteSize: 1024,
    checksumSha256: null,
    isPublished: false,
    sortOrder: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

describe("document management interaction logic", () => {
  test("moves back when deleting the last item on the current page", () => {
    expect(pageAfterDelete({ page: 2, total: 26, pageSize: 25 })).toBe(1);
    expect(pageAfterDelete({ page: 2, total: 27, pageSize: 25 })).toBe(2);
    expect(pageAfterDelete({ page: 1, total: 1, pageSize: 25 })).toBe(1);
  });

  test("loads every annual-report asset page", async () => {
    const fetchPage = mock(async (page: number) => {
      if (page === 1) {
        return {
          items: [{ id: "asset-1" }, { id: "asset-2" }],
          total: 3,
        };
      }
      return { items: [{ id: "asset-3" }], total: 3 };
    });

    await expect(fetchAllAnnualReportAssets(fetchPage)).resolves.toEqual([
      { id: "asset-1" },
      { id: "asset-2" },
      { id: "asset-3" },
    ]);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(fetchPage).toHaveBeenNthCalledWith(1, 1, 100);
    expect(fetchPage).toHaveBeenNthCalledWith(2, 2, 100);
  });

  test("trims a corrected document title and refuses a blank or unchanged one", () => {
    expect(documentTitleUpdate("Old title", "  New title  ")).toEqual({
      ok: true,
      body: { title: "New title" },
    });
    expect(documentTitleUpdate("Old title", "Old title")).toEqual({
      ok: false,
      reason: "unchanged",
    });
    expect(documentTitleUpdate("Old title", "   ")).toEqual({ ok: false, reason: "empty" });
  });

  test("sends only the annual-report fields the staff member changed", () => {
    const current = {
      title: "Annual Report 2025/26",
      yearLabel: "2025/26",
      documentAssetId: "pdf-1",
    };

    expect(annualReportUpdateBody(current, { ...current })).toEqual({
      body: {},
      changed: false,
      invalidFields: [],
    });
    expect(
      annualReportUpdateBody(current, { ...current, title: " 2025/26 Annual Report " }),
    ).toEqual({ body: { title: "2025/26 Annual Report" }, changed: true, invalidFields: [] });
    expect(
      annualReportUpdateBody(current, {
        ...current,
        yearLabel: "2024/25",
        documentAssetId: "pdf-2",
      }),
    ).toEqual({
      body: { yearLabel: "2024/25", documentAssetId: "pdf-2" },
      changed: true,
      invalidFields: [],
    });
  });

  test("names every blank annual-report field and sends nothing for it", () => {
    const current = { title: "Title", yearLabel: "2025/26", documentAssetId: "pdf-1" };

    expect(
      annualReportUpdateBody(current, { title: "  ", yearLabel: "", documentAssetId: "" }),
    ).toEqual({
      body: {},
      changed: false,
      invalidFields: ["title", "yearLabel", "documentAssetId"],
    });
  });

  test("a published report only offers published annual-report PDFs", () => {
    const assets = [
      asset({ id: "published", isPublished: true }),
      asset({ id: "draft", isPublished: false }),
      asset({ id: "other-kind", kind: "wedding_form", isPublished: true }),
    ];

    expect(eligibleAnnualReportPdfs(assets, true).map((item) => item.id)).toEqual(["published"]);
    expect(eligibleAnnualReportPdfs(assets, false).map((item) => item.id)).toEqual([
      "published",
      "draft",
    ]);
  });
});
