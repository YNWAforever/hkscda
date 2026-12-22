import type { AdminRole } from "../../../lib/admin/access";
import type { DonationMethod } from "../../../lib/donations/contracts";
import type {
  SetupHealthCheckId,
  SetupHealthConfigCheckId,
  SetupHealthSectionId,
  SetupHealthState,
} from "../../../lib/admin/setupHealth";
import type { SetupHistoryActionCode, SetupHistorySource } from "../../../lib/admin/setupHistory";
import { defineAdminCopy } from "../i18n/copy";
import type { SettingsDestinationId, SettingsGroupId } from "./settingsCatalog";

export type SetupHealthCopy = {
  page: {
    title: string;
    description: string;
    readOnlyNotice: string;
    checkingIdentity: string;
    identityUnconfirmed: string;
    loading: string;
    lastChecked: string;
  };
  summary: {
    heading: string;
    attention: string;
    ok: string;
    unavailable: string;
    info: string;
  };
  states: Record<SetupHealthState, string>;
  sections: Record<SetupHealthSectionId, string>;
  checks: Record<SetupHealthConfigCheckId, { label: string; guidance: string }>;
  owners: Record<SetupHealthCheckId, string>;
  guides: Record<SetupHealthCheckId, SetupHealthGuide>;
  needsAttention: {
    heading: string;
    description: string;
    emptyTitle: string;
    emptyDetail: string;
    ownerLabel: string;
    unavailableNote: string;
    guideSummary: string;
  };
  information: { heading: string };
  healthy: { summary: (count: number) => string };
  values: {
    generationOff: string;
    generationDays: (days: number) => string;
  };
  actions: {
    open: string;
    openLabel: (label: string) => string;
    recheck: string;
    rechecking: string;
    rechecked: string;
  };
  settings: {
    heading: string;
    summaryLabel: (count: number) => string;
    description: string;
    roleScope: string;
    empty: string;
    searchLabel: string;
    searchPlaceholder: string;
    searchSummary: (count: number) => string;
    searchEmpty: string;
    groups: Record<SettingsGroupId, string>;
    descriptions: Record<SettingsDestinationId, string>;
  };
  history: {
    heading: string;
    description: string;
    loading: string;
    empty: string;
    incomplete: string;
    open: string;
    filterLabel: string;
    allSources: string;
    showAll: (count: number) => string;
    filterEmpty: string;
    actor: (email: string | null) => string;
    sources: Record<SetupHistorySource, string>;
    actions: Record<SetupHistoryActionCode, string>;
    roles: Record<AdminRole, string>;
    paymentMethods: Record<DonationMethod, string>;
    target: {
      paymentMethod: (methodLabel: string | null, reference: string) => string;
      adoptionStatus: (statusLabel: string | null, reference: string) => string;
      accessAccount: (roleLabel: string | null, reference: string) => string;
      volunteerPolicy: (reference: string) => string;
    };
  };
};

export type SetupHealthGuideOverride = {
  steps: readonly string[];
  note?: string;
  owner?: string;
};

export type SetupHealthGuide = {
  steps: readonly string[];
  note?: string;
  owner?: string;
  byRole?: Partial<Record<AdminRole, SetupHealthGuideOverride>>;
};

