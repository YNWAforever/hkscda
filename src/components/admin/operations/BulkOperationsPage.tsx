import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import { fetchAdminJson } from "../../../lib/admin/http";
import {
  ADMIN_BULK_OPERATION_WORKSPACE_HREF,
  adminBulkOperationRetryEndpoint,
  adminBulkOperationState,
  type AdminBulkOperationDetail,
  type AdminBulkOperationState,
  type AdminBulkOperationSummary,
  type AdminBulkOperationUndoResult,
} from "../../../lib/operations/adminBulkOperations";
import { Button } from "../../ui/button";
import { ConfirmActionDialog } from "../ConfirmActionDialog";
import { LoadFailure } from "../LoadFailure";
import { StatusPill, type StatusTone } from "../StatusBadge";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { formatAdminDateTime } from "../i18n/format";
import { bulkOperationsCopy } from "./bulkOperationsCopy";

const DETAIL_PAGE_SIZE = 25;
const OPERATIONS_ENDPOINT = "/api/admin/operations";

function operationTone(state: AdminBulkOperationState): StatusTone {
  switch (state) {
    case "undone":
      return "neutral";
    case "queued":
      return "info";
    case "partial":
      return "warning";
    case "done_with_issues":
      return "danger";
    case "done":
      return "success";
  }
}

