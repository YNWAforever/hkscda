import { defineAdminCopy } from "../i18n/copy";

/**
 * Copy for the one-step publish bar shared by the animal form and the CMS editor. The source
 * labels are the evidence recorded on the review row, so they follow the glossary terms.
 */
export const publishBarCopy = defineAdminCopy({
  zh: {
    heading: "發布",
    sourceLabel: "來源",
    sources: {
      staff_on_site: "職員現場紀錄",
      medical_report: "醫療報告",
      volunteer_report: "義工／領養家庭回報",
      other: "其他來源",
    },
    noteLabel: "說明",
    notePlaceholder: "請簡述來源",
    noteRequired: "選擇其他來源時請填寫說明。",
    publish: "發布",
    publishing: "發布中…",
    preview: "預覽",
    previewed: "預覽已建立。",
    dirty: "有未儲存的修改。請先儲存，再發布。",
    published: "已發布，公開頁面已更新。",
    viewPublic: "查看公開頁面",
    alreadyPublished: "此版本已在公開頁面，無需再次發布。",
    failed: "未能發布，請再試一次。",
    stale: "資料已在其他位置更新，請重新載入後再發布。",
    mediaPending: "動物資料已發布，圖片仍在處理中；請稍後重新整理。",
    unpublishable: {
      summary: "標記為示範資料（不可發布）",
      action: "標記為示範資料",
      note: "只記錄來源審核，不會發布。",
      done: "已標記為示範資料，內容不會公開。",
      failed: "未能標記，請再試一次。",
    },
  },
  en: {
    heading: "Publish",
    sourceLabel: "Source",
    sources: {
      staff_on_site: "Staff record on site",
      medical_report: "Medical report",
      volunteer_report: "Volunteer or adopter report",
      other: "Other source",
    },
    noteLabel: "Note",
    notePlaceholder: "Briefly describe the source",
    noteRequired: "Describe the source when you choose Other.",
    publish: "Publish",
    publishing: "Publishing…",
    preview: "Preview",
    previewed: "Preview created.",
    dirty: "There are unsaved changes. Save first, then publish.",
    published: "Published. The public page is updated.",
    viewPublic: "View the public page",
    alreadyPublished: "This version is already public.",
    failed: "Could not publish. Try again.",
    stale: "The record changed elsewhere. Reload it, then publish again.",
    mediaPending: "The animal is published; the images are still being processed.",
    unpublishable: {
      summary: "Mark as demo data (cannot be published)",
      action: "Mark as demo data",
      note: "Records the source review only; nothing is published.",
      done: "Marked as demo data. It stays unpublished.",
      failed: "Could not mark it. Try again.",
    },
  },
});
