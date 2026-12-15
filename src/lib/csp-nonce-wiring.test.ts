import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("CSP nonce propagation wiring", () => {
  test("the server generates one nonce per request and scopes the Start handler in it", () => {
    const server = read("src/server.ts");
    expect(server).toContain("const nonce = createCspNonce();");
    expect(server).toContain("runWithCspNonce(nonce,");
    expect(server).toContain("withNonceStampedMarkup");
    expect(server).toContain("withNonceStampedStream");
    // Non-HTML responses keep the nonce-free baseline policy; HTML and the 500
    // fallback carry that request's nonce.
    expect(server).toContain(
      "if (!isHtmlResponse(normalized)) return applySecurityHeaders(normalized);",
    );
    expect(server).toContain(
      "applySecurityHeaders(withNonceStampedStream(normalized, nonce), nonce)",
    );
    expect(server.match(/applyPrivateDocumentCacheHeaders\(/g)?.length).toBe(2);
  });

  test("getRouter reads the request nonce when scripts are stamped, not when the router is first created", () => {
    const router = read("src/router.tsx");
    expect(router).toMatch(
      /import\s*\{[^}]*\bcurrentCspNonce\b[^}]*\}\s*from "\.\/lib\/csp-nonce"/,
    );
    expect(router).toContain("get nonce()");
    expect(router).toContain("return currentCspNonce();");
    expect(router).not.toContain("ssr: { nonce }");
  });

  test("the document head publishes the request nonce for the client hydrator", () => {
    const rootRoute = read("src/routes/__root.tsx");
    expect(rootRoute).toContain('import { currentCspNonce } from "../lib/csp-nonce";');
    expect(rootRoute).toContain('property: "csp-nonce"');
    expect(rootRoute).toContain("currentCspNonce()");
  });

  test("the request store is server-only and backs the nonce on AsyncLocalStorage", () => {
    const store = read("src/lib/csp-nonce.server.ts");
    expect(store).toContain('from "node:async_hooks"');
    expect(store).toContain("AsyncLocalStorage");
    expect(store).toContain("installCspNonceStore");
    // The isomorphic module the router imports must import no node built-in.
    const shared = read("src/lib/csp-nonce.ts");
    expect(shared).not.toMatch(/from\s+["']node:/);
    expect(shared).not.toMatch(/require\(["']node:/);
  });

  test("the static error page carries no inline script, style or event handler", () => {
    const errorPage = read("src/lib/error-page.ts");
    expect(errorPage).not.toContain("<script");
    expect(errorPage).not.toContain("<style");
    expect(errorPage).toContain('<link rel="stylesheet" href="/error.css" />');
    expect(read("public/error.css")).toContain("place-items: center");
    expect(errorPage).not.toContain("onclick=");
    expect(errorPage).not.toContain("onload=");
    // "Try again" is a plain same-URL link, which needs no script.
    expect(errorPage).toContain('<a class="primary" href="">Try again</a>');
  });

  test("no component renders an inline <script> outside the router's nonced head scripts", () => {
    const tsxFiles = [...new Bun.Glob("**/*.tsx").scanSync({ cwd: join(root, "src") })].filter(
      (path) => !path.includes(".test."),
    );
    const inlineScriptFiles = tsxFiles.filter((path) =>
      readFileSync(join(root, "src", path), "utf8").includes("<script"),
    );
    // JSON-LD blocks go through a route `head.scripts` entry, which TanStack Router renders with
    // the request nonce. Nothing else emits a raw script element.
    expect(inlineScriptFiles).toEqual([]);
  });

  test("the only inline style element in application code is the nonced chart block", () => {
    const tsxFiles = [...new Bun.Glob("**/*.tsx").scanSync({ cwd: join(root, "src") })].filter(
      (path) => !path.includes(".test."),
    );
    const inlineStyleFiles = tsxFiles
      .filter((path) => readFileSync(join(root, "src", path), "utf8").includes("<style"))
      .map((path) => path.replaceAll("\\", "/"));
    // A style element without the request nonce is blocked by style-src-elem; keeping this list
    // short and explicit makes a new unnonced <style> a test failure, not a silent block.
    expect(inlineStyleFiles).toEqual(["components/ui/chart.tsx"]);
  });
  test("the chart CSS-variable style element reads the nonce on server and client", () => {
    const chart = read("src/components/ui/chart.tsx");
    expect(chart).toContain("cspNonceFromDocument");
    expect(chart).toContain("currentCspNonce");
    // The style element itself must carry the nonce prop; without it the server stamp is the
    // only chance, and a chart mounted by client-side navigation would be blocked.
    expect(chart).toMatch(/<style\s+nonce=\{nonce\}/);
    const shared = read("src/lib/csp-nonce.ts");
    expect(shared).toContain('meta[property="csp-nonce"]');
    expect(shared).toContain("export function cspNonceFromDocument");
  });
  test("the JSON-LD report pages put their data block in nonce-stamped head scripts", () => {
    for (const route of ["src/routes/report/audit.tsx", "src/routes/report/adoption.tsx"]) {
      const source = read(route);
      expect(source).toContain("jsonLdScript(");
      expect(source).toContain("scripts: [");
      expect(source).not.toContain("<script");
      expect(source).not.toContain("renderJsonLd");
    }
    const schema = read("src/lib/schema.tsx");
    expect(schema).toContain("export function jsonLdScript");
    expect(schema).not.toContain("<script");
  });
});
