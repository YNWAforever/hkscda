import { defineAdminCopy } from "./i18n/copy";

export const pinnedViewsCopy = defineAdminCopy({
  zh: {
    heading: "已釘選檢視",
    hint: "快速開啟你儲存的篩選檢視。",
    screens: {
      content: "宣傳內容篩選",
      payments: "收款紀錄篩選",
      "animals-cat": "貓貓清單篩選",
      "animals-dog": "狗狗清單篩選",
      "animals-sponsor": "助養動物清單篩選",
      "volunteer-tasks": "義工待辦篩選",
      "adoption-cases": "領養個案篩選",
    },
    unpin: (screen: string) => `取消釘選：${screen}`,
  },
  en: {
    heading: "Pinned views",
    hint: "Open a saved filtered view quickly.",
    screens: {
      content: "Content filters",
      payments: "Payment record filters",
      "animals-cat": "Cat list filters",
      "animals-dog": "Dog list filters",
      "animals-sponsor": "Sponsored animal filters",
      "volunteer-tasks": "Volunteer task filters",
      "adoption-cases": "Adoption case filters",
    },
    unpin: (screen: string) => `Unpin: ${screen}`,
  },
});
