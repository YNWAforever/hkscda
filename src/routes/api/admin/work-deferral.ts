import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { requireAdmin } from "../../../lib/admin/session.server";
import {
  InvalidRequestJsonError,
  readBoundedJson,
  RequestBodyTooLargeError,
} from "../../../lib/http/publicJson.server";
import {
  createSupabaseWorkDeferralRepository,
  type WorkDeferralRepository,
} from "../../../lib/operations/workDeferral.server";
import { workDeferralCommandSchema } from "../../../lib/operations/workDeferral";
import { createSupabaseServiceClient } from "../../../lib/supabase.server";

const headers = { "cache-control": "no-store" };

export function createWorkDeferralHandler(deps: {
  authorize: (request: Request) => Promise<{ authUserId: string }>;
  repository: WorkDeferralRepository;
}) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") {
      return Response.json({ error: "Method not allowed" }, { status: 405, headers });
    }
    try {
      const actor = await deps.authorize(request);
      let command;
      try {
        command = workDeferralCommandSchema.parse(await readBoundedJson(request, 4096));
      } catch (error) {
        if (error instanceof RequestBodyTooLargeError) {
          return Response.json({ error: "Request too large" }, { status: 413, headers });
        }
        if (error instanceof z.ZodError || error instanceof InvalidRequestJsonError) {
          return Response.json({ error: "Invalid deferral request" }, { status: 400, headers });
        }
        throw error;
      }
      const result = await deps.repository.set(actor.authUserId, command);
      return Response.json(result, { status: 200, headers });
    } catch (error) {
      if (error instanceof Response) {
        return Response.json({ error: "Access denied" }, { status: error.status, headers });
      }
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      if (code === "42501") {
        return Response.json({ error: "Access denied" }, { status: 403, headers });
      }
      if (code === "22023") {
        return Response.json({ error: "Invalid deferral request" }, { status: 400, headers });
      }
      if (code === "P0002") {
        return Response.json({ error: "Follow-up unavailable" }, { status: 404, headers });
      }
      console.error("Admin work deferral unavailable");
      return Response.json({ error: "Temporarily unavailable" }, { status: 503, headers });
    }
  };
}

function liveHandler(request: Request) {
  const client = createSupabaseServiceClient();
  return createWorkDeferralHandler({
    authorize: (input) => requireAdmin(input, ["staff", "admin"], client),
    repository: createSupabaseWorkDeferralRepository(client),
  })(request);
}

export const Route = createFileRoute("/api/admin/work-deferral")({
  server: { handlers: { POST: ({ request }) => liveHandler(request) } },
});
