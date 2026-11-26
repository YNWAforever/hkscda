import { describe, expect, test } from "bun:test";
import { z } from "zod";

import type { AdminUser } from "../donations/supabase.server";
import { createCrmHandlers } from "./http.server";
import { createCrmService, type CrmRepository } from "./service";

const admin: AdminUser = {
  id: "treasurer-row",
  authUserId: "11111111-2222-4333-8444-555555555555",
  email: "treasurer@example.com",
  role: "treasurer",
  status: "active",
};

function createService(overrides: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const service = {
    calls,
    async listSupporters() {
      calls.push("listSupporters");
      return { supporters: [], total: 0 };
    },
    async createSupporter() {
      calls.push("createSupporter");
      return { id: "supporter-1", email: "ada@example.com" };
    },
    async getSupporterDetail() {
      calls.push("getSupporterDetail");
      return null;
    },
    async updateSupporter() {
      calls.push("updateSupporter");
    },
    async appendConsents() {
      calls.push("appendConsents");
      return [];
    },
    async createManualDonation() {
      calls.push("createManualDonation");
      return {
        donationId: "donation-1",
        paymentId: "payment-1",
        deliveryJobId: null,
        replayed: false,
      };
    },
    async exportSupporters() {
      calls.push("exportSupporters");
      return "supporter_id,name\nsupporter-1,Ada\n";
    },
    async exportDonations() {
      calls.push("exportDonations");
      return "donation_id,amount_hkd\ndonation-1,300\n";
    },
    ...overrides,
  };

  return service;
}

