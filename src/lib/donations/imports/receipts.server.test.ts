import { describe, expect, test } from "bun:test";
import { batchReceiptTestClient } from "./batchReceiptTestClient";
import { listImportBatchRows } from "./batchReceipts.server";

import { issueImportReceipts } from "./receipts.server";

type Row = {
  id: string;
  ordinal: number;
  donation_id: string | null;
  amount_cents: number | null;
  receipt_id: string | null;
};

const rows: Row[] = [
  { id: "row-1", ordinal: 1, donation_id: "don-1", amount_cents: 10_000, receipt_id: null },
  { id: "row-2", ordinal: 2, donation_id: "don-2", amount_cents: 9_999, receipt_id: null },
  { id: "row-3", ordinal: 3, donation_id: "don-3", amount_cents: 20_000, receipt_id: "already" },
];

describe("imported donation receipts", () => {
  test("issues eligible rows, reports a row below the IRD minimum and skips receipted rows", async () => {
    const { client, updates } = batchReceiptTestClient(rows, [
      { id: "already", receipt_no: "R3", donation_ids: ["don-3"], pdf_url: "3.pdf" },
    ]);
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
    const { client } = batchReceiptTestClient([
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

test("history includes late rows beyond the PostgREST cap and uses the retained donation amount", async () => {
  const rows = Array.from({ length: 1001 }, (_, i) => ({
    id: `r${i + 1}`,
    ordinal: i + 1,
    donation_id: `d${i + 1}`,
    amount_cents: 15000,
    refunded_cents: i === 0 ? 10000 : 0,
  }));
  const { client } = batchReceiptTestClient(rows, [
    { id: "last", receipt_no: "R1001", pdf_url: "last.pdf", donation_ids: ["d1001"] },
  ]);
  const history = await listImportBatchRows(client, "saved");
  expect(history).toHaveLength(1001);
  expect(history[0].eligible).toBe(false);
  expect(history.at(-1)).toMatchObject({
    ordinal: 1001,
    receiptNo: "R1001",
    eligible: true,
    hasPdf: true,
  });
});

test("historical rows find unlinked receipts, repair an allocated number, and leave voids alone", async () => {
  const receipts = [
    { id: "1", receipt_no: "R1", donation_ids: ["don-1"], pdf_url: "1.pdf" },
    { id: "2", receipt_no: "R2", donation_ids: ["don-2"], pdf_url: null as string | null },
    { id: "3", receipt_no: "R3", donation_ids: ["don-3"], pdf_url: null, status: "void" },
  ];
  const { client } = batchReceiptTestClient(
    rows.map((row) => ({ ...row, amount_cents: 15000 })),
    receipts,
  );
  const calls: string[] = [];
  const deps = {
    issue: async (_: unknown, donationId: string) => {
      calls.push(donationId);
      receipts[1].pdf_url = "2.pdf";
      return { receiptNo: "R2" };
    },
  };
  const before = await listImportBatchRows(client, "batch");
  expect(before.map((r) => [r.receiptNo, r.receiptStatus, r.hasPdf])).toEqual([
    ["R1", "issued", true],
    ["R2", "issued", false],
    ["R3", "void", false],
  ]);
  expect(
    (await issueImportReceipts(client, "actor", { batchId: "batch" }, deps)).rows[0]?.receiptNo,
  ).toBe("R2");
  expect((await issueImportReceipts(client, "actor", { batchId: "batch" }, deps)).issuedCount).toBe(
    0,
  );
  expect(calls).toEqual(["don-2"]);
});
