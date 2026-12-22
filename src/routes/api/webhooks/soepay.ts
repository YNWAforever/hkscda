import { createFileRoute } from "@tanstack/react-router";

import { getSoepayWebhookSecret } from "../../../lib/donations/config.server";
import {
  failProviderPayment,
  reconcileProviderPayment,
} from "../../../lib/donations/reconcile.server";
import {
  parseSoepayNotification,
  safeSoepayOrderPayload,
  verifySoepayWebhookSignature,
} from "../../../lib/donations/soepay-webhook.server";
import { createSupabaseServiceClient } from "../../../lib/donations/supabase.server";
import { readPaymentWebhookBody } from "../../../lib/donations/webhookBody.server";
import {
  enforceRateLimit,
  getClientIp,
  retryAfterSeconds,
} from "../../../lib/security/rate-limit.server";
import { enforceRateLimitWithFallback } from "../../../lib/security/rateLimitFallback.server";

type HandlerDependencies = {
  enforce?: typeof enforceRateLimit;
  getSecret?: typeof getSoepayWebhookSecret;
  verify?: typeof verifySoepayWebhookSignature;
  reconcile?: typeof reconcileProviderPayment;
  fail?: typeof failProviderPayment;
  createClient?: typeof createSupabaseServiceClient;
};

const noStore = { "cache-control": "no-store" };

export async function handleSoepayWebhookRequest(
  request: Request,
  {
    enforce = enforceRateLimitWithFallback,
    getSecret = getSoepayWebhookSecret,
    verify = verifySoepayWebhookSignature,
    reconcile = reconcileProviderPayment,
    fail = failProviderPayment,
    createClient = createSupabaseServiceClient,
  }: HandlerDependencies = {},
) {
  const limit = await enforce(getClientIp(request), {
    prefix: "wh-soepay",
    max: 100,
    window: "1 m",
  });
  if (!limit.ok) {
    return new Response("Too many requests", {
      status: 429,
      headers: { "retry-after": String(retryAfterSeconds(limit)) },
    });
  }

  let rawBody: string;
  try {
    const body = await readPaymentWebhookBody(request);
    if (body === null) return new Response("Soepay webhook too large", { status: 413 });
    rawBody = body;
  } catch {
    return new Response("Invalid Soepay webhook body", { status: 400 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new Response("Invalid Soepay webhook body", { status: 400 });
  }
  const notification = parseSoepayNotification(payload);
  if (!notification) return new Response("Invalid Soepay webhook body", { status: 400 });

  const secret = getSecret();
  if (!secret) {
    console.error("Soepay webhook unavailable", {
      configurationField: "SOEPAY_WEBHOOK_HASH_KEY",
    });
    return Response.json(
      { error: "soepay_webhook_unconfigured" },
      { status: 503, headers: noStore },
    );
  }
  if (!verify(rawBody, request.headers.get("sign"), secret)) {
    return new Response("Invalid Soepay webhook signature", { status: 400 });
  }

  const { order, outcome, eventId, eventType } = notification;
  if (outcome === "pending") {
    return Response.json({ received: true, ignored: true }, { headers: noStore });
  }

  try {
    const args = {
      client: createClient(),
      provider: "soepay" as const,
      providerRef: order.id,
      providerEventId: eventId,
      eventType,
      payload: safeSoepayOrderPayload(order),
      providerSettlement: { amountCents: order.totalCents, currency: order.currency },
    };
    if (outcome === "paid") {
      await reconcile(args);
    } else {
      await fail(args);
    }
    return Response.json({ received: true }, { headers: noStore });
  } catch (error) {
    console.error(error);
    return new Response("Soepay webhook handler failed", { status: 500 });
  }
}

export const Route = createFileRoute("/api/webhooks/soepay")({
  server: {
    handlers: {
      POST: ({ request }) => handleSoepayWebhookRequest(request),
    },
  },
});
