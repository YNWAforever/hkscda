import { useEffect, useState } from "react";

import { fetchAdminJson } from "../../../lib/admin/http";
import type {
  ImportApplyResponse,
  ImportBatchSummary,
  ImportBatchesResponse,
  ImportPreviewResponse,
  ImportBatchRowsResponse,
  ImportReceiptsResponse,
  ImportResumeResponse,
} from "../../../lib/donations/imports/contracts";
import type { ImportPlatform } from "../../../lib/donations/imports/profiles";
import {
  downloadBatchZip,
  loadBatchRows,
  prepareBatchReceipts,
  resumeBatch,
} from "./importReceiptActions";
import { centsToHkd } from "../../../lib/donations/domain";
import { Button } from "../../ui/button";
import { LoadFailure, type ViewLoadFailure } from "../LoadFailure";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminDateTimeOrNull } from "../i18n/format";
import { useAdminLanguageOrDefault } from "../i18n/languageContext";
import { donationImportCopy } from "./importsCopy";
import { errorKeyFromResponse, importApplyRequest } from "./importPanelLogic";

const BASE_PATH = "/api/admin/donations/imports";
const MAX_CLIENT_BYTES = 2 * 1024 * 1024;

type ImportCopy = (typeof donationImportCopy)["zh"];
type ImportPending = "preview" | "apply" | "receipts" | "rows" | "archive" | "resume" | null;
type ErrorKey = keyof ImportCopy["errors"];

export type ExternalDonationImportViewProps = {
  platform: ImportPlatform;
  onPlatformChange: (platform: ImportPlatform) => void;
  fxRate: string;
  onFxRateChange: (value: string) => void;
  fileName: string | null;
  preview: ImportPreviewResponse | null;
  applyResult: ImportApplyResponse | null;
  receiptsResult: ImportReceiptsResponse | null;
  resumeResult?: ImportResumeResponse | null;
  batches: ImportBatchSummary[];
  batchLoadFailure?: ViewLoadFailure;
  pending: ImportPending;
  error: ErrorKey | null;
  onFileChange: (file: File | null) => void;
  onPreview: () => void;
  onApply: () => void;
  onIssueReceipts: (batchId: string) => void;
  onDownloadReceipts: (batchId: string) => void;
  onLoadBatchRows: (batchId: string) => void;
  /** Imports the rows an interrupted apply left pending. */
  onResumeBatch?: (batchId: string) => void;
  batchRows: ImportBatchRowsResponse | null;
};

