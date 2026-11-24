import type { SupabaseClient } from "@supabase/supabase-js";

export class ReceiptNotPublishableError extends Error {
  readonly code = "receipt_not_publishable" as const;

  constructor(readonly reason: "not_issued" | "pdf_missing") {
    super(`Receipt cannot be published: ${reason}`);
    this.name = "ReceiptNotPublishableError";
  }
}

export type ReceiptPublication = { receiptId: string; publishedAt: string; changed: boolean };

type RpcRow = { receipt_id: string; published_at: string; changed: boolean };

function errorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const code = "code" in error && typeof error.code === "string" ? error.code : null;
  const message = "message" in error && typeof error.message === "string" ? error.message : "";
  if (message.includes("receipt_pdf_missing")) return "receipt_pdf_missing";
  if (message.includes("receipt_not_issued")) return "receipt_not_issued";
  return code;
}

/**
 * Make a verified receipt visible to its donor. The database function does the state change and
 * the audit row together, and is idempotent: publishing an already published receipt returns the
 * original timestamp with `changed: false`.
 */
export async function publishReceipt(
  client: SupabaseClient,
  receiptId: string,
  actorUserId: string,
): Promise<ReceiptPublication> {
  const { data, error } = await client.rpc("publish_receipt_with_audit", {
    p_receipt_id: receiptId,
    p_actor: actorUserId,
  });
  if (error) {
    const code = errorCode(error);
    if (code === "receipt_pdf_missing") throw new ReceiptNotPublishableError("pdf_missing");
    if (code === "receipt_not_issued") throw new ReceiptNotPublishableError("not_issued");
    throw error;
  }
  const row = (Array.isArray(data) ? data[0] : data) as RpcRow | null;
  if (!row) throw new ReceiptNotPublishableError("not_issued");
  return { receiptId: row.receipt_id, publishedAt: row.published_at, changed: row.changed };
}
