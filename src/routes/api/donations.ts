import { createFileRoute } from "@tanstack/react-router";
import { ZodError } from "zod";
import {
  InvalidRequestJsonError,
  RequestBodyTooLargeError,
  readPublicJson,
} from "../../lib/http/publicJson.server";

import { CheckoutPolicyError } from "../../lib/donations/checkoutPolicy";
import { createPaymentProviders } from "../../lib/donations/providers.server";
import {
  createDonation,
  DonationCheckoutRecoveryRequiredError,
  DonationIdempotencyConflictError,
} from "../../lib/donations/service";
import {
  createSupabaseDonationRepository,
  createSupabaseServiceClient,
} from "../../lib/donations/supabase.server";
import { getClientIp, retryAfterSeconds } from "../../lib/security/rate-limit.server";
import { enforceRateLimitWithFallback } from "../../lib/security/rateLimitFallback.server";
import { verifyTurnstile } from "../../lib/security/turnstile.server";

export const Route = createFileRoute("/api/donations")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const ip = getClientIp(request);
        const limit = await enforceRateLimitWithFallback(ip, {
          prefix: "donations",
          max: 5,
          window: "1 m",
          requireAvailability: true,
        });
        if (limit.unavailable) {
          return Response.json(
            { error: "Submission temporarily unavailable. Please try again later." },
            { status: 503, headers: { "cache-control": "no-store", "retry-after": "60" } },
          );
        }
        if (!limit.ok) {
          return Response.json(
            { error: "Too many requests. Please try again shortly." },
            { status: 429, headers: { "retry-after": String(retryAfterSeconds(limit)) } },
          );
        }

        try {
          const body = await readPublicJson(request);
          if (!body || typeof body !== "object" || Array.isArray(body)) {
            return Response.json({ error: "Invalid donation request" }, { status: 400 });
          }
          const { turnstileToken, ...input } = body as Record<string, unknown>;

          if (!(await verifyTurnstile(turnstileToken as string | undefined, ip))) {
            return Response.json({ error: "Verification failed" }, { status: 403 });
          }

          const client = createSupabaseServiceClient();
          const result = await createDonation({
            input,
            repository: createSupabaseDonationRepository(client),
            providers: createPaymentProviders(),
          });

          return Response.json(result);
        } catch (error) {
          if (error instanceof RequestBodyTooLargeError)
            return Response.json({ error: "Request body too large" }, { status: 413 });
          if (error instanceof InvalidRequestJsonError)
            return Response.json({ error: "Invalid JSON body" }, { status: 400 });
          if (error instanceof CheckoutPolicyError) {
            const status =
              error.code === "stale_config" ? 409 : error.code === "method_unavailable" ? 422 : 503;
            return Response.json(
              {
                error: "Checkout is not currently available. Please refresh or contact staff.",
                code: error.code,
              },
              { status, headers: { "cache-control": "no-store" } },
            );
          }
          if (error instanceof DonationCheckoutRecoveryRequiredError) {
            return Response.json(
              {
                error: "Checkout outcome is uncertain. Please contact us before trying again.",
                code: "checkout_recovery_required",
                donationId: error.donationId,
              },
              { status: 409 },
            );
          }
          if (error instanceof DonationIdempotencyConflictError) {
            return Response.json(
              { error: "Donation request conflicts with an existing intent" },
              { status: 409 },
            );
          }
          if (error instanceof ZodError) {
            return Response.json(
              { error: "Invalid donation request", issues: error.issues },
              { status: 400 },
            );
          }
          console.error(error);
          return Response.json({ error: "Donation could not be created" }, { status: 500 });
        }
      },
    },
  },
});
