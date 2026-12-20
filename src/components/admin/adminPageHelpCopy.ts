import { defineAdminCopy } from "./i18n/copy";
import type { AdminPageHelpKey } from "./adminPageHelpKey";

type AdminPageHelpEntry = {
  purpose: string;
  primaryAction: string;
  sideEffect: string;
};

type AdminPageHelpCopy = {
  trigger: string;
  panelTitle: string;
  purposeLabel: string;
  primaryLabel: string;
  effectLabel: string;
  startHereLabel: string;
  startHereOpening: string;
  startHereFailed: string;
  entries: Record<AdminPageHelpKey, AdminPageHelpEntry>;
};

export const adminPageHelpCopy = defineAdminCopy<AdminPageHelpCopy>({
  zh: {
    trigger: "頁面說明",
    panelTitle: "如何使用此頁",
    purposeLabel: "用途",
    primaryLabel: "主要操作",
    effectLabel: "影響",
    startHereLabel: "在待辦總覽開啟開始指南",
    startHereOpening: "正在開啟開始指南…",
    startHereFailed: "未能開啟開始指南，請再試一次。",
    entries: {
      tasks: {
        purpose: "查看目前角色可處理的待辦、等待項目及最近完成的活動。",
        primaryAction: "先處理標示為優先的工作，再開啟相關佇列採取行動。",
        sideEffect: "此頁只供查看；實際更改會在開啟的工作區進行。",
      },
      operations: {
        purpose: "查看最近批量操作的結果及受影響項目。",
        primaryAction: "開啟操作以查看詳情、重試待處理項目，或復原支援的操作。",
        sideEffect: "重試或復原會更改受影響紀錄；如紀錄已有較新變更，復原會停止。",
      },
      animals: {
        purpose: "管理貓狗及助養動物的領養資料、狀態與公開相片。",
        primaryAction: "找出下一隻需要處理的動物，再編輯資料或相片。",
        sideEffect: "發布後會更新公開網站；封存會從公開頁面隱藏動物，但保留相關紀錄。",
      },
      adoptions: {
        purpose: "審閱申請、分派跟進人，並推動每個領養個案完成。",
        primaryAction: "開啟下一個需要跟進的個案，使用引導流程處理目前階段。",
        sideEffect: "分派及狀態變更會留下審核紀錄；完成個案可能影響相關動物及領養人。",
      },
      volunteers: {
        purpose: "審批義工報名、管理活動場次，以及記錄出席結果。",
        primaryAction: "先處理待審核報名或今日名單，再按需要開啟指定場次。",
        sideEffect: "發布場次會開放報名；出席紀錄會影響服務紀錄，政策變更會影響日後報名規則。",
      },
      payments: {
        purpose: "核對捐款、手動付款、助養憑證及收條。",
        primaryAction: "從例外佇列開始，核對憑證與銀行資料後才確認。",
        sideEffect: "確認付款或發出／作廢收條會更改財務及審核紀錄；失敗通知會保留待跟進。",
      },
      supporters: {
        purpose: "管理支持者資料、聯絡方式、同意狀態及活動紀錄。",
        primaryAction: "搜尋支持者，只更新目前工作需要更改的資料。",
        sideEffect: "聯絡及同意狀態變更會影響通訊，並可能記錄於審核紀錄。",
      },
      content: {
        purpose: "管理公開頁面、文件、媒體及已排定內容。",
        primaryAction: "使用頁面或文件庫尋找內容，儲存草稿後再發布。",
        sideEffect: "儲存只保留草稿；發布或排程會令變更公開，封存內容會從公開網站移除。",
      },
      setup: {
        purpose: "查看唯讀健康檢查，並開啟正確的設定頁面。",
        primaryAction: "先查看需要注意的項目，再使用連結前往相關佇列或設定。",
        sideEffect: "此頁不會更改任何設定或紀錄；實際更改只會在你開啟的目標頁面進行。",
      },
      access: {
        purpose: "管理管理員帳戶、角色及邀請。",
        primaryAction: "邀請或更改權限前，先核對帳戶身份及所需角色。",
        sideEffect: "角色及帳戶狀態變更會即時影響受保護的後台頁面及操作。",
      },
    },
  },
  en: {
    trigger: "How this page works",
    panelTitle: "How to use this page",
    purposeLabel: "Purpose",
    primaryLabel: "Main action",
    effectLabel: "Effect",
    startHereLabel: "Open Start Here on Today",
    startHereOpening: "Opening Start Here…",
    startHereFailed: "Could not open Start Here. Try again.",
    entries: {
      tasks: {
        purpose: "See the work, waiting items and recent completions available to your role.",
        primaryAction: "Start with priority work, then open the related queue to act on it.",
        sideEffect: "This page is an overview; changes happen inside the linked workspace.",
      },
      operations: {
        purpose: "Review recent bulk actions and their per-item outcomes.",
        primaryAction:
          "Open an operation to view details, retry pending items or undo a supported action.",
        sideEffect:
          "Retry or undo changes affected records; undo stops if a record has newer changes.",
      },
      animals: {
        purpose:
          "Maintain adoption details, status and public photos for cats, dogs and sponsorship animals.",
        primaryAction: "Find the next animal needing attention, then edit its details or photo.",
        sideEffect:
          "Publishing updates the public website. Archiving hides the animal without deleting linked records.",
      },
      adoptions: {
        purpose: "Review applications, assign follow-up owners and keep each adoption case moving.",
        primaryAction: "Open the next case and use the guided workflow for its current stage.",
        sideEffect:
          "Assignments and status changes are audited. Closing a case can affect linked animals and adopters.",
      },
      volunteers: {
        purpose: "Review volunteer registrations, manage sessions and record attendance.",
        primaryAction:
          "Start with pending reviews or today's roster, then open a specific session when needed.",
        sideEffect:
          "Publishing a shift opens booking, attendance changes service records, and policy changes affect future booking rules.",
      },
      payments: {
        purpose: "Reconcile donations, manual payments, sponsorship proofs and receipts.",
        primaryAction:
          "Work from the exceptions queue and confirm only after matching the evidence.",
        sideEffect:
          "Confirming payments or issuing and voiding receipts changes financial and audit records; failed deliveries stay visible for follow-up.",
      },
      supporters: {
        purpose: "Maintain supporter profiles, contact details, consent and activity history.",
        primaryAction:
          "Search for the supporter, then update only the details needed for the current task.",
        sideEffect:
          "Contact and consent changes affect communications and may be recorded in audit history.",
      },
      content: {
        purpose: "Manage public pages, documents, media and scheduled content.",
        primaryAction: "Use Pages or Library to find content, save a draft, then publish.",
        sideEffect:
          "Saving keeps a draft. Publishing or scheduling makes the change public, and archiving removes it from the live site.",
      },
      setup: {
        purpose: "See read-only health checks and open the right settings page.",
        primaryAction:
          "Review anything needing attention, then follow its link to the relevant queue or setting.",
        sideEffect:
          "This page never changes settings or records; changes happen only on the destination page you open.",
      },
      access: {
        purpose: "Manage admin accounts, roles and invitations.",
        primaryAction: "Check the account and required role before inviting or changing access.",
        sideEffect:
          "Role and status changes take effect immediately for protected admin pages and actions.",
      },
    },
  },
});
