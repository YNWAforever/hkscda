import { describe, expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import { issueImportReceipts } from "./receipts.server";

type Row = {
  id: string;
  ordinal: number;
  donation_id: string | null;
  amount_cents: number | null;
  receipt_id: string | null;
};

function fakeClient(rows: Row[]) {
  const updates: Array<Record<string, unknown>> = [];
  const client = {
    from(table: string) {
      if (table === "donation_import_row") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => Promise.resolve({ data: rows, error: null }),
            }),
          }),
          update: (values: Record<string, unknown>) => ({
            eq: () => {
              updates.push(values);
              return Promise.resolve({ error: null });
            },
          }),
        };
      }
      if (table === "receipt") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: { id: "receipt-1" }, error: null }),
            }),
          }),
        };
      }
      throw new Error("unexpected table " + table);
    },
  };
  return { client: client as unknown as SupabaseClient, updates };
}

const rows: Row[] = [
  { id: "row-1", ordinal: 1, donation_id: "don-1", amount_cents: 10_000, receipt_id: null },
  { id: "row-2", ordinal: 2, donation_id: "don-2", amount_cents: 9_999, receipt_id: null },
  { id: "row-3", ordinal: 3, donation_id: "don-3", amount_cents: 20_000, receipt_id: "already" },
];

describe("imported donation receipts", () => {
  test("issues eligible rows, reports a row below the IRD minimum and skips receipted rows", async () => {
    const { client, updates } = fakeClient(rows);
    const requested: string[] = [];
    const result = await issueImportReceipts(
      client,
      "actor-1",
      { batchId: "batch-1" },
      {
        issue: async (_client, donationId) => {
          requested.push(donationId);
          return { receiptNo: "HKSCDA-2026-000001" };
        },
      },
    );

    expect(requested).toEqual(["don-1"]);
    expect(result).toMatchObject({ issuedCount: 1, ineligibleCount: 1, failedCount: 0 });
    expect(result.rows.find((row) => row.rowId === "row-2")).toMatchObject({
      status: "ineligible",
      errorCode: "below_receipt_minimum",
    });
    expect(updates[0]).toMatchObject({ receipt_id: "receipt-1" });
  });

  test("keeps going when one receipt cannot be issued", async () => {
    const { client } = fakeClient([
      { id: "row-1", ordinal: 1, donation_id: "don-1", amount_cents: 10_000, receipt_id: null },
      { id: "row-2", ordinal: 2, donation_id: "don-2", amount_cents: 30_000, receipt_id: null },
    ]);
    let calls = 0;
    const result = await issueImportReceipts(
      client,
      "actor-1",
      { batchId: "batch-1" },
      {
        issue: async (_client, donationId) => {
          calls += 1;
          if (donationId === "don-1") {
            throw Response.json(
              { error: "No succeeded payment for this donation" },
              { status: 409 },
            );
          }
          return { receiptNo: "HKSCDA-2026-000002" };
        },
      },
    );

    expect(calls).toBe(2);
    expect(result.issuedCount).toBe(1);
    expect(result.failedCount).toBe(1);
    expect(result.rows.find((row) => row.rowId === "row-1")).toMatchObject({
      status: "failed",
      errorCode: "no_payment",
    });
  });
});
