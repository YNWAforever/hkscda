export const DOCUMENT_CACHE_CONTROL = "private, no-store";

/**
 * SSR HTML documents carry a fresh per-request CSP nonce in both the markup and
 * the Content-Security-Policy header. A shared cache would replay the same
 * nonce with the cached markup, so HTML responses must never be stored by
 * browsers or shared caches.
 *
 * Cache policy review:
 * - HTML documents: private, no-store (this function).
 * - Public stories JSON (/api/stories): explicit public s-maxage +
 *   stale-while-revalidate in its handler; no nonce or user state is present.
 * - /api/stories/<slug> and /api/stories/map remain no-store.
 * - sitemap.xml and robots.txt: explicit public CDN caching in their handlers.
 * - Admin, supporter, status-token and mutation APIs: no-store.
 * - Hashed /assets/* files: immutable public caching from Vercel routing.
 */
export function applyPrivateDocumentCacheHeaders(response: Response): Response {
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.includes("text/html")) return response;
  try {
    response.headers.set("cache-control", DOCUMENT_CACHE_CONTROL);
    response.headers.delete("cdn-cache-control");
    response.headers.delete("vercel-cdn-cache-control");
    return response;
  } catch {
    const headers = new Headers(response.headers);
    headers.set("cache-control", DOCUMENT_CACHE_CONTROL);
    headers.delete("cdn-cache-control");
    headers.delete("vercel-cdn-cache-control");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
}
