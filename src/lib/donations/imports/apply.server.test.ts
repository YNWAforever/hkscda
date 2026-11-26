import { describe, expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  IMPORT_RESUME_ROW_LIMIT,
  ImportBatchNotFoundError,
  ImportConflictError,
  applyDonationImport,
  resumeDonationImport,
} from "./apply.server";

/** Answers every read with no rows and records each write, so the test sees what apply wrote. */
function fakeClient() {
  const writes: string[] = [];
  const rpcs: string[] = [];
  function builder(table: string) {
    const result = { data: [] as unknown[], error: null };
    const chain: Record<string, unknown> = {};
    let inserted: unknown[] = [];
    for (const method of ["select", "eq", "in", "order", "limit"]) {
      chain[method] = () => chain;
    }
    chain.maybeSingle = async () => ({ data: null, error: null });
    chain.single = async () => ({ data: { id: "batch-1" }, error: null });
    chain.insert = (rows: unknown) => {
      writes.push(table);
      inserted = Array.isArray(rows) ? rows : [rows];
      result.data = inserted.map((row, index) => ({
        id: `${table}-${index}`,
        ordinal: (row as { ordinal?: number }).ordinal,
      }));
      return chain;
    };
    chain.update = () => {
      writes.push(table);
      return chain;
    };
    chain.then = (resolve: (value: typeof result) => unknown) => resolve(result);
    return chain;
  }
  const client = {
    from: (table: string) => builder(table),
    rpc: async (name: string) => {
      rpcs.push(name);
      return { data: { donationId: "d" }, error: null };
    },
  } as unknown as SupabaseClient;
  return { client, writes, rpcs };
}

function giveAsiaCsv(amounts: string[]) {
  const lines = ["time in utc,donation,id,donor email,currency"];
  amounts.forEach((amount, index) => {
    lines.push(
      `2026-10-05 15:51:${String(index).padStart(2, "0")},${amount},recur/${1000 + index}/AB,donor${index}@example.invalid,HKD`,
    );
  });
  return new TextEncoder().encode(lines.join("\n"));
}

describe("applyDonationImport batch ceiling", () => {
  test("refuses a selection above HK$5,000,000 before writing anything", async () => {
    const { client, writes, rpcs } = fakeClient();
    // Eleven HK$500,000 gifts: each row is within the per-row limit, the batch is not.
    const bytes = giveAsiaCsv(Array.from({ length: 11 }, () => "500000"));
    const attempt = applyDonationImport(client, "actor", {
      platform: "give_asia",
      fileName: "big.csv",
      bytes,
      fxRate: null,
    });
    await expect(attempt).rejects.toBeInstanceOf(ImportConflictError);
    await attempt.catch((error: ImportConflictError) =>
      expect(error.code).toBe("batch_limit_exceeded"),
    );
    expect(writes).toEqual([]);
    expect(rpcs).toEqual([]);
  });

  test("imports a selection at the ceiling", async () => {
    const { client, rpcs } = fakeClient();
    const bytes = giveAsiaCsv(Array.from({ length: 10 }, () => "500000"));
    await applyDonationImport(client, "actor", {
      platform: "give_asia",
      fileName: "ok.csv",
      bytes,
      fxRate: null,
    });
    // Every row reaches the per-row RPC; the ceiling did not refuse the batch.
    expect(rpcs).toHaveLength(10);
  });
});

type StoredImportRow = { id: string; batch_id: string; ordinal: number; status: string };

/**
 * A small table-aware fake: filters by eq, orders, limits, honours head counts and records each
 * update with its filters, so a test can see which rows resume touched and how.
 */
