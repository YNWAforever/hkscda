import { expect, test } from "bun:test";
import {
  createAdoptionAssignmentBulkHandler,
  type AdoptionAssignmentBulkOperation,
} from "./assignment-bulk";

const url = "https://example.invalid/api/admin/adoptions/assignment-bulk";
const actor = "11111111-1111-4111-8111-111111111111";
const assignee = "22222222-2222-4222-8222-222222222222";
const op = "33333333-3333-4333-8333-333333333333";
const ids = Array.from(
  { length: 30 },
  (_, index) => `44444444-4444-4444-8444-${String(index + 1).padStart(12, "0")}`,
);

test("adoption assignment bulk API refuses unauthenticated and oversized previews", async () => {
  const calls: string[] = [];
  const operation: AdoptionAssignmentBulkOperation = {
    operationId: op,
    assigneeUserId: assignee,
    statusId: "55555555-5555-4555-8555-555555555555",
    minAgeDays: 7,
    filterHash: "a".repeat(64),
    createdAt: "2026-09-27",
    expiresAt: "2099-09-28",
    state: "queued",
    items: [],
  };
  const handle = createAdoptionAssignmentBulkHandler({
    authorize: async (request) => {
      if (!request.headers.get("authorization"))
        throw new Response("Unauthorized", { status: 401 });
      return actor;
    },
    preview: async () => {
      calls.push("preview");
      return operation;
    },
    read: async () => operation,
    applyItem: async () => ({ entityId: ids[0]!, status: "succeeded", reasonCode: null }),
  });
  const post = (selected: string[], authenticated = true) =>
    handle(
      new Request(url, {
        method: "POST",
        headers: authenticated ? { authorization: "Bearer synthetic" } : {},
        body: JSON.stringify({
          action: "preview",
          ids: selected,
          assigneeUserId: assignee,
          statusId: "55555555-5555-4555-8555-555555555555",
          minAgeDays: 7,
          filterHash: "a".repeat(64),
        }),
      }),
    );
  expect((await post([ids[0]!], false)).status).toBe(401);
  expect((await post(Array.from({ length: 1001 }, () => ids[0]!))).status).toBe(400);
  expect(calls).toEqual([]);
  const result = await post([ids[0]!]);
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toBe("no-store");
  expect(calls).toEqual(["preview"]);
});

test("adoption assignment bulk API checkpoints at 25 and resumes pending items", async () => {
  const state = new Map(ids.map((id) => [id, "pending" as "pending" | "succeeded"]));
  const calls: string[] = [];
  const operation = (): AdoptionAssignmentBulkOperation => ({
    operationId: op,
    assigneeUserId: assignee,
    statusId: "55555555-5555-4555-8555-555555555555",
    minAgeDays: 7,
    filterHash: "a".repeat(64),
    createdAt: "2026-09-27",
    expiresAt: "2099-09-28",
    state: "partial",
    items: ids.map((id) => ({
      entityId: id,
      status: state.get(id)!,
      reasonCode: null,
      beforeAssignee: null,
      afterAssignee: assignee,
      expectedUpdatedAt: "2026-09-27",
      expectedRowVersion: 1,
    })),
  });
  const handle = createAdoptionAssignmentBulkHandler({
    authorize: async () => actor,
    preview: async () => operation(),
    read: async () => operation(),
    applyItem: async (_actor, _operation, id) => {
      calls.push(id);
      state.set(id, "succeeded");
      return { entityId: id, status: "succeeded", reasonCode: null };
    },
  });
  const apply = () =>
    handle(
      new Request(url, {
        method: "POST",
        body: JSON.stringify({ action: "apply", operationId: op }),
      }),
    );
  expect((await apply()).status).toBe(200);
  expect(calls).toHaveLength(25);
  expect((await apply()).status).toBe(200);
  expect(calls).toHaveLength(30);
  expect((await apply()).status).toBe(200);
  expect(calls).toHaveLength(30);
});

test("adoption assignment bulk rejects malformed and oversized JSON without mutations", async () => {
  let mutations = 0;
  const handle = createAdoptionAssignmentBulkHandler({
    authorize: async () => actor,
    preview: async () => {
      mutations++;
      throw new Error("must not mutate");
    },
    read: async () => {
      throw new Error("must not read");
    },
    applyItem: async () => {
      mutations++;
      throw new Error("must not mutate");
    },
  });
  for (const [body, status] of [
    ["{broken", 400],
    ["x".repeat(128 * 1024 + 1), 413],
  ] as const) {
    const response = await handle(new Request(url, { method: "POST", body }));
    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
  expect(mutations).toBe(0);
});

test("adoption handoff preview maps the source, refuses an empty source and reports no matches", async () => {
  const calls: unknown[][] = [];
  const status = "55555555-5555-4555-8555-555555555555";
  const operation = (): AdoptionAssignmentBulkOperation => ({
    operationId: op,
    assigneeUserId: assignee,
    statusId: status,
    minAgeDays: 0,
    filterHash: "a".repeat(64),
    createdAt: "2026-12-21",
    expiresAt: "2099-12-21",
    state: "queued",
    items: [],
  });
  const handle = createAdoptionAssignmentBulkHandler({
    authorize: async () => actor,
    preview: async () => {
      throw new Error("unexpected");
    },
    read: async () => operation(),
    applyItem: async () => {
      throw new Error("unexpected");
    },
    handoffPreview: async (...args) => {
      calls.push(args);
      return operation();
    },
  });
  const post = (source: unknown) =>
    handle(
      new Request(url, {
        method: "POST",
        body: JSON.stringify({
          action: "handoff_preview",
          source,
          assigneeUserId: assignee,
          statusId: status,
          minAgeDays: 0,
          filterHash: "a".repeat(64),
        }),
      }),
    );
  expect((await post({ owners: [], includeUnassigned: false })).status).toBe(400);
  expect(calls).toEqual([]);
  const ok = await post({ owners: [actor], includeUnassigned: true });
  expect(ok.status).toBe(200);
  expect(ok.headers.get("cache-control")).toBe("no-store");
  expect(calls).toEqual([[actor, [actor], true, assignee, status, 0, "a".repeat(64)]]);

  const missing = createAdoptionAssignmentBulkHandler({
    authorize: async () => actor,
    preview: async () => operation(),
    read: async () => operation(),
    applyItem: async () => ({ entityId: ids[0]!, status: "succeeded", reasonCode: null }),
    handoffPreview: async () => {
      throw Object.assign(new Error("No records match this handoff source"), { code: "P0002" });
    },
  });
  expect(
    (
      await missing(
        new Request(url, {
          method: "POST",
          body: JSON.stringify({
            action: "handoff_preview",
            source: { owners: [actor], includeUnassigned: false },
            assigneeUserId: assignee,
            statusId: status,
            minAgeDays: 0,
            filterHash: "a".repeat(64),
          }),
        }),
      )
    ).status,
  ).toBe(409);
});
