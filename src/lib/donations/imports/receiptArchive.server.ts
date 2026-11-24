import type { SupabaseClient } from "@supabase/supabase-js";

import { readBatchReceipts } from "./batchReceipts.server";
import type { ReceiptArchiveFiles } from "./contracts";
import { getReceiptBucket } from "../config.server";
import { ReceiptStorageUnavailableError, isMissingReceiptBucketError } from "../receiptStorage";
import { buildStoredZip, type ZipEntry } from "../zipArchive";

export class NoReceiptsToArchiveError extends Error {
  readonly code = "nothing_to_archive" as const;

  constructor() {
    super("This batch has no issued receipts to archive");
    this.name = "NoReceiptsToArchiveError";
  }
}

export class ReceiptArchiveTooLargeError extends Error {
  readonly code = "archive_too_large" as const;

  constructor(
    readonly receiptCount: number,
    readonly limit: number,
  ) {
    super(`A receipt archive holds at most ${limit} receipts`);
    this.name = "ReceiptArchiveTooLargeError";
  }
}

export const RECEIPT_ARCHIVE_LIMIT = 120;
const SIGNED_URL_TTL_SECONDS = 600;
export class ReceiptPdfMissingError extends Error {}

export type ReceiptArchive = {
  url: string;
  count: number;
  bytes: number;
  fileName: string;
  expiresInSeconds: number;
};

async function archivedReceipts(client: SupabaseClient, batchId: string, requireComplete: boolean) {
  const unique = new Map<string, { receipt_no: string; pdf_url: string }>();
  for (const { row, receipt, eligible } of await readBatchReceipts(client, batchId)) {
    if (row.status !== "imported") continue;
    if (!receipt && eligible && requireComplete) throw new ReceiptPdfMissingError();
    if (receipt?.status !== "issued") continue;
    if (!receipt.pdf_url) throw new ReceiptPdfMissingError();
    unique.set(receipt.id, { receipt_no: receipt.receipt_no, pdf_url: receipt.pdf_url });
  }
  if (!unique.size) throw new NoReceiptsToArchiveError();
  if (unique.size > RECEIPT_ARCHIVE_LIMIT)
    throw new ReceiptArchiveTooLargeError(unique.size, RECEIPT_ARCHIVE_LIMIT);
  return [...unique.values()];
}

export async function signReceiptArchiveFiles(
  client: SupabaseClient,
  batchId: string,
): Promise<ReceiptArchiveFiles> {
  const receipts = await archivedReceipts(client, batchId, true);
  const { data, error } = await client.storage.from(getReceiptBucket()).createSignedUrls(
    receipts.map((r) => r.pdf_url),
    SIGNED_URL_TTL_SECONDS,
  );
  if (error)
    throw isMissingReceiptBucketError(error)
      ? new ReceiptStorageUnavailableError({ cause: error })
      : error;
  const links = new Map(
    data
      .filter((item) => !item.error && item.path && item.signedUrl)
      .map((item) => [item.path, item.signedUrl]),
  );
  return {
    files: receipts.map((receipt) => {
      const url = links.get(receipt.pdf_url);
      if (!url) throw new Error("Could not sign a receipt PDF");
      return { name: `${receipt.receipt_no}.pdf`, url };
    }),
  };
}

/** Preserve the stored ZIP and signed-link response for existing API callers. */
export async function buildReceiptArchive(
  client: SupabaseClient,
  batchId: string,
  options: { now?: Date } = {},
): Promise<ReceiptArchive> {
  const bucket = getReceiptBucket();
  const downloadable = await archivedReceipts(client, batchId, false);

  const entries: ZipEntry[] = [];
  for (const receipt of downloadable) {
    const { data: blob, error } = await client.storage.from(bucket).download(receipt.pdf_url);
    if (error) {
      throw isMissingReceiptBucketError(error)
        ? new ReceiptStorageUnavailableError({ cause: error })
        : error;
    }
    entries.push({
      name: `${receipt.receipt_no}.pdf`,
      data: new Uint8Array(await blob.arrayBuffer()),
    });
  }

  const zip = buildStoredZip(entries, options.now ?? new Date());
  const path = `exports/${batchId}/receipts-${Date.now()}.zip`;
  const { error: uploadError } = await client.storage
    .from(bucket)
    .upload(path, zip, { contentType: "application/zip", upsert: true });
  if (uploadError) {
    throw isMissingReceiptBucketError(uploadError)
      ? new ReceiptStorageUnavailableError({ cause: uploadError })
      : uploadError;
  }

  const { data: signed, error: signError } = await client.storage
    .from(bucket)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS, { download: `receipts-${batchId}.zip` });
  if (signError || !signed?.signedUrl) {
    throw signError ?? new Error("Could not sign the receipt archive");
  }

  return {
    url: signed.signedUrl,
    count: entries.length,
    bytes: zip.byteLength,
    fileName: `receipts-${batchId}.zip`,
    expiresInSeconds: SIGNED_URL_TTL_SECONDS,
  };
}
