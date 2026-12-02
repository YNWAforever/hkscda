import { defineAdminCopy } from "../i18n/copy";
import { formatAdminDate, formatAdminDateOrNull } from "../i18n/format";

/** Copy for the team and governance screen. The names and positions staff type are data. */
export const governanceCopy = defineAdminCopy({
  zh: {
    title: "團隊與管治",
    add: "新增成員",
    loading: "載入中…",
    loadFailed: "無法載入團隊名單",
    table: {
      name: "姓名",
      position: "職銜",
      sortOrder: "排序",
      effectiveDate: "生效日期",
      status: "狀態",
      inOffice: "在任",
      steppedDown: "已卸任",
      edit: "編輯",
      stepDown: "卸任",
      /** The effective date, a stored `YYYY-MM-DD` calendar day; text that is not a day as stored. */
      date: (value: string) => formatAdminDateOrNull(value, "zh") ?? String(value),
    },
    stepDownFailed: "卸任操作失敗，請再試一次。",
    stepDownConsequence: "",
    unsaved: {
      title: "尚有未儲存的成員修改",
      consequence: "未儲存的姓名、職銜、排序或生效日期會在你離開前失去。",
      replaceConsequence: "切換到另一位成員或新增成員，會清走目前未儲存的修改。",
      keep: "留低繼續編輯",
      discard: "捨棄並繼續",
    },
    form: {
      name: "姓名",
      position: "職銜",
      sortOrder: "排序",
      effectiveDate: "生效日期",
      saveFailed: "儲存失敗，請檢查資料後再試一次。",
      revisionConflict: "另一位管理員已修改此成員資料。請重新載入最新版本，再套用你的修改。",
      reloadLatest: "重新載入最新版本",
      save: "儲存",
      cancel: "取消",
    },
  },
  en: {
    title: "Team and governance",
    add: "Add member",
    loading: "Loading…",
    loadFailed: "Could not load the team list",
    table: {
      name: "Name",
      position: "Position",
      sortOrder: "Sort order",
      effectiveDate: "Effective date",
      status: "Status",
      inOffice: "In office",
      steppedDown: "Stepped down",
      edit: "Edit",
      stepDown: "Mark as stepped down",
      date: (value: string) => formatAdminDate(value, "en"),
    },
    stepDownFailed: "Could not mark the member as stepped down. Try again.",
    stepDownConsequence:
      "Marking a member as stepped down removes them from the public team list. The record stays on this screen as stepped down.",
    unsaved: {
      title: "Unsaved member changes",
      consequence:
        "Unsaved name, position, sort order or effective date will be lost if you leave.",
      replaceConsequence:
        "Opening another member or a new member form discards the changes you have not saved.",
      keep: "Keep editing",
      discard: "Discard and continue",
    },
    form: {
      name: "Name",
      position: "Position",
      sortOrder: "Sort order",
      effectiveDate: "Effective date",
      saveFailed: "Could not save. Check the details and try again.",
      revisionConflict:
        "Another admin changed this member. Reload the latest version, then apply your edits again.",
      reloadLatest: "Reload latest version",
      save: "Save",
      cancel: "Cancel",
    },
  },
});
