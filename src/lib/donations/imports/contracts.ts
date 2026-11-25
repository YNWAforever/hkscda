/** Wire shapes for the admin donation import endpoints. Types only, so the panel can import them. */
import type { ImportPlatform } from "./profiles";
import type { PreviewStatus, PreviewSummary } from "./preview";

export type ImportPreviewResponse = {
  sha256: string;
  fileName: string;
  platform: ImportPlatform;
  fxRate: number | null;
  duplicateFile: boolean;
  rows: Array<{
    ordinal: number;
    donorName: string | null;
    donorEmail: string | null;
    providerRef: string | null;
    amountCents: number | null;
    currency: string | null;
    hkdCents: number | null;
    donationAt: string | null;
    status: PreviewStatus;
  }>;
  summary: PreviewSummary;
};

export type ImportApplyResponse = {
  batchId: string;
  sha256: string;
  importedCount: number;
  failedCount: number;
  rows: Array<{
    ordinal: number;
    rowId: string;
    status: "imported" | "failed";
    donationId: string | null;
    errorCode: string | null;
  }>;
};

/** One resume call: the rows it recorded and how many of the batch are still pending. */
export type ImportResumeResponse = {
  batchId: string;
  importedCount: number;
  failedCount: number;
  remainingCount: number;
  rows: ImportApplyResponse["rows"];
};

export type ImportReceiptsResponse = {
  batchId: string;
  issuedCount: number;
  ineligibleCount: number;
  failedCount: number;
  rows: Array<{
    rowId: string;
    ordinal: number;
    status: "issued" | "ineligible" | "failed";
    receiptNo: string | null;
    errorCode: string | null;
  }>;
};

export type ImportBatchSummary = {
  id: string;
  platform: string;
  file_name: string;
  row_count: number;
  imported_count: number;
  status: string;
  fx_rate: number | null;
  created_at: string;
  /** Rows still `pending` (an apply that stopped partway); the panel offers a resume. */
  pending_count: number;
};

export type ImportBatchesResponse = { batches: ImportBatchSummary[] };

export type ImportBatchRowView = {
  id: string;
  ordinal: number;
  donorName: string | null;
  amountCents: number | null;
  status: "pending" | "imported" | "skipped" | "failed";
  errorCode: string | null;
  donationId: string | null;
  receiptNo: string | null;
  receiptStatus: "issued" | "void" | null;
  eligible: boolean;
  hasPdf: boolean;
};

export type ImportBatchRowsResponse = { batchId: string; rows: ImportBatchRowView[] };

export type ReceiptArchiveFiles = { files: Array<{ name: string; url: string }> };
