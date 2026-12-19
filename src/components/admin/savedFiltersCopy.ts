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
    pinView: "釘選此檢視",
    unpinView: "取消釘選此檢視",
    viewPinned: "已釘選至待辦總覽及快速前往。",
    viewUnpinned: "已取消釘選。",
    pinStorageError: "未能儲存釘選檢視。",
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
    pinView: "Pin this view",
    unpinView: "Unpin this view",
    viewPinned: "Pinned to your task overview and quick jump.",
    viewUnpinned: "Pinned view removed.",
    pinStorageError: "Could not save the pinned view.",
  },
});
