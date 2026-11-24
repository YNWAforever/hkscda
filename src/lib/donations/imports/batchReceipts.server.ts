import type { SupabaseClient } from "@supabase/supabase-js";

import { isReceiptEligible } from "../domain";
import type { ImportBatchRowView } from "./contracts";

type StoredRow = {
  id: string;
  ordinal: number;
  donor_name: string | null;
  amount_cents: number | null;
  status: ImportBatchRowView["status"];
  error_code: string | null;
  donation_id: string | null;
  donation: {
    amount_cents: number;
    refunded_cents: number | null;
    receipt_requested: boolean;
  } | null;
};

type StoredReceipt = {
  id: string;
  donation_ids: string[];
  receipt_no: string;
  status: "issued" | "void";
  pdf_url: string | null;
};

/** A receipt issued from Payments, or before a batch link was saved, belongs to the same donation. */
export async function readBatchReceipts(
  client: SupabaseClient,
  batchId: string,
  rowIds?: string[],
) {
  const rows: StoredRow[] = [];
  let after = 0;
  for (;;) {
    let query = client
      .from("donation_import_row")
      .select(
        "id,ordinal,donor_name,amount_cents,status,error_code,donation_id,donation:donation_id(amount_cents,refunded_cents,receipt_requested)",
      )
      .eq("batch_id", batchId)
      .gt("ordinal", after)
      .order("ordinal")
      .limit(250);
    // The batch endpoint also accepts large selections. Keep those out of the URL.
    if (rowIds && rowIds.length <= 50) query = query.in("id", rowIds);
    const { data, error } = await query.returns<StoredRow[]>();
    if (error) throw error;
    if (!data?.length) break;
    rows.push(...data);
    after = data[data.length - 1].ordinal;
    if (data.length < 250) break;
  }

  const wanted = rowIds && new Set(rowIds);
  const selected = wanted ? rows.filter((row) => wanted.has(row.id)) : rows;
  const donationIds = [
    ...new Set(selected.flatMap((row) => (row.donation_id ? [row.donation_id] : []))),
  ];
  const receipts = new Map<string, StoredReceipt>();
  for (let i = 0; i < donationIds.length; i += 100) {
    const ids = donationIds.slice(i, i + 100);
    let lastId: string | undefined;
    for (;;) {
      let query = client
        .from("receipt")
        .select("id,donation_ids,receipt_no,status,pdf_url")
        .overlaps("donation_ids", ids)
        .order("id")
        .limit(250);
      if (lastId) query = query.gt("id", lastId);
      const { data, error } = await query.returns<StoredReceipt[]>();
      if (error) throw error;
      if (!data?.length) break;
      for (const receipt of data) {
        for (const id of receipt.donation_ids) {
          if (receipt.status === "issued" || !receipts.has(id)) receipts.set(id, receipt);
        }
      }
      lastId = data[data.length - 1].id;
      if (data.length < 250) break;
    }
  }
  return selected.map((row) => ({
    row,
    receipt: row.donation_id ? receipts.get(row.donation_id) : undefined,
    eligible: Boolean(
      row.donation &&
      isReceiptEligible({
        amountCents: row.donation.amount_cents - (row.donation.refunded_cents ?? 0),
        receiptRequested: row.donation.receipt_requested,
      }),
    ),
  }));
}

export async function listImportBatchRows(
  client: SupabaseClient,
  batchId: string,
): Promise<ImportBatchRowView[]> {
  return (await readBatchReceipts(client, batchId)).map(({ row, receipt, eligible }) => ({
    id: row.id,
    ordinal: row.ordinal,
    donorName: row.donor_name,
    amountCents: row.amount_cents,
    status: row.status,
    errorCode: row.error_code,
    donationId: row.donation_id,
    receiptNo: receipt?.receipt_no ?? null,
    receiptStatus: receipt?.status ?? null,
    eligible,
    hasPdf: Boolean(receipt?.pdf_url),
  }));
}
