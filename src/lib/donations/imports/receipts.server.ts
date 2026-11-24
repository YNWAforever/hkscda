/**
 * Receipt issuance for imported donations. Each row is issued on its own so one bad
 * donation cannot stop the batch, and rows that cannot get an IRD receipt (below
 * HK$100, or already issued) are reported instead of failing the whole request.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { isReceiptEligible } from "../domain";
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

function responseStatus(error: unknown): number | null {
  if (error instanceof Response) return error.status;
  if (error && typeof error === "object" && "status" in error && typeof error.status === "number") {
    return error.status;
  }
  return null;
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

  const wanted = new Set(input.rowIds ?? []);
  const { data, error } = await client
    .from("donation_import_row")
    .select("id,ordinal,donation_id,amount_cents,receipt_id")
    .eq("batch_id", input.batchId)
    .eq("status", "imported");
  if (error) throw error;

  const rows = (
    (data ?? []) as Array<{
      id: string;
      ordinal: number;
      donation_id: string | null;
      amount_cents: number | null;
      receipt_id: string | null;
    }>
  )
    .filter((row) => wanted.size === 0 || wanted.has(row.id))
    .filter((row) => row.donation_id && !row.receipt_id)
    .sort((left, right) => left.ordinal - right.ordinal);

  const outcomes: ImportReceiptOutcome[] = [];
  for (const row of rows) {
    const donationId = row.donation_id!;
    if (!isReceiptEligible({ amountCents: row.amount_cents ?? 0, receiptRequested: true })) {
      outcomes.push({
        rowId: row.id,
        ordinal: row.ordinal,
        status: "ineligible",
        receiptNo: null,
        errorCode: "below_receipt_minimum",
      });
      continue;
    }
    try {
      const { receiptNo } = await issue(client, donationId, actorUserId);
      const { data: receipt } = await client
        .from("receipt")
        .select("id")
        .eq("receipt_no", receiptNo)
        .maybeSingle();
      const receiptId = (receipt as { id?: string } | null)?.id ?? null;
      if (receiptId) {
        await client.from("donation_import_row").update({ receipt_id: receiptId }).eq("id", row.id);
      }
      outcomes.push({
        rowId: row.id,
        ordinal: row.ordinal,
        status: "issued",
        receiptNo,
        errorCode: null,
      });
    } catch (issueError) {
      const status = responseStatus(issueError);
      outcomes.push({
        rowId: row.id,
        ordinal: row.ordinal,
        status: "failed",
        receiptNo: null,
        errorCode: status === 422 ? "not_eligible" : status === 409 ? "no_payment" : "issue_failed",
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

export type ImportBatchRow = {
  id: string;
  ordinal: number;
  donorName: string | null;
  amountCents: number | null;
  status: "pending" | "imported" | "skipped" | "failed";
  errorCode: string | null;
  donationId: string | null;
  receiptNo: string | null;
  receiptStatus: string | null;
};

/**
 * Every row of a batch with its outcome, so staff can see why a row did or did not get a
 * receipt long after the response of the original request is gone.
 */
export async function listImportBatchRows(
  client: SupabaseClient,
  batchId: string,
): Promise<ImportBatchRow[]> {
  const { data, error } = await client
    .from("donation_import_row")
    .select(
      "id,ordinal,donor_name,amount_cents,status,error_code,donation_id,receipt:receipt_id(receipt_no,status)",
    )
    .eq("batch_id", batchId)
    .order("ordinal", { ascending: true })
    .limit(2_000);
  if (error) throw error;
  return (
    (data ?? []) as unknown as Array<{
      id: string;
      ordinal: number;
      donor_name: string | null;
      amount_cents: number | null;
      status: ImportBatchRow["status"];
      error_code: string | null;
      donation_id: string | null;
      receipt: { receipt_no: string; status: string } | null;
    }>
  ).map((row) => ({
    id: row.id,
    ordinal: row.ordinal,
    donorName: row.donor_name,
    amountCents: row.amount_cents,
    status: row.status,
    errorCode: row.error_code,
    donationId: row.donation_id,
    receiptNo: row.receipt?.receipt_no ?? null,
    receiptStatus: row.receipt?.status ?? null,
  }));
}
