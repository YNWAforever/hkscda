import { createFileRoute } from "@tanstack/react-router";
import { ZodError } from "zod";

import {
  createSupabaseServiceClient,
  requireAdmin,
} from "../../../../lib/donations/supabase.server";
import {
  createPartnerLogoUpload,
  PARTNER_LOGO_BUCKET,
} from "../../../../lib/site/partnerLogos/repository.server";
import { partnerLogoUploadSchema } from "../../../../lib/site/partnerLogos/schemas";
import { createPartnerLogoService } from "../../../../lib/site/partnerLogos/service.server";

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export function createPartnerLogoHandlers() {
  const client = createSupabaseServiceClient();
  return {
    async list({ request }: { request: Request }) {
      const admin = await requireAdmin(request, ["staff", "admin"], client);
      const logos = await createPartnerLogoService({ client }).list();
      return json({ logos });
    },

    async command({ request }: { request: Request }) {
      const admin = await requireAdmin(request, ["staff", "admin"], client);
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid_request" }, 400);
      }
      try {
        const result = await createPartnerLogoService({ client }).command(admin.authUserId, body);
        return json({ result });
      } catch (error) {
        if (error instanceof ZodError) return json({ error: "invalid_request" }, 400);
        if (error && typeof error === "object" && "code" in error) {
          const code = String((error as { code?: unknown }).code);
          if (code === "22023") return json({ error: "invalid_request" }, 400);
          if (code === "P0002") return json({ error: "not_found" }, 404);
          if (code === "42501") return json({ error: "forbidden" }, 403);
        }
        throw error;
      }
    },

    async uploadTarget({ request }: { request: Request }) {
      const admin = await requireAdmin(request, ["staff", "admin"], client);
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid_request" }, 400);
      }
      const parsed = partnerLogoUploadSchema.safeParse(body);
      if (!parsed.success) return json({ error: "invalid_request" }, 400);
      const target = await createPartnerLogoUpload(client, {
        fileName: parsed.data.fileName,
        contentType: parsed.data.contentType,
      });
      return json({ ...target, bucket: PARTNER_LOGO_BUCKET });
    },
  };
}

export const Route = createFileRoute("/api/admin/site/partner-logos")({
  server: {
    handlers: {
      GET: ({ request }) => createPartnerLogoHandlers().list({ request }),
      POST: ({ request }) => createPartnerLogoHandlers().command({ request }),
    },
  },
});
