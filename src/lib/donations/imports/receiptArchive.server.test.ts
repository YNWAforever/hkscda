import { expect, test } from "bun:test";

import type { SupabaseClient } from "@supabase/supabase-js";

import { batchReceiptTestClient } from "./batchReceiptTestClient";
import { buildStoredZip } from "../zipArchive";
import {
  buildReceiptArchive,
  NoReceiptsToArchiveError,
  signReceiptArchiveFiles,
  ReceiptPdfMissingError,
  RECEIPT_ARCHIVE_LIMIT,
  ReceiptArchiveTooLargeError,
} from "./receiptArchive.server";
import { ReceiptStorageUnavailableError } from "../receiptStorage";

const encoder = new TextEncoder();

function fakeClient(options: {
  rows: Array<{ donation_id: string | null; ordinal: number }>;
  receipts: Array<{ receipt_no: string; pdf_url: string | null; status?: string }>;
  files?: Record<string, string>;
  downloadError?: unknown;
  uploadError?: unknown;
}) {
  const uploads: Array<{ path: string; bytes: number }> = [];
  const db = batchReceiptTestClient(
    options.rows,
    options.receipts.map((r, i) => ({
      ...r,
      id: r.receipt_no,
      donation_ids: [options.rows[i].donation_id!],
    })),
  );
  const client = {
    from: db.client.from.bind(db.client),
    storage: {
      from: () => ({
        download: async (path: string) => {
          if (options.downloadError) return { data: null, error: options.downloadError };
          return { data: new Blob([encoder.encode(options.files?.[path] ?? "%PDF")]), error: null };
        },
        upload: async (path: string, body: Uint8Array) => {
          if (options.uploadError) return { data: null, error: options.uploadError };
          uploads.push({ path, bytes: body.byteLength });
          return { data: { path }, error: null };
        },
        createSignedUrls: async (paths: string[]) => ({
          data: paths.map((path) => ({ path, signedUrl: `https://example.test/${path}` })),
          error: null,
        }),
        createSignedUrl: async (path: string, expires: number) => ({
          data: { signedUrl: `https://example.test/${path}?expires=${expires}` },
          error: null,
        }),
      }),
    },
  } as unknown as SupabaseClient;
  return { client, uploads };
}

test("zips every issued receipt of the batch and returns a signed link", async () => {
  const { client, uploads } = fakeClient({
    rows: [
      { donation_id: "don-1", ordinal: 1 },
      { donation_id: "don-2", ordinal: 2 },
    ],
    receipts: [
      { receipt_no: "HKSCDA-2026-000001", pdf_url: "2026/a.pdf" },
      { receipt_no: "HKSCDA-2026-000002", pdf_url: "2026/b.pdf" },
    ],
    files: { "2026/a.pdf": "%PDF-a", "2026/b.pdf": "%PDF-b" },
  });

  const archive = await buildReceiptArchive(client, "11111111-1111-4111-8111-111111111111", {
    now: new Date(2026, 10, 24, 10, 0, 0),
  });

  expect(archive.count).toBe(2);
  expect(archive.url).toContain("expires=600");
  expect(uploads).toHaveLength(1);
  // The stored archive holds both PDFs: local headers plus their bytes.
  const expected = buildStoredZip(
    [
      { name: "HKSCDA-2026-000001.pdf", data: encoder.encode("%PDF-a") },
      { name: "HKSCDA-2026-000002.pdf", data: encoder.encode("%PDF-b") },
    ],
    new Date(2026, 10, 24, 10, 0, 0),
  );
  expect(archive.bytes).toBe(expected.byteLength);
});

test("refuses an empty batch and one above the archive limit", async () => {
  const empty = fakeClient({ rows: [], receipts: [] });
  await expect(
    buildReceiptArchive(empty.client, "11111111-1111-4111-8111-111111111111"),
  ).rejects.toBeInstanceOf(NoReceiptsToArchiveError);

  const many = fakeClient({
    rows: Array.from({ length: RECEIPT_ARCHIVE_LIMIT + 1 }, (_, i) => ({
      donation_id: `don-${i}`,
      ordinal: i + 1,
    })),
    receipts: Array.from({ length: RECEIPT_ARCHIVE_LIMIT + 1 }, (_, index) => ({
      receipt_no: `HKSCDA-2026-${String(index).padStart(6, "0")}`,
      pdf_url: `2026/${index}.pdf`,
    })),
  });
  await expect(
    buildReceiptArchive(many.client, "11111111-1111-4111-8111-111111111111"),
  ).rejects.toBeInstanceOf(ReceiptArchiveTooLargeError);
});

test("names a missing storage bucket", async () => {
  const { client } = fakeClient({
    rows: [{ donation_id: "don-1", ordinal: 1 }],
    receipts: [{ receipt_no: "HKSCDA-2026-000009", pdf_url: "2026/c.pdf" }],
    downloadError: { message: "Bucket not found", code: "NoSuchBucket" },
  });
  await expect(
    buildReceiptArchive(client, "11111111-1111-4111-8111-111111111111"),
  ).rejects.toBeInstanceOf(ReceiptStorageUnavailableError);
});

test("the staff ZIP requires every eligible row to have a PDF and signs each ready entry", async () => {
  const rows = [
    { donation_id: "d1", ordinal: 1 },
    { donation_id: "d2", ordinal: 2 },
  ];
  const ready = { receipt_no: "R1", pdf_url: "1.pdf" };
  for (const receipts of [[ready], [ready, { receipt_no: "R2", pdf_url: null }]]) {
    await expect(
      signReceiptArchiveFiles(fakeClient({ rows, receipts }).client, "batch"),
    ).rejects.toBeInstanceOf(ReceiptPdfMissingError);
  }
  const { client, uploads } = fakeClient({
    rows,
    receipts: [ready, { receipt_no: "R2", pdf_url: "2.pdf" }],
  });
  expect((await signReceiptArchiveFiles(client, "batch")).files.map((f) => f.name)).toEqual([
    "R1.pdf",
    "R2.pdf",
  ]);
  expect(uploads).toHaveLength(0);
});
