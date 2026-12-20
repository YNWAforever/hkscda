import type { AdminNavGroup, AdminNavItemId, AdminNavSectionId } from "../adminNav";
import type { QuickNavRecordKind } from "../../../lib/operations/quickNavRecords";
import { defineAdminCopy } from "./copyModule";

/**
 * The shared admin copy: the shell, navigation, login and the animal forms and tables.
 * `adminI18n.tsx` serves the active half to the 28 screens that read `copy` from
 * `useAdminLanguage()`, and still exports the whole object as `adminCopy`.
 */

type AdminSection =
  | "cat"
  | "dog"
  | "sponsor"
  | "applications"
  | "payments"
  | "supporters"
  | "volunteers"
  | "content"
  | "access";
type AnimalType = "cat" | "dog" | "sponsor";
type Gender = "female" | "male";
type AnimalStatus = "available" | "adopted" | "fostered";
type ApplicationStatus = "pending" | "approved" | "rejected";

export interface AdminCopy {
  common: {
    appTitle: string;
    chinese: string;
    english: string;
    loading: string;
    save: string;
    saving: string;
    cancel: string;
    logout: string;
    edit: string;
    delete: string;
    confirm: string;
    noResults: string;
    add: string;
    workflow: string;
  };
  nav: Record<AdminSection, string>;
  // Keyed by the unions in adminNav.ts, so a nav label missing in either language fails tsc.
  navGroups: Record<AdminNavGroup, string>;
  navSections: Record<AdminNavSectionId, string>;
  navItems: Record<AdminNavItemId, string>;
  layout: {
    taskOverview: string;
    actionCenter: string;
    languageToggle: string;
    quickNav: {
      trigger: string;
      title: string;
      hint: string;
      placeholder: string;
      noResults: string;
      close: string;
      doNextHeading: string;
      reviewHeading: string;
      settingsHeading: string;
      savedHeading: string;
      pendingHeading: string;
      pinnedHeading: string;
      recentHeading: string;
      shortcutsHeading: string;
      pagesHeading: string;
      recordHeading: string;
      recordSearching: string;
      recordUnavailable: string;
      recordMinimumHint: string;
      recordKinds: Record<QuickNavRecordKind, string>;
      pendingCount: (count: number) => string;
      countUnavailable: string;
      pendingUnavailable: string;
      taskMeta: string;
      actionCenterMeta: string;
      shortcut: string;
      shortcuts: {
        addAnimal: string;
        manualIntake: string;
        addContent: string;
      };
    };
    collapseSidebar: string;
    expandSidebar: string;
    openMenu: string;
    primaryNavigation: string;
    workspaceNavigation: string;
    workspacePages: string;
    breadcrumb: string;
    /** The end of every admin tab title, after the page's name. */
    documentTitleSuffix: string;
  };
  login: {
    subtitle: string;
    email: string;
    password: string;
    submit: string;
    loading: string;
    error: string;
    rateLimited: string;
    unavailable: string;
    noAdminAccess: string;
    forgotPassword: string;
    resetTitle: string;
    emailRequired: string;
    emailFormat: string;
    passwordRequired: string;
    resetInstructions: string;
    sendResetLink: string;
    sendingResetLink: string;
    resetSent: string;
    backToLogin: string;
    resetError: string;
    updateError: string;
    newPassword: string;
    confirmPassword: string;
    updatePassword: string;
    updatingPassword: string;
    passwordTooShort: string;
    passwordMismatch: string;
    passwordUnchanged: string;
    invalidRecoveryLink: string;
    passwordUpdated: string;
    setPasswordTitle: string;
    setPasswordInstructions: string;
    setPasswordSubmit: string;
    setPasswordSaving: string;
    invalidInviteLink: string;
  };
  dashboard: {
    title: Record<AdminSection, string>;
    addNew: string;
    applicant: string;
    animal: string;
    phone: string;
    date: string;
    status: string;
    supporters: string;
    applicationsMovedTitle: string;
    applicationsMovedDescription: string;
    openAdoptionCases: string;
    sponsorViewAnimals: string;
    sponsorViewPledges: string;
  };
  table: {
    search: string;
    photo: string;
    name: string;
    gender: string;
    age: string;
    status: string;
    actions: string;
  };
  form: {
    addTitle: string;
    editTitle: string;
    notFound: string;
    chineseGroup: string;
    englishGroup: string;
    adminGroup: string;
    chineseName: string;
    englishName: string;
    type: string;
    gender: string;
    status: string;
    chineseAge: string;
    englishAge: string;
    chineseNotes: string;
    englishNotes: string;
    chineseDescription: string;
    englishDescription: string;
    photo: string;
    imageAlt: string;
    saveError: string;
    uploadError: string;
    namePlaceholder: string;
    agePlaceholder: string;
    notesPlaceholder: string;
    descriptionPlaceholder: string;
    englishNamePlaceholder: string;
    englishAgePlaceholder: string;
    englishNotesPlaceholder: string;
    englishDescriptionPlaceholder: string;
    errors: {
      name: string;
      age: string;
    };
  };
  animalType: Record<AnimalType, string>;
  gender: Record<Gender, string>;
  animalStatus: Record<AnimalStatus, string>;
  applicationStatus: Record<ApplicationStatus, string>;
}

