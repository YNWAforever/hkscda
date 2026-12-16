import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";

import { AdminStaticShell } from "./AdminStaticShell";

describe("admin static shell", () => {
  test("paints the admin geometry without identity, navigation links or records", () => {
    const markup = renderToStaticMarkup(<AdminStaticShell />);
    expect(markup).toContain("data-admin-static-shell");
    expect(markup).toContain("<aside");
    expect(markup).toContain("<header");
    expect(markup).toContain("<main");
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain("HKSCDA Admin");
    expect(markup).toContain("載入中...");
    expect(markup).not.toContain("<a ");
    expect(markup).not.toContain("<button");
    expect(markup).not.toContain('id="main-content"');
    expect(markup).not.toMatch(/@|admin@|staff@|treasurer@/);
  });

  test("root keeps the skip-link target and only shows the shell while an admin route is pending", () => {
    const root = readFileSync("src/routes/__root.tsx", "utf8");
    expect(root).toContain('href="#main-content"');
    expect(root).toContain('className="admin-shell min-h-dvh" id="main-content"');
    expect(root).toContain('match.routeId.startsWith("/admin")');
    expect(root).toContain("match.ssr === false");
    expect(root).toContain("showAdminStaticShell ? <AdminStaticShell /> : null");
  });
});
