/**
 * Confirm step: one batch, its selected rows, then one RPC per row. The row payload is
 * re-derived from the uploaded bytes, so the browser cannot change an amount between
 * preview and confirm.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { ImportPlatform } from "./profiles";
import { selectionExceedsBatchLimit } from "./preview";
import { buildStoredPreview } from "./previewService.server";

export class ImportConflictError extends Error {
  constructor(readonly code: "duplicate_file" | "nothing_to_import" | "batch_limit_exceeded") {
    super(code);
    this.name = "ImportConflictError";
  }
}

export type ImportRowOutcome = {
  ordinal: number;
  rowId: string;
  status: "imported" | "failed";
  donationId: string | null;
  errorCode: string | null;
};

export type ImportApplyResult = {
  batchId: string;
  sha256: string;
  importedCount: number;
  failedCount: number;
  rows: ImportRowOutcome[];
};

const RPC_ERROR_MESSAGES: Record<string, string> = {
  import_admin_required: "not_allowed",
  import_row_not_found: "row_missing",
  import_row_not_retryable: "row_not_retryable",
  import_row_invalid_amount: "invalid_amount",
  import_row_missing_email: "missing_email",
  import_row_invalid_date: "invalid_date",
  import_supporter_unavailable: "supporter_unavailable",
  import_duplicate_payment: "duplicate_row",
};

function rpcErrorCode(error: unknown): string {
  const message =
    error && typeof error === "object" && "message" in error && typeof error.message === "string"
      ? error.message
      : "";
  for (const [needle, code] of Object.entries(RPC_ERROR_MESSAGES)) {
    if (message.includes(needle)) return code;
  }
  return "import_failed";
}

export async function applyDonationImport(
  client: SupabaseClient,
  actorUserId: string,
  input: {
    platform: ImportPlatform;
    fileName: string;
    bytes: Uint8Array;
    fxRate: number | null;
    ordinals?: number[];
  },
): Promise<ImportApplyResult> {
  const preview = await buildStoredPreview(client, {
    platform: input.platform,
    fileName: input.fileName,
    bytes: input.bytes,
    fxRate: input.fxRate,
  });
  if (preview.duplicateFile) throw new ImportConflictError("duplicate_file");

  const wanted = new Set(input.ordinals ?? []);
  const selected = preview.rows.filter(
    (row) => row.status === "ok" && (wanted.size === 0 || wanted.has(row.ordinal)),
  );
  if (selected.length === 0) throw new ImportConflictError("nothing_to_import");
  // The HK$5,000,000 batch ceiling was declared (and its 409 message written) but never
  // checked, so one confirm could credit any total. Refuse before writing anything.
  if (selectionExceedsBatchLimit(selected)) throw new ImportConflictError("batch_limit_exceeded");

  const { data: batch, error: batchError } = await client
    .from("donation_import_batch")
    .insert({
      platform: input.platform,
      file_sha256: preview.sha256,
      file_name: input.fileName,
      fx_rate: input.fxRate,
      row_count: selected.length,
      created_by: actorUserId,
    })
    .select("id")
    .single();
  if (batchError) {
    if (batchError.code === "23505") throw new ImportConflictError("duplicate_file");
    throw batchError;
  }
  const batchId = (batch as { id: string }).id;

  const { data: insertedRows, error: insertError } = await client
    .from("donation_import_row")
    .insert(
      selected.map((row) => ({
        batch_id: batchId,
        ordinal: row.ordinal,
        fingerprint: row.fingerprint,
        provider_ref: row.providerRef,
        donor_name: row.donorName,
        donor_email: row.donorEmail,
        amount_cents: row.hkdCents,
        currency: row.currency,
        donation_at: row.donationAt,
        purpose: "general",
        purpose_label: row.purposeLabel,
        raw: {
          ...row.raw,
          sourceAmountCents: row.amountCents,
          sourceCurrency: row.currency,
          fxRate: input.fxRate,
        },
        status: "pending",
      })),
    )
    .select("id,ordinal");
  if (insertError) throw insertError;

  const rowIdByOrdinal = new Map<number, string>(
    ((insertedRows ?? []) as Array<{ id: string; ordinal: number }>).map((row) => [
      row.ordinal,
      row.id,
    ]),
  );

  const outcomes: ImportRowOutcome[] = [];
  for (const row of selected) {
    const rowId = rowIdByOrdinal.get(row.ordinal);
    if (!rowId) continue;
    const { data, error } = await client.rpc("record_imported_donation_with_audit", {
      p_row_id: rowId,
      p_actor: actorUserId,
    });
    if (error) {
      const errorCode = rpcErrorCode(error);
      await client
        .from("donation_import_row")
        .update({ status: "failed", error_code: errorCode })
        .eq("id", rowId);
      outcomes.push({ ordinal: row.ordinal, rowId, status: "failed", donationId: null, errorCode });
      continue;
    }
    const payload = (data ?? {}) as { donationId?: string };
    outcomes.push({
      ordinal: row.ordinal,
      rowId,
      status: "imported",
      donationId: payload.donationId ?? null,
      errorCode: null,
    });
  }

  const importedCount = outcomes.filter((outcome) => outcome.status === "imported").length;
  return {
    batchId,
    sha256: preview.sha256,
    importedCount,
    failedCount: outcomes.length - importedCount,
    rows: outcomes,
  };
}
