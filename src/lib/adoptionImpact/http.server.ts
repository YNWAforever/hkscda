import { z } from "zod";

import { readAdminJson } from "../http/adminJson.server";
import { RequestBodyTooLargeError } from "../http/publicJson.server";
import { AdoptionImpactConflictError, AdoptionImpactWindowError } from "./service";

type HandlerContext = { request: Request };
type AdminIdentity = { authUserId: string };
type HandlerService = {
  list(): Promise<unknown>;
  save(input: { actorUserId: string; input: unknown }): Promise<unknown>;
  clear(input: { actorUserId: string; input: unknown }): Promise<unknown>;
};

function requestId(request: Request) {
  return request.headers.get("x-request-id")?.trim() || crypto.randomUUID();
}

function jsonResponse(body: unknown, id: string, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("cache-control", "no-store");
  headers.set("x-request-id", id);
  return Response.json(body, { ...init, headers });
}

async function jsonBody(request: Request, id: string) {
  try {
    return await readAdminJson(request);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError)
      throw jsonResponse({ error: "Request body too large" }, id, { status: 413 });
    throw jsonResponse({ error: "Invalid JSON body" }, id, { status: 400 });
  }
}

function errorCode(error: unknown) {
  return error && typeof error === "object" && "code" in error
    ? String((error as { code?: unknown }).code)
    : null;
}

async function withErrors(request: Request, operation: (id: string) => Promise<Response>) {
  const id = requestId(request);
  try {
    return await operation(id);
  } catch (error) {
    if (error instanceof Response) {
      const text = await error.text();
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        body = { error: text || "Request failed" };
      }
      return jsonResponse(body, id, { status: error.status });
    }
    if (error instanceof z.ZodError) {
      return jsonResponse(
        {
          error: "Invalid adoption impact request",
          issues: error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        },
        id,
        { status: 422 },
      );
    }
    if (error instanceof AdoptionImpactWindowError)
      return jsonResponse({ error: error.message }, id, { status: 422 });
    if (error instanceof AdoptionImpactConflictError)
      return jsonResponse({ error: error.message }, id, { status: 409 });
    const code = errorCode(error);
    if (code === "40001")
      return jsonResponse({ error: "Stale adoption figure version" }, id, { status: 409 });
    if (code === "P0002")
      return jsonResponse({ error: "Adoption figure not found" }, id, { status: 404 });
    if (code === "42501") return jsonResponse({ error: "Forbidden" }, id, { status: 403 });
    if (code === "22023")
      return jsonResponse({ error: "Invalid adoption figure" }, id, { status: 422 });
    console.error("Adoption impact request failed", { requestId: id, error });
    return jsonResponse({ error: "Could not process adoption impact request" }, id, {
      status: 500,
    });
  }
}

export function createAdoptionImpactHandlers({
  requireAdmin,
  service,
}: {
  requireAdmin(request: Request): Promise<AdminIdentity>;
  service: HandlerService;
}) {
  return {
    list({ request }: HandlerContext) {
      return withErrors(request, async (id) => {
        await requireAdmin(request);
        return jsonResponse(await service.list(), id);
      });
    },

    save({ request }: HandlerContext) {
      return withErrors(request, async (id) => {
        const admin = await requireAdmin(request);
        const body = await jsonBody(request, id);
        return jsonResponse(await service.save({ actorUserId: admin.authUserId, input: body }), id);
      });
    },

    clear({ request }: HandlerContext) {
      return withErrors(request, async (id) => {
        const admin = await requireAdmin(request);
        const body = await jsonBody(request, id);
        return jsonResponse(
          await service.clear({ actorUserId: admin.authUserId, input: body }),
          id,
        );
      });
    },
  };
}

export function createAdoptionImpactImportHandlers({
  requireAdmin,
  service,
}: {
  requireAdmin(request: Request): Promise<AdminIdentity>;
  service: {
    preview(input: unknown): Promise<unknown>;
    commit(actorUserId: string, input: unknown): Promise<unknown>;
    history(): Promise<unknown>;
  };
}) {
  return {
    preview({ request }: HandlerContext) {
      return withErrors(request, async (id) => {
        await requireAdmin(request);
        return jsonResponse(await service.preview(await jsonBody(request, id)), id);
      });
    },
    commit({ request }: HandlerContext) {
      return withErrors(request, async (id) => {
        const actor = await requireAdmin(request);
        return jsonResponse(
          await service.commit(actor.authUserId, await jsonBody(request, id)),
          id,
        );
      });
    },
    history({ request }: HandlerContext) {
      return withErrors(request, async (id) => {
        await requireAdmin(request);
        return jsonResponse(await service.history(), id);
      });
    },
  };
}
