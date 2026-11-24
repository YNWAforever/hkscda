import { defineAdminCopy } from "../i18n/copy";
import { formatAdminNumber } from "../i18n/format";

/**
 * Copy for importing external donation exports (Give Asia, Alipay) and issuing the
 * receipts for the imported rows. Statuses mirror the server's preview codes so an
 * operator never sees a raw code.
 */
export const donationImportCopy = defineAdminCopy({
  zh: {
    heading: "匯入外部捐款",
    intro:
      "上載 Give Asia 或 Alipay 的捐款匯出檔，先預覽每一行，確認後才建立捐款紀錄。匯入的捐款可以逐批開立收據。",
    platform: "平台",
    platformGiveAsia: "Give Asia",
    platformAlipay: "Alipay",
    file: "匯出檔（CSV 或 Excel）",
    chooseFile: "選擇檔案",
    selectedFile: (name: string) => `已選擇：${name}`,
    fxRate: "匯率（1 外幣 = ? 港元）",
    fxRateHint: "只在檔案含非港元捐款時需要；同一批次用同一個匯率。",
    preview: "預覽",
    previewing: "正在預覽…",
    apply: "確認匯入",
    applying: "正在匯入…",
    issueReceipts: "開立收據",
    downloadReceipts: "下載全部收據",
    issuing: "正在開立…",
    summary: (
      total: number,
      importable: number,
      duplicates: number,
      invalid: number,
      totalHkd: string,
    ) =>
      `共 ${formatAdminNumber(total, "zh")} 行：${formatAdminNumber(importable, "zh")} 行可匯入、${formatAdminNumber(duplicates, "zh")} 行重複、${formatAdminNumber(invalid, "zh")} 行需修正；可匯入合計 ${totalHkd}。`,
    columns: {
      ordinal: "行",
      donationAt: "捐款時間",
      donor: "捐款人",
      amount: "原幣金額",
      hkd: "港幣金額",
      status: "狀態",
    },
    statuses: {
      ok: "可以匯入",
      duplicate_file: "整個檔案已匯入",
      duplicate_row: "重複匯入",
      already_imported: "已匯入",
      missing_email: "缺電郵",
      invalid_amount: "金額無效",
      invalid_date: "日期無效",
      unsupported_currency: "不支援貨幣",
      needs_fx_rate: "需要匯率",
      amount_out_of_range: "金額超出範圍",
    },
    applyResult: (imported: number, failed: number) =>
      `已匯入 ${formatAdminNumber(imported, "zh")} 筆捐款，${formatAdminNumber(failed, "zh")} 筆失敗。`,
    receiptResult: (issued: number, ineligible: number, failed: number) =>
      `已開立 ${formatAdminNumber(issued, "zh")} 張收據，${formatAdminNumber(ineligible, "zh")} 筆未達港幣 100 元，${formatAdminNumber(failed, "zh")} 筆失敗。`,
    receiptNumber: (value: string) => `收據編號：${value}`,
    receiptFailed: (code: string) => `未能開立：${code}`,
    receiptIneligible: "未達港幣 100 元，不能開立收據",
    batchesHeading: "最近匯入批次",
    batchesEmpty: "尚未有匯入批次。",
    batchColumns: {
      file: "檔案",
      platform: "平台",
      rows: "行數",
      imported: "已匯入",
      created: "建立時間",
    },
    confirmApply: "確認後會即時建立捐款紀錄，並寫入審計紀錄。要繼續嗎？",
    fileTooLarge: "檔案超過 2 MB，請先分割。",
    errors: {
      invalid_file: "無法讀取這個檔案，請確認是 Give Asia 或 Alipay 的匯出檔。",
      platform_mismatch: "這個檔案不屬於所選平台。",
      duplicate_file: "這個檔案之前已經匯入過，沒有寫入任何資料。",
      nothing_to_import: "沒有可匯入的行。",
      forbidden: "只有財務或管理員可以匯入捐款。",
      schema_not_ready: "匯入資料表仍未建立，請先由職員套用資料庫 migration（20261122210000）。",
      storage_not_ready:
        "收據儲存空間（receipts bucket）未建立，請先由職員在 Supabase Storage 新增。",
      nothing_to_archive: "這一批仍未有任何已開立收據可以下載。",
      archive_too_large: "這批收據數量超過單次下載上限（120 張），請分批處理。",
      failed: "處理失敗，請稍後再試。",
    },
  },
  en: {
    heading: "Import external donations",
    intro:
      "Upload a Give Asia or Alipay donation export, preview every row, and only then create the donations. Imported donations can be receipted in batches.",
    platform: "Platform",
    platformGiveAsia: "Give Asia",
    platformAlipay: "Alipay",
    file: "Export file (CSV or Excel)",
    chooseFile: "Choose file",
    selectedFile: (name: string) => `Selected: ${name}`,
    fxRate: "Rate (1 foreign unit = ? HKD)",
    fxRateHint: "Only needed when the file has non-HKD gifts; one rate applies to the whole batch.",
    preview: "Preview",
    previewing: "Previewing…",
    apply: "Confirm import",
    applying: "Importing…",
    issueReceipts: "Issue receipts",
    downloadReceipts: "Download all receipts",
    issuing: "Issuing…",
    summary: (
      total: number,
      importable: number,
      duplicates: number,
      invalid: number,
      totalHkd: string,
    ) =>
      `${formatAdminNumber(total, "en")} rows: ${formatAdminNumber(importable, "en")} ready, ${formatAdminNumber(duplicates, "en")} duplicate, ${formatAdminNumber(invalid, "en")} to fix; ${totalHkd} in ready gifts.`,
    columns: {
      ordinal: "Row",
      donationAt: "Donation time",
      donor: "Donor",
      amount: "Original amount",
      hkd: "HK$ amount",
      status: "Status",
    },
    statuses: {
      ok: "Ready to import",
      duplicate_file: "File already imported",
      duplicate_row: "Duplicate",
      already_imported: "Already imported",
      missing_email: "Email missing",
      invalid_amount: "Invalid amount",
      invalid_date: "Invalid date",
      unsupported_currency: "Unsupported currency",
      needs_fx_rate: "Needs a rate",
      amount_out_of_range: "Amount out of range",
    },
    applyResult: (imported: number, failed: number) =>
      `Imported ${formatAdminNumber(imported, "en")} donations, ${formatAdminNumber(failed, "en")} failed.`,
    receiptResult: (issued: number, ineligible: number, failed: number) =>
      `Issued ${formatAdminNumber(issued, "en")} receipts, ${formatAdminNumber(ineligible, "en")} below HK$100, ${formatAdminNumber(failed, "en")} failed.`,
    receiptNumber: (value: string) => `Receipt no.: ${value}`,
    receiptFailed: (code: string) => `Not issued: ${code}`,
    receiptIneligible: "Below HK$100, so no receipt can be issued",
    batchesHeading: "Recent import batches",
    batchesEmpty: "No batches yet.",
    batchColumns: {
      file: "File",
      platform: "Platform",
      rows: "Rows",
      imported: "Imported",
      created: "Created",
    },
    confirmApply: "Confirming creates the donation records and writes audit rows. Continue?",
    fileTooLarge: "The file is larger than 2 MB; split it first.",
    errors: {
      invalid_file: "This file could not be read as a Give Asia or Alipay export.",
      platform_mismatch: "The file does not belong to the selected platform.",
      duplicate_file: "This file was imported before; nothing was written.",
      nothing_to_import: "No rows are ready to import.",
      forbidden: "Only finance or admin can import donations.",
      schema_not_ready:
        "The import tables are not installed yet; apply database migration 20261122210000 first.",
      storage_not_ready:
        "The receipt storage bucket (receipts) is missing; create it in Supabase Storage first.",
      nothing_to_archive: "This batch has no issued receipts to download yet.",
      archive_too_large: "This batch has more receipts than one archive holds (120); split it.",
      failed: "The request failed; please try again.",
    },
  },
});
