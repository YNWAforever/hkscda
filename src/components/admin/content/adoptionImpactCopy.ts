import { defineAdminCopy } from "../i18n/copy";

/**
 * Copy for the association-provided monthly adoption figures. The public report marks
 * these months with an asterisk; the editor keeps the system count visible beside each
 * input so staff can see which baseline their figure replaces.
 */
export const adoptionImpactCopy = defineAdminCopy({
  zh: {
    eyebrow: "領養",
    title: "歷年領養數字",
    intro: "為最近 12 個月補上協會提供的領養宗數。留空時，公開頁會顯示本站系統記錄。",
    footnote: "公開頁會以「＊」標示協會提供的月份；總數仍只計本站系統記錄。",
    loading: "載入領養數字中…",
    columns: {
      month: "月份",
      manual: "協會提供",
      actions: "操作",
    },
    monthLabel: (month: string) => `${month}的協會提供宗數`,
    systemCount: (count: number) => `系統記錄 ${count} 宗`,
    manualPlaceholder: "留空＝用系統記錄",
    save: "儲存",
    saving: "儲存中…",
    saved: (month: string) => `已儲存${month}的數字。`,
    clear: "清除",
    clearTitle: "清除協會提供數字？",
    clearConsequence: (month: string) => `清除後，${month}會改為顯示本站系統記錄。`,
    clearConfirm: "清除數字",
    cancel: "取消",
    invalid: "請輸入 0 至 100000 的整數。",
    conflict: "這個月份的數字已由其他人更新。請重新載入後再試。",
    reload: "重新載入",
    window: "只可以編輯最近 12 個月。",
    forbidden: "你沒有修改領養數字的權限。",
    error: "未能處理這個月份，請再試一次。",
  },
  en: {
    eyebrow: "Adoption",
    title: "Historical adoption figures",
    intro:
      "Add the association's adoption figures for the latest 12 months. Leave a month blank to show this site's system record.",
    footnote:
      "The public report marks association-provided months with an asterisk; the total still counts only this site's system records.",
    loading: "Loading adoption figures…",
    columns: {
      month: "Month",
      manual: "Association figure",
      actions: "Actions",
    },
    monthLabel: (month: string) => `Association figure for ${month}`,
    systemCount: (count: number) => `System record: ${count}`,
    manualPlaceholder: "Blank uses the system record",
    save: "Save",
    saving: "Saving…",
    saved: (month: string) => `Saved the figure for ${month}.`,
    clear: "Clear",
    clearTitle: "Clear the association-provided figure?",
    clearConsequence: (month: string) =>
      `After clearing, ${month} will show this site's system record again.`,
    clearConfirm: "Clear figure",
    cancel: "Cancel",
    invalid: "Enter a whole number from 0 to 100000.",
    conflict: "Someone else updated this month. Reload and try again.",
    reload: "Reload",
    window: "Only the latest 12 months can be edited.",
    forbidden: "You do not have permission to change adoption figures.",
    error: "Could not process this month. Try again.",
  },
});
