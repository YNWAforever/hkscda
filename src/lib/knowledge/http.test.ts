import { expect, test } from "bun:test";

import { createAdminKnowledgeHandlers } from "./http";
import { createKnowledgeService } from "./service";

test("knowledge publication conflicts return 409 without exposing database details", async () => {
  const handlers = createAdminKnowledgeHandlers({
    requireKnowledgeAdmin: async () => ({ authUserId: crypto.randomUUID() }) as never,
    service: {
      listAdmin: async () => ({ posts: [], page: 1, pageSize: 25, total: 0 }),
      upsert: async () => {
        throw Object.assign(new Error("internal PDF asset detail"), { code: "23514" });
      },
      remove: async () => undefined,
    },
  });

  const response = await handlers.upsert({
    request: new Request("https://example.test/api/admin/knowledge", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }),
  });

  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: "Knowledge post conflicts with document publication state",
  });
  expect(response.headers.get("cache-control")).toBe("no-store");
});

test("a stale expectedRevision is the coded 409 the knowledge editor reloads on", async () => {
  const handlers = createAdminKnowledgeHandlers({
    requireKnowledgeAdmin: async () => ({ authUserId: crypto.randomUUID() }) as never,
    service: {
      listAdmin: async () => ({ posts: [], page: 1, pageSize: 25, total: 0 }),
      upsert: async () => {
        throw Object.assign(new Error("Knowledge post changed since it was loaded"), {
          code: "40001",
        });
      },
      remove: async () => undefined,
    },
  });

  const response = await handlers.upsert({
    request: new Request("https://example.test/api/admin/knowledge", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: 2, title: "t" }),
    }),
  });

  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error: { code: "conflict", message: "Knowledge post changed; reload before saving" },
  });
});

test("an empty or malformed external URL is a 400 validation response, not a 500", async () => {
  let upserts = 0;
  const service = createKnowledgeService({
    repo: {
      usesAtomicAudit: true,
      upsert: async () => {
        upserts += 1;
        throw new Error("must not reach the repository for an invalid destination");
      },
    } as never,
  });
  const handlers = createAdminKnowledgeHandlers({
    requireKnowledgeAdmin: async () => ({ authUserId: crypto.randomUUID() }) as never,
    service,
  });
  const body = {
    title: "Post adoption guide",
    topic: "adoption",
    shortIntro: "How to settle a newly adopted cat.",
    sourceName: "HKSCDA",
    isPublished: true,
    sortOrder: 0,
  };

  for (const destination of [
    { kind: "external", url: "" },
    { kind: "external", url: "not-a-url" },
    { kind: "external", url: "http://example.test/guide" },
  ]) {
    const response = await handlers.upsert({
      request: new Request("https://example.test/api/admin/knowledge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...body,
          destination,
          externalUrl: destination.url,
        }),
      }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid knowledge request" });
  }
  expect(upserts).toBe(0);
});
