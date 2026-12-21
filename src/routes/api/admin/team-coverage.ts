import { createFileRoute } from "@tanstack/react-router";

import { requireAdmin } from "../../../lib/admin/session.server";
import { createSupabaseServiceClient } from "../../../lib/supabase.server";
import {
  createSupabaseTeamCoverageRepository,
  type TeamCoverage,
} from "../../../lib/operations/teamCoverage.server";

export function createTeamCoverageHandler(deps: {
  authorize: (request: Request) => Promise<string>;
  read: (actorAuthUserId: string) => Promise<TeamCoverage>;
}) {
  return async (request: Request): Promise<Response> => {
    const headers = { "cache-control": "no-store" };
    if (request.method !== "GET") {
      return Response.json({ error: "Method not allowed" }, { status: 405, headers });
    }
    try {
      const actor = await deps.authorize(request);
      const coverage = await deps.read(actor);
      return Response.json({ coverage }, { status: 200, headers });
    } catch (error) {
      if (error instanceof Response) {
        return Response.json({ error: "Access denied" }, { status: error.status, headers });
      }
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      if (code === "42501") {
        return Response.json({ error: "Access denied" }, { status: 403, headers });
      }
      console.error("Admin team coverage unavailable");
      return Response.json({ error: "Temporarily unavailable" }, { status: 503, headers });
    }
  };
}

function liveHandler(request: Request) {
  const client = createSupabaseServiceClient();
  return createTeamCoverageHandler({
    authorize: async (input) =>
      (await requireAdmin(input, ["staff", "treasurer", "admin"], client)).authUserId,
    read: createSupabaseTeamCoverageRepository(client).read,
  })(request);
}

export const Route = createFileRoute("/api/admin/team-coverage")({
  server: { handlers: { GET: ({ request }) => liveHandler(request) } },
});
