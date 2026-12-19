import { defineAdminCopy } from "./i18n/copy";
import { formatAdminDateTime, formatAdminDateTimeOrNull, pluralCount } from "./i18n/format";

function waitDuration(seconds: number, language: "zh" | "en") {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return language === "zh" ? "不足 1 分鐘" : "less than a minute";
  if (minutes < 60) return language === "zh" ? `${minutes} 分鐘` : pluralCount(minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return language === "zh" ? `${hours} 小時` : pluralCount(hours, "hour");
  const days = Math.floor(hours / 24);
  return language === "zh" ? `${days} 日` : pluralCount(days, "day");
}

/**
 * Copy for the animal list and the public photo repair queue. The column headings, the
 * gender and care-status labels and the Workflow, Edit, Confirm and Cancel words the list
 * shares with the rest of the admin are in `i18n/adminCommonCopy.ts`.
 */
export const animalListCopy = defineAdminCopy({
  zh: {
    attention: {
      toggle: "需要處理",
      filter: "待處理項目",
      all: "所有待處理記錄",
      reasons: {
        photo: "缺少可公開相片",
        framing: "檢查相片構圖",
        profile: "缺少中文簡介",
        publish: "待審閱發布",
      },
      actions: { photo: "新增相片", framing: "審閱相片", profile: "補寫簡介", publish: "審閱發布" },
      empty: "沒有符合條件的待處理動物。",
      back: "返回動物清單",
      readiness: "發布前檢查",
      photoReady: "已有可公開相片",
      profileReady: "已填寫中文簡介",
      saved: "草稿已儲存",
      saveFirst: "先儲存草稿，再預覽。",
      previewReady: "已預覽目前版本",
      previewNeeded: "發布前請先預覽目前版本。",
      reviewRequired: "此版本仍需要審核。",
      reviewAction: "查看版本審核",
    },
    search: "搜尋名稱或編號",
    activeFilters: {
      search: "搜尋",
      status: "狀態",
      missingPhoto: "待補相片",
      combined: "貓狗合併",
      attention: "待處理項目",
      archived: "包括已封存",
    },
    reference: "編號",
    profileTasks: "資料及任務",
    moreActions: "更多操作",
    archived: "顯示已封存記錄",
    allStatuses: "所有狀態",
    clearFilters: "清除篩選",
    empty: "此分類尚未有動物記錄。",
    noResults: "沒有符合篩選的動物。",
    previous: "上一頁",
    next: "下一頁",
    pagination: "動物列表分頁",
    summary: (total: number, page: number, pageCount: number) =>
      `${total} 筆記錄 · 頁 ${page} / ${pageCount}`,
    archiveFailed: "無法封存，請重試。",
    unarchiveFailed: "無法取消封存，請重試。",
    archive: "封存",
    unarchive: "取消封存",
    archiveHint: "封存後不會在公開網站或預設列表顯示，但所有領養、助養及內部記錄會保留。",
    publicationHeader: "公開狀態",
    publication: {
      draft: "草稿",
      published: "已公開",
      unpublished: "暫停公開",
    },
    needsSpecies: (count: number) =>
      `有 ${count} 筆記錄的品種仍是舊有的「助養」值，需要人手確認為貓或狗。 更改品種不會影響領養／助養刊登範圍。`,
    mediaRepair: {
      heading: "網站相片修復",
      loading: "正在讀取相片狀態…",
      loadFailed: "無法讀取相片修復狀態。",
      retryLoad: "重試讀取",
      summary: (pending: number, claimed: number, failed: number) =>
        [
          failed && `${failed} 張相片需要人手跟進`,
          pending && `${pending} 張相片等候自動修復`,
          claimed && `${claimed} 張相片正在修復`,
        ]
          .filter(Boolean)
          .join(" · ") || "目前沒有相片需要修復。",
      oldest: (seconds: number) => `最舊一項已等候 ${waitDuration(seconds, "zh")}`,
      details: "查看修復紀錄",
      kind: { animal: "動物相片", content: "文章相片" },
      status: { pending: "等候自動修復", claimed: "正在修復", failed: "需要人手跟進" },
      record: (id: string) => `紀錄編號 ${id}`,
      attempts: (count: number) => `已嘗試 ${count} 次`,
      errorCode: (code: string) => `原因碼 ${code}`,
      created: (value: string) => `加入時間 ${formatAdminDateTimeOrNull(value, "zh") ?? value}`,
      nextRetry: (value: string) =>
        `可再次處理時間 ${formatAdminDateTimeOrNull(value, "zh") ?? value}`,
      review: "覆核並重試",
      reasonLabel: "已修復原因及重試理由",
      confirmFixed: "我已核對並修復失敗原因",
      retryFailed: "無法重試；請重新載入佇列並核對狀態。",
      submitting: "提交中…",
      submit: "記錄理由並重試",
    },
  },
  en: {
    attention: {
      toggle: "Needs attention",
      filter: "Attention filter",
      all: "All issues",
      reasons: {
        photo: "No publishable photo",
        framing: "Check photo framing",
        profile: "Missing Chinese description",
        publish: "Awaiting publish review",
      },
      actions: {
        photo: "Add photo",
        framing: "Review photo",
        profile: "Add description",
        publish: "Review draft",
      },
      empty: "No animals match this attention filter.",
      back: "Back to animals",
      readiness: "Publish readiness",
      photoReady: "Publishable photo available",
      profileReady: "Chinese description present",
      saved: "Draft saved",
      saveFirst: "Save the draft before previewing.",
      previewReady: "Current version previewed",
      previewNeeded: "Preview the current version before publishing.",
      reviewRequired: "This version needs editorial review.",
      reviewAction: "Open editorial review",
    },
    search: "Search name or reference number",
    activeFilters: {
      search: "Search",
      status: "Status",
      missingPhoto: "Missing photo",
      combined: "Combined cats and dogs",
      attention: "Attention item",
      archived: "Including archived",
    },
    reference: "Reference",
    profileTasks: "Profile & tasks",
    moreActions: "More actions",
    archived: "Include archived records",
    allStatuses: "All statuses",
    clearFilters: "Clear filters",
    empty: "No animal records in this category yet.",
    noResults: "No animals match these filters.",
    previous: "Previous",
    next: "Next",
    pagination: "Animal list pagination",
    summary: (total: number, page: number, pageCount: number) =>
      `${pluralCount(total, "record")} · Page ${page} of ${pageCount}`,
    archiveFailed: "Could not archive the animal. Try again.",
    unarchiveFailed: "Could not unarchive the animal. Try again.",
    archive: "Archive",
    unarchive: "Unarchive",
    archiveHint:
      "Archived animals are hidden from the public website and the default list, but all adoption, sponsorship and internal records are kept.",
    publicationHeader: "Publication status",
    publication: {
      draft: "Draft",
      published: "Published",
      unpublished: "Unpublished",
    },
    needsSpecies: (count: number) =>
      `Legacy "Sponsor" type to check: ${pluralCount(count, "record")}. A person needs to confirm each one as a cat or a dog. Changing the type does not affect the adoption or sponsorship listing.`,
    mediaRepair: {
      heading: "Website photo repairs",
      loading: "Loading photo status…",
      loadFailed: "Could not load photo repair status.",
      retryLoad: "Retry",
      summary: (pending: number, claimed: number, failed: number) =>
        [
          failed && `${pluralCount(failed, "photo")} ${failed === 1 ? "needs" : "need"} review`,
          pending && `${pluralCount(pending, "photo")} awaiting automatic repair`,
          claimed && `${pluralCount(claimed, "photo")} under repair`,
        ]
          .filter(Boolean)
          .join(" · ") || "No photos need repair.",
      oldest: (seconds: number) => `Oldest item waiting ${waitDuration(seconds, "en")}`,
      details: "View repair records",
      kind: { animal: "Animal photo", content: "Content photo" },
      status: {
        pending: "Awaiting automatic repair",
        claimed: "Under repair",
        failed: "Needs review",
      },
      record: (id: string) => `Record ID ${id}`,
      attempts: (count: number) => pluralCount(count, "attempt"),
      errorCode: (code: string) => `Error code ${code}`,
      created: (value: string) => `Added ${formatAdminDateTime(value, "en")}`,
      nextRetry: (value: string) =>
        `Eligible for processing from ${formatAdminDateTime(value, "en")}`,
      review: "Review and retry",
      reasonLabel: "Reason for retrying (what you fixed)",
      confirmFixed: "I have checked and fixed the cause of the failure",
      retryFailed: "Could not retry. Reload the queue and check the status.",
      submitting: "Submitting...",
      submit: "Record reason and retry",
    },
  },
});
