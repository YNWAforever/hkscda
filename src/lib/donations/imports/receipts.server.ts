/**
 * Receipt issuance for imported donations. Each row is issued on its own so one bad
 * donation cannot stop the batch, and rows that cannot get an IRD receipt (below
 * HK$100, or already issued) are reported instead of failing the whole request.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { readBatchReceipts } from "./batchReceipts.server";
import {
  ReceiptPdfError,
  ReceiptStorageUnavailableError,
  isMissingReceiptBucketError,
} from "../receiptStorage";
import { issueReceiptForDonation } from "../reconcile.server";

export type ImportReceiptOutcome = {
  rowId: string;
  ordinal: number;
  status: "issued" | "ineligible" | "failed";
  receiptNo: string | null;
  errorCode: string | null;
};

export type ImportReceiptResult = {
  batchId: string;
  issuedCount: number;
  ineligibleCount: number;
  failedCount: number;
  rows: ImportReceiptOutcome[];
};

type Issuer = (
  client: SupabaseClient,
  donationId: string,
  actorUserId: string,
) => Promise<{ receiptNo: string }>;

function issueErrorCode(error: unknown): string {
  if (error instanceof ReceiptPdfError) return error.code;
  if (error instanceof ReceiptStorageUnavailableError || isMissingReceiptBucketError(error))
    return "storage_not_ready";
  const status = error && typeof error === "object" && "status" in error ? error.status : null;
  if (status === 422) return "not_eligible";
  if (status === 409) return "no_payment";
  return "issue_failed";
}

export async function issueImportReceipts(
  client: SupabaseClient,
  actorUserId: string,
  input: { batchId: string; rowIds?: string[] },
  deps: { issue?: Issuer } = {},
): Promise<ImportReceiptResult> {
  const issue: Issuer =
    deps.issue ??
    ((supabase, donationId, actor) =>
      issueReceiptForDonation(supabase, donationId, actor).then((result) => ({
        receiptNo: result.receiptNo,
      })));

  const rows = await readBatchReceipts(client, input.batchId, input.rowIds);
  const outcomes: ImportReceiptOutcome[] = [];
  for (const { row, receipt: existing, eligible } of rows) {
    if (row.status !== "imported" || !row.donation_id || existing?.status === "void") continue;
    if (existing?.pdf_url) continue;
    const donationId = row.donation_id;
    if (!eligible) {
      outcomes.push({
        rowId: row.id,
        ordinal: row.ordinal,
        status: "ineligible",
        receiptNo: null,
        errorCode: (row.amount_cents ?? 0) < 10000 ? "below_receipt_minimum" : "not_eligible",
      });
      continue;
    }
    try {
      const { receiptNo } = await issue(client, donationId, actorUserId);
      const { data: receipt, error: lookupError } = await client
        .from("receipt")
        .select("id")
        .eq("receipt_no", receiptNo)
        .single<{ id: string }>();
      if (lookupError) throw lookupError;
      const { error: linkError } = await client
        .from("donation_import_row")
        .update({ receipt_id: receipt.id })
        .eq("id", row.id);
      if (linkError) throw linkError;
      outcomes.push({
        rowId: row.id,
        ordinal: row.ordinal,
        status: "issued",
        receiptNo,
        errorCode: null,
      });
    } catch (issueError) {
      outcomes.push({
        rowId: row.id,
        ordinal: row.ordinal,
        status: "failed",
        receiptNo: null,
        errorCode: issueErrorCode(issueError),
      });
    }
  }

  return {
    batchId: input.batchId,
    issuedCount: outcomes.filter((outcome) => outcome.status === "issued").length,
    ineligibleCount: outcomes.filter((outcome) => outcome.status === "ineligible").length,
    failedCount: outcomes.filter((outcome) => outcome.status === "failed").length,
    rows: outcomes,
  };
}

/** Recent batches with their counters, for the panel's history list. */
export async function listImportBatches(client: SupabaseClient, limit = 10) {
  const { data, error } = await client
    .from("donation_import_batch")
    .select("id,platform,file_name,row_count,imported_count,status,fx_rate,created_at")
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 50));
  if (error) throw error;
  return (data ?? []) as Array<{
    id: string;
    platform: string;
    file_name: string;
    row_count: number;
    imported_count: number;
    status: string;
    fx_rate: number | null;
    created_at: string;
  }>;
}
