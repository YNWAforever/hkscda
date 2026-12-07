import { describe, expect, test } from "bun:test";
import { ZodError } from "zod";

import { createAdoptionImpactHandlers } from "./http.server";
import { AdoptionImpactConflictError, AdoptionImpactWindowError } from "./service";

const actorId = "7d3ec361-f0a0-4300-8808-c34ed4e86542";
const window = {
  months: [{ month: "2026-03", systemCount: 1, manual: null }],
};

function setup(options: { unauthorized?: boolean; failure?: unknown } = {}) {
  const authCalls: string[] = [];
  const service = {
    async list() {
      return window;
    },
    async save(input: { actorUserId: string; input: unknown }) {
      if (options.failure) throw options.failure;
      return { month: "2026-03", count: 9, version: 3, received: input };
    },
    async clear(input: { actorUserId: string; input: unknown }) {
      if (options.failure) throw options.failure;
      return { month: "2026-03", count: 0, version: 3, received: input };
    },
  };
  return {
    authCalls,
    handlers: createAdoptionImpactHandlers({
      async requireAdmin(request) {
        authCalls.push(request.method);
        if (options.unauthorized) throw new Response("Unauthorized", { status: 401 });
        return { authUserId: actorId };
      },
      service,
    }),
  };
}

function post(body: unknown) {
  return new Request("https://example.test/api/admin/adoption-impact", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

describe("adoption impact handlers", () => {
  test("requires auth and returns no-store request-id JSON", async () => {
    const { authCalls, handlers } = setup();
    const response = await handlers.list({ request: new Request("https://example.test/x") });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBeTruthy();
    expect(await response.json()).toEqual(window);
    expect(authCalls).toEqual(["GET"]);
  });

  test("passes the authenticated actor and the body to the save and clear services", async () => {
    const { handlers } = setup();
    const saved = await handlers.save({
      request: post({ month: "2026-03", count: 9, expectedVersion: 2 }),
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      month: "2026-03",
      count: 9,
      version: 3,
      received: {
        actorUserId: actorId,
        input: { month: "2026-03", count: 9, expectedVersion: 2 },
      },
    });

    const cleared = await handlers.clear({
      request: new Request("https://example.test/x", {
        method: "DELETE",
        body: JSON.stringify({ month: "2026-03", expectedVersion: 2 }),
      }),
    });
    expect(cleared.status).toBe(200);
  });

  test("preserves auth status and maps safe refusals", async () => {
    const unauthorized = await setup({ unauthorized: true }).handlers.list({
      request: new Request("https://example.test/x"),
    });
    expect(unauthorized.status).toBe(401);

    const invalid = await setup({ failure: new ZodError([]) }).handlers.save({
      request: post({ month: "2026-03" }),
    });
    expect(invalid.status).toBe(422);

    const windowError = await setup({
      failure: new AdoptionImpactWindowError("Only the latest 12 months can be edited"),
    }).handlers.save({ request: post({}) });
    expect(windowError.status).toBe(422);

    const conflict = await setup({
      failure: new AdoptionImpactConflictError("stale"),
    }).handlers.clear({ request: post({}) });
    expect(conflict.status).toBe(409);

    const missing = await setup({ failure: { code: "P0002" } }).handlers.clear({
      request: post({}),
    });
    expect(missing.status).toBe(404);

    const forbidden = await setup({ failure: { code: "42501" } }).handlers.save({
      request: post({}),
    });
    expect(forbidden.status).toBe(403);
  });
});
