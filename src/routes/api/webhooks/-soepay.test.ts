import { createHmac } from "node:crypto";
import { describe, expect, spyOn, test } from "bun:test";

import { handleSoepayWebhookRequest } from "./soepay";

const KEY = "soepay-webhook-test-key";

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
      invoice: {
        paid: true,
        paidDate: "2026-12-22T10:00:00Z",
        paymentMethod: "VISA",
        paymentLinkUrl: "https://hpp.soepay.test/pay/soepay-order-1",
      },
    },
  };
}

function failedPayload() {
  return {
    result: "SUCCESS",
    data: {
      id: "soepay-order-1",
      status: "CANCELLED",
      currency: "HKD",
      total: 300,
      invoice: { paid: false },
    },
  };
}

function pendingPayload() {
  return {
    result: "SUCCESS",
    data: {
      id: "soepay-order-1",
      status: "PENDING",
      currency: "HKD",
      total: 300,
      invoice: { paid: false },
    },
  };
}

function requestFor(payload: unknown, options: { key?: string; sign?: string | null } = {}) {
  const body = JSON.stringify(payload);
  const headers = new Headers({ "content-type": "application/json" });
  const sign =
    options.sign === undefined
      ? createHmac("sha256", options.key ?? KEY)
          .update(body, "utf8")
          .digest("base64")
      : options.sign;
  if (sign !== null) headers.set("sign", sign);
  return new Request("https://hkscda.example/api/webhooks/soepay", {
    method: "POST",
    headers,
    body,
  });
}

type HandlerDependencies = NonNullable<Parameters<typeof handleSoepayWebhookRequest>[1]>;
type ReconcileArgs = Parameters<NonNullable<HandlerDependencies["reconcile"]>>[0];
type FailArgs = Parameters<NonNullable<HandlerDependencies["fail"]>>[0];

function harness(overrides: Partial<HandlerDependencies> = {}) {
  const calls = {
    reconcile: [] as unknown[],
    fail: [] as unknown[],
    created: 0,
  };
  const deps: HandlerDependencies = {
    enforce: (async () => ({ ok: true, reset: Date.now() + 60_000 })) as never,
    getSecret: () => KEY,
    reconcile: (async (args: ReconcileArgs) => {
      calls.reconcile.push(args);
      return { kind: "applied" };
    }) as never,
    fail: (async (args: FailArgs) => {
      calls.fail.push(args);
      return { kind: "failed" };
    }) as never,
    createClient: (() => {
      calls.created += 1;
      return {};
    }) as never,
    ...overrides,
  };
  return { calls, deps };
}

