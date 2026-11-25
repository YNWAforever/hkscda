import { describe, expect, test } from "bun:test";

import type { ImportPreviewResponse } from "../../../lib/donations/imports/contracts";
import { renderAdminInChinese, renderAdminInEnglish, expectNoChineseText } from "../i18n/testing";
import {
  ExternalDonationImportView,
  type ExternalDonationImportViewProps,
} from "./ExternalDonationImportPanel";
import { errorKeyFromResponse, importApplyRequest } from "./importPanelLogic";

process.env.VITE_SUPABASE_URL ??= "https://example.supabase.co";
process.env.VITE_SUPABASE_ANON_KEY ??= "test-anon-key";

function preview(overrides: Partial<ImportPreviewResponse> = {}): ImportPreviewResponse {
  return {
    sha256: "a".repeat(64),
    fileName: "give-asia.xls",
    platform: "give_asia",
    fxRate: null,
    duplicateFile: false,
    rows: [
      {
        ordinal: 1,
        donorName: "測試捐款人",
        donorEmail: "donor@example.invalid",
        providerRef: "recur/1/A",
        amountCents: 10_000,
        currency: "HKD",
        hkdCents: 10_000,
        donationAt: "2026-10-05T15:51:01.000Z",
        status: "ok",
      },
      {
        ordinal: 2,
        donorName: "Second Donor",
        donorEmail: null,
        providerRef: null,
        amountCents: 25_000,
        currency: "HKD",
        hkdCents: 25_000,
        donationAt: "2026-10-05T14:45:26.000Z",
        status: "missing_email",
      },
    ],
    summary: {
      total: 2,
      importable: 1,
      duplicates: 0,
      invalid: 1,
      totalHkdCents: 10_000,
      counts: {} as never,
    },
    ...overrides,
  };
}

function props(
  overrides: Partial<ExternalDonationImportViewProps> = {},
): ExternalDonationImportViewProps {
  return {
    platform: "give_asia",
    onPlatformChange: () => {},
    fxRate: "",
    onFxRateChange: () => {},
    fileName: "give-asia.xls",
    preview: null,
    applyResult: null,
    receiptsResult: null,
    batches: [],
    pending: null,
    error: null,
    onFileChange: () => {},
    onPreview: () => {},
    onApply: () => {},
    onIssueReceipts: () => {},
    onDownloadReceipts: () => {},
    onLoadBatchRows: () => {},
    batchRows: null,
    ...overrides,
  };
}

