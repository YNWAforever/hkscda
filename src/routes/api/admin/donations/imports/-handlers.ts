import { listImportBatchRows } from "../../../../../lib/donations/imports/batchReceipts.server";
import { z } from "zod";

import {
  createSupabaseServiceClient,
  requireAdmin,
} from "../../../../../lib/donations/supabase.server";
import {
  applyDonationImport,
  ImportBatchNotFoundError,
  ImportConflictError,
  resumeDonationImport,
} from "../../../../../lib/donations/imports/apply.server";
import {
  buildStoredPreview,
  ImportFileError,
} from "../../../../../lib/donations/imports/previewService.server";
import {
  decodeImportContent,
  importApplyRequestSchema,
  importPreviewRequestSchema,
  importReceiptsRequestSchema,
} from "../../../../../lib/donations/imports/schemas";
import {
  issueImportReceipts,
  listImportBatches,
} from "../../../../../lib/donations/imports/receipts.server";
import { ReceiptStorageUnavailableError } from "../../../../../lib/donations/receiptStorage";
import {
  InvalidRequestJsonError,
  readBoundedJson,
  RequestBodyTooLargeError,
} from "../../../../../lib/http/publicJson.server";

/** A 2 MB export becomes ~2.7 MB of base64, so the JSON body ceiling is 4 MB. */
export const IMPORT_MAX_BODY_BYTES = 4 * 1024 * 1024;

const noStore = { "cache-control": "no-store" };

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: noStore });
}

const IMPORT_FILE_MESSAGES: Record<ImportFileError["code"], string> = {
  unreadable_file: "The file could not be read",
  unrecognised_layout: "This file does not look like a Give Asia or Alipay export",
  platform_mismatch: "The file belongs to a different platform",
  empty_file: "The file has no donation rows",
  too_many_rows: "The file has too many rows; split it",
};

const IMPORT_CONFLICT_MESSAGES: Record<ImportConflictError["code"], string> = {
  duplicate_file: "This file was already imported",
  nothing_to_import: "No rows are ready to import",
  batch_limit_exceeded: "The batch is larger than the HK$5,000,000 limit",
};

/** PostgREST answers 42P01/PGRST205 when the migration has not been applied yet. */
function isSchemaNotReady(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error && typeof error.code === "string" ? error.code : "";
  if (code === "42P01" || code === "PGRST205") return true;
  const message = "message" in error && typeof error.message === "string" ? error.message : "";
  return /relation .* does not exist|Could not find the table/iu.test(message);
}

function guard(operation: () => Promise<Response>) {
  return operation().catch((error: unknown) => {
    if (error instanceof Response && (error.status === 401 || error.status === 403)) {
      return json({ error: "Access denied" }, error.status);
    }
    if (error instanceof RequestBodyTooLargeError) {
      return json({ error: "File too large" }, 413);
    }
    if (error instanceof ImportFileError) {
      return json({ error: IMPORT_FILE_MESSAGES[error.code], code: error.code }, 400);
    }
    if (error instanceof ReceiptStorageUnavailableError) {
      console.error(
        "Receipt storage bucket is missing; create the receipts bucket in Supabase Storage",
      );
      return json(
        {
          error: {
            code: "storage_not_ready",
            message: "The receipt storage bucket has not been created yet",
          },
        },
        503,
      );
    }
    if (error instanceof ImportBatchNotFoundError) {
      return json({ error: "Import batch not found", code: "batch_not_found" }, 404);
    }
    if (error instanceof ImportConflictError) {
      return json({ error: IMPORT_CONFLICT_MESSAGES[error.code], code: error.code }, 409);
    }
    if (error instanceof z.ZodError || error instanceof InvalidRequestJsonError) {
      return json({ error: "Invalid import request" }, 400);
    }
    const code = error && typeof error === "object" && "code" in error ? error.code : null;
    if (code === "42501") return json({ error: "Access denied" }, 403);
    if (isSchemaNotReady(error)) {
      console.error(
        "Donation import tables are missing; apply supabase/migrations/20261122210000_external_donation_import.sql",
      );
      return json(
        {
          error: {
            code: "schema_not_ready",
            message: "The donation import tables have not been installed yet",
          },
        },
        503,
      );
    }
    console.error("Donation import failed", error);
    return json({ error: "Import unavailable" }, 503);
  });
}