/** The English navigation labels, which the English page headings and the breadcrumb reuse. */
const EN_NAV_ITEMS: Record<AdminNavItemId, string> = {
  setup: "Setup and checks",
  "partner-logos": "Home page partner logos",
  "sponsorship-pledges": "Sponsorship payments and matching",
  internships: "Internships",
  cat: "Cats",
  dog: "Dogs",
  sponsor: "Sponsorship",
  applications: "Applications",
  "coordinator-inbox": "Inbox",
  "coordinator-intake": "Manual intake",
  "coordinator-tasks": "Tasks",
  "coordinator-adopters": "Adopters",
  "coordinator-reports": "Reports",
  "coordinator-statuses": "Status settings",
  volunteers: "Volunteer operations",
  "volunteer-settings": "Volunteer policy settings",
  "volunteer-group-enquiries": "Group enquiries",
  payments: "Payments",
  "payment-methods": "Payment method settings",
  supporters: "Supporters",
  content: "Content",
  "adoption-information": "Adoption information",
  knowledge: "Knowledge base",
  governance: "Team and governance",
  "access-management": "Access management",
  faq: "FAQ",
  "about-pages": "About pages",
};

export const adminCommonCopy = defineAdminCopy<AdminCopy>({
  zh: {
    common: {
      appTitle: "HKSCDA Admin",
      chinese: "中文",
      english: "English",
      loading: "載入中...",
      save: "儲存",
      saving: "儲存中...",
      cancel: "取消",
      logout: "登出",
      edit: "編輯",
      delete: "刪除",
      confirm: "確認",
      noResults: "沒有結果",
      add: "新增",
      workflow: "流程",
    },
    nav: {
      cat: "貓貓",
      dog: "狗狗",
      sponsor: "助養",
      applications: "申請",
      payments: "收款",
      supporters: "支持者",
      volunteers: "義工",
      content: "宣傳內容",
      access: "權限管理",
    },
    navGroups: {
      animals: "動物管理",
      adoptions: "領養管理",
      volunteers: "義工與實習",
      donations: "捐款與助養",
      promotion: "網站內容",
      system: "系統設定",
    },
    navSections: {
      daily: "日常工作",
      administration: "行政與內容",
      setup: "系統設定",
    },
    navItems: {
      setup: "設定與檢查",
      "partner-logos": "首頁伙伴標誌",
      "sponsorship-pledges": "助養收款及配對",
      internships: "實習計劃",
      cat: "貓貓",
      dog: "狗狗",
      sponsor: "助養",
      applications: "申請",
      "coordinator-inbox": "收件箱",
      "coordinator-intake": "手動建案",
      "coordinator-tasks": "工作跟進",
      "coordinator-adopters": "領養人",
      "coordinator-reports": "報表紀錄",
      "coordinator-statuses": "狀態設定",
      volunteers: "義工營運中心",
      "volunteer-settings": "義工政策設定",
      "volunteer-group-enquiries": "團體查詢",
      payments: "收款",
      "payment-methods": "付款方式設定",
      supporters: "支持者",
      content: "宣傳內容",
      "adoption-information": "領養資訊",
      knowledge: "知識庫",
      governance: "團隊與管治",
      "access-management": "權限管理",
      faq: "常見問題",
      "about-pages": "關於頁面",
    },
    layout: {
      taskOverview: "待辦總覽",
      actionCenter: "操作中心",
      languageToggle: "介面語言",
      quickNav: {
        trigger: "快速前往",
        title: "快速前往",
        hint: "搜尋工作、頁面、設定或紀錄；紀錄需輸入至少 2 個字。使用上下方向鍵選擇，按 Enter 開啟。",
        placeholder: "搜尋工作、頁面、設定或紀錄…",
        noResults: "沒有符合的工作、頁面、設定或紀錄",
        close: "關閉快速前往",
        doNextHeading: "立即處理",
        reviewHeading: "待審閱",
        settingsHeading: "設定",
        savedHeading: "已儲存檢視",
        pendingHeading: "有待辦的工作",
        pinnedHeading: "已釘選檢視",
        recentHeading: "最近開啟",
        shortcutsHeading: "快捷動作",
        pagesHeading: "所有頁面",
        recordHeading: "紀錄",
        recordSearching: "正在搜尋紀錄…",
        recordUnavailable: "暫時未能搜尋紀錄，頁面與佇列仍可使用。",
        recordMinimumHint: "輸入至少 2 個字可搜尋個案、動物、內容及相關紀錄。",
        recordKinds: {
          adoption_case: "領養個案",
          animal: "動物",
          content: "內容",
          supporter: "支持者",
          volunteer: "義工",
        },
        pendingCount: (count: number) => `${count} 項待辦`,
        countUnavailable: "未能讀取數量",
        pendingUnavailable: "暫時未能讀取待辦數量，頁面導覽仍可使用。",
        taskMeta: "所有工作區",
        actionCenterMeta: "批量操作與復原",
        shortcut: "Ctrl / ⌘ K",
        shortcuts: {
          addAnimal: "新增動物",
          manualIntake: "手動建案",
          addContent: "新增內容",
        },
      },
      collapseSidebar: "收合側欄",
      expandSidebar: "展開側欄",
      openMenu: "開啟選單",
      primaryNavigation: "後台主要導覽",
      workspaceNavigation: "工作區導覽",
      workspacePages: "工作區頁面",
      breadcrumb: "導覽路徑",
      documentTitleSuffix: "HKSCDA 管理後台",
    },
    login: {
      subtitle: "管理後台登入",
      email: "電郵",
      password: "密碼",
      submit: "登入",
      loading: "登入中...",
      error: "電郵或密碼錯誤",
      rateLimited: "登入嘗試次數過多，請稍候一分鐘再試。",
      unavailable: "登入服務暫時未能使用，請稍後再試。",
      noAdminAccess: "此帳戶沒有管理後台權限，或已被停用。如需協助，請聯絡管理員。",
      forgotPassword: "忘記密碼？",
      resetTitle: "重設密碼",
      emailRequired: "請輸入電郵地址。",
      emailFormat: "請輸入有效的電郵地址，例如 name@example.org。",
      passwordRequired: "請輸入密碼。",
      resetInstructions: "輸入管理員帳戶的電郵，我們會發送重設連結。",
      sendResetLink: "發送重設連結",
      sendingResetLink: "正在發送...",
      resetSent: "如該電郵已登記，你將會收到重設密碼連結。",
      backToLogin: "返回登入",
      resetError: "暫時未能發送重設連結，請稍後再試。",
      updateError: "暫時未能更新密碼，請稍後再試。",
      newPassword: "新密碼",
      confirmPassword: "確認新密碼",
      updatePassword: "更新密碼",
      updatingPassword: "正在更新...",
      passwordTooShort: "密碼至少需要 8 個字元。",
      passwordMismatch: "兩次輸入的密碼不相符。",
      passwordUnchanged: "請使用與目前密碼不同的新密碼。",
      invalidRecoveryLink: "重設連結無效或已過期，請重新申請。",
      passwordUpdated: "密碼已更新，請使用新密碼登入。",
      setPasswordTitle: "設定密碼",
      setPasswordInstructions: "為你的管理後台帳戶設定密碼，然後以電郵及新密碼登入。",
      setPasswordSubmit: "設定密碼",
      setPasswordSaving: "正在設定...",
      invalidInviteLink: "邀請連結無效或已過期，請要求管理員重新發送邀請。",
    },
    dashboard: {
      title: {
        cat: "貓貓",
        dog: "狗狗",
        sponsor: "助養動物",
        applications: "領養申請",
        payments: "收款紀錄",
        supporters: "支持者",
        volunteers: "義工活動",
        content: "宣傳內容",
        access: "權限管理",
      },
      addNew: "新增",
      applicant: "申請人",
      animal: "動物",
      phone: "電話",
      date: "日期",
      status: "狀態",
      supporters: "支持者紀錄",
      applicationsMovedTitle: "領養申請已移至協調員工作流程",
      applicationsMovedDescription:
        "請使用協調員個案列表處理申請審核、狀態變更、動物配對、跟進及完成領養。",
      openAdoptionCases: "開啟領養個案",
      sponsorViewAnimals: "動物列表",
      sponsorViewPledges: "承諾審核",
    },
    table: {
      search: "搜尋名字...",
      photo: "照片",
      name: "名字",
      gender: "性別",
      age: "年齡",
      status: "狀態",
      actions: "操作",
    },
    form: {
      addTitle: "新增動物",
      editTitle: "編輯：",
      notFound: "找不到此動物",
      chineseGroup: "中文內容",
      englishGroup: "English content",
      adminGroup: "管理資料",
      chineseName: "名字 *",
      englishName: "English name",
      type: "類別 *",
      gender: "性別 *",
      status: "狀態 *",
      chineseAge: "估計年齡",
      englishAge: "Age",
      chineseNotes: "備注標籤",
      englishNotes: "Notes tag",
      chineseDescription: "描述",
      englishDescription: "Description",
      photo: "照片",
      imageAlt: "現有動物照片",
      saveError: "儲存失敗",
      uploadError: "圖片上載失敗",
      namePlaceholder: "如：蝦米",
      agePlaceholder: "如：6歲 / 4個月",
      notesPlaceholder: "如：親人、BB一對",
      descriptionPlaceholder: "寫下性格、健康情況或領養注意事項",
      englishNamePlaceholder: "e.g. Hami",
      englishAgePlaceholder: "e.g. 6 years / 4 months",
      englishNotesPlaceholder: "e.g. Friendly, bonded pair",
      englishDescriptionPlaceholder: "Write temperament, health notes or adoption details",
      errors: {
        name: "請填寫名字",
        age: "請填寫年齡",
      },
    },
    animalType: {
      cat: "貓",
      dog: "狗",
      sponsor: "助養",
    },
    gender: {
      female: "母",
      male: "公",
    },
    animalStatus: {
      available: "可領養",
      adopted: "已領養",
      fostered: "暫托中",
    },
    applicationStatus: {
      pending: "待處理",
      approved: "已批准",
      rejected: "已拒絕",
    },
  },
  en: {
    common: {
      appTitle: "HKSCDA Admin",
      chinese: "中文",
      english: "English",
      loading: "Loading...",
      save: "Save",
      saving: "Saving...",
      cancel: "Cancel",
      logout: "Sign out",
      edit: "Edit",
      delete: "Delete",
      confirm: "Confirm",
      noResults: "No results",
      add: "Add",
      workflow: "Workflow",
    },
    nav: {
      cat: "Cats",
      dog: "Dogs",
      sponsor: "Sponsorship",
      applications: "Applications",
      payments: "Payments",
      supporters: "Supporters",
      volunteers: "Volunteers",
      content: "Content",
      access: "Access management",
    },
    navGroups: {
      animals: "Animal management",
      adoptions: "Adoption management",
      volunteers: "Volunteers and internships",
      donations: "Donations and sponsorship",
      promotion: "Website content",
      system: "System settings",
    },
    navSections: {
      daily: "Daily work",
      administration: "Administration",
      setup: "Setup",
    },
    navItems: EN_NAV_ITEMS,
    layout: {
      taskOverview: "Task overview",
      actionCenter: "Action Center",
      languageToggle: "Interface language",
      quickNav: {
        trigger: "Quick jump",
        title: "Quick jump",
        hint: "Search tasks, pages, settings or records (records need at least 2 characters). Use the arrow keys and press Enter.",
        placeholder: "Search tasks, pages, settings or records…",
        noResults: "No matching tasks, pages, settings or records",
        close: "Close quick jump",
        doNextHeading: "Do next",
        reviewHeading: "Review",
        settingsHeading: "Settings",
        savedHeading: "Saved views",
        pendingHeading: "Work waiting",
        pinnedHeading: "Pinned views",
        recentHeading: "Recently opened",
        shortcutsHeading: "Shortcuts",
        pagesHeading: "All pages",
        recordHeading: "Records",
        recordSearching: "Searching records…",
        recordUnavailable: "Record search is temporarily unavailable; pages and queues still work.",
        recordMinimumHint:
          "Type at least 2 characters to search cases, animals, content and related records.",
        recordKinds: {
          adoption_case: "Adoption case",
          animal: "Animal",
          content: "Content",
          supporter: "Supporter",
          volunteer: "Volunteer",
        },
        pendingCount: (count: number) =>
          count === 1 ? "1 item waiting" : `${count} items waiting`,
        countUnavailable: "Count unavailable",
        pendingUnavailable: "Task counts are temporarily unavailable; page navigation still works.",
        taskMeta: "All workspaces",
        actionCenterMeta: "Bulk actions and undo",
        shortcut: "Ctrl / ⌘ K",
        shortcuts: {
          addAnimal: "Add animal",
          manualIntake: "Manual intake",
          addContent: "Add content",
        },
      },
      collapseSidebar: "Collapse sidebar",
      expandSidebar: "Expand sidebar",
      openMenu: "Open menu",
      primaryNavigation: "Admin primary navigation",
      workspaceNavigation: "Workspace navigation",
      workspacePages: "Workspace pages",
      breadcrumb: "Breadcrumb",
      documentTitleSuffix: "HKSCDA admin",
    },
    login: {
      subtitle: "Admin sign in",
      email: "Email",
      password: "Password",
      submit: "Sign in",
      loading: "Signing in...",
      error: "Email or password is incorrect",
      rateLimited: "Too many sign-in attempts. Wait a minute and try again.",
      unavailable: "Sign-in is temporarily unavailable. Please try again later.",
      noAdminAccess:
        "This account has no admin access or has been disabled. Contact an admin if you need help.",
      forgotPassword: "Forgot password?",
      resetTitle: "Reset password",
      emailRequired: "Enter your email address.",
      emailFormat: "Enter an address in the format name@example.org.",
      passwordRequired: "Enter your password.",
      resetInstructions: "Enter your admin email and we will send you a reset link.",
      sendResetLink: "Send reset link",
      sendingResetLink: "Sending...",
      resetSent: "If an account exists for that email, you will receive a password reset link.",
      backToLogin: "Back to sign in",
      resetError: "We could not send a reset link. Please try again later.",
      updateError: "We could not update your password. Please try again later.",
      newPassword: "New password",
      confirmPassword: "Confirm new password",
      updatePassword: "Update password",
      updatingPassword: "Updating...",
      passwordTooShort: "Password must be at least 8 characters.",
      passwordMismatch: "The passwords do not match.",
      passwordUnchanged: "Choose a password that differs from your current password.",
      invalidRecoveryLink: "This reset link is invalid or has expired. Please request a new one.",
      passwordUpdated: "Your password has been updated. Sign in with your new password.",
      setPasswordTitle: "Set your password",
      setPasswordInstructions:
        "Set a password for your admin account, then sign in with your email and the new password.",
      setPasswordSubmit: "Set password",
      setPasswordSaving: "Saving...",
      invalidInviteLink:
        "This invitation link is invalid or has expired. Ask an admin to resend the invitation.",
    },
    dashboard: {
      title: {
        cat: "Cats",
        dog: "Dogs",
        sponsor: "Sponsorship animals",
        applications: "Adoption applications",
        payments: EN_NAV_ITEMS.payments,
        supporters: "Supporters",
        volunteers: "Volunteer activities",
        content: "Content",
        access: "Access management",
      },
      addNew: "Add new",
      applicant: "Applicant",
      animal: "Animal",
      phone: "Phone",
      date: "Date",
      status: "Status",
      supporters: "Supporter records",
      applicationsMovedTitle: "Adoption applications moved to coordinator workflow",
      applicationsMovedDescription:
        "Use the coordinator case list for application review, status changes, animal matches, follow-ups and finalisation.",
      openAdoptionCases: "Open adoption cases",
      sponsorViewAnimals: "Animal list",
      sponsorViewPledges: "Pledge review",
    },
    table: {
      search: "Search by name...",
      photo: "Photo",
      name: "Name",
      gender: "Gender",
      age: "Age",
      status: "Status",
      actions: "Actions",
    },
    form: {
      addTitle: "Add animal",
      editTitle: "Edit: ",
      notFound: "Animal not found. Go back to the animal list and choose another animal.",
      chineseGroup: "Chinese content",
      englishGroup: "English content",
      adminGroup: "Admin details",
      chineseName: "Chinese name *",
      englishName: "English name",
      type: "Type *",
      gender: "Gender *",
      status: "Status *",
      chineseAge: "Estimated age",
      englishAge: "Age",
      chineseNotes: "Chinese notes tag",
      englishNotes: "Notes tag",
      chineseDescription: "Chinese description",
      englishDescription: "Description",
      photo: "Photo",
      imageAlt: "Current animal photo",
      saveError: "Could not save. Check the form and try again.",
      uploadError: "Could not upload the image. Try again.",
      namePlaceholder: "The animal's name in Chinese",
      agePlaceholder: "Enter an estimate if the birthday is unknown",
      notesPlaceholder: "Short tags in Chinese, e.g. friendly, bonded pair",
      descriptionPlaceholder: "Write temperament, health notes or adoption details in Chinese",
      englishNamePlaceholder: "e.g. Hami",
      englishAgePlaceholder: "e.g. 6 years / 4 months",
      englishNotesPlaceholder: "e.g. Friendly, bonded pair",
      englishDescriptionPlaceholder: "Write temperament, health notes or adoption details",
      errors: {
        name: "Enter the Chinese name",
        age: "Enter the Chinese age",
      },
    },
    animalType: {
      cat: "Cat",
      dog: "Dog",
      sponsor: "Sponsor",
    },
    gender: {
      female: "Female",
      male: "Male",
    },
    animalStatus: {
      available: "Available",
      adopted: "Adopted",
      fostered: "Fostered",
    },
    applicationStatus: {
      pending: "Pending",
      approved: "Approved",
      rejected: "Rejected",
    },
  },
});
