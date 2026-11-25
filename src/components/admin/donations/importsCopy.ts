import { defineAdminCopy } from "../i18n/copy";
import { formatAdminNumber, pluralCount } from "../i18n/format";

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
    notEligible: "不符合收據資格",
    downloadReceipts: "下載全部收據",
    prepareReceipts: "補開或修復收據",
    awaitingIssue: "待開立",
    voidReceipt: "已作廢",
    pdfMissing: "待補回 PDF",
    progress: {
      receipts: "正在準備收據…",
      archive: "正在下載收據及建立 ZIP…",
      rows: "正在讀取批次…",
      resume: "正在繼續匯入…",
    },
    importStates: { pending: "待匯入", failed: "匯入失敗", skipped: "已略過" },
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
      `本次已準備 ${formatAdminNumber(issued, "zh")} 張收據，${formatAdminNumber(ineligible, "zh")} 筆不符合資格，${formatAdminNumber(failed, "zh")} 筆失敗。`,
    receiptNumber: (value: string) => `收據編號：${value}`,
    receiptFailed: (code: string) => {
      switch (code) {
        case "pdf_render_failed":
          return "未能產生收據 PDF";
        case "pdf_upload_failed":
          return "未能上載收據 PDF";
        case "pdf_link_failed":
          return "PDF 已上載，但未能儲存收據檔案位置";
        case "storage_not_ready":
          return "收據儲存空間尚未建立";
        default:
          return `未能開立：${code}`;
      }
    },
    batchesHeading: "最近匯入批次",
    viewBatchRows: "查看各行結果",
    resumeBatch: (pending: number) => `繼續匯入（${formatAdminNumber(pending, "zh")} 行未處理）`,
    resumeResult: (imported: number, failed: number, remaining: number) =>
      remaining === 0
        ? `已繼續匯入：${formatAdminNumber(imported, "zh")} 筆成功，${formatAdminNumber(failed, "zh")} 筆失敗；這一批已全部處理。`
        : `已繼續匯入：${formatAdminNumber(imported, "zh")} 筆成功，${formatAdminNumber(failed, "zh")} 筆失敗；仍有 ${formatAdminNumber(remaining, "zh")} 行未處理，請再按「繼續匯入」。`,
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
      duplicate_file:
        "這個檔案之前已經匯入過，沒有寫入任何資料。如果那一批未完成，請在「最近匯入批次」按「繼續匯入」。",
      batch_not_found: "找不到這個匯入批次，請重新整理頁面。",
      nothing_to_import: "沒有可匯入的行。",
      batch_limit_exceeded: "這一批的總額超過 HK$5,000,000 上限，沒有寫入任何資料，請分批匯入。",
      forbidden: "只有財務或管理員可以匯入捐款。",
      schema_not_ready: "匯入資料表仍未建立，請先由職員套用資料庫 migration（20261122210000）。",
      storage_not_ready:
        "收據儲存空間（receipts bucket）未建立，請先由職員在 Supabase Storage 新增。",
      receipt_pdf_missing:
        "仍有合資格的捐款待開立收據或補回 PDF。請先按「補開或修復收據」，然後再下載。",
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
    notEligible: "Ineligible for a receipt",
    downloadReceipts: "Download all receipts",
    prepareReceipts: "Prepare missing receipts",
    awaitingIssue: "Awaiting issue",
    voidReceipt: "Voided",
    pdfMissing: "PDF needs repair",
    progress: {
      receipts: "Preparing receipts…",
      archive: "Downloading receipts and building ZIP…",
      rows: "Loading batch…",
      resume: "Resuming import…",
    },
    importStates: { pending: "Awaiting import", failed: "Import failed", skipped: "Skipped" },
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
      `Prepared ${formatAdminNumber(issued, "en")} receipts in this run, ${formatAdminNumber(ineligible, "en")} ineligible, ${formatAdminNumber(failed, "en")} failed.`,
    receiptNumber: (value: string) => `Receipt no.: ${value}`,
    receiptFailed: (code: string) => {
      switch (code) {
        case "pdf_render_failed":
          return "Could not generate the receipt PDF";
        case "pdf_upload_failed":
          return "Could not upload the receipt PDF";
        case "pdf_link_failed":
          return "PDF uploaded, but its file location could not be saved";
        case "storage_not_ready":
          return "Receipt storage bucket is missing";
        default:
          return `Not issued: ${code}`;
      }
    },
    batchesHeading: "Recent import batches",
    viewBatchRows: "View row outcomes",
    resumeBatch: (pending: number) =>
      `Resume import (${pluralCount(pending, "row")} not processed)`,
    resumeResult: (imported: number, failed: number, remaining: number) =>
      remaining === 0
        ? `Resumed: ${formatAdminNumber(imported, "en")} imported, ${formatAdminNumber(failed, "en")} failed; every row of this batch is now processed.`
        : `Resumed: ${formatAdminNumber(imported, "en")} imported, ${formatAdminNumber(failed, "en")} failed; ${pluralCount(remaining, "row")} still not processed. Select Resume import again.`,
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
      duplicate_file:
        "This file was imported before; nothing was written. If that batch did not finish, use Resume import under Recent import batches.",
      batch_not_found: "This import batch could not be found; refresh the page.",
      nothing_to_import: "No rows are ready to import.",
      batch_limit_exceeded:
        "This batch totals more than the HK$5,000,000 limit; nothing was written. Split the file.",
      forbidden: "Only finance or admin can import donations.",
      schema_not_ready:
        "The import tables are not installed yet; apply database migration 20261122210000 first.",
      storage_not_ready:
        "The receipt storage bucket (receipts) is missing; create it in Supabase Storage first.",
      receipt_pdf_missing:
        "This batch still needs receipts or PDFs. Prepare the missing receipts, then download again.",
      nothing_to_archive: "This batch has no issued receipts to download yet.",
      archive_too_large: "This batch has more receipts than one archive holds (120); split it.",
      failed: "The request failed; please try again.",
    },
  },
});