function errorStatus(error: unknown): number | null {
  if (!error || typeof error !== "object" || !("status" in error)) return null;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

function OperationCounts({ operation }: { operation: AdminBulkOperationSummary }) {
  const copy = useAdminCopy(bulkOperationsCopy);
  const counts: Array<{ label: string; value: number }> = [
    { label: copy.statuses.pending, value: operation.pendingCount },
    { label: copy.statuses.succeeded, value: operation.succeededCount },
    { label: copy.statuses.skipped, value: operation.skippedCount },
    { label: copy.statuses.conflict, value: operation.conflictCount },
    { label: copy.statuses.failed, value: operation.failedCount },
  ];
  return (
    <ul aria-label={copy.counts.heading} className="flex flex-wrap gap-2 text-xs">
      <li className="rounded-full bg-[var(--color-surface-2)] px-2.5 py-1 font-semibold tabular-nums text-[var(--color-text-muted)]">
        {copy.counts.total(operation.totalCount)}
      </li>
      {counts
        .filter((entry) => entry.value > 0)
        .map((entry) => (
          <li
            key={entry.label}
            className="rounded-full border border-[var(--color-border)] px-2.5 py-1 tabular-nums text-[var(--color-text-muted)]"
          >
            {entry.label} {entry.value}
          </li>
        ))}
    </ul>
  );
}

export function BulkOperationList({
  operations,
  selectedId,
  onSelect,
}: {
  operations: readonly AdminBulkOperationSummary[];
  selectedId: string | null;
  onSelect: (operation: AdminBulkOperationSummary) => void;
}) {
  const copy = useAdminCopy(bulkOperationsCopy);
  const { language } = useAdminLanguage();
  return (
    <ol className="space-y-3">
      {operations.map((operation) => {
        const state = adminBulkOperationState(operation);
        const selected = selectedId === operation.id;
        const target =
          operation.kind === "crm_tag"
            ? operation.targetLabel
              ? copy.target.tag(operation.targetLabel)
              : null
            : operation.kind === "crm_assignment" ||
                operation.kind === "volunteer_review" ||
                operation.kind === "adoption_assignment" ||
                operation.kind === "sponsorship_followup"
              ? operation.targetLabel
                ? copy.target.assigned(operation.targetLabel)
                : copy.target.unassigned
              : null;
        return (
          <li key={`${operation.kind}:${operation.id}`}>
            <article className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-lg font-semibold text-[var(--color-panel)]">
                    {copy.kinds[operation.kind]}
                  </h2>
                  <p className="text-sm text-[var(--color-text-muted)]">
                    {formatAdminDateTime(operation.createdAt, language)}
                  </p>
                  {target ? <p className="text-sm text-[var(--color-panel)]">{target}</p> : null}
                </div>
                <StatusPill tone={operationTone(state)}>{copy.statuses[state]}</StatusPill>
              </div>
              <OperationCounts operation={operation} />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  aria-expanded={selected}
                  aria-controls={selected ? "operation-detail-panel" : undefined}
                  onClick={() => onSelect(operation)}
                >
                  {selected ? copy.actions.hideDetails : copy.actions.viewDetails}
                </Button>
              </div>
            </article>
          </li>
        );
      })}
    </ol>
  );
}

export function BulkOperationDetailContent({ detail }: { detail: AdminBulkOperationDetail }) {
  const copy = useAdminCopy(bulkOperationsCopy);
  const { language } = useAdminLanguage();
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(detail.items.length / DETAIL_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const shown = detail.items.slice(
    (currentPage - 1) * DETAIL_PAGE_SIZE,
    currentPage * DETAIL_PAGE_SIZE,
  );
  return (
    <div className="space-y-4">
      <OperationCounts operation={detail} />
      {detail.evidence ? (
        <p className="text-sm text-[var(--color-panel)]">
          <span className="font-semibold">{copy.detail.evidenceLabel}: </span>
          {detail.evidence}
        </p>
      ) : null}
      {detail.undoneAt ? (
        <p role="status" className="text-sm font-medium text-[var(--color-success)]">
          {copy.detail.undoneNote(
            detail.revertedCount,
            formatAdminDateTime(detail.undoneAt, language),
          )}
        </p>
      ) : null}
      {!detail.undoSupported ? (
        <p className="text-sm text-[var(--color-text-muted)]">{copy.detail.auditNote}</p>
      ) : null}
      {detail.pendingCount > 0 && !detail.canRetry ? (
        <p className="text-sm text-[var(--color-warning)]">
          {adminBulkOperationRetryEndpoint(detail.kind)
            ? copy.detail.retryExpired
            : copy.detail.retryUnavailable}
        </p>
      ) : null}
      <div
        className="max-h-96 overflow-auto rounded-lg border border-[var(--color-border)]"
        role="region"
        aria-label={copy.detail.itemsLabel}
        tabIndex={0}
      >
        <table className="w-full min-w-[34rem] text-left text-sm">
          <thead>
            <tr>
              <th scope="col" className="p-2">
                {copy.detail.columns.item}
              </th>
              <th scope="col" className="p-2">
                {copy.detail.columns.before}
              </th>
              <th scope="col" className="p-2">
                {copy.detail.columns.after}
              </th>
              <th scope="col" className="p-2">
                {copy.detail.columns.result}
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((item) => (
              <tr key={item.entityId} className="border-t border-[var(--color-border)]">
                <td className="break-all p-2 font-mono text-xs">{item.entityId}</td>
                <td className="break-all p-2">{item.before ?? copy.detail.emptyValue}</td>
                <td className="break-all p-2">{item.after ?? copy.detail.emptyValue}</td>
                <td className="p-2">
                  {copy.statuses[item.status]}
                  {item.reasonCode ? (
                    <>
                      {" · "}
                      <code>{item.reasonCode}</code>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pageCount > 1 ? (
        <nav
          aria-label={copy.detail.itemsLabel}
          className="flex flex-wrap items-center gap-3 text-sm"
        >
          <Button
            type="button"
            variant="outline"
            disabled={currentPage <= 1}
            onClick={() => setPage(currentPage - 1)}
          >
            {copy.detail.previous}
          </Button>
          <span>{copy.detail.pageOf(currentPage, pageCount)}</span>
          <Button
            type="button"
            variant="outline"
            disabled={currentPage >= pageCount}
            onClick={() => setPage(currentPage + 1)}
          >
            {copy.detail.next}
          </Button>
        </nav>
      ) : null}
      <details className="text-xs text-[var(--color-text-muted)]">
        <summary>{copy.detail.technicalReference}</summary>
        <code className="break-all">{detail.id}</code>
      </details>
    </div>
  );
}

function OperationDetailPanel({
  summary,
  onClose,
  onRetry,
  onUndo,
}: {
  summary: AdminBulkOperationSummary;
  onClose: () => void;
  onRetry: (operation: AdminBulkOperationSummary) => void;
  onUndo: (operation: AdminBulkOperationSummary) => void;
}) {
  const copy = useAdminCopy(bulkOperationsCopy);
  const detailQuery = useQuery({
    queryKey: ["admin-bulk-operations", "detail", summary.kind, summary.id],
    queryFn: () =>
      fetchAdminJson<AdminBulkOperationDetail>(
        `${OPERATIONS_ENDPOINT}?kind=${encodeURIComponent(summary.kind)}&operationId=${encodeURIComponent(summary.id)}`,
      ),
  });
  const header = (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <h2 id="operation-detail-heading" className="text-lg font-semibold text-[var(--color-panel)]">
        {copy.detail.heading}: {copy.kinds[summary.kind]}
      </h2>
      <Button type="button" variant="outline" onClick={onClose}>
        {copy.actions.hideDetails}
      </Button>
    </div>
  );
  if (detailQuery.isPending) {
    return (
      <section
        id="operation-detail-panel"
        aria-labelledby="operation-detail-heading"
        className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
      >
        {header}
        <p role="status">{copy.states.loading}</p>
      </section>
    );
  }
  if (detailQuery.isError) {
    return (
      <section
        id="operation-detail-panel"
        aria-labelledby="operation-detail-heading"
        className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
      >
        {header}
        <LoadFailure
          error={detailQuery.error}
          onRetry={() => void detailQuery.refetch()}
          retrying={detailQuery.isFetching}
        />
      </section>
    );
  }
  const detail = detailQuery.data;
  const canRetry = detail.canRetry && adminBulkOperationRetryEndpoint(detail.kind) !== null;
  return (
    <section
      id="operation-detail-panel"
      aria-labelledby="operation-detail-heading"
      className="space-y-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      {header}
      <BulkOperationDetailContent key={detail.id} detail={detail} />
      <div className="flex flex-wrap gap-2">
        {canRetry ? (
          <Button type="button" onClick={() => onRetry(detail)}>
            {copy.actions.retry}
          </Button>
        ) : null}
        {detail.canUndo ? (
          <Button type="button" variant="destructive" onClick={() => onUndo(detail)}>
            {copy.actions.undo}
          </Button>
        ) : null}
        <a
          href={ADMIN_BULK_OPERATION_WORKSPACE_HREF[detail.kind]}
          className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--color-primary)] underline underline-offset-4"
        >
          {copy.actions.openWorkspace}
        </a>
      </div>
    </section>
  );
}

type PendingConfirmation = {
  action: "retry" | "undo";
  operation: AdminBulkOperationSummary;
};

export function BulkOperationsPage() {
  const copy = useAdminCopy(bulkOperationsCopy);
  const queryClient = useQueryClient();
  const identity = useQuery(adminIdentityQueryOptions());
  const admin = identity.data?.admin;
  const enabled = admin?.status === "active";
  const listQuery = useQuery({
    queryKey: ["admin-bulk-operations", admin?.authUserId ?? ""],
    queryFn: () => fetchAdminJson<AdminBulkOperationSummary[]>(`${OPERATIONS_ENDPOINT}?limit=50`),
    enabled,
  });
  const [selected, setSelected] = useState<{
    id: string;
    kind: AdminBulkOperationSummary["kind"];
  } | null>(null);
  const [confirmation, setConfirmation] = useState<PendingConfirmation | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function runConfirmedAction() {
    if (!confirmation) return;
    setNotice(null);
    try {
      if (confirmation.action === "retry") {
        const endpoint = adminBulkOperationRetryEndpoint(confirmation.operation.kind);
        if (!endpoint) throw new Error(copy.errors.unavailable);
        await fetchAdminJson<unknown>(endpoint, {
          method: "POST",
          body: JSON.stringify({
            action: "apply",
            operationId: confirmation.operation.id,
          }),
        });
        setNotice(copy.notices.retried);
      } else {
        const result = await fetchAdminJson<AdminBulkOperationUndoResult>(OPERATIONS_ENDPOINT, {
          method: "POST",
          body: JSON.stringify({
            action: "undo",
            kind: confirmation.operation.kind,
            operationId: confirmation.operation.id,
          }),
        });
        setNotice(copy.notices.undone(result.revertedCount));
      }
      await queryClient.invalidateQueries({ queryKey: ["admin-bulk-operations"] });
    } catch (error) {
      await queryClient.invalidateQueries({ queryKey: ["admin-bulk-operations"] });
      const status = errorStatus(error);
      if (status === 409) {
        throw new Error(
          confirmation.action === "retry" ? copy.errors.retryConflict : copy.errors.undoConflict,
        );
      }
      if (status === 401 || status === 403) {
        throw new Error(copy.errors.accessDenied);
      }
      throw new Error(copy.errors.unavailable);
    }
  }

  const operations = listQuery.data ?? [];
  const selectedSummary = selected
    ? (operations.find(
        (operation) => operation.id === selected.id && operation.kind === selected.kind,
      ) ?? null)
    : null;

  let content: ReactNode;
  if (identity.isPending) {
    content = <p role="status">{copy.states.checkingIdentity}</p>;
  } else if (!enabled) {
    content = <p role="alert">{copy.states.identityUnconfirmed}</p>;
  } else if (listQuery.isLoading) {
    content = <p role="status">{copy.states.loading}</p>;
  } else if (listQuery.isError) {
    content = (
      <LoadFailure
        error={listQuery.error}
        onRetry={() => void listQuery.refetch()}
        retrying={listQuery.isFetching}
      />
    );
  } else if (operations.length === 0) {
    content = <p className="text-sm text-[var(--color-text-muted)]">{copy.states.empty}</p>;
  } else {
    content = (
      <div className="space-y-4">
        <BulkOperationList
          operations={operations}
          selectedId={selectedSummary?.id ?? null}
          onSelect={(operation) =>
            setSelected((current) =>
              current?.id === operation.id && current.kind === operation.kind
                ? null
                : { id: operation.id, kind: operation.kind },
            )
          }
        />
        {selectedSummary ? (
          <OperationDetailPanel
            summary={selectedSummary}
            onClose={() => setSelected(null)}
            onRetry={(operation) => setConfirmation({ action: "retry", operation })}
            onUndo={(operation) => setConfirmation({ action: "undo", operation })}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">{copy.page.title}</h1>
        <p className="text-[var(--color-text-muted)]">{copy.page.description}</p>
      </header>
      {notice ? (
        <p role="status" className="text-sm font-medium text-[var(--color-success)]">
          {notice}
        </p>
      ) : null}
      {content}
      <ConfirmActionDialog
        open={confirmation !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmation(null);
        }}
        title={
          confirmation?.action === "retry"
            ? copy.actions.retryConfirmTitle
            : copy.actions.undoConfirmTitle
        }
        consequence={
          confirmation?.action === "retry"
            ? copy.actions.retryConfirmConsequence(confirmation.operation.pendingCount)
            : copy.actions.undoConfirmConsequence(
                confirmation?.operation.succeededCount ?? 0,
                confirmation?.operation.pendingCount ?? 0,
              )
        }
        confirmLabel={
          confirmation?.action === "retry"
            ? copy.actions.retryConfirmLabel
            : copy.actions.undoConfirmLabel
        }
        destructive={confirmation?.action === "undo"}
        reason="none"
        onConfirm={runConfirmedAction}
      />
    </div>
  );
}
