import { expect, test } from "bun:test";

import type { SupabaseClient } from "@supabase/supabase-js";

import { publishReceipt, ReceiptNotPublishableError } from "./receiptPublish.server";

function clientWith(result: { data?: unknown; error?: unknown }) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const client = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return { data: result.data ?? null, error: result.error ?? null };
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

test("publishes through the audited database function", async () => {
  const { client, calls } = clientWith({
    data: [{ receipt_id: "r-1", published_at: "2026-11-24T12:00:00Z", changed: true }],
  });
  await expect(publishReceipt(client, "r-1", "actor-1")).resolves.toEqual({
    receiptId: "r-1",
    publishedAt: "2026-11-24T12:00:00Z",
    changed: true,
  });
  expect(calls).toEqual([
    { fn: "publish_receipt_with_audit", args: { p_receipt_id: "r-1", p_actor: "actor-1" } },
  ]);
});

test("refuses a receipt without a stored PDF", async () => {
  const { client } = clientWith({
    error: { code: "22023", message: "receipt_pdf_missing" },
  });
  await expect(publishReceipt(client, "r-1", "actor-1")).rejects.toBeInstanceOf(
    ReceiptNotPublishableError,
  );
});

test("refuses a voided receipt and surfaces other failures", async () => {
  const voided = clientWith({ error: { code: "22023", message: "receipt_not_issued" } });
  await expect(publishReceipt(voided.client, "r-1", "actor-1")).rejects.toBeInstanceOf(
    ReceiptNotPublishableError,
  );

  const broken = clientWith({ error: { code: "50000", message: "boom" } });
  await expect(publishReceipt(broken.client, "r-1", "actor-1")).rejects.toEqual({
    code: "50000",
    message: "boom",
  });
});
