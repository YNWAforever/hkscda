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
    previewFirst: "請先按「預覽」檢查已儲存版本，才可發布。",
    confirm: {
      title: "發布此版本？",
      consequence: (source: string, note: string) =>
        `發布後，此版本會即時顯示在公開網站。來源：${source}${note ? `（${note}）` : ""}。`,
      action: "確認發布",
      /** Chinese sentences sit together; English ones are separated by a space. */
      sentenceGap: "",
    },
    dirty: "有未儲存的修改。請先儲存，再發布。",
    published: "已發布，公開頁面已更新。",
    unlisted: "按目前的刊登範圍及狀態，此動物不會出現在領養或助養頁面。",
    publishedUnlisted: "此版本已發布。領養及助養頁面均不會列出此動物。",
    viewPublic: "查看公開頁面",
    alreadyPublished: "此版本已在公開頁面，無需再次發布。",
    failed: "未能發布，請再試一次。",
    stale: "資料已在其他位置更新。已保留來源及說明，請核對最新草稿後再發布。",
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
    previewFirst: "Preview the saved version before publishing.",
    confirm: {
      title: "Publish this version?",
      consequence: (source: string, note: string) =>
        `Once published, this version appears on the public website straight away. Source: ${source}${note ? ` (${note})` : ""}.`,
      action: "Publish",
      sentenceGap: " ",
    },
    dirty: "There are unsaved changes. Save first, then publish.",
    published: "Published. The public page is updated.",
    unlisted:
      "With the current status and listing settings, this animal will stay off both the adoption and sponsorship pages.",
    publishedUnlisted:
      "Version published. This animal is excluded from both the adoption and sponsorship pages.",
    viewPublic: "View the public page",
    alreadyPublished: "This version is already public.",
    failed: "Could not publish. Try again.",
    stale:
      "Another editor updated this draft. Your source and note are kept. Check the latest draft before publishing.",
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
