import { createFileRoute } from "@tanstack/react-router";
import Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";

import { getStripeConfig } from "../../../lib/donations/config.server";
import {
  failProviderPayment,
  flagProviderWebhookForReview,
  reconcileProviderPayment,
  refundProviderPayment,
} from "../../../lib/donations/reconcile.server";
import { createSupabaseServiceClient } from "../../../lib/donations/supabase.server";
import { readPaymentWebhookBody } from "../../../lib/donations/webhookBody.server";
import {
  enforceRateLimit,
  getClientIp,
  retryAfterSeconds,
} from "../../../lib/security/rate-limit.server";

export type StripeWebhookAction = "reconcile" | "fail" | "refund" | "ignore";

// Map a Stripe event type to how the donation lifecycle should react.
export function stripeWebhookAction(eventType: string): StripeWebhookAction {
  switch (eventType) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return "reconcile";
    case "checkout.session.async_payment_failed":
    case "checkout.session.expired":
      return "fail";
    case "charge.refunded":
      return "refund";
    default:
      return "ignore";
  }
}

// Stripe sets charge.refunded = true only when the charge is FULLY refunded;
// a partial refund leaves it false (with amount_refunded > 0). We only reverse
// full refunds — a partial refund must not void the whole tax receipt or mark
// the entire donation refunded.
export function isFullRefund(charge: Pick<Stripe.Charge, "refunded">) {
  return charge.refunded === true;
}

// A refund event carries a charge, but payments are keyed by Checkout Session
// id. Resolve the session via the charge's payment intent.
async function resolveChargeSessionId(
  stripe: Stripe,
  charge: Stripe.Charge,
): Promise<string | null> {
  const paymentIntentId =
    typeof charge.payment_intent === "string"
      ? charge.payment_intent
      : (charge.payment_intent?.id ?? null);
  if (!paymentIntentId) return null;

  const sessions = await stripe.checkout.sessions.list({
    payment_intent: paymentIntentId,
    limit: 1,
  });
  return sessions.data[0]?.id ?? null;
}

export async function recordUnmappedStripeRefund(
  client: SupabaseClient,
  input: { chargeId: string; paymentIntent: string | null; eventId: string },
) {
  const { error } = await client.from("audit_log").insert({
    actor_user_id: null,
    action: "payment.refund_unreconciled",
    entity: "payment",
    entity_id: input.chargeId,
    detail: {
      provider: "stripe",
      reason: "session_not_found",
      chargeId: input.chargeId,
      paymentIntent: input.paymentIntent,
      eventId: input.eventId,
    },
  });
  if (error) throw error;
}
type StripeRefundDependencies = {
  client: SupabaseClient;
  resolveSessionId: (charge: Stripe.Charge) => Promise<string | null>;
  refund?: typeof refundProviderPayment;
  review?: typeof flagProviderWebhookForReview;
  recordUnmapped?: typeof recordUnmappedStripeRefund;
};

