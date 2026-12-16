import { ContentLifecycleError } from "./lifecycle";
import { z } from "zod";

import type { AdminUser } from "../donations/supabase.server";
import { MAX_ADMIN_JSON_BYTES, readAdminJson } from "../http/adminJson.server";
import { readBoundedText } from "../http/boundedBody.server";
import { RequestBodyTooLargeError } from "../http/publicJson.server";
import { measureRequestStage } from "../operations/requestTiming.server";
import {
  ContentNotPublishedError,
  ContentUpdateNotPublishedError,
  ContentValidationError,
  createContentService,
} from "./service";

type ContentService = ReturnType<typeof createContentService>;

type HandlerContext = {
  request: Request;
  params?: Record<string, string | undefined>;
};

type CreateContentHandlersArgs = {
  requireContentAdmin: (request: Request) => Promise<AdminUser>;
  service: ContentService;
};

function searchParams(request: Request) {
  return Object.fromEntries(new URL(request.url).searchParams);
}

async function jsonBody(request: Request) {
  try {
    return await readAdminJson(request);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError)
      throw jsonResponse({ error: "Request body too large" }, { status: 413 });
    throw jsonResponse({ error: "Invalid JSON body" }, { status: 400 });
  }
}

async function optionalJsonBody(request: Request) {
  const body = await readBoundedText(request, MAX_ADMIN_JSON_BYTES);
  if (body === null) throw jsonResponse({ error: "Request body too large" }, { status: 413 });
  if (!body.trim()) return {};

  try {
    return JSON.parse(body);
  } catch {
    throw jsonResponse({ error: "Invalid JSON body" }, { status: 400 });
  }
}

function jsonResponse(body: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("cache-control", "no-store");
  return Response.json(body, { ...init, headers });
}

function publicJsonResponse(body: unknown, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("cache-control", "public, s-maxage=60, stale-while-revalidate=300");
  return Response.json(body, { ...init, headers });
}
function requiredId(params: HandlerContext["params"], key = "id") {
  const id = params?.[key];
  if (!id || !z.string().uuid().safeParse(id).success) {
    throw jsonResponse({ error: "Invalid content id" }, { status: 400 });
  }
  return id;
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    return typeof message === "string" ? message : null;
  }
  return null;
}

function isSingleRowMissingError(error: unknown) {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: unknown }).code === "PGRST116"
  );
}

async function withContentErrors(operation: () => Promise<Response>, publicRequest = false) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof ContentLifecycleError)
      // A known refusal sends its safe reason as the code (BUG-69), so the screen names the cause.
      return jsonResponse(
        { error: { message: error.message, code: error.reason ?? error.code } },
        { status: error.status },
      );
    if (error instanceof z.ZodError) {
      if (publicRequest)
        return jsonResponse({ error: "Could not load story content" }, { status: 400 });

      const fields = error.issues.reduce<Record<string, string[]>>((acc, issue) => {
        const key = issue.path.join(".") || "form";
        (acc[key] ??= []).push(issue.message);
        return acc;
      }, {});
      // The structured shape the admin client reads (structuredAdminApiError in
      // lib/admin/session.ts), so the screens can name each field (BUG-68).
      return jsonResponse(
        { error: { code: "invalid", message: "Invalid content management request", fields } },
        { status: 400 },
      );
    }
    if (error instanceof ContentNotPublishedError) {
      return jsonResponse(
        { error: { code: error.code, message: error.message } },
        { status: error.status },
      );
    }
    if (error instanceof ContentUpdateNotPublishedError) {
      // Social copy for a specific update quotes the published snapshot; an update the published
      // revision does not contain has nothing on the linked page to quote (CMS-02).
      return jsonResponse(
        { error: { code: error.code, message: error.message } },
        { status: error.status },
      );
    }
    if (error instanceof ContentValidationError) {
      return jsonResponse(
        { error: "Content item cannot be published", issues: error.issues },
        { status: 400 },
      );
    }

    if (!publicRequest) {
      if (error && typeof error === "object" && "code" in error && error.code === "42501")
        return jsonResponse({ error: "Forbidden" }, { status: 403 });
      const message = getErrorMessage(error);
      if (
        message === "Content item not found" ||
        message === "Story update not found" ||
        message === "social copy not found"
      ) {
        return jsonResponse({ error: message }, { status: 404 });
      }
      if (message === "Story update does not belong to this content item") {
        return jsonResponse({ error: message }, { status: 400 });
      }
      if (message === "Upload path does not belong to this content item") {
        return jsonResponse({ error: message }, { status: 400 });
      }
      if (message === "Content items must be created as drafts") {
        return jsonResponse({ error: message }, { status: 400 });
      }
      if (message === "Internal story updates cannot use public content media") {
        return jsonResponse({ error: message }, { status: 400 });
      }
      if (message === "Internal story updates cannot generate outbound content") {
        return jsonResponse({ error: message }, { status: 400 });
      }
      if (isSingleRowMissingError(error)) {
        return jsonResponse({ error: "Content resource not found" }, { status: 404 });
      }
    }

    console.error(error);
    return jsonResponse(
      {
        error: publicRequest
          ? "Could not load story content"
          : "Could not process content management request",
      },
      { status: 500 },
    );
  }
}

