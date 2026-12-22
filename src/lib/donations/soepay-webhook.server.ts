import { createHmac, timingSafeEqual } from "node:crypto";

import {
  classifySoepayOrder,
  parseSoepayOrder,
  type SoepayOrder,
  type SoepayOrderOutcome,
} from "./soepay-client.server";

export function verifySoepayWebhookSignature(
  rawBody: string,
  signature: string | null | undefined,
  hashKey: string,
): boolean {
  const provided = signature?.trim();
  if (!provided || !hashKey) return false;
  const expected = createHmac("sha256", hashKey).update(rawBody, "utf8").digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(provided, "base64");
  } catch {
    return false;
  }
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function soepayEventId(
  order: Pick<SoepayOrder, "id" | "status" | "paid" | "paidDate">,
): string {
  const state = order.paid ? "paid" : "unpaid";
  return `order:${order.id}:${order.status || "unknown"}:${state}:${order.paidDate ?? ""}`;
}

export function safeSoepayOrderPayload(order: SoepayOrder) {
  return {
    id: order.id,
    status: order.status,
    currency: order.currency,
    totalCents: order.totalCents,
    paid: order.paid,
    paidDate: order.paidDate,
    paymentMethod: order.paymentMethod,
  };
}

export type ParsedSoepayNotification = {
  order: SoepayOrder;
  outcome: SoepayOrderOutcome;
  eventId: string;
  eventType: string;
};

export function parseSoepayNotification(payload: unknown): ParsedSoepayNotification | null {
  const order = parseSoepayOrder(payload);
  if (!order) return null;
  const outcome = classifySoepayOrder(order);
  return {
    order,
    outcome,
    eventId: soepayEventId(order),
    eventType: `order.${order.status ? order.status.toLowerCase() : outcome}`,
  };
}
