import { useLiveAdminActor } from "../../../lib/admin/useLiveAdminActor";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCheck,
  FileX,
  Send,
  SlidersHorizontal,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import { fetchAdminJson, getAdminAccessToken } from "../../../lib/admin/http";
import { adminIdentityQueryOptions } from "../../../lib/admin/pageAccess";
import { useListQueryState } from "../../../lib/admin/useListQueryState";
import { adminErrorMessage } from "../../../lib/admin/session";
import {
  clearBacklogSkips,
  readBacklogSkipped,
  rememberBacklogProgress,
} from "../../../lib/operations/backlogProgress";
import {
  isPaymentSearchTooBroad,
  PAYMENT_RECONCILE_PAGE_SIZE,
  PAYMENT_SEARCH_CANDIDATE_LIMIT,
  paymentPageSizes,
  paymentSorts,
  paymentProviders,
  type AdminPaymentListResult,
  type PaymentSort,
} from "../../../lib/donations/adminPayments";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { useAdminPageCopy } from "../adminPageCopy";
import { DataTable, type DataTableColumn } from "../DataTable";
import { useAdminCopy } from "../i18n/copy";
import { cn } from "../../../lib/utils";
import { ActiveFilterChips, type ActiveFilterChip } from "../ActiveFilterChips";
import { ConfirmActionDialog } from "../ConfirmActionDialog";
import { requiredReasonDialog } from "../confirmActionState";
import { LoadFailure, StatFigure } from "../LoadFailure";
import { SavedFilterControls } from "../SavedFilterControls";
import { StatusPill } from "../StatusBadge";
import { BankStatementDryRunPanel } from "./BankStatementDryRunPanel";
import { paymentsCopy, reconcileDialogCopy } from "./copy";
import { backlogCopy } from "../content/backlogCopy";
import { currentFocusQueueLinks } from "../../../lib/operations/focusQueue";
import { DonationDeliveryWorklist } from "./DonationDeliveryWorklist";
import { ExternalDonationImportPanel } from "./ExternalDonationImportPanel";
import { FinanceToolsDisclosure } from "./FinanceToolsDisclosure";
import { donationFormatCopy } from "./formatCopy";
import { ReconcileDialog } from "./ReconcileDialog";
import { ManualPaymentsQueue } from "./ManualPaymentsQueue";
import { paymentExceptionsCopy } from "./paymentExceptionsCopy";
import { paymentsWorkspaceCopy } from "./paymentsWorkspaceCopy";
import { sendReceiptVoid } from "./receiptVoid";
import { openPendingReceiptWindow, showReceipt } from "./receiptWindow";
import {
  PAYMENT_FILTER_DEFAULTS,
  PAYMENTS_ROUTE,
  type PaymentUiFilters,
} from "./paymentsRouteState";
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
const SORT_VALUES: PaymentSort[] = [...paymentSorts];

export type PaymentsView = "all" | "exceptions" | "records" | "tools";

