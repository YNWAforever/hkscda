import { describe, expect, test } from "bun:test";

import type { SetupHistoryResponse } from "../../../lib/admin/setupHistory";
import { createSetupHistoryHandler } from "./setup-history";

const url = "https://example.invalid/api/admin/setup-history";
const ok: SetupHistoryResponse = {
  items: [],
  checkedAt: "2026-12-20T12:00:00.000Z",
  complete: true,
  unavailableSources: [],
};

describe("setup history API handler", () => {
  test("authorizes, returns no-store JSON and refuses non-GET methods", async () => {
    let calls = 0;
    const handle = createSetupHistoryHandler({
      authorize: async () => {
        calls++;
      },
      read: async () => ok,
    });
    const response = await handle(new Request(url));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(ok);
    expect(calls).toBe(1);
    expect((await handle(new Request(url, { method: "POST" }))).status).toBe(405);
  });

  test("preserves authorization responses and hides read failures", async () => {
    const forbidden = createSetupHistoryHandler({
      authorize: async () => {
        throw new Response("Forbidden", { status: 403 });
      },
      read: async () => ok,
    });
    expect((await forbidden(new Request(url))).status).toBe(403);

    const originalError = console.error;
    console.error = () => {};
    try {
      const failed = createSetupHistoryHandler({
        authorize: async () => {},
        read: async () => {
          throw new Error("database secret leaked");
        },
      });
      const response = await failed(new Request(url));
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Temporarily unavailable" });
    } finally {
      console.error = originalError;
    }
  });
});
