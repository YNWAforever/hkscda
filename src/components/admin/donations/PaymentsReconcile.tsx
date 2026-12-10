import { useLiveAdminActor } from "../../../lib/admin/useLiveAdminActor";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCheck,
  FileX,
  Send,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { fetchAdminJson, getAdminAccessToken } from "../../../lib/admin/http";
import { adminIdentityQueryOptions } from "../../../lib/admin/pageAccess";
import { useListQueryState } from "../../../lib/admin/useListQueryState";
import { adminErrorMessage } from "../../../lib/admin/session";
import {
  isPaymentSearchTooBroad,
  PAYMENT_RECONCILE_PAGE_SIZE,
  PAYMENT_SEARCH_CANDIDATE_LIMIT,
  paymentProviders,
  type AdminPaymentListResult,
} from "../../../lib/donations/adminPayments";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { useAdminPageCopy } from "../adminPageCopy";
import { DataTable, type DataTableColumn } from "../DataTable";
import { useAdminCopy } from "../i18n/copy";
import { ConfirmActionDialog } from "../ConfirmActionDialog";
import { requiredReasonDialog } from "../confirmActionState";
import { LoadFailure, StatFigure } from "../LoadFailure";
import { StatusPill } from "../StatusBadge";
import { BankStatementDryRunPanel } from "./BankStatementDryRunPanel";
import { paymentsCopy, reconcileDialogCopy } from "./copy";
import { DonationDeliveryWorklist } from "./DonationDeliveryWorklist";
import { ExternalDonationImportPanel } from "./ExternalDonationImportPanel";
import { FinanceToolsDisclosure } from "./FinanceToolsDisclosure";
import { donationFormatCopy } from "./formatCopy";
import { ReconcileDialog } from "./ReconcileDialog";
import { sendReceiptVoid } from "./receiptVoid";
import { openPendingReceiptWindow, showReceipt } from "./receiptWindow";
import {
  buildPaymentExportSearchParams,
  buildPaymentSearchParams,
  canIssueReceipt,
  canReconcile,
  canPublishReceipt,
  canVoidReceipt,
  findIssuedReceipt,
  paymentActionNeedsRefresh,
  paymentPurposeText,
  paymentStatusPill,
  receiptPill,
  type AdminPaymentRow,
  type PaymentFilters,
  type VoidReceiptRequest,
  voidReceiptRequest,
} from "./paymentsReconcileLogic";

type FinanceActivityItem = {
  id: string;
  action: string;
  actorEmail: string | null;
  entityId: string;
  detail: unknown;
  createdAt: string;
};

const STATUS_VALUES: PaymentFilters["status"][] = [
  "all",
  "pending",
  "succeeded",
  "failed",
  "refunded",
];

const PROVIDER_VALUES: PaymentFilters["provider"][] = ["all", ...paymentProviders];