export function PaymentsReconcile({ view = "all" }: { view?: PaymentsView } = {}) {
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
  const focusCopy = useAdminCopy(backlogCopy).payments;
  const exceptions = useAdminCopy(paymentExceptionsCopy);
  const workspace = useAdminCopy(paymentsWorkspaceCopy);
  const exceptionsOnly = view === "exceptions";
  const [exceptionView, setExceptionView] = useState<"manual" | "transfers" | null>(() =>
    typeof window === "undefined"
      ? exceptionsOnly
        ? "manual"
        : null
      : window.location.hash === "#manual-confirmations"
        ? "manual"
        : window.location.hash === "#unmatched-transfers"
          ? "transfers"
          : exceptionsOnly
            ? "manual"
            : null,
  );
  useEffect(() => {
    if (view === "exceptions" && exceptionView === null) setExceptionView("manual");
  }, [view, exceptionView]);
  const [bankMounted, setBankMounted] = useState(exceptionView === "transfers");
  const manualTab = useRef<HTMLButtonElement>(null);
  const format = useAdminCopy(donationFormatCopy);
  const { filters, query, queryInput, page, setPage, changeFilter, clearQuery, isDebouncing } =
    useListQueryState<PaymentUiFilters>({
      key: PAYMENTS_ROUTE.key,
      initialFilters: PAYMENT_FILTER_DEFAULTS,
      routeState: PAYMENTS_ROUTE,
      debounceMs: 250,
    });
  const pageSize = filters.pageSize;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [pageJump, setPageJump] = useState(String(page));
  useEffect(() => setPageJump(String(page)), [page]);
  const [voidTarget, setVoidTarget] = useState<{ id: string; receiptNo: string } | null>(null);
  // The caught error, written for the current language when it is shown.
  const [exportFailure, setExportFailure] = useState<{ cause: unknown } | null>(null);

  useEffect(() => {
    function closeOpenMenus(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      document
        .querySelectorAll<HTMLDetailsElement>("details[data-payment-actions][open]")
        .forEach((details) => {
          if (!details.contains(target)) details.open = false;
        });
    }
    document.addEventListener("pointerdown", closeOpenMenus);
    return () => document.removeEventListener("pointerdown", closeOpenMenus);
  }, []);

  const paymentSearch = useMemo(
    () =>
      buildPaymentSearchParams({
        ...filters,
        search: query,
        page,
        pageSize,
      }).toString(),
    [query, filters, page, pageSize],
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
  const financeRole = adminRole === "treasurer" || adminRole === "admin";
  const financeActor =
    !identityError &&
    financeRole &&
    identityData?.admin.status === "active" &&
    liveActor === identityData.admin.authUserId
      ? identityData.admin.authUserId
      : null;
  const focusPayment =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("backlog") === "payment";
  const [focusSkipped, setFocusSkipped] = useState<string[]>([]);
  const [focusCompletion, setFocusCompletion] = useState<{
    message: string;
    completedId: string;
    viewHref?: string;
  } | null>(null);
  const focusLinks = currentFocusQueueLinks({
    pathname: "/admin/payments",
    search: "?backlog=payment",
  });
  useEffect(() => {
    if (focusPayment && financeActor) {
      const stored = readBacklogSkipped("payment-manual", financeActor);
      setFocusSkipped(stored);
      setFocusCompletion(null);
      rememberBacklogProgress("payment-manual", { actorId: financeActor, skipped: stored });
    }
  }, [focusPayment, financeActor]);
  const summary = data?.summary ?? {
    awaitingReconcile: 0,
    awaitingReceipt: 0,
    confirmedAmountCents: 0,
  };
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const pageStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const pageEnd = Math.min(total, page * pageSize);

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

  function skipFocusPayment(paymentId: string) {
    if (!financeActor) return;
    setFocusCompletion(null);
    const next = [...focusSkipped, paymentId].filter(Boolean).slice(-100);
    setFocusSkipped(next);
    rememberBacklogProgress("payment-manual", { actorId: financeActor, skipped: next });
  }

  function restartFocusPayments() {
    if (!financeActor) return;
    setFocusCompletion(null);
    setFocusSkipped([]);
    clearBacklogSkips("payment-manual", { actorId: financeActor });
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
    type RowAction = {
      key: string;
      label: string;
      icon: ReactNode;
      onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
      disabled: boolean;
      dialog?: boolean;
    };
    const reconcileAction: RowAction = {
      key: "reconcile",
      label: reconcileCopy.title,
      icon: <CheckCircle2 className="h-4 w-4" aria-hidden />,
      onClick: (event) => setReconcileTarget({ payment, trigger: event.currentTarget }),
      disabled: false,
      dialog: true,
    };
    const issueAction: RowAction = {
      key: "issue",
      label: copy.issueReceipt,
      icon: <FileCheck className="h-4 w-4" aria-hidden />,
      onClick: () => issueReceipt.mutate(payment.donation.id),
      disabled: issueReceipt.isPending,
    };
    const downloadAction: RowAction | null =
      issued && issued.status === "issued"
        ? {
            key: "download",
            label: copy.downloadReceipt,
            icon: <Download className="h-4 w-4" aria-hidden />,
            onClick: () => void downloadReceipt(issued),
            disabled: downloadPending,
          }
        : null;
    const publishAction: RowAction | null =
      issued && !issued.published_at && canPublishReceipt(payment, receipts, adminRole)
        ? {
            key: "publish",
            label: copy.publishReceipt,
            icon: <Send className="h-4 w-4" aria-hidden />,
            onClick: () => publishReceipt.mutate(issued),
            disabled: publishReceipt.isPending,
          }
        : null;
    const voidAction: RowAction | null =
      canVoidReceipt(payment, receipts, adminRole) && issued
        ? {
            key: "void",
            label: copy.voidReceipt,
            icon: <FileX className="h-4 w-4" aria-hidden />,
            onClick: () => setVoidTarget({ id: issued.id, receiptNo: issued.receipt_no }),
            disabled: voidReceipt.isPending,
          }
        : null;

    const allActions = [
      ...(canReconcile(payment, adminRole) ? [reconcileAction] : []),
      ...(canIssueReceipt(payment, receipts, adminRole) ? [issueAction] : []),
      ...(publishAction ? [publishAction] : []),
      ...(downloadAction ? [downloadAction] : []),
      ...(voidAction ? [voidAction] : []),
    ];
    if (allActions.length === 0) return <span className="text-[var(--color-text-muted)]">—</span>;

    const primary = allActions[0];
    const overflow = allActions.slice(1);
    const closeOverflow = (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.currentTarget.closest("details")?.removeAttribute("open");
    };
    const actionButton = (action: RowAction, variant: "default" | "outline") => (
      <Button
        key={action.key}
        type="button"
        size="sm"
        variant={variant}
        className={variant === "outline" ? "justify-start whitespace-nowrap" : "whitespace-nowrap"}
        aria-haspopup={action.dialog ? "dialog" : undefined}
        disabled={action.disabled}
        onClick={(event) => {
          closeOverflow(event);
          action.onClick(event);
        }}
      >
        {action.icon}
        {action.label}
      </Button>
    );

    return (
      <div className="flex flex-wrap items-start justify-end gap-1">
        {actionButton(
          primary,
          primary.key === "issue" || primary.key === "download" ? "outline" : "default",
        )}
        {overflow.length > 0 && (
          <details
            data-payment-actions
            className="shrink-0"
            onKeyDown={(event) => {
              if (event.key !== "Escape" || !event.currentTarget.open) return;
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }}
          >
            <summary
              aria-label={copy.moreActionsFor(payment.donation.supporter.name)}
              className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-md border border-[var(--color-border)] px-2 text-xs font-medium text-[var(--color-panel)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] [&::-webkit-details-marker]:hidden"
            >
              {copy.moreActionsShort}
            </summary>
            <div className="mt-1 flex w-44 flex-col gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-sm">
              {overflow.map((action) => actionButton(action, "outline"))}
            </div>
          </details>
        )}
      </div>
    );
  }

  const columns: DataTableColumn<AdminPaymentRow>[] = [
    {
      id: "supporter",
      header: copy.columns.supporter,
      className: "min-w-[12rem]",
      cell: (payment) => (
        <div>
          <div className="font-medium text-[var(--color-panel)]">
            {payment.donation.supporter.name}
          </div>
          <div className="break-all text-xs text-[var(--color-text-muted)]">
            {payment.donation.supporter.email}
          </div>
        </div>
      ),
    },
    {
      id: "details",
      header: copy.columns.details,
      className: "min-w-[15rem] max-w-[22rem]",
      cell: (payment) => (
        <div className="space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="font-medium text-[var(--color-panel)]">
              {copy.providerNames[payment.provider] ?? payment.provider}
            </span>
            <span className="break-all text-xs text-[var(--color-text-muted)]">
              {payment.provider_ref ?? "—"}
            </span>
          </div>
          {payment.bank_reference && (
            <div className="break-all text-xs text-[var(--color-text-muted)]">
              {copy.bankReferenceLabel}: {payment.bank_reference}
            </div>
          )}
          <div className="break-words text-sm text-[var(--color-panel)]">
            {paymentPurposeText(payment.donation, copy)}
          </div>
          <div className="text-xs text-[var(--color-text-muted)]">
            {copy.columns.created}: {format.timestamp(payment.created_at)}
            {payment.received_at && (
              <span className="block">
                {copy.receivedAt(format.timestamp(payment.received_at))}
              </span>
            )}
          </div>
        </div>
      ),
    },
    {
      id: "amount",
      header: copy.columns.amount,
      nowrap: true,
      className: "min-w-[8rem]",
      cell: (payment) => (
        <span className="font-medium">
          {format.money(payment.amount_cents)}
          {Boolean(payment.refunded_cents) && (
            <small className="block max-w-[14rem] whitespace-normal">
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
      id: "statusAndReceipt",
      header: copy.columns.statusAndReceipt,
      nowrap: true,
      className: "min-w-[9.5rem]",
      cell: (payment) => {
        const pill = paymentStatusPill(payment.status, copy);
        const receipt = receiptPill(payment, receipts, copy);
        return (
          <div className="flex flex-col items-start gap-1">
            <StatusPill tone={pill.tone} className="w-max">
              {pill.label}
            </StatusPill>
            {receipt ? (
              <StatusPill tone={receipt.tone} className="w-max">
                {receipt.label}
              </StatusPill>
            ) : (
              <span className="text-xs text-[var(--color-text-muted)]">—</span>
            )}
          </div>
        );
      },
    },
    {
      id: "actions",
      header: copy.columns.actions,
      className: "w-[11rem] min-w-[11rem]",
      nowrap: true,
      cell: rowActions,
    },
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
              {(copy.providerNames[payment.provider] ?? payment.provider) +
                " · " +
                paymentPurposeText(payment.donation, copy)}
            </div>
            <div className="mt-1 text-xs text-[var(--color-text-muted)]">
              {copy.columns.created}: {format.timestamp(payment.created_at)}
            </div>
          </div>
          <div className="text-right font-medium">{format.money(payment.amount_cents)}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <StatusPill tone={statusPill.tone} className="w-max">
            {statusPill.label}
          </StatusPill>
          {rPill && (
            <StatusPill tone={rPill.tone} className="w-max">
              {rPill.label}
            </StatusPill>
          )}
        </div>
        {rowActions(payment)}
      </div>
    );
  }

  const summaryCards: Array<{
    key: string;
    label: string;
    value: string;
    filterStatus?: "pending" | "succeeded";
  }> = [
    {
      key: "awaitingReconcile",
      label: copy.summary.awaitingReconcile,
      value: String(summary.awaitingReconcile),
      filterStatus: "pending",
    },
    {
      key: "awaitingReceipt",
      label: copy.summary.awaitingReceipt,
      value: String(summary.awaitingReceipt),
    },
    {
      key: "confirmedAmount",
      label: copy.summary.confirmedAmount,
      value: format.money(summary.confirmedAmountCents),
      filterStatus: "succeeded",
    },
  ];
  const activeFilterCount =
    (filters.status !== "all" ? 1 : 0) +
    (filters.provider !== "all" ? 1 : 0) +
    (filters.createdFrom ? 1 : 0) +
    (filters.createdTo ? 1 : 0);
  const activeChips: ActiveFilterChip[] = [];
  if (query.trim()) {
    activeChips.push({
      key: "query",
      label: copy.filterLabels.search,
      value: query.trim(),
      onRemove: clearQuery,
    });
  }
  if (filters.status !== "all") {
    activeChips.push({
      key: "status",
      label: copy.filterLabels.status,
      value: copy.paymentStatus[filters.status],
      onRemove: () => changeFilter({ status: "all" }),
    });
  }
  if (filters.provider !== "all") {
    activeChips.push({
      key: "provider",
      label: copy.filterLabels.provider,
      value: copy.providerNames[filters.provider],
      onRemove: () => changeFilter({ provider: "all" }),
    });
  }
  if (filters.createdFrom) {
    activeChips.push({
      key: "createdFrom",
      label: copy.filterLabels.createdFrom,
      value: filters.createdFrom,
      onRemove: () => changeFilter({ createdFrom: "" }),
    });
  }
  if (filters.createdTo) {
    activeChips.push({
      key: "createdTo",
      label: copy.filterLabels.createdTo,
      value: filters.createdTo,
      onRemove: () => changeFilter({ createdTo: "" }),
    });
  }

  const activity = activityQuery.data?.activity;
  const financeTools = (
    <>
      <DonationDeliveryWorklist />
      <ExternalDonationImportPanel
        onPaymentsChanged={refresh}
        key={`imports:${identityData?.admin.authUserId ?? "unknown"}`}
        actorUserId={identityData?.admin.authUserId}
      />
    </>
  );

  return (
    <div className="space-y-5">
      {reconcileTarget && canReconcile(reconcileTarget.payment, adminRole) && (
        <ReconcileDialog
          paymentId={reconcileTarget.payment.id}
          supporterName={reconcileTarget.payment.donation.supporter.name}
          amountLabel={format.money(reconcileTarget.payment.amount_cents)}
          savedBankReference={reconcileTarget.payment.bank_reference}
          onClose={() => setReconcileTarget(null)}
          onReconciled={() => {
            refresh();
            if (focusPayment && financeActor) {
              rememberBacklogProgress("payment-manual", {
                actorId: financeActor,
                skipped: focusSkipped,
              });
            }
          }}
          onFullyReconciled={() => {
            if (!focusPayment || !reconcileTarget) return;
            setFocusCompletion({
              message: focusCopy.reconciled,
              completedId: reconcileTarget.payment.id,
            });
          }}
          restoreFocus={() =>
            (reconcileTarget.trigger.isConnected
              ? reconcileTarget.trigger
              : exceptionView === "manual"
                ? manualTab.current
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
      {financeActor && view !== "records" && view !== "tools" && (
        <section
          aria-label={exceptions.heading}
          className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
        >
          <h2 className="font-semibold">{exceptions.heading}</h2>
          <div role="group" aria-label={exceptions.heading} className="flex flex-wrap gap-2">
            <Button
              ref={manualTab}
              type="button"
              variant={exceptionView === "manual" ? "default" : "outline"}
              aria-pressed={exceptionView === "manual"}
              onClick={() => setExceptionView("manual")}
            >
              {exceptions.manual}
            </Button>
            <Button
              type="button"
              variant={exceptionView === "transfers" ? "default" : "outline"}
              aria-pressed={exceptionView === "transfers"}
              onClick={() => {
                setBankMounted(true);
                setExceptionView("transfers");
              }}
            >
              {exceptions.transfers}
            </Button>
            {view === "all" && exceptionView && (
              <Button type="button" variant="ghost" onClick={() => setExceptionView(null)}>
                {exceptions.records}
              </Button>
            )}
          </div>
          {exceptionView === "manual" && (
            <ManualPaymentsQueue
              key={financeActor}
              actorUserId={financeActor}
              onReview={(payment, trigger) => setReconcileTarget({ payment, trigger })}
              focus={
                focusPayment
                  ? {
                      skipped: focusSkipped,
                      onSkip: skipFocusPayment,
                      onRestart: restartFocusPayments,
                      completion: focusCompletion,
                      backHref: focusLinks.filteredHref,
                    }
                  : undefined
              }
            />
          )}
          {bankMounted && (
            <div hidden={exceptionView !== "transfers"}>
              <BankStatementDryRunPanel
                key={`${financeActor}:${adminRole}`}
                actorUserId={financeActor}
                onPaymentsChanged={refresh}
                exceptions
              />
            </div>
          )}
        </section>
      )}
      <div
        hidden={
          view === "exceptions" ||
          view === "tools" ||
          (view === "all" && exceptionView !== null && Boolean(financeActor))
        }
        className="space-y-5"
      >
        <section className="grid gap-3 sm:grid-cols-3">
          {summaryCards.map((card) => {
            const active = Boolean(card.filterStatus && filters.status === card.filterStatus);
            const body = (
              <>
                <p className="text-xs font-medium uppercase tracking-wide text-[var(--color-text-muted)]">
                  {card.label}
                </p>
                <p className="mt-2 text-xl font-bold text-[var(--color-panel)]">
                  <StatFigure
                    value={card.value}
                    failed={paymentsFailed}
                    loading={isLoading || paymentsQuery.isPlaceholderData}
                  />
                </p>
                {card.filterStatus && (
                  <p className="mt-2 text-xs text-[var(--color-primary)]">
                    {active ? copy.summaryActiveFilter : copy.summaryFilterHint}
                  </p>
                )}
              </>
            );
            return card.filterStatus ? (
              <button
                key={card.key}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  changeFilter({
                    status: active ? "all" : (card.filterStatus ?? "all"),
                  })
                }
                className={cn(
                  "rounded-lg border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
                  active
                    ? "border-[var(--color-primary)] bg-[var(--color-primary-highlight)]"
                    : "border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-primary)] hover:bg-[var(--color-surface-offset)]",
                )}
              >
                {body}
              </button>
            ) : (
              <div
                key={card.key}
                className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
              >
                {body}
              </div>
            );
          })}
        </section>

        <SavedFilterControls
          screen="payments"
          actorId={identityData?.admin.authUserId}
          buildPreset={() => {
            const params = new URLSearchParams();
            PAYMENTS_ROUTE.write(params, filters, 1);
            return params.toString();
          }}
          onRestore={(preset) => {
            clearQuery();
            changeFilter(
              PAYMENTS_ROUTE.read(new URLSearchParams(preset), PAYMENT_FILTER_DEFAULTS).filters,
            );
          }}
        />
        <ActiveFilterChips
          chips={activeChips}
          onClearAll={() => {
            clearQuery();
            changeFilter({
              status: "all",
              provider: "all",
              createdFrom: "",
              createdTo: "",
            });
          }}
        />

        <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--color-border)] p-3 md:hidden">
            <span className="text-sm font-semibold text-[var(--color-panel)]">
              {copy.filtersHeading}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-expanded={filtersOpen}
              aria-controls="payment-reconcile-filters"
              onClick={() => setFiltersOpen((current) => !current)}
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden />
              {filtersOpen ? copy.hideFilters : copy.showFilters}
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-[var(--color-primary-highlight)] px-1.5 text-xs text-[var(--color-primary)]">
                  {activeFilterCount}
                </span>
              )}
            </Button>
          </div>
          <div
            id="payment-reconcile-filters"
            className={cn(
              "flex-wrap items-center gap-2 p-3",
              filtersOpen ? "flex" : "hidden md:flex",
            )}
          >
            <Input
              {...queryInput}
              aria-label={copy.searchPlaceholder}
              placeholder={copy.searchPlaceholder}
              className="min-h-11 w-full max-w-xs"
              ref={searchInput}
            />
            <Select
              value={filters.status}
              onValueChange={(value) => changeFilter({ status: value as PaymentFilters["status"] })}
            >
              <SelectTrigger
                className="min-h-11 w-full sm:w-36"
                aria-label={copy.statusFilterLabel}
              >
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
              onValueChange={(value) =>
                changeFilter({ provider: value as PaymentFilters["provider"] })
              }
            >
              <SelectTrigger
                className="min-h-11 w-full sm:w-36"
                aria-label={copy.providerFilterLabel}
              >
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
            <Input
              type="date"
              aria-label={copy.createdFromLabel}
              value={filters.createdFrom ?? ""}
              max={filters.createdTo || undefined}
              onChange={(event) => changeFilter({ createdFrom: event.target.value })}
              className="min-h-11 w-full sm:w-40"
            />
            <Input
              type="date"
              aria-label={copy.createdToLabel}
              value={filters.createdTo ?? ""}
              min={filters.createdFrom || undefined}
              onChange={(event) => changeFilter({ createdTo: event.target.value })}
              className="min-h-11 w-full sm:w-40"
            />
            <Select
              value={filters.sort ?? "created_at"}
              onValueChange={(value) => changeFilter({ sort: value as PaymentSort })}
            >
              <SelectTrigger className="min-h-11 w-full sm:w-40" aria-label={copy.sortLabel}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORT_VALUES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {copy.sortOptions[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={filters.direction ?? "desc"}
              onValueChange={(value) =>
                changeFilter({ direction: value as PaymentFilters["direction"] })
              }
            >
              <SelectTrigger
                className="min-h-11 w-full sm:w-36"
                aria-label={copy.sortDirectionLabel}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="desc">
                  {filters.sort === "amount_cents" ? copy.highestFirst : copy.newestFirst}
                </SelectItem>
                <SelectItem value="asc">
                  {filters.sort === "amount_cents" ? copy.lowestFirst : copy.oldestFirst}
                </SelectItem>
              </SelectContent>
            </Select>
            <div className="flex flex-col items-start gap-1 sm:ml-auto sm:items-end">
              {/* The export route is treasurer/admin only; staff always got 403 (BUG-28). */}
              {(adminRole === "treasurer" || adminRole === "admin") && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isDebouncing}
                  onClick={() => void handleExport()}
                >
                  <Download className="h-4 w-4" aria-hidden />
                  {pageCopy.common.exportCsv}
                </Button>
              )}
              {exportFailure && (
                <p role="alert" className="text-xs text-[var(--color-error)]">
                  {adminErrorMessage(exportFailure.cause, language) ?? copy.exportFailed}
                </p>
              )}
            </div>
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
          loading={isLoading}
          empty={copy.noPayments}
          error={paymentsQuery.error}
          failureTitle={
            isPaymentSearchTooBroad(paymentsQuery.error)
              ? copy.searchTooBroad(PAYMENT_SEARCH_CANDIDATE_LIMIT)
              : undefined
          }
          onRetry={() => void paymentsQuery.refetch()}
          accessibleLabel={copy.tableLabel}
          renderMobileCard={renderMobileCard}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--color-text-muted)]">
          <span>
            {hasCurrentTotal && page <= totalPages && copy.range(pageStart, pageEnd, total)}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={String(pageSize)}
              onValueChange={(value) => changeFilter({ pageSize: Number(value) })}
            >
              <SelectTrigger className="h-9 w-20" aria-label={copy.rowsPerPage}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {paymentPageSizes.map((value) => (
                  <SelectItem key={value} value={String(value)}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={page <= 1 || isFetching}
              aria-label={copy.previousPage}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden />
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
              <ChevronRight className="h-4 w-4" aria-hidden />
            </Button>
            <form
              className="flex items-center gap-1"
              onSubmit={(event) => {
                event.preventDefault();
                const target = Number(pageJump);
                if (Number.isInteger(target) && target >= 1) {
                  setPage(Math.min(totalPages, target));
                }
              }}
            >
              <label htmlFor="payment-page-jump" className="sr-only">
                {copy.pageJumpLabel}
              </label>
              <Input
                id="payment-page-jump"
                type="number"
                min={1}
                max={totalPages}
                value={pageJump}
                onChange={(event) => setPageJump(event.target.value)}
                className="h-9 w-16 text-center"
                aria-label={copy.pageJumpLabel}
              />
              <Button type="submit" size="sm" variant="outline" disabled={isFetching}>
                {copy.goToPage}
              </Button>
            </form>
          </div>
        </div>

        {/* The payment list comes first; the reconcile, failed job and import tools sit
          below it, collapsed, for the treasurer and admin roles that can use them. */}
        {financeRole && view === "all" && (
          <FinanceToolsDisclosure>{financeTools}</FinanceToolsDisclosure>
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
      {view === "tools" && financeRole && (
        <div className="space-y-5">
          <section
            aria-label={workspace.relatedTools}
            className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
          >
            <h2 className="text-lg font-semibold text-[var(--color-panel)]">
              {workspace.relatedTools}
            </h2>
            <div className="flex flex-wrap gap-2">
              <Link
                to="/admin/payment-methods"
                className="inline-flex min-h-11 items-center rounded-lg border border-[var(--color-border)] px-3 text-sm font-semibold text-[var(--color-panel)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                {workspace.paymentMethods}
              </Link>
              <Link
                to="/admin/sponsorships"
                className="inline-flex min-h-11 items-center rounded-lg border border-[var(--color-border)] px-3 text-sm font-semibold text-[var(--color-panel)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                {workspace.sponsorships}
              </Link>
              <Link
                to="/admin/supporters"
                className="inline-flex min-h-11 items-center rounded-lg border border-[var(--color-border)] px-3 text-sm font-semibold text-[var(--color-panel)] hover:bg-[var(--color-surface-offset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                {workspace.supporters}
              </Link>
            </div>
          </section>
          <FinanceToolsDisclosure defaultOpen>{financeTools}</FinanceToolsDisclosure>
        </div>
      )}
    </div>
  );
}
