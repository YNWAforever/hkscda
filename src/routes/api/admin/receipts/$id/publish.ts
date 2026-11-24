import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import {
  publishReceipt,
  ReceiptNotPublishableError,
} from "../../../../../lib/donations/receiptPublish.server";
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

export const Route = createFileRoute("/api/admin/receipts/$id/publish")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        try {
          const client = createSupabaseServiceClient();
          const admin = await requireAdmin(request, ["treasurer", "admin"], client);
          const { id } = receiptParamsSchema.parse(params);
          return jsonResponse(await publishReceipt(client, id, admin.authUserId));
        } catch (error) {
          if (error instanceof Response) return error;
          if (error instanceof z.ZodError) {
            return jsonResponse({ error: "Invalid receipt id" }, { status: 400 });
          }
          if (error instanceof ReceiptNotPublishableError) {
            return jsonResponse(
              {
                error: "Only an issued receipt with a stored PDF can be published",
                code: error.code,
              },
              { status: 409 },
            );
          }
          console.error(error);
          return jsonResponse({ error: "Could not publish the receipt" }, { status: 500 });
        }
      },
    },
  },
});