export function createContentHandlers({ requireContentAdmin, service }: CreateContentHandlersArgs) {
  return {
    listPublicContent({ request }: HandlerContext) {
      return withContentErrors(async () => {
        return jsonResponse(await service.listPublicContent(searchParams(request)));
      }, true);
    },

    listPublicStoriesPage({ request }: HandlerContext) {
      return withContentErrors(async () => {
        return publicJsonResponse(await service.listPublicStoriesPage(searchParams(request)));
      }, true);
    },
    getPublicContent({ params }: HandlerContext) {
      return withContentErrors(async () => {
        const slug = params?.slug;
        if (!slug) return jsonResponse({ error: "Invalid story slug" }, { status: 400 });

        const content = await service.getPublicContentBySlug(slug);
        if (!content) return jsonResponse({ error: "Story content not found" }, { status: 404 });

        return jsonResponse({ content });
      }, true);
    },

    listPublicMapStories({ request }: HandlerContext) {
      return withContentErrors(async () => {
        return jsonResponse({ points: await service.listPublicMapStories(searchParams(request)) });
      }, true);
    },

    listRevisions({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        await requireContentAdmin(request);
        const query = new URL(request.url).searchParams;
        if (query.has("revisionId"))
          return jsonResponse({
            revision: await service.getRevision(
              requiredId(params),
              z.string().uuid().parse(query.get("revisionId")),
            ),
          });
        const beforeVersion = query.has("beforeVersion")
          ? z.coerce.number().int().nonnegative().parse(query.get("beforeVersion"))
          : undefined;
        const revisions = await service.listRevisions(requiredId(params), beforeVersion);
        return jsonResponse({
          revisions,
          nextBeforeVersion: revisions.length === 20 ? revisions.at(-1)?.version : null,
        });
      });
    },
    restoreRevision({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        const input = z
          .object({ expectedVersion: z.number().int().nonnegative() })
          .parse(await jsonBody(request));
        return jsonResponse(
          await service.restoreRevision({
            actorUserId: admin.authUserId,
            contentId: requiredId(params),
            input: { ...input, revisionId: requiredId(params, "revisionId") },
          }),
        );
      });
    },
    listAdminContent({ request }: HandlerContext) {
      return withContentErrors(async () => {
        await requireContentAdmin(request);
        const params = searchParams(request);
        const summaryOnly = params.summary === "1";
        const includeSummary = params.includeSummary === "1";
        delete params.summary;
        delete params.includeSummary;
        if (summaryOnly) {
          return jsonResponse(
            await measureRequestStage("rpc", () => service.listAdminContentSummary(params)),
          );
        }
        if (includeSummary) {
          const [list, summary] = await measureRequestStage("rpc", () =>
            Promise.all([
              service.listAdminContent(params),
              service.listAdminContentSummary(params),
            ]),
          );
          return jsonResponse({ ...list, summary });
        }
        return jsonResponse(
          await measureRequestStage("rpc", () => service.listAdminContent(params)),
        );
      });
    },

    createContent({ request }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse(
          await service.createContent({
            actorUserId: admin.authUserId,
            input: await jsonBody(request),
          }),
          { status: 201 },
        );
      });
    },

    getContent({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        await requireContentAdmin(request);
        const query = new URL(request.url).searchParams;
        if (query.has("updateId"))
          return jsonResponse({
            body: await service.getAdminUpdateBody(
              requiredId(params),
              z.string().uuid().parse(query.get("updateId")),
            ),
          });
        const historyPage = z.coerce
          .number()
          .int()
          .min(1)
          .max(100000)
          .parse(query.get("historyPage") ?? 1);
        const content = await service.getAdminContent(requiredId(params), historyPage);
        if (!content) return jsonResponse({ error: "Content item not found" }, { status: 404 });

        return jsonResponse({ content });
      });
    },

    updateContent({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse({
          content: await service.updateContent({
            actorUserId: admin.authUserId,
            contentId: requiredId(params),
            input: await jsonBody(request),
          }),
        });
      });
    },

    upsertStoryProfile({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse({
          content: await service.upsertStoryProfile({
            actorUserId: admin.authUserId,
            contentId: requiredId(params),
            input: await jsonBody(request),
          }),
        });
      });
    },

    createStoryUpdate({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse(
          await service.createStoryUpdate({
            actorUserId: admin.authUserId,
            contentId: requiredId(params),
            input: await jsonBody(request),
          }),
          { status: 201 },
        );
      });
    },

    createContentMedia({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse(
          await service.createContentMedia({
            actorUserId: admin.authUserId,
            contentId: requiredId(params),
            input: await jsonBody(request),
          }),
          { status: 201 },
        );
      });
    },

    editStoryUpdate({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        const result = await service.editStoryUpdate({
          actorUserId: admin.authUserId,
          contentId: requiredId(params),
          input: await jsonBody(request),
        });
        return jsonResponse({ ok: true, ...result });
      });
    },

    editContentMedia({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        const result = await service.editContentMedia({
          actorUserId: admin.authUserId,
          contentId: requiredId(params),
          input: await jsonBody(request),
        });
        return jsonResponse({ ok: true, ...result });
      });
    },

    previewMedia({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse(
          await service.previewMedia({
            actorUserId: admin.authUserId,
            contentId: requiredId(params),
            input: await jsonBody(request),
          }),
        );
      });
    },
    createUploadTarget({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse(
          await service.createUploadTarget({
            actorUserId: admin.authUserId,
            contentId: requiredId(params),
            input: await jsonBody(request),
          }),
          { status: 201 },
        );
      });
    },

    removeContentLink({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse(
          await service.removeContentLink({
            actorUserId: admin.authUserId,
            contentId: requiredId(params),
            input: await jsonBody(request),
          }),
        );
      });
    },

    createContentLink({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse(
          await service.createContentLink({
            actorUserId: admin.authUserId,
            contentId: requiredId(params),
            input: await jsonBody(request),
          }),
          { status: 201 },
        );
      });
    },

    searchLinks({ request }: HandlerContext) {
      return withContentErrors(async () => {
        await requireContentAdmin(request);
        return jsonResponse({ results: await service.searchLinks(searchParams(request)) });
      });
    },

    publishContent({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse({
          content: await service.publishContent({
            actorUserId: admin.authUserId,
            contentId: requiredId(params),
            input: await optionalJsonBody(request),
          }),
        });
      });
    },

    archiveContent({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse({
          content: await service.archiveContent({
            actorUserId: admin.authUserId,
            contentId: requiredId(params),
            input: await optionalJsonBody(request),
          }),
        });
      });
    },

    generateSocialCopy({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse(
          await service.generateSocialCopy({
            actorUserId: admin.authUserId,
            contentId: requiredId(params),
            input: await optionalJsonBody(request),
          }),
          { status: 201 },
        );
      });
    },

    generateNotificationDrafts({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse(
          await service.generateNotificationDrafts({
            actorUserId: admin.authUserId,
            storyUpdateId: requiredId(params, "updateId"),
          }),
          { status: 201 },
        );
      });
    },

    updateNotificationDraftStatus({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse(
          await service.updateNotificationDraftStatus({
            actorUserId: admin.authUserId,
            draftId: requiredId(params),
            input: await jsonBody(request),
          }),
        );
      });
    },

    updateSocialCopyStatus({ request, params }: HandlerContext) {
      return withContentErrors(async () => {
        const admin = await requireContentAdmin(request);
        return jsonResponse(
          await service.updateSocialCopy({
            actorUserId: admin.authUserId,
            copyId: requiredId(params),
            input: await jsonBody(request),
          }),
        );
      });
    },
  };
}
