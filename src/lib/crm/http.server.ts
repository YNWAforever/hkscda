import { z } from "zod";
import { readAdminJson } from "../http/adminJson.server";
import { RequestBodyTooLargeError } from "../http/publicJson.server";

import type { AdminUser } from "../donations/supabase.server";
import { withCsvBom } from "./csv";
import { createCrmService } from "./service";
import { supporterUpdateSchema } from "./schemas";

type CrmService = ReturnType<typeof createCrmService>;

type HandlerContext = {
  request: Request;
  params?: Record<string, string | undefined>;
};

type CreateCrmHandlersArgs = {
  requireTreasurer: (request: Request) => Promise<AdminUser>;
  service: CrmService;
};

function searchParams(request: Request) {
  return Object.fromEntries(new URL(request.url).searchParams);
}

async function jsonBody(request: Request) {
  try {
    return await readAdminJson(request);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError)
      throw new Response(JSON.stringify({ error: "Request body too large" }), {
        status: 413,
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      });
    throw new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  }
}

function jsonResponse(body: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("cache-control", "no-store");
  return Response.json(body, { ...init, headers });
}

function csvResponse(csv: string, filename: "supporters.csv" | "donations.csv") {
  return new Response(withCsvBom(csv), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}

async function withCrmErrors(operation: () => Promise<Response>) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof z.ZodError) {
      return jsonResponse({ error: "Invalid CRM request" }, { status: 400 });
    }
    if (error && typeof error === "object" && "code" in error && error.code === "42501") {
      return jsonResponse({ error: "Forbidden" }, { status: 403 });
    }
    if (error && typeof error === "object" && "code" in error && error.code === "P4090") {
      return jsonResponse(
        {
          error: { code: "version_conflict", message: "Supporter changed. Reload before saving." },
        },
        { status: 409 },
      );
    }

    // Create on an email that already belongs to a supporter (BUG-03, migration
    // 20261029170000). The existing id comes back in DETAIL so the caller can open it.
    if (error && typeof error === "object" && "code" in error && error.code === "P4091") {
      const details = (error as { details?: unknown }).details;
      return jsonResponse(
        {
          error: {
            code: "supporter_exists",
            message: "A supporter with this email already exists",
            supporterId:
              typeof details === "string" && z.string().uuid().safeParse(details).success
                ? details
                : null,
          },
        },
        { status: 409 },
      );
    }
    // Raised by mutate_crm_supporter_with_audit; these were 500s (BUG-13).
    if (error && typeof error === "object" && "code" in error && error.code === "P4040") {
      return jsonResponse({ error: "Supporter not found" }, { status: 404 });
    }
    // append_crm_consents_with_audit raises supporter_not_found with no errcode
    // (BUG-48); RPC errors are plain objects, so match on the message.
    if (
      error &&
      typeof error === "object" &&
      "message" in error &&
      error.message === "supporter_not_found"
    ) {
      return jsonResponse({ error: "Supporter not found" }, { status: 404 });
    }
    if (error && typeof error === "object" && "code" in error && error.code === "22023") {
      return jsonResponse({ error: "Invalid CRM request" }, { status: 400 });
    }

    console.error(error);
    return jsonResponse({ error: "Could not process CRM request" }, { status: 500 });
  }
}

function requiredId(params: HandlerContext["params"]) {
  const id = params?.id;
  if (!id || !z.string().uuid().safeParse(id).success) {
    throw jsonResponse({ error: "Invalid supporter id" }, { status: 400 });
  }
  return id;
}

export function createCrmHandlers({ requireTreasurer, service }: CreateCrmHandlersArgs) {
  return {
    listSupporters({ request }: HandlerContext) {
      return withCrmErrors(async () => {
        await requireTreasurer(request);
        return jsonResponse(await service.listSupporters(searchParams(request)));
      });
    },

    createSupporter({ request }: HandlerContext) {
      return withCrmErrors(async () => {
        const admin = await requireTreasurer(request);
        return jsonResponse(
          await service.createSupporter({
            actorUserId: admin.authUserId,
            input: await jsonBody(request),
          }),
          { status: 201 },
        );
      });
    },

    getSupporter({ request, params }: HandlerContext) {
      return withCrmErrors(async () => {
        const supporterId = requiredId(params);
        await requireTreasurer(request);
        const supporter = await service.getSupporterDetail(supporterId);
        if (!supporter) {
          return jsonResponse({ error: "Supporter not found" }, { status: 404 });
        }
        return jsonResponse({ supporter });
      });
    },

    updateSupporter({ request, params }: HandlerContext) {
      return withCrmErrors(async () => {
        const supporterId = requiredId(params);
        const admin = await requireTreasurer(request);
        await service.updateSupporter({
          actorUserId: admin.authUserId,
          supporterId,
          input: supporterUpdateSchema.parse(await jsonBody(request)),
        });
        return jsonResponse({ ok: true });
      });
    },

    appendConsents({ request, params }: HandlerContext) {
      return withCrmErrors(async () => {
        const supporterId = requiredId(params);
        const admin = await requireTreasurer(request);
        return jsonResponse(
          await service.appendConsents({
            actorUserId: admin.authUserId,
            supporterId,
            input: await jsonBody(request),
          }),
          { status: 201 },
        );
      });
    },

    createManualDonation({ request }: HandlerContext) {
      return withCrmErrors(async () => {
        const admin = await requireTreasurer(request);
        return jsonResponse(
          await service.createManualDonation({
            actorUserId: admin.authUserId,
            input: await jsonBody(request),
          }),
          { status: 201 },
        );
      });
    },

    exportSupporters({ request }: HandlerContext) {
      return withCrmErrors(async () => {
        const admin = await requireTreasurer(request);
        return csvResponse(
          await service.exportSupporters({
            actorUserId: admin.authUserId,
            rawSearch: searchParams(request),
          }),
          "supporters.csv",
        );
      });
    },

    exportDonations({ request }: HandlerContext) {
      return withCrmErrors(async () => {
        const admin = await requireTreasurer(request);
        return csvResponse(
          await service.exportDonations({
            actorUserId: admin.authUserId,
            rawSearch: searchParams(request),
          }),
          "donations.csv",
        );
      });
    },
  };
}