function rowStore(options: {
  batches?: Array<{ id: string }>;
  rows?: StoredImportRow[];
  rpc?: (rowId: string) => { data: unknown; error: unknown };
}) {
  const rows = (options.rows ?? []).map((row) => ({ ...row }));
  const rpcCalls: string[] = [];
  const updates: Array<{ table: string; values: Record<string, unknown>; filters: string[] }> = [];
  function builder(table: string) {
    const filters: Array<[string, unknown]> = [];
    let head = false;
    let limit = Number.POSITIVE_INFINITY;
    let update: Record<string, unknown> | null = null;
    const source = () =>
      (table === "donation_import_batch" ? (options.batches ?? []) : rows) as Array<
        Record<string, unknown>
      >;
    const matched = () =>
      source()
        .filter((row) => filters.every(([column, value]) => row[column] === value))
        .sort((left, right) => Number(left.ordinal ?? 0) - Number(right.ordinal ?? 0));
    const chain: Record<string, unknown> = {
      select: (_columns: string, selectOptions?: { head?: boolean }) => {
        head = Boolean(selectOptions?.head);
        return chain;
      },
      eq: (column: string, value: unknown) => {
        filters.push([column, value]);
        return chain;
      },
      order: () => chain,
      limit: (count: number) => {
        limit = count;
        return chain;
      },
      update: (values: Record<string, unknown>) => {
        update = values;
        return chain;
      },
      maybeSingle: async () => ({ data: matched()[0] ?? null, error: null }),
      then: (resolve: (value: unknown) => unknown) => {
        if (update) {
          updates.push({
            table,
            values: update,
            filters: filters.map(([column, value]) => `${column}=${String(value)}`),
          });
          for (const row of matched()) Object.assign(row, update);
          return resolve({ data: null, error: null });
        }
        const found = matched();
        if (head) return resolve({ data: null, error: null, count: found.length });
        return resolve({ data: found.slice(0, limit), error: null });
      },
    };
    return chain;
  }
  const client = {
    from: (table: string) => builder(table),
    rpc: async (_name: string, args: { p_row_id: string }) => {
      rpcCalls.push(args.p_row_id);
      const answer = options.rpc?.(args.p_row_id) ?? {
        data: { donationId: `don-${args.p_row_id}` },
        error: null,
      };
      if (!answer.error) {
        const row = rows.find((candidate) => candidate.id === args.p_row_id);
        if (row) row.status = "imported";
      }
      return answer;
    },
  } as unknown as SupabaseClient;
  return { client, rows, rpcCalls, updates };
}

const BATCH = "11111111-1111-4111-8111-111111111111";

function storedRows(statuses: string[]): StoredImportRow[] {
  return statuses.map((status, index) => ({
    id: `row-${index + 1}`,
    batch_id: BATCH,
    ordinal: index + 1,
    status,
  }));
}

