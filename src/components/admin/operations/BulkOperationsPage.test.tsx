import { describe, expect, test } from "bun:test";

import type {
  AdminBulkOperationDetail,
  AdminBulkOperationSummary,
} from "../../../lib/operations/adminBulkOperations";
import {
  expectNoChineseInCopy,
  expectNoChineseText,
  renderAdminInChinese,
  renderAdminInEnglish,
} from "../i18n/testing";
import { BulkOperationDetailContent, BulkOperationList } from "./BulkOperationsPage";
import { bulkOperationsCopy } from "./bulkOperationsCopy";

const operation: AdminBulkOperationSummary = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "crm_tag",
  createdAt: "2026-12-19T11:55:00Z",
  expiresAt: "2026-12-19T12:10:00Z",
  targetLabel: "reviewed",
  totalCount: 4,
  pendingCount: 1,
  succeededCount: 2,
  skippedCount: 0,
  conflictCount: 1,
  failedCount: 0,
  undoSupported: true,
  undoneAt: null,
  revertedCount: 0,
  canRetry: true,
  canUndo: true,
};

const undone: AdminBulkOperationSummary = {
  ...operation,
  id: "22222222-2222-4222-8222-222222222222",
  kind: "adoption_assignment",
  targetLabel: "worker@example.test",
  pendingCount: 0,
  succeededCount: 2,
  conflictCount: 0,
  undoneAt: "2026-12-19T12:02:00Z",
  revertedCount: 2,
  canRetry: false,
  canUndo: false,
};

const detail: AdminBulkOperationDetail = {
  ...operation,
  kind: "animal_review",
  targetLabel: null,
  evidence: "Checked source files",
  undoSupported: false,
  canUndo: false,
  canRetry: false,
  items: [
    {
      entityId: "animal-1",
      status: "conflict",
      reasonCode: "version_changed",
      before: null,
      after: "needs_review",
    },
  ],
  totalCount: 1,
  pendingCount: 0,
  succeededCount: 0,
  conflictCount: 1,
};

describe("Action Center copy and list", () => {
  test("English copy contains no Chinese", () => {
    expectNoChineseInCopy(bulkOperationsCopy.en);
  });

  test("shows outcome counts, targets and details controls in English", () => {
    const markup = renderAdminInEnglish(
      <BulkOperationList
        operations={[operation, undone]}
        selectedId={operation.id}
        onSelect={() => {}}
      />,
    );
    expectNoChineseText(markup);
    for (const text of [
      "Bulk add supporter tag",
      "Tag: reviewed",
      "Partial",
      "4 total",
      "Pending 1",
      "Succeeded 2",
      "Conflict 1",
      "Hide details",
      'aria-expanded="true"',
      "Bulk assign adoption case owners",
      "Assigned to: worker@example.test",
      "Undone",
      "View details",
      'aria-expanded="false"',
    ]) {
      expect(markup, text).toContain(text);
    }
  });

  test("shows the list in Chinese", () => {
    const markup = renderAdminInChinese(
      <BulkOperationList
        operations={[operation, undone]}
        selectedId={operation.id}
        onSelect={() => {}}
      />,
    );
    for (const text of [
      "批量加入支持者標籤",
      "標籤：reviewed",
      "部分完成",
      "共 4 項",
      "待處理 1",
      "成功 2",
      "衝突 1",
      "收起詳情",
      "已復原",
      "指派對象：worker@example.test",
    ]) {
      expect(markup, text).toContain(text);
    }
  });
});

describe("Action Center detail", () => {
  test("shows evidence, item values, and non-undoable note in English", () => {
    const markup = renderAdminInEnglish(<BulkOperationDetailContent detail={detail} />);
    expectNoChineseText(markup);
    for (const text of [
      "Item results",
      "1 total",
      "Conflict 1",
      "Review evidence: ",
      "Checked source files",
      "This action cannot be undone here.",
      "Affected items",
      ">Item<",
      ">Before<",
      ">After<",
      ">Result<",
      "animal-1",
      "needs_review",
      "Conflict · <code>version_changed</code>",
      "Operation reference",
    ]) {
      expect(markup, text).toContain(text);
    }
  });

  test("shows the detail table in Chinese", () => {
    const markup = renderAdminInChinese(<BulkOperationDetailContent detail={detail} />);
    for (const text of [
      "項目結果",
      "共 1 項",
      "衝突 1",
      "審核依據",
      "受影響項目",
      "之前",
      "之後",
      "結果",
      "衝突 · <code>version_changed</code>",
      "操作參考編號",
    ]) {
      expect(markup, text).toContain(text);
    }
  });

  test("shows undone and expired states", () => {
    const undoneDetail: AdminBulkOperationDetail = {
      ...detail,
      kind: "crm_tag",
      evidence: null,
      undoSupported: true,
      undoneAt: "2026-12-19T12:02:00Z",
      revertedCount: 2,
      canUndo: false,
      items: [
        {
          entityId: "supporter-1",
          status: "succeeded",
          reasonCode: null,
          before: null,
          after: "reviewed",
        },
      ],
      totalCount: 1,
      pendingCount: 0,
      succeededCount: 1,
      conflictCount: 0,
    };
    const undoneMarkup = renderAdminInEnglish(<BulkOperationDetailContent detail={undoneDetail} />);
    expectNoChineseText(undoneMarkup);
    expect(undoneMarkup).toContain("Undid 2 items on");

    const expiredMarkup = renderAdminInEnglish(
      <BulkOperationDetailContent
        detail={{
          ...detail,
          kind: "crm_tag",
          evidence: null,
          items: [
            {
              entityId: "supporter-1",
              status: "pending",
              reasonCode: null,
              before: null,
              after: "reviewed",
            },
          ],
          totalCount: 1,
          pendingCount: 1,
          conflictCount: 0,
          canRetry: false,
        }}
      />,
    );
    expect(expiredMarkup).toContain(
      "The preview expired. Create a new preview from the related workspace.",
    );

    const financeMarkup = renderAdminInEnglish(
      <BulkOperationDetailContent
        detail={{
          ...detail,
          kind: "finance_bank_match",
          evidence: null,
          items: [
            {
              entityId: "payment-1",
              status: "pending",
              reasonCode: null,
              before: null,
              after: null,
            },
          ],
          totalCount: 1,
          pendingCount: 1,
          conflictCount: 0,
          canRetry: false,
        }}
      />,
    );
    expect(financeMarkup).toContain("Continue this action from its related workspace.");
  });

  test("paginates large batches in both languages", () => {
    const items = Array.from({ length: 26 }, (_, index) => ({
      entityId: `supporter-${index + 1}`,
      status: "succeeded" as const,
      reasonCode: null,
      before: null,
      after: "reviewed",
    }));
    const paged: AdminBulkOperationDetail = {
      ...detail,
      kind: "crm_tag",
      evidence: null,
      undoSupported: true,
      items,
      totalCount: 26,
      pendingCount: 0,
      conflictCount: 0,
      succeededCount: 26,
    };
    expect(renderAdminInEnglish(<BulkOperationDetailContent detail={paged} />)).toContain(
      "Page 1 of 2",
    );
    expect(renderAdminInChinese(<BulkOperationDetailContent detail={paged} />)).toContain(
      "第 1 / 2 頁",
    );
  });
});
