import { expect, test } from "bun:test";

import type { AdminRole } from "../../../lib/admin/access";
import type { SetupHealthResponse } from "../../../lib/admin/setupHealth";
import { createSetupHealthHandler } from "./setup-health";

const url = "https://example.invalid/api/admin/setup-health";
const okResponse: SetupHealthResponse = {
  checkedAt: "2026-12-19T12:00:00Z",
  checks: [
    {
      id: "payment_methods",
      section: "payments",
      state: "ok",
      href: "/admin/payment-methods",
    },
  ],
};

test("setup health GET authorizes the role and returns no-store JSON", async () => {
  const roles: AdminRole[] = [];
  const handle = createSetupHealthHandler({
    authorize: async () => "staff",
    read: async (role) => {
      roles.push(role);
      return okResponse;
    },
  });
  const response = await handle(new Request(url));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual(okResponse);
  expect(roles).toEqual(["staff"]);
});

test("setup health rejects unsupported methods and preserves authorization responses", async () => {
  const handle = createSetupHealthHandler({
    authorize: async () => "admin",
    read: async () => okResponse,
  });
  expect((await handle(new Request(url, { method: "POST" }))).status).toBe(405);

  const unauthorized = createSetupHealthHandler({
    authorize: async () => {
      throw new Response("Unauthorized", { status: 401 });
    },
    read: async () => okResponse,
  });
  expect((await unauthorized(new Request(url))).status).toBe(401);

  const forbidden = createSetupHealthHandler({
    authorize: async () => {
      throw new Response("Forbidden", { status: 403 });
    },
    read: async () => okResponse,
  });
  expect((await forbidden(new Request(url))).status).toBe(403);
});

test("setup health maps an unexpected read failure to 503 without leaking details", async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    const handle = createSetupHealthHandler({
      authorize: async () => "admin",
      read: async () => {
        throw new Error("database password leaked");
      },
    });
    const response = await handle(new Request(url));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Temporarily unavailable" });
  } finally {
    console.error = originalError;
  }
});
