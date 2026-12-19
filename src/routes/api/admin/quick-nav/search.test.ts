import { expect, test } from "bun:test";

import type { QuickNavRecordHit } from "../../../../lib/operations/quickNavRecords";
import { createQuickNavSearchHandler } from "./search";

const url = "https://example.invalid/api/admin/quick-nav/search";
const hit: QuickNavRecordHit = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "animal",
  label: "MISO",
  meta: "Miso",
  href: "/admin/animals/11111111-1111-4111-8111-111111111111/edit",
};

test("GET search trims the term, scopes by authorized role, and sets no-store", async () => {
  const seen: Array<[string, string]> = [];
  const handle = createQuickNavSearchHandler({
    authorize: async () => "staff",
    search: async (role, query) => {
      seen.push([role, query]);
      return [hit];
    },
  });
  const response = await handle(new Request(`${url}?q=%20MISO%20`));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual([hit]);
  expect(seen).toEqual([["staff", "MISO"]]);
});

test("GET search skips short terms and rejects oversized terms", async () => {
  let calls = 0;
  const handle = createQuickNavSearchHandler({
    authorize: async () => "admin",
    search: async () => {
      calls++;
      return [hit];
    },
  });
  const short = await handle(new Request(`${url}?q=a`));
  expect(short.status).toBe(200);
  expect(await short.json()).toEqual([]);
  const long = await handle(new Request(`${url}?q=${"a".repeat(81)}`));
  expect(long.status).toBe(400);
  expect(calls).toBe(0);
});

test("rejects unsupported methods and preserves authorization responses", async () => {
  const handle = createQuickNavSearchHandler({
    authorize: async () => "admin",
    search: async () => [],
  });
  expect((await handle(new Request(url, { method: "POST" }))).status).toBe(405);
  const denied = createQuickNavSearchHandler({
    authorize: async () => {
      throw new Response("Unauthorized", { status: 401 });
    },
    search: async () => [],
  });
  expect((await denied(new Request(`${url}?q=MISO`))).status).toBe(401);
});
