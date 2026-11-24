import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import {
  buildReceiptArchive,
  signReceiptArchiveFiles,
  ReceiptPdfMissingError,
  NoReceiptsToArchiveError,
  ReceiptArchiveTooLargeError,
} from "../../../../../../../lib/donations/imports/receiptArchive.server";
import { ReceiptStorageUnavailableError } from "../../../../../../../lib/donations/receiptStorage";
import {
  createSupabaseServiceClient,
  requireAdmin,
} from "../../../../../../../lib/donations/supabase.server";

const paramsSchema = z.object({
  batchId: z.string().uuid(),
});

function jsonResponse(body: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("cache-control", "no-store");
  return Response.json(body, { ...init, headers });
}

export const Route = createFileRoute("/api/admin/donations/imports/$batchId/receipts/archive")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const client = createSupabaseServiceClient();
          await requireAdmin(request, ["treasurer", "admin"], client);
          const { batchId } = paramsSchema.parse(params);
          if (new URL(request.url).searchParams.get("format") === "files")
            return jsonResponse(await signReceiptArchiveFiles(client, batchId));
          return jsonResponse(await buildReceiptArchive(client, batchId));
        } catch (error) {
          if (error instanceof Response) return error;
          if (error instanceof z.ZodError) {
            return jsonResponse({ error: "Invalid import batch id" }, { status: 400 });
          }
          if (error instanceof ReceiptPdfMissingError)
            return jsonResponse(
              {
                error: {
                  code: "receipt_pdf_missing",
                  message: "Prepare the missing PDFs before downloading this batch",
                },
              },
              { status: 409 },
            );
          if (error instanceof NoReceiptsToArchiveError) {
            return jsonResponse(
              {
                error: { message: error.message, code: "nothing_to_archive" },
                code: "nothing_to_archive",
              },
              { status: 409 },
            );
          }
          if (error instanceof ReceiptArchiveTooLargeError) {
            return jsonResponse(
              {
                error: { message: error.message, code: "archive_too_large" },
                code: "archive_too_large",
              },
              { status: 409 },
            );
          }
          if (error instanceof ReceiptStorageUnavailableError) {
            return jsonResponse(
              {
                error: {
                  code: "storage_not_ready",
                  message: "The receipt storage bucket has not been created yet",
                },
              },
              { status: 503 },
            );
          }
          console.error(error);
          return jsonResponse({ error: "Could not build the receipt archive" }, { status: 503 });
        }
      },
    },
  },
});
