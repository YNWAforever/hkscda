import { describe, expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  getAdoptionLifetimeTotal,
  getAdoptionMonthlyCounts,
  getAdoptionSpeciesTotals,
  getManualAdoptionMonthlyCounts,
} from "./publicImpactRepository.server";

type FakeResult = {
  data?: unknown[] | null;
  count?: number | null;
  error?: { message: string } | null;
};

function createBuilder(calls: unknown[], result: FakeResult) {
  const builder: Record<string, unknown> = {
    select(columns: string, options?: unknown) {
      calls.push({ name: "select", columns, options });
      return builder;
    },
    eq(column: string, value: unknown) {
      calls.push({ name: "eq", column, value });
      return builder;
    },
    is(column: string, value: unknown) {
      calls.push({ name: "is", column, value });
      return builder;
    },
    gte(column: string, value: unknown) {
      calls.push({ name: "gte", column, value });
      return builder;
    },
    lt(column: string, value: unknown) {
      calls.push({ name: "lt", column, value });
      return builder;
    },
    in(column: string, values: unknown[]) {
      calls.push({ name: "in", column, values });
      return builder;
    },
    order(column: string, options?: unknown) {
      calls.push({ name: "order", column, options });
      return builder;
    },
    limit(count: number) {
      calls.push({ name: "limit", count });
      return builder;
    },
    then(resolve: (value: FakeResult) => void) {
      resolve(result);
    },
  };
  return builder;
}

function createClient(results: Record<string, FakeResult | FakeResult[]>) {
  const calls: unknown[] = [];
  const cursors: Record<string, number> = {};
  const client = {
    calls,
    from(table: string) {
      calls.push({ name: "from", table });
      const entry = results[table];
      if (Array.isArray(entry)) {
        const i = cursors[table] ?? 0;
        cursors[table] = i + 1;
        return createBuilder(calls, entry[i]);
      }
      return createBuilder(calls, entry ?? { data: [], count: 0, error: null });
    },
  };
  return client as unknown as SupabaseClient & { calls: unknown[] };
}

describe("getAdoptionLifetimeTotal", () => {
  test("counts successful_adoption rows that were not later returned", async () => {
    const client = createClient({ successful_adoption: { count: 342, error: null } });
    await expect(getAdoptionLifetimeTotal(client)).resolves.toBe(342);
    expect(client.calls).toEqual([
      { name: "from", table: "successful_adoption" },
      { name: "select", columns: "id", options: { count: "exact", head: true } },
      { name: "is", column: "returned_at", value: null },
    ]);
  });

  test("throws when the count query errors", async () => {
    const client = createClient({
      successful_adoption: { count: null, error: { message: "connection refused" } },
    });
    await expect(getAdoptionLifetimeTotal(client)).rejects.toThrow("connection refused");
  });
});

