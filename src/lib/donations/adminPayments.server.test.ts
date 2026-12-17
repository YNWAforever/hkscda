import { describe, expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  listAdminPaymentExportRows,
  listAdminPaymentPage,
  listManualConfirmationPage,
} from "./adminPayments.server";
import {
  PAYMENT_EXPORT_ROW_CAP,
  PAYMENT_SEARCH_CANDIDATE_LIMIT,
  PAYMENT_SEARCH_TOO_BROAD_CODE,
  PAYMENT_SUMMARY_RPC,
} from "./adminPayments.server";
import { AdminApiError } from "../admin/session";
import { createRequestTiming, requestTimingContext } from "../operations/requestTiming.server";
import {
  isPaymentSearchTooBroad,
  summarizePayments,
  type AdminReceiptRow,
  type SummarizablePaymentRow,
} from "./adminPayments";

const ACTOR = "00000000-0000-4000-8000-000000000001";

function listPage(client: SupabaseClient, search: Record<string, string>) {
  return listAdminPaymentPage(client, search, ACTOR);
}

type QueryCall = { table: string; method: string; payload?: unknown; options?: unknown };

/** PostgREST `ilike` operand as a RegExp: `%` any run, `_` one char, `\\x` a literal x. */
function ilikePattern(operand: string) {
  let source = "";
  for (let index = 0; index < operand.length; index += 1) {
    const char = operand[index];
    if (char === "\\" && index + 1 < operand.length) {
      index += 1;
      source += operand[index].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else if (char === "%") source += ".*";
    else if (char === "_") source += ".";
    else source += char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source}$`, "is");
}

class FakeQuery {
  private eqFilters: Array<{ column: string; value: unknown }> = [];
  private inFilters: Array<{ column: string; value: unknown[] }> = [];
  private gteFilters: Array<{ column: string; value: unknown }> = [];
  private ltFilters: Array<{ column: string; value: unknown }> = [];
  private overlapFilters: Array<{ column: string; value: unknown[] }> = [];
  private orFilters: Array<Array<{ column: string; pattern: RegExp }>> = [];
  private orderings: Array<{ column: string; ascending: boolean; nullsFirst: boolean }> = [];
  private rangeBounds: { from: number; to: number } | null = null;
  private selectedOptions: { count?: string } | null = null;

  constructor(
    private readonly table: string,
    private readonly rows: Record<string, unknown>[],
    private readonly calls: QueryCall[],
    private readonly serverRowCap: number,
  ) {}

  select(columns: string, options?: unknown) {
    this.calls.push({ table: this.table, method: "select", payload: columns, options });
    this.selectedOptions = (options as { count?: string } | undefined) ?? null;
    return this;
  }

  eq(column: string, value: unknown) {
    this.calls.push({ table: this.table, method: "eq", payload: { column, value } });
    this.eqFilters.push({ column, value });
    return this;
  }

  in(column: string, value: unknown) {
    this.calls.push({ table: this.table, method: "in", payload: { column, value } });
    this.inFilters.push({ column, value: value as unknown[] });
    return this;
  }
  gte(column: string, value: unknown) {
    this.calls.push({ table: this.table, method: "gte", payload: { column, value } });
    this.gteFilters.push({ column, value });
    return this;
  }
  lt(column: string, value: unknown) {
    this.calls.push({ table: this.table, method: "lt", payload: { column, value } });
    this.ltFilters.push({ column, value });
    return this;
  }

  or(filters: string) {
    this.calls.push({ table: this.table, method: "or", payload: filters });
    this.orFilters.push(
      filters.split(",").map((filter) => {
        const [column, , ...pattern] = filter.split(".");
        return { column, pattern: ilikePattern(pattern.join(".")) };
      }),
    );
    return this;
  }

  overlaps(column: string, value: unknown) {
    this.calls.push({ table: this.table, method: "overlaps", payload: { column, value } });
    this.overlapFilters.push({ column, value: value as unknown[] });
    return this;
  }

  order(column: string, options?: unknown) {
    this.calls.push({ table: this.table, method: "order", payload: column, options });
    this.orderings.push({
      column,
      ascending: (options as { ascending?: boolean } | undefined)?.ascending ?? true,
      nullsFirst: (options as { nullsFirst?: boolean } | undefined)?.nullsFirst ?? false,
    });
    return this;
  }

  range(from: number, to: number) {
    this.calls.push({ table: this.table, method: "range", payload: { from, to } });
    this.rangeBounds = { from, to };
    return this;
  }

  limit(count: number) {
    this.calls.push({ table: this.table, method: "limit", payload: count });
    this.rangeBounds = { from: 0, to: count - 1 };
    return this;
  }

  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }

  private execute() {
    let rows = this.rows.filter((row) =>
      this.eqFilters.every((filter) => row[filter.column] === filter.value),
    );
    rows = rows.filter((row) =>
      this.inFilters.every((filter) => filter.value.includes(row[filter.column])),
    );
    const compareOrdered = (left: unknown, right: unknown) => {
      const leftTime = typeof left === "string" ? Date.parse(left) : Number.NaN;
      const rightTime = typeof right === "string" ? Date.parse(right) : Number.NaN;
      if (!Number.isNaN(leftTime) && !Number.isNaN(rightTime)) return leftTime - rightTime;
      if (typeof left === "number" && typeof right === "number") return left - right;
      return String(left).localeCompare(String(right));
    };
    rows = rows.filter((row) =>
      this.gteFilters.every((filter) => compareOrdered(row[filter.column], filter.value) >= 0),
    );
    rows = rows.filter((row) =>
      this.ltFilters.every((filter) => compareOrdered(row[filter.column], filter.value) < 0),
    );
    rows = rows.filter((row) =>
      this.orFilters.every((group) =>
        group.some((filter) => filter.pattern.test(String(row[filter.column] ?? ""))),
      ),
    );
    rows = rows.filter((row) =>
      this.overlapFilters.every((filter) => {
        const value = row[filter.column];
        return Array.isArray(value) && value.some((item) => filter.value.includes(item));
      }),
    );
    rows = [...rows].sort((left, right) => {
      for (const ordering of this.orderings) {
        const leftValue = left[ordering.column];
        const rightValue = right[ordering.column];
        if (leftValue == null || rightValue == null) {
          if (leftValue == null && rightValue == null) continue;
          const nullResult = leftValue == null ? 1 : -1;
          return ordering.nullsFirst ? -nullResult : nullResult;
        }
        if (leftValue === rightValue) continue;
        const comparison = compareOrdered(leftValue, rightValue);
        return ordering.ascending ? comparison : -comparison;
      }
      return 0;
    });
    const count = rows.length;
    if (this.rangeBounds) rows = rows.slice(this.rangeBounds.from, this.rangeBounds.to + 1);
    rows = rows.slice(0, this.serverRowCap);
    return { data: rows, error: null, count: this.selectedOptions?.count ? count : null };
  }
}

function paymentRow(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    provider: "fps",
    provider_ref: `REF-${id}`,
    amount_cents: 10000,
    status: "pending",
    received_at: null,
    bank_reference: null,
    created_at: `2026-07-0${id.length}T00:00:00.000Z`,
    donation_id: `don-${id}`,
    donation: {
      id: `don-${id}`,
      purpose: "general",
      receipt_requested: true,
      custom_purpose: "個案 A",
      status: "pending",
      supporter: {
        id: `sup-${id}`,
        name: `Supporter ${id}`,
        email: `${id}@example.test`,
        phone: null,
        language: "zh-HK",
      },
    },
    ...overrides,
  };
}

function createClient(
  rows: Record<string, unknown>[],
  receipts: Record<string, unknown>[] = [],
  options: {
    serverRowCap?: number;
    tableRows?: Record<string, Record<string, unknown>[]>;
  } = {},
) {
  const calls: QueryCall[] = [];
  const client = {
    /**
     * Reference model of public.admin_payment_summary: the same filters applied to the fake
     * rows, then summarizePayments(), whose semantics the SQL mirrors.
     */
    async rpc(name: string, args: Record<string, unknown>) {
      calls.push({ table: `rpc:${name}`, method: "rpc", payload: args });
      if (name !== PAYMENT_SUMMARY_RPC) throw new Error(`unexpected rpc ${name}`);
      const ids = args.p_payment_ids as string[] | null;
      const createdFrom = args.p_created_from as string | null;
      const createdBefore = args.p_created_before as string | null;
      const payments = (options.tableRows?.payment ?? rows).filter(
        (row) =>
          (args.p_status === "all" || row.status === args.p_status) &&
          (args.p_provider === "all" || row.provider === args.p_provider) &&
          (ids === null || ids.includes(String(row.id))) &&
          (createdFrom === null || Date.parse(String(row.created_at)) >= Date.parse(createdFrom)) &&
          (createdBefore === null ||
            Date.parse(String(row.created_at)) < Date.parse(createdBefore)),
      );
      return {
        data: summarizePayments(
          payments as unknown as SummarizablePaymentRow[],
          (options.tableRows?.receipt ?? receipts) as unknown as AdminReceiptRow[],
        ),
        error: null,
      };
    },
    from(table: string) {
      calls.push({ table, method: "from" });
      const tableRows =
        options.tableRows?.[table] ??
        (table === "payment" ? rows : table === "receipt" ? receipts : []);
      return new FakeQuery(
        table,
        tableRows,
        calls,
        options.serverRowCap ?? Number.POSITIVE_INFINITY,
      );
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

test("manual confirmations are filtered before pagination and ordered oldest first", async () => {
  const { client, calls } = createClient([
    paymentRow("stripe", {
      provider: "stripe",
      status: "pending",
      created_at: "2026-12-01T00:00:00Z",
    }),
    paymentRow("newer", { provider: "fps", status: "pending", created_at: "2026-12-15T00:00:00Z" }),
    paymentRow("older", {
      provider: "payme",
      status: "pending",
      created_at: "2026-12-02T00:00:00Z",
    }),
    paymentRow("confirmed", { provider: "manual", status: "succeeded" }),
  ]);
  const result = await listManualConfirmationPage(client, { pageSize: "1", status: "succeeded" });
  expect(result.total).toBe(2);
  expect(result.payments.map((payment) => payment.id)).toEqual(["older"]);
  expect(calls.every((call) => call.table === "payment")).toBe(true);
});

describe("listAdminPaymentPage", () => {
  test("records payment data access in the rpc timing stage", async () => {
    const { client } = createClient([paymentRow("a")]);
    const timing = createRequestTiming();

    await requestTimingContext.run(timing, () => listPage(client, {}));

    expect(timing.snapshot().rpc).toBeGreaterThanOrEqual(0);
  });

  test("list response shape is stable for the payments route", async () => {
    const { client } = createClient([paymentRow("a")]);

    const result = await listPage(client, {});

    expect(Object.keys(result).sort()).toEqual([
      "page",
      "pageSize",
      "payments",
      "receipts",
      "summary",
      "total",
    ]);
  });

  test("returns a requested page, total count, and all-filter summary", async () => {
    const { client, calls } = createClient([
      paymentRow("a", { status: "pending", provider: "fps" }),
      paymentRow("b", {
        status: "succeeded",
        provider: "fps",
        amount_cents: 20000,
        donation_id: "don-b",
        donation: { ...paymentRow("b").donation, id: "don-b", status: "succeeded" },
      }),
      paymentRow("c", {
        status: "succeeded",
        provider: "fps",
        amount_cents: 30000,
        donation_id: "don-c",
        donation: {
          ...paymentRow("c").donation,
          id: "don-c",
          status: "succeeded",
          receipt_requested: false,
        },
      }),
    ]);

    const result = await listPage(client, {
      provider: "fps",
      page: "2",
      pageSize: "1",
    });

    expect(result.payments.map((row) => row.id)).toEqual(["b"]);
    expect(result.total).toBe(3);
    expect(result.page).toBe(2);
    expect(result.pageSize).toBe(1);
    expect(result.summary).toEqual({
      awaitingReconcile: 1,
      awaitingReceipt: 1,
      confirmedAmountCents: 50000,
    });
    expect(
      calls.filter((call) => call.table === "payment" && call.method === "range"),
    ).toContainEqual({ table: "payment", method: "range", payload: { from: 1, to: 1 } });
    // The summary is one aggregate RPC with the list filters, not a second read of every row.
    expect(calls.filter((call) => call.method === "rpc")).toEqual([
      {
        table: `rpc:${PAYMENT_SUMMARY_RPC}`,
        method: "rpc",
        payload: {
          p_actor: ACTOR,
          p_status: "all",
          p_provider: "fps",
          p_payment_ids: null,
          p_created_from: null,
          p_created_before: null,
        },
      },
    ]);
    expect(
      calls.filter((call) => call.table === "payment" && call.method === "select"),
    ).toHaveLength(1);
  });

  test("a page load reads one page of payments and its receipts, not the whole table", async () => {
    const rows = Array.from({ length: 1001 }, (_, index) =>
      paymentRow(`p-${String(index).padStart(4, "0")}`, {
        status: "succeeded",
        amount_cents: 100,
        donation: {
          ...paymentRow(`p-${index}`).donation,
          id: `don-p-${String(index).padStart(4, "0")}`,
          status: "succeeded",
          receipt_requested: false,
        },
      }),
    );
    const { client, calls } = createClient(rows, [], { serverRowCap: 250 });

    const result = await listPage(client, { page: "1", pageSize: "25" });

    expect(result.total).toBe(1001);
    expect(result.summary.confirmedAmountCents).toBe(100100);
    // Before: every payment in chunks of 1000 plus every receipt in chunks of 200, per load.
    expect(calls.filter((call) => call.table === "payment" && call.method === "range")).toEqual([
      { table: "payment", method: "range", payload: { from: 0, to: 24 } },
    ]);
    const receiptFilters = calls.filter(
      (call) => call.table === "receipt" && call.method === "overlaps",
    );
    expect(receiptFilters).toHaveLength(1);
    expect((receiptFilters[0]?.payload as { value: unknown[] }).value).toHaveLength(25);
  });

  test("passes the resolved search ids to the summary RPC", async () => {
    const { client, calls } = createClient([
      paymentRow("a", { provider_ref: "NEEDLE-1", status: "succeeded" }),
      paymentRow("b", { provider_ref: "OTHER", status: "succeeded" }),
    ]);

    const result = await listPage(client, { q: "NEEDLE", status: "succeeded" });

    expect(result.payments.map((row) => row.id)).toEqual(["a"]);
    expect(result.summary.confirmedAmountCents).toBe(10000);
    expect(calls.find((call) => call.method === "rpc")?.payload).toEqual({
      p_actor: ACTOR,
      p_status: "succeeded",
      p_provider: "all",
      p_payment_ids: ["a"],
      p_created_from: null,
      p_created_before: null,
    });
  });

  test("a search with no match answers an empty summary without calling the RPC", async () => {
    const { client, calls } = createClient([paymentRow("a")]);

    const result = await listPage(client, { q: "nothing-matches" });

    expect(result.total).toBe(0);
    expect(result.summary).toEqual({
      awaitingReconcile: 0,
      awaitingReceipt: 0,
      confirmedAmountCents: 0,
    });
    expect(calls.some((call) => call.method === "rpc")).toBe(false);
  });

  test("a summary RPC failure fails the load instead of showing zeros", async () => {
    const { client } = createClient([paymentRow("a")]);
    (client as unknown as { rpc: unknown }).rpc = async () => ({
      data: null,
      error: { message: "boom" },
    });

    await expect(listPage(client, {})).rejects.toEqual({ message: "boom" });
  });

  // Broad search cap: a single page never loads whole supporter/donation/payment tables.
  const supporters = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      id: `sup-${String(index).padStart(5, "0")}`,
      name: `Supporter ${index}`,
      email: `donor${index}@example.test`,
    }));

  async function captureFailure(run: () => Promise<unknown>) {
    try {
      await run();
    } catch (error) {
      return error;
    }
    return null;
  }

  test("refuses a search matching more supporters than the cap, before reading donations", async () => {
    const { client, calls } = createClient([], [], {
      serverRowCap: 1000,
      tableRows: { supporter: supporters(PAYMENT_SEARCH_CANDIDATE_LIMIT + 1) },
    });

    const failure = await captureFailure(() => listPage(client, { q: "@" }));

    expect(failure).toBeInstanceOf(Response);
    const response = failure as Response;
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as {
      error: { code: string; message: string };
      limit: number;
    };
    expect(body.error.code).toBe(PAYMENT_SEARCH_TOO_BROAD_CODE);
    expect(body.limit).toBe(PAYMENT_SEARCH_CANDIDATE_LIMIT);
    // Refused on the first batch's exact count: no paging through the table, no donation reads.
    expect(calls.filter((call) => call.table === "supporter" && call.method === "range")).toEqual([
      { table: "supporter", method: "range", payload: { from: 0, to: 999 } },
    ]);
    expect(calls.some((call) => call.table === "donation")).toBe(false);
    expect(calls.some((call) => call.method === "rpc")).toBe(false);
  });

  test("refuses when the supporters' donations pass the cap", async () => {
    const donations = Array.from({ length: PAYMENT_SEARCH_CANDIDATE_LIMIT + 1 }, (_, index) => ({
      id: `don-${String(index).padStart(5, "0")}`,
      supporter_id: "sup-00000",
    }));
    const { client, calls } = createClient([], [], {
      tableRows: { supporter: supporters(1), donation: donations },
    });

    const failure = await captureFailure(() => listPage(client, { q: "donor0@" }));

    expect((failure as Response).status).toBe(400);
    expect(calls.some((call) => call.table === "payment" && call.method === "in")).toBe(false);
  });

  test("a search exactly at the cap still answers a page", async () => {
    const rows = Array.from({ length: PAYMENT_SEARCH_CANDIDATE_LIMIT }, (_, index) =>
      paymentRow(`p-${String(index).padStart(4, "0")}`, { provider_ref: `NEEDLE-${index}` }),
    );
    const { client } = createClient(rows, [], { serverRowCap: 250 });

    const result = await listPage(client, { q: "NEEDLE", page: "1", pageSize: "25" });

    expect(result.total).toBe(PAYMENT_SEARCH_CANDIDATE_LIMIT);
    expect(result.payments).toHaveLength(25);
  });

  test("the admin client recognises the refusal by its structured code", async () => {
    const { client } = createClient([], [], {
      tableRows: { supporter: supporters(PAYMENT_SEARCH_CANDIDATE_LIMIT + 1) },
    });
    const response = (await captureFailure(() => listPage(client, { q: "@" }))) as Response;
    const body = (await response.json()) as { error: { code: string; message: string } };

    // fetchAdminJson turns a `{ error: { code, message } }` body into an AdminApiError.
    const asThrown = new AdminApiError({
      status: response.status,
      code: body.error.code,
      message: body.error.message,
    });
    expect(isPaymentSearchTooBroad(asThrown)).toBe(true);
    expect(isPaymentSearchTooBroad(new AdminApiError({ status: 500, message: "x" }))).toBe(false);
    expect(isPaymentSearchTooBroad(null)).toBe(false);
  });

  test("the export keeps its larger cap and answers 413 for a broader search", async () => {
    const { client } = createClient([], [], {
      tableRows: { supporter: supporters(PAYMENT_EXPORT_ROW_CAP + 1) },
    });

    const failure = await captureFailure(() => listAdminPaymentExportRows(client, { q: "@" }));

    expect((failure as Response).status).toBe(413);
    const body = (await (failure as Response).json()) as { limit: number; total: number };
    expect(body).toMatchObject({
      limit: PAYMENT_EXPORT_ROW_CAP,
      total: PAYMENT_EXPORT_ROW_CAP + 1,
    });
  });

  test("loads receipts for page donations beyond the first capped receipt response", async () => {
    const rows = Array.from({ length: 1001 }, (_, index) => {
      const id = `p-${String(index).padStart(4, "0")}`;
      return paymentRow(id, {
        created_at: "2026-07-10T00:00:00.000Z",
        status: "succeeded",
        donation: {
          ...paymentRow(id).donation,
          id: `don-${id}`,
          status: "succeeded",
        },
      });
    });
    const receipts = rows.map((row) => ({
      id: `receipt-${row.id}`,
      receipt_no: `R-${row.id}`,
      donation_ids: [`don-${row.id}`],
      status: "issued",
    }));
    const { client } = createClient(rows, receipts, { serverRowCap: 250 });

    const result = await listPage(client, { page: "41", pageSize: "25" });

    expect(result.payments).toHaveLength(1);
    expect(result.receipts.map((receipt) => receipt.donation_ids[0])).toEqual([
      result.payments[0]?.donation.id,
    ]);
    expect(result.summary.awaitingReceipt).toBe(0);
  });

  test("uses id descending to break ties in created_at pagination", async () => {
    const createdAt = "2026-07-10T12:00:00.000Z";
    const { client } = createClient([
      paymentRow("a", { created_at: createdAt }),
      paymentRow("c", { created_at: createdAt }),
      paymentRow("b", { created_at: createdAt }),
    ]);

    const result = await listPage(client, { page: "1", pageSize: "2" });

    expect(result.payments.map((payment) => payment.id)).toEqual(["c", "b"]);
  });

  test("filters the list and summary by the Hong Kong record-created date range", async () => {
    const { client, calls } = createClient([
      paymentRow("before", {
        created_at: "2026-06-30T15:59:59.000Z",
        status: "succeeded",
      }),
      paymentRow("inside", {
        created_at: "2026-06-30T16:30:00.000Z",
        status: "succeeded",
      }),
      paymentRow("after", {
        created_at: "2026-07-01T16:00:00.000Z",
        status: "succeeded",
      }),
    ]);

    const result = await listPage(client, {
      createdFrom: "2026-07-01",
      createdTo: "2026-07-01",
    });

    expect(result.payments.map((payment) => payment.id)).toEqual(["inside"]);
    expect(result.total).toBe(1);
    expect(result.summary.confirmedAmountCents).toBe(10000);
    expect(calls.some((call) => call.method === "gte")).toBe(true);
    expect(calls.some((call) => call.method === "lt")).toBe(true);
    expect(calls.find((call) => call.method === "rpc")?.payload).toMatchObject({
      p_created_from: "2026-07-01T00:00:00+08:00",
      p_created_before: "2026-07-02T00:00:00+08:00",
    });
  });

  test("sorts by amount or received time on the server and keeps null receipts last", async () => {
    const { client, calls } = createClient([
      paymentRow("small", { amount_cents: 100, received_at: "2026-07-02T00:00:00Z" }),
      paymentRow("large", { amount_cents: 300, received_at: null }),
      paymentRow("middle", { amount_cents: 200, received_at: "2026-07-01T00:00:00Z" }),
    ]);

    const byAmount = await listPage(client, { sort: "amount_cents", direction: "asc" });
    expect(byAmount.payments.map((payment) => payment.id)).toEqual(["small", "middle", "large"]);
    const byReceived = await listPage(client, { sort: "received_at", direction: "asc" });
    expect(byReceived.payments.map((payment) => payment.id)).toEqual(["middle", "small", "large"]);
    expect(calls.filter((call) => call.method === "order").map((call) => call.payload)).toEqual(
      expect.arrayContaining(["amount_cents", "received_at"]),
    );
  });

  test("applies the same date and sort filters to the export", async () => {
    const { client } = createClient([
      paymentRow("old", {
        created_at: "2026-06-30T15:59:59.000Z",
        amount_cents: 900,
      }),
      paymentRow("low", {
        created_at: "2026-07-01T01:00:00.000Z",
        amount_cents: 100,
      }),
      paymentRow("high", {
        created_at: "2026-07-01T02:00:00.000Z",
        amount_cents: 200,
      }),
    ]);

    const rows = await listAdminPaymentExportRows(client, {
      createdFrom: "2026-07-01",
      createdTo: "2026-07-01",
      sort: "amount_cents",
      direction: "desc",
    });

    expect(rows.map((row) => row.paymentId)).toEqual(["high", "low"]);
  });

  test("sanitizes grammar-sensitive q input before building .or filters", async () => {
    const { client, calls } = createClient([]);

    await listPage(client, {
      q: "a,b(vip)",
      provider: "all",
      page: "1",
      pageSize: "10",
    });

    expect(calls.filter((call) => call.method === "or").map((call) => call.payload)).toEqual([
      "provider_ref.ilike.%a%b%vip%,bank_reference.ilike.%a%b%vip%",
      "name.ilike.%a%b%vip%,email.ilike.%a%b%vip%",
    ]);
  });

  test("keeps punctuation-heavy matches after fallback filtering", async () => {
    const { client } = createClient([
      paymentRow("vip", {
        provider_ref: "a,b(vip)",
        bank_reference: null,
      }),
    ]);

    const result = await listPage(client, {
      q: "a,b(vip)",
      provider: "all",
      page: "1",
      pageSize: "10",
    });

    expect(result.payments.map((row) => row.id)).toEqual(["vip"]);
  });

  test("finds a search candidate beyond the first server-capped response", async () => {
    const rows = Array.from({ length: 1001 }, (_, index) =>
      paymentRow(`p-${String(index).padStart(4, "0")}`, {
        provider_ref: index === 1000 ? "FINAL-NEEDLE" : `REF-${index}`,
      }),
    );
    const { client } = createClient(rows, [], { serverRowCap: 250 });

    const result = await listPage(client, {
      q: "FINAL-NEEDLE",
      page: "1",
      pageSize: "25",
    });

    expect(result.payments.map((payment) => payment.id)).toEqual(["p-1000"]);
  });

  test("chunks large search and receipt ID filters while preserving every match", async () => {
    const rows = Array.from({ length: PAYMENT_SEARCH_CANDIDATE_LIMIT }, (_, index) =>
      paymentRow(`p-${String(index).padStart(4, "0")}`, { provider_ref: `NEEDLE-${index}` }),
    );
    const { client, calls } = createClient(rows, [], { serverRowCap: 250 });

    const result = await listPage(client, {
      q: "NEEDLE",
      page: "1",
      pageSize: "25",
    });

    expect(result.total).toBe(PAYMENT_SEARCH_CANDIDATE_LIMIT);
    const arrayFilters = calls.filter((call) => call.method === "in" || call.method === "overlaps");
    expect(arrayFilters.length).toBeGreaterThan(1);
    expect(
      arrayFilters.every(
        (call) =>
          Array.isArray((call.payload as { value?: unknown[] }).value) &&
          (call.payload as { value: unknown[] }).value.length <= 200,
      ),
    ).toBe(true);
  });
});

describe("listAdminPaymentExportRows", () => {
  test("returns every matching filtered row and ignores pagination input", async () => {
    const { client } = createClient([
      paymentRow("a", { status: "pending", provider: "fps" }),
      paymentRow("b", { status: "succeeded", provider: "stripe" }),
    ]);

    const rows = await listAdminPaymentExportRows(client, {
      provider: "fps",
      page: "99",
      pageSize: "1",
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      paymentId: "a",
      provider: "fps",
      purpose: "general",
      customPurpose: "個案 A",
      status: "pending",
      amountCents: 10000,
    });
  });

  test("exports every matching row when the server caps each response", async () => {
    const payments = Array.from({ length: 1001 }, (_, index) =>
      paymentRow(`p-${String(index).padStart(4, "0")}`),
    );
    const { client } = createClient(payments, [], { serverRowCap: 250 });

    const rows = await listAdminPaymentExportRows(client, {});

    expect(rows).toHaveLength(1001);
    expect(new Set(rows.map((row) => row.paymentId)).size).toBe(1001);
  });
});

describe("listAdminPaymentExportRows row cap (BUG-19)", () => {
  const payments = (count: number) =>
    Array.from({ length: count }, (_, index) => paymentRow(`p${String(index).padStart(5, "0")}`));

  test("exports exactly the documented cap", async () => {
    const { client } = createClient(payments(PAYMENT_EXPORT_ROW_CAP));

    const rows = await listAdminPaymentExportRows(client, {});

    expect(rows).toHaveLength(PAYMENT_EXPORT_ROW_CAP);
  });

  test("refuses one row past the cap with a 413 naming the limit", async () => {
    const { client } = createClient(payments(PAYMENT_EXPORT_ROW_CAP + 1));

    let failure: unknown;
    try {
      await listAdminPaymentExportRows(client, {});
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(Response);
    const response = failure as Response;
    expect(response.status).toBe(413);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { error: string; total: number; limit: number };
    expect(body).toMatchObject({
      limit: PAYMENT_EXPORT_ROW_CAP,
      total: PAYMENT_EXPORT_ROW_CAP + 1,
    });
    expect(body.error).toContain(`${PAYMENT_EXPORT_ROW_CAP}`);
    expect(body.error).toContain("Narrow");
  });
});

test("COD filter selects only AlipayHK payments in finance list and export", async () => {
  const { client } = createClient([
    paymentRow("cod-paid", { provider: "cod", status: "succeeded" }),
    paymentRow("stripe-paid", { provider: "stripe", status: "succeeded" }),
  ]);
  const page = await listPage(client, { provider: "cod" });
  expect(page.total).toBe(1);
  expect(page.payments.map((row) => row.id)).toEqual(["cod-paid"]);
  const exported = await listAdminPaymentExportRows(client, { provider: "cod" });
  expect(exported.map((row) => row.paymentId)).toEqual(["cod-paid"]);
});

/** PostgREST answers 416 / PGRST103 when a range starts past the counted rows. */
class RangeCheckedQuery extends FakeQuery {
  private requestedFrom = 0;

  override range(from: number, to: number) {
    this.requestedFrom = from;
    return super.range(from, to);
  }

  override then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) {
    const from = this.requestedFrom;
    return super
      .then((value) => {
        const result = value as { data: unknown[]; count: number | null };
        if (from > 0 && result.count !== null && from >= result.count) {
          return {
            data: null,
            count: null,
            error: {
              code: "PGRST103",
              message: "Requested range not satisfiable",
              details: `An offset of ${from} was requested, but there are only ${result.count} rows.`,
              hint: null,
            },
          };
        }
        return value;
      })
      .then(onfulfilled, onrejected);
  }
}

describe("listAdminPaymentPage past the last page", () => {
  test("BUG-18: a page past the end (PGRST103) is an empty page with the real total, not an error", async () => {
    const rows = [paymentRow("a"), paymentRow("bb")];
    const client = {
      async rpc() {
        return {
          data: { awaitingReconcile: 2, awaitingReceipt: 0, confirmedAmountCents: 0 },
          error: null,
        };
      },
      from(table: string) {
        const tableRows = table === "payment" ? rows : [];
        return new RangeCheckedQuery(table, tableRows, [], Number.POSITIVE_INFINITY);
      },
    } as unknown as SupabaseClient;

    let result: Awaited<ReturnType<typeof listAdminPaymentPage>> | null = null;
    let failure: unknown = null;
    try {
      result = await listPage(client, { page: "3", pageSize: "25" });
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeNull();
    expect(result?.payments).toEqual([]);
    expect(result?.total).toBe(2);
  });
});
