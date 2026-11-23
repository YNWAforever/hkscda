import type { SupabaseClient } from "@supabase/supabase-js";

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
const CHUNK = 100;

export type ReceiptArchive = {
  url: string;
  count: number;
  bytes: number;
  fileName: string;
  expiresInSeconds: number;
};

function chunked<T>(items: T[]): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += CHUNK) {
    chunks.push(items.slice(index, index + CHUNK));
  }
  return chunks;
}

/**
 * Bundle every issued receipt of an import batch into one ZIP, store it beside the PDFs and
 * hand back a short-lived link. The archive is built server-side because a browser cannot
 * download sixty files in one click, and a direct response would exceed the platform's body
 * limit.
 */
export async function buildReceiptArchive(
  client: SupabaseClient,
  batchId: string,
  options: { now?: Date } = {},
): Promise<ReceiptArchive> {
  const bucket = getReceiptBucket();
  const { data: rows, error: rowsError } = await client
    .from("donation_import_row")
    .select("donation_id,ordinal")
    .eq("batch_id", batchId)
    .eq("status", "imported")
    .not("donation_id", "is", null)
    .order("ordinal", { ascending: true });
  if (rowsError) throw rowsError;

  const donationIds = ((rows ?? []) as Array<{ donation_id: string }>)
    .map((row) => row.donation_id)
    .filter(Boolean);
  if (donationIds.length === 0) throw new NoReceiptsToArchiveError();

  const receipts: Array<{ receipt_no: string; pdf_url: string | null }> = [];
  for (const chunk of chunked([...new Set(donationIds)])) {
    const { data, error } = await client
      .from("receipt")
      .select("receipt_no,pdf_url,status")
      .overlaps("donation_ids", chunk)
      .eq("status", "issued")
      .order("receipt_no", { ascending: true });
    if (error) throw error;
    receipts.push(...((data ?? []) as Array<{ receipt_no: string; pdf_url: string | null }>));
  }
  const downloadable = receipts.filter((receipt) => receipt.pdf_url);
  if (downloadable.length === 0) throw new NoReceiptsToArchiveError();
  if (downloadable.length > RECEIPT_ARCHIVE_LIMIT) {
    throw new ReceiptArchiveTooLargeError(downloadable.length, RECEIPT_ARCHIVE_LIMIT);
  }

  const entries: ZipEntry[] = [];
  for (const receipt of downloadable) {
    const { data: blob, error } = await client.storage.from(bucket).download(receipt.pdf_url!);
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
