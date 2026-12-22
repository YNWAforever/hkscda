import { createFileRoute } from "@tanstack/react-router";

import {
  describeCodKeyMaterial,
  getCodConfigurationDiagnostics,
  getCodWebhookConfig,
} from "../../../lib/donations/config.server";
import {
  CodNotificationError,
  isCodNotificationEnvelope,
  processCodNotification,
} from "../../../lib/donations/cod-webhook.server";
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
  process?: (envelope: unknown) => Promise<unknown>;
  getConfig?: typeof getCodWebhookConfig;
  createClient?: typeof createSupabaseServiceClient;
};

export async function handleCodWebhookRequest(
  request: Request,
  {
    enforce = enforceRateLimitWithFallback,
    process,
    getConfig = getCodWebhookConfig,
    createClient = createSupabaseServiceClient,
  }: HandlerDependencies = {},
) {
  const limit = await enforce(getClientIp(request), {
    prefix: "wh-cod",
    max: 100,
    window: "1 m",
  });
  if (!limit.ok) {
    return new Response("Too many requests", {
      status: 429,
      headers: { "retry-after": String(retryAfterSeconds(limit)) },
    });
  }

  let envelope: unknown;
  try {
    const body = await readPaymentWebhookBody(request);
    if (body === null) return new Response("COD notification too large", { status: 413 });
    envelope = JSON.parse(body);
  } catch {
    return new Response("Invalid COD notification", { status: 400 });
  }
  if (!isCodNotificationEnvelope(envelope)) {
    return new Response("Invalid COD notification", { status: 400 });
  }

  try {
    const processEnvelope =
      process ??
      ((value: unknown) =>
        processCodNotification({ envelope: value, config: getConfig(), client: createClient() }));
    await processEnvelope(envelope);
    return new Response("success");
  } catch (error) {
    if (error instanceof CodNotificationError) {
      return new Response("Invalid COD notification", { status: 400 });
    }
    const diagnostics = getCodConfigurationDiagnostics(error);
    if (diagnostics.configurationField) {
      console.error("COD webhook unavailable", {
        configurationField: diagnostics.configurationField,
        reason: diagnostics.reason,
        ...(diagnostics.decodedBytes !== null ? { decodedBytes: diagnostics.decodedBytes } : {}),
        ...(diagnostics.inputChars !== null ? { inputChars: diagnostics.inputChars } : {}),
        ...(diagnostics.inputIsHex !== null ? { inputIsHex: diagnostics.inputIsHex } : {}),
        ...(diagnostics.decodedText !== null ? { decodedText: diagnostics.decodedText } : {}),
        ...(diagnostics.decodedHex !== null ? { decodedHex: diagnostics.decodedHex } : {}),
        keyMaterial: describeCodKeyMaterial(),
      });
      return new Response("COD notification unavailable", { status: 503 });
    }
    console.error("COD notification processing failed", {
      configurationField: null,
    });
    return new Response("COD notification processing failed", { status: 500 });
  }
}

export const Route = createFileRoute("/api/webhooks/cod")({
  server: {
    handlers: {
      POST: ({ request }) => handleCodWebhookRequest(request),
    },
  },
});
