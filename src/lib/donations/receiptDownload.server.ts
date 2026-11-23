import type { SupabaseClient } from "@supabase/supabase-js";

import { getReceiptBucket } from "./config.server";
import { ReceiptStorageUnavailableError, isMissingReceiptBucketError } from "./receiptStorage";

export class ReceiptNotDownloadableError extends Error {
  readonly code = "receipt_not_downloadable" as const;

  constructor() {
    super("Receipt has no issued PDF to download");
    this.name = "ReceiptNotDownloadableError";
  }
}

export type ReceiptDownloadLink = { url: string; fileName: string; expiresInSeconds: number };

const DOWNLOAD_TTL_SECONDS = 300;

/**
 * Hand the admin a short-lived signed link to the stored receipt PDF. The bucket is
 * private, so this is the only way staff can open or print a receipt without the donor's
 * session; the link expires in five minutes.
 */
export async function createReceiptDownloadLink(
  client: SupabaseClient,
  receiptId: string,
): Promise<ReceiptDownloadLink> {
  const { data, error } = await client
    .from("receipt")
    .select("id,receipt_no,status,pdf_url")
    .eq("id", receiptId)
    .maybeSingle<{ id: string; receipt_no: string; status: string; pdf_url: string | null }>();
  if (error) throw error;
  if (!data || data.status !== "issued" || !data.pdf_url) throw new ReceiptNotDownloadableError();

  const { data: signed, error: signError } = await client.storage
    .from(getReceiptBucket())
    .createSignedUrl(data.pdf_url, DOWNLOAD_TTL_SECONDS, { download: `${data.receipt_no}.pdf` });
  if (signError) {
    throw isMissingReceiptBucketError(signError)
      ? new ReceiptStorageUnavailableError({ cause: signError })
      : signError;
  }
  if (!signed?.signedUrl) throw new ReceiptNotDownloadableError();

  return {
    url: signed.signedUrl,
    fileName: `${data.receipt_no}.pdf`,
    expiresInSeconds: DOWNLOAD_TTL_SECONDS,
  };
}
