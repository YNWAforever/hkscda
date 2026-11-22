export type SupporterLanguage = "zh-HK" | "en";

export const recoveryCopy = {
  "zh-HK": {
    title: "找回支持者紀錄",
    kicker: "支持者紀錄",
    description: "使用電郵驗證身份，以找回領養、助養及收條紀錄。",
    privacy: "如該電郵有關聯紀錄，請查看收件匣及垃圾郵件；我們不會在此頁確認帳戶是否存在。",
    sessionChecking: "正在驗證登入狀態…",
    email: "電郵地址",
    codeSent: (email: string) => `如該電郵可用，登入電郵會寄往 ${email}。`,
    code: "電郵驗證碼",
    captcha: "繼續前需完成人機驗證。",
    working: "處理中…",
    request: "取得登入電郵",
    verify: "驗證並繼續",
    startOver: "重新取得連結",
    errors: {
      unavailable: "驗證服務暫時無法使用，請聯絡職員協助。",
      request: "暫時無法處理，請稍後再試或聯絡職員。",
      verify: "驗證碼無效或已過期，請重新取得登入電郵。",
    },
  },
  en: {
    title: "Recover your supporter records",
    kicker: "Supporter records",
    description: "Verify your email to access your adoption, sponsorship and receipt records.",
    privacy:
      "If this email is linked to records, check your inbox and spam folder. This page does not confirm whether an account exists.",
    sessionChecking: "Checking your sign-in…",
    email: "Email address",
    codeSent: (email: string) =>
      `If this email can be used, a sign-in email will be sent to ${email}.`,
    code: "Email verification code",
    captcha: "Complete the human verification before continuing.",
    working: "Working…",
    request: "Send sign-in email",
    verify: "Verify and continue",
    startOver: "Request a new link",
    errors: {
      unavailable: "Email verification is temporarily unavailable. Please contact staff for help.",
      request: "We could not process your request. Please try again later or contact staff.",
      verify: "The verification code is invalid or has expired. Request a new sign-in email.",
    },
  },
};

export const portalCopy = {
  "zh-HK": {
    title: "我的紀錄",
    signOut: "退出",
    loading: "載入中…",
    empty: "未找到可安全關聯的紀錄。如曾提交申請或付款，請保留原有狀態連結並聯絡職員協助核對。",
    adoption: "領養申請",
    adoptionEntry: (date: string) => `個案建立於 ${date}。詳情請使用原有狀態連結。`,
    adoptionEmpty: "沒有可顯示的領養個案。",
    sponsorship: "助養",
    sponsorshipEmpty: "沒有可顯示的助養紀錄。",
    donations: "捐款與收條",
    donationsEmpty: "沒有可顯示的捐款紀錄。",
    receipt: (number: string) => `收條 ${number}`,
    download: "下載收條",
    preparing: "PDF 準備中，請聯絡職員。",
    preferences: "通訊偏好",
    marketing: "推廣電郵：",
    marketingStatus: { opt_in: "已同意", opt_out: "已退出", unknown: "未確認" },
    transactionMessages: "。交易收據及個案通知不受此推廣偏好控制。",
    preferenceConsent: "不會因登入而自動加入推廣名單。",
    optIn: "同意接收推廣電郵",
    optOut: "停止接收推廣電郵",
    errors: {
      records: "暫時無法載入紀錄，請稍後再試。",
      receipt: "收條暫時無法下載，請稍後再試或聯絡職員。",
      unlinked: "未找到可安全關聯的支持者紀錄，請聯絡職員核對通訊偏好。",
      preference: "暫時無法更新通訊偏好，請稍後再試。",
      signOut: "暫時未能退出，登入仍然有效。請重試或聯絡職員協助。",
    },
  },
  en: {
    title: "My records",
    signOut: "Sign out",
    loading: "Loading…",
    empty:
      "No records could be linked to this email. If you applied or donated before, keep your original status link and contact staff for help.",
    adoption: "Adoption applications",
    adoptionEntry: (date: string) =>
      `Application created on ${date}. Use the original status link for details.`,
    adoptionEmpty: "There are no adoption applications to display.",
    sponsorship: "Sponsorships",
    sponsorshipEmpty: "There are no sponsorship records to display.",
    donations: "Donations and receipts",
    donationsEmpty: "There are no donation records to display.",
    receipt: (number: string) => `Receipt ${number}`,
    download: "Download receipt",
    preparing: "The PDF is being prepared. Please contact staff for help.",
    preferences: "Communication preferences",
    marketing: "Marketing emails: ",
    marketingStatus: { opt_in: "Subscribed", opt_out: "Unsubscribed", unknown: "Not confirmed" },
    transactionMessages:
      ". This preference does not affect receipts or updates about your applications.",
    preferenceConsent: "Signing in does not subscribe you to marketing emails.",
    optIn: "Subscribe to marketing emails",
    optOut: "Unsubscribe from marketing emails",
    errors: {
      records: "We could not load your records. Please try again later.",
      receipt: "We could not download the receipt. Please try again later or contact staff.",
      unlinked:
        "No supporter records could be linked to this email. Contact staff to check your communication preferences.",
      preference: "We could not update your communication preferences. Please try again later.",
      signOut:
        "We could not sign you out. You are still signed in. Please try again or contact staff.",
    },
  },
};