export type ImportHandlerDependencies = {
  authorize: (request: Request) => Promise<{ actorUserId: string }>;
  preview: (
    actorUserId: string,
    input: {
      platform: "give_asia" | "alipay";
      fileName: string;
      bytes: Uint8Array;
      fxRate: number | null;
    },
  ) => Promise<unknown>;
  apply: (
    actorUserId: string,
    input: {
      platform: "give_asia" | "alipay";
      fileName: string;
      bytes: Uint8Array;
      fxRate: number | null;
      ordinals?: number[];
    },
  ) => Promise<unknown>;
  /** Records the still-pending rows of a batch whose apply stopped partway. */
  resume: (actorUserId: string, batchId: string) => Promise<unknown>;
  receipts: (
    actorUserId: string,
    input: { batchId: string; rowIds?: string[] },
  ) => Promise<unknown>;
  batches: () => Promise<unknown>;
  rows: (batchId: string) => Promise<unknown>;
};

/** Every row of a batch with its outcome, so failures stay visible after a refresh. */
export function createImportRowsHandler(deps: ImportHandlerDependencies) {
  return async (request: Request, batchId: string) =>
    guard(async () => {
      await deps.authorize(request);
      return json({ batchId, rows: await deps.rows(batchId) });
    });
}

export function createImportPreviewHandler(deps: ImportHandlerDependencies) {
  return async (request: Request) =>
    guard(async () => {
      const { actorUserId } = await deps.authorize(request);
      const body = importPreviewRequestSchema.parse(
        await readBoundedJson(request, IMPORT_MAX_BODY_BYTES),
      );
      const preview = await deps.preview(actorUserId, {
        platform: body.platform,
        fileName: body.fileName,
        bytes: decodeImportContent(body.contentBase64),
        fxRate: body.fxRate ?? null,
      });
      return json(preview);
    });
}

export function createImportApplyHandler(deps: ImportHandlerDependencies) {
  return async (request: Request) =>
    guard(async () => {
      const { actorUserId } = await deps.authorize(request);
      const body = importApplyRequestSchema.parse(
        await readBoundedJson(request, IMPORT_MAX_BODY_BYTES),
      );
      const result = await deps.apply(actorUserId, {
        platform: body.platform,
        fileName: body.fileName,
        bytes: decodeImportContent(body.contentBase64),
        fxRate: body.fxRate ?? null,
        ordinals: body.ordinals,
      });
      return json(result);
    });
}

const batchIdSchema = z.string().uuid();

/**
 * Resumes a batch: re-applying the same file is refused as `duplicate_file`, so this is how the
 * rows an interrupted apply left `pending` get imported. Same roles as apply (treasurer, admin);
 * each row is audited inside record_imported_donation_with_audit, as on apply.
 */
export function createImportResumeHandler(deps: ImportHandlerDependencies) {
  return async (request: Request, batchId: string) =>
    guard(async () => {
      const { actorUserId } = await deps.authorize(request);
      if (!batchIdSchema.safeParse(batchId).success) {
        return json({ error: "Import batch not found", code: "batch_not_found" }, 404);
      }
      return json(await deps.resume(actorUserId, batchId));
    });
}

export function createImportBatchesHandler(deps: ImportHandlerDependencies) {
  return async (request: Request) =>
    guard(async () => {
      await deps.authorize(request);
      return json({ batches: await deps.batches() });
    });
}

export function createImportReceiptsHandler(deps: ImportHandlerDependencies) {
  return async (request: Request, batchId: string) =>
    guard(async () => {
      const { actorUserId } = await deps.authorize(request);
      const body = importReceiptsRequestSchema.parse(
        await readBoundedJson(request, IMPORT_MAX_BODY_BYTES),
      );
      return json(await deps.receipts(actorUserId, { batchId, rowIds: body.rowIds }));
    });
}

export function createLiveImportDependencies(): ImportHandlerDependencies {
  const client = createSupabaseServiceClient();
  return {
    authorize: async (request) => {
      const admin = await requireAdmin(request, ["treasurer", "admin"], client);
      return { actorUserId: admin.authUserId };
    },
    preview: (_actorUserId, input) => buildStoredPreview(client, input),
    apply: (actorUserId, input) => applyDonationImport(client, actorUserId, input),
    resume: (actorUserId, batchId) => resumeDonationImport(client, actorUserId, batchId),
    receipts: (actorUserId, input) => issueImportReceipts(client, actorUserId, input),
    batches: () => listImportBatches(client),
    rows: (batchId) => listImportBatchRows(client, batchId),
  };
}