describe("external donation import panel", () => {
  test("confirms with the platform and rate the preview was built with", () => {
    // Previewed at 7.8; the form now reads 78 (a typo) and another platform.
    const approved = preview({ platform: "alipay", fxRate: 7.8 });
    const body = importApplyRequest(approved, { fileName: "a.csv", contentBase64: "QQ==" });
    expect(body.fxRate).toBe(7.8);
    expect(body.platform).toBe("alipay");
    expect(body.ordinals).toEqual([1]);
  });

  test("names the batch ceiling refusal", () => {
    expect(errorKeyFromResponse(409, "batch_limit_exceeded")).toBe("batch_limit_exceeded");
    const markup = renderAdminInEnglish(
      <ExternalDonationImportView {...props({ error: "batch_limit_exceeded" })} />,
    );
    expect(markup).toContain("HK$5,000,000");
  });

  test("shows the Chinese heading and an empty batch list", () => {
    const markup = renderAdminInChinese(<ExternalDonationImportView {...props()} />);
    expect(markup).toContain("匯入外部捐款");
    expect(markup).toContain("尚未有匯入批次。");
  });

  test("renders the preview summary and both row statuses", () => {
    const markup = renderAdminInChinese(
      <ExternalDonationImportView {...props({ preview: preview() })} />,
    );
    expect(markup).toContain("可以匯入");
    expect(markup).toContain("缺電郵");
    expect(markup).toContain("Give Asia");
  });

  test("shows the apply and receipt outcomes", () => {
    const markup = renderAdminInChinese(
      <ExternalDonationImportView
        {...props({
          batches: [
            {
              id: "b1",
              platform: "give_asia",
              file_name: "example.xls",
              row_count: 2,
              imported_count: 2,
              status: "imported",
              fx_rate: null,
              created_at: "2026-10-05T00:00:00Z",
              pending_count: 0,
            },
          ],
          applyResult: { batchId: "b1", sha256: "a", importedCount: 2, failedCount: 0, rows: [] },
          receiptsResult: {
            batchId: "b1",
            issuedCount: 2,
            ineligibleCount: 0,
            failedCount: 0,
            rows: [
              {
                rowId: "r1",
                ordinal: 1,
                status: "issued",
                receiptNo: "HKSCDA-2026-000001",
                errorCode: null,
              },
            ],
          },
        })}
      />,
    );
    expect(markup).toContain("已匯入");
    expect(markup).toContain("HKSCDA-2026-000001");
  });

  test("surfaces the error message", () => {
    const markup = renderAdminInChinese(
      <ExternalDonationImportView {...props({ error: "duplicate_file" })} />,
    );
    expect(markup).toContain("之前已經匯入過");
  });

  test("has no Chinese text in the English rendering", () => {
    const markup = renderAdminInEnglish(
      <ExternalDonationImportView
        {...props({
          preview: preview(),
          batches: [
            {
              id: "b1",
              platform: "alipay",
              file_name: "alipay.csv",
              row_count: 3,
              imported_count: 3,
              status: "imported",
              fx_rate: 7.8,
              created_at: "2026-10-05T00:00:00.000Z",
              pending_count: 0,
            },
          ],
        })}
      />,
    );
    expect(markup).toContain("Import external donations");
    expect(markup).toContain("Prepare missing receipts");
    expect(markup).toContain("Download all receipts");
    expectNoChineseText(markup, { allow: ["測試捐款人"] });
  });

  describe("resuming an interrupted batch", () => {
    const interrupted = {
      id: "b2",
      platform: "alipay",
      file_name: "alipay.csv",
      row_count: 2000,
      imported_count: 1200,
      status: "partially_imported",
      fx_rate: null,
      created_at: "2026-10-05T00:00:00.000Z",
      pending_count: 800,
    };

    test("offers a resume for a batch with pending rows, in both languages", () => {
      const zh = renderAdminInChinese(
        <ExternalDonationImportView
          {...props({ batches: [interrupted], onResumeBatch: () => {} })}
        />,
      );
      expect(zh).toContain("繼續匯入（800 行未處理）");
      const en = renderAdminInEnglish(
        <ExternalDonationImportView
          {...props({ batches: [interrupted], onResumeBatch: () => {} })}
        />,
      );
      expect(en).toContain("Resume import (800 rows not processed)");
      expectNoChineseText(en);
    });

    test("offers no resume once nothing is pending", () => {
      const en = renderAdminInEnglish(
        <ExternalDonationImportView
          {...props({ batches: [{ ...interrupted, pending_count: 0 }], onResumeBatch: () => {} })}
        />,
      );
      expect(en).not.toContain("Resume import");
    });

    test("reports the resume outcome on its batch", () => {
      const en = renderAdminInEnglish(
        <ExternalDonationImportView
          {...props({
            batches: [interrupted],
            onResumeBatch: () => {},
            resumeResult: {
              batchId: "b2",
              importedCount: 798,
              failedCount: 2,
              remainingCount: 0,
              rows: [],
            },
          })}
        />,
      );
      expect(en).toContain(
        "Resumed: 798 imported, 2 failed; every row of this batch is now processed.",
      );
      const zh = renderAdminInChinese(
        <ExternalDonationImportView
          {...props({
            batches: [interrupted],
            onResumeBatch: () => {},
            resumeResult: {
              batchId: "b2",
              importedCount: 100,
              failedCount: 0,
              remainingCount: 700,
              rows: [],
            },
          })}
        />,
      );
      expect(zh).toContain("仍有 700 行未處理");
    });

    test("points a repeated file at the resume action and names an unknown batch", () => {
      expect(
        renderAdminInEnglish(
          <ExternalDonationImportView {...props({ error: "duplicate_file" })} />,
        ),
      ).toContain("Resume import");
      expect(errorKeyFromResponse(404, "batch_not_found")).toBe("batch_not_found");
      expect(
        renderAdminInChinese(
          <ExternalDonationImportView {...props({ error: "batch_not_found" })} />,
        ),
      ).toContain("找不到這個匯入批次");
    });
  });
});
