import { getAppUrl } from "../appUrl.server";
import { createSoepayClient, type SoepayCreateOrderRequest } from "./soepay-client.server";
import type {
  CheckoutProviderInput,
  CheckoutProviderResult,
  SoepayCheckoutChannel,
} from "./service";

const SOEPAY_PURPOSE_LABELS: Record<CheckoutProviderInput["purpose"], string> = {
  general: "HKSCDA Donation 一般捐款",
  medical: "HKSCDA Medical Fund 醫療基金",
  sponsor: "HKSCDA Sponsor a Pet 助養動物",
};

type SoepayProviderDependencies = {
  client?: Pick<ReturnType<typeof createSoepayClient>, "createOrder">;
  appUrl?: string;
};

function createReturnUrl(appUrl: string, donationId: string) {
  const url = new URL("/donate", appUrl);
  url.searchParams.set("status", "pending");
  url.searchParams.set("donation", donationId);
  return url.toString();
}

function createNotifyUrl(appUrl: string) {
  return new URL("/api/webhooks/soepay", appUrl).toString();
}

export function buildSoepayOrderRequest(
  input: CheckoutProviderInput,
  channel: SoepayCheckoutChannel,
  appUrl: string,
): SoepayCreateOrderRequest {
  const amount = input.amountCents / 100;
  return {
    currency: "HKD",
    total: amount,
    products: [{ name: SOEPAY_PURPOSE_LABELS[input.purpose], price: amount, quantity: 1 }],
    contactEmail: input.donorEmail,
    notify: { url: createNotifyUrl(appUrl) },
    hppConfig: {
      lang: input.language === "en" ? "en" : "zh",
      quickPay: "true",
      redirect: createReturnUrl(appUrl, input.donationId),
      // Soepay can force one payment scheme. Leave cards unforced so the HPP
      // can offer every merchant-enabled card scheme (Visa and Mastercard);
      // the Alipay method forces ALIPAY so the two buttons stay distinct.
      ...(channel === "alipay" ? { forcePaymentMethod: "ALIPAY" as const } : {}),
    },
  };
}

export async function createSoepayCheckout(
  input: CheckoutProviderInput,
  channel: SoepayCheckoutChannel,
  dependencies: SoepayProviderDependencies = {},
): Promise<CheckoutProviderResult> {
  const appUrl = dependencies.appUrl ?? getAppUrl();
  const client = dependencies.client ?? createSoepayClient();
  const order = await client.createOrder(buildSoepayOrderRequest(input, channel, appUrl));
  if (!order.paymentLinkUrl) throw new Error("Soepay did not return an HPP URL");

  let hostedUrl: URL;
  try {
    hostedUrl = new URL(order.paymentLinkUrl);
  } catch {
    throw new Error("Soepay did not return a secure HPP URL");
  }
  if (hostedUrl.protocol !== "https:" || hostedUrl.username || hostedUrl.password) {
    throw new Error("Soepay did not return a secure HPP URL");
  }

  return { providerRef: order.id, url: hostedUrl.href };
}
