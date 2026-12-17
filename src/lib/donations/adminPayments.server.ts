import type { SupabaseClient } from "@supabase/supabase-js";
import { isRangeNotSatisfiable } from "../postgrestRange";
import { measureRequestStage } from "../operations/requestTiming.server";

import type { PaymentExportRow } from "../crm/csv";
import {
  adminPaymentExportSearchSchema,
  adminPaymentSearchSchema,
  type AdminPaymentListResult,
  type AdminPaymentRow,
  type AdminReceiptRow,
  type PaymentSort,
  type PaymentSortDirection,
  type PaymentsSummary,
  PAYMENT_SEARCH_CANDIDATE_LIMIT,
  PAYMENT_SEARCH_TOO_BROAD_CODE,
  MANUAL_PROVIDERS,
  paymentCreatedRangeBounds,
} from "./adminPayments";

const PAYMENT_SELECT =
  "id,provider,provider_ref,amount_cents,refunded_cents,status,received_at,bank_reference,created_at,donation_id,donation:donation_id(id,purpose,custom_purpose,receipt_requested,status,supporter:supporter_id(id,name,email,phone,language))";
const READ_BATCH_SIZE = 1000;
const FILTER_VALUE_CHUNK_SIZE = 200;

/**
 * The page's three summary figures come from this read-only RPC
 * (20261125150000_admin_payment_summary_rpc.sql), which mirrors summarizePayments() in
 * adminPayments.ts. The list used to read every matching payment and every receipt for them on
 * each load just to compute these.
 */
export const PAYMENT_SUMMARY_RPC = "admin_payment_summary";

// PAYMENT_SEARCH_CANDIDATE_LIMIT caps every step of a search (payments, supporters, their
// donations, their payments), as sponsorshipAdmin's pledge search does. The CSV export keeps its
// own, larger ceiling (PAYMENT_EXPORT_ROW_CAP).
export { PAYMENT_SEARCH_CANDIDATE_LIMIT, PAYMENT_SEARCH_TOO_BROAD_CODE };

export class PaymentSearchTooBroadError extends Error {
  constructor(
    readonly limit: number,
    readonly matched: number | null,
  ) {
    super("Payment search matches too many records");
    this.name = "PaymentSearchTooBroadError";
  }
}

/**
 * The payments CSV export is synchronous: it reads every matching payment, with the supporter's
 * name and email, into memory and answers in one response. Above this many rows the export is
 * refused with a 413 pointing at the filters instead of buffering an unbounded personal-data
 * set (BUG-19). Named so the reader, the route and the tests share one definition.
 */
export const PAYMENT_EXPORT_ROW_CAP = 20_000;

type CountedRangeResult<Row> = {
  data: Row[] | null;
  error: unknown;
  count: number | null;
};

type CountedRangeQuery<Row> = {
  range: (from: number, to: number) => PromiseLike<CountedRangeResult<Row>>;
};

function uniqueChunks(values: string[]) {
  const uniqueValues = [...new Set(values)];
  const chunks: string[][] = [];
  for (let index = 0; index < uniqueValues.length; index += FILTER_VALUE_CHUNK_SIZE) {
    chunks.push(uniqueValues.slice(index, index + FILTER_VALUE_CHUNK_SIZE));
  }
  return chunks;
}

function dedupeRowsById<Row extends { id: string }>(rows: Row[]) {
  return [...new Map(rows.map((row) => [row.id, row])).values()];
}

async function readCountedRange<Row>(
  buildQuery: () => unknown,
  from = 0,
  to?: number,
): Promise<{ rows: Row[]; count: number }> {
  const rows: Row[] = [];
  let nextFrom = from;
  let total = Number.POSITIVE_INFINITY;

  while (nextFrom < total && (to === undefined || nextFrom <= to)) {
    const requestedTo = Math.min(to ?? Number.POSITIVE_INFINITY, nextFrom + READ_BATCH_SIZE - 1);
    const { data, error, count } = await (buildQuery() as CountedRangeQuery<Row>).range(
      nextFrom,
      requestedTo,
    );
    if (isRangeNotSatisfiable(error) && nextFrom === from) {
      // A page past the end: report it empty, with the real total for the pager.
      const first = await (buildQuery() as CountedRangeQuery<Row>).range(0, 0);
      if (first.error) throw first.error;
      return { rows, count: first.count ?? 0 };
    }
    if (error) throw error;

    const batch = data ?? [];
    total = count ?? nextFrom + batch.length;
    if (batch.length === 0) {
      if (nextFrom < total && (to === undefined || nextFrom <= to)) {
        throw new Error(
          "Counted payment read returned no rows before the reported count was exhausted",
        );
      }
      break;
    }

    rows.push(...batch);
    nextFrom += batch.length;
  }

  return { rows, count: Number.isFinite(total) ? total : rows.length };
}

