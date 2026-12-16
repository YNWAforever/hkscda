import { describe, expect, test } from "bun:test";
import { z } from "zod";

import type { AdminUser } from "../donations/supabase.server";
import { createContentHandlers } from "./http.server";
import { ContentLifecycleError } from "./lifecycle";
import { ContentValidationError } from "./service";
import type { ContentDetail, ContentSummary, PublicStoryMapPoint } from "./types";

const admin: AdminUser = {
  id: "admin-row",
  authUserId: "11111111-2222-4333-8444-555555555555",
  email: "staff@example.com",
  role: "staff",
  status: "active",
};
const publicContent: ContentSummary = {
  id: "content-1",
  slug: "siu-bak",
  type: "rescue_story",
  title: "小白",
  subtitle: null,
  summary: "小白的故事",
  coverMediaId: null,
  coverImageUrl: null,
  status: "published",
  publishedAt: "2026-07-05T10:00:00.000Z",
  ctaLabel: null,
  ctaUrl: null,
  storyProfile: null,
  latestPublicUpdate: null,
  createdAt: "2026-07-05T09:00:00.000Z",
  updatedAt: "2026-07-05T09:00:00.000Z",
};
const contentDetail: ContentDetail = {
  ...publicContent,
  body: null,
  seoTitle: null,
  seoDescription: null,
  ogTitle: null,
  ogDescription: null,
  links: [],
  media: [],
  updates: [],
  socialCopies: [],
  notificationDrafts: [],
};
const archivedContent: ContentDetail = {
  ...contentDetail,
  status: "archived",
};

const publicStoryMapPoint: PublicStoryMapPoint = {
  id: "content-1",
  slug: "siu-bak",
  title: "小白",
  animalType: "cat",
  publicStatus: "medical_care",
  rescueRegion: "灣仔",
  publicMapLabel: "灣仔區救援",
  lat: 22.277,
  lng: 114.173,
  latestUpdateTitle: null,
};

function createService(overrides: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const service = {
    calls,
    async previewMedia() {
      return { url: "https://example.test/preview", expiresIn: 300 };
    },
    async getAdminUpdateBody() {
      return null;
    },
    async getRevision() {
      return { id: "revision", version: 1, snapshot: {} };
    },
    async listRevisions() {
      calls.push("listRevisions");
      return [];
    },
    async restoreRevision() {
      calls.push("restoreRevision");
      return { contentId: "content-1", version: 2, revisionId: "revision-2" };
    },
    async listPublicContent() {
      calls.push("listPublicContent");
      return { items: [publicContent], total: 1 };
    },
    async listPublicStoriesPage() {
      calls.push("listPublicStoriesPage");
      return { items: [], total: 0, points: [] };
    },
    async getPublicContentBySlug() {
      calls.push("getPublicContentBySlug");
      return contentDetail;
    },
    async listPublicMapStories() {
      calls.push("listPublicMapStories");
      return [publicStoryMapPoint];
    },
    async listAdminContent() {
      calls.push("listAdminContent");
      return { items: [], total: 0 };
    },
    async listAdminContentSummary() {
      calls.push("listAdminContentSummary");
      return { published: 1, drafts: 2, rescueStories: 3 };
    },
    async listAdminContentPage() {
      calls.push("listAdminContentPage");
      return {
        items: [],
        total: 0,
        summary: { published: 1, drafts: 2, rescueStories: 3 },
      };
    },
    async createContent() {
      calls.push("createContent");
      return { id: "content-1" };
    },
    async getAdminContent() {
      calls.push("getAdminContent");
      return contentDetail;
    },
    async updateContent() {
      calls.push("updateContent");
      return contentDetail;
    },
    async publishContent() {
      calls.push("publishContent");
      return contentDetail;
    },
    async archiveContent() {
      calls.push("archiveContent");
      return archivedContent;
    },
    async upsertStoryProfile() {
      calls.push("upsertStoryProfile");
      return contentDetail;
    },
    async createStoryUpdate() {
      calls.push("createStoryUpdate");
      return { id: "update-1", notificationDrafts: { created: 0, warning: null } };
    },
    async createContentMedia() {
      calls.push("createContentMedia");
      return { id: "media-1" };
    },
    async editStoryUpdate() {
      calls.push("editStoryUpdate");
      return { id: "update-1", version: 8 };
    },
    async editContentMedia() {
      calls.push("editContentMedia");
      return { id: "media-1", version: 8 };
    },
    async createUploadTarget() {
      calls.push("createUploadTarget");
      return { token: "upload-token", path: "content-1/checkup.jpg" };
    },
    async removeContentLink() {
      calls.push("removeContentLink");
      return { contentId: "content-1", revisionId: "revision-8", version: 8, childId: "link-1" };
    },
    async createContentLink() {
      calls.push("createContentLink");
      return { id: "link-1" };
    },
    async searchLinks() {
      calls.push("searchLinks");
      return [{ id: "a1", label: "Milo", sublabel: null }];
    },
    async generateSocialCopy() {
      calls.push("generateSocialCopy");
      return { count: 3 };
    },
    async generateNotificationDrafts() {
      calls.push("generateNotificationDrafts");
      return { count: 2 };
    },
    async updateNotificationDraftStatus() {
      calls.push("updateNotificationDraftStatus");
      return { ok: true };
    },
    async updateSocialCopy() {
      calls.push("updateSocialCopy");
      return { ok: true };
    },
    async updateSocialCopyStatus() {
      calls.push("updateSocialCopyStatus");
      return { ok: true };
    },
    ...overrides,
  };
  return service;
}

