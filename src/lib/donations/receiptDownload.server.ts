import type { SupabaseClient } from "@supabase/supabase-js";

import { getReceiptBucket } from "./config.server";
import { issueReceiptForDonation } from "./reconcile.server";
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

/**
 * The donation whose PDF the repair may re-store: only for a receipt that is still issued.
 * A void receipt also has no downloadable PDF, and re-running the issue path for its donation
 * allocated a brand-new receipt number (audited to whoever clicked Download) whenever the
 * donation was still eligible, e.g. a download from a page loaded before another treasurer
 * voided the receipt.
 */
async function findRepairableReceiptDonationId(
  client: SupabaseClient,
  receiptId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from("receipt")
    .select("status,pdf_url,donation_ids")
    .eq("id", receiptId)
    .maybeSingle<{ status: string; pdf_url: string | null; donation_ids: string[] | null }>();
  if (error) throw error;
  if (!data || data.status !== "issued" || data.pdf_url) return null;
  return data.donation_ids?.[0] ?? null;
}

/**
 * A receipt can be allocated before its PDF is stored — for example an issuance that ran while
 * the storage bucket did not exist. Downloading it should repair that instead of failing: the
 * issue path re-uploads the PDF for an existing receipt and keeps the same receipt number.
 */
export async function ensureReceiptDownloadLink(
  client: SupabaseClient,
  receiptId: string,
  actorUserId: string,
  deps: { issue?: typeof issueReceiptForDonation } = {},
): Promise<ReceiptDownloadLink> {
  try {
    return await createReceiptDownloadLink(client, receiptId);
  } catch (error) {
    if (!(error instanceof ReceiptNotDownloadableError)) throw error;
    const donationId = await findRepairableReceiptDonationId(client, receiptId);
    if (!donationId) throw error;
    try {
      await (deps.issue ?? issueReceiptForDonation)(client, donationId, actorUserId);
    } catch (issueError) {
      // A conflict means another admin already issued it; retry the link either way and let
      // the original "no PDF" error stand if the file is still missing.
      if (issueError instanceof Error && "status" in issueError) throw error;
    }
    return createReceiptDownloadLink(client, receiptId);
  }
}
