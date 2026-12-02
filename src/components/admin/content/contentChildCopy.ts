import { defineAdminCopy } from "../i18n/copy";

/**
 * Copy for the in-place child editors (UX round 2, #8 story updates and #9 photos). The type,
 * visibility, update-kind and date names are shared in `contentCommonCopy`; this module only adds
 * the edit controls, field labels and failure sentences.
 */
export const contentChildCopy = defineAdminCopy({
  zh: {
    edit: "編輯",
    save: "儲存",
    saving: "儲存中",
    cancel: "取消",
    discard: "捨棄變更",
    discardConfirm: "確定要捨棄未儲存的變更？",
    invalidTime: "請填寫有效的發生時間。",
    loadBody: "載入正文",
    loadingBody: "正在載入正文…",
    bodyFailed: "無法載入正文，請重試。",
    update: {
      heading: "編輯故事更新",
      title: "標題",
      kind: "類型",
      occurredAt: "發生時間",
      visibility: "可見度",
      body: "正文",
    },
    media: {
      heading: "編輯相片資料",
      altText: "替代文字",
      caption: "相片說明",
      cover: "設為封面",
      removeCover: "取消封面",
      coverInternal: "內部更新的相片不能設為封面。",
      coverBadge: "封面",
    },
    failed: {
      conflict: "同事已同時更新這項內容，請重新載入後再試。",
      not_found: "找不到這項紀錄，可能已被移除。請重新載入。",
      invalid: "未能儲存，請檢查輸入。",
      media_cover_internal: "內部更新的相片不能設為封面。請先為其他相片設封面或取消封面。",
      generic: "未能儲存，請重試。",
    },
  },
  en: {
    edit: "Edit",
    save: "Save",
    saving: "Saving",
    cancel: "Cancel",
    discard: "Discard changes",
    discardConfirm: "Discard the unsaved changes?",
    invalidTime: "Enter a valid date and time.",
    loadBody: "Load the text",
    loadingBody: "Loading the text…",
    bodyFailed: "Could not load the text. Try again.",
    update: {
      heading: "Edit this story update",
      title: "Title",
      kind: "Type",
      occurredAt: "Happened at",
      visibility: "Visibility",
      body: "Details",
    },
    media: {
      heading: "Edit this photo",
      altText: "Alt text",
      caption: "Caption",
      cover: "Set as cover",
      removeCover: "Remove cover",
      coverInternal: "A photo on an internal update can’t be the cover.",
      coverBadge: "Cover",
    },
    failed: {
      conflict: "A colleague saved this content meanwhile. Reload the page and try again.",
      not_found: "This record could not be found. Reload the page and check the item.",
      invalid: "Could not save. Check the values and try again.",
      media_cover_internal:
        "A photo on an internal update can’t be the cover. Choose another cover first or remove the cover.",
      generic: "Could not save. Try again.",
    },
  },
});