describe("resumeDonationImport", () => {
  test("records only the batch's pending rows, in row order", async () => {
    const store = rowStore({
      batches: [{ id: BATCH }],
      rows: storedRows(["imported", "pending", "failed", "pending", "skipped"]),
    });

    const result = await resumeDonationImport(store.client, "actor", BATCH);

    expect(store.rpcCalls).toEqual(["row-2", "row-4"]);
    expect(result).toEqual({
      batchId: BATCH,
      importedCount: 2,
      failedCount: 0,
      remainingCount: 0,
      rows: [
        {
          rowId: "row-2",
          ordinal: 2,
          status: "imported",
          donationId: "don-row-2",
          errorCode: null,
        },
        {
          rowId: "row-4",
          ordinal: 4,
          status: "imported",
          donationId: "don-row-4",
          errorCode: null,
        },
      ],
    });
  });

  test("stops at the per-call limit and reports what is still pending", async () => {
    const store = rowStore({
      batches: [{ id: BATCH }],
      rows: storedRows(Array.from({ length: 5 }, () => "pending")),
    });

    const first = await resumeDonationImport(store.client, "actor", BATCH, { limit: 2 });
    expect(store.rpcCalls).toEqual(["row-1", "row-2"]);
    expect(first.remainingCount).toBe(3);

    const second = await resumeDonationImport(store.client, "actor", BATCH, { limit: 2 });
    expect(store.rpcCalls).toEqual(["row-1", "row-2", "row-3", "row-4"]);
    expect(second.remainingCount).toBe(1);
  });

  test("the default limit keeps one call bounded", async () => {
    const store = rowStore({
      batches: [{ id: BATCH }],
      rows: storedRows(Array.from({ length: IMPORT_RESUME_ROW_LIMIT + 5 }, () => "pending")),
    });

    const result = await resumeDonationImport(store.client, "actor", BATCH);

    expect(store.rpcCalls).toHaveLength(IMPORT_RESUME_ROW_LIMIT);
    expect(result.remainingCount).toBe(5);
  });

  test("is idempotent: a batch with nothing pending records nothing", async () => {
    const store = rowStore({ batches: [{ id: BATCH }], rows: storedRows(["imported", "failed"]) });

    const result = await resumeDonationImport(store.client, "actor", BATCH);

    expect(store.rpcCalls).toEqual([]);
    expect(store.updates).toEqual([]);
    expect(result).toMatchObject({ importedCount: 0, failedCount: 0, remainingCount: 0, rows: [] });
  });

  test("refuses an unknown batch before touching any row", async () => {
    const store = rowStore({ batches: [], rows: storedRows(["pending"]) });

    await expect(resumeDonationImport(store.client, "actor", BATCH)).rejects.toBeInstanceOf(
      ImportBatchNotFoundError,
    );
    expect(store.rpcCalls).toEqual([]);
  });

  test("a row another import already recorded is a duplicate, and the batch carries on", async () => {
    const store = rowStore({
      batches: [{ id: BATCH }],
      rows: storedRows(["pending", "pending"]),
      rpc: (rowId) =>
        rowId === "row-1"
          ? { data: null, error: { code: "23505", message: "import_duplicate_row" } }
          : { data: { donationId: "don-2" }, error: null },
    });

    const result = await resumeDonationImport(store.client, "actor", BATCH);

    expect(result.rows.map((row) => [row.rowId, row.status, row.errorCode])).toEqual([
      ["row-1", "failed", "duplicate_row"],
      ["row-2", "imported", null],
    ]);
    expect(store.rows.map((row) => row.status)).toEqual(["failed", "imported"]);
    // The outcome is written only while the row is still pending, never over another outcome.
    expect(store.updates).toEqual([
      {
        table: "donation_import_row",
        values: { status: "failed", error_code: "duplicate_row" },
        filters: ["id=row-1", "status=pending"],
      },
    ]);
  });
});

describe("applyDonationImport duplicate rows", () => {
  test("maps the fingerprint refusal to duplicate_row and keeps importing the rest", async () => {
    const { client } = fakeClient();
    let call = 0;
    (client as unknown as { rpc: unknown }).rpc = async () => {
      call += 1;
      return call === 1
        ? { data: null, error: { code: "23505", message: "import_duplicate_row" } }
        : { data: { donationId: `d-${call}` }, error: null };
    };

    const result = await applyDonationImport(client, "actor", {
      platform: "give_asia",
      fileName: "overlap.csv",
      bytes: giveAsiaCsv(["100", "200", "300"]),
      fxRate: null,
    });

    expect(result.importedCount).toBe(2);
    expect(result.failedCount).toBe(1);
    expect(result.rows[0]).toMatchObject({ status: "failed", errorCode: "duplicate_row" });
  });
});

/**
 * A batch for the file already exists. `rowCount` is how many rows it holds; `claimWins` is
 * whether the conditional claim update finds the batch still at the `updated_at` preview read.
 */
