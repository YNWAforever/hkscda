import { defineAdminCopy } from "../i18n/copy";
import { formatAdminNumber, pluralCount } from "../i18n/format";

/**
 * Copy for the payments page: the payment list and its filters, the receipt actions, the
 * mark-as-received dialog and the failed receipt and notification jobs. The bank statement
 * panels are in `bankCopy.ts`.
 */

const ZH_FINANCE_ACTIONS: Record<string, string> = {
  "payment.mark_received": "標記已收款",
  "receipt.issue": "發收條",
  "receipt.void": "作廢收條",
};
const EN_FINANCE_ACTIONS: Record<string, string> = {
  "payment.mark_received": "Marked as received",
  "receipt.issue": "Receipt issued",
  "receipt.void": "Receipt voided",
};
/**
 * The English names of the donation purposes, shared with the supporter pages, which show the
 * same purposes. Chinese names them differently on each page, so only English shares this.
 */
export const DONATION_PURPOSE_NAMES_EN: Record<string, string> = {
  general: "General",
  medical: "Medical",
  sponsor: "Sponsorship",
};
const DONATION_PURPOSE_NAMES_ZH: Record<string, string> = {
  general: "一般捐款",
  medical: "醫療",
  sponsor: "助養",
};

/** The English for the status a delivery job reports after a retry. */
const EN_JOB_STATUSES: Record<string, string> = {
  pending: "pending",
  processing: "processing",
  retryable: "can be retried",
  attention_required: "needs manual action",
  complete: "complete",
  not_required: "not required",
};

