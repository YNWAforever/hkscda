import { describe, expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  createSupabaseAdoptionImpactRepository,
  listAdoptionImpactMonths,
} from "./repository.server";
import { AdoptionImpactConflictError } from "./service";

const actorUserId = "7d3ec361-f0a0-4300-8808-c34ed4e86542";

type Call =
  | { kind: "from"; table: string }
  | { kind: "select"; columns: string }
  | { kind: "in"; column: string; values: string[] }
  | { kind: "order"; column: string }
  | { kind: "rpc"; name: string; args: Record<string, unknown> };

function createClient(options: { rows?: unknown[]; rpc?: { data: unknown; error: unknown } }) {
  const calls: Call[] = [];
  const builder: Record<string, unknown> = {
    select(columns: string) {
      calls.push({ kind: "select", columns });
      return builder;
    },
    in(column: string, values: string[]) {
      calls.push({ kind: "in", column, values });
      return builder;
    },
    order(column: string) {
      calls.push({ kind: "order", column });
      return builder;
    },
    then(resolve: (value: { data: unknown[]; error: unknown }) => void) {
      resolve({ data: options.rows ?? [], error: null });
    },
  };
  const client = {
    from(table: string) {
      calls.push({ kind: "from", table });
      return builder;
    },
    rpc(name: string, args: Record<string, unknown>) {
      calls.push({ kind: "rpc", name, args });
      return Promise.resolve(options.rpc ?? { data: null, error: null });
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

describe("adoption impact repository", () => {
  test("reads only the requested months and maps the date to YYYY-MM", async () => {
    const { client, calls } = createClient({
      rows: [
        {
          month: "2026-03-01",
          count: 12,
          version: 2,
          updated_at: "2026-03-08T00:00:00.000Z",
        },
      ],
    });
    await expect(listAdoptionImpactMonths(client, ["2026-03", "2026-04"])).resolves.toEqual([
      { month: "2026-03", count: 12, version: 2, updatedAt: "2026-03-08T00:00:00.000Z" },
    ]);
    expect(calls).toContainEqual({
      kind: "in",
      column: "month",
      values: ["2026-03-01", "2026-04-01"],
    });
    expect(calls).toContainEqual({ kind: "order", column: "month" });
  });

  test("sends the first day of the month and the reviewed version to the audited RPC", async () => {
    const { client, calls } = createClient({
      rpc: { data: { month: "2026-03-01", count: 9, version: 3 }, error: null },
    });
    const repository = createSupabaseAdoptionImpactRepository(client);
    await expect(
      repository.save({ actorUserId, month: "2026-03", count: 9, expectedVersion: 2 }),
    ).resolves.toEqual({ month: "2026-03", count: 9, version: 3 });
    expect(calls).toContainEqual({
      kind: "rpc",
      name: "upsert_adoption_impact_month_with_audit",
      args: {
        p_actor_user_id: actorUserId,
        p_month: "2026-03-01",
        p_count: 9,
        p_expected_version: 2,
      },
    });
  });

  test("clears with the same version fence and maps a stale version to a conflict", async () => {
    const { client, calls } = createClient({
      rpc: { data: { month: "2026-03-01", version: 2 }, error: null },
    });
    const repository = createSupabaseAdoptionImpactRepository(client);
    await repository.clear({ actorUserId, month: "2026-03", expectedVersion: 2 });
    expect(calls).toContainEqual({
      kind: "rpc",
      name: "delete_adoption_impact_month_with_audit",
      args: { p_actor_user_id: actorUserId, p_month: "2026-03-01", p_expected_version: 2 },
    });

    const stale = createClient({
      rpc: { data: null, error: { code: "40001", message: "stale" } },
    });
    await expect(
      createSupabaseAdoptionImpactRepository(stale.client).clear({
        actorUserId,
        month: "2026-03",
        expectedVersion: 1,
      }),
    ).rejects.toBeInstanceOf(AdoptionImpactConflictError);

    const raced = createClient({
      rpc: { data: null, error: { code: "23505", message: "duplicate key" } },
    });
    await expect(
      createSupabaseAdoptionImpactRepository(raced.client).save({
        actorUserId,
        month: "2026-03",
        count: 9,
        expectedVersion: 0,
      }),
    ).rejects.toBeInstanceOf(AdoptionImpactConflictError);
  });
});
