import { describe, expect, spyOn, test } from "bun:test";
import * as paypalModule from "./paypal";

import {
  getPayPalOrderId,
  getPayPalReconcileOrderId,
  isPayPalWebhookPayload,
  shouldCapturePayPalEvent,
  shouldReconcilePayPalEvent,
  handleVerifiedPayPalWebhook,
} from "./paypal";

test("rejects malformed PayPal webhook bodies before configuration lookup", () => {
  expect(isPayPalWebhookPayload(null)).toBe(false);
  expect(isPayPalWebhookPayload({})).toBe(false);
  expect(isPayPalWebhookPayload({ id: "evt-1", event_type: " " })).toBe(false);
  expect(isPayPalWebhookPayload({ id: "evt-1", event_type: "PAYMENT.CAPTURE.COMPLETED" })).toBe(
    true,
  );
});

test("a valid-shaped PayPal webhook returns 503 when provider configuration is missing", async () => {
  const previous = {
    clientId: process.env.PAYPAL_CLIENT_ID,
    clientSecret: process.env.PAYPAL_CLIENT_SECRET,
    webhookId: process.env.PAYPAL_WEBHOOK_ID,
  };
  delete process.env.PAYPAL_CLIENT_ID;
  delete process.env.PAYPAL_CLIENT_SECRET;
  delete process.env.PAYPAL_WEBHOOK_ID;
  const log = spyOn(console, "error").mockImplementation(() => {});
  try {
    const handler = (
      paypalModule.Route as unknown as {
        options: {
          server?: {
            handlers?: {
              POST?: (context: { request: Request }) => Promise<Response>;
            };
          };
        };
      }
    ).options.server?.handlers?.POST;
    expect(handler).toBeDefined();
    if (!handler) return;
    const response = await handler({
      request: new Request("https://hkscda.example/api/webhooks/paypal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "WH-TEST", event_type: "PAYMENT.CAPTURE.COMPLETED" }),
      }),
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "paypal_webhook_unconfigured" });
    expect(log.mock.calls).toEqual([
      ["PayPal webhook unavailable", { configurationField: "PAYPAL_CLIENT_ID" }],
    ]);
  } finally {
    log.mockRestore();
    if (previous.clientId === undefined) delete process.env.PAYPAL_CLIENT_ID;
    else process.env.PAYPAL_CLIENT_ID = previous.clientId;
    if (previous.clientSecret === undefined) delete process.env.PAYPAL_CLIENT_SECRET;
    else process.env.PAYPAL_CLIENT_SECRET = previous.clientSecret;
    if (previous.webhookId === undefined) delete process.env.PAYPAL_WEBHOOK_ID;
    else process.env.PAYPAL_WEBHOOK_ID = previous.webhookId;
  }
});

describe("PayPal refund recovery", () => {
  test("retries a refund whose provider capture has not reached REFUNDED", async () => {
    let refundCalls = 0;
    let reviewCalls = 0;
    await expect(
      handleVerifiedPayPalWebhook(
        {
          id: "evt-refund-pending",
          event_type: "PAYMENT.CAPTURE.REFUNDED",
          resource: {
            id: "refund-pending",
            supplementary_data: { related_ids: { capture_id: "capture-1" } },
          },
        },
        {
          client: {} as never,
          getPayPalCapture: async () => ({
            id: "capture-1",
            status: "COMPLETED",
            supplementary_data: { related_ids: { order_id: "order-1" } },
          }),
          refundProviderPayment: async () => {
            refundCalls++;
            return { kind: "refunded", donationId: "donation-1" };
          },
          flagProviderWebhookForReview: async () => {
            reviewCalls++;
            return { kind: "manual_review", donationId: "donation-1", paymentId: "payment-1" };
          },
        },
      ),
    ).rejects.toThrow("PayPal refund capture has unexpected status: COMPLETED");
    expect(refundCalls).toBe(0);
    expect(reviewCalls).toBe(0);
  });

  test("does not acknowledge an unmapped refund when durable manual review fails", async () => {
    let refundCalls = 0;
    await expect(
      handleVerifiedPayPalWebhook(
        {
          id: "evt-refund-unmapped",
          event_type: "PAYMENT.CAPTURE.REFUNDED",
          resource: { id: "refund-unmapped" },
        },
        {
          client: {} as never,
          flagProviderWebhookForReview: async () => {
            throw new Error("audit unavailable");
          },
          refundProviderPayment: async () => {
            refundCalls++;
            return { kind: "refunded", donationId: "donation-1" };
          },
        },
      ),
    ).rejects.toThrow("audit unavailable");
    expect(refundCalls).toBe(0);
  });
});

describe("PayPal webhook event routing", () => {
  test("captures approved checkout orders without reconciling them as succeeded", () => {
    expect(shouldCapturePayPalEvent("CHECKOUT.ORDER.APPROVED")).toBe(true);
    expect(shouldReconcilePayPalEvent("CHECKOUT.ORDER.APPROVED")).toBe(false);
  });

  test("reconciles only completed capture webhooks", () => {
    expect(shouldReconcilePayPalEvent("PAYMENT.CAPTURE.COMPLETED")).toBe(true);
    expect(shouldReconcilePayPalEvent("PAYMENT.CAPTURE.DENIED")).toBe(false);
  });
});

