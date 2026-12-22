import { describe, expect, test } from "bun:test";

import {
  classifySoepayOrder,
  createSoepayClient,
  parseSoepayAmountCents,
  parseSoepayOrder,
  SoepayClientError,
} from "./soepay-client.server";

const config = {
  environment: "demo" as const,
  apiBase: "https://api.spectra.team/" as const,
  apiToken: "soepay-api-token-fixture",
  apiUserId: "soepay-user-fixture",
};

function orderPayload(overrides: Record<string, unknown> = {}) {
  return {
    checksum: "fixture",
    message: "OK",
    result: "ACCEPTED_ATC_SYNC",
    data: {
      id: "order-fixture-1",
      status: "PENDING",
      currency: "HKD",
      total: 300,
      invoice: {
        paid: false,
        paidDate: null,
        paymentMethod: "VISA",
        paymentLinkUrl: "https://hpp.soepay.test/pay/order-fixture-1",
      },
      ...overrides,
    },
  };
}

describe("Soepay API client", () => {
  test("creates an order with the documented endpoint, auth headers and body", async () => {
    let requestUrl = "";
    let requestInit: RequestInit | undefined;
    const client = createSoepayClient({
      config,
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        requestUrl = String(input);
        requestInit = init;
        return Response.json(orderPayload());
      }) as typeof fetch,
    });
    const body = {
      currency: "HKD" as const,
      total: 300,
      products: [{ name: "HKSCDA Donation 一般捐款", price: 300, quantity: 1 }],
      contactEmail: "donor@example.com",
      notify: { url: "https://hkscda.test/api/webhooks/soepay" },
      hppConfig: {
        lang: "zh" as const,
        quickPay: "true" as const,
        redirect: "https://hkscda.test/donate?status=pending&donation=donation-1",
      },
    };

    const order = await client.createOrder(body);

    expect(requestUrl).toBe("https://api.spectra.team/ecommerce/order/public/create");
    expect(requestInit?.method).toBe("POST");
    expect(new Headers(requestInit?.headers).get("x-soepay-api-token")).toBe(config.apiToken);
    expect(new Headers(requestInit?.headers).get("x-soepay-api-userid")).toBe(config.apiUserId);
    expect(new Headers(requestInit?.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(requestInit?.body))).toEqual(body);
    expect(order).toEqual({
      id: "order-fixture-1",
      status: "PENDING",
      currency: "HKD",
      totalCents: 30000,
      paid: false,
      paidDate: null,
      paymentMethod: "VISA",
      paymentLinkUrl: "https://hpp.soepay.test/pay/order-fixture-1",
    });
  });

  test("fetches an order by id and rejects a mismatched response", async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const client = createSoepayClient({
      config,
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push({ url: String(input), init });
        return Response.json(
          orderPayload({
            status: "COMPLETED",
            invoice: { paid: true, paidDate: "2026-12-22T10:00:00Z" },
          }),
        );
      }) as typeof fetch,
    });

    const order = await client.getOrder("order-fixture-1");
    expect(order.status).toBe("COMPLETED");
    expect(order.paid).toBe(true);
    expect(requests[0]?.url).toBe(
      "https://api.spectra.team/ecommerce/order/public/info/order-fixture-1",
    );
    expect(requests[0]?.init?.method).toBe("GET");
    expect(new Headers(requests[0]?.init?.headers).get("x-soepay-api-token")).toBe(config.apiToken);
    expect(new Headers(requests[0]?.init?.headers).get("content-type")).toBeNull();

    const mismatched = createSoepayClient({
      config,
      fetch: (async () =>
        Response.json(orderPayload({ id: "other-order" }))) as unknown as typeof fetch,
    });
    await expect(mismatched.getOrder("order-fixture-1")).rejects.toThrow("malformed response");
  });

  test.each([
    [300, 30000],
    ["300", 30000],
    ["123.45", 12345],
    ["10.1", 1010],
    [300.5, 30050],
  ] as const)("parses amount %p into %p cents", (value, expected) => {
    expect(parseSoepayAmountCents(value)).toBe(expected);
  });

  test.each(["10.123", -1, 0, "abc", "", null, undefined])("rejects invalid amount %p", (value) => {
    expect(parseSoepayAmountCents(value)).toBeNull();
  });

  test("parses and normalises an order payload", () => {
    expect(
      parseSoepayOrder({
        data: {
          id: " order-9 ",
          status: "completed",
          currency: "hkd",
          total: "123.45",
          invoice: {
            paid: true,
            paidDate: "2026-12-22T10:00:00Z",
            paymentMethod: "ALIPAY",
            paymentLinkUrl: "https://hpp.soepay.test/pay/order-9",
          },
        },
      }),
    ).toEqual({
      id: "order-9",
      status: "COMPLETED",
      currency: "HKD",
      totalCents: 12345,
      paid: true,
      paidDate: "2026-12-22T10:00:00Z",
      paymentMethod: "ALIPAY",
      paymentLinkUrl: "https://hpp.soepay.test/pay/order-9",
    });
    expect(parseSoepayOrder(null)).toBeNull();
    expect(parseSoepayOrder({ data: {} })).toBeNull();
  });

  test.each([
    [{ status: "COMPLETED", paid: false }, "paid"],
    [{ status: "PAID", paid: false }, "paid"],
    [{ status: "PENDING", paid: true }, "paid"],
    [{ status: "PENDING", paid: false }, "pending"],
    [{ status: "", paid: false }, "pending"],
    [{ status: "CANCELLED", paid: false }, "failed"],
    [{ status: "CANCELLED", paid: true }, "failed"],
    [{ status: "EXPIRED", paid: false }, "failed"],
    [{ status: "FAILED", paid: false }, "failed"],
  ] as const)("classifies %p as %s", (order, expected) => {
    expect(classifySoepayOrder(order)).toBe(expected);
  });

  test("maps provider failures to safe error categories", async () => {
    const httpClient = createSoepayClient({
      config,
      fetch: (async () =>
        Response.json({ message: "no" }, { status: 500 })) as unknown as typeof fetch,
    });
    await expect(
      httpClient.createOrder({ currency: "HKD", total: 1, products: [] }),
    ).rejects.toEqual(
      expect.objectContaining({ name: "SoepayClientError", category: "http", status: 500 }),
    );

    const malformedClient = createSoepayClient({
      config,
      fetch: (async () => new Response("not json", { status: 200 })) as unknown as typeof fetch,
    });
    await expect(
      malformedClient.createOrder({ currency: "HKD", total: 1, products: [] }),
    ).rejects.toMatchObject({ category: "malformed_response" });

    const transportClient = createSoepayClient({
      config,
      fetch: (async () => {
        throw new TypeError("network down");
      }) as unknown as typeof fetch,
    });
    await expect(
      transportClient.createOrder({ currency: "HKD", total: 1, products: [] }),
    ).rejects.toMatchObject({ category: "transport" });

    const timeoutClient = createSoepayClient({
      config,
      timeoutMs: 5,
      fetch: ((_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        })) as unknown as typeof fetch,
    });
    await expect(
      timeoutClient.createOrder({ currency: "HKD", total: 1, products: [] }),
    ).rejects.toMatchObject({ category: "timeout" });

    expect(new SoepayClientError("transport").message).toBe("Soepay transport error");
  });
});
