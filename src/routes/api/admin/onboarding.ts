import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { ONBOARDING_STEP_IDS } from "../../../lib/admin/onboarding";
import type { OnboardingResponse, OnboardingStepId } from "../../../lib/admin/onboarding";
import {
  createSupabaseOnboardingRepository,
  readOnboarding,
  updateOnboarding,
  type OnboardingActor,
} from "../../../lib/admin/onboarding.server";
import { requireAdmin } from "../../../lib/admin/session.server";
import {
  InvalidRequestJsonError,
  readBoundedJson,
  RequestBodyTooLargeError,
} from "../../../lib/http/publicJson.server";
import { createSupabaseServiceClient } from "../../../lib/supabase.server";

const headers = { "cache-control": "no-store" };
const stepIdSchema = z.enum(ONBOARDING_STEP_IDS);
const commandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("complete_step"), stepId: stepIdSchema }).strict(),
  z.object({ action: z.literal("dismiss") }).strict(),
  z.object({ action: z.literal("reopen") }).strict(),
]);

export function createOnboardingHandler(deps: {
  authorize: (request: Request) => Promise<OnboardingActor>;
  read: (actor: OnboardingActor) => Promise<OnboardingResponse>;
  update: (
    actor: OnboardingActor,
    command:
      | { action: "complete_step"; stepId: OnboardingStepId }
      | { action: "dismiss" }
      | { action: "reopen" },
  ) => Promise<{ kind: "updated"; response: OnboardingResponse } | { kind: "invalid" }>;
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
      const command = commandSchema.parse(await readBoundedJson(request, 1024));
      const result = await deps.update(actor, command);
      if (result.kind === "invalid") {
        return Response.json({ error: "Invalid onboarding step" }, { status: 400, headers });
      }
      return Response.json(result.response, { status: 200, headers });
    } catch (error) {
      if (error instanceof Response) {
        return Response.json({ error: "Access denied" }, { status: error.status, headers });
      }
      if (error instanceof RequestBodyTooLargeError) {
        return Response.json({ error: "Request too large" }, { status: 413, headers });
      }
      if (error instanceof z.ZodError || error instanceof InvalidRequestJsonError) {
        return Response.json({ error: "Invalid onboarding request" }, { status: 400, headers });
      }
      console.error("Admin onboarding request failed");
      return Response.json({ error: "Onboarding unavailable" }, { status: 503, headers });
    }
  };
}

function liveHandler(request: Request) {
  const client = createSupabaseServiceClient();
  const repository = createSupabaseOnboardingRepository(client);
  async function actorFor(input: Request): Promise<OnboardingActor> {
    const user = await requireAdmin(input, ["staff", "treasurer", "admin"], client);
    return { authUserId: user.authUserId, role: user.role, email: user.email };
  }
  return createOnboardingHandler({
    authorize: actorFor,
    read: (actor) => readOnboarding(actor, repository),
    update: (actor, command) => updateOnboarding(actor, command, repository),
  })(request);
}

export const Route = createFileRoute("/api/admin/onboarding")({
  server: {
    handlers: {
      GET: ({ request }) => liveHandler(request),
      POST: ({ request }) => liveHandler(request),
    },
  },
});
