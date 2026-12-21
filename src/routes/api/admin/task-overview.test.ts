import { expect, test } from "bun:test";
import { createTaskOverviewHandler } from "./task-overview";

test("task overview API enforces active admin role and hides other roles' metrics", async () => {
  const seen: string[] = [];
  const handle = createTaskOverviewHandler({
    authorize: async (request) => {
      const token = request.headers.get("authorization");
      if (!token) throw new Response("Unauthorized", { status: 401 });
      if (token !== "Bearer treasurer") throw new Response("Forbidden", { status: 403 });
      return "treasurer";
    },
    repository: {
      count: async (key) => {
        seen.push(key);
        return { count: 1, oldestAt: null };
      },
    },
  });
  const missing = await handle(new Request("https://example.invalid/api/admin/task-overview"));
  expect(missing.status).toBe(401);
  const permitted = await handle(
    new Request("https://example.invalid/api/admin/task-overview", {
      headers: { authorization: "Bearer treasurer" },
    }),
  );
  expect(permitted.status).toBe(200);
  expect(permitted.headers.get("cache-control")).toBe("no-store");
  expect(seen).not.toContain("adoption_unassigned");
  expect((await permitted.json()).cards).toHaveLength(4);
});

test("task overview includes the signed-in actor's personal work when available", async () => {
  const actor = { role: "staff" as const, authUserId: "staff-1", email: "staff@example.test" };
  const personal = {
    role: "staff" as const,
    myCases: { state: "ready" as const, count: 1, items: [] },
    myFollowups: { state: "ready" as const, count: 0, items: [] },
    deferredFollowups: { state: "ready" as const, count: 0, items: [] },
    returnedFollowups: { state: "ready" as const, count: 0, items: [] },
    urgentFollowups: { state: "ready" as const, count: 0, items: [] },
    waitingOnMe: { state: "ready" as const, count: 0, items: [] },
    activityTrail: { state: "ready" as const, count: 0, items: [] },
    completedToday: { state: "ready" as const, total: 2, categories: [] },
  };
  let seenActor: unknown = null;
  const handle = createTaskOverviewHandler({
    authorize: async () => actor,
    repository: {
      count: async () => ({ count: 0, oldestAt: null }),
      personal: async (input) => {
        seenActor = input;
        return personal;
      },
    },
  });
  const response = await handle(new Request("https://example.invalid/api/admin/task-overview"));
  expect(response.status).toBe(200);
  expect(seenActor).toEqual(actor);
  const body = (await response.json()) as { cards: unknown[]; personal: unknown };
  expect(body.cards.length).toBeGreaterThan(0);
  expect(body.personal).toEqual(personal);
});

test("personal work failure keeps task cards and reports unavailable sections", async () => {
  const handle = createTaskOverviewHandler({
    authorize: async () => ({
      role: "admin",
      authUserId: "admin-1",
      email: "admin@example.test",
    }),
    repository: {
      count: async () => ({ count: 0, oldestAt: null }),
      personal: async () => {
        throw new Error("personal query failed");
      },
    },
  });
  const response = await handle(new Request("https://example.invalid/api/admin/task-overview"));
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    cards: unknown[];
    personal: {
      myCases: unknown;
      waitingOnMe: unknown;
      activityTrail: unknown;
      completedToday: unknown;
    };
  };
  expect(body.cards.length).toBeGreaterThan(0);
  expect(body.personal.myCases).toEqual({ state: "unavailable" });
  expect(body.personal.waitingOnMe).toEqual({ state: "unavailable" });
  expect(body.personal.activityTrail).toEqual({ state: "unavailable" });
  expect(body.personal.completedToday).toEqual({ state: "unavailable" });
});
