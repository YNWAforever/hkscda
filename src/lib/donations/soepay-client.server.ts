import { getSoepayConfig, type SoepayConfig } from "./config.server";

// Transport timeout only; a single status request must not consume the
// 15-minute donor polling window.
const SOEPAY_REQUEST_TIMEOUT_MS = 15_000;

export type SoepayClientErrorCategory = "http" | "malformed_response" | "timeout" | "transport";

export class SoepayClientError extends Error {
  constructor(
    public readonly category: SoepayClientErrorCategory,
    public readonly status?: number,
  ) {
    super(`Soepay ${category.replaceAll("_", " ")} error`);
    this.name = "SoepayClientError";
  }
}

export type SoepayOrder = {
  id: string;
  status: string;
  currency: string | null;
  totalCents: number | null;
  paid: boolean;
  paidDate: string | null;
  paymentMethod: string | null;
  paymentLinkUrl: string | null;
};

export type SoepayOrderOutcome = "paid" | "failed" | "pending";

export type SoepayCreateOrderRequest = {
  currency: "HKD";
  total: number;
  products: Array<{ name: string; price: number; quantity: number }>;
  contactEmail?: string;
  notify?: { url: string };
  hppConfig?: {
    lang: "zh" | "en";
    quickPay?: "true" | "false";
    redirect?: string;
    shopper?: string;
    forcePaymentMethod?: "VISA" | "MASTER" | "ALIPAY" | "ALIPAY_CN";
  };
};

const SOEPAY_PAID_STATUSES = new Set([
  "PAID",
  "COMPLETED",
  "COMPLETE",
  "SUCCESS",
  "SUCCEEDED",
  "CAPTURED",
]);
const SOEPAY_FAILED_STATUSES = new Set(["CANCELLED", "CANCELED", "EXPIRED", "FAILED", "FAILURE"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function parseSoepayAmountCents(value: unknown): number | null {
  const text =
    typeof value === "number" && Number.isFinite(value)
      ? String(value)
      : typeof value === "string"
        ? value.trim()
        : null;
  if (!text) return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

export function parseSoepayOrder(payload: unknown): SoepayOrder | null {
  if (!isRecord(payload) || !isRecord(payload.data)) return null;
  const data = payload.data;
  const id = nonEmptyString(data.id);
  if (!id) return null;
  const invoice = isRecord(data.invoice) ? data.invoice : null;
  return {
    id,
    status: (nonEmptyString(data.status) ?? "").toUpperCase(),
    currency: nonEmptyString(data.currency)?.toUpperCase() ?? null,
    totalCents: parseSoepayAmountCents(data.total),
    paid: invoice?.paid === true,
    paidDate: invoice ? (nonEmptyString(invoice.paidDate) ?? null) : null,
    paymentMethod: invoice ? (nonEmptyString(invoice.paymentMethod) ?? null) : null,
    paymentLinkUrl: invoice ? (nonEmptyString(invoice.paymentLinkUrl) ?? null) : null,
  };
}

export function classifySoepayOrder(
  order: Pick<SoepayOrder, "paid" | "status">,
): SoepayOrderOutcome {
  const status = order.status.trim().toUpperCase();
  if (SOEPAY_FAILED_STATUSES.has(status)) return "failed";
  if (order.paid || SOEPAY_PAID_STATUSES.has(status)) return "paid";
  return "pending";
}

function asSoepayClientError(error: unknown): SoepayClientError {
  if (error instanceof SoepayClientError) return error;
  return new SoepayClientError("transport");
}

type SoepayClientDependencies = {
  config?: SoepayConfig;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
};

export function createSoepayClient({
  config = getSoepayConfig(),
  fetch: fetchImplementation = globalThis.fetch,
  timeoutMs = SOEPAY_REQUEST_TIMEOUT_MS,
}: SoepayClientDependencies = {}) {
  async function request(
    path: string,
    init: { method: "GET" | "POST"; body?: string },
  ): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    let payload: unknown;
    try {
      response = await fetchImplementation(`${config.apiBase}${path}`, {
        method: init.method,
        headers: {
          "x-soepay-api-token": config.apiToken,
          "x-soepay-api-userid": config.apiUserId,
          ...(init.body ? { "content-type": "application/json" } : {}),
        },
        ...(init.body ? { body: init.body } : {}),
        signal: controller.signal,
      });
      try {
        payload = await response.json();
      } catch {
        if (controller.signal.aborted) throw new SoepayClientError("timeout");
        throw new SoepayClientError(response.ok ? "malformed_response" : "http", response.status);
      }
    } catch (error) {
      if (controller.signal.aborted) throw new SoepayClientError("timeout");
      throw asSoepayClientError(error);
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok) throw new SoepayClientError("http", response.status);
    return payload;
  }

  return {
    async createOrder(requestBody: SoepayCreateOrderRequest): Promise<SoepayOrder> {
      const payload = await request("ecommerce/order/public/create", {
        method: "POST",
        body: JSON.stringify(requestBody),
      });
      const order = parseSoepayOrder(payload);
      if (!order) throw new SoepayClientError("malformed_response");
      return order;
    },

    async getOrder(orderId: string): Promise<SoepayOrder> {
      const normalized = orderId.trim();
      if (!normalized) throw new SoepayClientError("malformed_response");
      const payload = await request(
        `ecommerce/order/public/info/${encodeURIComponent(normalized)}`,
        { method: "GET" },
      );
      const order = parseSoepayOrder(payload);
      if (!order || order.id !== normalized) throw new SoepayClientError("malformed_response");
      return order;
    },
  };
}
