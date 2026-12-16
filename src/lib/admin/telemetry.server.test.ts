import { describe, expect, test } from "bun:test";

import {
  adminTimingAction,
  createAdminTiming,
  isAdminApiPath,
  serverTimingFields,
  withServerTiming,
} from "./telemetry.server";

describe("admin request telemetry", () => {
  test("keeps route labels static and strips record ids and query strings", () => {
    expect(isAdminApiPath("/api/admin/content")).toBe(true);
    expect(isAdminApiPath("/api/admin-surface")).toBe(false);
    expect(
      adminTimingAction("/api/admin/content/123e4567-e89b-12d3-a456-426614174000?secret=value"),
    ).toBe("/api/admin/content/:id");
    expect(adminTimingAction("/api/admin/payments/private-token")).toBe(
      "/api/admin/payments/:param",
    );
    expect(adminTimingAction("/api/admin/animals/42/archive")).toBe(
      "/api/admin/animals/:id/archive",
    );
    expect(adminTimingAction("/api/admin/not-a-route/secret-value")).toBe(
      "/api/admin/:param/:param",
    );
  });

  test("formats total and per-stage Server-Timing fields", () => {
    expect(serverTimingFields(42.34, { auth: 12.1, role: 3.2, cache: 0.4 })).toEqual([
      "admin;dur=42.3",
      "auth;dur=12.1",
      "role;dur=3.2",
      "cache;dur=0.4",
    ]);
  });

  test("appends Server-Timing while preserving status, body and existing headers", async () => {
    const original = Response.json(
      { ok: true },
      { status: 201, headers: { "cache-control": "no-store", "server-timing": "edge;dur=2" } },
    );
    const wrapped = withServerTiming(original, serverTimingFields(10, { role: 2 }));
    expect(wrapped.status).toBe(201);
    expect(wrapped.headers.get("cache-control")).toBe("no-store");
    expect(wrapped.headers.get("server-timing")).toBe("edge;dur=2, admin;dur=10.0, role;dur=2.0");
    expect(await wrapped.json()).toEqual({ ok: true });
  });

  test("appends Server-Timing without collapsing multiple Set-Cookie headers", () => {
    const original = new Response("{}", {
      status: 403,
      headers: [
        ["set-cookie", "hkscda-admin-access=; Max-Age=0; Path=/api/admin/session"],
        ["set-cookie", "hkscda-admin-refresh=; Max-Age=0; Path=/api/admin/session"],
        ["cache-control", "no-store"],
      ],
    });
    const wrapped = withServerTiming(original, serverTimingFields(10, { auth: 4 }));
    expect(wrapped.headers.getSetCookie()).toHaveLength(2);
    expect(wrapped.headers.getSetCookie().join("\n")).toContain("hkscda-admin-refresh=");
    expect(wrapped.headers.get("cache-control")).toBe("no-store");
  });

  test("records measured stages without throwing", async () => {
    let now = 0;
    const timing = createAdminTiming(() => now);
    now = 5;
    await timing.measure("rpc", async () => {
      now = 17;
      return "ok";
    });
    expect(timing.snapshot()).toEqual({ rpc: 12 });
  });
});
