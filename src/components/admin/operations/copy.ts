import { defineAdminCopy } from "../i18n/copy";
import { formatAdminDateTime, formatAdminDateTimeOrNull } from "../i18n/format";

/**
 * Copy for the task overview page. The text of each card (its label and guidance) is not
 * here: it is looked up by the card's key in `src/lib/operations/taskCardText.ts`, which
 * the server also reads.
 */
export const operationsCopy = defineAdminCopy({
  zh: {
    shortcuts: {
      heading: "快速操作",
      mine: "我的領養個案",
      cases: "全部領養個案",
      animal: "新增動物",
      intake: "新增領養申請",
      volunteers: "今日義工",
      content: "新增內容",
      scheduled: "已排期內容",
      transfers: "未配對銀行轉帳",
      photos: "待補相片的貓狗",
      actionCenter: "操作中心",
      empty: "顯示沒有待辦的工作區",
    },
    page: {
      title: "待辦總覽",
      description: "按你目前的職員權限顯示工作量。未能讀取的來源會顯示未知，請到工作區核對及處理。",
    },
    guidance: {
      heading: "各項待辦",
      intro:
        "依目前職員權限列出各項待辦。每項各自獨立，可按任何次序處理；請按個案情況核對資料後再處理。",
      nothingToDo: "目前沒有待辦",
      nothingToDoDetail: "你可處理的工作區暫時沒有等候處理的項目。",
      unavailable: "未能讀取",
      oldest: (oldestAt: string) =>
        `最早：${formatAdminDateTimeOrNull(oldestAt, "zh") ?? oldestAt}`,
      openWorkspace: "開啟工作區",
    },
    states: {
      checkingIdentity: "正在核對職員身份…",
      identityUnconfirmed: "未能確認有效職員身份，請重新登入。",
      loading: "正在載入待辦…",
    },
  },
  en: {
    shortcuts: {
      heading: "Quick actions",
      mine: "My adoption cases",
      cases: "All adoption cases",
      animal: "Add animal",
      intake: "New application",
      volunteers: "Volunteers today",
      content: "New content",
      scheduled: "Scheduled content",
      transfers: "Unmatched transfers",
      photos: "Cats and dogs missing photos",
      actionCenter: "Action Center",
      empty: "Show empty queues",
    },
    page: {
      title: "Task overview",
      description:
        "Shows the workload for your current access. A source that could not be read is shown as unknown: open its workspace to check and handle it.",
    },
    guidance: {
      heading: "Open tasks",
      intro:
        "Tasks for your current staff access. Each one stands alone, so handle them in any order. Check the details of each case before you act.",
      nothingToDo: "Nothing to do right now",
      nothingToDoDetail: "No workspace you can open has anything waiting.",
      unavailable: "Could not be read",
      oldest: (oldestAt: string) => `Oldest: ${formatAdminDateTime(oldestAt, "en")}`,
      openWorkspace: "Open workspace",
    },
    states: {
      checkingIdentity: "Checking your staff account…",
      identityUnconfirmed: "Could not confirm an active staff account. Sign in again.",
      loading: "Loading tasks…",
    },
  },
});