/** The payments page. */
export const paymentsCopy = defineAdminCopy({
  zh: {
    summary: {
      awaitingReconcile: "待確認手動收款",
      awaitingReceipt: "待發收條",
      confirmedAmount: "已確認金額",
    },
    allStatuses: "全部狀態",
    allMethods: "全部方式",
    tableLabel: "收款紀錄",
    paymentStatus: {
      pending: "待確認",
      succeeded: "已確認",
      failed: "失敗",
      refunded: "已退款",
    },
    providerNames: {
      stripe: "Stripe",
      paypal: "PayPal",
      cod: "AlipayHK（COD）",
      soepay: "Soepay",
      fps: "FPS",
      payme: "PayMe",
      manual: "Manual",
    },
    searchPlaceholder: "搜尋姓名 / 電郵 / 參考",
    statusFilterLabel: "收款狀態篩選",
    providerFilterLabel: "收款方式篩選",
    createdFromLabel: "建立日期（起）",
    createdToLabel: "建立日期（迄）",
    filterLabels: {
      search: "搜尋",
      status: "收款狀態",
      provider: "收款方式",
      createdFrom: "建立日期（起）",
      createdTo: "建立日期（迄）",
    },
    sortLabel: "排序",
    sortOptions: {
      created_at: "建立時間",
      received_at: "收款時間",
      amount_cents: "金額",
    },
    sortDirectionLabel: "排序方向",
    newestFirst: "新至舊",
    oldestFirst: "舊至新",
    highestFirst: "高至低",
    lowestFirst: "低至高",
    rowsPerPage: "每頁列數",
    pageJumpLabel: "跳至頁數",
    goToPage: "前往",
    showFilters: "顯示篩選",
    hideFilters: "收起篩選",
    filtersHeading: "篩選及排序",
    moreActions: "更多操作",
    moreActionsShort: "更多",
    moreActionsFor: (name: string) => `${name} 的更多操作`,
    receivedAt: (value: string) => `收款時間：${value}`,
    bankReferenceLabel: "銀行參考",
    summaryFilterHint: "按此篩選列表",
    summaryActiveFilter: "已套用此篩選",
    exportFailed: "匯出失敗",
    columns: {
      supporter: "捐款人",
      provider: "方式",
      amount: "金額",
      purpose: "用途",
      reference: "參考",
      status: "收款狀態",
      receipt: "收條",
      created: "建立時間",
      details: "收款詳情",
      statusAndReceipt: "狀態／收條",
      actions: "操作",
    },
    refundedLine: (refunded: string, net: string) => `已退款 ${refunded} · 實收 ${net}`,
    purposeLabel: (purpose: string) => DONATION_PURPOSE_NAMES_ZH[purpose] ?? purpose,
    purposeWithNote: (purpose: string, note: string) =>
      `${DONATION_PURPOSE_NAMES_ZH[purpose] ?? purpose} · 其他用途：${note}`,
    receiptIssued: (receiptNo: string) => `已發 ${receiptNo}`,
    receiptAwaiting: "待發收條",
    receiptVoided: "已作廢",
    issueReceipt: "發收條",
    downloadReceipt: "下載收據",
    publishReceipt: "核對後發布",
    publishFailed: (receiptNo: string) =>
      `未能確認收條 ${receiptNo} 是否已發布。請重新整理並核對收條狀態。`,
    receiptPendingReview: "待核對",
    downloadFailed: "無法準備收據下載，請稍後再試或檢查收據是否已產生 PDF。",
    voidReceipt: "作廢收條",
    confirmVoid: (receiptNo: string) => `確定作廢收條 ${receiptNo}？`,
    noPayments: "沒有收款紀錄",
    searchTooBroad: (limit: number) =>
      `符合這個搜尋的紀錄超過 ${formatAdminNumber(limit, "zh")} 筆，請輸入更具體的姓名、電郵或參考，或先篩選收款狀態或方式。`,
    range: (start: number, end: number, total: number) => `${start}-${end} / ${total}`,
    pageIndicator: (page: number, totalPages: number) => `${page} / ${totalPages}`,
    previousPage: "上一頁收款紀錄",
    nextPage: "下一頁收款紀錄",
    activityTitle: "最近收款活動",
    toolsHeading: "對帳及匯入工具",
    toolsSummary: "銀行對帳檔預覽、收條／通知失敗工作及匯入外部捐款。",
    noActivity: "暫無活動紀錄。",
    system: "系統",
    financeAction: (action: string) => ZH_FINANCE_ACTIONS[action] ?? action,
  },
  en: {
    summary: {
      awaitingReconcile: "Manual payments to confirm",
      awaitingReceipt: "Receipts to issue",
      confirmedAmount: "Confirmed amount",
    },
    allStatuses: "All statuses",
    allMethods: "All methods",
    tableLabel: "Payment records",
    paymentStatus: {
      pending: "Pending",
      succeeded: "Confirmed",
      failed: "Failed",
      refunded: "Refunded",
    },
    providerNames: {
      stripe: "Stripe",
      paypal: "PayPal",
      cod: "AlipayHK (COD)",
      soepay: "Soepay",
      fps: "FPS",
      payme: "PayMe",
      manual: "Manual",
    },
    searchPlaceholder: "Search name, email or reference",
    statusFilterLabel: "Filter by payment status",
    providerFilterLabel: "Filter by payment method",
    createdFromLabel: "Record created from",
    createdToLabel: "Record created to",
    filterLabels: {
      search: "Search",
      status: "Payment status",
      provider: "Method",
      createdFrom: "Created from",
      createdTo: "Created to",
    },
    sortLabel: "Sort payments",
    sortOptions: {
      created_at: "Record created",
      received_at: "Received at",
      amount_cents: "Amount",
    },
    sortDirectionLabel: "Sort direction",
    newestFirst: "Newest first",
    oldestFirst: "Oldest first",
    highestFirst: "Highest first",
    lowestFirst: "Lowest first",
    rowsPerPage: "Rows per page",
    pageJumpLabel: "Go to page number",
    goToPage: "Go",
    showFilters: "Show filters",
    hideFilters: "Hide filters",
    filtersHeading: "Filters and sorting",
    moreActions: "More actions",
    moreActionsShort: "More",
    moreActionsFor: (name: string) => `More actions for ${name}`,
    receivedAt: (value: string) => `Received: ${value}`,
    bankReferenceLabel: "Bank reference",
    summaryFilterHint: "Select to filter the list",
    summaryActiveFilter: "Filter applied",
    exportFailed: "Could not export. Try again.",
    columns: {
      supporter: "Donor",
      provider: "Method",
      amount: "Amount",
      purpose: "Purpose",
      reference: "Reference",
      status: "Payment status",
      receipt: "Receipt",
      created: "Record created",
      details: "Payment details",
      statusAndReceipt: "Status and receipt",
      actions: "Actions",
    },
    refundedLine: (refunded: string, net: string) => `Refunded ${refunded} · Net received ${net}`,
    purposeLabel: (purpose: string) => DONATION_PURPOSE_NAMES_EN[purpose] ?? purpose,
    purposeWithNote: (purpose: string, note: string) =>
      `${DONATION_PURPOSE_NAMES_EN[purpose] ?? purpose} · Other purpose: ${note}`,
    receiptIssued: (receiptNo: string) => `Issued ${receiptNo}`,
    receiptAwaiting: "Receipt to issue",
    receiptVoided: "Voided",
    issueReceipt: "Issue receipt",
    downloadReceipt: "Download receipt",
    publishReceipt: "Publish to donor",
    publishFailed: (receiptNo: string) =>
      `Could not confirm publication of receipt ${receiptNo}. Refresh and check its status.`,
    receiptPendingReview: "Awaiting check",
    downloadFailed: "The receipt download could not be prepared; check that the receipt has a PDF.",
    voidReceipt: "Void receipt",
    confirmVoid: (receiptNo: string) => `Void receipt ${receiptNo}?`,
    noPayments: "No payment records",
    searchTooBroad: (limit: number) =>
      `This search matches more than ${formatAdminNumber(limit, "en")} records. Enter a more specific name, email or reference, or filter by payment status or method first.`,
    range: (start: number, end: number, total: number) =>
      `${formatAdminNumber(start, "en")}-${formatAdminNumber(end, "en")} of ${formatAdminNumber(total, "en")}`,
    pageIndicator: (page: number, totalPages: number) => `Page ${page} of ${totalPages}`,
    previousPage: "Previous page of payments",
    nextPage: "Next page of payments",
    activityTitle: "Recent payment activity",
    toolsHeading: "Reconcile and import tools",
    toolsSummary:
      "Bank statement preview, failed receipt and notification jobs, and external donation imports.",
    noActivity: "No activity yet.",
    system: "System",
    financeAction: (action: string) => EN_FINANCE_ACTIONS[action] ?? action,
  },
});

