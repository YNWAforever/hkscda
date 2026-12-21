import { defineAdminCopy } from "./i18n/copy";
import type { AdminRole } from "../../lib/admin/access";
import type { AdminPageHelpKey } from "./adminPageHelpKey";

type AdminPageHelpEntry = {
  purpose: string;
  primaryAction: string;
  sideEffect: string;
  roleOverrides?: Partial<Record<AdminRole, string>>;
};

type AdminPageHelpCopy = {
  trigger: string;
  panelTitle: string;
  purposeLabel: string;
  primaryLabel: string;
  effectLabel: string;
  roleAllowed: string;
  roleReadOnly: string;
  setupLink: string;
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
    roleAllowed: "以你的角色，可以使用此頁的主要操作。",
    roleReadOnly: "以你的角色，可以查閱此頁；主要操作保留給其他角色。",
    setupLink: "在設定與檢查查看相關項目",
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
      "animal-editor": {
        purpose: "編輯一隻動物的內部紀錄、公開資料及相片。",
        primaryAction: "先儲存草稿，預覽已儲存版本，準備好再發布。",
        sideEffect:
          "儲存只會保留內部變更。發布會更新公開目錄；暫停公開會隱藏動物，但保留所有相關紀錄。",
      },
      adoptions: {
        purpose: "審閱申請、分派跟進人，並推動每個領養個案完成。",
        primaryAction: "開啟下一個需要跟進的個案，使用引導流程處理目前階段。",
        sideEffect: "分派及狀態變更會留下審核紀錄；完成個案可能影響相關動物及領養人。",
        roleOverrides: {
          staff: "你可以開啟及處理個案；分派或改派個案負責人須由管理員進行。",
        },
      },
      "adoption-statuses": {
        purpose: "設定領養個案、配對及跟進工作使用的流程狀態。",
        primaryAction: "更改前先核對類別、排序及啟用狀態。",
        sideEffect: "狀態變更會影響現有及日後紀錄的流程選項，並會記錄審核紀錄。",
      },
      volunteers: {
        purpose: "審批義工報名、管理活動場次，以及記錄出席結果。",
        primaryAction: "先處理待審核報名或今日名單，再按需要開啟指定場次。",
        sideEffect: "發布場次會開放報名；出席紀錄會影響服務紀錄，政策變更會影響日後報名規則。",
      },
      "volunteer-policy": {
        purpose: "編輯義工場次政策草稿、生效日期及相關排班設定。",
        primaryAction: "先比較草稿與生效日期、預覽影響，再按審批流程發布版本。",
        sideEffect:
          "發布政策會影響日後排班規則。此說明面板只供查閱，不會提供開啟自動產生更次或發布場次的捷徑；兩者仍須另行決定。",
      },
      payments: {
        purpose: "核對捐款、手動付款、助養憑證及收條。",
        primaryAction: "從例外佇列開始，核對憑證與銀行資料後才確認。",
        sideEffect: "確認付款或發出／作廢收條會更改財務及審核紀錄；失敗通知會保留待跟進。",
        roleOverrides: {
          staff: "你可以查閱付款紀錄；確認或核對付款須由司庫或管理員進行。",
        },
      },
      "payment-methods": {
        purpose: "維護公開捐款頁顯示的付款方式及公開資料。",
        primaryAction: "新增或更新付款方式，並完成所需發布步驟。",
        sideEffect: "只有已發布並設定為公開的付款方式會出現在捐款頁。",
        roleOverrides: {
          staff: "你可以準備及提交付款方式草稿；發布或退回已提交的方式須由司庫或管理員進行。",
        },
      },
      "sponsorship-proofs": {
        purpose: "查看助養承諾並核實付款憑證。",
        primaryAction: "開啟承諾，核對憑證與付款資料後才批核或拒絕。",
        sideEffect:
          "批核或拒絕會更新承諾狀態、新增審核紀錄，並可能影響配對；開啟憑證不會更改紀錄。",
        roleOverrides: {
          treasurer: "你可以查閱助養及付款紀錄；批核或拒絕憑證由職員或管理員負責。",
        },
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
      "content-editor": {
        purpose: "編輯一項內容紀錄，並控制哪些內容公開。",
        primaryAction: "儲存已更改的面板；如有版本衝突先比較，再發布已儲存版本。",
        sideEffect: "儲存只保留草稿；發布會令版本公開；封存會從公開網站移除內容。",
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
    roleAllowed: "With your role, you can use the main action on this page.",
    roleReadOnly:
      "With your role, you can review this page; the main action is reserved for another role.",
    setupLink: "Open the related check in Setup and checks",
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
      "animal-editor": {
        purpose: "Edit an animal's internal record, public profile and photos.",
        primaryAction: "Save the draft, preview the saved version, then publish when it is ready.",
        sideEffect:
          "Saving keeps changes internal. Publishing updates the public catalogue; unpublishing hides the animal without deleting linked records.",
      },
      adoptions: {
        purpose: "Review applications, assign follow-up owners and keep each adoption case moving.",
        primaryAction: "Open the next case and use the guided workflow for its current stage.",
        sideEffect:
          "Assignments and status changes are audited. Closing a case can affect linked animals and adopters.",
        roleOverrides: {
          staff:
            "You can open and work cases; assigning or reassigning a case owner needs an administrator.",
        },
      },
      "adoption-statuses": {
        purpose: "Configure statuses used by adoption cases, matches and follow-up work.",
        primaryAction: "Check the category, order and active state before editing a status.",
        sideEffect:
          "Status changes affect workflow choices on existing and future records and are audited.",
      },
      volunteers: {
        purpose: "Review volunteer registrations, manage sessions and record attendance.",
        primaryAction:
          "Start with pending reviews or today's roster, then open a specific session when needed.",
        sideEffect:
          "Publishing a shift opens booking, attendance changes service records, and policy changes affect future booking rules.",
      },
      "volunteer-policy": {
        purpose:
          "Edit volunteer session policy drafts, effective dates and related scheduling settings.",
        primaryAction:
          "Compare the draft and effective dates, preview impact, then publish the approved version.",
        sideEffect:
          "Publishing changes future scheduling rules. This help panel is read-only and offers no shortcut to turn on automatic generation or publish shifts; both remain separate decisions.",
      },
      payments: {
        purpose: "Reconcile donations, manual payments, sponsorship proofs and receipts.",
        primaryAction:
          "Work from the exceptions queue and confirm only after matching the evidence.",
        sideEffect:
          "Confirming payments or issuing and voiding receipts changes financial and audit records; failed deliveries stay visible for follow-up.",
        roleOverrides: {
          staff:
            "You can review payment records; confirming or reconciling payments needs a treasurer or administrator.",
        },
      },
      "payment-methods": {
        purpose: "Maintain the payment methods and public details shown on the donation page.",
        primaryAction: "Add or update a payment method and complete its publication step.",
        sideEffect: "Only published, publicly visible methods appear on the donation page.",
        roleOverrides: {
          staff:
            "You can prepare and submit draft payment-method changes; publishing or returning a submitted method needs a treasurer or administrator.",
        },
      },
      "sponsorship-proofs": {
        purpose: "Review sponsorship pledges and verify payment proofs.",
        primaryAction:
          "Open a pledge, check the proof against the payment details, then approve or reject.",
        sideEffect:
          "Approving or rejecting updates the pledge status, adds an audit record and may affect matching; opening a proof changes nothing.",
        roleOverrides: {
          treasurer:
            "You can review sponsorship and payment records; approving or rejecting a proof belongs to staff or administrators.",
        },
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
      "content-editor": {
        purpose: "Edit one content record and control what is public.",
        primaryAction:
          "Save the panel you changed, compare any conflict, then publish the saved version.",
        sideEffect:
          "Saving keeps a draft; publishing makes the version public; archiving removes it from the public site.",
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
