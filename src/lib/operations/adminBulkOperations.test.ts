import { describe, expect, test } from "bun:test";

import {
  ADMIN_BULK_OPERATION_WORKSPACE_HREF,
  adminBulkOperationRetryEndpoint,
  adminBulkOperationState,
  normalizeAdminBulkOperationDetail,
} from "./adminBulkOperations";

const now = Date.parse("2026-12-19T12:00:00Z");
const future = "2026-12-19T12:15:00Z";
const past = "2026-12-19T11:00:00Z";
const operationId = "33333333-3333-4333-8333-333333333333";

function base(overrides: Record<string, unknown>) {
  return {
    operationId,
    createdAt: "2026-12-19T11:55:00Z",
    expiresAt: future,
    items: [],
    ...overrides,
  };
}

describe("admin bulk operation metadata", () => {
  test("classifies undone, queued, partial, issue and complete outcomes", () => {
    const counts = {
      pendingCount: 0,
      succeededCount: 2,
      conflictCount: 0,
      failedCount: 0,
    };
    expect(adminBulkOperationState({ ...counts, undoneAt: "2026-12-19T12:01:00Z" })).toBe("undone");
    expect(
      adminBulkOperationState({ ...counts, undoneAt: null, pendingCount: 1, succeededCount: 0 }),
    ).toBe("queued");
    expect(
      adminBulkOperationState({ ...counts, undoneAt: null, pendingCount: 1, succeededCount: 1 }),
    ).toBe("partial");
    expect(adminBulkOperationState({ ...counts, undoneAt: null, conflictCount: 1 })).toBe(
      "done_with_issues",
    );
    expect(adminBulkOperationState({ ...counts, undoneAt: null })).toBe("done");
  });

  test("maps retry endpoints and workspace links for all eight domains", () => {
    expect(adminBulkOperationRetryEndpoint("crm_tag")).toBe("/api/admin/supporters/tag-bulk");
    expect(adminBulkOperationRetryEndpoint("finance_bank_match")).toBeNull();
    expect(Object.keys(ADMIN_BULK_OPERATION_WORKSPACE_HREF)).toHaveLength(8);
    expect(ADMIN_BULK_OPERATION_WORKSPACE_HREF.finance_bank_match).toContain("payments");
  });
});

