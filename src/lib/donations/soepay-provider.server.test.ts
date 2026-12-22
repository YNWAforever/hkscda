import { describe, expect, test } from "bun:test";

import { buildSoepayOrderRequest, createSoepayCheckout } from "./soepay-provider.server";
import type { SoepayOrder } from "./soepay-client.server";
import type { CheckoutProviderInput } from "./service";

const input: CheckoutProviderInput = {
  donationId: "f8dce8fa-83f4-4d5f-b0b0-fbc3348efb7a",
  paymentId: "payment-1",
  amountCents: 30000,
  donorEmail: "donor@example.com",
  language: "zh-HK",
  purpose: "medical",
  checkoutExperience: "desktop_qr",
};

function order(overrides: Partial<SoepayOrder> = {}): SoepayOrder {
  return {
    id: "soepay-order-1",
    status: "PENDING",
    currency: "HKD",
    totalCents: 30000,
    paid: false,
    paidDate: null,
    paymentMethod: null,
    paymentLinkUrl: "https://hpp.soepay.test/pay/soepay-order-1",
    ...overrides,
  };
}

describe("Soepay hosted-page checkout provider", () => {
  test("builds a card order without forcing a single card scheme", () => {
    const request = buildSoepayOrderRequest(input, "card", "https://hkscda.test");

    expect(request).toEqual({
      currency: "HKD",
      total: 300,
      products: [{ name: "HKSCDA Medical Fund 醫療基金", price: 300, quantity: 1 }],
      contactEmail: "donor@example.com",
      notify: { url: "https://hkscda.test/api/webhooks/soepay" },
      hppConfig: {
        lang: "zh",
        quickPay: "true",
        redirect:
          "https://hkscda.test/donate?status=pending&donation=f8dce8fa-83f4-4d5f-b0b0-fbc3348efb7a",
      },
    });
    expect(request.hppConfig).not.toHaveProperty("forcePaymentMethod");
  });

  test("forces ALIPAY for the Alipay channel and localises fractional amounts", () => {
    const request = buildSoepayOrderRequest(
      { ...input, amountCents: 12345, language: "en", purpose: "general" },
      "alipay",
      "https://hkscda.test",
    );

    expect(request).toMatchObject({
      total: 123.45,
      products: [{ name: "HKSCDA Donation 一般捐款", price: 123.45, quantity: 1 }],
      hppConfig: { lang: "en", forcePaymentMethod: "ALIPAY" },
    });
  });

  test("returns the Soepay order id and hosted-page URL", async () => {
    let receivedRequest: unknown;
    const result = await createSoepayCheckout(input, "card", {
      appUrl: "https://hkscda.test",
      client: {
        async createOrder(request) {
          receivedRequest = request;
          return order();
        },
      },
    });

    expect(receivedRequest).toMatchObject({ total: 300 });
    expect(result).toEqual({
      providerRef: "soepay-order-1",
      url: "https://hpp.soepay.test/pay/soepay-order-1",
    });
  });

  test.each([
    ["missing", null],
    ["insecure", "http://hpp.soepay.test/pay/1"],
    ["credentialled", "https://user:pass@hpp.soepay.test/pay/1"],
  ] as const)("rejects a %s payment-link URL", async (_label, link) => {
    await expect(
      createSoepayCheckout(input, "card", {
        appUrl: "https://hkscda.test",
        client: {
          async createOrder() {
            return order({ paymentLinkUrl: link });
          },
        },
      }),
    ).rejects.toThrow("Soepay did not return");
  });
});
