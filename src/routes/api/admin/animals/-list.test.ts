import { afterEach, beforeEach, expect, test } from "bun:test";

import { Route } from "./list";

// Drives the real route with the real requireAdmin: only the network is faked.
const originalFetch = globalThis.fetch;
const originalEnv = {
  SUPABASE_URL: process.env.SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
};
const staffAuthUserId = "22222222-3333-4333-8444-555555555555";
let requestedPaths: string[] = [];
let animalsResponse: (url: URL) => Response = () =>
  Response.json([], { headers: { "content-range": "*/0" } });

function requestUrl(input: string | URL | Request) {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}

beforeEach(() => {
  requestedPaths = [];
  process.env.SUPABASE_URL = "https://supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";
  const fakeFetch = async (input: string | URL | Request) => {
    const url = new URL(requestUrl(input));
    const { pathname } = url;
    requestedPaths.push(pathname);
    if (pathname === "/auth/v1/user") {
      return Response.json({
        id: staffAuthUserId,
        aud: "authenticated",
        role: "authenticated",
        email: "staff@example.test",
        app_metadata: {},
        user_metadata: {},
        created_at: "2026-01-01T00:00:00.000Z",
      });
    }
    if (pathname === "/rest/v1/admin_user") {
      return Response.json([
        {
          id: "staff-row",
          auth_user_id: staffAuthUserId,
          email: "staff@example.test",
          role: "staff",
          status: "active",
        },
      ]);
    }
    if (pathname === "/rest/v1/animals" || pathname === "/rest/v1/animal_admin_attention")
      return animalsResponse(url);
    return Response.json({ message: "unexpected request" }, { status: 500 });
  };
  globalThis.fetch = Object.assign(fakeFetch, {
    preconnect: originalFetch.preconnect,
  }) as typeof fetch;
});

afterEach(() => {
  animalsResponse = () => Response.json([], { headers: { "content-range": "*/0" } });
  globalThis.fetch = originalFetch;
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

let lastBody: unknown = null;

async function getList(search: string) {
  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.GET : undefined;
  if (!handler) throw new Error("Animal list GET handler missing");
  try {
    const response = await handler({
      request: new Request(`http://localhost/api/admin/animals/list?${search}`, {
        headers: { authorization: "Bearer staff-token" },
      }),
      params: {},
    } as never);
    if (!(response instanceof Response)) throw new Error("Expected HTTP response");
    lastBody = await response.clone().json();
    return { status: response.status, thrown: null };
  } catch (error) {
    // An unwrapped throw becomes the framework's generic 500.
    return { status: 500, thrown: error instanceof Error ? error.message : String(error) };
  }
}

test("BUG-15: /api/admin/animals/list with section=applications answers 400, not a thrown 500", async () => {
  const result = await getList("section=applications");

  expect(requestedPaths).toContain("/auth/v1/user");
  expect(result).toEqual({ status: 400, thrown: null });
});

test("a page past the last animal is an empty page with the current total, not a 500", async () => {
  // PostgREST answers a counted page that starts past the last row with 416 / PGRST103,
  // e.g. after the last animals on the final page were archived.
  animalsResponse = (url) =>
    Number(url.searchParams.get("offset") ?? "0") > 0
      ? Response.json(
          {
            code: "PGRST103",
            message: "Requested range not satisfiable",
            details: "An offset of 40 was requested, but there are only 3 rows.",
            hint: null,
          },
          { status: 416 },
        )
      : Response.json([{ id: "a" }], { headers: { "content-range": "0-0/3" } });

  const result = await getList("section=cat&page=3");

  expect(result).toEqual({ status: 200, thrown: null });
  expect(lastBody).toEqual({ animals: [], total: 3, page: 3 });
});

test("staff attention filters run before pagination and only expose the applicable reasons", async () => {
  animalsResponse = (url) => {
    expect(url.searchParams.get("needs_profile")).toBe("eq.true");
    expect(url.searchParams.get("needs_framing")).toBeNull();
    expect(url.searchParams.get("offset")).toBe("20");
    expect(url.searchParams.get("limit")).toBe("20");
    return Response.json(
      [{ id: "fixture", needs_photo: false, needs_profile: true, needs_publish_review: false }],
      { headers: { "content-range": "20-20/21" } },
    );
  };
  expect(await getList("section=cat&attention=profile&page=2")).toEqual({
    status: 200,
    thrown: null,
  });
  expect(requestedPaths).toContain("/rest/v1/animal_admin_attention");
  expect(lastBody).toMatchObject({
    page: 2,
    total: 21,
    animals: [{ id: "fixture", attention: ["profile"] }],
  });
});

test("the removed framing attention filter is ignored by the admin list API", async () => {
  animalsResponse = (url) => {
    expect(url.searchParams.get("needs_framing")).toBeNull();
    return Response.json([], { headers: { "content-range": "*/0" } });
  };
  expect(await getList("section=cat&attention=framing")).toEqual({
    status: 200,
    thrown: null,
  });
  expect(requestedPaths).toContain("/rest/v1/animals");
  expect(requestedPaths).not.toContain("/rest/v1/animal_admin_attention");
});
