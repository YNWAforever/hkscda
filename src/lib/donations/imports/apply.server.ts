/**
 * Confirm step: one atomic batch write, then one RPC per row. The row payload is
 * re-derived from the uploaded bytes, so the browser cannot change an amount between
 * preview and confirm. The batch and its rows commit together, so a failed row write
 * cannot leave an empty batch that the next upload of the same file sees as a duplicate.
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

export class ImportBatchNotFoundError extends Error {
  constructor() {
    super("import_batch_not_found");
    this.name = "ImportBatchNotFoundError";
  }
}

/**
 * Rows one resume request records. Apply writes one RPC per row, so a 2,000-row apply can time
 * out partway; each resume call stays well inside a function's time limit and reports how many
 * rows are still pending, and the panel calls it again until none are.
 */
export const IMPORT_RESUME_ROW_LIMIT = 100;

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

export type ImportResumeResult = {
  batchId: string;
  importedCount: number;
  failedCount: number;
  /** Rows of the batch still `pending` after this call; 0 means the batch is fully processed. */
  remainingCount: number;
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
  // Another import row with the same fingerprint was imported first (20261125150100).
  import_duplicate_row: "duplicate_row",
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

/**
 * One row through the atomic RPC. A refusal marks only that row failed, and only while it is
 * still `pending`: a concurrent apply or resume may have imported it, or recorded its own
 * outcome, in the meantime, and that outcome must not be overwritten.
 */
async function recordImportRow(
  client: SupabaseClient,
  actorUserId: string,
  row: { rowId: string; ordinal: number },
): Promise<ImportRowOutcome> {
  const { data, error } = await client.rpc("record_imported_donation_with_audit", {
    p_row_id: row.rowId,
    p_actor: actorUserId,
  });
  if (error) {
    const errorCode = rpcErrorCode(error);
    const { error: markError } = await client
      .from("donation_import_row")
      .update({ status: "failed", error_code: errorCode })
      .eq("id", row.rowId)
      .eq("status", "pending");
    // The row stays `pending` if this fails, so a resume retries it; the batch carries on.
    if (markError) console.error("Could not record the import row outcome", markError);
    return { ...row, status: "failed", donationId: null, errorCode };
  }
  const payload = (data ?? {}) as { donationId?: string };
  return { ...row, status: "imported", donationId: payload.donationId ?? null, errorCode: null };
}

function countOutcomes(outcomes: ImportRowOutcome[]) {
  const importedCount = outcomes.filter((outcome) => outcome.status === "imported").length;
  return { importedCount, failedCount: outcomes.length - importedCount };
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

  const { data: inserted, error: insertError } = await client.rpc(
    "insert_donation_import_batch_with_rows",
    {
      p_platform: input.platform,
      p_file_sha256: preview.sha256,
      p_file_name: input.fileName,
      p_fx_rate: input.fxRate,
      p_created_by: actorUserId,
      p_rows: selected.map((row) => ({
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
      })),
    },
  );
  if (insertError) {
    // A row collision rolls the whole write back. Only the file hash means this file is
    // already stored; any other unique violation must not be told to staff as duplicate_file.
    if (insertError.code === "23505" && insertError.message.includes("file_sha256")) {
      throw new ImportConflictError("duplicate_file");
    }
    throw insertError;
  }
  const written = readInsertedBatch(inserted);

  const rowIdByOrdinal = new Map<number, string>(written.rows.map((row) => [row.ordinal, row.id]));

  const outcomes: ImportRowOutcome[] = [];
  for (const row of selected) {
    const rowId = rowIdByOrdinal.get(row.ordinal);
    if (!rowId) continue;
    outcomes.push(await recordImportRow(client, actorUserId, { rowId, ordinal: row.ordinal }));
  }

  return {
    batchId: written.batchId,
    sha256: preview.sha256,
    ...countOutcomes(outcomes),
    rows: outcomes,
  };
}

function readInsertedBatch(data: unknown): {
  batchId: string;
  rows: Array<{ id: string; ordinal: number }>;
} {
  const payload = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  const rows = Array.isArray(payload?.rows) ? payload.rows : null;
  if (!payload || typeof payload.batchId !== "string" || !rows) {
    throw new Error("import batch write returned no batch");
  }
  return {
    batchId: payload.batchId,
    rows: rows.flatMap((row) => {
      if (!row || typeof row !== "object") return [];
      const record = row as { id?: unknown; ordinal?: unknown };
      if (typeof record.id !== "string" || typeof record.ordinal !== "number") return [];
      return [{ id: record.id, ordinal: record.ordinal }];
    }),
  };
}

async function countPendingRows(client: SupabaseClient, batchId: string) {
  const { count, error } = await client
    .from("donation_import_row")
    .select("id", { count: "exact", head: true })
    .eq("batch_id", batchId)
    .eq("status", "pending");
  if (error) throw error;
  return count ?? 0;
}

/**
 * Continues a batch whose apply stopped partway (a timeout, a closed tab): records up to
 * `limit` of its still-`pending` rows, in row order, through the same atomic RPC. It needs no
 * file: every row's payload was stored when the batch was created. Re-running it is safe: an
 * imported row is never pending again, the RPC replays a row imported meanwhile, and a batch
 * with nothing pending answers an empty result.
 */
export async function resumeDonationImport(
  client: SupabaseClient,
  actorUserId: string,
  batchId: string,
  options: { limit?: number } = {},
): Promise<ImportResumeResult> {
  const limit = Math.min(Math.max(options.limit ?? IMPORT_RESUME_ROW_LIMIT, 1), 500);
  const { data: batch, error: batchError } = await client
    .from("donation_import_batch")
    .select("id")
    .eq("id", batchId)
    .maybeSingle();
  if (batchError) throw batchError;
  if (!batch) throw new ImportBatchNotFoundError();

  const { data: pendingRows, error: rowsError } = await client
    .from("donation_import_row")
    .select("id,ordinal")
    .eq("batch_id", batchId)
    .eq("status", "pending")
    .order("ordinal", { ascending: true })
    .limit(limit);
  if (rowsError) throw rowsError;

  const outcomes: ImportRowOutcome[] = [];
  for (const row of (pendingRows ?? []) as Array<{ id: string; ordinal: number }>) {
    outcomes.push(
      await recordImportRow(client, actorUserId, { rowId: row.id, ordinal: row.ordinal }),
    );
  }

  return {
    batchId,
    ...countOutcomes(outcomes),
    remainingCount: await countPendingRows(client, batchId),
    rows: outcomes,
  };
}
