import { fetchAdminJson } from "../../../lib/admin/http";
import type {
  ImportBatchRowsResponse,
  ImportReceiptsResponse,
  ImportResumeResponse,
  ReceiptArchiveFiles,
} from "../../../lib/donations/imports/contracts";

const base = "/api/admin/donations/imports";

export function loadBatchRows(batchId: string, actor?: string, request = fetchAdminJson) {
  return request<ImportBatchRowsResponse>(`${base}/${batchId}/rows`, { method: "GET" }, actor);
}

/** A batch holds at most 2,000 rows and a call records up to 100; this bounds a stuck loop. */
const MAX_RESUME_CALLS = 25;

/**
 * Resumes an interrupted batch: each server call records the next pending rows and reports how
 * many remain, so the panel calls again until none do, or a call makes no progress.
 */
export async function resumeBatch(
  batchId: string,
  actor: string | undefined,
  onProgress: (result: ImportResumeResponse) => void,
  request = fetchAdminJson,
): Promise<ImportResumeResponse> {
  const total: ImportResumeResponse = {
    batchId,
    importedCount: 0,
    failedCount: 0,
    remainingCount: 0,
    rows: [],
  };
  for (let call = 0; call < MAX_RESUME_CALLS; call += 1) {
    const chunk = await request<ImportResumeResponse>(
      `${base}/${batchId}/resume`,
      { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
      actor,
    );
    total.importedCount += chunk.importedCount;
    total.failedCount += chunk.failedCount;
    total.remainingCount = chunk.remainingCount;
    total.rows.push(...chunk.rows);
    onProgress({ ...total, rows: [...total.rows] });
    if (chunk.remainingCount === 0 || chunk.rows.length === 0) break;
  }
  return total;
}

export async function prepareBatchReceipts(
  batchId: string,
  actor: string | undefined,
  onProgress: (result: ImportReceiptsResponse) => void,
  request = fetchAdminJson,
) {
  const { rows } = await loadBatchRows(batchId, actor, request);
  const pending = rows.filter(
    (row) => row.status === "imported" && row.receiptStatus !== "void" && !row.hasPdf,
  );
  const result: ImportReceiptsResponse = {
    batchId,
    issuedCount: 0,
    ineligibleCount: 0,
    failedCount: 0,
    rows: [],
  };
  for (let start = 0; start < pending.length; start += 4) {
    const chunk = await request<ImportReceiptsResponse>(
      `${base}/${batchId}/receipts`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ rowIds: pending.slice(start, start + 4).map((row) => row.id) }),
      },
      actor,
    );
    result.issuedCount += chunk.issuedCount;
    result.ineligibleCount += chunk.ineligibleCount;
    result.failedCount += chunk.failedCount;
    result.rows.push(...chunk.rows);
    onProgress({ ...result, rows: [...result.rows] });
  }
}

export async function downloadBatchZip(
  batchId: string,
  actor?: string,
  request = fetchAdminJson,
  getFile: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  const { files } = await request<ReceiptArchiveFiles>(
    `${base}/${batchId}/receipts/archive?format=files`,
    { method: "GET" },
    actor,
  );
  async function* entries() {
    for (const file of files) {
      const response = await getFile(file.url, {
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      if (!response.ok || !response.body) throw new Error("Could not download a receipt PDF");
      yield { name: file.name, input: response };
    }
  }
  const { downloadZip } = await import("client-zip");
  return downloadZip(entries()).blob();
}
