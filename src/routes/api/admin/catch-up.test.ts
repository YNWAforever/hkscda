import { expect, test } from "bun:test";

import type { CatchUpResponse } from "../../../lib/admin/catchUp";
import { createCatchUpHandler } from "./catch-up";

const actor = {
  authUserId: "00000000-0000-4000-8000-0000000000a1",
  role: "staff" as const,
  email: "staff@example.test",
};
const url = "https://example.invalid/api/admin/catch-up";
const responseBody: CatchUpResponse = {
  role: "staff",
  status: "first_visit",
  lastCaughtUpAt: null,
  checkedAt: "2026-12-20T10:00:00.000Z",
  complete: true,
  groups: [],
};

function handler(overrides: Partial<Parameters<typeof createCatchUpHandler>[0]> = {}) {
  return createCatchUpHandler({
    authorize: async () => actor,
    read: async () => responseBody,
    mark: async () => ({ kind: "marked" as const, lastCaughtUpAt: "2026-12-20T10:00:00.000Z" }),
    ...overrides,
  });
}

test("catch-up GET returns the role-scoped response with no-store", async () => {
  const handle = handler();
  const response = await handle(new Request(url));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual(responseBody);
});

test("catch-up POST only accepts the explicit mark command and maps incomplete state to 409", async () => {
  const seen: string[] = [];
  const handle = handler({
    mark: async (calledActor) => {
      seen.push(calledActor.authUserId);
      return { kind: "marked", lastCaughtUpAt: "2026-12-20T10:00:00.000Z" };
    },
  });
  const marked = await handle(
    new Request(url, {
      method: "POST",
      body: JSON.stringify({ action: "mark_caught_up" }),
    }),
  );
  expect(marked.status).toBe(200);
  expect(await marked.json()).toEqual({ lastCaughtUpAt: "2026-12-20T10:00:00.000Z" });
  expect(seen).toEqual([actor.authUserId]);

  for (const body of ["{}", '{"action":"other"}', "not-json"]) {
    const invalid = await handle(new Request(url, { method: "POST", body }));
    expect(invalid.status).toBe(400);
  }

  const incomplete = handler({
    mark: async () => ({ kind: "incomplete" }),
  });
  const conflict = await incomplete(
    new Request(url, {
      method: "POST",
      body: JSON.stringify({ action: "mark_caught_up" }),
    }),
  );
  expect(conflict.status).toBe(409);
  expect(conflict.headers.get("cache-control")).toBe("no-store");
});

test("catch-up rejects unsupported methods and preserves authorization failures", async () => {
  const handle = handler();
  expect((await handle(new Request(url, { method: "PUT" }))).status).toBe(405);
  const unauthorized = handler({
    authorize: async () => {
      throw new Response("Unauthorized", { status: 401 });
    },
  });
  expect((await unauthorized(new Request(url))).status).toBe(401);
  const forbidden = handler({
    authorize: async () => {
      throw new Response("Forbidden", { status: 403 });
    },
  });
  expect((await forbidden(new Request(url))).status).toBe(403);
});

test("catch-up hides unexpected failures as 503", async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    const failed = handler({
      read: async () => {
        throw new Error("sensitive database detail");
      },
    });
    const response = await failed(new Request(url));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Catch-up unavailable" });
  } finally {
    console.error = originalError;
  }
});
