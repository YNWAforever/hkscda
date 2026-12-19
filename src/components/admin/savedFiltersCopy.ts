import { defineAdminCopy } from "./i18n/copy";

export const savedFiltersCopy = defineAdminCopy({
  zh: {
    groupLabel: "已儲存篩選",
    saveFilters: "儲存篩選",
    restoreFilters: "套用已儲存篩選",
    clearSaved: "清除已儲存篩選",
    filtersSaved: "已儲存目前的篩選。",
    filtersRestored: "已套用儲存的篩選。",
    filtersCleared: "已清除儲存的篩選。",
    storageError: "未能存取瀏覽器儲存空間。",
  },
  en: {
    groupLabel: "Saved filters",
    saveFilters: "Save filters",
    restoreFilters: "Use saved filters",
    clearSaved: "Clear saved filters",
    filtersSaved: "Current filters saved.",
    filtersRestored: "Saved filters applied.",
    filtersCleared: "Saved filters cleared.",
    storageError: "Browser storage is unavailable.",
  },
});
