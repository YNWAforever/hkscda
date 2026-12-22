import { z } from "zod";

import type { AdminRole } from "../admin/access";
import { isReceiptEligible } from "./domain";

export const PAYMENT_RECONCILE_PAGE_SIZE = 25;

/**
 * A free-text payments search resolves to payment ids before the page is read. Above this many
 * candidate rows at any step the server refuses it as too broad (400, `error.code` below) rather
 * than loading whole supporter, donation and payment tables for one page.
 */
export const PAYMENT_SEARCH_CANDIDATE_LIMIT = 1000;
export const PAYMENT_SEARCH_TOO_BROAD_CODE = "payment_search_too_broad";

/** True for the server's "search too broad" refusal of the payments list. */
export function isPaymentSearchTooBroad(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error as { status?: unknown }).status === 400 &&
    (error as { code?: unknown }).code === PAYMENT_SEARCH_TOO_BROAD_CODE
  );
}

export const paymentStatuses = ["pending", "succeeded", "failed", "refunded"] as const;
export const paymentProviders = [
  "stripe",
  "paypal",
  "cod",
  "soepay",
  "fps",
  "payme",
  "manual",
] as const;
export const paymentSorts = ["created_at", "received_at", "amount_cents"] as const;
export const paymentSortDirections = ["asc", "desc"] as const;
export const paymentPageSizes = [10, 25, 50, 100] as const;

export type PaymentStatus = (typeof paymentStatuses)[number];
export type PaymentProvider = (typeof paymentProviders)[number];
export type PaymentSort = (typeof paymentSorts)[number];
export type PaymentSortDirection = (typeof paymentSortDirections)[number];

export type AdminPaymentRow = {
  id: string;
  provider: PaymentProvider;
  provider_ref: string | null;
  amount_cents: number;
  refunded_cents?: number;
  status: PaymentStatus;
  received_at: string | null;
  bank_reference: string | null;
  created_at: string;
  donation: {
    id: string;
    purpose: string;
    custom_purpose: string | null;
    receipt_requested: boolean;
    status: PaymentStatus;
    supporter: {
      id: string;
      name: string;
      email: string;
      phone: string | null;
      language: "zh-HK" | "en";
    };
  };
};

export type AdminReceiptRow = {
  id: string;
  receipt_no: string;
  donation_ids: string[];
  status: "issued" | "void";
  /** Null until staff verify the receipt; the donor cannot see it before then. */
  published_at: string | null;
};

export type PaymentFilters = {
  status: PaymentStatus | "all";
  provider: PaymentProvider | "all";
  search: string;
  /** YYYY-MM-DD in Hong Kong time, filtering when the payment record was created. */
  createdFrom?: string;
  createdTo?: string;
  sort?: PaymentSort;
  direction?: PaymentSortDirection;
};

export type AdminPaymentSearch = PaymentFilters & {
  q?: string;
  page: number;
  pageSize: number;
};

export type PaymentsSummary = {
  awaitingReconcile: number;
  awaitingReceipt: number;
  confirmedAmountCents: number;
};

export type SummarizablePaymentRow = Pick<
  AdminPaymentRow,
  "amount_cents" | "refunded_cents" | "provider" | "status"
> & {
  donation: Pick<AdminPaymentRow["donation"], "id" | "receipt_requested" | "status">;
};

export type AdminPaymentListResult = {
  payments: AdminPaymentRow[];
  receipts: AdminReceiptRow[];
  total: number;
  page: number;
  pageSize: number;
  summary: PaymentsSummary;
};

export const MANUAL_PROVIDERS: PaymentProvider[] = ["fps", "payme", "manual"];

const optionalTrimmed = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
  });

function isValidDateOnly(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toISOString().slice(0, 10) === value;
}

function optionalDateOnly(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed && isValidDateOnly(trimmed) ? trimmed : undefined;
}

/** The half-open UTC bounds for a Hong Kong calendar-day range on payment.created_at. */
export function paymentCreatedRangeBounds(
  createdFrom?: string | null,
  createdTo?: string | null,
): { from: string | null; before: string | null } {
  const fromDate = createdFrom && isValidDateOnly(createdFrom) ? createdFrom : null;
  const toDate = createdTo && isValidDateOnly(createdTo) ? createdTo : null;
  if (!fromDate && !toDate) return { from: null, before: null };
  let before: string | null = null;
  if (toDate) {
    const [year, month, day] = toDate.split("-").map(Number);
    const next = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
    before = `${next}T00:00:00+08:00`;
  }
  return {
    from: fromDate ? `${fromDate}T00:00:00+08:00` : null,
    before,
  };
}

export const adminPaymentSearchSchema = z.object({
  q: optionalTrimmed,
  status: z.enum(["all", ...paymentStatuses]).catch("all"),
  provider: z.enum(["all", ...paymentProviders]).catch("all"),
  createdFrom: optionalTrimmed.transform(optionalDateOnly).catch(undefined),
  createdTo: optionalTrimmed.transform(optionalDateOnly).catch(undefined),
  sort: z.enum(paymentSorts).catch("created_at"),
  direction: z.enum(paymentSortDirections).catch("desc"),
  page: z.coerce.number().int().min(1).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).catch(PAYMENT_RECONCILE_PAGE_SIZE),
});

export const adminPaymentExportSearchSchema = adminPaymentSearchSchema.omit({
  page: true,
  pageSize: true,
});