describe("PayPal order id extraction", () => {
  test("uses resource.id for an approved order event", () => {
    expect(
      getPayPalOrderId({
        id: "evt",
        event_type: "CHECKOUT.ORDER.APPROVED",
        resource: { id: "order-1" },
      }),
    ).toBe("order-1");
  });

  test("reconcile extraction only trusts related_ids.order_id, never the capture id", () => {
    // A capture event: resource.id is the CAPTURE id, the order id lives under
    // supplementary_data.related_ids.
    const capture = {
      id: "evt",
      event_type: "PAYMENT.CAPTURE.COMPLETED",
      resource: {
        id: "capture-1",
        supplementary_data: { related_ids: { order_id: "order-1" } },
      },
    };
    expect(getPayPalReconcileOrderId(capture)).toBe("order-1");
  });

  test("reconcile extraction returns undefined (never the capture id) when related_ids is absent", () => {
    const capture = {
      id: "evt",
      event_type: "PAYMENT.CAPTURE.COMPLETED",
      resource: { id: "capture-1" },
    };
    expect(getPayPalReconcileOrderId(capture)).toBeUndefined();
  });
});

describe("verified PayPal financial events", () => {
  test("an unmapped completed capture is recorded for manual review", async () => {
    const handler = (paypalModule as Record<string, unknown>).handleVerifiedPayPalWebhook;
    expect(handler).toBeFunction();
    if (typeof handler !== "function") return;
    let reviewed: Record<string, unknown> | undefined;
    const result = await handler(
      {
        id: "evt-unmapped-completed",
        event_type: "PAYMENT.CAPTURE.COMPLETED",
        resource: { id: "capture-unmapped" },
      },
      {
        client: {} as never,
        flagProviderWebhookForReview: async (_args: unknown, review: Record<string, unknown>) => {
          reviewed = review;
          return { kind: "manual_review" };
        },
      },
    );
    expect(reviewed?.reason).toBe("missing_completed_order_id");
    expect(result.skipped).toBe("manual_review");
  });
  test("forwards the verified completed capture amount and currency", async () => {
    const handler = (paypalModule as Record<string, unknown>).handleVerifiedPayPalWebhook;
    expect(handler).toBeFunction();
    if (typeof handler !== "function") return;
    let received: Record<string, unknown> | undefined;
    await handler(
      {
        id: "evt-completed",
        event_type: "PAYMENT.CAPTURE.COMPLETED",
        resource: {
          id: "capture-1",
          amount: { value: "200.00", currency_code: "HKD" },
          supplementary_data: { related_ids: { order_id: "order-1" } },
        },
      },
      {
        client: {} as never,
        reconcileProviderPayment: async (args: Record<string, unknown>) => {
          received = args;
          return { kind: "applied" };
        },
      },
    );
    expect(received?.providerSettlement).toEqual({ amountCents: 20000, currency: "HKD" });
  });

  test("a denied capture fails the matching pending donation", async () => {
    const handler = (paypalModule as Record<string, unknown>).handleVerifiedPayPalWebhook;
    expect(handler).toBeFunction();
    if (typeof handler !== "function") return;
    let received: Record<string, unknown> | undefined;
    await handler(
      {
        id: "evt-denied",
        event_type: "PAYMENT.CAPTURE.DENIED",
        resource: {
          id: "capture-1",
          supplementary_data: { related_ids: { order_id: "order-1" } },
        },
      },
      {
        client: {} as never,
        failProviderPayment: async (args: Record<string, unknown>) => {
          received = args;
          return { kind: "failed" };
        },
      },
    );
    expect(received?.providerRef).toBe("order-1");
    expect(received?.providerEventId).toBe("evt-denied");
  });

  test("a full refund resolves the capture and reverses the matching order", async () => {
    const handler = (paypalModule as Record<string, unknown>).handleVerifiedPayPalWebhook;
    expect(handler).toBeFunction();
    if (typeof handler !== "function") return;
    let refunded: Record<string, unknown> | undefined;
    await handler(
      {
        id: "evt-refund",
        event_type: "PAYMENT.CAPTURE.REFUNDED",
        resource: {
          id: "refund-1",
          links: [{ rel: "up", href: "https://api-m.paypal.com/v2/payments/captures/capture-1" }],
        },
      },
      {
        client: {} as never,
        getPayPalCapture: async (id: string) => ({
          id,
          status: "REFUNDED",
          supplementary_data: { related_ids: { order_id: "order-1" } },
        }),
        refundProviderPayment: async (args: Record<string, unknown>) => {
          refunded = args;
          return { kind: "refunded" };
        },
      },
    );
    expect(refunded?.providerRef).toBe("order-1");
    expect(refunded?.providerEventId).toBe("evt-refund");
  });

  test("a partial refund is recorded for manual review without voiding the full receipt", async () => {
    const handler = (paypalModule as Record<string, unknown>).handleVerifiedPayPalWebhook;
    expect(handler).toBeFunction();
    if (typeof handler !== "function") return;
    let reviewed: Record<string, unknown> | undefined;
    let refunded = false;
    await handler(
      {
        id: "evt-partial",
        event_type: "PAYMENT.CAPTURE.REFUNDED",
        resource: {
          id: "refund-2",
          supplementary_data: { related_ids: { capture_id: "capture-1" } },
        },
      },
      {
        client: {} as never,
        getPayPalCapture: async () => ({
          id: "capture-1",
          status: "PARTIALLY_REFUNDED",
          supplementary_data: { related_ids: { order_id: "order-1" } },
        }),
        flagProviderWebhookForReview: async (_args: unknown, review: Record<string, unknown>) => {
          reviewed = review;
          return { kind: "manual_review" };
        },
        refundProviderPayment: async () => {
          refunded = true;
          return { kind: "refunded" };
        },
      },
    );
    expect(reviewed?.reason).toBe("partial_refund");
    expect(refunded).toBe(false);
  });
});