function comparePaymentRows(
  left: AdminPaymentRow,
  right: AdminPaymentRow,
  sort: PaymentSort = "created_at",
  direction: PaymentSortDirection = "desc",
) {
  let comparison = 0;
  if (sort === "amount_cents") {
    comparison = left.amount_cents - right.amount_cents;
  } else if (sort === "received_at") {
    if (left.received_at === null && right.received_at !== null) return 1;
    if (right.received_at === null && left.received_at !== null) return -1;
    if (left.received_at !== right.received_at) {
      comparison = (left.received_at ?? "").localeCompare(right.received_at ?? "");
    }
  } else {
    comparison = left.created_at.localeCompare(right.created_at);
  }
  if (comparison === 0) comparison = left.id.localeCompare(right.id);
  return direction === "asc" ? comparison : -comparison;
}

function escapeLike(value: string) {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function normalizeSearchValue(value: string) {
  // PostgREST .or() uses comma and parentheses for grammar, so keep search terms literal.
  return value
    .replace(/[(),]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s+([%_])/g, "$1");
}

function searchPatternFor(value: string) {
  const tokens = normalizeSearchValue(value).split(" ").filter(Boolean).map(escapeLike);
  return tokens.length > 0 ? `%${tokens.join("%")}%` : "%";
}

type PaymentQueryFilters = {
  status: string;
  provider: string;
  manualOnly?: boolean;
  createdFrom?: string | null;
  createdTo?: string | null;
  sort?: PaymentSort;
  direction?: PaymentSortDirection;
};

function applyPaymentFilters<
  T extends {
    eq: (column: string, value: unknown) => T;
    in: (column: string, value: string[]) => T;
    gte: (column: string, value: string) => T;
    lt: (column: string, value: string) => T;
  },
>(query: T, filters: PaymentQueryFilters, paymentIds?: string[]) {
  let next = query;
  if (filters.status !== "all") next = next.eq("status", filters.status);
  if (filters.provider !== "all") next = next.eq("provider", filters.provider);
  if (filters.manualOnly) next = next.in("provider", MANUAL_PROVIDERS);
  if (paymentIds) next = next.in("id", paymentIds);
  const created = paymentCreatedRangeBounds(filters.createdFrom, filters.createdTo);
  if (created.from) next = next.gte("created_at", created.from);
  if (created.before) next = next.lt("created_at", created.before);
  return next;
}

function applyPaymentOrder<
  T extends {
    order: (column: string, options?: { ascending?: boolean; nullsFirst?: boolean }) => T;
  },
>(query: T, filters: PaymentQueryFilters) {
  const sort = filters.sort ?? "created_at";
  const ascending = (filters.direction ?? "desc") === "asc";
  return query.order(sort, { ascending, nullsFirst: false }).order("id", { ascending });
}

async function selectPaymentRows(
  client: SupabaseClient,
  filters: PaymentQueryFilters,
  options: { from?: number; to?: number } = {},
) {
  return readCountedRange<AdminPaymentRow>(
    () => {
      let query = client.from("payment").select(PAYMENT_SELECT, { count: "exact" });
      query = applyPaymentOrder(query, filters);
      query = applyPaymentFilters(query, filters);
      return query;
    },
    options.from,
    options.to,
  );
}

async function selectAllPaymentRows(
  client: SupabaseClient,
  filters: PaymentQueryFilters,
  paymentIds?: string[],
  maxRows?: number,
) {
  if (paymentIds && paymentIds.length === 0) return [] as AdminPaymentRow[];

  const chunks = paymentIds ? uniqueChunks(paymentIds) : [undefined];
  const rows: AdminPaymentRow[] = [];
  for (const paymentIdChunk of chunks) {
    // Read one row past the cap so an export of exactly `maxRows` still fits (BUG-19).
    const remaining = maxRows === undefined ? undefined : maxRows + 1 - rows.length;
    if (remaining !== undefined && remaining <= 0) break;
    const result = await readCountedRange<AdminPaymentRow>(
      () => {
        let query = client.from("payment").select(PAYMENT_SELECT, { count: "exact" });
        query = applyPaymentOrder(query, filters);
        query = applyPaymentFilters(query, filters, paymentIdChunk);
        return query;
      },
      0,
      remaining === undefined ? undefined : remaining - 1,
    );
    rows.push(...result.rows);
  }

  return dedupeRowsById(rows).sort((left, right) =>
    comparePaymentRows(left, right, filters.sort, filters.direction),
  );
}

function summaryFigure(value: unknown) {
  const figure = typeof value === "string" ? Number(value) : value;
  if (typeof figure !== "number" || !Number.isSafeInteger(figure)) {
    throw new Error("Payment summary RPC returned a malformed figure");
  }
  return figure;
}

async function readPaymentSummary(
  client: SupabaseClient,
  actorUserId: string,
  filters: PaymentQueryFilters,
  paymentIds?: string[],
): Promise<PaymentsSummary> {
  if (paymentIds && paymentIds.length === 0) {
    return { awaitingReconcile: 0, awaitingReceipt: 0, confirmedAmountCents: 0 };
  }
  const created = paymentCreatedRangeBounds(filters.createdFrom, filters.createdTo);
  const { data, error } = await client.rpc(PAYMENT_SUMMARY_RPC, {
    p_actor: actorUserId,
    p_status: filters.status,
    p_provider: filters.provider,
    p_payment_ids: paymentIds ?? null,
    p_created_from: created.from,
    p_created_before: created.before,
  });
  if (error) throw error;
  const summary = (data ?? {}) as Record<string, unknown>;
  return {
    awaitingReconcile: summaryFigure(summary.awaitingReconcile),
    awaitingReceipt: summaryFigure(summary.awaitingReceipt),
    confirmedAmountCents: summaryFigure(summary.confirmedAmountCents),
  };
}

async function listReceiptsForDonationIds(client: SupabaseClient, donationIds: string[]) {
  if (donationIds.length === 0) return [] as AdminReceiptRow[];

  const receipts: AdminReceiptRow[] = [];
  for (const donationIdChunk of uniqueChunks(donationIds)) {
    const result = await readCountedRange<AdminReceiptRow>(() =>
      client
        .from("receipt")
        .select("id,receipt_no,donation_ids,status,published_at", { count: "exact" })
        .overlaps("donation_ids", donationIdChunk)
        .order("id", { ascending: true }),
    );
    receipts.push(...result.rows);
  }

  return dedupeRowsById(receipts);
}

function donationIdsFor(payments: Array<{ donation: { id: string } }>) {
  return [...new Set(payments.map((payment) => payment.donation.id))];
}

function matchesSearch(text: string | null | undefined, search: string) {
  return normalizeSearchValue(text ?? "")
    .toLowerCase()
    .includes(search.toLowerCase());
}

/**
 * Reads one search candidate set, refusing it as too broad as soon as the exact count reported
 * with the first batch passes `limit`, so a broad term ("@") never pages through a whole table.
 */
async function readSearchCandidates(
  buildQuery: () => unknown,
  limit: number,
): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = [];
  let from = 0;
  for (;;) {
    const { data, error, count } = await (
      buildQuery() as CountedRangeQuery<Record<string, unknown>>
    ).range(from, from + READ_BATCH_SIZE - 1);
    if (error) throw error;
    if (count === null || count > limit) throw new PaymentSearchTooBroadError(limit, count);
    const batch = data ?? [];
    rows.push(...batch);
    from += batch.length;
    if (from >= count) break;
    if (batch.length === 0) {
      throw new Error("Payment search returned no rows before the reported count was exhausted");
    }
  }
  return rows;
}

