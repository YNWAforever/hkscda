import { createFileRoute } from "@tanstack/react-router";

import type { AdminRole } from "../../../lib/admin/access";
import { requireAdmin } from "../../../lib/admin/session.server";
import {
  createSupabaseSetupHealthRepository,
  readSetupHealth,
} from "../../../lib/admin/setupHealth.server";
import type { SetupHealthResponse } from "../../../lib/admin/setupHealth";
import { createSupabaseServiceClient } from "../../../lib/supabase.server";

export function createSetupHealthHandler(deps: {
  authorize: (request: Request) => Promise<AdminRole>;
  read: (role: AdminRole) => Promise<SetupHealthResponse>;
}) {
  return async (request: Request): Promise<Response> => {
    const headers = { "cache-control": "no-store" };
    if (request.method !== "GET") {
      return Response.json({ error: "Method not allowed" }, { status: 405, headers });
    }
    try {
      const role = await deps.authorize(request);
      return Response.json(await deps.read(role), { status: 200, headers });
    } catch (error) {
      if (error instanceof Response) {
        return Response.json({ error: "Access denied" }, { status: error.status, headers });
      }
      console.error("Admin setup health unavailable");
      return Response.json({ error: "Temporarily unavailable" }, { status: 503, headers });
    }
  };
}

function liveHandler(request: Request) {
  const client = createSupabaseServiceClient();
  return createSetupHealthHandler({
    authorize: async (input) =>
      (await requireAdmin(input, ["staff", "treasurer", "admin"], client)).role,
    read: async (role) => readSetupHealth(role, createSupabaseSetupHealthRepository(client)),
  })(request);
}

export const Route = createFileRoute("/api/admin/setup-health")({
  server: { handlers: { GET: ({ request }) => liveHandler(request) } },
});
