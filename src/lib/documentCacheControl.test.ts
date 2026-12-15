import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { applyPrivateDocumentCacheHeaders, DOCUMENT_CACHE_CONTROL } from "./documentCacheControl";

describe("document cache policy", () => {
  test("HTML responses with a per-request CSP nonce are private and never stored", () => {
    const nonce = "Zmlyc3Qtbm9uY2U=";
    const response = applyPrivateDocumentCacheHeaders(
      new Response(`<script nonce="${nonce}">window.x=1</script>`, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "public, max-age=0, s-maxage=120, stale-while-revalidate=900",
          "cdn-cache-control": "public, s-maxage=120",
          "Content-Security-Policy": `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
        },
      }),
    );
    expect(response.headers.get("cache-control")).toBe(DOCUMENT_CACHE_CONTROL);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("cdn-cache-control")).toBeNull();
    expect(response.headers.get("vercel-cdn-cache-control")).toBeNull();
  });

  test("handles response headers that cannot be mutated in place", () => {
    const response = new Response("<html></html>", {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
    const immutableHeaders = response.headers;
    immutableHeaders.set = () => {
      throw new TypeError("immutable");
    };
    immutableHeaders.delete = () => {
      throw new TypeError("immutable");
    };
    Object.defineProperty(response, "headers", { value: immutableHeaders });
    const result = applyPrivateDocumentCacheHeaders(response);
    expect(result).not.toBe(response);
    expect(result.headers.get("cache-control")).toBe("private, no-store");
  });

  test("preserves explicit public caching on JSON APIs and leaves other responses untouched", () => {
    const json = new Response('{"items":[]}', {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    });
    const result = applyPrivateDocumentCacheHeaders(json);
    expect(result).toBe(json);
    expect(result.headers.get("cache-control")).toBe(
      "public, s-maxage=60, stale-while-revalidate=300",
    );

    const api = new Response('{"error":"nope"}', {
      status: 400,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      },
    });
    expect(applyPrivateDocumentCacheHeaders(api).headers.get("cache-control")).toBe(
      "private, no-store",
    );
  });

  test("server applies private document caching to normal and error HTML responses", () => {
    const server = readFileSync(join(process.cwd(), "src/server.ts"), "utf8");
    expect(server).not.toContain("applyPublicCdnCache");
    expect(server).not.toContain("publicCachePolicy");
    expect(server.match(/applyPrivateDocumentCacheHeaders\(/g)?.length).toBe(2);
  });
});