/** The dialog that marks a manual payment as received. */
export const reconcileDialogCopy = defineAdminCopy({
  zh: {
    title: "標記已收款",
    referenceLabel: "銀行 / PayMe / FPS 參考編號",
    referencePlaceholder: "例如 FPS-20260630-001",
    deliveryWarning:
      "收款及稽核已記錄；收條或電郵工作尚未完成。可重試或到待處理工作檢查，不要再次入帳。",
    close: "關閉",
    cancel: "取消",
    retry: "重試收條及電郵",
    processing: "處理中…",
    confirm: "確認收款",
  },
  en: {
    title: "Mark as received",
    referenceLabel: "Bank, PayMe or FPS reference",
    referencePlaceholder: "For example, FPS-20260630-001",
    deliveryWarning:
      "The payment and its audit record are saved, but the receipt or email job is not finished. Retry it or check the failed jobs. Do not credit the payment again.",
    close: "Close",
    cancel: "Cancel",
    retry: "Retry receipt and email",
    processing: "Processing…",
    confirm: "Confirm payment",
  },
});

/** The list of failed receipt and notification jobs. */
export const deliveryWorklistCopy = defineAdminCopy({
  zh: {
    heading: "收條／通知失敗工作",
    intro:
      "只顯示既有失敗工作。只有付款仍成功入帳才可重試；請先核對付款及收件資料。此清單不會自動補發、重新入帳、退款或作廢收條。",
    loading: "正在讀取工作…",
    summary: (total: number) => `需處理工作 ${total} 項；每頁最多 25 項。`,
    regionLabel: "收條及通知工作表格",
    caption: (page: number) => `收條及通知工作第 ${page} 頁`,
    columns: {
      job: "工作／付款",
      status: "狀態／嘗試",
      reason: "失敗原因",
      actions: "操作",
    },
    job: (id: string) => `工作 ${id}`,
    payment: (id: string) => `付款 ${id}`,
    created: (at: string) => `建立：${at}`,
    needsManual: "需人工處理",
    canRetry: "可重試",
    attempts: (count: number) => `已嘗試 ${count} 次`,
    nextAttempt: (at: string) => `下次：${at}`,
    retryJob: "重試此工作",
    paymentChanged: "付款狀態已變更，不能重試",
    noJobs: "目前沒有失敗工作。",
    navLabel: "送達工作分頁",
    previous: "上一頁",
    next: "下一頁",
    pageOf: (page: number, totalPages: number) => `第 ${page} / ${totalPages} 頁`,
    latestStatus: (status: string) => `工作最新狀態：${status}。付款記錄不會重複入帳。`,
    retryUnconfirmed: "未能確認重試結果；請按最新清單核對，勿假定工作未執行。",
    confirmRetry: "確認重試這一筆既有收條及確認電郵工作？請先核對付款及收件資料。",
  },
  en: {
    heading: "Failed receipt and notification jobs",
    intro:
      "Only existing failed jobs are listed. A job can be retried only while its payment is still credited, so check the payment and the recipient details first. This list never resends automatically, credits a payment again, refunds or voids a receipt.",
    loading: "Loading jobs…",
    summary: (total: number) => `${pluralCount(total, "job")} to handle. Up to 25 per page.`,
    regionLabel: "Receipt and notification jobs table",
    caption: (page: number) => `Receipt and notification jobs, page ${page}`,
    columns: {
      job: "Job / payment",
      status: "Status / attempts",
      reason: "Failure reason",
      actions: "Actions",
    },
    job: (id: string) => `Job ${id}`,
    payment: (id: string) => `Payment ${id}`,
    created: (at: string) => `Created: ${at}`,
    needsManual: "Needs manual action",
    canRetry: "Can retry",
    attempts: (count: number) => `Tried ${pluralCount(count, "time")}`,
    nextAttempt: (at: string) => `Next attempt: ${at}`,
    retryJob: "Retry this job",
    paymentChanged: "The payment status has changed, so this job cannot be retried",
    noJobs: "There are no failed jobs.",
    navLabel: "Delivery jobs pagination",
    previous: "Previous",
    next: "Next",
    pageOf: (page: number, totalPages: number) => `Page ${page} of ${totalPages}`,
    latestStatus: (status: string) =>
      `Latest job status: ${EN_JOB_STATUSES[status] ?? status.replaceAll("_", " ")}. The payment will not be credited again.`,
    retryUnconfirmed:
      "Could not confirm the retry result. Check the latest list, and do not assume the job did not run.",
    confirmRetry:
      "Retry this existing receipt and acknowledgement email job? Check the payment and the recipient details first.",
  },
});
