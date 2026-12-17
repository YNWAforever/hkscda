import { defineAdminCopy } from "../i18n/copy";

export const paymentExceptionsCopy = defineAdminCopy({
  zh: {
    heading: "待處理收款",
    manual: "待確認手動收款",
    transfers: "未配對銀行轉帳",
    records: "所有收款記錄",
    manualEmpty: "沒有待確認的手動收款。",
    review: "核對收款",
    transferReview: "查看轉帳詳情",
    transferEmpty: "此銀行對帳檔沒有未配對轉帳。",
    transferIntro: "上載銀行對帳 CSV，查看沒有付款候選的轉帳。未配對結果只保留於這次預覽。",
    transferNext: "請核對轉帳憑證及付款參考，補正對帳檔後重新預覽。",
    allRows: "全部預覽結果",
    unmatched: "沒有付款候選",
    unmatchedCount: (count: number) => `未配對銀行轉帳（${count}）`,
    evidence: "請核對銀行收款紀錄後才確認入帳。",
    existingReference: (reference: string) => `已存銀行參考：${reference}`,
  },
  en: {
    heading: "Payment exceptions",
    manual: "Manual confirmations",
    transfers: "Unmatched transfers",
    records: "All payment records",
    manualEmpty: "No manual payments awaiting confirmation.",
    review: "Review payment",
    transferReview: "Review transfer details",
    transferEmpty: "No unmatched transfers in this statement.",
    transferIntro:
      "Upload a bank statement CSV to find transfers with no payment candidate. Unmatched rows are available for this preview.",
    transferNext:
      "Check the transfer evidence and payment reference, then correct the statement and run the preview again.",
    allRows: "All preview results",
    unmatched: "No payment candidate",
    unmatchedCount: (count: number) => `Unmatched transfers (${count})`,
    evidence: "Check the bank credit before confirming the payment.",
    existingReference: (reference: string) => `Saved bank reference: ${reference}`,
  },
});
