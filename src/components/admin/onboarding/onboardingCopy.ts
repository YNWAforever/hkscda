import type { AdminRole } from "../../../lib/admin/access";
import type { OnboardingStepId } from "../../../lib/admin/onboarding";
import { defineAdminCopy } from "../i18n/copy";

export type OnboardingCopy = {
  heading: (roleLabel: string) => string;
  roles: Record<AdminRole, string>;
  descriptions: Record<AdminRole, string>;
  steps: Record<OnboardingStepId, { label: string; guidance: string }>;
  progress: (done: number, total: number) => string;
  nextStepLabel: string;
  openStep: string;
  tryQuickNav: string;
  showAllSteps: string;
  dismiss: string;
  dismissing: string;
  completedStep: string;
  actionFailed: string;
  allDoneTitle: string;
  allDoneDetail: string;
  recovery: {
    heading: string;
    description: string;
    progress: (done: number, total: number) => string;
    notStarted: string;
    open: string;
    opening: string;
    failed: string;
  };
};

export const onboardingCopy = defineAdminCopy<OnboardingCopy>({
  zh: {
    heading: (roleLabel) => `${roleLabel}開始指南`,
    roles: {
      staff: "職員",
      treasurer: "司庫",
      admin: "管理員",
    },
    descriptions: {
      staff: "先熟悉日常隊列與工具，再按需要處理其他工作。",
      treasurer: "先熟悉收款、助養與支持者工作，再查看其他例外。",
      admin: "先掌握最常用的管理工作、權限與設定，再按需要處理其他工作。",
    },
    steps: {
      quick_nav: {
        label: "試用快速前往",
        guidance: "在任意後台頁面按 Ctrl / ⌘ K，或使用側欄的快速前往按鈕。",
      },
      setup_health: {
        label: "查看設定與檢查",
        guidance: "開啟設定與檢查，了解哪些項目需要注意。",
      },
      payment_methods: {
        label: "查看付款方式",
        guidance: "確認公開捐款頁顯示的付款方式。",
      },
      access_roles: {
        label: "了解團隊權限",
        guidance: "比較各角色可開啟的頁面，並查看目前的團隊帳戶。",
      },
      adoption_queue: {
        label: "處理未分派個案",
        guidance: "開啟未分派的領養個案，按階段跟進。",
      },
      followup_tasks: {
        label: "查看逾期待跟進",
        guidance: "開啟逾期的協調員工作，更新聯絡或狀態。",
      },
      volunteer_overview: {
        label: "查看義工總覽",
        guidance: "從義工營運總覽查看今日工作、報名與場次。",
      },
      content_review: {
        label: "查看到期內容",
        guidance: "開啟內容審閱佇列，決定更新、重新排程或封存。",
      },
      payment_exceptions: {
        label: "處理收款例外",
        guidance: "先處理待對帳及未匹配的付款。",
      },
      sponsorship_proofs: {
        label: "核實助養憑證",
        guidance: "查看待核實的助養付款憑證。",
      },
      supporter_records: {
        label: "查看支持者紀錄",
        guidance: "開啟支持者名單，搜尋需要跟進的紀錄。",
      },
    },
    progress: (done, total) => `已完成 ${done} / ${total} 步`,
    nextStepLabel: "下一步",
    openStep: "開啟",
    tryQuickNav: "開啟快速前往",
    showAllSteps: "查看全部步驟",
    dismiss: "關閉指南",
    dismissing: "正在關閉…",
    completedStep: "已完成",
    actionFailed: "未能更新指南進度，請再試一次。",
    allDoneTitle: "已完成主要工作區",
    allDoneDetail: "你已開啟這個角色的主要工作區。可關閉指南，或從設定及頁面說明再次開啟。",
    recovery: {
      heading: "開始使用指南",
      description: "按你的角色完成幾個主要工作區。你也可以在待辦總覽重新開啟指南。",
      progress: (done, total) => `已完成 ${done} / ${total} 步`,
      notStarted: "尚未開始",
      open: "在待辦總覽開啟",
      opening: "正在開啟…",
      failed: "未能開啟指南，請再試一次。",
    },
  },
  en: {
    heading: (roleLabel) => `${roleLabel} Start Here`,
    roles: {
      staff: "Staff",
      treasurer: "Treasurer",
      admin: "Admin",
    },
    descriptions: {
      staff: "Start with the daily queues and tools, then move to other work as needed.",
      treasurer:
        "Start with payments, sponsorship and supporter records, then review other exceptions.",
      admin:
        "Learn the most-used management areas, access and settings first, then handle other work as needed.",
    },
    steps: {
      quick_nav: {
        label: "Try Quick jump",
        guidance: "Press Ctrl / ⌘ K on any admin page, or use Quick jump in the sidebar.",
      },
      setup_health: {
        label: "Review setup and checks",
        guidance: "Open Setup and checks to see what needs attention.",
      },
      payment_methods: {
        label: "Review payment methods",
        guidance: "Check the payment methods shown on the public donation page.",
      },
      access_roles: {
        label: "Compare team access",
        guidance: "Compare what each role can open and review current team accounts.",
      },
      adoption_queue: {
        label: "Work unassigned cases",
        guidance: "Open unassigned adoption cases and follow each stage.",
      },
      followup_tasks: {
        label: "Check overdue follow-ups",
        guidance: "Open overdue coordinator tasks and update contact or status.",
      },
      volunteer_overview: {
        label: "Review volunteers",
        guidance: "See today's volunteer work, registrations and sessions.",
      },
      content_review: {
        label: "Review expired content",
        guidance: "Open the content review queue to update, reschedule or archive.",
      },
      payment_exceptions: {
        label: "Review payment exceptions",
        guidance: "Start with payments awaiting reconciliation and unmatched transfers.",
      },
      sponsorship_proofs: {
        label: "Verify sponsorship proofs",
        guidance: "Review sponsorship payment proofs awaiting verification.",
      },
      supporter_records: {
        label: "Review supporter records",
        guidance: "Open supporter records and find the profile you need.",
      },
    },
    progress: (done, total) => `${done} of ${total} steps done`,
    nextStepLabel: "Next step",
    openStep: "Open",
    tryQuickNav: "Open Quick jump",
    showAllSteps: "Show all steps",
    dismiss: "Dismiss guide",
    dismissing: "Dismissing…",
    completedStep: "Completed",
    actionFailed: "Could not update guide progress. Try again.",
    allDoneTitle: "Key areas visited",
    allDoneDetail:
      "You have opened the main workspaces for your role. Dismiss the guide, or reopen it from Setup or Page Help.",
    recovery: {
      heading: "Start Here guide",
      description:
        "Open a few key workspaces for your role. You can also reopen the guide from Today.",
      progress: (done, total) => `${done} of ${total} steps done`,
      notStarted: "Not started yet",
      open: "Open on Today",
      opening: "Opening…",
      failed: "Could not open the guide. Try again.",
    },
  },
});
