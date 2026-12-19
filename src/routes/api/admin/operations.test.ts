import { expect, test } from "bun:test";

import type {
  AdminBulkOperationDetail,
  AdminBulkOperationSummary,
  AdminBulkOperationUndoResult,
} from "../../../lib/operations/adminBulkOperations";
import { createAdminOperationsHandler } from "./operations";

const url = "https://example.invalid/api/admin/operations";
const actor = "11111111-1111-4111-8111-111111111111";
const operationId = "33333333-3333-4333-8333-333333333333";

const summary: AdminBulkOperationSummary = {
  id: operationId,
  kind: "crm_tag",
  createdAt: "2026-12-19T11:55:00Z",
  expiresAt: "2026-12-19T12:10:00Z",
  targetLabel: "reviewed",
  totalCount: 1,
  pendingCount: 0,
  succeededCount: 1,
  skippedCount: 0,
  conflictCount: 0,
  failedCount: 0,
  undoSupported: true,
  undoneAt: null,
  revertedCount: 0,
  canRetry: false,
  canUndo: true,
};

const detail: AdminBulkOperationDetail = {
  ...summary,
  evidence: null,
  items: [
    {
      entityId: "supporter-1",
      status: "succeeded",
      reasonCode: null,
      before: null,
      after: "reviewed",
    },
  ],
};

const undoResult: AdminBulkOperationUndoResult = {
  kind: "crm_tag",
  operationId,
  revertedCount: 1,
  undoneAt: "2026-12-19T12:02:00Z",
  replayed: false,
};

function handler(overrides: Partial<Parameters<typeof createAdminOperationsHandler>[0]> = {}) {
  return createAdminOperationsHandler({
    authorize: async () => actor,
    list: async () => [summary],
    detail: async () => detail,
    undo: async () => undoResult,
    ...overrides,
  });
}

test("GET list applies defaults, honors limits, and sets no-store", async () => {
  const limits: number[] = [];
  const handle = handler({
    list: async (_actor, limit) => {
      limits.push(limit);
      return [summary];
    },
  });
  const first = await handle(new Request(url));
  expect(first.status).toBe(200);
  expect(first.headers.get("cache-control")).toBe("no-store");
  expect(await first.json()).toEqual([summary]);
  expect((await handle(new Request(url + "?limit=60"))).status).toBe(200);
  expect(limits).toEqual([30, 60]);
  expect((await handle(new Request(url + "?limit=101"))).status).toBe(400);
  expect((await handle(new Request(url + "?limit=abc"))).status).toBe(400);
  expect(limits).toEqual([30, 60]);
});

test("GET detail requires a valid kind and operation UUID", async () => {
  const seen: Array<[string, string, string]> = [];
  const handle = handler({
    detail: async (currentActor, kind, id) => {
      seen.push([currentActor, kind, id]);
      return detail;
    },
  });
  const response = await handle(new Request(`${url}?kind=crm_tag&operationId=${operationId}`));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ id: operationId, kind: "crm_tag" });
  expect(seen).toEqual([[actor, "crm_tag", operationId]]);

  expect((await handle(new Request(`${url}?operationId=${operationId}`))).status).toBe(400);
  expect((await handle(new Request(`${url}?kind=unknown&operationId=${operationId}`))).status).toBe(
    400,
  );
  expect((await handle(new Request(`${url}?kind=crm_tag&operationId=bad`))).status).toBe(400);
  expect(seen).toHaveLength(1);
});

test("POST undo validates the command and calls the guarded domain undo", async () => {
  const seen: Array<[string, string, string]> = [];
  const handle = handler({
    undo: async (currentActor, kind, id) => {
      seen.push([currentActor, kind, id]);
      return undoResult;
    },
  });
  const response = await handle(
    new Request(url, {
      method: "POST",
      body: JSON.stringify({ action: "undo", kind: "crm_tag", operationId }),
    }),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(undoResult);
  expect(seen).toEqual([[actor, "crm_tag", operationId]]);

  for (const body of [
    "{broken",
    JSON.stringify({ action: "undo", kind: "finance_bank_match", operationId }),
    JSON.stringify({ action: "undo", kind: "crm_tag", operationId: "bad" }),
    JSON.stringify({ action: "apply", kind: "crm_tag", operationId }),
  ]) {
    expect((await handle(new Request(url, { method: "POST", body }))).status, body).toBe(400);
  }
  expect(seen).toHaveLength(1);
});

test("POST undo maps conflict and authorization errors", async () => {
  const conflict = Object.assign(new Error("changed"), { code: "40001" });
  const handleConflict = handler({
    undo: async () => {
      throw conflict;
    },
  });
  const command = JSON.stringify({ action: "undo", kind: "crm_tag", operationId });
  expect((await handleConflict(new Request(url, { method: "POST", body: command }))).status).toBe(
    409,
  );

  const handleDenied = handler({
    undo: async () => {
      throw Object.assign(new Error("denied"), { code: "42501" });
    },
  });
  expect((await handleDenied(new Request(url, { method: "POST", body: command }))).status).toBe(
    403,
  );
});

test("rejects unsupported methods and preserves authorization responses", async () => {
  const handle = handler();
  expect((await handle(new Request(url, { method: "PUT" }))).status).toBe(405);
  const unauthorized = handler({
    authorize: async () => {
      throw new Response("Unauthorized", { status: 401 });
    },
  });
  expect((await unauthorized(new Request(url))).status).toBe(401);
});
