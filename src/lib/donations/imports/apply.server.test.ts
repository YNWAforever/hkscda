import { describe, expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import { ImportConflictError, applyDonationImport } from "./apply.server";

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
