import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import {
  ensureReceiptDownloadLink,
  ReceiptNotDownloadableError,
} from "../../../../../lib/donations/receiptDownload.server";
import { ReceiptStorageUnavailableError } from "../../../../../lib/donations/receiptStorage";
import {
  createSupabaseServiceClient,
  requireAdmin,
} from "../../../../../lib/donations/supabase.server";

const receiptParamsSchema = z.object({
  id: z.string().uuid(),
});

function jsonResponse(body: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("cache-control", "no-store");
  return Response.json(body, { ...init, headers });
}

export const Route = createFileRoute("/api/admin/receipts/$id/download")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const client = createSupabaseServiceClient();
          const admin = await requireAdmin(request, ["treasurer", "admin"], client);
          const { id } = receiptParamsSchema.parse(params);
          return jsonResponse(await ensureReceiptDownloadLink(client, id, admin.authUserId));
        } catch (error) {
          if (error instanceof Response) return error;
          if (error instanceof z.ZodError) {
            return jsonResponse({ error: "Invalid receipt id" }, { status: 400 });
          }
          if (error instanceof ReceiptNotDownloadableError) {
            return jsonResponse({ error: "This receipt has no PDF to download" }, { status: 404 });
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
          return jsonResponse({ error: "Could not prepare the receipt download" }, { status: 500 });
        }
      },
    },
  },
});
