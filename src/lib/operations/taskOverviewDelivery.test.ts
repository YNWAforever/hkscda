import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "bun:test";

import { createSupabaseTaskRepository } from "./taskOverview.server";

test("failed delivery task count includes retryable and attention-required jobs", async () => {
  const calls: unknown[][] = [];
  const query = {
    select() {
      return this;
    },
    order() {
      return this;
    },
    limit() {
      return this;
    },
    eq(...args: unknown[]) {
      calls.push(["eq", ...args]);
      return this;
    },
    or(...args: unknown[]) {
      calls.push(["or", ...args]);
      return this;
    },
    then(resolve: (value: unknown) => void) {
      resolve({ data: [], count: 2, error: null });
    },
  };
  const client = { from: () => query } as unknown as SupabaseClient;
  expect((await createSupabaseTaskRepository(client).count("delivery_attention")).count).toBe(2);
  expect(calls).toContainEqual(["or", "status.eq.retryable,status.eq.attention_required"]);
});

test("task overview repository reads all role metrics through one SQL RPC", async () => {
  const calls: Array<{ name: string; args: unknown }> = [];
  const client = {
    rpc: async (name: string, args: unknown) => {
      calls.push({ name, args });
      return {
        data: [
          {
            task_key: "payment_pending",
            item_count: 2,
            oldest_at: "2026-10-01T00:00:00Z",
            previews: [
              {
                id: "00000000-0000-4000-8000-000000000001",
                title: "Fixture donor",
                subtitle: "fps",
                provider: "fps",
                amountCents: 50000,
                at: "2026-10-01T00:00:00Z",
              },
            ],
          },
          { task_key: "delivery_attention", item_count: 0, oldest_at: null },
        ],
        error: null,
      };
    },
  } as unknown as SupabaseClient;

  const metrics = await createSupabaseTaskRepository(client).overview?.("treasurer");

  expect(calls).toEqual([{ name: "admin_task_overview_v2", args: { p_role: "treasurer" } }]);
  expect(metrics?.get("payment_pending")).toEqual({
    count: 2,
    oldestAt: "2026-10-01T00:00:00Z",
    previews: [
      {
        id: "00000000-0000-4000-8000-000000000001",
        title: "Fixture donor",
        subtitle: "fps",
        at: "2026-10-01T00:00:00Z",
        caseId: null,
        amountCents: 50000,
        provider: "fps",
        kind: null,
      },
    ],
  });
  expect(metrics?.get("delivery_attention")).toEqual({ count: 0, oldestAt: null });
});

test("task overview falls back to the count-only RPC when previews are not deployed yet", async () => {
  const calls: string[] = [];
  const client = {
    rpc: async (name: string) => {
      calls.push(name);
      if (name === "admin_task_overview_v2")
        return {
          data: null,
          error: { code: "PGRST202", message: "function not in schema cache" },
        };
      return {
        data: [{ task_key: "payment_pending", item_count: 2, oldest_at: null }],
        error: null,
      };
    },
  } as unknown as SupabaseClient;

  const metrics = await createSupabaseTaskRepository(client).overview?.("treasurer");

  expect(calls).toEqual(["admin_task_overview_v2", "admin_task_overview"]);
  expect(metrics?.get("payment_pending")).toEqual({ count: 2, oldestAt: null });
});

test("task overview falls back to per-card reads when the RPC migration is not deployed yet", async () => {
  const tables: string[] = [];
  const client = {
    rpc: async () => ({
      data: null,
      error: { code: "PGRST202", message: "function not in schema cache" },
    }),
    from: (table: string) => {
      tables.push(table);
      return {
        select() {
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        eq() {
          return this;
        },
        is() {
          return this;
        },
        lt() {
          return this;
        },
        or() {
          return this;
        },
        then(resolve: (value: unknown) => void) {
          resolve({
            data: table === "payment" ? [] : [{ created_at: "2026-12-01T00:00:00Z" }],
            count: table === "payment" ? null : 2,
            error: null,
          });
        },
      };
    },
  } as unknown as SupabaseClient;

  const metrics = await createSupabaseTaskRepository(client).overview?.("treasurer");

  expect(tables).toEqual([
    "payment",
    "donation_delivery_job",
    "sponsorship_payment_proof",
    "sponsorship_pledge",
  ]);
  expect(metrics?.has("payment_pending")).toBe(false);
  expect(metrics?.get("delivery_attention")).toEqual({
    count: 2,
    oldestAt: "2026-12-01T00:00:00Z",
  });
  expect(metrics?.size).toBe(3);
});