function existingBatchClient(options: { rowCount: number; claimWins?: boolean }) {
  const calls: Array<{ table: string; op: string; values?: unknown; filters: string[] }> = [];
  const rpcs: string[] = [];
  function builder(table: string) {
    const filters: string[] = [];
    let op = "select";
    let values: unknown;
    let head = false;
    const record = () => calls.push({ table, op, values, filters });
    const chain: Record<string, unknown> = {
      select: (_columns: string, selectOptions?: { head?: boolean }) => {
        head = Boolean(selectOptions?.head);
        return chain;
      },
      eq: (column: string, value: unknown) => {
        filters.push(`${column}=${String(value)}`);
        return chain;
      },
      in: () => chain,
      insert: (rows: unknown) => {
        op = "insert";
        values = rows;
        return chain;
      },
      update: (next: unknown) => {
        op = "update";
        values = next;
        return chain;
      },
      maybeSingle: async () => {
        record();
        if (table === "donation_import_batch" && op === "select") {
          return {
            data: { id: "batch-old", updated_at: "2026-11-25T01:00:00.123456+00:00" },
            error: null,
          };
        }
        if (table === "donation_import_batch" && op === "update") {
          return { data: options.claimWins === false ? null : { id: "batch-old" }, error: null };
        }
        return { data: null, error: null };
      },
      single: async () => {
        record();
        return { data: { id: "batch-new" }, error: null };
      },
      then: (resolve: (value: unknown) => unknown) => {
        record();
        if (head) return resolve({ data: null, error: null, count: options.rowCount });
        if (op === "insert") {
          const rows = values as Array<{ ordinal: number }>;
          return resolve({
            data: rows.map((row) => ({ id: `row-${row.ordinal}`, ordinal: row.ordinal })),
            error: null,
          });
        }
        return resolve({ data: [], error: null });
      },
    };
    return chain;
  }
  const client = {
    from: (table: string) => builder(table),
    rpc: async (_name: string, args: { p_row_id: string }) => {
      rpcs.push(args.p_row_id);
      return { data: { donationId: `don-${args.p_row_id}` }, error: null };
    },
  } as unknown as SupabaseClient;
  return { client, calls, rpcs };
}

describe("applyDonationImport after a batch whose row insert failed", () => {
  const input = () => ({
    platform: "give_asia" as const,
    fileName: "retry.csv",
    bytes: giveAsiaCsv(["100", "200"]),
    fxRate: null,
  });

  test("a batch with no rows is not a duplicate: the same file is re-imported into it", async () => {
    const { client, calls, rpcs } = existingBatchClient({ rowCount: 0 });

    const result = await applyDonationImport(client, "actor-2", input());

    expect(result.batchId).toBe("batch-old");
    expect(result.importedCount).toBe(2);
    expect(rpcs).toEqual(["row-1", "row-2"]);
    const claim = calls.find(
      (call) => call.table === "donation_import_batch" && call.op === "update",
    );
    // Claimed only while still at the updated_at the preview read.
    expect(claim?.filters).toEqual(["id=batch-old", "updated_at=2026-11-25T01:00:00.123456+00:00"]);
    expect(claim?.values).toMatchObject({ row_count: 2, created_by: "actor-2" });
    // No second batch insert (file_sha256 is unique, so it would fail).
    expect(
      calls.some((call) => call.table === "donation_import_batch" && call.op === "insert"),
    ).toBe(false);
    const rowInsert = calls.find(
      (call) => call.table === "donation_import_row" && call.op === "insert",
    );
    expect((rowInsert?.values as Array<{ batch_id: string }>).map((row) => row.batch_id)).toEqual([
      "batch-old",
      "batch-old",
    ]);
  });

  test("a batch that holds rows still refuses the file as duplicate_file", async () => {
    const { client, calls, rpcs } = existingBatchClient({ rowCount: 2 });

    const attempt = applyDonationImport(client, "actor", input());

    await expect(attempt).rejects.toMatchObject({ code: "duplicate_file" });
    expect(calls.some((call) => call.op !== "select")).toBe(false);
    expect(rpcs).toEqual([]);
  });

  test("losing the claim to a concurrent apply is duplicate_file, with no rows written", async () => {
    const { client, calls, rpcs } = existingBatchClient({ rowCount: 0, claimWins: false });

    const attempt = applyDonationImport(client, "actor", input());

    await expect(attempt).rejects.toMatchObject({ code: "duplicate_file" });
    expect(calls.some((call) => call.table === "donation_import_row" && call.op === "insert")).toBe(
      false,
    );
    expect(rpcs).toEqual([]);
  });
});