function assertWithinCandidateLimit(size: number, limit: number) {
  if (size > limit) throw new PaymentSearchTooBroadError(limit, size);
}

async function resolveSearchPaymentIds(
  client: SupabaseClient,
  q: string | undefined,
  limit: number,
) {
  const trimmed = q?.trim();
  if (!trimmed) return undefined;

  const normalizedSearch = normalizeSearchValue(trimmed);
  const pattern = searchPatternFor(trimmed);

  const [paymentResult, supporterResult] = await Promise.all([
    readSearchCandidates(
      () =>
        client
          .from("payment")
          .select("id,provider_ref,bank_reference", { count: "exact" })
          .or(`provider_ref.ilike.${pattern},bank_reference.ilike.${pattern}`)
          .order("id", { ascending: true }),
      limit,
    ),
    readSearchCandidates(
      () =>
        client
          .from("supporter")
          .select("id,name,email", { count: "exact" })
          .or(`name.ilike.${pattern},email.ilike.${pattern}`)
          .order("id", { ascending: true }),
      limit,
    ),
  ]);
  const paymentRows = dedupeRowsById(paymentResult.map((row) => ({ ...row, id: String(row.id) })));
  const supporterRows = dedupeRowsById(
    supporterResult.map((row) => ({ ...row, id: String(row.id) })),
  );

  const ids = new Set<string>();
  for (const row of paymentRows ?? []) {
    if (matchesSearch((row as { provider_ref?: string | null }).provider_ref, normalizedSearch)) {
      ids.add(String((row as { id?: string }).id));
      continue;
    }
    if (
      matchesSearch((row as { bank_reference?: string | null }).bank_reference, normalizedSearch)
    ) {
      ids.add(String((row as { id?: string }).id));
    }
  }

  const supporterIds = (supporterRows ?? [])
    .filter(
      (row) =>
        matchesSearch((row as { name?: string | null }).name, normalizedSearch) ||
        matchesSearch((row as { email?: string | null }).email, normalizedSearch),
    )
    .map((row) => String((row as { id?: string }).id));

  if (supporterIds.length === 0) return [...ids];

  const donationIds = new Set<string>();
  for (const supporterIdChunk of uniqueChunks(supporterIds)) {
    const rows = await readSearchCandidates(
      () =>
        client
          .from("donation")
          .select("id", { count: "exact" })
          .in("supporter_id", supporterIdChunk)
          .order("id", { ascending: true }),
      limit,
    );
    for (const row of rows) donationIds.add(String(row.id));
    assertWithinCandidateLimit(donationIds.size, limit);
  }

  if (donationIds.size === 0) return [...ids];

  for (const donationIdChunk of uniqueChunks([...donationIds])) {
    const rows = await readSearchCandidates(
      () =>
        client
          .from("payment")
          .select("id,donation_id", { count: "exact" })
          .in("donation_id", donationIdChunk)
          .order("id", { ascending: true }),
      limit,
    );
    for (const row of rows) ids.add(String(row.id));
    assertWithinCandidateLimit(ids.size, limit);
  }

  return [...ids];
}