export function ExternalDonationImportView(props: ExternalDonationImportViewProps) {
  const copy = useAdminCopy(donationImportCopy);
  const language = useAdminLanguageOrDefault();
  const busy = props.pending !== null;
  const readyOrdinals = props.preview?.rows.filter((row) => row.status === "ok").length ?? 0;

  return (
    <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
      <h2 className="text-lg font-semibold text-[var(--color-panel)]">{copy.heading}</h2>
      <p className="mt-2 max-w-3xl text-sm text-[var(--color-text-muted)]">{copy.intro}</p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="import-platform">{copy.platform}</Label>
          <select
            id="import-platform"
            className="mt-1 min-h-11 w-full rounded-md border border-[var(--color-border)] bg-white px-3 py-2 text-sm"
            value={props.platform}
            onChange={(event) => props.onPlatformChange(event.target.value as ImportPlatform)}
            disabled={busy}
          >
            <option value="give_asia">{copy.platformGiveAsia}</option>
            <option value="alipay">{copy.platformAlipay}</option>
          </select>
        </div>
        <div>
          <Label htmlFor="import-file">{copy.file}</Label>
          <Input
            id="import-file"
            type="file"
            accept=".csv,.xls,.xlsx,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="mt-1 min-h-11"
            onChange={(event) => props.onFileChange(event.target.files?.[0] ?? null)}
            disabled={busy}
          />
          {props.fileName ? (
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              {copy.selectedFile(props.fileName)}
            </p>
          ) : null}
        </div>
        <div>
          <Label htmlFor="import-fx">{copy.fxRate}</Label>
          <Input
            id="import-fx"
            inputMode="decimal"
            className="mt-1 min-h-11"
            value={props.fxRate}
            onChange={(event) => props.onFxRateChange(event.target.value)}
            disabled={busy}
          />
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">{copy.fxRateHint}</p>
        </div>
        <div className="flex items-end gap-2">
          <Button type="button" onClick={props.onPreview} disabled={busy || !props.fileName}>
            {props.pending === "preview" ? copy.previewing : copy.preview}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={props.onApply}
            disabled={busy || !props.preview || readyOrdinals === 0 || Boolean(props.applyResult)}
          >
            {props.pending === "apply" ? copy.applying : copy.apply}
          </Button>
        </div>
      </div>

      {props.error ? (
        <p role="alert" className="mt-3 text-sm text-[var(--color-error)]">
          {copy.errors[props.error]}
        </p>
      ) : null}

      {props.preview ? (
        <div className="mt-5 space-y-3">
          <p className="text-sm text-[var(--color-panel)]">
            {copy.summary(
              props.preview.summary.total,
              props.preview.summary.importable,
              props.preview.summary.duplicates,
              props.preview.summary.invalid,
              centsToHkd(props.preview.summary.totalHkdCents),
            )}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">{copy.heading}</caption>
              <thead>
                <tr className="text-left text-xs uppercase text-[var(--color-text-muted)]">
                  <th scope="col" className="p-2">
                    {copy.columns.ordinal}
                  </th>
                  <th scope="col" className="p-2">
                    {copy.columns.donationAt}
                  </th>
                  <th scope="col" className="p-2">
                    {copy.columns.donor}
                  </th>
                  <th scope="col" className="p-2">
                    {copy.columns.amount}
                  </th>
                  <th scope="col" className="p-2">
                    {copy.columns.hkd}
                  </th>
                  <th scope="col" className="p-2">
                    {copy.columns.status}
                  </th>
                </tr>
              </thead>
              <tbody>
                {props.preview.rows.map((row) => (
                  <tr key={row.ordinal} className="border-t border-[var(--color-border)]">
                    <td className="p-2">{row.ordinal}</td>
                    <td className="p-2 whitespace-nowrap">
                      {formatAdminDateTimeOrNull(row.donationAt, language)}
                    </td>
                    <td className="p-2">{row.donorName ?? row.donorEmail ?? "—"}</td>
                    <td className="p-2 whitespace-nowrap">
                      {row.amountCents === null
                        ? "—"
                        : `${(row.amountCents / 100).toFixed(2)} ${row.currency ?? ""}`}
                    </td>
                    <td className="p-2 whitespace-nowrap">
                      {row.hkdCents === null ? "—" : centsToHkd(row.hkdCents)}
                    </td>
                    <td className="p-2 whitespace-nowrap">{copy.statuses[row.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {props.applyResult ? (
        <div className="mt-4 space-y-2">
          <p className="text-sm text-[var(--color-panel)]">
            {copy.applyResult(props.applyResult.importedCount, props.applyResult.failedCount)}
          </p>
        </div>
      ) : null}

      <div className="mt-6">
        <h3 className="text-sm font-semibold text-[var(--color-panel)]">{copy.batchesHeading}</h3>
        {props.pending === "receipts" ||
        props.pending === "archive" ||
        props.pending === "rows" ||
        props.pending === "resume" ? (
          <p role="status">{copy.progress[props.pending]}</p>
        ) : null}
        {props.batchLoadFailure && <LoadFailure {...props.batchLoadFailure} />}
        {!props.batchLoadFailure && props.batches.length === 0 && (
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">{copy.batchesEmpty}</p>
        )}
        {props.batches.length > 0 && (
          <ul className="mt-2 space-y-1 text-sm text-[var(--color-text-muted)]">
            {props.batches.map((batch) => (
              <li key={batch.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <span>
                    {batch.file_name} ·{" "}
                    {batch.platform === "give_asia" ? copy.platformGiveAsia : copy.platformAlipay} ·{" "}
                    {batch.imported_count}/{batch.row_count}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => props.onLoadBatchRows(batch.id)}
                    disabled={busy}
                  >
                    {copy.viewBatchRows}
                  </Button>
                  {batch.pending_count > 0 && props.onResumeBatch && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy}
                      onClick={() => props.onResumeBatch?.(batch.id)}
                    >
                      {copy.resumeBatch(batch.pending_count)}
                    </Button>
                  )}
                  {batch.imported_count > 0 && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => props.onIssueReceipts(batch.id)}
                      >
                        {copy.prepareReceipts}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => props.onDownloadReceipts(batch.id)}
                      >
                        {copy.downloadReceipts}
                      </Button>
                    </>
                  )}
                </div>
                {props.resumeResult?.batchId === batch.id ? (
                  <p role="status" className="mt-2 text-sm text-[var(--color-panel)]">
                    {copy.resumeResult(
                      props.resumeResult.importedCount,
                      props.resumeResult.failedCount,
                      props.resumeResult.remainingCount,
                    )}
                  </p>
                ) : null}
                {props.receiptsResult?.batchId === batch.id ? (
                  <div className="mt-3 space-y-2">
                    <p className="text-sm text-[var(--color-panel)]">
                      {copy.receiptResult(
                        props.receiptsResult.issuedCount,
                        props.receiptsResult.ineligibleCount,
                        props.receiptsResult.failedCount,
                      )}
                    </p>
                    <ul className="space-y-1 text-sm text-[var(--color-text-muted)]">
                      {props.receiptsResult.rows.map((row) => (
                        <li key={row.rowId}>
                          {copy.columns.ordinal} {row.ordinal} ·{" "}
                          {row.receiptNo
                            ? "\u2713 " + copy.receiptNumber(row.receiptNo)
                            : row.status === "ineligible"
                              ? copy.notEligible
                              : copy.receiptFailed(row.errorCode ?? row.status)}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {props.batchRows?.batchId === batch.id ? (
                  <ul className="mt-1 space-y-1">
                    {props.batchRows.rows.map((row) => (
                      <li key={row.id}>
                        {copy.columns.ordinal} {row.ordinal} · {row.donorName ?? "—"} ·{" "}
                        {row.amountCents === null ? "—" : centsToHkd(row.amountCents)}
                        {" · "}
                        {row.receiptStatus === "void"
                          ? copy.voidReceipt
                          : row.receiptNo
                            ? `${copy.receiptNumber(row.receiptNo)}${row.hasPdf ? "" : ` · ${copy.pdfMissing}`}`
                            : row.status === "imported"
                              ? row.eligible
                                ? copy.awaitingIssue
                                : copy.notEligible
                              : (row.errorCode ?? copy.importStates[row.status])}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(file);
  });
}

export function ExternalDonationImportPanel({
  actorUserId,
  onPaymentsChanged,
}: {
  actorUserId?: string;
  onPaymentsChanged?: () => void;
}) {
  const [platform, setPlatform] = useState<ImportPlatform>("give_asia");
  const [fxRate, setFxRate] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [applyResult, setApplyResult] = useState<ImportApplyResponse | null>(null);
  const [receiptsResult, setReceiptsResult] = useState<ImportReceiptsResponse | null>(null);
  const [resumeResult, setResumeResult] = useState<ImportResumeResponse | null>(null);
  const [batchRows, setBatchRows] = useState<ImportBatchRowsResponse | null>(null);
  const [batches, setBatches] = useState<ImportBatchSummary[]>([]);
  const [pending, setPending] = useState<ImportPending>(null);
  const [error, setError] = useState<ErrorKey | null>(null);
  const [historyError, setHistoryError] = useState<unknown>(null);
  const [historyAttempt, setHistoryAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void fetchAdminJson<ImportBatchesResponse>(BASE_PATH, undefined, actorUserId)
      .then((response) => {
        if (active) {
          setHistoryError(null);
          setBatches(response.batches);
        }
      })
      .catch((failure: unknown) => {
        if (active) setHistoryError(failure);
      });
    return () => {
      active = false;
    };
  }, [actorUserId, historyAttempt]);

  const parsedFxRate = fxRate.trim() ? Number(fxRate) : null;
  const fxRateValue =
    parsedFxRate !== null && Number.isFinite(parsedFxRate) && parsedFxRate > 0
      ? parsedFxRate
      : null;

  async function request<T>(path: string, body: unknown): Promise<T> {
    return fetchAdminJson<T>(
      path,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
      actorUserId,
    );
  }

  async function handlePreview() {
    if (!file) return;
    if (file.size > MAX_CLIENT_BYTES) {
      setError("invalid_file");
      return;
    }
    setPending("preview");
    setError(null);
    setApplyResult(null);
    setReceiptsResult(null);
    try {
      const contentBase64 = await readFileAsBase64(file);
      const response = await request<ImportPreviewResponse>(`${BASE_PATH}/preview`, {
        platform,
        fileName: file.name,
        contentBase64,
        fxRate: fxRateValue,
      });
      setPreview(response);
    } catch (requestError) {
      setPreview(null);
      setError(errorKeyFromResponse(statusOf(requestError), codeOf(requestError)));
    } finally {
      setPending(null);
    }
  }

  async function handleApply() {
    if (!file || !preview) return;
    setPending("apply");
    setError(null);
    try {
      const contentBase64 = await readFileAsBase64(file);
      const response = await request<ImportApplyResponse>(
        BASE_PATH,
        importApplyRequest(preview, { fileName: file.name, contentBase64 }),
      );
      setApplyResult(response);
      onPaymentsChanged?.();
      setBatches((current) => [
        {
          id: response.batchId,
          platform: preview.platform,
          file_name: file.name,
          row_count: response.importedCount + response.failedCount,
          imported_count: response.importedCount,
          status: response.failedCount === 0 ? "imported" : "partially_imported",
          fx_rate: preview.fxRate,
          created_at: new Date().toISOString(),
          pending_count: 0,
        },
        ...current,
      ]);
    } catch (requestError) {
      setError(errorKeyFromResponse(statusOf(requestError), codeOf(requestError)));
      // An apply that failed partway (a timeout) may have left a batch with pending rows;
      // reload the list so it appears with its resume action.
      setHistoryAttempt((n) => n + 1);
      onPaymentsChanged?.();
    } finally {
      setPending(null);
    }
  }

  async function handleResumeBatch(batchId: string) {
    setPending("resume");
    setError(null);
    setResumeResult(null);
    setBatchRows(null);
    try {
      await resumeBatch(batchId, actorUserId, setResumeResult);
    } catch (requestError) {
      setError(errorKeyFromResponse(statusOf(requestError), codeOf(requestError)));
    } finally {
      setHistoryAttempt((n) => n + 1);
      onPaymentsChanged?.();
      setPending(null);
    }
  }

  async function handleDownloadReceipts(batchId: string) {
    setPending("archive");
    setError(null);
    try {
      const zip = await downloadBatchZip(batchId, actorUserId);
      const url = URL.createObjectURL(zip);
      const link = document.createElement("a");
      link.href = url;
      link.download = `receipts-${batchId}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (requestError) {
      setError(errorKeyFromResponse(statusOf(requestError), codeOf(requestError)));
    } finally {
      setPending(null);
    }
  }

  async function handleLoadBatchRows(batchId: string) {
    setPending("rows");
    setError(null);
    try {
      setBatchRows(await loadBatchRows(batchId, actorUserId));
    } catch (requestError) {
      setError(errorKeyFromResponse(statusOf(requestError), codeOf(requestError)));
    } finally {
      setPending(null);
    }
  }

  async function handleIssueReceipts(batchId: string) {
    setPending("receipts");
    setError(null);
    setReceiptsResult(null);
    setBatchRows(null);
    try {
      await prepareBatchReceipts(batchId, actorUserId, setReceiptsResult);
      setBatchRows(await loadBatchRows(batchId, actorUserId));
    } catch (requestError) {
      setError(errorKeyFromResponse(statusOf(requestError), codeOf(requestError)));
    } finally {
      onPaymentsChanged?.();
      setPending(null);
    }
  }

  return (
    <ExternalDonationImportView
      platform={platform}
      onPlatformChange={(next) => {
        // A preview belongs to the platform and rate it was built with; a change needs a new one.
        setPlatform(next);
        setPreview(null);
        setApplyResult(null);
        setReceiptsResult(null);
      }}
      fxRate={fxRate}
      onFxRateChange={(next) => {
        setFxRate(next);
        setPreview(null);
        setApplyResult(null);
        setReceiptsResult(null);
      }}
      fileName={file?.name ?? null}
      preview={preview}
      applyResult={applyResult}
      receiptsResult={receiptsResult}
      resumeResult={resumeResult}
      batches={batches}
      batchLoadFailure={
        historyError
          ? { error: historyError, onRetry: () => setHistoryAttempt((n) => n + 1) }
          : undefined
      }
      pending={pending}
      error={error}
      onFileChange={(next) => {
        setFile(next);
        setPreview(null);
        setApplyResult(null);
        setReceiptsResult(null);
        setError(null);
      }}
      onPreview={() => void handlePreview()}
      onApply={() => void handleApply()}
      onIssueReceipts={handleIssueReceipts}
      onDownloadReceipts={handleDownloadReceipts}
      onLoadBatchRows={(batchId) => void handleLoadBatchRows(batchId)}
      onResumeBatch={(batchId) => void handleResumeBatch(batchId)}
      batchRows={batchRows}
    />
  );
}

function statusOf(error: unknown): number {
  if (error && typeof error === "object" && "status" in error && typeof error.status === "number") {
    return error.status;
  }
  return 0;
}

function codeOf(error: unknown): string | null {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string") {
    return error.code;
  }
  return null;
}
