import { defineAdminCopy } from "./i18n/copy";

export const savedFiltersCopy = defineAdminCopy({
  zh: {
    groupLabel: "已儲存篩選",
    saveFilters: "儲存篩選",
    restoreFilters: "套用已儲存篩選",
    restoreDefaultView: "套用預設檢視",
    clearSaved: "清除已儲存篩選",
    filtersSaved: "已儲存目前的篩選。",
    filtersRestored: "已套用儲存的篩選。",
    defaultRestored: "已套用預設檢視。",
    filtersCleared: "已清除儲存的篩選。",
    storageError: "未能存取瀏覽器儲存空間。",
    pinView: "釘選此檢視",
    unpinView: "取消釘選此檢視",
    viewPinned: "已釘選至待辦總覽及快速前往。",
    viewUnpinned: "已取消釘選。",
    pinStorageError: "未能儲存釘選檢視（每頁最多 5 個，或瀏覽器儲存空間不可用）。",
  },
  en: {
    groupLabel: "Saved filters",
    saveFilters: "Save filters",
    restoreFilters: "Use saved filters",
    restoreDefaultView: "Use default view",
    clearSaved: "Clear saved filters",
    filtersSaved: "Current filters saved.",
    filtersRestored: "Saved filters applied.",
    defaultRestored: "Default view applied.",
    filtersCleared: "Saved filters cleared.",
    storageError: "Browser storage is unavailable.",
    pinView: "Pin this view",
    unpinView: "Unpin this view",
    viewPinned: "Pinned to your task overview and quick jump.",
    viewUnpinned: "Pinned view removed.",
    pinStorageError:
      "Could not save the pinned view. Each screen can keep up to 5, and browser storage must be available.",
  },
});
