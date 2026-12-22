import { createHmac } from "node:crypto";
import { describe, expect, test } from "bun:test";

import {
  parseSoepayNotification,
  safeSoepayOrderPayload,
  soepayEventId,
  verifySoepayWebhookSignature,
} from "./soepay-webhook.server";

const key = "soepay-webhook-fixture-key";

function signature(body: string, hashKey = key) {
  return createHmac("sha256", hashKey).update(body, "utf8").digest("base64");
}

function paidPayload() {
  return {
    checksum: "fixture",
    result: "SUCCESS",
    data: {
      id: "soepay-order-1",
      status: "COMPLETED",
      currency: "HKD",
      total: 300,
      contactEmail: "private@example.invalid",
      billingInfo: { email: "private@example.invalid", address1: "private street" },
      invoice: {
        paid: true,
        paidDate: "2026-12-22T10:00:00Z",
        paymentMethod: "VISA",
        paymentLinkUrl: "https://hpp.soepay.test/pay/soepay-order-1",
      },
    },
  };
}

describe("Soepay webhook verification", () => {
  test("verifies the Base64 HMAC-SHA256 signature over the exact raw body", () => {
    const body = JSON.stringify(paidPayload());
    const sign = signature(body);

    expect(verifySoepayWebhookSignature(body, sign, key)).toBe(true);
    expect(verifySoepayWebhookSignature(`${body} `, sign, key)).toBe(false);
    expect(verifySoepayWebhookSignature(body, signature(body, "another-key"), key)).toBe(false);
    expect(verifySoepayWebhookSignature(body, null, key)).toBe(false);
    expect(verifySoepayWebhookSignature(body, "   ", key)).toBe(false);
    expect(verifySoepayWebhookSignature(body, "not-base64", key)).toBe(false);
    expect(verifySoepayWebhookSignature(body, sign, "")).toBe(false);
  });

  test("classifies paid, failed and pending notifications", () => {
    const paid = parseSoepayNotification(paidPayload());
    expect(paid).toMatchObject({
      outcome: "paid",
      eventId: "order:soepay-order-1:COMPLETED:paid:2026-12-22T10:00:00Z",
      eventType: "order.completed",
      order: { id: "soepay-order-1", totalCents: 30000, currency: "HKD" },
    });

    const failed = parseSoepayNotification({
      data: {
        id: "soepay-order-2",
        status: "CANCELLED",
        currency: "HKD",
        total: 300,
        invoice: { paid: false },
      },
    });
    expect(failed).toMatchObject({
      outcome: "failed",
      eventType: "order.cancelled",
    });

    const pending = parseSoepayNotification({
      data: {
        id: "soepay-order-3",
        status: "PENDING",
        currency: "HKD",
        total: 300,
        invoice: { paid: false },
      },
    });
    expect(pending).toMatchObject({ outcome: "pending", eventType: "order.pending" });
    expect(parseSoepayNotification({ data: { status: "PAID" } })).toBeNull();
    expect(parseSoepayNotification(null)).toBeNull();
  });

  test("keeps only minimal non-PII evidence in stored payloads", () => {
    const parsed = parseSoepayNotification(paidPayload());
    if (!parsed) throw new Error("expected parsed notification");

    const safe = safeSoepayOrderPayload(parsed.order);
    expect(safe).toEqual({
      id: "soepay-order-1",
      status: "COMPLETED",
      currency: "HKD",
      totalCents: 30000,
      paid: true,
      paidDate: "2026-12-22T10:00:00Z",
      paymentMethod: "VISA",
    });
    const serialized = JSON.stringify(safe);
    expect(serialized).not.toContain("private@example.invalid");
    expect(serialized).not.toContain("private street");
    expect(serialized).not.toContain("paymentLinkUrl");
  });

  test("derives a stable event id per order state", () => {
    expect(
      soepayEventId({
        id: "soepay-order-1",
        status: "COMPLETED",
        paid: true,
        paidDate: "2026-12-22T10:00:00Z",
      }),
    ).toBe("order:soepay-order-1:COMPLETED:paid:2026-12-22T10:00:00Z");
    expect(
      soepayEventId({ id: "soepay-order-1", status: "PENDING", paid: false, paidDate: null }),
    ).toBe("order:soepay-order-1:PENDING:unpaid:");
  });
});