describe("admin bulk operation detail normalization", () => {
  test("normalizes supporter tag items and enables retry/undo for pending future work", () => {
    const detail = normalizeAdminBulkOperationDetail({
      kind: "crm_tag",
      now,
      raw: base({
        tag: "reviewed",
        items: [
          {
            entityId: "supporter-1",
            status: "succeeded",
            reasonCode: null,
            beforeTags: [],
            afterTags: ["reviewed"],
          },
          {
            entityId: "supporter-2",
            status: "pending",
            reasonCode: null,
            beforeTags: ["vip"],
            afterTags: ["vip", "reviewed"],
          },
        ],
      }),
    });
    expect(detail).toMatchObject({
      id: operationId,
      kind: "crm_tag",
      targetLabel: "reviewed",
      totalCount: 2,
      pendingCount: 1,
      succeededCount: 1,
      skippedCount: 0,
      undoSupported: true,
      canRetry: true,
      canUndo: true,
    });
    expect(detail.items[0]).toMatchObject({ before: null, after: "reviewed" });
    expect(detail.items[1]).toMatchObject({ before: "vip", after: "vip, reviewed" });
  });

  test("resolves user labels for assignment and reviewer operations", () => {
    const userLabels = {
      "user-a": "a@example.test",
      "user-b": "b@example.test",
    };
    const assignment = normalizeAdminBulkOperationDetail({
      kind: "crm_assignment",
      now,
      userLabels,
      raw: base({
        assigneeUserId: "user-b",
        items: [
          {
            entityId: "supporter-1",
            status: "succeeded",
            reasonCode: null,
            beforeAssignee: "user-a",
            afterAssignee: "user-b",
          },
        ],
      }),
    });
    expect(assignment.targetLabel).toBe("b@example.test");
    expect(assignment.items[0]).toMatchObject({
      before: "a@example.test",
      after: "b@example.test",
    });

    const reviewer = normalizeAdminBulkOperationDetail({
      kind: "volunteer_review",
      now,
      userLabels,
      raw: base({
        reviewerUserId: "user-b",
        items: [
          {
            entityId: "profile-1",
            status: "succeeded",
            reasonCode: null,
            beforeReviewer: null,
            afterReviewer: "user-b",
          },
        ],
      }),
    });
    expect(reviewer.targetLabel).toBe("b@example.test");
    expect(reviewer.items[0]).toMatchObject({ before: null, after: "b@example.test" });
    expect(reviewer.undoSupported).toBe(true);
  });

  test("normalizes review operations as non-undoable with evidence and classifications", () => {
    const detail = normalizeAdminBulkOperationDetail({
      kind: "animal_review",
      now,
      raw: base({
        evidence: "Checked source documents",
        items: [
          {
            entityId: "animal-1",
            status: "conflict",
            reasonCode: "version_changed",
            beforeClassification: null,
            afterClassification: "needs_review",
          },
        ],
      }),
    });
    expect(detail).toMatchObject({
      evidence: "Checked source documents",
      targetLabel: null,
      undoSupported: false,
      canUndo: false,
    });
    expect(detail.items[0]).toMatchObject({
      before: null,
      after: "needs_review",
      reasonCode: "version_changed",
    });
  });

  test("normalizes payment bank matching from paymentId and never offers retry/undo", () => {
    const detail = normalizeAdminBulkOperationDetail({
      kind: "finance_bank_match",
      now,
      raw: base({
        items: [
          {
            ordinal: 1,
            paymentId: "payment-1",
            status: "pending",
            reasonCode: null,
          },
        ],
      }),
    });
    expect(detail).toMatchObject({
      kind: "finance_bank_match",
      undoSupported: false,
      canRetry: false,
      canUndo: false,
    });
    expect(detail.items[0]).toEqual({
      entityId: "payment-1",
      status: "pending",
      reasonCode: null,
      before: null,
      after: null,
    });
  });

  test("disables retry after expiry and undo after reversal", () => {
    const expired = normalizeAdminBulkOperationDetail({
      kind: "sponsorship_followup",
      now,
      raw: base({
        assigneeUserId: "user-b",
        expiresAt: past,
        items: [
          {
            entityId: "pledge-1",
            status: "pending",
            reasonCode: null,
            beforeAssignee: null,
            afterAssignee: "user-b",
          },
        ],
      }),
    });
    expect(expired.canRetry).toBe(false);
    expect(expired.undoSupported).toBe(false);

    const undone = normalizeAdminBulkOperationDetail({
      kind: "adoption_assignment",
      now,
      undoneAt: "2026-12-19T12:05:00Z",
      revertedCount: 1,
      raw: base({
        assigneeUserId: "user-b",
        items: [
          {
            entityId: "case-1",
            status: "succeeded",
            reasonCode: null,
            beforeAssignee: "user-a",
            afterAssignee: "user-b",
          },
        ],
      }),
    });
    expect(undone.undoneAt).toBe("2026-12-19T12:05:00Z");
    expect(undone.revertedCount).toBe(1);
    expect(undone.canUndo).toBe(false);
  });

  test("rejects malformed responses", () => {
    expect(() =>
      normalizeAdminBulkOperationDetail({ kind: "crm_tag", raw: "not-an-object" }),
    ).toThrow();
    expect(() =>
      normalizeAdminBulkOperationDetail({
        kind: "crm_tag",
        raw: base({ items: [{ entityId: 7, status: "pending" }] }),
      }),
    ).toThrow();
  });
});
