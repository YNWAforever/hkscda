import { defineAdminCopy } from "../i18n/copy";

export const bulkOperationsCopy = defineAdminCopy({
  zh: {
    page: {
      title: "操作中心",
      description: "查看近期批量操作的結果、重試未完成項目，以及在資料未變更時復原。",
    },
    states: {
      checkingIdentity: "正在核對職員身份…",
      identityUnconfirmed: "未能確認有效職員身份，請重新登入。",
      loading: "正在載入操作紀錄…",
      empty: "近期沒有批量操作。",
    },
    kinds: {
      crm_tag: "批量加入支持者標籤",
      crm_assignment: "批量指派支持者跟進負責人",
      volunteer_review: "批量分派義工審核者",
      adoption_assignment: "批量指派個案負責人",
      animal_review: "批量送交動物草稿審核",
      cms_review: "批量送交內容草稿審核",
      sponsorship_followup: "批量指派助養跟進負責人",
      finance_bank_match: "銀行結單配對確認",
    },
    statuses: {
      undone: "已復原",
      queued: "尚未套用",
      partial: "部分完成",
      done_with_issues: "完成但有例外",
      done: "已完成",
      pending: "待處理",
      succeeded: "成功",
      skipped: "略過",
      conflict: "衝突",
      failed: "失敗",
    },
    counts: {
      heading: "項目結果",
      total: (count: number) => `共 ${count} 項`,
    },
    target: {
      tag: (tag: string) => `標籤：${tag}`,
      assigned: (label: string) => `指派對象：${label}`,
      unassigned: "未指派",
    },
    actions: {
      viewDetails: "查看詳情",
      hideDetails: "收起詳情",
      retry: "重試待處理項目",
      undo: "復原此操作",
      openWorkspace: "前往相關工作區",
      retryConfirmTitle: "重試剩餘項目？",
      retryConfirmConsequence: (count: number) =>
        `會重新核對並套用此操作內 ${count} 個待處理項目。`,
      retryConfirmLabel: "重試",
      undoConfirmTitle: "復原此批量操作？",
      undoConfirmConsequence: (reverted: number, pending: number) =>
        pending > 0
          ? `會還原 ${reverted} 項先前資料，並略過 ${pending} 個尚未套用的項目。若任何紀錄在操作後已變更，整批復原會停止，不會覆寫新資料。`
          : `會還原 ${reverted} 項先前資料。若任何紀錄在操作後已變更，整批復原會停止，不會覆寫新資料。`,
      undoConfirmLabel: "復原",
    },
    detail: {
      heading: "操作詳情",
      itemsLabel: "受影響項目",
      columns: {
        item: "項目",
        before: "之前",
        after: "之後",
        result: "結果",
      },
      emptyValue: "—",
      evidenceLabel: "審核依據",
      auditNote: "此類操作不設自動復原；有關紀錄已保留稽核紀錄，請到相關工作區跟進。",
      undoneNote: (count: number, at: string) => `已於 ${at} 復原 ${count} 項。`,
      retryExpired: "預覽已過期，請到相關工作區重新建立預覽。",
      retryUnavailable: "此類操作請到相關工作區繼續處理。",
      technicalReference: "操作參考編號",
      previous: "上一頁",
      next: "下一頁",
      pageOf: (page: number, count: number) => `第 ${page} / ${count} 頁`,
    },
    notices: {
      retried: "已重新處理待處理項目。",
      undone: (count: number) => `已復原 ${count} 項。`,
    },
    errors: {
      retryConflict: "操作已過期或資料已變更，請重新載入後再試。",
      undoConflict: "資料在操作後已變更，整批復原已停止，沒有覆寫任何紀錄。",
      accessDenied: "沒有權限執行此操作。",
      unavailable: "暫時未能完成操作，請稍後再試。",
    },
  },
  en: {
    page: {
      title: "Action Center",
      description:
        "Review recent bulk action outcomes, retry pending items, and undo when records have not changed.",
    },
    states: {
      checkingIdentity: "Checking your staff account…",
      identityUnconfirmed: "Could not confirm an active staff account. Sign in again.",
      loading: "Loading operation history…",
      empty: "No recent bulk operations.",
    },
    kinds: {
      crm_tag: "Bulk add supporter tag",
      crm_assignment: "Bulk assign supporter follow-up owners",
      volunteer_review: "Bulk assign volunteer reviewers",
      adoption_assignment: "Bulk assign adoption case owners",
      animal_review: "Bulk send animal drafts for review",
      cms_review: "Bulk send content drafts for review",
      sponsorship_followup: "Bulk assign sponsorship follow-up owners",
      finance_bank_match: "Bank statement match confirmations",
    },
    statuses: {
      undone: "Undone",
      queued: "Not applied",
      partial: "Partial",
      done_with_issues: "Completed with issues",
      done: "Completed",
      pending: "Pending",
      succeeded: "Succeeded",
      skipped: "Skipped",
      conflict: "Conflict",
      failed: "Failed",
    },
    counts: {
      heading: "Item results",
      total: (count: number) => `${count} total`,
    },
    target: {
      tag: (tag: string) => `Tag: ${tag}`,
      assigned: (label: string) => `Assigned to: ${label}`,
      unassigned: "Unassigned",
    },
    actions: {
      viewDetails: "View details",
      hideDetails: "Hide details",
      retry: "Retry pending items",
      undo: "Undo this action",
      openWorkspace: "Open related workspace",
      retryConfirmTitle: "Retry the remaining items?",
      retryConfirmConsequence: (count: number) =>
        `Checks and applies the ${count} pending items in this operation.`,
      retryConfirmLabel: "Retry",
      undoConfirmTitle: "Undo this bulk action?",
      undoConfirmConsequence: (reverted: number, pending: number) =>
        pending > 0
          ? `Restores ${reverted} previous values and discards ${pending} pending items. If any record changed since the action, the whole undo stops without overwriting newer data.`
          : `Restores ${reverted} previous values. If any record changed since the action, the whole undo stops without overwriting newer data.`,
      undoConfirmLabel: "Undo",
    },
    detail: {
      heading: "Operation details",
      itemsLabel: "Affected items",
      columns: {
        item: "Item",
        before: "Before",
        after: "After",
        result: "Result",
      },
      emptyValue: "—",
      evidenceLabel: "Review evidence",
      auditNote:
        "This action cannot be undone here. It remains recorded in the audit history; continue in its workspace if needed.",
      undoneNote: (count: number, at: string) => `Undid ${count} items on ${at}.`,
      retryExpired: "The preview expired. Create a new preview from the related workspace.",
      retryUnavailable: "Continue this action from its related workspace.",
      technicalReference: "Operation reference",
      previous: "Previous",
      next: "Next",
      pageOf: (page: number, count: number) => `Page ${page} of ${count}`,
    },
    notices: {
      retried: "Pending items were processed again.",
      undone: (count: number) => `Undid ${count} items.`,
    },
    errors: {
      retryConflict: "The operation expired or its records changed. Reload and try again.",
      undoConflict:
        "Records changed after this operation, so the full undo stopped without overwriting newer data.",
      accessDenied: "You do not have permission to do this.",
      unavailable: "This operation could not be completed. Try again shortly.",
    },
  },
});