function searchTooBroadResponse(error: PaymentSearchTooBroadError) {
  return Response.json(
    {
      error: {
        code: PAYMENT_SEARCH_TOO_BROAD_CODE,
        message: `Payment search matches more than ${error.limit} records. Use a longer search term or narrow the status or provider filter.`,
      },
      limit: error.limit,
    },
    { status: 400, headers: { "cache-control": "no-store" } },
  );
}

/**
 * One page of payments, the receipts for that page's donations, and the filter-wide summary.
 * Reads are bounded by the page (or, for a search, by PAYMENT_SEARCH_CANDIDATE_LIMIT); the
 * summary is aggregated in the database. `actorUserId` is the requireAdmin result's auth user,
 * which the summary RPC re-checks.
 */
export async function listAdminPaymentPage(
  client: SupabaseClient,
  rawSearch: Record<string, string>,
  actorUserId: string,
): Promise<AdminPaymentListResult> {
  const filters = adminPaymentSearchSchema.parse(rawSearch);
  return measureRequestStage("rpc", async () => {
    let paymentIds: string[] | undefined;
    try {
      paymentIds = await resolveSearchPaymentIds(client, filters.q, PAYMENT_SEARCH_CANDIDATE_LIMIT);
    } catch (error) {
      if (error instanceof PaymentSearchTooBroadError) throw searchTooBroadResponse(error);
      throw error;
    }
    const from = (filters.page - 1) * filters.pageSize;

    let pageResult: { rows: AdminPaymentRow[]; count: number };
    if (paymentIds) {
      const filteredRows = await selectAllPaymentRows(client, filters, paymentIds);
      pageResult = {
        rows: filteredRows.slice(from, from + filters.pageSize),
        count: filteredRows.length,
      };
    } else {
      pageResult = await selectPaymentRows(client, filters, {
        from,
        to: from + filters.pageSize - 1,
      });
    }
    const [pageReceipts, summary] = await Promise.all([
      listReceiptsForDonationIds(client, donationIdsFor(pageResult.rows)),
      readPaymentSummary(client, actorUserId, filters, paymentIds),
    ]);

    return {
      payments: pageResult.rows,
      receipts: pageReceipts,
      total: pageResult.count,
      page: filters.page,
      pageSize: filters.pageSize,
      summary,
    };
  });
}

