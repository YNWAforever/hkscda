import { defineAdminCopy } from "../i18n/copy";

/**
 * Friendly English names for method codes. The stored `stripe` and `alipayhk`
 * codes power the Soepay credit-card and Alipay checkout paths respectively.
 */
const EN_METHOD_NAMES: Record<string, string> = {
  stripe: "Credit card (Soepay)",
  payme: "PayMe",
  fps: "FPS",
  paypal: "PayPal",
  alipayhk: "AlipayHK (Soepay)",
};

/**
 * Copy for the payment method settings screen. The state names (draft, in review and so on) are in
 * `cmsStateCopy`. The two errors of a failed save have always been English in the Chinese screen
 * and are kept as they were. `fieldErrors` are the messages under the create/edit draft form.
 */
export const paymentMethodsCopy = defineAdminCopy({
  zh: {
    title: "付款方式設定",
    loading: "載入付款方式設定中...",
    empty: "尚未建立任何付款方式設定",
    notPublic: "未公開",
    /** The method behind a setting, shown after its name: the stored code in Chinese, as before. */
    method: (code: string) => String(code),
    add: "新增付款方式設定",
    submit: "提交審批",
    withdraw: "撤回",
    approveAndPublish: "核准並發布",
    needsAnotherApprover: "需要由另一位財務或管理員核准",
    needsPublishingRole: "只有財務或管理員可以核准。",
    form: {
      newTitle: "新增付款方式設定",
      editTitle: "編輯付款方式設定",
      method: "付款方式",
      displayLabelZh: "中文顯示名稱",
      displayLabelEn: "英文顯示名稱",
      payableTo: "收款人",
      identifier: "付款識別碼",
      detailsHint: "轉數快及 PayMe 必須填寫收款人及付款識別碼；公開捐款頁會顯示這兩項資料。",
      sortOrder: "排序（0 最先）",
      isPubliclyVisible: "在捐款頁公開顯示",
      savedDraft: "已儲存草稿。",
      createdDraft: "已建立草稿。",
      save: "儲存草稿",
      saving: "儲存中...",
      cancel: "取消",
    },
    /**
     * The review block under a row: the whole instruction that publish would make public, so an
     * approver can check the destination before approving, and which version is being approved.
     */
    review: {
      zhLabel: "中文名稱",
      enLabel: "英文名稱",
      payableTo: "收款人",
      identifier: "付款識別碼",
      version: (version: number) => `版本 ${version}`,
      visibilityLabel: "公開狀態",
      visible: "公開顯示",
      hidden: "未公開",
      notSet: "未填寫",
      missingInstructions: "未填寫收款人或付款識別碼，公開捐款頁會停用此付款方式。",
      edit: "編輯草稿",
    },
    /** Messages under the create/edit draft fields, by the validation code. */
    fieldErrors: {
      required: "此欄必須填寫。",
      too_long: "此欄最多 80 字。",
      sort_order: "排序必須為 0 或以上的整數。",
    },
    /** What the screen says went wrong, by its code. */
    errors: {
      load_failed: "無法載入付款方式設定，請重新整理頁面。",
      conflict: "This configuration changed elsewhere. Reload before saving again.",
      save_failed: "Unable to save this configuration.",
    },
  },
  en: {
    title: "Payment method settings",
    loading: "Loading payment method settings...",
    empty: "No payment methods have been set up yet",
    notPublic: "Not public",
    method: (code: string) => EN_METHOD_NAMES[code] ?? String(code),
    add: "Add payment method setting",
    submit: "Submit for approval",
    withdraw: "Withdraw",
    approveAndPublish: "Approve and publish",
    needsAnotherApprover: "Another treasurer or administrator must approve this",
    needsPublishingRole: "Only a treasurer or administrator can approve this.",
    form: {
      newTitle: "Add payment method setting",
      editTitle: "Edit payment method setting",
      method: "Payment method",
      displayLabelZh: "Chinese display name",
      displayLabelEn: "English display name",
      payableTo: "Payable to",
      identifier: "Payment identifier",
      detailsHint:
        "FPS and PayMe need a payee and an identifier; the public donate page shows both.",
      sortOrder: "Order (0 first)",
      isPubliclyVisible: "Show on the public donate page",
      savedDraft: "Draft saved.",
      createdDraft: "Draft created.",
      save: "Save draft",
      saving: "Saving...",
      cancel: "Cancel",
    },
    review: {
      zhLabel: "Chinese name",
      enLabel: "English name",
      payableTo: "Payable to",
      identifier: "Payment identifier",
      version: (version: number) => `Version ${version}`,
      visibilityLabel: "Visibility",
      visible: "Publicly visible",
      hidden: "Not public",
      notSet: "Not set",
      missingInstructions:
        "No payee or identifier yet; the public donate page will disable this method.",
      edit: "Edit draft",
    },
    fieldErrors: {
      required: "This field is required.",
      too_long: "This field is limited to 80 characters.",
      sort_order: "Order must be a whole number of 0 or more.",
    },
    errors: {
      load_failed: "Could not load the payment method settings. Refresh the page.",
      conflict: "This configuration changed elsewhere. Reload the page before saving again.",
      save_failed: "Could not save this configuration. Check the details and try again.",
    },
  },
});
