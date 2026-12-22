import { describe, expect, test } from "bun:test";

import { refreshPendingSoepayDonation } from "./soepay-status.server";
import type { SoepayOrder } from "./soepay-client.server";

function statusClient(payment: Record<string, unknown> | null, error: unknown = null) {
  const filters: Array<[string, unknown]> = [];
  return {
    filters,
    client: {
      from(table: string) {
        expect(table).toBe("payment");
        return {
          select() {
            return {
              eq(column: string, value: unknown) {
                filters.push([column, value]);
                return this;
              },
              in(column: string, value: unknown) {
                filters.push([column, value]);
                return this;
              },
              maybeSingle() {
                return Promise.resolve({ data: payment, error });
              },
            };
          },
        };
      },
    },
  };
}

const pendingPayment = {
  id: "payment-test",
  provider_ref: "soepay-order-test",
  amount_cents: 30_000,
  status: "pending",
};

const paidOrder: SoepayOrder = {
  id: "soepay-order-test",
  status: "COMPLETED",
  currency: "HKD",
  totalCents: 30_000,
  paid: true,
  paidDate: "2026-12-22T10:00:00Z",
  paymentMethod: "VISA",
  paymentLinkUrl: null,
};

describe("pending Soepay status refresh", () => {
  test("reconciles a paid order after checking amount and currency", async () => {
    const { client, filters } = statusClient(pendingPayment);
    const reconciled: unknown[] = [];
    const result = await refreshPendingSoepayDonation({
      donationId: "donation-test",
      client: client as never,
      createClient: () => ({ getOrder: async () => paidOrder }),
      reconcile: async (args) => {
        reconciled.push(args);
        return { kind: "applied" as const };
      },
    });

    expect(filters).toEqual([
      ["donation_id", "donation-test"],
      ["provider", "soepay"],
      ["status", ["pending", "succeeded"]],
    ]);
    expect(reconciled[0]).toMatchObject({
      provider: "soepay",
      providerRef: "soepay-order-test",
      providerEventId: "refresh:order:soepay-order-test:COMPLETED:paid:2026-12-22T10:00:00Z",
      eventType: "order.completed",
      providerSettlement: { amountCents: 30_000, currency: "HKD" },
      payload: {
        source: "status_refresh",
        id: "soepay-order-test",
        status: "COMPLETED",
        totalCents: 30_000,
      },
    });
    expect(result).toMatchObject({ kind: "reconciled" });
  });

  test.each([
    ["amount", { totalCents: 29_999 }],
    ["currency", { currency: "USD" }],
    ["currency missing", { currency: null }],
    ["order id", { id: "other-order" }],
  ] as const)("fails closed on a %s mismatch", async (_label, mismatch) => {
    const { client } = statusClient(pendingPayment);
    let reconciliations = 0;
    const result = await refreshPendingSoepayDonation({
      donationId: "donation-test",
      client: client as never,
      createClient: () => ({ getOrder: async () => ({ ...paidOrder, ...mismatch }) }),
      reconcile: async () => {
        reconciliations += 1;
      },
    });

    expect(reconciliations).toBe(0);
    expect(result).toEqual({ kind: "pending", providerStatus: "details_mismatch" });
  });

  test("leaves an unpaid order pending without reconciling", async () => {
    const { client } = statusClient(pendingPayment);
    let reconciliations = 0;
    const result = await refreshPendingSoepayDonation({
      donationId: "donation-test",
      client: client as never,
      createClient: () => ({
        getOrder: async () => ({ ...paidOrder, status: "PENDING", paid: false, paidDate: null }),
      }),
      reconcile: async () => {
        reconciliations += 1;
      },
    });

    expect(reconciliations).toBe(0);
    expect(result).toEqual({ kind: "pending", providerStatus: "pending" });
  });

  test.each(["CANCELLED", "EXPIRED", "FAILED"] as const)(
    "marks a pending payment failed when the provider reports %s",
    async (status) => {
      const { client } = statusClient(pendingPayment);
      const failures: unknown[] = [];
      let reconciliations = 0;
      const result = await refreshPendingSoepayDonation({
        donationId: "donation-test",
        client: client as never,
        createClient: () => ({
          getOrder: async () => ({
            ...paidOrder,
            status,
            paid: false,
            paidDate: null,
            totalCents: null,
            currency: null,
          }),
        }),
        reconcile: async () => {
          reconciliations += 1;
        },
        fail: async (args) => {
          failures.push(args);
          return { kind: "failed" as const };
        },
      });

      expect(reconciliations).toBe(0);
      expect(failures[0]).toMatchObject({
        provider: "soepay",
        providerRef: "soepay-order-test",
        providerEventId: `refresh:order:soepay-order-test:${status}:unpaid:`,
        eventType: `order.${status.toLowerCase()}`,
        payload: {
          source: "status_refresh",
          id: "soepay-order-test",
          status,
          paid: false,
        },
      });
      expect(result).toEqual({ kind: "failed", result: { kind: "failed" } });
    },
  );

  test("reconciles a paid order even when a stale failed status is present", async () => {
    const { client } = statusClient(pendingPayment);
    const reconciled: unknown[] = [];
    let failures = 0;
    const result = await refreshPendingSoepayDonation({
      donationId: "donation-test",
      client: client as never,
      createClient: () => ({
        getOrder: async () => ({ ...paidOrder, status: "CANCELLED", paid: true }),
      }),
      reconcile: async (args) => {
        reconciled.push(args);
        return { kind: "applied" as const };
      },
      fail: async () => {
        failures += 1;
      },
    });

    expect(failures).toBe(0);
    expect(reconciled[0]).toMatchObject({
      providerSettlement: { amountCents: 30_000, currency: "HKD" },
      providerEventId: "refresh:order:soepay-order-test:CANCELLED:paid:2026-12-22T10:00:00Z",
    });
    expect(result).toMatchObject({ kind: "reconciled" });
  });

  test("recovers idempotent side effects for an already-succeeded Soepay payment", async () => {
    const { client } = statusClient({ ...pendingPayment, status: "succeeded" });
    const recovered: string[] = [];
    const result = await refreshPendingSoepayDonation({
      donationId: "donation-test",
      client: client as never,
      recoverSideEffects: async (_client, paymentId) => recovered.push(paymentId),
      createClient: () => {
        throw new Error("provider client must not be used");
      },
    });

    expect(recovered).toEqual(["payment-test"]);
    expect(result).toEqual({ kind: "recovered" });
  });

  test("fails closed without a persisted Soepay order id", async () => {
    const { client } = statusClient({ ...pendingPayment, provider_ref: null });
    let clientCreations = 0;
    const result = await refreshPendingSoepayDonation({
      donationId: "donation-test",
      client: client as never,
      createClient: () => {
        clientCreations += 1;
        throw new Error("must not be called");
      },
    });

    expect(clientCreations).toBe(0);
    expect(result).toEqual({ kind: "not_applicable" });
  });

  test("swallows provider errors and leaves the local state pending", async () => {
    const { client } = statusClient(pendingPayment);
    const result = await refreshPendingSoepayDonation({
      donationId: "donation-test",
      client: client as never,
      createClient: () => ({
        getOrder: async () => {
          throw new Error("transport unavailable");
        },
      }),
    });

    expect(result).toEqual({ kind: "pending", providerStatus: "unavailable" });
  });

  test("returns not_applicable for donations without Soepay payments", async () => {
    const { client } = statusClient(null);
    const result = await refreshPendingSoepayDonation({
      donationId: "donation-test",
      client: client as never,
      createClient: () => {
        throw new Error("must not be called");
      },
    });
    expect(result).toEqual({ kind: "not_applicable" });
  });
});
