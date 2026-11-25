import type { ImportPreviewResponse } from "../../../lib/donations/imports/contracts";
import type { donationImportCopy } from "./importsCopy";

export type ImportErrorKey = keyof (typeof donationImportCopy)["zh"]["errors"];

/**
 * The confirm request for the preview the treasurer approved. Platform and FX rate come from the
 * preview, never from the form: editing the rate after previewing used to import the USD rows at
 * the new, unreviewed rate.
 */
export function importApplyRequest(
  preview: Pick<ImportPreviewResponse, "platform" | "fxRate" | "rows">,
  file: { fileName: string; contentBase64: string },
) {
  return {
    platform: preview.platform,
    fileName: file.fileName,
    contentBase64: file.contentBase64,
    fxRate: preview.fxRate,
    ordinals: preview.rows.filter((row) => row.status === "ok").map((row) => row.ordinal),
  };
}

export function errorKeyFromResponse(status: number, code: string | null): ImportErrorKey {
  if (status === 401 || status === 403) return "forbidden";
  if (code === "schema_not_ready") return "schema_not_ready";
  if (code === "storage_not_ready") return "storage_not_ready";
  if (code === "receipt_pdf_missing") return "receipt_pdf_missing";
  if (code === "nothing_to_archive") return "nothing_to_archive";
  if (code === "archive_too_large") return "archive_too_large";
  if (code === "duplicate_file") return "duplicate_file";
  if (code === "batch_not_found" || status === 404) return "batch_not_found";
  if (code === "nothing_to_import") return "nothing_to_import";
  if (code === "batch_limit_exceeded") return "batch_limit_exceeded";
  if (code === "platform_mismatch") return "platform_mismatch";
  if (code === "unrecognised_layout" || code === "unreadable_file" || code === "empty_file")
    return "invalid_file";
  return "failed";
}