export function PaymentsReconcile() {
  const liveActor = useLiveAdminActor();
  const reconcileCopy = useAdminCopy(reconcileDialogCopy);
  const [reconcileTarget, setReconcileTarget] = useState<{
    payment: AdminPaymentRow;
    trigger: HTMLButtonElement;
  } | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const { language, pageCopy } = useAdminPageCopy();
  const copy = useAdminCopy(paymentsCopy);
  const format = useAdminCopy(donationFormatCopy);
  const { filters, query, queryInput, page, setPage, changeFilter, isDebouncing } =
    useListQueryState<Omit<PaymentFilters, "search">>({
      initialFilters: { status: "all", provider: "all" },
      debounceMs: 250,
    });
  const [voidTarget, setVoidTarget] = useState<{ id: string; receiptNo: string } | null>(null);
  // The caught error, written for the current language when it is shown.
  const [exportFailure, setExportFailure] = useState<{ cause: unknown } | null>(null);

  const paymentSearch = useMemo(
    () =>
      buildPaymentSearchParams({
        ...filters,
        search: query,
        page,
        pageSize: PAYMENT_RECONCILE_PAGE_SIZE,
      }).toString(),
    [query, filters, page],
  );

  const paymentsQuery = useQuery({
    queryKey: ["admin-payments", paymentSearch],
    queryFn: ({ signal }) =>
      fetchAdminJson<AdminPaymentListResult>(`/api/admin/payments?${paymentSearch}`, { signal }),
    placeholderData: keepPreviousData,
  });
  const { data, isLoading, isFetching } = paymentsQuery;
  // A failed load also leaves `data` undefined, so the `?? 0` defaults below
  // would report "0 awaiting reconciliation" and "HK$0.00 confirmed" for an
  // outage -- figures a treasurer would reasonably read as "nothing to do".
  const paymentsFailed = paymentsQuery.isError;

  const { data: identityData, isError: identityError } = useQuery(adminIdentityQueryOptions());

  const activityQuery = useQuery({
    queryKey: ["admin-finance-activity"],
    queryFn: ({ signal }) =>
      fetchAdminJson<{ activity: FinanceActivityItem[] }>("/api/admin/finance/activity", {
        signal,
      }),
  });

  const payments = data?.payments ?? [];
  const receipts = data?.receipts ?? [];
  const adminRole = identityData?.admin.role ?? null;
  const summary = data?.summary ?? {
    awaitingReconcile: 0,
    awaitingReceipt: 0,
    confirmedAmountCents: 0,
  };
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAYMENT_RECONCILE_PAGE_SIZE));
  const pageStart = total === 0 ? 0 : (page - 1) * PAYMENT_RECONCILE_PAGE_SIZE + 1;
  const pageEnd = Math.min(total, page * PAYMENT_RECONCILE_PAGE_SIZE);

  const hasCurrentTotal = Boolean(data) && !paymentsFailed && !paymentsQuery.isPlaceholderData;
  useEffect(() => {
    if (hasCurrentTotal && page > totalPages) setPage(totalPages);
  }, [hasCurrentTotal, page, setPage, totalPages]);

  function refresh() {
    queryClient.invalidateQueries({ queryKey: ["admin-payments"] });
    queryClient.invalidateQueries({ queryKey: ["admin-finance-activity"] });
    queryClient.invalidateQueries({ queryKey: ["finance-delivery-worklist"] });
    queryClient.invalidateQueries({ queryKey: ["crm-supporter"] });
  }

  const issueReceipt = useMutation({
    mutationFn: (donationId: string) =>
      fetchAdminJson("/api/admin/receipts", {
        method: "POST",
        body: JSON.stringify({ donationId }),
      }),
    onSuccess: refresh,
    // BUG-28: a 409 says another admin already issued the receipt, so this row is stale.
    onError: (error) => {
      if (paymentActionNeedsRefresh(error)) refresh();
    },
  });

  const publishReceipt = useMutation({
    mutationFn: (receipt: { id: string; receipt_no: string }) =>
      fetchAdminJson(`/api/admin/receipts/${receipt.id}/publish`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
    onSuccess: refresh,
    onError: (error) => {
      if (paymentActionNeedsRefresh(error)) refresh();
    },
  });

  const voidReceipt = useMutation({
    mutationFn: (request: VoidReceiptRequest) => sendReceiptVoid(request, language),
    onSuccess: refresh,
    // BUG-28: a 409 here means the receipt was voided or replaced elsewhere.
    onError: (error) => {
      if (paymentActionNeedsRefresh(error)) refresh();
    },
  });

  async function handleExport() {
    setExportFailure(null);
    try {
      const token = await getAdminAccessToken();
      const exportParams = buildPaymentExportSearchParams({
        ...filters,
        search: query,
      }).toString();
      const exportUrl = exportParams
        ? `/api/admin/exports/payments.csv?${exportParams}`
        : "/api/admin/exports/payments.csv";
      const response = await fetch(exportUrl, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        // A refusal carries the server's own reason when it sent one.
        setExportFailure({ cause: typeof body.error === "string" ? new Error(body.error) : null });
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "payments.csv";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      setExportFailure({ cause: error });
    }
  }

  // A failed void is shown inside its confirm dialog, with the reason kept.
  const actionFailure = issueReceipt.error;
  const actionError = actionFailure ? (adminErrorMessage(actionFailure, language) ?? "") : "";

  const [downloadPending, setDownloadPending] = useState(false);
  const [failedDownload, setFailedDownload] = useState<string | null>(null);

  async function downloadReceipt(receipt: { id: string; receipt_no: string }) {
    setFailedDownload(null);
    setDownloadPending(true);
    let target: ReturnType<typeof openPendingReceiptWindow> = null;
    try {
      target = openPendingReceiptWindow();
      const link = await fetchAdminJson<{ url: string }>(
        `/api/admin/receipts/${receipt.id}/download`,
      );
      showReceipt(link.url, target);
    } catch {
      target?.close();
      setFailedDownload(receipt.receipt_no);
    } finally {
      setDownloadPending(false);
    }
  }

  function rowActions(payment: AdminPaymentRow) {
    const issued = findIssuedReceipt(payment.donation.id, receipts);
    return (
      <div className="flex flex-wrap gap-2">
        {canReconcile(payment, adminRole) && (
          <Button
            type="button"
            size="sm"
            aria-haspopup="dialog"
            onClick={(event) => setReconcileTarget({ payment, trigger: event.currentTarget })}
          >
            <CheckCircle2 className="h-4 w-4" />
            {reconcileCopy.title}
          </Button>
        )}
        {canIssueReceipt(payment, receipts, adminRole) && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => issueReceipt.mutate(payment.donation.id)}
            disabled={issueReceipt.isPending}
          >
            <FileCheck className="h-4 w-4" />
            {copy.issueReceipt}
          </Button>
        )}
        {issued && issued.status === "issued" && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={downloadPending}
            onClick={() => void downloadReceipt(issued)}
          >
            <Download className="h-4 w-4" />
            {copy.downloadReceipt}
          </Button>
        )}
        {issued && !issued.published_at && canPublishReceipt(payment, receipts, adminRole) && (
          <Button
            type="button"
            size="sm"
            onClick={() => publishReceipt.mutate(issued)}
            disabled={publishReceipt.isPending}
          >
            <Send className="h-4 w-4" />
            {copy.publishReceipt}
          </Button>
        )}
        {canVoidReceipt(payment, receipts, adminRole) && issued && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setVoidTarget({ id: issued.id, receiptNo: issued.receipt_no })}
            disabled={voidReceipt.isPending}
          >
            <FileX className="h-4 w-4" />
            {copy.voidReceipt}
          </Button>
        )}
      </div>
    );
  }

  const columns: DataTableColumn<AdminPaymentRow>[] = [
    {
      id: "supporter",
      header: copy.columns.supporter,
      cell: (payment) => (
        <div>
          <div className="font-medium text-[var(--color-panel)]">
            {payment.donation.supporter.name}
          </div>
          <div className="text-xs text-[var(--color-text-muted)]">
            {payment.donation.supporter.email}
          </div>
        </div>
      ),
    },
    {
      id: "provider",
      header: copy.columns.provider,
      cell: (payment) => payment.provider.toUpperCase(),
    },
    {
      id: "amount",
      header: copy.columns.amount,
      cell: (payment) => (
        <span className="font-medium">
          {format.money(payment.amount_cents)}
          {Boolean(payment.refunded_cents) && (
            <small className="block">
              {copy.refundedLine(
                format.money(payment.refunded_cents ?? 0),
                format.money(payment.amount_cents - (payment.refunded_cents ?? 0)),
              )}
            </small>
          )}
        </span>
      ),
    },
    {
      id: "purpose",
      header: copy.columns.purpose,
      cell: (payment) => paymentPurposeText(payment.donation, copy),
    },
    {
      id: "reference",
      header: copy.columns.reference,
      cell: (payment) => (
        <div>
          <div>{payment.provider_ref ?? "—"}</div>
          {payment.bank_reference && (
            <div className="text-xs text-[var(--color-text-muted)]">{payment.bank_reference}</div>
          )}
        </div>
      ),
    },
    {
      id: "status",
      header: copy.columns.status,
      cell: (payment) => {
        const pill = paymentStatusPill(payment.status, copy);
        return <StatusPill tone={pill.tone}>{pill.label}</StatusPill>;
      },
    },
    {
      id: "receipt",
      header: copy.columns.receipt,
      cell: (payment) => {
        const pill = receiptPill(payment, receipts, copy);
        return pill ? <StatusPill tone={pill.tone}>{pill.label}</StatusPill> : <span>—</span>;
      },
    },
    { id: "actions", header: copy.columns.actions, cell: rowActions },
  ];

  function renderMobileCard(payment: AdminPaymentRow) {
    const statusPill = paymentStatusPill(payment.status, copy);
    const rPill = receiptPill(payment, receipts, copy);
    return (
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-medium text-[var(--color-panel)]">
              {payment.donation.supporter.name}
            </div>
            <div className="text-xs text-[var(--color-text-muted)]">
              {payment.provider.toUpperCase()} · {paymentPurposeText(payment.donation, copy)}
            </div>
          </div>
          <div className="text-right font-medium">{format.money(payment.amount_cents)}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <StatusPill tone={statusPill.tone}>{statusPill.label}</StatusPill>
          {rPill && <StatusPill tone={rPill.tone}>{rPill.label}</StatusPill>}
        </div>
        {rowActions(payment)}
      </div>
    );
  }

  const summaryCards = [
    [copy.summary.awaitingReconcile, String(summary.awaitingReconcile)],
    [copy.summary.awaitingReceipt, String(summary.awaitingReceipt)],
    [copy.summary.confirmedAmount, format.money(summary.confirmedAmountCents)],
  ];

  const activity = activityQuery.data?.activity;

  return (
    <div className="space-y-5">
      {reconcileTarget && canReconcile(reconcileTarget.payment, adminRole) && (
        <ReconcileDialog
          paymentId={reconcileTarget.payment.id}
          supporterName={reconcileTarget.payment.donation.supporter.name}
          amountLabel={format.money(reconcileTarget.payment.amount_cents)}
          onReconciled={refresh}
          onClose={() => setReconcileTarget(null)}
          restoreFocus={() =>
            (reconcileTarget.trigger.isConnected
              ? reconcileTarget.trigger
              : searchInput.current
            )?.focus()
          }
        />
      )}
      {/* required-reason: receipt.void */}
      <ConfirmActionDialog
        open={voidTarget !== null}
        onOpenChange={(open) => {
          if (!open) setVoidTarget(null);
        }}
        title={copy.voidReceipt}
        consequence={copy.confirmVoid(voidTarget?.receiptNo ?? "")}
        confirmLabel={copy.voidReceipt}
        destructive
        reason={requiredReasonDialog}
        onConfirm={async (reason) => {
          const request = voidReceiptRequest(voidTarget, reason);
          if (request) await voidReceipt.mutateAsync(request);
        }}
      />
      <section className="grid gap-3 sm:grid-cols-3">
        {summaryCards.map(([label, value]) => (
          <div
            key={label}
            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
          >
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--color-text-muted)]">
              {label}
            </p>
            <p className="mt-2 text-xl font-bold text-[var(--color-panel)]">
              <StatFigure
                value={value}
                failed={paymentsFailed}
                loading={isLoading || paymentsQuery.isPlaceholderData}
              />
            </p>
          </div>
        ))}
      </section>

      <section className="flex flex-wrap items-center gap-2">
        <Input
          {...queryInput}
          aria-label={copy.searchPlaceholder}
          placeholder={copy.searchPlaceholder}
          className="max-w-xs"
          ref={searchInput}
        />
        <Select
          value={filters.status}
          onValueChange={(value) => changeFilter({ status: value as PaymentFilters["status"] })}
        >
          <SelectTrigger className="w-36" aria-label={copy.statusFilterLabel}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_VALUES.map((value) => (
              <SelectItem key={value} value={value}>
                {value === "all" ? copy.allStatuses : copy.paymentStatus[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filters.provider}
          onValueChange={(value) => changeFilter({ provider: value as PaymentFilters["provider"] })}
        >
          <SelectTrigger className="w-36" aria-label={copy.providerFilterLabel}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PROVIDER_VALUES.map((value) => (
              <SelectItem key={value} value={value}>
                {value === "all" ? copy.allMethods : copy.providerNames[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="ml-auto flex flex-col items-end gap-1">
          {/* The export route is treasurer/admin only; staff always got 403 (BUG-28). */}
          {(adminRole === "treasurer" || adminRole === "admin") && (
            <Button
              type="button"
              variant="outline"
              disabled={isDebouncing}
              onClick={() => void handleExport()}
            >
              <Download className="h-4 w-4" />
              {pageCopy.common.exportCsv}
            </Button>
          )}
          {exportFailure && (
            <p role="alert" className="text-xs text-[var(--color-error)]">
              {adminErrorMessage(exportFailure.cause, language) ?? copy.exportFailed}
            </p>
          )}
        </div>
      </section>

      {publishReceipt.isError && publishReceipt.variables && (
        <p role="alert" className="text-sm text-[var(--color-error)]">
          {copy.publishFailed(publishReceipt.variables.receipt_no)}
        </p>
      )}
      {failedDownload && (
        <p role="alert" className="text-sm text-[var(--color-error)]">
          {failedDownload} · {copy.downloadFailed}
        </p>
      )}
      {actionError && (
        <p role="alert" className="text-sm text-[var(--color-error)]">
          {actionError}
        </p>
      )}

      <DataTable
        columns={columns}
        rows={payments}
        getRowKey={(payment) => payment.id}
        loading={isLoading || isFetching}
        empty={copy.noPayments}
        error={paymentsQuery.error}
        failureTitle={
          isPaymentSearchTooBroad(paymentsQuery.error)
            ? copy.searchTooBroad(PAYMENT_SEARCH_CANDIDATE_LIMIT)
            : undefined
        }
        onRetry={() => void paymentsQuery.refetch()}
        renderMobileCard={renderMobileCard}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--color-text-muted)]">
        <span>
          {hasCurrentTotal && page <= totalPages && copy.range(pageStart, pageEnd, total)}
        </span>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={page <= 1 || isFetching}
            aria-label={copy.previousPage}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span>
            {hasCurrentTotal && page <= totalPages && copy.pageIndicator(page, totalPages)}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
            disabled={page >= totalPages || isFetching}
            aria-label={copy.nextPage}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* The payment list comes first; the reconcile, failed job and import tools sit
          below it, collapsed, for the treasurer and admin roles that can use them. */}
      {(adminRole === "treasurer" || adminRole === "admin") && (
        <FinanceToolsDisclosure>
          {!identityError &&
            identityData?.admin.status === "active" &&
            liveActor === identityData.admin.authUserId && (
              <BankStatementDryRunPanel
                key={`${identityData.admin.authUserId}:${adminRole}`}
                actorUserId={identityData.admin.authUserId}
                onPaymentsChanged={refresh}
              />
            )}
          <DonationDeliveryWorklist />
          <ExternalDonationImportPanel
            onPaymentsChanged={refresh}
            key={`imports:${identityData?.admin.authUserId ?? "unknown"}`}
            actorUserId={identityData?.admin.authUserId}
          />
        </FinanceToolsDisclosure>
      )}

      <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
        <h2 className="text-lg font-semibold text-[var(--color-panel)]">{copy.activityTitle}</h2>
        <div className="mt-3 divide-y divide-[var(--color-border)]">
          {activityQuery.isLoading && <p role="status">{pageCopy.common.loading}</p>}
          {activityQuery.isError && (
            <LoadFailure
              error={activityQuery.error}
              onRetry={() => void activityQuery.refetch()}
              retrying={activityQuery.isFetching}
            />
          )}
          {!activityQuery.isError && activity?.length === 0 && (
            <p className="py-4 text-sm text-[var(--color-text-muted)]">{copy.noActivity}</p>
          )}
          {activity?.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="text-sm text-[var(--color-panel)]">
                {copy.financeAction(item.action)}
                <span className="ml-2 text-xs text-[var(--color-text-muted)]">
                  {item.actorEmail ?? copy.system}
                </span>
              </div>
              <div className="text-xs text-[var(--color-text-muted)]">
                {format.activityTime(item.createdAt)}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
