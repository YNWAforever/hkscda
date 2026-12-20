import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import type { CatchUpResponse } from "../../../lib/admin/catchUp";
import {
  createSupabaseCatchUpRepository,
  markCatchUp,
  readCatchUp,
  type CatchUpActor,
} from "../../../lib/admin/catchUp.server";
import {
  createSupabaseSetupHealthRepository,
  readSetupHealth,
} from "../../../lib/admin/setupHealth.server";
import { requireAdmin } from "../../../lib/admin/session.server";
import {
  InvalidRequestJsonError,
  readBoundedJson,
  RequestBodyTooLargeError,
} from "../../../lib/http/publicJson.server";
import { createSupabaseServiceClient } from "../../../lib/supabase.server";

const headers = { "cache-control": "no-store" };
const markCommandSchema = z.object({ action: z.literal("mark_caught_up") }).strict();

export function createCatchUpHandler(deps: {
  authorize: (request: Request) => Promise<CatchUpActor>;
  read: (actor: CatchUpActor) => Promise<CatchUpResponse>;
  mark: (
    actor: CatchUpActor,
  ) => Promise<{ kind: "marked"; lastCaughtUpAt: string } | { kind: "incomplete" }>;
}) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "GET" && request.method !== "POST") {
      return Response.json({ error: "Method not allowed" }, { status: 405, headers });
    }
    try {
      const actor = await deps.authorize(request);
      if (request.method === "GET") {
        return Response.json(await deps.read(actor), { status: 200, headers });
      }
      markCommandSchema.parse(await readBoundedJson(request, 1024));
      const result = await deps.mark(actor);
      if (result.kind === "incomplete") {
        return Response.json(
          { error: "Catch-up summary is incomplete; retry before marking caught up" },
          { status: 409, headers },
        );
      }
      return Response.json({ lastCaughtUpAt: result.lastCaughtUpAt }, { status: 200, headers });
    } catch (error) {
      if (error instanceof Response) {
        return Response.json({ error: "Access denied" }, { status: error.status, headers });
      }
      if (error instanceof RequestBodyTooLargeError) {
        return Response.json({ error: "Request too large" }, { status: 413, headers });
      }
      if (error instanceof z.ZodError || error instanceof InvalidRequestJsonError) {
        return Response.json({ error: "Invalid catch-up request" }, { status: 400, headers });
      }
      console.error("Admin catch-up request failed");
      return Response.json({ error: "Catch-up unavailable" }, { status: 503, headers });
    }
  };
}

function liveHandler(request: Request) {
  const client = createSupabaseServiceClient();
  const repository = createSupabaseCatchUpRepository(client);
  async function actorFor(input: Request): Promise<CatchUpActor> {
    const user = await requireAdmin(input, ["staff", "treasurer", "admin"], client);
    return { authUserId: user.authUserId, role: user.role, email: user.email };
  }
  function readHealth(role: CatchUpActor["role"]) {
    return readSetupHealth(role, createSupabaseSetupHealthRepository(client), undefined, {
      includeTaskChecks: false,
    });
  }
  return createCatchUpHandler({
    authorize: actorFor,
    read: (actor) => readCatchUp(actor, repository, () => readHealth(actor.role)),
    mark: (actor) => markCatchUp(actor, repository, () => readHealth(actor.role)),
  })(request);
}

export const Route = createFileRoute("/api/admin/catch-up")({
  server: {
    handlers: {
      GET: ({ request }) => liveHandler(request),
      POST: ({ request }) => liveHandler(request),
    },
  },
});
