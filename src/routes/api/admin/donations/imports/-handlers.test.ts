import { describe, expect, mock, test } from "bun:test";

import { ImportConflictError } from "../../../../../lib/donations/imports/apply.server";
import { ImportFileError } from "../../../../../lib/donations/imports/previewService.server";
import {
  createImportApplyHandler,
  createImportBatchesHandler,
  createImportPreviewHandler,
  createImportReceiptsHandler,
  type ImportHandlerDependencies,
} from "./-handlers";
import { ReceiptStorageUnavailableError } from "../../../../../lib/donations/receiptStorage";

const previewRow = {
  ordinal: 1,
  donorName: "Test Donor",
  donorEmail: "donor@example.invalid",
  providerRef: null,
  amountCents: 10_000,
  currency: "HKD",
  hkdCents: 10_000,
  donationAt: "2026-10-05T15:51:01.000Z",
  status: "ok" as const,
};

function deps(overrides: Partial<ImportHandlerDependencies> = {}): ImportHandlerDependencies {
  return {
    authorize: async () => ({ actorUserId: "actor-1" }),
    preview: async () => ({
      sha256: "a".repeat(64),
      fileName: "report.csv",
      platform: "give_asia",
      fxRate: null,
      duplicateFile: false,
      rows: [previewRow],
      summary: {
        total: 1,
        importable: 1,
        duplicates: 0,
        invalid: 0,
        totalHkdCents: 10_000,
        counts: {},
      },
    }),
    apply: async () => ({ batchId: "batch-1", importedCount: 1, failedCount: 0, rows: [] }),
    receipts: async () => ({
      batchId: "batch-1",
      issuedCount: 1,
      ineligibleCount: 0,
      failedCount: 0,
      rows: [],
    }),
    batches: async () => [],
    rows: async () => [],
    ...overrides,
  };
}

const baseBody = {
  platform: "give_asia",
  fileName: "report.csv",
  contentBase64: Buffer.from("Time (in UTC),Donation\n2026-10-05,100").toString("base64"),
};

function postRequest(
  body: unknown,
  url = "https://example.test/api/admin/donations/imports/preview",
) {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("donation import handlers", () => {
  test("returns the preview for a valid upload", async () => {
    const response = await createImportPreviewHandler(deps())(postRequest(baseBody));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { rows: unknown[] };
    expect(body.rows).toHaveLength(1);
  });

  test("rejects a malformed body before touching the service", async () => {
    const preview = mock(async () => ({}));
    const response = await createImportPreviewHandler(deps({ preview }))(
      postRequest({ platform: "give_asia", fileName: "", contentBase64: "" }),
    );
    expect(response.status).toBe(400);
    expect(preview).not.toHaveBeenCalled();
  });

  test("maps an unreadable export to a 400 with its code", async () => {
    const response = await createImportPreviewHandler(
      deps({
        preview: async () => {
          throw new ImportFileError("unrecognised_layout");
        },
      }),
    )(postRequest(baseBody));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "unrecognised_layout" });
  });

  test("refuses a caller without finance access", async () => {
    const response = await createImportPreviewHandler(
      deps({
        authorize: async () => {
          throw Response.json({ error: "Access denied" }, { status: 403 });
        },
      }),
    )(postRequest(baseBody));
    expect(response.status).toBe(403);
  });

  test("names the missing receipts bucket instead of a generic failure", async () => {
    const response = await createImportReceiptsHandler(
      deps({
        receipts: async () => {
          throw new ReceiptStorageUnavailableError();
        },
      }),
    )(postRequest({}), "batch-1");
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "storage_not_ready" } });
  });

  test("names the missing migration instead of a generic failure", async () => {
    const response = await createImportPreviewHandler(
      deps({
        preview: async () => {
          throw Object.assign(new Error('relation "public.donation_import_row" does not exist'), {
            code: "42P01",
          });
        },
      }),
    )(postRequest(baseBody));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "schema_not_ready" } });
  });

  test("maps a repeated file to a 409 instead of importing it", async () => {
    const response = await createImportApplyHandler(
      deps({
        apply: async () => {
          throw new ImportConflictError("duplicate_file");
        },
      }),
    )(postRequest(baseBody));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "duplicate_file" });
  });

  test("applies and reports per-row outcomes", async () => {
    const apply = mock(async () => ({
      batchId: "batch-9",
      importedCount: 1,
      failedCount: 0,
      rows: [
        {
          ordinal: 1,
          rowId: "row-1",
          status: "imported" as const,
          donationId: "don-1",
          errorCode: null,
        },
      ],
    }));
    const response = await createImportApplyHandler(deps({ apply }))(
      postRequest({ ...baseBody, ordinals: [1] }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ batchId: "batch-9", importedCount: 1 });
    expect(apply).toHaveBeenCalledTimes(1);
  });

  test("issues receipts for the batch in the path", async () => {
    const receipts = mock(async () => ({
      batchId: "batch-7",
      issuedCount: 1,
      ineligibleCount: 0,
      failedCount: 0,
      rows: [],
    }));
    const response = await createImportReceiptsHandler(deps({ receipts }))(
      postRequest({}, "https://example.test/api/admin/donations/imports/batch-7/receipts"),
      "batch-7",
    );
    expect(response.status).toBe(200);
    expect(receipts).toHaveBeenCalledTimes(1);
    expect(await response.json()).toMatchObject({ batchId: "batch-7", issuedCount: 1 });
  });

  test("lists batches", async () => {
    const response = await createImportBatchesHandler(
      deps({ batches: async () => [{ id: "batch-1", file_name: "a.csv" }] }),
    )(new Request("https://example.test/api/admin/donations/imports"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ batches: [{ id: "batch-1" }] });
  });
});
