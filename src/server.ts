import { consumeLastCapturedError, withRequestErrorCapture } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { createCspNonce, runWithCspNonce } from "./lib/csp-nonce.server";
import {
  applySecurityHeaders,
  withNonceStampedMarkup,
  withNonceStampedStream,
} from "./lib/security-headers";
import { applyPrivateDocumentCacheHeaders } from "./lib/documentCacheControl";
import { assertUpstashConfigFromEnv } from "./lib/security/rate-limit.server";
import { assertTurnstileConfigFromEnv } from "./lib/security/turnstile.server";

// Fail the cold start loudly if the client/server Turnstile config is
// inconsistent (secret-only -> 403 outage; site-key-only -> silent bypass).
assertTurnstileConfigFromEnv();

// Fail the cold start loudly if only one of the two Upstash env vars is set
// (almost always a typo) -- a fully-unconfigured pair is allowed and only
// logged once, lazily, on first use (see warnUpstashDisabledOnce).
assertUpstashConfigFromEnv();

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!body.includes('"unhandled":true') || !body.includes('"message":"HTTPError"')) {
    return response;
  }

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isHtmlResponse(response: Response): boolean {
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  return !contentType || contentType.includes("text/html");
}

async function finalizeSsrResponse(response: Response, nonce: string): Promise<Response> {
  const normalized = await normalizeCatastrophicSsrResponse(response);
  if (!isHtmlResponse(normalized)) return applySecurityHeaders(normalized);
  return applyPrivateDocumentCacheHeaders(
    applySecurityHeaders(withNonceStampedStream(normalized, nonce), nonce),
  );
}

export default {
  fetch(request: Request, env: unknown, ctx: unknown) {
    // One nonce per request: the CSP header below and every inline script in the SSR markup carry
    // it (src/router.tsx reads it from the request-scoped store through currentCspNonce()).
    const nonce = createCspNonce();
    return runWithCspNonce(nonce, () =>
      withRequestErrorCapture(async () => {
        try {
          const handler = await getServerEntry();
          const response = await handler.fetch(request, env, ctx);
          return await finalizeSsrResponse(response, nonce);
        } catch (error) {
          console.error(error);
          return applyPrivateDocumentCacheHeaders(
            applySecurityHeaders(
              await withNonceStampedMarkup(
                new Response(renderErrorPage(), {
                  status: 500,
                  headers: { "content-type": "text/html; charset=utf-8" },
                }),
                nonce,
              ),
              nonce,
            ),
          );
        }
      }),
    );
  },
};