// charge.refunded fires for every refund on a charge, partial or full.
export async function handleStripeChargeRefunded(
  event: Stripe.Event,
  {
    client,
    resolveSessionId,
    refund = refundProviderPayment,
    review = flagProviderWebhookForReview,
    recordUnmapped = recordUnmappedStripeRefund,
  }: StripeRefundDependencies,
) {
  const charge = event.data.object as Stripe.Charge;
  const base = {
    client,
    provider: "stripe" as const,
    providerEventId: event.id,
    eventType: event.type,
    payload: event,
  };
  if (!isFullRefund(charge)) {
    // Partial refund: leave the donation credited and the receipt valid, but
    // flag it for manual review like PayPal and COD do, so the treasurer
    // records the refunded amount and corrects the receipt. Acknowledging it
    // with no record left the receipt overstating the gift unnoticed.
    const sessionId = await resolveSessionId(charge);
    await review(
      { ...base, providerRef: sessionId ?? "" },
      {
        reason: "partial_refund",
        detail: {
          chargeId: charge.id ?? null,
          amountCents: charge.amount ?? null,
          amountRefundedCents: charge.amount_refunded ?? null,
          currency: charge.currency ?? null,
        },
      },
    );
    return { received: true, skipped: "partial_refund" };
  }
  const sessionId = await resolveSessionId(charge);
  if (!sessionId) {
    // A full refund we can't map to a Checkout Session: the donation and
    // its tax receipt can't be auto-reversed. Do NOT silently 200-ack
    // (the refunded donor would keep a valid IRD receipt). Flag it for
    // manual review and alert; retrying won't resolve it, so still
    // acknowledge to stop the provider retry storm.
    const paymentIntent =
      typeof charge.payment_intent === "string"
        ? charge.payment_intent
        : (charge.payment_intent?.id ?? null);
    console.error("Stripe full refund could not be mapped to a payment; manual review required", {
      chargeId: charge.id,
      paymentIntent,
      eventId: event.id,
    });
    await recordUnmapped(client, {
      chargeId: charge.id ?? "unknown",
      paymentIntent,
      eventId: event.id,
    });
    return { received: true, skipped: "session_not_found_flagged" };
  }
  await refund({ ...base, providerRef: sessionId });
  return { received: true };
}

export const Route = createFileRoute("/api/webhooks/stripe")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const limit = await enforceRateLimit(getClientIp(request), {
          prefix: "wh-stripe",
          max: 100,
          window: "1 m",
        });
        if (!limit.ok) {
          return new Response("Too many requests", {
            status: 429,
            headers: { "retry-after": String(retryAfterSeconds(limit)) },
          });
        }

        const signature = request.headers.get("stripe-signature");
        if (!signature) return new Response("Missing Stripe signature", { status: 400 });

        const stripe = new Stripe(getStripeConfig().secretKey);
        const body = await readPaymentWebhookBody(request);
        if (body === null) return new Response("Stripe webhook too large", { status: 413 });
        let event: Stripe.Event;

        try {
          event = stripe.webhooks.constructEvent(body, signature, getStripeConfig().webhookSecret);
        } catch (error) {
          console.error(error);
          return new Response("Invalid Stripe signature", { status: 400 });
        }

        const action = stripeWebhookAction(event.type);
        if (action === "ignore") return Response.json({ received: true });

        try {
          const base = {
            client: createSupabaseServiceClient(),
            provider: "stripe" as const,
            providerEventId: event.id,
            eventType: event.type,
            payload: event,
          };

          if (action === "reconcile") {
            const session = event.data.object as Stripe.Checkout.Session;
            // Async payment methods (e.g. Alipay) emit checkout.session.completed
            // before funds settle. Only credit the gift and issue a tax receipt
            // once Stripe reports the money as actually paid.
            if (session.payment_status !== "paid") {
              return Response.json({ received: true, skipped: "payment_not_paid" });
            }
            await reconcileProviderPayment({
              ...base,
              providerRef: session.id,
              fallbackPaymentId: session.metadata?.payment_id ?? undefined,
              providerSettlement: {
                amountCents: session.amount_total,
                currency: session.currency,
              },
            });
            return Response.json({ received: true });
          }

          if (action === "fail") {
            const session = event.data.object as Stripe.Checkout.Session;
            await failProviderPayment({
              ...base,
              providerRef: session.id,
              fallbackPaymentId: session.metadata?.payment_id ?? undefined,
            });
            return Response.json({ received: true });
          }

          // action === "refund"
          return Response.json(
            await handleStripeChargeRefunded(event, {
              client: base.client,
              resolveSessionId: (charge) => resolveChargeSessionId(stripe, charge),
            }),
          );
        } catch (error) {
          console.error(error);
          return new Response("Webhook handler failed", { status: 500 });
        }
      },
    },
  },
});
