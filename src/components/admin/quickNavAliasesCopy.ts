import type { TaskKey } from "../../lib/operations/taskCardText";
import type { AdminNavItemId } from "./adminNav";
import { defineAdminCopy } from "./i18n/copy";
import type { SettingsDestinationId } from "./setup/settingsCatalog";

export type QuickNavShortcutId = "add-animal" | "manual-intake" | "add-content";
export type QuickNavPageAliasId =
  | AdminNavItemId
  | "content-pages"
  | "content-library"
  | "content-review"
  | "content-site"
  | "task-overview"
  | "operations";
export type QuickNavSettingsAliasId = SettingsDestinationId | "setup";

export type QuickNavAliasesCopy = {
  tasks: Record<TaskKey, readonly string[]>;
  shortcuts: Record<QuickNavShortcutId, readonly string[]>;
  pages: Partial<Record<QuickNavPageAliasId, readonly string[]>>;
  settings: Partial<Record<QuickNavSettingsAliasId, readonly string[]>>;
};

export const quickNavAliasesCopy = defineAdminCopy<QuickNavAliasesCopy>({
  zh: {
    tasks: {
      adoption_unassigned: ["未分派個案", "未分派", "待分派個案", "分派個案"],
      followup_overdue: ["逾期跟進", "逾期待跟進", "跟進到期", "逾期工作"],
      volunteer_pending: ["義工名單", "義工登記", "待核實義工", "義工審核"],
      animal_missing_photo: ["待補相片", "缺少相片", "動物相片"],
      sponsorship_proof_pending: ["助養憑證", "核實憑證", "助養付款證明"],
      sponsorship_followup: ["助養跟進", "助養承諾跟進", "助養待跟進"],
      payment_pending: ["對帳", "待對帳", "核對付款", "待對帳款項"],
      delivery_attention: ["收條通知", "通知失敗", "收據問題"],
      content_drafts: ["內容草稿", "待審內容", "草稿"],
      content_expired: ["過期內容", "到期內容", "已過期內容"],
      media_failed: ["媒體修復", "相片修復失敗", "公開媒體"],
    },
    shortcuts: {
      "add-animal": ["新增動物", "新增貓狗"],
      "manual-intake": ["手動建案", "新增個案"],
      "add-content": ["新增內容", "建立內容"],
    },
    pages: {
      "task-overview": ["待辦總覽", "所有工作區", "我的工作"],
      operations: ["操作中心", "批量操作", "復原"],
      applications: ["領養個案", "個案", "領養申請"],
      "coordinator-inbox": ["收件箱", "新申請"],
      "coordinator-intake": ["手動建案", "新增個案"],
      "coordinator-tasks": ["跟進工作", "協調員工作", "工作跟進"],
      "coordinator-adopters": ["領養人", "收養人"],
      "coordinator-reports": ["報表", "報告"],
      volunteers: ["義工名單", "義工營運", "義工"],
      "volunteer-group-enquiries": ["團體查詢", "團體活動"],
      internships: ["實習", "實習申請"],
      payments: ["收款", "付款紀錄", "對帳"],
      "sponsorship-pledges": ["助養承諾", "助養收款", "助養"],
      supporters: ["支持者", "捐款人"],
      cat: ["貓", "貓貓", "貓隻"],
      dog: ["狗", "狗狗", "狗隻"],
      sponsor: ["助養動物"],
      "content-pages": ["頁面", "網站頁面", "所有頁面"],
      "content-library": ["文件與媒體", "媒體", "文件"],
      "content-review": ["內容審核", "內容審閱", "審核佇列", "過期內容", "內容草稿"],
      "content-site": ["網站內容", "關於頁面", "常見問題", "知識庫", "管治", "伙伴標誌"],
    },
    settings: {
      setup: ["設定", "檢查", "健康檢查", "設定與檢查"],
      "access-management": ["權限", "帳戶", "邀請", "團隊權限", "管理員"],
      "payment-methods": ["付款方式", "捐款方式", "收款方式"],
      "coordinator-statuses": ["領養狀態", "個案狀態"],
      "volunteer-settings": ["義工政策", "排班政策"],
      "volunteer-daily-settings": ["義工名額", "每日名額", "全日名額"],
      "volunteer-assessments": ["義工評核", "每月評核", "評級"],
      "volunteer-sources": ["義工來源", "場地資格", "共用來源"],
      "volunteer-simulation": ["政策模擬", "模擬"],
      faq: ["常見問題"],
      "about-pages": ["關於頁面", "關於我們"],
      "adoption-information": ["領養資訊", "領養費用", "領養規則"],
      knowledge: ["知識庫", "文章"],
      governance: ["團隊管治", "管治"],
      "partner-logos": ["伙伴標誌", "合作夥伴"],
    },
  },
  en: {
    tasks: {
      adoption_unassigned: ["unassigned cases", "unassigned adoption cases", "assign cases"],
      followup_overdue: ["overdue follow-ups", "overdue tasks", "follow up"],
      volunteer_pending: ["volunteer list", "volunteer registrations", "verify volunteers"],
      animal_missing_photo: ["missing photo", "animals without photos", "animal photos"],
      sponsorship_proof_pending: ["sponsorship proofs", "verify proofs", "proof review"],
      sponsorship_followup: ["sponsorship follow-up", "pledge follow-up"],
      payment_pending: ["reconcile", "reconciliation", "payments to reconcile"],
      delivery_attention: ["receipts", "notifications", "delivery failures"],
      content_drafts: ["content drafts", "drafts to review"],
      content_expired: ["expired content", "content expired"],
      media_failed: ["media repairs", "failed media", "media failed"],
    },
    shortcuts: {
      "add-animal": ["add animal", "new animal"],
      "manual-intake": ["manual intake", "new case"],
      "add-content": ["add content", "new content"],
    },
    pages: {
      "task-overview": ["task overview", "all workspaces", "today"],
      operations: ["action center", "bulk actions", "undo"],
      applications: ["adoption cases", "cases", "applications"],
      "coordinator-inbox": ["inbox", "new applications"],
      "coordinator-intake": ["manual intake", "new case"],
      "coordinator-tasks": ["follow-up tasks", "coordinator tasks", "follow ups"],
      "coordinator-adopters": ["adopters"],
      "coordinator-reports": ["reports"],
      volunteers: ["volunteer list", "volunteers", "volunteer operations"],
      "volunteer-group-enquiries": ["group enquiries", "groups"],
      internships: ["internships", "interns"],
      payments: ["payments", "payment records", "reconcile"],
      "sponsorship-pledges": ["sponsorships", "sponsorship pledges", "pledges"],
      supporters: ["supporters", "donors"],
      cat: ["cats", "cat list"],
      dog: ["dogs", "dog list"],
      sponsor: ["sponsorship animals", "sponsor animals"],
      "content-pages": ["pages", "site pages", "all pages"],
      "content-library": ["library", "documents", "media"],
      "content-site": [
        "site content",
        "about pages",
        "faq",
        "knowledge",
        "governance",
        "partner logos",
      ],
      "content-review": [
        "review queue",
        "content review",
        "content queue",
        "expired content",
        "content drafts",
      ],
    },
    settings: {
      setup: ["setup", "checks", "health checks", "setup and checks"],
      "access-management": ["access", "roles", "invite", "accounts", "admin users"],
      "payment-methods": ["payment methods", "donation methods", "payment settings"],
      "coordinator-statuses": ["adoption status", "case statuses", "status settings"],
      "volunteer-settings": ["volunteer policy", "shift policy"],
      "volunteer-daily-settings": ["daily places", "daily settings", "daily quota"],
      "volunteer-assessments": ["assessments", "volunteer reviews", "monthly assessments"],
      "volunteer-sources": ["volunteer sources", "venues", "qualifications"],
      "volunteer-simulation": ["simulation", "policy simulation"],
      faq: ["faq", "questions", "frequently asked"],
      "about-pages": ["about pages", "about"],
      "adoption-information": ["adoption information", "adoption fees", "adoption rules"],
      knowledge: ["knowledge", "articles", "guides"],
      governance: ["governance", "team", "board"],
      "partner-logos": ["partner logos", "partners"],
    },
  },
});
