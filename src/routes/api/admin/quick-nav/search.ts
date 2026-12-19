import { createFileRoute } from "@tanstack/react-router";

import type { AdminRole } from "../../../../lib/admin/access";
import {
  createSupabaseServiceClient,
  requireAdmin,
} from "../../../../lib/donations/supabase.server";
import {
  QUICK_NAV_SEARCH_MAX_LENGTH,
  QUICK_NAV_SEARCH_MIN_LENGTH,
  type QuickNavRecordHit,
} from "../../../../lib/operations/quickNavRecords";
import { searchAdminQuickNavRecords } from "../../../../lib/operations/quickNavSearch.server";

const headers = { "cache-control": "no-store" };

type Dependencies = {
  authorize: (request: Request) => Promise<AdminRole>;
  search: (role: AdminRole, query: string) => Promise<QuickNavRecordHit[]>;
};

export function createQuickNavSearchHandler(deps: Dependencies) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "GET") {
      return Response.json({ error: "Method not allowed" }, { status: 405, headers });
    }
    try {
      const role = await deps.authorize(request);
      const term = (new URL(request.url).searchParams.get("q") ?? "").trim();
      if (term.length < QUICK_NAV_SEARCH_MIN_LENGTH) {
        return Response.json([], { headers });
      }
      if (term.length > QUICK_NAV_SEARCH_MAX_LENGTH) {
        return Response.json({ error: "Search query too long" }, { status: 400, headers });
      }
      return Response.json(await deps.search(role, term), { headers });
    } catch (error) {
      if (error instanceof Response) {
        return Response.json({ error: "Access denied" }, { status: error.status, headers });
      }
      console.error("Admin quick nav record search failed");
      return Response.json({ error: "Record search unavailable" }, { status: 503, headers });
    }
  };
}

function liveHandler(request: Request) {
  const client = createSupabaseServiceClient();
  return createQuickNavSearchHandler({
    authorize: async (input) =>
      (await requireAdmin(input, ["staff", "treasurer", "admin"], client)).role,
    search: (role, query) => searchAdminQuickNavRecords(client, role, query),
  })(request);
}

export const Route = createFileRoute("/api/admin/quick-nav/search")({
  server: {
    handlers: {
      GET: ({ request }) => liveHandler(request),
    },
  },
});