export const setupHealthCopy = defineAdminCopy<SetupHealthCopy>({
  zh: {
    page: {
      title: "設定與檢查",
      description: "查看目前角色可用的唯讀檢查，並直接開啟相關佇列或設定頁面。",
      readOnlyNotice: "此頁只會讀取狀態，不會更改任何設定、政策或紀錄。",
      checkingIdentity: "正在確認管理員身份…",
      identityUnconfirmed: "未能確認有效的管理員帳戶，請重新登入。",
      loading: "正在檢查目前設定與待處理事項…",
      lastChecked: "檢查時間",
    },
    summary: {
      heading: "檢查摘要",
      attention: "需要注意",
      ok: "正常",
      unavailable: "無法檢查",
      info: "資訊",
    },
    states: {
      ok: "正常",
      attention: "需要注意",
      unavailable: "無法檢查",
      info: "資訊",
    },
    sections: {
      daily: "日常營運",
      adoptions: "領養工作",
      payments: "收款與助養",
      content: "公開內容",
      volunteers: "義工與排班",
    },
    checks: {
      payment_methods: {
        label: "公開付款方式",
        guidance: "公開捐款頁需要至少一種已發布並公開顯示的付款方式。",
      },
      adoption_statuses: {
        label: "領養流程狀態",
        guidance: "領養個案及跟進工作需要使用至少一個已啟用的協調員狀態。",
      },
      volunteer_policy: {
        label: "生效中的義工政策",
        guidance: "檢查今天是否有按生效日期生效的已發布義工政策。",
      },
      volunteer_generation: {
        label: "自動產生義工更次",
        guidance: "現時的自動排班狀態（唯讀）。此頁不會開啟自動產生或發布場次。",
      },
      volunteer_job: {
        label: "義工背景工作",
        guidance: "查看每小時義工背景工作最近的成功與失敗紀錄。",
      },
    },
    owners: {
      animal_missing_photo: "職員或管理員",
      media_failed: "職員或管理員",
      adoption_unassigned: "管理員（分派）",
      followup_overdue: "職員或管理員",
      payment_pending: "司庫或管理員",
      delivery_attention: "司庫或管理員",
      sponsorship_proof_pending: "職員或管理員",
      sponsorship_followup: "職員或管理員",
      content_drafts: "職員或管理員",
      content_expired: "職員或管理員",
      volunteer_pending: "職員或管理員",
      payment_methods: "司庫或管理員",
      adoption_statuses: "管理員",
      volunteer_policy: "管理員",
      volunteer_generation: "管理員",
      volunteer_job: "管理員",
    },
    guides: {
      animal_missing_photo: {
        steps: [
          "開啟待補相片隊列。",
          "上載相片並儲存為草稿，或標記為沒有公開相片。",
          "如要公開新相片，先預覽再發布版本。",
        ],
        note: "上載相片不會自動發布動物。",
      },
      media_failed: {
        steps: [
          "開啟公開媒體修復紀錄。",
          "先修正根本原因，再填寫已修復原因及重試理由。",
          "提交重試前確認提示沒有版本衝突。",
        ],
        note: "系統不會自動更改已發布內容。",
      },
      adoption_unassigned: {
        steps: [
          "開啟未分派個案。",
          "在最新個案上使用分派個案，選擇協調員。",
          "查看下一步指引，確認新負責人已接手。",
        ],
        note: "只有管理員可以分派個案。",
        byRole: {
          staff: {
            steps: [
              "開啟未分派個案。",
              "查看個案資料及跟進備註。",
              "請管理員分派或改派負責人，然後再繼續處理。",
            ],
            note: "只有管理員可以分派個案。",
          },
        },
      },
      followup_overdue: {
        steps: [
          "開啟逾期跟進。",
          "聯絡申請人後標記完成，或改期至將來的日期。",
          "確認新的截止日期已顯示。",
        ],
      },
      payment_pending: {
        steps: [
          "開啟待確認手動收款。",
          "核對銀行紀錄或收款證據及參考編號。",
          "確認無誤後才確認付款；資料不符時先查看記錄。",
        ],
        note: "確認付款會更改財務紀錄。",
      },
      delivery_attention: {
        steps: [
          "開啟收款工具中的送遞工作清單。",
          "檢查收據及確認電郵的服務狀態。",
          "修正設定或資料後再重試送遞。",
        ],
        note: "重試前先確認收款已正確記錄。",
      },
      sponsorship_proof_pending: {
        steps: [
          "開啟待核實助養憑證。",
          "查看憑證及承諾資料，確認付款參考和金額。",
          "批核或拒絕前填寫所需備註／原因。",
        ],
        note: "開啟憑證不代表已批核。",
        byRole: {
          treasurer: {
            steps: [
              "開啟待核實助養憑證。",
              "查看憑證及承諾的付款資料。",
              "你可在此查閱財務資料；請職員或管理員批核或拒絕憑證。",
            ],
            note: "開啟憑證不代表已批核。",
          },
        },
      },
      sponsorship_followup: {
        steps: [
          "開啟助養待跟進承諾。",
          "查看承諾狀態、付款及動物配對需要。",
          "指派跟進人或完成配對後再覆核。",
        ],
        byRole: {
          treasurer: {
            steps: [
              "開啟助養待跟進承諾。",
              "查看承諾狀態、付款及動物配對需要。",
              "請職員或管理員指派跟進人或完成配對；財務資料仍可在此查閱。",
            ],
          },
        },
      },
      content_drafts: {
        steps: [
          "開啟待審內容草稿。",
          "更新內容；儲存只會保留草稿。",
          "發布或封存後，草稿才會離開待審隊列。",
        ],
      },
      content_expired: {
        steps: [
          "開啟已過期內容隊列。",
          "選擇更新內容、更改發布日期或封存。",
          "確認變更已從隊列移除或按新日期生效。",
        ],
        note: "已發布內容會即時受更新或封存影響。",
      },
      volunteer_pending: {
        steps: [
          "開啟待審批義工報名。",
          "查看規則評估及名額。",
          "核准、加入候補或拒絕；系統會重新檢查名額。",
        ],
        note: "核准或拒絕會影響服務紀錄及通知。",
      },
      payment_methods: {
        steps: [
          "開啟付款方式設定。",
          "新增或更新公開付款方式，並完成所需發布步驟。",
          "返回設定與檢查重新檢查公開付款方式。",
        ],
        note: "只有已發布並公開的方式會出現在捐款頁。",
        byRole: {
          staff: {
            steps: [
              "開啟付款方式設定，查看現有付款方式。",
              "你可準備或提交付款方式草稿；發布或退回已提交的方式須由司庫或管理員進行。",
              "請司庫或管理員完成發布，然後返回設定與檢查重新檢查。",
            ],
            note: "只有已發布並公開的方式會出現在捐款頁。",
          },
        },
      },
      adoption_statuses: {
        steps: [
          "開啟狀態設定。",
          "確認至少一個領養個案狀態已啟用，並按需要新增狀態。",
          "返回設定與檢查重新檢查。",
        ],
        note: "更改狀態會影響現有個案流程選項；請先核對類別及排序。",
      },
      volunteer_policy: {
        steps: [
          "開啟義工政策設定，核對適用的生效政策。",
          "如政策未生效，先檢視草稿及日期，再按既定審批流程發布版本。",
          "返回設定與檢查重新檢查。",
        ],
        note: "設定與檢查只會讀取狀態，不會開啟自動產生更次；自動產生保持關閉，發布個別場次須另行決定。",
      },
      volunteer_generation: {
        steps: [
          "檢視現時設定即可，此項為唯讀資訊。",
          "不要在此頁開啟自動產生或發布場次。",
          "任何義工場次或政策改動必須另行審批。",
        ],
        note: "自動產生保持關閉，試驗場次不會由此頁發布。",
      },
      volunteer_job: {
        steps: [
          "開啟義工營運中心查看背景工作狀態。",
          "查看最近成功或失敗紀錄及錯誤。",
          "修正原因後才按需要重試；如有未完成工作，先核對是否已執行。",
        ],
        byRole: {
          staff: {
            steps: [
              "開啟義工營運中心查看背景工作狀態。",
              "查看最近成功或失敗紀錄及錯誤詳情。",
              "請管理員修正原因並按需要重試；如有未完成工作，先核對是否已執行。",
            ],
            owner: "管理員（職員可回報）",
          },
        },
      },
    },
    needsAttention: {
      heading: "需要處理",
      description: "先處理以下項目；每項均顯示建議負責角色及直接開啟連結。",
      emptyTitle: "目前沒有需要處理的項目",
      emptyDetail: "其他正常檢查已收起，可在下方查看。",
      ownerLabel: "建議負責",
      unavailableNote: "暫時未能讀取這項檢查，請稍後再試，或開啟相關頁面核對。",
      guideSummary: "處理步驟",
    },
    information: { heading: "資訊" },
    healthy: { summary: (count) => `其他 ${count} 項檢查正常` },
    values: {
      generationOff: "已關閉",
      generationDays: (days) => `已設定 ${days} 日（唯讀）`,
    },
    actions: {
      open: "開啟",
      openLabel: (label) => `開啟：${label}`,
      recheck: "重新檢查",
      rechecking: "正在檢查…",
      rechecked: "檢查已更新。",
    },
    settings: {
      heading: "所有設定",
      summaryLabel: (count) => `所有設定（${count}）`,
      description: "按用途分組開啟設定頁面；你只會看到目前角色可使用的項目。",
      roleScope: "角色範圍內的設定入口",
      empty: "目前角色沒有可開啟的設定頁面。",
      searchLabel: "搜尋設定",
      searchPlaceholder: "搜尋設定名稱或用途…",
      searchSummary: (count) => `顯示 ${count} 個設定`,
      searchEmpty: "沒有符合的設定。",
      groups: {
        access: "團隊與權限",
        payments: "收款方式",
        adoptions: "領養流程",
        volunteers: "義工政策",
        content: "公開內容與機構資料",
      },
      descriptions: {
        "access-management": "管理管理員帳戶、角色及邀請。",
        "payment-methods": "維護捐款頁顯示的付款方式及公開資料。",
        "coordinator-statuses": "設定領養個案、配對及跟進工作的狀態。",
        "volunteer-settings": "編輯義工場次政策草稿、版本及生效日期。",
        "volunteer-daily-settings": "管理全日義工名額、計數範圍與晚期補位安排。",
        "volunteer-assessments": "管理每月義工級別評核及相關通知結果。",
        "volunteer-sources": "維護義工場地、資格及共用來源。",
        "volunteer-simulation": "比較政策情境與結果；模擬不會發布或更改政策。",
        faq: "維護公開常見問題及相關內容。",
        "about-pages": "編輯公開關於頁面的文字及參與方式。",
        "adoption-information": "管理領養費用、規則、須知及相關公開資料。",
        knowledge: "維護公開知識庫文章及分類。",
        governance: "更新公開團隊與管治資料。",
        "partner-logos": "管理首頁顯示的伙伴標誌。",
      },
    },
    history: {
      heading: "最近設定變更",
      description:
        "唯讀顯示最近 8 項付款方式、領養狀態、權限及義工政策版本的中繼資料；預設顯示最新 3 項，可展開全部或按來源篩選。",
      loading: "正在載入最近設定變更…",
      empty: "未有最近的設定變更紀錄。",
      incomplete: "部分設定來源暫時未能讀取；以下只顯示已成功讀取的項目。",
      open: "開啟設定",
      filterLabel: "按來源篩選",
      allSources: "全部來源",
      showAll: (count) => `顯示全部 ${count} 項`,
      filterEmpty: "此來源未有最近紀錄。",
      actor: (email) => (email ? `操作者：${email}` : "操作者未提供"),
      sources: {
        payment_methods: "付款方式",
        adoption_statuses: "領養狀態",
        access: "權限與邀請",
        volunteer_policy: "義工政策版本",
      },
      actions: {
        "payment_method.created": "建立付款方式",
        "payment_method.updated": "更新付款方式",
        "payment_method.submitted": "提交付款方式審核",
        "payment_method.withdrawn": "撤回付款方式審核",
        "payment_method.returned_to_draft": "退回付款方式草稿",
        "payment_method.deleted": "刪除付款方式",
        "payment_method.published": "發布付款方式",
        "payment_method.archived": "封存付款方式",
        "adoption_status.created": "新增領養狀態",
        "adoption_status.updated": "更新領養狀態",
        "adoption_status.deleted": "刪除領養狀態",
        "access.invited": "邀請管理員",
        "access.invite_resent": "重發邀請",
        "access.role_changed": "更改角色",
        "access.disabled": "停用帳戶",
        "access.reactivated": "重新啟用帳戶",
        "access.invite_accepted": "接受邀請",
        "access.updated": "更新帳戶",
        "volunteer_policy.version_saved": "儲存義工政策版本",
      },
      roles: {
        staff: "職員",
        treasurer: "司庫",
        admin: "管理員",
      },
      paymentMethods: {
        stripe: "信用卡（Soepay）",
        payme: "PayMe",
        fps: "FPS",
        paypal: "PayPal",
        alipayhk: "AlipayHK（Soepay）",
      },
      target: {
        paymentMethod: (methodLabel, reference) =>
          `${methodLabel ?? "付款方式"}${reference ? ` · #${reference}` : ""}`,
        adoptionStatus: (statusLabel, reference) =>
          `${statusLabel ?? "領養狀態"}${reference ? ` · #${reference}` : ""}`,
        accessAccount: (roleLabel, reference) =>
          `${roleLabel ?? "管理員帳戶"}${reference ? ` · #${reference}` : ""}`,
        volunteerPolicy: (reference) => `義工政策版本${reference ? ` · #${reference}` : ""}`,
      },
    },
  },
  en: {
    page: {
      title: "Setup and checks",
      description:
        "Read-only checks and shortcuts to the queues and settings available to your role.",
      readOnlyNotice:
        "This page only reads status; it never changes settings, policies or records.",
      checkingIdentity: "Checking your admin account…",
      identityUnconfirmed: "Could not confirm an active admin account. Sign in again.",
      loading: "Checking current setup and items needing attention…",
      lastChecked: "Last checked",
    },
    summary: {
      heading: "Check summary",
      attention: "Needs attention",
      ok: "OK",
      unavailable: "Could not check",
      info: "Info",
    },
    states: {
      ok: "OK",
      attention: "Needs attention",
      unavailable: "Could not check",
      info: "Info",
    },
    sections: {
      daily: "Daily operations",
      adoptions: "Adoption work",
      payments: "Payments and sponsorship",
      content: "Public content",
      volunteers: "Volunteers and scheduling",
    },
    checks: {
      payment_methods: {
        label: "Public payment methods",
        guidance:
          "The public donation page needs at least one published payment method visible to donors.",
      },
      adoption_statuses: {
        label: "Adoption workflow statuses",
        guidance: "Adoption cases and follow-up work need at least one active coordinator status.",
      },
      volunteer_policy: {
        label: "Effective volunteer policy",
        guidance: "Checks whether a published volunteer policy is effective today.",
      },
      volunteer_generation: {
        label: "Automatic volunteer shift generation",
        guidance:
          "Current automatic scheduling setting (read-only). This page cannot turn on generation or publish shifts.",
      },
      volunteer_job: {
        label: "Volunteer background job",
        guidance: "Recent success and failure records for the hourly volunteer background job.",
      },
    },
    owners: {
      animal_missing_photo: "Staff or admin",
      media_failed: "Staff or admin",
      adoption_unassigned: "Admin (assignment)",
      followup_overdue: "Staff or admin",
      payment_pending: "Treasurer or admin",
      delivery_attention: "Treasurer or admin",
      sponsorship_proof_pending: "Staff or admin",
      sponsorship_followup: "Staff or admin",
      content_drafts: "Staff or admin",
      content_expired: "Staff or admin",
      volunteer_pending: "Staff or admin",
      payment_methods: "Treasurer or admin",
      adoption_statuses: "Admin",
      volunteer_policy: "Admin",
      volunteer_generation: "Admin",
      volunteer_job: "Admin",
    },
    guides: {
      animal_missing_photo: {
        steps: [
          "Open the missing photos queue.",
          "Upload a photo and save it as a draft, or mark the animal as having no public photo.",
          "If the new photo should be public, preview it and publish the version.",
        ],
        note: "Uploading a photo never publishes the animal automatically.",
      },
      media_failed: {
        steps: [
          "Open the public media repair records.",
          "Fix the cause first, then record what you fixed and the retry reason.",
          "Check for a version conflict before submitting the retry.",
        ],
        note: "Published content is never changed automatically.",
      },
      adoption_unassigned: {
        steps: [
          "Open unassigned cases.",
          "Use Assign case on the latest case and choose a coordinator.",
          "Read the next-step guidance and confirm the new owner has taken over.",
        ],
        note: "Only an administrator can assign a case.",
        byRole: {
          staff: {
            steps: [
              "Open unassigned cases.",
              "Review the case details and follow-up notes.",
              "Ask an administrator to assign or reassign an owner before work continues.",
            ],
            note: "Only an administrator can assign a case.",
          },
        },
      },
      followup_overdue: {
        steps: [
          "Open overdue follow-ups.",
          "After contacting the applicant, mark it complete or reschedule it to a future date.",
          "Confirm the new due date is shown.",
        ],
      },
      payment_pending: {
        steps: [
          "Open manual payments awaiting confirmation.",
          "Match the bank record or payment evidence and reference.",
          "Confirm only after verifying; if details differ, inspect the records first.",
        ],
        note: "Confirming a payment changes financial records.",
      },
      delivery_attention: {
        steps: [
          "Open the delivery worklist in payment tools.",
          "Check the receipt and acknowledgement email service status.",
          "Fix the settings or details before retrying delivery.",
        ],
        note: "Confirm the payment is recorded correctly before retrying.",
      },
      sponsorship_proof_pending: {
        steps: [
          "Open sponsorship proofs awaiting verification.",
          "Review the proof and pledge details, including the payment reference and amount.",
          "Add the required note or reason before approving or rejecting.",
        ],
        note: "Opening a proof does not approve it.",
        byRole: {
          treasurer: {
            steps: [
              "Open sponsorship proofs awaiting verification.",
              "Review the proof and the pledge's payment details.",
              "Use this page for finance context; ask an administrator or staff member to approve or reject the proof.",
            ],
            note: "Opening a proof does not approve it.",
          },
        },
      },
      sponsorship_followup: {
        steps: [
          "Open sponsorship pledges needing follow-up.",
          "Check the pledge status, payments and animal matching needs.",
          "Assign a follow-up owner or complete matching, then review again.",
        ],
        byRole: {
          treasurer: {
            steps: [
              "Open sponsorship pledges needing follow-up.",
              "Check the pledge status, payments and animal matching needs.",
              "Ask an administrator or staff member to assign a follow-up owner or complete matching; finance details remain available to review.",
            ],
          },
        },
      },
      content_drafts: {
        steps: [
          "Open drafts awaiting review.",
          "Update the content; saving keeps it as a draft.",
          "Only publishing or archiving removes it from the draft queue.",
        ],
      },
      content_expired: {
        steps: [
          "Open the expired content queue.",
          "Choose to update the content, change its publication dates or archive it.",
          "Confirm the change left the queue or now follows the new dates.",
        ],
        note: "Published content changes as soon as you update or archive it.",
      },
      volunteer_pending: {
        steps: [
          "Open volunteer registrations awaiting approval.",
          "Review the rule assessment and available places.",
          "Approve, waitlist or reject; capacity is rechecked on submit.",
        ],
        note: "Approving or rejecting affects service records and notifications.",
      },
      payment_methods: {
        steps: [
          "Open payment method settings.",
          "Add or update a public payment method and complete its publication step.",
          "Return to Setup and checks to recheck the public payment methods.",
        ],
        note: "Only published methods marked public appear on the donation page.",
        byRole: {
          staff: {
            steps: [
              "Open payment method settings and review the current methods.",
              "You can prepare or submit draft changes; publishing or returning a submitted method needs a treasurer or administrator.",
              "Ask a treasurer or administrator to complete publication, then return to Setup and checks to recheck.",
            ],
            note: "Only published methods marked public appear on the donation page.",
          },
        },
      },
      adoption_statuses: {
        steps: [
          "Open status settings.",
          "Confirm at least one adoption case status is active, adding one if needed.",
          "Return to Setup and checks to recheck.",
        ],
        note: "Status changes affect workflow choices on existing cases; check category and order first.",
      },
      volunteer_policy: {
        steps: [
          "Open volunteer policy settings and review the effective approved policy.",
          "If no policy is effective, inspect the draft and dates first, then publish a version only through the approved review flow.",
          "Return to Setup and checks to recheck.",
        ],
        note: "Setup only reads status and never turns on automatic generation. Keep generation off and treat publishing individual shifts as a separate decision.",
      },
      volunteer_generation: {
        steps: [
          "Review the current setting here; this check is read-only.",
          "Do not turn on automatic generation or publish shifts from Setup.",
          "Any volunteer session or policy change needs separate approval.",
        ],
        note: "Automatic generation stays off and the pilot shift is not published from this page.",
      },
      volunteer_job: {
        steps: [
          "Open the volunteer operations workspace to check background job status.",
          "Review the latest success or failure record and any error.",
          "Fix the cause before retrying; if work may already have run, verify first.",
        ],
        byRole: {
          staff: {
            steps: [
              "Open the volunteer operations workspace to check background job status.",
              "Review the latest success or failure record and note the error details.",
              "Ask an administrator to fix the cause and retry; if work may already have run, verify first.",
            ],
            owner: "Admin (staff can report)",
          },
        },
      },
    },
    needsAttention: {
      heading: "Needs attention",
      description: "Start with these items. Each shows the suggested owner and a direct link.",
      emptyTitle: "Nothing needs attention right now",
      emptyDetail: "Other healthy checks are collapsed below.",
      ownerLabel: "Suggested owner",
      unavailableNote:
        "This check could not be read. Try again later or open the related page to verify.",
      guideSummary: "Repair steps",
    },
    information: { heading: "Information" },
    healthy: { summary: (count) => (count === 1 ? "1 healthy check" : `${count} healthy checks`) },
    values: {
      generationOff: "Off",
      generationDays: (days) => `${days} days configured (read-only)`,
    },
    actions: {
      open: "Open",
      openLabel: (label) => `Open ${label}`,
      recheck: "Recheck",
      rechecking: "Checking…",
      rechecked: "Checks refreshed.",
    },
    settings: {
      heading: "All settings",
      summaryLabel: (count) => `All settings (${count})`,
      description: "Open a settings page by purpose. Only options your role can use are shown.",
      roleScope: "Settings available to your role",
      empty: "No settings pages are available for your role.",
      searchLabel: "Search settings",
      searchPlaceholder: "Search setting name or purpose…",
      searchSummary: (count) => (count === 1 ? "1 setting found" : `${count} settings found`),
      searchEmpty: "No settings match this search.",
      groups: {
        access: "Team and access",
        payments: "Payment settings",
        adoptions: "Adoption workflow",
        volunteers: "Volunteer policy",
        content: "Public content and organisation information",
      },
      descriptions: {
        "access-management": "Manage admin accounts, roles and invitations.",
        "payment-methods":
          "Maintain the payment methods and public details shown on the donation page.",
        "coordinator-statuses":
          "Configure statuses used by adoption cases, matches and follow-up work.",
        "volunteer-settings": "Edit volunteer session policy drafts, versions and effective dates.",
        "volunteer-daily-settings":
          "Manage daily volunteer places, counting scope and late release arrangements.",
        "volunteer-assessments":
          "Manage monthly volunteer tier assessments and related notification results.",
        "volunteer-sources": "Maintain volunteer venues, qualifications and shared sources.",
        "volunteer-simulation":
          "Compare policy scenarios and outcomes. Simulation never publishes or changes policy.",
        faq: "Maintain public frequently asked questions and related content.",
        "about-pages": "Edit public about-page copy and participation paths.",
        "adoption-information":
          "Manage public adoption fees, rules, guidance and related information.",
        knowledge: "Maintain public knowledge-base articles and categories.",
        governance: "Update public team and governance information.",
        "partner-logos": "Manage partner logos shown on the home page.",
      },
    },
    history: {
      heading: "Recent setup changes",
      description:
        "Read-only metadata for the latest 8 payment-method, adoption-status, access and volunteer-policy changes. Shows the latest 3 by default; expand for all or filter by source.",
      loading: "Loading recent setup changes…",
      empty: "No recent setup changes yet.",
      incomplete: "Some setup sources could not be read; only the sources that answered are shown.",
      open: "Open settings",
      filterLabel: "Filter by source",
      allSources: "All sources",
      showAll: (count) => `Show all ${count}`,
      filterEmpty: "No recent changes from this source.",
      actor: (email) => (email ? `By ${email}` : "Actor unavailable"),
      sources: {
        payment_methods: "Payment methods",
        adoption_statuses: "Adoption statuses",
        access: "Access and invitations",
        volunteer_policy: "Volunteer policy versions",
      },
      actions: {
        "payment_method.created": "Created payment method",
        "payment_method.updated": "Updated payment method",
        "payment_method.submitted": "Submitted payment method for review",
        "payment_method.withdrawn": "Withdrew payment method review",
        "payment_method.returned_to_draft": "Returned payment method to draft",
        "payment_method.deleted": "Deleted payment method",
        "payment_method.published": "Published payment method",
        "payment_method.archived": "Archived payment method",
        "adoption_status.created": "Created adoption status",
        "adoption_status.updated": "Updated adoption status",
        "adoption_status.deleted": "Deleted adoption status",
        "access.invited": "Invited admin",
        "access.invite_resent": "Resent invitation",
        "access.role_changed": "Changed role",
        "access.disabled": "Disabled account",
        "access.reactivated": "Reactivated account",
        "access.invite_accepted": "Accepted invitation",
        "access.updated": "Updated account",
        "volunteer_policy.version_saved": "Saved volunteer policy version",
      },
      roles: {
        staff: "Staff",
        treasurer: "Treasurer",
        admin: "Admin",
      },
      paymentMethods: {
        stripe: "Credit card (Soepay)",
        payme: "PayMe",
        fps: "FPS",
        paypal: "PayPal",
        alipayhk: "AlipayHK (Soepay)",
      },
      target: {
        paymentMethod: (methodLabel, reference) =>
          `${methodLabel ?? "Payment method"}${reference ? ` · #${reference}` : ""}`,
        adoptionStatus: (statusLabel, reference) =>
          `${statusLabel ?? "Adoption status"}${reference ? ` · #${reference}` : ""}`,
        accessAccount: (roleLabel, reference) =>
          `${roleLabel ?? "Admin account"}${reference ? ` · #${reference}` : ""}`,
        volunteerPolicy: (reference) =>
          `Volunteer policy version${reference ? ` · #${reference}` : ""}`,
      },
    },
  },
});
