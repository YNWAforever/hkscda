import type { CatchUpGroupId } from "../../../lib/admin/catchUp";
import { defineAdminCopy } from "../i18n/copy";
import { formatAdminNumber, pluralCount } from "../i18n/format";

export type CatchUpCopy = {
  title: string;
  lastCaughtUp: (date: string) => string;
  firstVisit: string;
  caughtUp: string;
  incomplete: string;
  loading: string;
  unavailable: string;
  retry: string;
  mark: string;
  marking: string;
  markFailed: string;
  groupUnavailable: string;
  open: string;
  openLabel: (label: string) => string;
  groups: Record<CatchUpGroupId, { label: string; summary: (count: number) => string }>;
};

export const catchUpCopy = defineAdminCopy<CatchUpCopy>({
  zh: {
    title: "自上次查看以來",
    lastCaughtUp: (date) => `上次標記：${date}`,
    firstVisit: "尚未有查看基準。標記目前位置後，之後只會顯示新變更；目前待辦仍列於下方。",
    caughtUp: "已追上所有新變更。",
    incomplete: "部分摘要暫時無法讀取；請重試後再標記為已查看。",
    loading: "正在整理自上次查看以來的變更…",
    unavailable: "暫時未能讀取變更摘要。",
    retry: "重試",
    mark: "標記為已查看",
    marking: "正在標記…",
    markFailed: "未能標記為已查看，請重試。",
    groupUnavailable: "無法檢查",
    open: "開啟",
    openLabel: (label) => `開啟：${label}`,
    groups: {
      assigned_cases: {
        label: "你負責的領養個案",
        summary: (count) => `${formatAdminNumber(count, "zh")} 個個案有新變更`,
      },
      followups_overdue: {
        label: "新逾期的跟進工作",
        summary: (count) => `${formatAdminNumber(count, "zh")} 項跟進工作新逾期`,
      },
      payments_waiting: {
        label: "新待對帳付款",
        summary: (count) => `${formatAdminNumber(count, "zh")} 筆付款新進入待對帳`,
      },
      proofs_waiting: {
        label: "新助養付款憑證",
        summary: (count) => `${formatAdminNumber(count, "zh")} 份憑證新進入待核實`,
      },
      content_expired: {
        label: "新到期內容",
        summary: (count) => `${formatAdminNumber(count, "zh")} 項內容剛到期`,
      },
      volunteer_registrations: {
        label: "新義工報名",
        summary: (count) => `${formatAdminNumber(count, "zh")} 份報名新進入待審批`,
      },
      worked_by_you: {
        label: "你完成的操作",
        summary: (count) => `完成 ${formatAdminNumber(count, "zh")} 項操作紀錄`,
      },
      setup_health_changes: {
        label: "設定健康檢查有變更",
        summary: (count) => `${formatAdminNumber(count, "zh")} 項設定檢查狀態有變更`,
      },
    },
  },
  en: {
    title: "Since your last visit",
    lastCaughtUp: (date) => `Last marked caught up: ${date}`,
    firstVisit:
      "No catch-up baseline yet. Mark your current position to show only new changes next time; current priorities remain below.",
    caughtUp: "You're caught up on new changes.",
    incomplete: "Some summary sections could not be read. Retry before marking this as caught up.",
    loading: "Loading changes since your last visit…",
    unavailable: "Could not load the catch-up summary.",
    retry: "Retry",
    mark: "Mark caught up",
    marking: "Marking…",
    markFailed: "Could not mark this as caught up. Try again.",
    groupUnavailable: "Could not check",
    open: "Open",
    openLabel: (label) => `Open ${label}`,
    groups: {
      assigned_cases: {
        label: "Your assigned adoption cases",
        summary: (count) => `${pluralCount(count, "assigned case")} changed`,
      },
      followups_overdue: {
        label: "Newly overdue follow-ups",
        summary: (count) => `${pluralCount(count, "follow-up")} became overdue`,
      },
      payments_waiting: {
        label: "New payments to reconcile",
        summary: (count) => `${pluralCount(count, "payment")} newly need review`,
      },
      proofs_waiting: {
        label: "New sponsorship proofs",
        summary: (count) => `${pluralCount(count, "proof")} newly need review`,
      },
      content_expired: {
        label: "Newly expired content",
        summary: (count) => `${pluralCount(count, "content item")} expired`,
      },
      volunteer_registrations: {
        label: "New volunteer signups",
        summary: (count) => `${pluralCount(count, "volunteer signup")} newly need review`,
      },
      worked_by_you: {
        label: "Your completed actions",
        summary: (count) => `${pluralCount(count, "recorded action")} completed`,
      },
      setup_health_changes: {
        label: "Setup Health checks changed",
        summary: (count) => `${pluralCount(count, "setup check")} changed state`,
      },
    },
  },
});