describe("createContentHandlers", () => {
  test("rejects an oversized optional publish body before service work", async () => {
    const service = createService();
    const handlers = createContentHandlers({ requireContentAdmin: async () => admin, service });
    const request = new Request(
      "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/publish",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ padding: "x".repeat(9 * 1024 * 1024) }),
      },
    );
    expect(request.headers.has("content-length")).toBe(false);
    const response = await handlers.publishContent({
      request,
      params: { id: "99999999-aaaa-4333-8444-555555555555" },
    });
    expect(response.status).toBe(413);
    expect(service.calls).toEqual([]);
  });
  test("returns public content with no-store cache headers", async () => {
    const service = createService();
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });

    const response = await handlers.listPublicContent({
      request: new Request("https://example.test/api/stories"),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      items: [publicContent],
      total: 1,
    });
  });

  test("returns the combined stories page with short public caching", async () => {
    const service = createService();
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });

    const response = await handlers.listPublicStoriesPage({
      request: new Request("https://example.test/api/stories"),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(
      "public, s-maxage=60, stale-while-revalidate=300",
    );
    expect(await response.json()).toEqual({ items: [], total: 0, points: [] });
    expect(service.calls).toEqual(["listPublicStoriesPage"]);
  });

  test("keeps authenticated content responses on no-store", async () => {
    const service = createService();
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });

    const response = await handlers.listAdminContent({
      request: new Request("https://example.test/api/admin/content"),
    });

    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  test("returns one summary response without reading the list path", async () => {
    const service = createService();
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });
    const response = await handlers.listAdminContent({
      request: new Request("https://example.test/api/admin/content?status=draft&summary=1"),
    });

    expect(await response.json()).toEqual({
      published: 1,
      drafts: 2,
      rescueStories: 3,
    });
    expect(service.calls).toEqual(["listAdminContentSummary"]);
  });
  test("returns the list and its filtered summary in one request", async () => {
    const service = createService();
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });
    const response = await handlers.listAdminContent({
      request: new Request("https://example.test/api/admin/content?status=draft&includeSummary=1"),
    });

    expect(await response.json()).toEqual({
      items: [],
      total: 0,
      summary: { published: 1, drafts: 2, rescueStories: 3 },
    });
    expect(service.calls).toEqual(["listAdminContentPage"]);
  });
  test("rejects admin requests before service work when auth is missing", async () => {
    const service = createService();
    const handlers = createContentHandlers({
      requireContentAdmin: async () => {
        throw new Response("Missing authorization token", { status: 401 });
      },
      service,
    });

    const response = await handlers.listAdminContent({
      request: new Request("https://example.test/api/admin/content"),
    });

    expect(response.status).toBe(401);
    expect(service.calls).toEqual([]);
  });

  test("maps publish validation errors to field-level 400 responses", async () => {
    const issues = [
      { field: "coverMediaId", message: "Cover image is required before publishing" },
    ];
    const service = createService({
      async publishContent() {
        throw new ContentValidationError(issues);
      },
    });
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });

    const response = await handlers.publishContent({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/publish",
        {
          method: "POST",
        },
      ),
      params: { id: "99999999-aaaa-4333-8444-555555555555" },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Content item cannot be published",
      issues,
    });
  });

  test("maps publish validation errors to a 400 with the offending field", async () => {
    const service = createService({
      async publishContent() {
        throw new ContentValidationError([
          { field: "summary", message: "Summary is required before publishing" },
        ]);
      },
    });
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });

    const response = await handlers.publishContent({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/publish",
        {
          method: "POST",
        },
      ),
      params: { id: "99999999-aaaa-4333-8444-555555555555" },
    });

    const body = (await response.json()) as { issues: Array<{ field: string }> };
    expect(response.status).toBe(400);
    expect(body.issues[0]?.field).toBe("summary");
  });

  test("returns both story profile field issues when publishing an under-specified rescue story", async () => {
    const issues = [
      { field: "animalType", message: "Animal type is required before publishing" },
      { field: "publicStatus", message: "Public status is required before publishing" },
    ];
    const service = createService({
      async publishContent() {
        throw new ContentValidationError(issues);
      },
    });
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });

    const response = await handlers.publishContent({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/publish",
        { method: "POST" },
      ),
      params: { id: "99999999-aaaa-4333-8444-555555555555" },
    });

    const body = (await response.json()) as { issues: Array<{ field: string }> };
    expect(response.status).toBe(400);
    expect(body.issues.map((issue) => issue.field)).toEqual(
      expect.arrayContaining(["animalType", "publicStatus"]),
    );
  });

  test("maps zod errors to admin 400 responses with field-level details", async () => {
    const service = createService({
      async createContent() {
        const parsed = z
          .object({ slug: z.string().regex(/^[a-z0-9-]+$/, "此網址格式不正確") })
          .safeParse({ slug: "Bad Slug" });
        if (parsed.success) throw new Error("Expected the slug to fail validation");
        throw parsed.error;
      },
    });
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });

    const response = await handlers.createContent({
      request: new Request("https://example.test/api/admin/content", {
        method: "POST",
        body: JSON.stringify({ slug: "Bad Slug" }),
      }),
    });

    expect(response.status).toBe(400);
    // BUG-68: the fields travel inside a structured error, the shape the admin client reads.
    // (It was `{error: "<string>", details: {fields}}`, which the client never read.)
    expect(await response.json()).toEqual({
      error: {
        code: "invalid",
        message: "Invalid content management request",
        fields: { slug: ["此網址格式不正確"] },
      },
    });
  });

  test("BUG-68: a real content validation failure reaches the admin client with its fields", async () => {
    const { contentInputSchema } = await import("./schemas");
    const service = createService({
      async createContent({ input }: { input: unknown }) {
        return contentInputSchema.parse(input);
      },
    });
    const handlers = createContentHandlers({ requireContentAdmin: async () => admin, service });

    const response = await handlers.createContent({
      request: new Request("https://example.test/api/admin/content", {
        method: "POST",
        body: JSON.stringify({
          type: "rescue_story",
          slug: "Lucky Story",
          title: "標".repeat(181),
          summary: "摘要",
          ctaUrl: "www.hkscda.org",
        }),
      }),
    });

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("invalid");
    // An object `error` with string-array `fields` is what structuredAdminApiError
    // (lib/admin/session.ts, covered by session.test.ts) turns into AdminApiError.fields.
    expect(typeof body.error.message).toBe("string");
    expect(Object.keys(body.error.fields).sort()).toEqual(["ctaUrl", "slug", "title"]);
    for (const messages of Object.values(body.error.fields)) {
      expect(Array.isArray(messages)).toBe(true);
      for (const message of messages as unknown[]) expect(typeof message).toBe("string");
    }
  });

  test("BUG-68: a public request keeps its plain message and no field details", async () => {
    const service = createService({
      async listPublicContent() {
        return z.object({ page: z.number() }).parse({ page: "x" });
      },
    });
    const handlers = createContentHandlers({ requireContentAdmin: async () => admin, service });

    const response = await handlers.listPublicContent({
      request: new Request("https://example.test/api/content?page=x"),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Could not load story content" });
  });

  test("maps draft-only creation errors to 400 responses", async () => {
    const service = createService({
      async createContent() {
        throw new Error("Content items must be created as drafts");
      },
    });
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });

    const response = await handlers.createContent({
      request: new Request("https://example.test/api/admin/content", {
        method: "POST",
        body: JSON.stringify({ status: "published" }),
      }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Content items must be created as drafts" });
  });

  test("maps internal public-media errors to 400 responses", async () => {
    const service = createService({
      async createUploadTarget() {
        throw new Error("Internal story updates cannot use public content media");
      },
    });
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });

    const response = await handlers.createUploadTarget({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/media-upload-target",
        { method: "POST", body: JSON.stringify({}) },
      ),
      params: { id: "99999999-aaaa-4333-8444-555555555555" },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Internal story updates cannot use public content media",
    });
  });

  test("rejects malformed optional admin JSON bodies before service work", async () => {
    const service = createService();
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });

    const response = await handlers.generateSocialCopy({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/social-copy",
        {
          method: "POST",
          body: "{not-json",
        },
      ),
      params: { id: "99999999-aaaa-4333-8444-555555555555" },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid JSON body" });
    expect(service.calls).toEqual([]);
  });

  test("maps service not-found errors to admin 404 responses", async () => {
    const service = createService({
      async publishContent() {
        throw new Error("Content item not found");
      },
    });
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });

    const response = await handlers.publishContent({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/publish",
        {
          method: "POST",
        },
      ),
      params: { id: "99999999-aaaa-4333-8444-555555555555" },
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Content item not found" });
  });

  test("maps Supabase single-row misses to admin 404 responses", async () => {
    const service = createService({
      async updateSocialCopy() {
        throw {
          code: "PGRST116",
          message: "JSON object requested, multiple (or no) rows returned",
        };
      },
    });
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });

    const response = await handlers.updateSocialCopyStatus({
      request: new Request(
        "https://example.test/api/admin/content/social-copy/99999999-aaaa-4333-8444-555555555555",
        {
          method: "PATCH",
          body: JSON.stringify({ status: "approved" }),
        },
      ),
      params: { id: "99999999-aaaa-4333-8444-555555555555" },
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Content resource not found" });
  });

  test("routes authoring mutations to content service methods", async () => {
    const service = createService();
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });
    const contentParams = { id: "99999999-aaaa-4333-8444-555555555555" };

    const profileResponse = await handlers.upsertStoryProfile({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/story-profile",
        {
          method: "PUT",
          body: JSON.stringify({
            animalType: "cat",
            publicStatus: "medical_care",
            rescueRegion: "灣仔",
          }),
        },
      ),
      params: contentParams,
    });
    const updateResponse = await handlers.createStoryUpdate({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/updates",
        {
          method: "POST",
          body: JSON.stringify({
            kind: "medical",
            title: "覆診完成",
            occurredAt: "2026-07-05T10:00:00.000Z",
          }),
        },
      ),
      params: contentParams,
    });
    const mediaResponse = await handlers.createContentMedia({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/media",
        {
          method: "POST",
          body: JSON.stringify({
            storagePath: "stories/siu-bak/checkup.jpg",
            altText: "小白覆診照片",
          }),
        },
      ),
      params: contentParams,
    });
    const linkResponse = await handlers.createContentLink({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/links",
        {
          method: "POST",
          body: JSON.stringify({
            linkedType: "adoption_case",
            linkedId: "44444444-4444-4333-8444-555555555555",
            relationship: "adopter",
          }),
        },
      ),
      params: contentParams,
    });

    expect(profileResponse.status).toBe(200);
    expect(updateResponse.status).toBe(201);
    expect(mediaResponse.status).toBe(201);
    expect(linkResponse.status).toBe(201);
    expect(service.calls).toEqual([
      "upsertStoryProfile",
      "createStoryUpdate",
      "createContentMedia",
      "createContentLink",
    ]);
  });

  test("edits one existing story update or photo through the version-fenced routes", async () => {
    const calls: Array<{ operation: string; args: unknown }> = [];
    const service = createService({
      async editStoryUpdate(args: unknown) {
        calls.push({ operation: "editStoryUpdate", args });
        return { id: "update-1", version: 9 };
      },
      async editContentMedia(args: unknown) {
        calls.push({ operation: "editContentMedia", args });
        return { id: "media-1", version: 9 };
      },
    });
    const handlers = createContentHandlers({ requireContentAdmin: async () => admin, service });
    const contentParams = { id: "99999999-aaaa-4333-8444-555555555555" };
    const updateId = "77777777-7777-4777-8777-777777777777";
    const mediaId = "88888888-8888-4888-8888-888888888888";

    const updateResponse = await handlers.editStoryUpdate({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/updates",
        {
          method: "PATCH",
          body: JSON.stringify({ updateId, expectedVersion: 8, visibility: "internal" }),
        },
      ),
      params: contentParams,
    });
    const mediaResponse = await handlers.editContentMedia({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/media",
        {
          method: "PATCH",
          body: JSON.stringify({ mediaId, expectedVersion: 8, altText: "Updated alt" }),
        },
      ),
      params: contentParams,
    });

    expect(updateResponse.status).toBe(200);
    expect(mediaResponse.status).toBe(200);
    expect(await updateResponse.json()).toEqual({ ok: true, id: "update-1", version: 9 });
    expect(await mediaResponse.json()).toEqual({ ok: true, id: "media-1", version: 9 });
    expect(calls).toEqual([
      {
        operation: "editStoryUpdate",
        args: {
          actorUserId: admin.authUserId,
          contentId: contentParams.id,
          input: { updateId, expectedVersion: 8, visibility: "internal" },
        },
      },
      {
        operation: "editContentMedia",
        args: {
          actorUserId: admin.authUserId,
          contentId: contentParams.id,
          input: { mediaId, expectedVersion: 8, altText: "Updated alt" },
        },
      },
    ]);
  });

  test("sends the actionable internal-cover refusal to the editor", async () => {
    const service = createService({
      async editContentMedia() {
        throw new ContentLifecycleError("invalid", undefined, "media_cover_internal");
      },
    });
    const handlers = createContentHandlers({ requireContentAdmin: async () => admin, service });

    const response = await handlers.editContentMedia({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/media",
        {
          method: "PATCH",
          body: JSON.stringify({
            mediaId: "88888888-8888-4888-8888-888888888888",
            expectedVersion: 8,
            isCover: true,
          }),
        },
      ),
      params: { id: "99999999-aaaa-4333-8444-555555555555" },
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: {
        message: "Content lifecycle operation failed",
        code: "media_cover_internal",
      },
    });
  });

  test("routes the upload-target request behind admin auth", async () => {
    const service = createService();
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });
    const contentParams = { id: "99999999-aaaa-4333-8444-555555555555" };

    const response = await handlers.createUploadTarget({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/media-upload-target",
        {
          method: "POST",
          body: JSON.stringify({
            objectPath: "99999999-aaaa-4333-8444-555555555555/checkup.jpg",
            mimeType: "image/jpeg",
            byteSize: 1024,
          }),
        },
      ),
      params: contentParams,
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ token: "upload-token", path: "content-1/checkup.jpg" });
    expect(service.calls).toEqual(["createUploadTarget"]);
  });

  test("maps a spoofed upload path to a 400, not a 500", async () => {
    const service = createService({
      async createUploadTarget() {
        throw new Error("Upload path does not belong to this content item");
      },
    });
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });

    const response = await handlers.createUploadTarget({
      request: new Request(
        "https://example.test/api/admin/content/99999999-aaaa-4333-8444-555555555555/media-upload-target",
        {
          method: "POST",
          body: JSON.stringify({
            objectPath: "some-other-content-item/checkup.jpg",
            mimeType: "image/jpeg",
            byteSize: 1024,
          }),
        },
      ),
      params: { id: "99999999-aaaa-4333-8444-555555555555" },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Upload path does not belong to this content item",
    });
  });

  test("returns linked-record search results for admins without caching", async () => {
    const service = createService();
    const handlers = createContentHandlers({
      requireContentAdmin: async () => admin,
      service,
    });

    const response = await handlers.searchLinks({
      request: new Request(
        "https://example.test/api/admin/content/link-search?linkedType=animal&q=mi",
      ),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      results: [{ id: "a1", label: "Milo", sublabel: null }],
    });
    expect(service.calls).toEqual(["searchLinks"]);
  });

  test("rejects linked-record search when auth is missing", async () => {
    const service = createService();
    const handlers = createContentHandlers({
      requireContentAdmin: async () => {
        throw new Response("Missing authorization token", { status: 401 });
      },
      service,
    });

    const response = await handlers.searchLinks({
      request: new Request(
        "https://example.test/api/admin/content/link-search?linkedType=animal&q=mi",
      ),
    });

    expect(response.status).toBe(401);
    expect(service.calls).toEqual([]);
  });
});