describe("createCrmHandlers", () => {
  test("rejects missing auth before exporting supporters", async () => {
    const service = createService();
    const handlers = createCrmHandlers({
      requireTreasurer: async () => {
        throw new Response("Missing authorization token", { status: 401 });
      },
      service,
    });

    const response = await handlers.exportSupporters({
      request: new Request("https://example.com/api/admin/exports/supporters.csv"),
    });

    expect(response.status).toBe(401);
    expect(service.calls).toEqual([]);
  });

  test("returns supporters CSV with download headers", async () => {
    const service = createService();
    const handlers = createCrmHandlers({
      requireTreasurer: async () => admin,
      service,
    });

    const response = await handlers.exportSupporters({
      request: new Request("https://example.com/api/admin/exports/supporters.csv?q=ada"),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="supporters.csv"',
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    const bytes = new Uint8Array(await response.arrayBuffer());
    // A UTF-8 BOM first, or Excel reads the Chinese columns in the legacy code page.
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toContain("supporter_id,name");
    expect(service.calls).toEqual(["exportSupporters"]);
  });

  test("rejects a direct PATCH without expectedVersion before any write", async () => {
    const service = createService();
    const handlers = createCrmHandlers({
      requireTreasurer: async () => admin,
      service,
    });
    const response = await handlers.updateSupporter({
      request: new Request(
        "https://example.com/api/admin/supporters/8bda8e40-cf39-4659-8be8-f2d74f9d2046",
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: "Unversioned" }),
        },
      ),
      params: { id: "8bda8e40-cf39-4659-8be8-f2d74f9d2046" },
    });
    expect(response.status).toBe(400);
    expect(service.calls).toEqual([]);
  });

  test("returns 409 when an edit lost the supporter version race", async () => {
    const service = createService({
      async updateSupporter() {
        throw { code: "P4090", message: "supporter_version_conflict" };
      },
    });
    const handlers = createCrmHandlers({
      requireTreasurer: async () => admin,
      service,
    });
    const response = await handlers.updateSupporter({
      request: new Request(
        "https://example.com/api/admin/supporters/8bda8e40-cf39-4659-8be8-f2d74f9d2046",
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: "Ada New", expectedVersion: 4 }),
        },
      ),
      params: { id: "8bda8e40-cf39-4659-8be8-f2d74f9d2046" },
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "version_conflict", message: "Supporter changed. Reload before saving." },
    });
  });

  test("maps Zod errors to a 400 JSON response", async () => {
    const service = createService({
      async createSupporter() {
        throw new z.ZodError([]);
      },
    });
    const handlers = createCrmHandlers({
      requireTreasurer: async () => admin,
      service,
    });

    const response = await handlers.createSupporter({
      request: new Request("https://example.com/api/admin/supporters", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    });

    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "Invalid CRM request" });
  });

  test("maps malformed JSON bodies to a 400 response before service work", async () => {
    const service = createService();
    const handlers = createCrmHandlers({
      requireTreasurer: async () => admin,
      service,
    });

    const response = await handlers.createSupporter({
      request: new Request("https://example.com/api/admin/supporters", {
        method: "POST",
        body: "{",
      }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid JSON body" });
    expect(service.calls).toEqual([]);
  });

  test("rejects malformed supporter ids before service work", async () => {
    const service = createService();
    let authCalls = 0;
    const handlers = createCrmHandlers({
      requireTreasurer: async () => {
        authCalls += 1;
        return admin;
      },
      service,
    });

    const response = await handlers.getSupporter({
      request: new Request("https://example.com/api/admin/supporters/not-a-uuid"),
      params: { id: "not-a-uuid" },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid supporter id" });
    expect(authCalls).toBe(0);
    expect(service.calls).toEqual([]);
  });

  test("sets no-store on supporter JSON responses", async () => {
    const service = createService({
      async listSupporters() {
        return { supporters: [], total: 0 };
      },
    });
    const handlers = createCrmHandlers({
      requireTreasurer: async () => admin,
      service,
    });

    const response = await handlers.listSupporters({
      request: new Request("https://example.com/api/admin/supporters"),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  test("BUG-03: creating a supporter on an existing email is a 409 naming that supporter", async () => {
    const existingId = "8bda8e40-cf39-4659-8be8-f2d74f9d2046";
    const service = createService({
      async createSupporter() {
        throw { code: "P4091", message: "supporter_exists", details: existingId, hint: null };
      },
    });
    const handlers = createCrmHandlers({ requireTreasurer: async () => admin, service });
    const response = await handlers.createSupporter({
      request: new Request("https://example.com/api/admin/supporters", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Ada", email: "ada@example.com", language: "en" }),
      }),
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "supporter_exists", supporterId: existingId },
    });
  });

  for (const [label, error, status] of [
    [
      "an unknown supporter (P4040) is a 404",
      { code: "P4040", message: "supporter_not_found" },
      404,
    ],
    [
      "an invalid supporter payload (22023) is a 400",
      { code: "22023", message: "invalid_supporter_payload" },
      400,
    ],
  ] as const) {
    test(`BUG-13: a supporter PATCH where ${label}, not a 500`, async () => {
      const service = createService({
        async updateSupporter() {
          throw error;
        },
      });
      const handlers = createCrmHandlers({ requireTreasurer: async () => admin, service });
      const originalError = console.error;
      console.error = () => {};
      try {
        const response = await handlers.updateSupporter({
          request: new Request(
            "https://example.com/api/admin/supporters/8bda8e40-cf39-4659-8be8-f2d74f9d2046",
            {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ name: "Ada New", expectedVersion: 4 }),
            },
          ),
          params: { id: "8bda8e40-cf39-4659-8be8-f2d74f9d2046" },
        });
        expect(response.status).toBe(status);
      } finally {
        console.error = originalError;
      }
    });
  }

  test("BUG-48: a consent PATCH for an unknown supporter (no errcode) is a 404, not a 500", async () => {
    const service = createService({
      async appendConsents() {
        // append_crm_consents_with_audit raises it without an errcode (P0001).
        throw { code: "P0001", message: "supporter_not_found", details: null, hint: null };
      },
    });
    const handlers = createCrmHandlers({ requireTreasurer: async () => admin, service });
    const originalError = console.error;
    console.error = () => {};
    try {
      const response = await handlers.appendConsents({
        request: new Request(
          "https://example.com/api/admin/supporters/8bda8e40-cf39-4659-8be8-f2d74f9d2046/consents",
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ source: "admin_manual", email: "opt_in" }),
          },
        ),
        params: { id: "8bda8e40-cf39-4659-8be8-f2d74f9d2046" },
      });
      expect(response.status).toBe(404);
    } finally {
      console.error = originalError;
    }
  });

  test("BUG-18: a supporter list page past a sane cap is a 400 that never reaches the repository", async () => {
    let repositoryCalls = 0;
    const repo = {
      async listSupporters() {
        repositoryCalls += 1;
        // Postgres would overflow int4 p_offset here and answer 22003.
        throw { code: "22003", message: "integer out of range" };
      },
    } as unknown as CrmRepository;
    const handlers = createCrmHandlers({
      requireTreasurer: async () => admin,
      service: createCrmService({ repo }),
    });
    const originalError = console.error;
    console.error = () => {};
    try {
      const response = await handlers.listSupporters({
        request: new Request("https://example.com/api/admin/supporters?page=50000000"),
      });
      expect(response.status).toBe(400);
      expect(repositoryCalls).toBe(0);
    } finally {
      console.error = originalError;
    }
  });
});
