import { createFileRoute } from "@tanstack/react-router";

import {
  createAdoptionImpactHandlers,
  createAdoptionImpactImportHandlers,
} from "../../../lib/adoptionImpact/http.server";
import { createAdoptionImpactImport } from "../../../lib/adoptionImpact/import.server";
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

function createImportHandlers() {
  const client = createSupabaseServiceClient();
  return createAdoptionImpactImportHandlers({
    requireAdmin: (request) => requireAdmin(request, ["staff", "admin"], client),
    service: createAdoptionImpactImport(client),
  });
}

export const Route = createFileRoute("/api/admin/adoption-impact")({
  server: {
    handlers: {
      GET: ({ request }) =>
        new URL(request.url).searchParams.get("history") === "1"
          ? createImportHandlers().history({ request })
          : createHandlers().list({ request }),
      POST: ({ request }) => createHandlers().save({ request }),
      PATCH: ({ request }) => createImportHandlers().preview({ request }),
      PUT: ({ request }) => createImportHandlers().commit({ request }),
      DELETE: ({ request }) => createHandlers().clear({ request }),
    },
  },
});