describe("getAdoptionSpeciesTotals", () => {
  test("joins successful_adoption to animals.type and tallies by species", async () => {
    const client = createClient({
      successful_adoption: [
        { count: 3, error: null },
        {
          data: [{ animal_id: "a1" }, { animal_id: "a2" }, { animal_id: "a3" }],
          error: null,
        },
      ],
      animals: {
        data: [
          { id: "a1", type: "cat" },
          { id: "a2", type: "cat" },
          { id: "a3", type: "dog" },
        ],
        error: null,
      },
    });

    await expect(getAdoptionSpeciesTotals(client)).resolves.toEqual({ cat: 2, dog: 1 });
  });

  test("tallies duplicate animal_id rows as separate adoption events, not distinct animals", async () => {
    // Rows written before BUG-02 may hold two unreturned adoptions for one animal.
    // Species totals count events (rows), not distinct animals, so that cat + dog
    // stays equal to getAdoptionLifetimeTotal.
    const client = createClient({
      successful_adoption: [
        { count: 3, error: null },
        {
          data: [{ animal_id: "a1" }, { animal_id: "a1" }, { animal_id: "a2" }],
          error: null,
        },
      ],
      animals: {
        data: [
          { id: "a1", type: "cat" },
          { id: "a2", type: "dog" },
        ],
        error: null,
      },
    });

    await expect(getAdoptionSpeciesTotals(client)).resolves.toEqual({ cat: 2, dog: 1 });
  });

  test("throws when successful_adoption row count exceeds the species-totals fetch limit", async () => {
    const client = createClient({
      successful_adoption: [{ count: 5001, error: null }],
    });

    await expect(getAdoptionSpeciesTotals(client)).rejects.toThrow(/5001/);
  });

  test("selects only animal_id, id, and type - nothing adopter- or case-identifying", async () => {
    const client = createClient({
      successful_adoption: [
        { count: 1, error: null },
        { data: [{ animal_id: "a1" }], error: null },
      ],
      animals: { data: [{ id: "a1", type: "cat" }], error: null },
    });

    await getAdoptionSpeciesTotals(client);

    const selects = client.calls.filter((c) => (c as { name: string }).name === "select");
    expect(selects).toEqual([
      { name: "select", columns: "id", options: { count: "exact", head: true } },
      { name: "select", columns: "animal_id", options: undefined },
      { name: "select", columns: "id, type", options: undefined },
    ]);
  });

  test("reads only unreturned adoptions for both the guard count and the animal ids", async () => {
    // An animal adopted, returned and re-homed has a returned row and a new row; only the
    // new row is a public adoption.
    const client = createClient({
      successful_adoption: [
        { count: 1, error: null },
        { data: [{ animal_id: "a1" }], error: null },
      ],
      animals: { data: [{ id: "a1", type: "cat" }], error: null },
    });

    await expect(getAdoptionSpeciesTotals(client)).resolves.toEqual({ cat: 1, dog: 0 });
    const filters = client.calls.filter((c) => (c as { name: string }).name === "is");
    expect(filters).toEqual([
      { name: "is", column: "returned_at", value: null },
      { name: "is", column: "returned_at", value: null },
    ]);
  });

  test("returns zero totals with no animals query when there are no adoptions", async () => {
    const client = createClient({
      successful_adoption: [
        { count: 0, error: null },
        { data: [], error: null },
      ],
    });
    await expect(getAdoptionSpeciesTotals(client)).resolves.toEqual({ cat: 0, dog: 0 });
  });
});

describe("getAdoptionMonthlyCounts", () => {
  test("issues 12 range-filtered counts and keys them by YYYY-MM", async () => {
    const now = new Date("2026-08-15T00:00:00.000Z");
    const monthlyResults: FakeResult[] = Array.from({ length: 12 }, (_, i) => ({
      count: i === 11 ? 5 : 0,
      error: null,
    }));
    const client = createClient({ successful_adoption: monthlyResults });

    const counts = await getAdoptionMonthlyCounts(client, now);

    expect(counts["2026-08"]).toBe(5);
    expect(counts["2026-07"]).toBe(0);
    expect(Object.keys(counts)).toHaveLength(12);
    // Every monthly trend count excludes adoptions that were later returned.
    const returnedFilters = client.calls.filter(
      (c) => (c as { name: string; column?: string }).name === "is",
    );
    expect(returnedFilters).toHaveLength(12);
    expect(returnedFilters).toContainEqual({ name: "is", column: "returned_at", value: null });
  });
});

describe("getManualAdoptionMonthlyCounts", () => {
  test("keys stored association figures by YYYY-MM for the requested months", async () => {
    const client = createClient({
      adoption_impact_months: {
        data: [
          {
            month: "2026-03-01",
            count: 12,
            version: 1,
            updated_at: "2026-03-08T00:00:00.000Z",
          },
        ],
        error: null,
      },
    });
    await expect(getManualAdoptionMonthlyCounts(client, ["2026-03", "2026-04"])).resolves.toEqual({
      "2026-03": 12,
    });
    expect(client.calls).toContainEqual({
      name: "in",
      column: "month",
      values: ["2026-03-01", "2026-04-01"],
    });
  });
});