export async function listManualConfirmationPage(
  client: SupabaseClient,
  rawSearch: Record<string, string>,
): Promise<Pick<AdminPaymentListResult, "payments" | "total">> {
  const { page, pageSize } = adminPaymentSearchSchema.parse(rawSearch);
  const from = (page - 1) * pageSize;
  return measureRequestStage("rpc", async () => {
    const result = await selectPaymentRows(
      client,
      { status: "pending", provider: "all", manualOnly: true, direction: "asc" },
      { from, to: from + pageSize - 1 },
    );
    return { payments: result.rows, total: result.count };
  });
}

export async function listAdminPaymentExportRows(
  client: SupabaseClient,
  rawSearch: Record<string, string>,
): Promise<PaymentExportRow[]> {
  const filters = adminPaymentExportSearchSchema.parse(rawSearch);
  let paymentIds: string[] | undefined;
  try {
    paymentIds = await resolveSearchPaymentIds(client, filters.q, PAYMENT_EXPORT_ROW_CAP);
  } catch (error) {
    // A search broader than the export cap could never be exported in one file anyway.
    if (error instanceof PaymentSearchTooBroadError) {
      throw Response.json(
        {
          error: `Payments export matches more than ${PAYMENT_EXPORT_ROW_CAP} rows. Narrow the status, provider or search filters and try again.`,
          total: error.matched,
          limit: PAYMENT_EXPORT_ROW_CAP,
        },
        { status: 413, headers: { "cache-control": "no-store" } },
      );
    }
    throw error;
  }
  const rows = await selectAllPaymentRows(client, filters, paymentIds, PAYMENT_EXPORT_ROW_CAP);

  // BUG-19: a synchronous CSV of every matching payment has no safe upper bound without one.
  // Refuse before the audit row and the CSV: nothing was exported, so nothing is audited.
  if (rows.length > PAYMENT_EXPORT_ROW_CAP) {
    throw Response.json(
      {
        error: `Payments export matches more than ${PAYMENT_EXPORT_ROW_CAP} rows. Narrow the status, provider or search filters and try again.`,
        total: rows.length,
        limit: PAYMENT_EXPORT_ROW_CAP,
      },
      { status: 413, headers: { "cache-control": "no-store" } },
    );
  }

  return rows.map((payment) => ({
    paymentId: payment.id,
    supporterName: payment.donation.supporter.name,
    supporterEmail: payment.donation.supporter.email,
    provider: payment.provider,
    amountCents: payment.amount_cents,
    refundedCents:
      payment.status === "refunded" ? payment.amount_cents : (payment.refunded_cents ?? 0),
    purpose: payment.donation.purpose,
    customPurpose: payment.donation.custom_purpose,
    status: payment.status,
    providerRef: payment.provider_ref,
    bankReference: payment.bank_reference,
    receivedAt: payment.received_at,
    createdAt: payment.created_at,
  }));
}
