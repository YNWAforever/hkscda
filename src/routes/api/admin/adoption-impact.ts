import { createFileRoute } from "@tanstack/react-router";

import { createAdoptionImpactHandlers } from "../../../lib/adoptionImpact/http.server";
import { createSupabaseAdoptionImpactRepository } from "../../../lib/adoptionImpact/repository.server";
import { createAdoptionImpactService } from "../../../lib/adoptionImpact/service";
import { createSupabaseServiceClient, requireAdmin } from "../../../lib/donations/supabase.server";

export function createHandlers() {
  const client = createSupabaseServiceClient();
  return createAdoptionImpactHandlers({
    requireAdmin: (request) => requireAdmin(request, ["staff", "admin"], client),
    service: createAdoptionImpactService({
      repo: createSupabaseAdoptionImpactRepository(client),
    }),
  });
}

export const Route = createFileRoute("/api/admin/adoption-impact")({
  server: {
    handlers: {
      GET: ({ request }) => createHandlers().list({ request }),
      POST: ({ request }) => createHandlers().save({ request }),
      DELETE: ({ request }) => createHandlers().clear({ request }),
    },
  },
});
