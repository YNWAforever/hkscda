import { expect, test } from "bun:test";

import type { WorkDeferralCommand, WorkDeferralResult } from "../../../lib/operations/workDeferral";
import { createWorkDeferralHandler } from "./work-deferral";

const ITEM = "11111111-1111-4111-8111-111111111111";
const ACTOR = "22222222-2222-4222-8222-222222222222";

function makeHandler(
  options: {
    authorize?: (request: Request) => Promise<{ authUserId: string }>;
    set?: (actor: string, command: WorkDeferralCommand) => Promise<WorkDeferralResult>;
  } = {},
) {
  const seen: Array<{ actor: string; command: WorkDeferralCommand }> = [];
  const handler = createWorkDeferralHandler({
    authorize: options.authorize ?? (async () => ({ authUserId: ACTOR })),
    repository: {
      async set(actor, command) {
        seen.push({ actor, command });
        if (options.set) return options.set(actor, command);
        return command.action === "defer"
          ? { itemId: command.itemId, deferred: true, deferredUntil: command.until }
          : { itemId: command.itemId, deferred: false, cleared: true };
      },
    },
  });
  return { handler, seen };
}

function request(body: unknown, method = "POST") {
  return new Request("https://example.invalid/api/admin/work-deferral", {
    method,
    headers: { "content-type": "application/json" },
    body: method === "GET" ? undefined : JSON.stringify(body),
  });
}

test("defers and restores a reminder through the authenticated staff route", async () => {
  const { handler, seen } = makeHandler();
  const deferred = await handler(
    request({
      action: "defer",
      itemId: ITEM,
      until: "2026-12-24T09:00:00+08:00",
      reason: "Waiting for the adopter",
    }),
  );
  expect(deferred.status).toBe(200);
  expect(deferred.headers.get("cache-control")).toBe("no-store");
  expect(await deferred.json()).toEqual({
    itemId: ITEM,
    deferred: true,
    deferredUntil: "2026-12-24T09:00:00+08:00",
  });
  expect(seen[0]).toEqual({
    actor: ACTOR,
    command: {
      action: "defer",
      itemId: ITEM,
      until: "2026-12-24T09:00:00+08:00",
      reason: "Waiting for the adopter",
    },
  });

  const restored = await handler(request({ action: "restore", itemId: ITEM }));
  expect(restored.status).toBe(200);
  expect(await restored.json()).toEqual({ itemId: ITEM, deferred: false, cleared: true });
  expect(seen[1]).toEqual({ actor: ACTOR, command: { action: "restore", itemId: ITEM } });
});

// required-reason: admin_work_deferral.set
test("rejects blank or oversized reasons and malformed commands without calling the database", async () => {
  const { handler, seen } = makeHandler();
  const oversized = await handler(
    request({
      action: "defer",
      itemId: ITEM,
      until: "2026-12-24T09:00:00+08:00",
      reason: "x".repeat(501),
    }),
  );
  expect(oversized.status).toBe(400);
  const blank = await handler(
    request({
      action: "defer",
      itemId: ITEM,
      until: "2026-12-24T09:00:00+08:00",
      reason: "   ",
    }),
  );
  expect(blank.status).toBe(400);
  const extra = await handler(
    request({ action: "restore", itemId: ITEM, reason: "not allowed here" }),
  );
  expect(extra.status).toBe(400);
  const badItem = await handler(
    request({
      action: "defer",
      itemId: "not-a-uuid",
      until: "2026-12-24T09:00:00+08:00",
      reason: "Waiting",
    }),
  );
  expect(badItem.status).toBe(400);
  expect(seen).toHaveLength(0);
});

test("authorizes before parsing and maps repository errors without leaking details", async () => {
  const unauthenticated = makeHandler({
    authorize: async () => {
      throw new Response("Unauthorized", { status: 401 });
    },
  });
  const denied = await unauthenticated.handler(
    new Request("https://example.invalid", {
      method: "POST",
      body: "{",
    }),
  );
  expect(denied.status).toBe(401);

  for (const [code, status] of [
    ["42501", 403],
    ["22023", 400],
    ["P0002", 404],
    ["XX000", 503],
  ] as const) {
    const { handler } = makeHandler({
      set: async () => {
        throw Object.assign(new Error("database detail"), { code });
      },
    });
    const response = await handler(request({ action: "restore", itemId: ITEM }));
    expect(response.status).toBe(status);
  }
});

test("rejects wrong methods and malformed JSON", async () => {
  const { handler } = makeHandler();
  expect((await handler(request({}, "GET"))).status).toBe(405);
  const malformed = await handler(
    new Request("https://example.invalid/api/admin/work-deferral", {
      method: "POST",
      body: "{",
    }),
  );
  expect(malformed.status).toBe(400);
});
