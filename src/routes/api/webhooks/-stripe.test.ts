import { describe, expect, test } from "bun:test";

import { isFullRefund, stripeWebhookAction } from "./stripe";
import * as stripeModule from "./stripe";

describe("Stripe webhook event routing", () => {
  test("reconciles synchronous and async-succeeded checkout sessions", () => {
    expect(stripeWebhookAction("checkout.session.completed")).toBe("reconcile");
    expect(stripeWebhookAction("checkout.session.async_payment_succeeded")).toBe("reconcile");
  });

  test("fails the donation when an async payment fails or the session expires", () => {
    expect(stripeWebhookAction("checkout.session.async_payment_failed")).toBe("fail");
    expect(stripeWebhookAction("checkout.session.expired")).toBe("fail");
  });

  test("treats refunded charges as refunds", () => {
    expect(stripeWebhookAction("charge.refunded")).toBe("refund");
  });

  test("ignores unrelated events", () => {
    expect(stripeWebhookAction("payment_intent.created")).toBe("ignore");
    expect(stripeWebhookAction("charge.dispute.created")).toBe("ignore");
  });
});

describe("Stripe refund classification", () => {
  test("only a fully-refunded charge counts as a full refund", () => {
    // charge.refunded is true only on full refund; partial refunds leave it
    // false (with amount_refunded > 0) and must not void the whole receipt.
    expect(isFullRefund({ refunded: true })).toBe(true);
    expect(isFullRefund({ refunded: false })).toBe(false);
  });
});

describe("Stripe unmapped refund audit", () => {
  test("retries when durable manual-review audit insertion fails", async () => {
    const client = {
      from: () => ({ insert: async () => ({ error: new Error("audit unavailable") }) }),
    };
    const recordUnmappedStripeRefund = (stripeModule as Record<string, unknown>)
      .recordUnmappedStripeRefund;
    expect(recordUnmappedStripeRefund).toBeFunction();
    if (typeof recordUnmappedStripeRefund !== "function") return;
    await expect(
      recordUnmappedStripeRefund(client as never, {
        chargeId: "ch_1",
        paymentIntent: "pi_1",
        eventId: "evt_1",
      }),
    ).rejects.toThrow("audit unavailable");
  });
});

describe("Stripe charge.refunded handling", () => {
  const refundEvent = (charge: Record<string, unknown>) =>
    ({
      id: "evt_refund_1",
      type: "charge.refunded",
      data: { object: { id: "ch_1", payment_intent: "pi_1", currency: "hkd", ...charge } },
    }) as never;

  test("a partial refund is flagged for manual review instead of silently acknowledged", async () => {
    const reviews: Array<{ args: Record<string, unknown>; review: Record<string, unknown> }> = [];
    let refunds = 0;
    const result = await stripeModule.handleStripeChargeRefunded(
      refundEvent({ refunded: false, amount: 50000, amount_refunded: 20000 }),
      {
        client: {} as never,
        resolveSessionId: async () => "cs_1",
        refund: async () => {
          refunds++;
          return { kind: "not_found" as const };
        },
        review: async (args, review) => {
          reviews.push({ args: args as never, review });
          return { kind: "not_found" as const };
        },
      },
    );
    expect(result).toEqual({ received: true, skipped: "partial_refund" });
    expect(refunds).toBe(0);
    expect(reviews).toHaveLength(1);
    expect(reviews[0]?.args).toMatchObject({
      provider: "stripe",
      providerRef: "cs_1",
      providerEventId: "evt_refund_1",
      eventType: "charge.refunded",
    });
    expect(reviews[0]?.review).toEqual({
      reason: "partial_refund",
      detail: {
        chargeId: "ch_1",
        amountCents: 50000,
        amountRefundedCents: 20000,
        currency: "hkd",
      },
    });
  });

  test("a partial refund whose session cannot be resolved is still recorded for review", async () => {
    const refs: string[] = [];
    await stripeModule.handleStripeChargeRefunded(
      refundEvent({ refunded: false, amount: 50000, amount_refunded: 100 }),
      {
        client: {} as never,
        resolveSessionId: async () => null,
        review: async (args) => {
          refs.push(args.providerRef);
          return { kind: "not_found" as const };
        },
      },
    );
    expect(refs).toEqual([""]);
  });

  test("a full refund reverses the payment through the refund lifecycle", async () => {
    const refunded: string[] = [];
    let reviews = 0;
    const result = await stripeModule.handleStripeChargeRefunded(
      refundEvent({ refunded: true, amount: 50000, amount_refunded: 50000 }),
      {
        client: {} as never,
        resolveSessionId: async () => "cs_1",
        refund: async (args) => {
          refunded.push(args.providerRef);
          return { kind: "not_found" as const };
        },
        review: async () => {
          reviews++;
          return { kind: "not_found" as const };
        },
      },
    );
    expect(result).toEqual({ received: true });
    expect(refunded).toEqual(["cs_1"]);
    expect(reviews).toBe(0);
  });
});
