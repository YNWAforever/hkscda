import { createFileRoute } from "@tanstack/react-router";

import { requireAdmin } from "../../../lib/admin/session.server";
import { createSupabaseServiceClient } from "../../../lib/supabase.server";
import {
  createSupabaseTaskRepository,
  readTaskOverview,
  type TaskRepository,
} from "../../../lib/operations/taskOverview.server";
import type { AdminRole } from "../../../lib/admin/access";
import {
  unavailablePersonalWork,
  type PersonalWorkActor,
  type PersonalWorkOverview,
} from "../../../lib/operations/personalWork.server";

export function createTaskOverviewHandler(deps: {
  authorize: (request: Request) => Promise<AdminRole | PersonalWorkActor>;
  repository: TaskRepository;
}) {
  return async (request: Request): Promise<Response> => {
    const headers = { "cache-control": "no-store" };
    if (request.method !== "GET") {
      return Response.json({ error: "Method not allowed" }, { status: 405, headers });
    }
    try {
      const authorized = await deps.authorize(request);
      const role = typeof authorized === "string" ? authorized : authorized.role;
      const cards = await readTaskOverview(role, deps.repository);
      let personal: PersonalWorkOverview | undefined;
      if (typeof authorized !== "string" && deps.repository.personal) {
        try {
          personal = await deps.repository.personal(authorized);
        } catch {
          personal = unavailablePersonalWork(role);
        }
      }
      return Response.json({ cards, ...(personal ? { personal } : {}) }, { status: 200, headers });
    } catch (error) {
      if (error instanceof Response) {
        return Response.json({ error: "Access denied" }, { status: error.status, headers });
      }
      console.error("Admin task overview unavailable");
      return Response.json({ error: "Temporarily unavailable" }, { status: 503, headers });
    }
  };
}

function liveHandler(request: Request) {
  const client = createSupabaseServiceClient();
  return createTaskOverviewHandler({
    authorize: async (input) => requireAdmin(input, ["staff", "treasurer", "admin"], client),
    repository: createSupabaseTaskRepository(client),
  })(request);
}

export const Route = createFileRoute("/api/admin/task-overview")({
  server: { handlers: { GET: ({ request }) => liveHandler(request) } },
});
