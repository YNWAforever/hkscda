import { defineAdminCopy } from "./i18n/copy";

export const filterChipsCopy = defineAdminCopy({
  zh: {
    groupLabel: "已套用的篩選",
    clearAll: "清除全部篩選",
    remove: (label: string) => `移除篩選：${label}`,
    fieldValue: (label: string, value: string) => `${label}：${value}`,
  },
  en: {
    groupLabel: "Active filters",
    clearAll: "Clear all filters",
    remove: (label: string) => `Remove filter: ${label}`,
    fieldValue: (label: string, value: string) => `${label}: ${value}`,
  },
});
