/**
 * Receipt PDFs are stored in a Supabase Storage bucket (default `receipts`). The bucket is
 * created by hand in the project, not by a migration, so a fresh environment can reach the
 * upload step with nothing to upload into. That used to surface as a generic 500; this type
 * lets the API name the missing bucket instead.
 */
export class ReceiptStorageUnavailableError extends Error {
  readonly code = "storage_not_ready" as const;

  constructor(options?: { cause?: unknown }) {
    super("Receipt storage bucket is missing", options);
    this.name = "ReceiptStorageUnavailableError";
  }
}

export class ReceiptPdfError extends Error {
  constructor(
    readonly code: "pdf_render_failed" | "pdf_upload_failed" | "pdf_link_failed",
    cause: unknown,
  ) {
    super(code, { cause });
    this.name = "ReceiptPdfError";
  }
}

export function isMissingReceiptBucketError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error && typeof error.code === "string" ? error.code : "";
  if (code === "NoSuchBucket") return true;
  const message = "message" in error && typeof error.message === "string" ? error.message : "";
  return /bucket not found|bucket does not exist/iu.test(message);
}