function positiveInteger(value: number | null | undefined, fallback: number) {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback;
}

function setTrimmed(params: URLSearchParams, key: string, value?: string | null) {
  const trimmed = value?.trim();
  if (trimmed) params.set(key, trimmed);
}

export function buildPaymentSearchParams(
  input: Partial<PaymentFilters> & { page?: number | null; pageSize?: number | null },
) {
  const params = new URLSearchParams();
  setTrimmed(params, "q", input.search);
  if (input.status && input.status !== "all") params.set("status", input.status);
  if (input.provider && input.provider !== "all") params.set("provider", input.provider);
  setTrimmed(params, "createdFrom", optionalDateOnly(input.createdFrom));
  setTrimmed(params, "createdTo", optionalDateOnly(input.createdTo));
  const sort = input.sort ?? "created_at";
  const direction = input.direction ?? "desc";
  if (sort !== "created_at") params.set("sort", sort);
  if (direction !== "desc") params.set("direction", direction);
  params.set("page", String(positiveInteger(input.page, 1)));
  params.set("pageSize", String(positiveInteger(input.pageSize, PAYMENT_RECONCILE_PAGE_SIZE)));
  return params;
}

export function buildPaymentExportSearchParams(input: Partial<PaymentFilters>) {
  const params = new URLSearchParams();
  setTrimmed(params, "q", input.search);
  if (input.status && input.status !== "all") params.set("status", input.status);
  if (input.provider && input.provider !== "all") params.set("provider", input.provider);
  setTrimmed(params, "createdFrom", optionalDateOnly(input.createdFrom));
  setTrimmed(params, "createdTo", optionalDateOnly(input.createdTo));
  const sort = input.sort ?? "created_at";
  const direction = input.direction ?? "desc";
  if (sort !== "created_at") params.set("sort", sort);
  if (direction !== "desc") params.set("direction", direction);
  return params;
}

export function findIssuedReceipt(donationId: string, receipts: AdminReceiptRow[]) {
  return receipts.find(
    (receipt) => receipt.status === "issued" && receipt.donation_ids.includes(donationId),
  );
}

export function findVoidReceipt(donationId: string, receipts: AdminReceiptRow[]) {
  return receipts.find(
    (receipt) => receipt.status === "void" && receipt.donation_ids.includes(donationId),
  );
}

function canManageTreasurerActions(role?: AdminRole | null) {
  return role === undefined || role === "treasurer" || role === "admin";
}

export function canReconcile(payment: AdminPaymentRow, role?: AdminRole | null): boolean {
  return (
    canManageTreasurerActions(role) &&
    payment.status === "pending" &&
    MANUAL_PROVIDERS.includes(payment.provider)
  );
}

export function canIssueReceipt(
  payment: AdminPaymentRow,
  receipts: AdminReceiptRow[],
  role?: AdminRole | null,
): boolean {
  return (
    canManageTreasurerActions(role) &&
    payment.donation.status === "succeeded" &&
    isPaymentReceiptEligible(payment) &&
    !findIssuedReceipt(payment.donation.id, receipts)
  );
}

/**
 * Match the server eligibility rule for the issue action and pending count.
 */
function isPaymentReceiptEligible(payment: {
  amount_cents: number;
  refunded_cents?: number;
  donation: { receipt_requested: boolean };
}) {
  return isReceiptEligible({
    amountCents: payment.amount_cents - (payment.refunded_cents ?? 0),
    receiptRequested: payment.donation.receipt_requested,
  });
}

/** A verified receipt becomes visible to the donor only after this step. */
export function canPublishReceipt(
  payment: AdminPaymentRow,
  receipts: AdminReceiptRow[],
  role?: AdminRole | null,
): boolean {
  return (
    canManageTreasurerActions(role) && Boolean(findIssuedReceipt(payment.donation.id, receipts))
  );
}

export function canVoidReceipt(
  payment: AdminPaymentRow,
  receipts: AdminReceiptRow[],
  role?: AdminRole | null,
): boolean {
  return (
    canManageTreasurerActions(role) && Boolean(findIssuedReceipt(payment.donation.id, receipts))
  );
}

export function summarizePayments(
  payments: SummarizablePaymentRow[],
  receipts: AdminReceiptRow[],
): PaymentsSummary {
  let awaitingReconcile = 0;
  const awaitingReceiptDonationIds = new Set<string>();
  const issuedReceiptDonationIds = new Set(
    receipts
      .filter((receipt) => receipt.status === "issued")
      .flatMap((receipt) => receipt.donation_ids),
  );
  let confirmedAmountCents = 0;
  for (const payment of payments) {
    if (payment.status === "pending" && MANUAL_PROVIDERS.includes(payment.provider)) {
      awaitingReconcile += 1;
    }
    if (
      payment.donation.status === "succeeded" &&
      isPaymentReceiptEligible(payment) &&
      !issuedReceiptDonationIds.has(payment.donation.id)
    ) {
      awaitingReceiptDonationIds.add(payment.donation.id);
    }
    if (payment.status === "succeeded")
      confirmedAmountCents += payment.amount_cents - (payment.refunded_cents ?? 0);
  }
  return {
    awaitingReconcile,
    awaitingReceipt: awaitingReceiptDonationIds.size,
    confirmedAmountCents,
  };
}