describe("Soepay webhook route", () => {
  test("reconciles a signed paid notification with verified settlement details", async () => {
    const { calls, deps } = harness();
    const response = await handleSoepayWebhookRequest(requestFor(paidPayload()), deps);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
    expect(calls.created).toBe(1);
    expect(calls.fail).toEqual([]);
    expect(calls.reconcile).toHaveLength(1);
    expect(calls.reconcile[0]).toMatchObject({
      provider: "soepay",
      providerRef: "soepay-order-1",
      providerEventId: "order:soepay-order-1:COMPLETED:paid:2026-12-22T10:00:00Z",
      eventType: "order.completed",
      providerSettlement: { amountCents: 30000, currency: "HKD" },
      payload: {
        id: "soepay-order-1",
        status: "COMPLETED",
        totalCents: 30000,
        paid: true,
        paymentMethod: "VISA",
      },
    });
    expect(JSON.stringify(calls.reconcile)).not.toContain("private@example.invalid");
    expect(JSON.stringify(calls.reconcile)).not.toContain("paymentLinkUrl");
  });

  test("marks a signed cancelled notification as failed", async () => {
    const { calls, deps } = harness();
    const response = await handleSoepayWebhookRequest(requestFor(failedPayload()), deps);

    expect(response.status).toBe(200);
    expect(calls.reconcile).toEqual([]);
    expect(calls.fail).toHaveLength(1);
    expect(calls.fail[0]).toMatchObject({
      provider: "soepay",
      providerRef: "soepay-order-1",
      eventType: "order.cancelled",
    });
  });

  test("acknowledges an intermediate pending notification without database work", async () => {
    const { calls, deps } = harness();
    const response = await handleSoepayWebhookRequest(requestFor(pendingPayload()), deps);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, ignored: true });
    expect(calls.created).toBe(0);
    expect(calls.reconcile).toEqual([]);
    expect(calls.fail).toEqual([]);
  });

  test("reports missing webhook configuration with a safe 503", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    try {
      const { calls, deps } = harness({ getSecret: () => undefined });
      const response = await handleSoepayWebhookRequest(requestFor(paidPayload()), deps);

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "soepay_webhook_unconfigured" });
      expect(log.mock.calls).toEqual([
        ["Soepay webhook unavailable", { configurationField: "SOEPAY_WEBHOOK_HASH_KEY" }],
      ]);
      expect(calls.created).toBe(0);
      expect(calls.reconcile).toEqual([]);
    } finally {
      log.mockRestore();
    }
  });

  test("rejects missing or invalid signatures before any persistence", async () => {
    const { calls, deps } = harness();
    const wrongKey = await handleSoepayWebhookRequest(
      requestFor(paidPayload(), { key: "other-key" }),
      deps,
    );
    expect(wrongKey.status).toBe(400);
    expect(await wrongKey.text()).toBe("Invalid Soepay webhook signature");

    const missing = await handleSoepayWebhookRequest(
      requestFor(paidPayload(), { sign: null }),
      deps,
    );
    expect(missing.status).toBe(400);
    expect(calls.created).toBe(0);
    expect(calls.reconcile).toEqual([]);
    expect(calls.fail).toEqual([]);
  });

  test("rejects malformed bodies before configuration lookup", async () => {
    const { deps } = harness({
      getSecret: () => {
        throw new Error("must not load configuration");
      },
    });
    const invalidJson = await handleSoepayWebhookRequest(
      new Request("https://hkscda.example/api/webhooks/soepay", {
        method: "POST",
        body: "{",
      }),
      deps,
    );
    expect(invalidJson.status).toBe(400);
    expect(await invalidJson.text()).toBe("Invalid Soepay webhook body");

    const invalidShape = await handleSoepayWebhookRequest(
      requestFor({ data: { status: "PAID" } }),
      deps,
    );
    expect(invalidShape.status).toBe(400);
    expect(await invalidShape.text()).toBe("Invalid Soepay webhook body");
  });

  test("rejects oversized bodies with 413", async () => {
    const { calls, deps } = harness();
    const huge = JSON.stringify({
      data: { id: "soepay-order-1", status: "COMPLETED", invoice: { paid: true } },
      padding: "x".repeat(2 * 1024 * 1024),
    });
    const response = await handleSoepayWebhookRequest(
      new Request("https://hkscda.example/api/webhooks/soepay", { method: "POST", body: huge }),
      deps,
    );
    expect(response.status).toBe(413);
    expect(await response.text()).toBe("Soepay webhook too large");
    expect(calls.created).toBe(0);
  });

  test("returns 429 when rate limited", async () => {
    const { calls, deps } = harness({
      enforce: (async () => ({ ok: false, reset: Date.now() + 30_000 })) as never,
    });
    const response = await handleSoepayWebhookRequest(requestFor(paidPayload()), deps);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("30");
    expect(calls.created).toBe(0);
  });

  test("returns 500 so Soepay retries when reconciliation fails", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    try {
      const { deps } = harness({
        reconcile: (async () => {
          throw new Error("database unavailable");
        }) as never,
      });
      const response = await handleSoepayWebhookRequest(requestFor(paidPayload()), deps);
      expect(response.status).toBe(500);
      expect(await response.text()).toBe("Soepay webhook handler failed");
      expect(log.mock.calls.length).toBe(1);
    } finally {
      log.mockRestore();
    }
  });

  test("is registered in the generated server route tree", async () => {
    const routeTree = await Bun.file(new URL("../../../routeTree.gen.ts", import.meta.url)).text();
    expect(routeTree).toContain("./routes/api/webhooks/soepay");
    expect(routeTree).toContain("'/api/webhooks/soepay'");
  });
});
