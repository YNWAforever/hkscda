import { defineAdminCopy } from "../i18n/copy";

export const paymentsWorkspaceCopy = defineAdminCopy({
  zh: {
    heading: "收款",
    intro: "集中處理待確認收款、核對款項及使用財務工具。",
    navigation: "收款頁面",
    tabs: {
      exceptions: "待處理收款",
      records: "款項紀錄",
      tools: "財務工具",
    },
    relatedTools: "相關頁面",
    paymentMethods: "付款方式設定",
    sponsorships: "助養收款及配對",
    supporters: "支持者",
  },
  en: {
    heading: "Payments",
    intro: "Handle payment exceptions, reconcile payments and use finance tools in one place.",
    navigation: "Payments pages",
    tabs: {
      exceptions: "Exceptions",
      records: "Records",
      tools: "Tools",
    },
    relatedTools: "Related pages",
    paymentMethods: "Payment methods",
    sponsorships: "Sponsorship payments and matching",
    supporters: "Supporters",
  },
});
